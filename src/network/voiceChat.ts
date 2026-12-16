import type { Socket } from 'socket.io-client';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface VoiceStatus {
  joined: boolean;
  hasMic: boolean;
  muted: boolean;
  connectedPeers: number;
  totalPeers: number;
  hasTurn: boolean;
  provider: string;
  audioBlocked: boolean;
  natFailed: boolean;
}

function enhanceOpusSdp(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  const rtpmapMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000(?:\/2)?/i);
  if (!rtpmapMatch) return sdp;
  const pt = rtpmapMatch[1];

  const desiredParams: Record<string, string> = {
    useinbandfec: '1',
    usedtx: '1',
    maxaveragebitrate: '64000',
    stereo: '0',
    ptime: '20',
  };

  const lines = sdp.split('\r\n');
  let foundFmtp = false;
  const updated = lines.map((line) => {
    if (!line.startsWith(`a=fmtp:${pt} `)) return line;
    foundFmtp = true;
    const rawParams = line.slice(`a=fmtp:${pt} `.length).split(';').map((s) => s.trim()).filter(Boolean);
    const paramMap = new Map<string, string>();
    for (const entry of rawParams) {
      const eq = entry.indexOf('=');
      if (eq > 0) {
        paramMap.set(entry.slice(0, eq).trim().toLowerCase(), entry.slice(eq + 1).trim());
      } else {
        paramMap.set(entry.toLowerCase(), '');
      }
    }
    for (const [k, v] of Object.entries(desiredParams)) {
      paramMap.set(k, v);
    }
    const serialized = Array.from(paramMap.entries())
      .map(([k, v]) => (v !== '' ? `${k}=${v}` : k))
      .join(';');
    return `a=fmtp:${pt} ${serialized}`;
  });

  if (!foundFmtp) {
    const rtpmapIdx = updated.findIndex((l) => l.startsWith(`a=rtpmap:${pt} `));
    if (rtpmapIdx !== -1) {
      const serialized = Object.entries(desiredParams)
        .map(([k, v]) => `${k}=${v}`)
        .join(';');
      updated.splice(rtpmapIdx + 1, 0, `a=fmtp:${pt} ${serialized}`);
    }
  }

  return updated.join('\r\n');
}

function applyAudioSenderQuality(sender: RTCRtpSender) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = 64000;
    void sender.setParameters(params).catch(() => {});
  } catch {
    // Browser may not support setParameters on audio sender
  }
}

export class VoiceMeshManager {
  private socket: Socket | null = null;
  private myPlayerId = '';
  private sessionActive = false;
  private signalingBound = false;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private makingOffer = new Set<string>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private restartCounts = new Map<string, number>();
  private iceRestartTimers = new Map<string, number>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private blockedAudioEls = new Set<HTMLAudioElement>();
  private audioCtx: AudioContext | null = null;
  private vadTimer: number | null = null;
  private lastSpeaking = false;
  private muted = false;
  private iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
  private hasTurn = false;
  private provider = 'stun-only';
  private natFailed = false;
  private unlockBound = false;

  public onStatusChange?: (status: VoiceStatus) => void;

  public isSessionActive(): boolean {
    return this.sessionActive;
  }

  public hasMic(): boolean {
    return this.localStream !== null;
  }

