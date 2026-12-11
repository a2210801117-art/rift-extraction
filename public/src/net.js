// 联机客户端：HTTP 加入房间 → 优先 WebSocket，失败自动降级为 HTTP 轮询
export class Net {
  constructor() {
    this.handlers = {};
    this.id = null;
    this.room = null;
    this.mode = null;
    this.host = null;
    this.players = [];
    this.seed = 0;
    this.started = false;
    this.ws = null;
    this.queue = [];
    this.connected = false;
    this.transport = 'none';
    this.pollTimer = null;
    this.pingTimer = null;
    this.ping = 0;
    this.closed = false;
    // 队伍 / 匹配状态
    this.teams = [];
    this.team = null;
    this.teamId = null;
    this.matchTicket = null;
    this.partyId = null;
  }

  on(ev, fn) {
    (this.handlers[ev] = this.handlers[ev] || []).push(fn);
    return () => this.off(ev, fn);
  }

  off(ev, fn) {
    const list = this.handlers[ev];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  emit(ev, ...args) {
    for (const fn of this.handlers[ev] || []) {
      try {
        fn(...args);
      } catch (e) {
        console.error('net handler error', e);
      }
    }
  }

  async connect({ room, name, hero, mode, create, wantTeam }) {
    const r = await fetch('/api/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, name, hero, mode, create, wantTeam }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    this.id = j.id;
    this.room = j.code;
    this.mode = j.mode;
    this.host = j.host;
    this.players = j.players;
    this.seed = j.seed;
    this.started = j.started;
    this.team = j.team;
    this.teamId = j.teamId;
    this.teams = j.teams || [];
    this.connected = true;
    this.closed = false;
    this.openSocket();
    this.pollLoop();
    this.pingTimer = setInterval(() => this.send({ t: 'ping', ts: performance.now() }), 3000);
    return j;
  }

  openSocket() {
    if (this.closed) return;
    let ws;
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws?room=${this.room}&id=${this.id}`);
    } catch (e) {
      return;
    }
    const fail = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.transport = 'poll';
        this.emit('status', 'poll');
      }
    };
    ws.onopen = () => {
      if (this.closed) return ws.close();
      this.ws = ws;
      this.transport = 'ws';
      this.emit('status', 'ws');
      const q = this.queue.splice(0);
      for (const m of q) this.send(m);
    };
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch (err) {
        return;
      }
      this.handle(m);
    };
    ws.onerror = fail;
    ws.onclose = fail;
  }

  send(msg) {
    if (this.closed || !this.connected) return;
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(msg));
        return;
      } catch (e) {
        /* 落到队列 */
      }
    }
    this.queue.push(msg);
    if (this.queue.length > 200) this.queue.shift();
  }

  async pollLoop() {
    if (this.closed) return;
    if (!this.ws && this.connected) {
      try {
        if (this.queue.length) {
          const msgs = this.queue.splice(0);
          await fetch('/api/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room: this.room, id: this.id, msgs }),
          });
        }
        const r = await fetch(`/api/poll?room=${this.room}&id=${this.id}`);
        if (r.status === 410) {
          this.handle({ t: 'sys', ev: 'closed', reason: 'timeout' });
          return;
        }
        const j = await r.json();
        if (j.players) this.players = j.players;
        if (j.host != null) this.host = j.host;
        if (j.started != null) this.started = j.started;
        for (const m of j.msgs || []) this.handle(m);
      } catch (e) {
        /* 网络抖动：下一轮重试 */
      }
    }
    this.pollTimer = setTimeout(() => this.pollLoop(), 40);
  }

  handle(m) {
    if (m.t === 'sys') {
      if (m.players) this.players = m.players;
      if (m.host != null) this.host = m.host;
      if (m.started != null) this.started = m.started;
      if (m.teams) this.teams = m.teams;
      // 从当前玩家列表刷新自己的队伍标签
      const me = this.me();
      if (me) { this.team = me.team; this.teamId = me.teamId; }
      if (m.ev === 'start') {
        if (m.teams) this.teams = m.teams;
        if (m.seed != null) this.seed = m.seed;
      }
      if (m.ev === 'closed') {
        this.closed = true;
        this.connected = false;
        clearInterval(this.pingTimer);
        this.emit('closed', m.reason);
        return;
      }
      this.emit('sys', m);
    } else if (m.t === 'relay') {
      this.emit('relay', m.from, m.d);
    } else if (m.t === 'pong') {
      this.ping = Math.round(performance.now() - m.ts);
    }
  }

  get isHost() {
    return this.host === this.id;
  }

  me() {
    return this.players.find((p) => p.id === this.id);
  }

  nameOf(id) {
    const p = this.players.find((x) => x.id === id);
    return p ? p.name : '玩家' + id;
  }

  get myTeam() { return this.me()?.team || this.team || 'blue'; }
  get myTeamId() { return this.me()?.teamId ?? this.teamId ?? 0; }
  get allyIndex() {
    const t = this.teams && this.teams[this.myTeamId];
    if (Array.isArray(t)) {
      const i = t.findIndex((p) => (p.id ?? p) === this.id);
      if (i >= 0) return i;
    }
    return Math.max(0, (this.players || []).findIndex((p) => p.id === this.id));
  }

  // ---------- 匹配 ----------
  async matchmake({ mode, partyId, wantTeam, name, hero, strictParty }) {
    const r = await fetch('/api/matchmaking', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, partyId, wantTeam, name, hero, strictParty }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    this.matchTicket = j.ticket;
    this.partyId = j.partyId;
    return j;
  }

  async matchStatus() {
    if (!this.matchTicket) return null;
    const r = await fetch(`/api/matchmaking?ticket=${this.matchTicket}`);
    return r.json();
  }

  async cancelMatch() {
    if (!this.matchTicket) return;
    await fetch('/api/queue/cancel', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: this.matchTicket }),
    });
    this.matchTicket = null;
  }

  sendTeam(to, team) { this.send({ t: 'team', to, team }); }
  sendBots(allow) { this.send({ t: 'bots', allow }); }

  close() {
    this.closed = true;
    this.connected = false;
    clearInterval(this.pingTimer);
    clearTimeout(this.pollTimer);
    try {
      if (this.ws) this.ws.close();
    } catch (e) {
      /* ignore */
    }
    this.ws = null;
    try {
      navigator.sendBeacon('/api/leave', JSON.stringify({ room: this.room, id: this.id }));
    } catch (e) {
      /* ignore */
    }
  }
}
