import type { Socket } from 'socket.io-client';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface VoiceStatus {
  joined: boolean;
  muted: boolean;
  connectedPeers: number;
  totalPeers: number;
  hasTurn: boolean;
  provider: string;
  audioBlocked: boolean;
  natFailed: boolean;
}

export class VoiceMeshManager {
  private socket: Socket | null = null;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private restartedPeers = new Set<string>();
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

  public isJoined(): boolean {
    return this.localStream !== null;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getStatus(): VoiceStatus {
    let connectedPeers = 0;
    for (const pc of this.peers.values()) {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') {
        connectedPeers++;
      }
    }
    return {
      joined: this.localStream !== null,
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

  private async fetchIceConfig() {
    try {
      const res = await fetch('/api/ice-servers', {
        signal: AbortSignal.timeout(4000),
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

  public async joinVoice(
    socket: Socket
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
            channelCount: 1,
          },
          video: false,
        }),
        this.fetchIceConfig(),
      ]);

      this.socket = socket;
      this.localStream = stream;
      this.muted = false;
      this.natFailed = false;
      this.bindSignaling(socket);
      socket.on('connect', this.onSocketReconnect);
      this.startVad(stream, socket);
      this.retryBlockedAudio();
      socket.emit('rtc:join-voice');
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
    if (this.socket) {
      this.socket.emit('rtc:leave-voice');
      this.socket.off('connect', this.onSocketReconnect);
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

    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }

    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();
    this.pendingIce.clear();
    this.restartedPeers.clear();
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

  private onSocketReconnect = () => {
    if (!this.socket || !this.localStream) return;
    // Clean stale peers & re-announce voice presence after network drop
    for (const peerId of Array.from(this.peers.keys())) {
      this.cleanupPeer(peerId);
    }
    this.socket.emit('rtc:join-voice');
    if (this.muted) {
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
      iceCandidatePoolSize: 4,
    });
    this.peers.set(peerId, pc);
    this.pendingIce.delete(peerId);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        const sender = pc.addTrack(track, this.localStream);
        if (track.kind === 'audio') {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            // Cap voice uplink at 24 kbps mono Opus (~10 MB/h per peer vs ~50 MB/h default)
            params.encodings[0].maxBitrate = 24000;
            void sender.setParameters(params).catch(() => {});
          } catch {
            // Browser may not support setParameters on audio sender
          }
        }
      }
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

    const handleFailure = () => {
      const state = pc.connectionState;
      const iceState = pc.iceConnectionState;
      if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
        this.natFailed = false;
        this.restartedPeers.delete(peerId);
        this.emitStatus();
        return;
      }
      if (state === 'failed' || iceState === 'failed') {
        if (!this.restartedPeers.has(peerId) && typeof pc.restartIce === 'function') {
          this.restartedPeers.add(peerId);
          try {
            pc.restartIce();
            return;
          } catch {
            // Fall through to mark NAT failure
          }
        }
        this.natFailed = true;
        this.cleanupPeer(peerId);
        this.emitStatus();
        return;
      }
      if (state === 'closed') {
        this.cleanupPeer(peerId);
      } else {
        this.emitStatus();
      }
    };

    pc.onconnectionstatechange = handleFailure;
    pc.oniceconnectionstatechange = handleFailure;

    return pc;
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
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    this.pendingIce.delete(peerId);
    this.restartedPeers.delete(peerId);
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
    if (!this.socket || !this.localStream) return;
    for (const peerId of peerIds) {
      try {
        const pc = this.createPeer(peerId, this.socket);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.socket.emit('rtc:offer', { targetPeerId: peerId, sdp: offer });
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
    if (!this.socket || !this.localStream) return;
    try {
      const existing = this.peers.get(fromPeerId);
      if (existing && existing.signalingState !== 'stable') {
        existing.close();
        this.peers.delete(fromPeerId);
      }
      const pc = this.createPeer(fromPeerId, this.socket);
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushPendingIce(fromPeerId, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.socket.emit('rtc:answer', { targetPeerId: fromPeerId, sdp: answer });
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

  private bindSignaling(socket: Socket) {
    socket.on('rtc:voice-peers', this.onVoicePeers);
    socket.on('rtc:peer-joined', this.onPeerJoined);
    socket.on('rtc:peer-left', this.onPeerLeft);
    socket.on('rtc:offer', this.onOffer);
    socket.on('rtc:answer', this.onAnswer);
    socket.on('rtc:ice', this.onIce);
  }

  private unbindSignaling(socket: Socket) {
    socket.off('rtc:voice-peers', this.onVoicePeers);
    socket.off('rtc:peer-joined', this.onPeerJoined);
    socket.off('rtc:peer-left', this.onPeerLeft);
    socket.off('rtc:offer', this.onOffer);
    socket.off('rtc:answer', this.onAnswer);
    socket.off('rtc:ice', this.onIce);
  }
}
