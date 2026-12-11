// 小队语音：WebRTC 负责音频，现有房间中继只交换 SDP / ICE 信令。
export class VoiceChat {
  constructor(net, ui) {
    this.net = net;
    this.ui = ui;
    this.peers = new Map();
    this.stream = null;
    this.micOn = false;
    this.busy = false;
    this.disposed = false;
    this.error = '';
    this.unsubRelay = net.on('relay', (from, data) => {
      if (data?.t === 'voice-signal') this.handleSignal(from, data);
    });
    this.unsubSys = net.on('sys', (m) => {
      if (m.ev === 'leave' && m.player) this.removePeer(m.player.id);
      this.refreshPeers();
    });
    this.onKey = (e) => {
      if (e.code !== 'KeyC' || e.repeat || this.disposed) return;
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      e.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this.onKey);
    this.ui.setVoiceAvailable(true);
    this.refreshPeers();
    this.renderState();
  }

  async toggle() {
    if (this.disposed || this.busy) return;
    if (!this.stream) {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
        this.error = '此浏览器不支持实时语音';
        this.renderState();
        return;
      }
      this.busy = true;
      this.error = '';
      this.renderState();
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
        const track = this.stream.getAudioTracks()[0];
        if (!track) throw new Error('没有可用的麦克风音轨');
        track.enabled = true;
        this.micOn = true;
        await Promise.all([...this.peers.values()].map((peer) => peer.sender.replaceTrack(track)));
      } catch (e) {
        this.error = e?.name === 'NotAllowedError' ? '麦克风权限未开启' : (e?.message || '麦克风启动失败');
        this.stream?.getTracks().forEach((track) => track.stop());
        this.stream = null;
        this.micOn = false;
      } finally {
        this.busy = false;
        this.renderState();
      }
      return;
    }
    this.micOn = !this.micOn;
    this.stream.getAudioTracks().forEach((track) => { track.enabled = this.micOn; });
    this.renderState();
  }

  refreshPeers() {
    if (this.disposed) return;
    const current = new Set();
    for (const player of this.net.players || []) {
      if (player.id === this.net.id) continue;
      current.add(player.id);
      this.ensurePeer(player.id, player.name);
    }
    for (const id of this.peers.keys()) if (!current.has(id)) this.removePeer(id);
    this.renderState();
  }

  ensurePeer(id, name = '') {
    if (this.peers.has(id) || this.disposed) return this.peers.get(id);
    let pc;
    try {
      pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      });
      const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      const peer = { id, name, pc, sender: transceiver.sender, pendingCandidates: [], audio: null };
      this.peers.set(id, peer);
      pc.onicecandidate = (e) => {
        if (e.candidate) this.sendSignal(id, { kind: 'candidate', candidate: e.candidate.toJSON() });
      };
      pc.ontrack = (e) => {
        const audio = peer.audio || new Audio();
        peer.audio = audio;
        audio.autoplay = true;
        audio.playsInline = true;
        audio.volume = 0.9;
        audio.srcObject = e.streams?.[0] || new MediaStream([e.track]);
        audio.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => this.renderState();
      const track = this.stream?.getAudioTracks()[0] || null;
      if (track) peer.sender.replaceTrack(track).catch(() => {});
      if (this.net.id < id) this.makeOffer(peer);
      return peer;
    } catch (e) {
      this.error = '队友语音连接初始化失败';
      this.renderState();
      return null;
    }
  }

  async makeOffer(peer) {
    try {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      this.sendSignal(peer.id, { kind: 'description', description: peer.pc.localDescription });
    } catch (e) {
      this.error = '语音协商失败';
      this.renderState();
    }
  }

  async handleSignal(from, data) {
    const peer = this.ensurePeer(from, this.net.nameOf(from));
    if (!peer) return;
    const pc = peer.pc;
    try {
      if (data.kind === 'description' && data.description) {
        await pc.setRemoteDescription(data.description);
        while (peer.pendingCandidates.length) await pc.addIceCandidate(peer.pendingCandidates.shift());
        if (data.description.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.sendSignal(from, { kind: 'description', description: pc.localDescription });
        }
      } else if (data.kind === 'candidate' && data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
        else peer.pendingCandidates.push(data.candidate);
      }
    } catch (e) {
      this.error = '语音连接中断，请重新加入房间';
      this.renderState();
    }
  }

  sendSignal(to, signal) {
    if (!this.disposed) this.net.send({ t: 'voice-signal', to, ...signal });
  }

  removePeer(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.pc.ontrack = null;
    peer.pc.close();
    if (peer.audio) peer.audio.srcObject = null;
    this.peers.delete(id);
    this.renderState();
  }

  renderState() {
    if (this.disposed) return;
    let connected = 0;
    for (const peer of this.peers.values()) if (peer.pc.connectionState === 'connected') connected++;
    this.ui.setVoiceState({
      micOn: this.micOn,
      busy: this.busy,
      connected,
      total: this.peers.size,
      error: this.error,
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubRelay?.();
    this.unsubSys?.();
    window.removeEventListener('keydown', this.onKey);
    for (const id of [...this.peers.keys()]) this.removePeer(id);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.ui.setVoiceAvailable(false);
  }
}