  public isJoined(): boolean {
    return this.localStream !== null;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getStatus(): VoiceStatus {
    let connectedPeers = 0;
    for (const pc of this.peers.values()) {
      if (
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        connectedPeers++;
      }
    }
    return {
      joined: this.sessionActive,
      hasMic: this.localStream !== null,
      muted: this.muted,
      connectedPeers,
      totalPeers: this.peers.size,
      hasTurn: this.hasTurn,
      provider: this.provider,
      audioBlocked: this.blockedAudioEls.size > 0,
      natFailed: this.natFailed,
    };
  }

  private emitStatus() {
    this.onStatusChange?.(this.getStatus());
  }

  private isPolite(peerId: string): boolean {
    if (!this.myPlayerId) return true;
    return this.myPlayerId < peerId;
  }

  private async fetchIceConfig() {
    try {
      const res = await fetch('/api/ice-servers', {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        iceServers?: RTCIceServer[];
        hasTurn?: boolean;
        provider?: string;
      };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        this.iceServers = data.iceServers;
        this.hasTurn = Boolean(data.hasTurn);
        this.provider = data.provider || (this.hasTurn ? 'turn' : 'stun-only');
      }
    } catch {
      this.iceServers = DEFAULT_ICE_SERVERS;
      this.hasTurn = false;
      this.provider = 'stun-only';
    }
  }

  private handleUnlockAudio = () => {
    this.unlockBound = false;
    this.retryBlockedAudio();
  };

  private bindUnlockOnGesture() {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    window.addEventListener('pointerdown', this.handleUnlockAudio, { once: true });
  }

  public retryBlockedAudio() {
    if (this.blockedAudioEls.size === 0) return;
    for (const audio of Array.from(this.blockedAudioEls)) {
      void audio
        .play()
        .then(() => {
          this.blockedAudioEls.delete(audio);
          this.emitStatus();
        })
        .catch(() => {});
    }
  }

  public async joinListenOnly(socket: Socket, myPlayerId: string): Promise<void> {
    if (this.sessionActive) return;
    this.socket = socket;
    this.myPlayerId = myPlayerId;
    this.sessionActive = true;
    this.muted = true;
    this.natFailed = false;
    await this.fetchIceConfig();
    if (!this.sessionActive) return;
    this.ensureSignalingBound(socket);
    this.retryBlockedAudio();
    socket.emit('rtc:join-voice', { listenOnly: true });
    this.emitStatus();
  }

  public async joinVoice(
    socket: Socket,
    myPlayerId = ''
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.localStream) return { ok: true };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        error:
          'Trình duyệt chặn micro trên kết nối chưa có HTTPS. Hãy dùng localhost hoặc bật HTTPS.',
      };
    }

    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            sampleRate: 48000,
            channelCount: 1,
          },
          video: false,
        }),
        this.fetchIceConfig(),
      ]);

      this.socket = socket;
      if (myPlayerId) this.myPlayerId = myPlayerId;
      const wasListening = this.sessionActive;
      this.sessionActive = true;
      this.localStream = stream;
      this.muted = false;
      this.natFailed = false;
      this.ensureSignalingBound(socket);
      this.startVad(stream, socket);
      this.retryBlockedAudio();

      // Upgrade any existing listen-only peer connections in-place cleanly
      if (wasListening && this.peers.size > 0) {
        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          for (const [peerId, pc] of Array.from(this.peers.entries())) {
            void this.upgradePeerWithMic(peerId, pc, audioTrack, stream);
          }
        }
      }

      socket.emit('rtc:join-voice', { listenOnly: false });
      this.emitStatus();
      return { ok: true };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return { ok: false, error: 'Bạn chưa cấp quyền Micro cho trình duyệt.' };
      }
      if (name === 'NotFoundError') {
        return { ok: false, error: 'Không tìm thấy thiết bị Micro trên máy.' };
      }
      return { ok: false, error: 'Không thể bật Micro lúc này.' };
    }
  }

  private async upgradePeerWithMic(
    peerId: string,
    pc: RTCPeerConnection,
    audioTrack: MediaStreamTrack,
    stream: MediaStream
  ) {
    try {
      const audioTransceiver = pc
        .getTransceivers()
        .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
      if (audioTransceiver) {
        audioTransceiver.direction = 'sendrecv';
        await audioTransceiver.sender.replaceTrack(audioTrack);
        applyAudioSenderQuality(audioTransceiver.sender);
      } else {
        const sender = pc.addTrack(audioTrack, stream);
        applyAudioSenderQuality(sender);
      }
      await this.sendOffer(peerId, pc);
    } catch {
      // Peer will renegotiate on next reconnect if needed
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted && this.lastSpeaking) {
      this.lastSpeaking = false;
      this.socket?.emit('rtc:speaking', { speaking: false });
    }
    this.socket?.emit('rtc:mic-mute', { muted });
    this.emitStatus();
  }

  public leaveVoice() {
    this.sessionActive = false;
    if (this.socket) {
      this.socket.emit('rtc:leave-voice');
      this.unbindSignaling(this.socket);
    }

    if (this.unlockBound && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.handleUnlockAudio);
      this.unlockBound = false;
    }

    if (this.vadTimer !== null) {
      window.clearInterval(this.vadTimer);
      this.vadTimer = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    for (const timer of this.iceRestartTimers.values()) {
      window.clearTimeout(timer);
    }
    this.iceRestartTimers.clear();

    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }

    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();
    this.makingOffer.clear();
    this.pendingIce.clear();
    this.restartCounts.clear();
    this.blockedAudioEls.clear();

    for (const audio of this.audioEls.values()) {
      audio.srcObject = null;
      audio.remove();
    }
    this.audioEls.clear();

    this.lastSpeaking = false;
    this.muted = false;
    this.natFailed = false;
    this.socket = null;
    this.emitStatus();
  }

  private onSocketReconnect = async () => {
    if (!this.socket || !this.sessionActive) return;
    await this.fetchIceConfig();
    if (!this.socket || !this.sessionActive) return;
    for (const peerId of Array.from(this.peers.keys())) {
      this.cleanupPeer(peerId);
    }
    this.socket.emit('rtc:join-voice', { listenOnly: !this.localStream });
    if (this.localStream && this.muted) {
      this.socket.emit('rtc:mic-mute', { muted: true });
    }
  };

  private startVad(stream: MediaStream, socket: Socket) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      this.vadTimer = window.setInterval(() => {
        if (this.muted || !this.localStream) {
          if (this.lastSpeaking) {
            this.lastSpeaking = false;
            socket.emit('rtc:speaking', { speaking: false });
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const speakingNow = avg > 16;
        if (speakingNow !== this.lastSpeaking) {
          this.lastSpeaking = speakingNow;
          socket.emit('rtc:speaking', { speaking: speakingNow });
        }
      }, 180);
    } catch {
      // VAD is optional enhancement
    }
  }

  private createPeer(peerId: string, socket: Socket): RTCPeerConnection {
    const existing = this.peers.get(peerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceCandidatePoolSize: 6,
    });
    this.peers.set(peerId, pc);
    this.pendingIce.delete(peerId);
    this.restartCounts.delete(peerId);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        const sender = pc.addTrack(track, this.localStream);
        if (track.kind === 'audio') {
          applyAudioSenderQuality(sender);
        }
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('rtc:ice', { targetPeerId: peerId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      const remoteStream = e.streams?.[0] ?? new MediaStream([e.track]);
      let audio = this.audioEls.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.volume = 1;
        audio.setAttribute('playsinline', 'true');
        audio.style.display = 'none';
        document.body.appendChild(audio);
        this.audioEls.set(peerId, audio);
      }
      audio.srcObject = remoteStream;
      void audio
        .play()
        .then(() => {
          this.blockedAudioEls.delete(audio!);
          this.emitStatus();
        })
        .catch(() => {
          this.blockedAudioEls.add(audio!);
          this.bindUnlockOnGesture();
          this.emitStatus();
        });
    };

    const handleConnectionChange = () => {
      const state = pc.connectionState;
      const iceState = pc.iceConnectionState;

      if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
        const timer = this.iceRestartTimers.get(peerId);
        if (timer) {
          window.clearTimeout(timer);
          this.iceRestartTimers.delete(peerId);
        }
        this.natFailed = false;
        this.restartCounts.delete(peerId);
        this.emitStatus();
        return;
      }

      if (iceState === 'disconnected') {
        if (!this.iceRestartTimers.has(peerId)) {
          const timer = window.setTimeout(() => {
            this.iceRestartTimers.delete(peerId);
            if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
              void this.triggerIceRestart(peerId, pc);
            }
          }, 3500);
          this.iceRestartTimers.set(peerId, timer);
        }
        this.emitStatus();
        return;
      }

      if (state === 'failed' || iceState === 'failed') {
        const timer = this.iceRestartTimers.get(peerId);
        if (timer) {
          window.clearTimeout(timer);
          this.iceRestartTimers.delete(peerId);
        }
        void this.triggerIceRestart(peerId, pc);
        return;
      }

      if (state === 'closed') {
        this.cleanupPeer(peerId);
      } else {
        this.emitStatus();
      }
    };

    pc.onconnectionstatechange = handleConnectionChange;
    pc.oniceconnectionstatechange = handleConnectionChange;

    return pc;
  }

  private async triggerIceRestart(peerId: string, pc: RTCPeerConnection) {
    if (this.peers.get(peerId) !== pc || pc.connectionState === 'closed') return;
    const count = this.restartCounts.get(peerId) ?? 0;
    if (count < 2) {
      this.restartCounts.set(peerId, count + 1);
      await this.sendOffer(peerId, pc, { iceRestart: true });
      return;
    }
    this.natFailed = true;
    this.cleanupPeer(peerId);
    this.emitStatus();
  }

  private async sendOffer(peerId: string, pc: RTCPeerConnection, opts?: RTCOfferOptions) {
    if (!this.socket || !this.sessionActive || pc.connectionState === 'closed') return;
    this.makingOffer.add(peerId);
    try {
      const rawOffer = await pc.createOffer(opts);
      const offer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: enhanceOpusSdp(rawOffer.sdp),
      };
      if (pc.signalingState !== 'stable' && !opts?.iceRestart) return;
      await pc.setLocalDescription(offer);
      this.socket.emit('rtc:offer', { targetPeerId: peerId, sdp: pc.localDescription ?? offer });
    } catch {
      // Will retry on ICE/signaling state change if needed
    } finally {
      this.makingOffer.delete(peerId);
    }
  }

  private async flushPendingIce(peerId: string, pc: RTCPeerConnection) {
    const queued = this.pendingIce.get(peerId);
    if (!queued || queued.length === 0 || !pc.remoteDescription) return;
    this.pendingIce.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate after remote desc
      }
    }
  }

  private cleanupPeer(peerId: string) {
    const timer = this.iceRestartTimers.get(peerId);
    if (timer) {
      window.clearTimeout(timer);
      this.iceRestartTimers.delete(peerId);
    }
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    this.makingOffer.delete(peerId);
    this.pendingIce.delete(peerId);
    this.restartCounts.delete(peerId);
    const audio = this.audioEls.get(peerId);
    if (audio) {
      this.blockedAudioEls.delete(audio);
      audio.srcObject = null;
      audio.remove();
      this.audioEls.delete(peerId);
    }
    this.emitStatus();
  }

  private onVoicePeers = async ({ peerIds }: { peerIds: string[] }) => {
    if (!this.socket || !this.sessionActive) return;
    for (const peerId of peerIds) {
      try {
        const pc = this.createPeer(peerId, this.socket);
        await this.sendOffer(peerId, pc);
      } catch {
        this.cleanupPeer(peerId);
      }
    }
    this.emitStatus();
  };

  private onPeerJoined = ({ peerId: _peerId }: { peerId: string }) => {
    // New joiner initiates offers via rtc:voice-peers
  };

  private onPeerLeft = ({ peerId }: { peerId: string }) => {
    this.cleanupPeer(peerId);
  };

  private onOffer = async ({
    fromPeerId,
    sdp,
  }: {
    fromPeerId: string;
    sdp: RTCSessionDescriptionInit;
  }) => {
    if (!this.socket || !this.sessionActive) return;
    try {
      let pc = this.peers.get(fromPeerId);
      if (!pc || pc.connectionState === 'closed') {
        pc = this.createPeer(fromPeerId, this.socket);
      }

      const offerCollision = this.makingOffer.has(fromPeerId) || pc.signalingState !== 'stable';
      const polite = this.isPolite(fromPeerId);
      if (offerCollision && !polite) {
        return;
      }

      if (offerCollision && pc.signalingState === 'have-local-offer') {
        await pc.setLocalDescription({ type: 'rollback' });
      }

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushPendingIce(fromPeerId, pc);
      const rawAnswer = await pc.createAnswer();
      const answer: RTCSessionDescriptionInit = {
        type: rawAnswer.type,
        sdp: enhanceOpusSdp(rawAnswer.sdp),
      };
      await pc.setLocalDescription(answer);
      this.socket.emit('rtc:answer', {
        targetPeerId: fromPeerId,
        sdp: pc.localDescription ?? answer,
      });
      this.emitStatus();
    } catch {
      this.cleanupPeer(fromPeerId);
    }
  };

  private onAnswer = async ({
    fromPeerId,
    sdp,
  }: {
    fromPeerId: string;
    sdp: RTCSessionDescriptionInit;
  }) => {
    const pc = this.peers.get(fromPeerId);
    if (!pc) return;
    try {
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this.flushPendingIce(fromPeerId, pc);
        this.emitStatus();
      }
    } catch {
      // Ignore duplicate answer
    }
  };

  private onIce = async ({
    fromPeerId,
    candidate,
  }: {
    fromPeerId: string;
    candidate: RTCIceCandidateInit;
  }) => {
    const pc = this.peers.get(fromPeerId);
    if (!pc || !pc.remoteDescription) {
      const queue = this.pendingIce.get(fromPeerId) ?? [];
      if (queue.length < 60) {
        queue.push(candidate);
        this.pendingIce.set(fromPeerId, queue);
      }
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE
    }
  };

  private ensureSignalingBound(socket: Socket) {
    if (this.signalingBound) return;
    this.signalingBound = true;
    socket.on('connect', this.onSocketReconnect);
    socket.on('rtc:voice-peers', this.onVoicePeers);
    socket.on('rtc:peer-joined', this.onPeerJoined);
    socket.on('rtc:peer-left', this.onPeerLeft);
    socket.on('rtc:offer', this.onOffer);
    socket.on('rtc:answer', this.onAnswer);
    socket.on('rtc:ice', this.onIce);
  }

  private unbindSignaling(socket: Socket) {
    if (!this.signalingBound) return;
    this.signalingBound = false;
    socket.off('connect', this.onSocketReconnect);
    socket.off('rtc:voice-peers', this.onVoicePeers);
    socket.off('rtc:peer-joined', this.onPeerJoined);
    socket.off('rtc:peer-left', this.onPeerLeft);
    socket.off('rtc:offer', this.onOffer);
    socket.off('rtc:answer', this.onAnswer);
    socket.off('rtc:ice', this.onIce);
  }
}
