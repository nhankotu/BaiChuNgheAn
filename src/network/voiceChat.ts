import type { Socket } from 'socket.io-client';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export class VoiceMeshManager {
  private socket: Socket | null = null;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private audioCtx: AudioContext | null = null;
  private vadTimer: number | null = null;
  private lastSpeaking = false;
  private muted = false;

  public isJoined(): boolean {
    return this.localStream !== null;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public async joinVoice(
    socket: Socket
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.localStream) return { ok: true };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        error:
          'Trình duyệt chặn micro trên kết nối chưa có HTTPS. Hãy dùng localhost hoặc bật HTTPS khi mở qua mạng LAN.',
      };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.socket = socket;
      this.localStream = stream;
      this.muted = false;
      this.bindSignaling(socket);
      this.startVad(stream, socket);
      socket.emit('rtc:join-voice');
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
  }

  public leaveVoice() {
    if (this.socket) {
      this.socket.emit('rtc:leave-voice');
      this.unbindSignaling(this.socket);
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

    for (const audio of this.audioEls.values()) {
      audio.srcObject = null;
      audio.remove();
    }
    this.audioEls.clear();

    this.lastSpeaking = false;
    this.muted = false;
    this.socket = null;
  }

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

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peers.set(peerId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('rtc:ice', { targetPeerId: peerId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      const [remoteStream] = e.streams;
      if (!remoteStream) return;
      let audio = this.audioEls.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        audio.style.display = 'none';
        document.body.appendChild(audio);
        this.audioEls.set(peerId, audio);
      }
      audio.srcObject = remoteStream;
      void audio.play().catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.cleanupPeer(peerId);
      }
    };

    return pc;
  }

  private cleanupPeer(peerId: string) {
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    const audio = this.audioEls.get(peerId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      this.audioEls.delete(peerId);
    }
  }

  private onVoicePeers = async ({ peerIds }: { peerIds: string[] }) => {
    if (!this.socket) return;
    for (const peerId of peerIds) {
      const pc = this.createPeer(peerId, this.socket);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.socket.emit('rtc:offer', { targetPeerId: peerId, sdp: offer });
    }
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
    const pc = this.createPeer(fromPeerId, this.socket);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.socket.emit('rtc:answer', { targetPeerId: fromPeerId, sdp: answer });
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
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  };

  private onIce = async ({
    fromPeerId,
    candidate,
  }: {
    fromPeerId: string;
    candidate: RTCIceCandidateInit;
  }) => {
    const pc = this.peers.get(fromPeerId);
    if (!pc) return;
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
