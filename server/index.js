// 暗影峡谷 · 联机服务器（零依赖：静态资源 + WebSocket + HTTP 轮询降级）
// 启动：node server/index.js   监听 PORT（默认 5173），绑定 0.0.0.0
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const argPort = (process.argv.find(a => a.startsWith('--port=')) || '').slice('--port='.length);
let filePort = 0, filePrefix2 = '';
try { const c = JSON.parse(fs.readFileSync(path.join(__dirname, 'deploy-config.json'), 'utf8')); filePort = c.port || 0; } catch {}
const PORT = Number(argPort || process.env.PORT || filePort) || 5173;
const PUBLIC = path.join(__dirname, '..', 'public');
const NODE_MODULES = path.join(__dirname, '..', 'node_modules');
const MAX_MSG = 64 * 1024;
// 部署在 /game/ 子路径下时设 URL_PREFIX=/game：入口剥掉该前缀再走原有路由。
// 本地开发不设，行为完全不变。网关 createRoute 需 enablePathTransmission=true 让上游看到 /game 前缀。
const argPrefix = (process.argv.find(a => a.startsWith('--prefix=')) || '').slice('--prefix='.length);
let filePrefix = '';
try { filePrefix = JSON.parse(fs.readFileSync(path.join(__dirname, 'deploy-config.json'), 'utf8')).prefix || ''; } catch {}
const URL_PREFIX = (argPrefix || filePrefix || process.env.URL_PREFIX || '').replace(/\/$/, '');
function stripUrlPrefix(pathname) {
  if (!URL_PREFIX) return pathname;
  if (pathname === URL_PREFIX) return '/';
  if (pathname.startsWith(URL_PREFIX + '/')) return pathname.slice(URL_PREFIX.length);
  return pathname; // 不在前缀下（如 /api 会议接口）——本服务不该收到，忽略
}

// 房间模式配置：叠加 teamId 阵营层，兼容旧 coop/pvp，新增对立/组队匹配。
//  PVE 世界阵营（蓝塔/红塔/野怪）不变；teamId 只用于玩家对玩家的敌我判定。
const MODE_CFG = {
  coop:     { teams: 1, teamSize: 3, factions: ['blue'],                                  match: false, label: '合作' },
  pvp:      { teams: 6, teamSize: 1, factions: ['blue','red','blue','red','blue','red'],   match: false, legacy: true, label: '旧对战' },
  versus:   { teams: 2, teamSize: 3, factions: ['blue','red'],                            match: false, label: '开房对立' },
  duo:      { teams: 2, teamSize: 2, factions: ['blue','red'],                            match: true,  label: '2v2' },
  team5:    { teams: 2, teamSize: 5, factions: ['blue','red'],                            match: true,  label: '5v5' },
  solo_ffa: { teams: 6, teamSize: 1, factions: ['blue','red','blue','red','blue','red'],   match: true,  label: '单人混战' },
};
const TEAMS = Object.fromEntries(Object.entries(MODE_CFG).map(([k, v]) => [k, v.teams]));
const TEAM_SIZE = Object.fromEntries(Object.entries(MODE_CFG).map(([k, v]) => [k, v.teamSize]));
const MAX_PLAYERS = Object.fromEntries(Object.entries(MODE_CFG).map(([k, v]) => [k, v.teams * v.teamSize]));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

// ---------- 房间 ----------
const rooms = new Map(); // code -> room

// ---------- 匹配队列 ----------
const parties = new Map();      // partyId -> { id, mode, strictParty, members:[ticket], createdAt }
const tickets = new Map();      // ticket -> { ticket, mode, name, hero, partyId, expiresAt, matchedRoom }
const matchQueues = new Map();  // mode -> ticket[]
const MATCH = { tickMs: 250, pollMs: 500, timeoutMs: 60000, hintBotsMs: 45000 };
let matchTicking = false;
const newTicket = () => crypto.randomBytes(8).toString('hex');
const newParty = () => crypto.randomBytes(4).toString('hex').toUpperCase();

function randCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(c)) return c;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function makeRoom(mode) {
  const code = randCode();
  const cfg = MODE_CFG[mode] || MODE_CFG.coop;
  const normalized = MODE_CFG[mode] ? mode : 'coop';
  const room = {
    code,
    mode: normalized,
    host: null,
    seed: Math.floor(Math.random() * 1e9),
    started: false,
    createdAt: Date.now(),
    lastActive: Date.now(),
    players: new Map(),
    pendingPvpHitAcks: new Map(),
    openedContainers: new Set(),
    committedContainers: new Map(),
    containerClaims: new Map(),
    nextId: 1,
    teams: Array.from({ length: cfg.teams }, () => []),
    teamLock: false,
    allowBots: false,
    friendlyFire: false,
    queueSource: 'manual',
    matchTicketIds: [],
  };
  rooms.set(code, room);
  return room;
}

const publicPlayers = (room) =>
  [...room.players.values()].map((p) => ({
    id: p.id, name: p.name, hero: p.hero, score: p.score || 0,
    team: p.team, teamId: p.teamId, isBot: !!p.isBot,
  }));

// 先到先分 + 人数平衡 + 指定队伍；返回 {teamId, team} 或 null（房间满）
function assignTeam(room, wantTeam = null) {
  const cfg = MODE_CFG[room.mode];
  let idx = -1;
  if (wantTeam && !room.teamLock) {
    idx = cfg.factions.indexOf(wantTeam);
    if (idx >= 0 && room.teams[idx].length >= cfg.teamSize) idx = -1;
  }
  if (idx < 0) {
    let best = Infinity;
    for (let i = 0; i < cfg.teams; i++) {
      if (room.teams[i].length < best) { best = room.teams[i].length; idx = i; }
    }
  }
  if (idx < 0 || room.teams[idx].length >= cfg.teamSize) return null;
  return { teamId: idx, team: cfg.factions[idx] };
}

function isRoomReady(room) {
  const cfg = MODE_CFG[room.mode];
  if (room.mode === 'coop') return room.players.size >= 1;
  if (room.allowBots) return [...room.players.values()].some((p) => !p.isBot);
  return room.teams.every((t) => t.length === cfg.teamSize);
}

const teamCounts = (room) => room.teams.map((t) => t.length);

function deliver(p, msg) {
  const s = JSON.stringify(msg);
  if (p.ws && p.ws.readyState === 1) {
    try {
      p.ws.send(s);
      return;
    } catch (e) {
      /* 落到队列 */
    }
  }
  p.queue.push(s);
  if (p.queue.length > 400) p.queue.splice(0, p.queue.length - 400);
  flushWaiters(p);
}

function flushWaiters(p) {
  if (!p.waiters.length) return;
  const msgs = p.queue.splice(0);
  const payload = JSON.stringify({ msgs: msgs.map((s) => JSON.parse(s)), players: publicPlayers(p.room), host: p.room.host, started: p.room.started });
  for (const w of p.waiters.splice(0)) {
    clearTimeout(w.timer);
    w.res(payload);
  }
}

function broadcast(room, msg, exceptId = null) {
  for (const p of room.players.values()) {
    if (p.id === exceptId) continue;
    deliver(p, msg);
  }
}

function sys(room, ev, extra = {}) {
  broadcast(room, { t: 'sys', ev, players: publicPlayers(room), host: room.host, started: room.started, ...extra });
}

function relay(room, from, d) {
  const to = d && d.to;
  // Player status is always single-recipient; never turn a malformed pcc into a room broadcast.
  if (d && d.t === 'pcc' && to == null) return;
  // A life-steal result can only answer a recent basic-hit packet that the
  // server relayed from this attacker to this exact victim.
  if (d && d.t === 'pha') {
    if (!Number.isSafeInteger(d.li) || d.li <= 0 || to == null || !room.players.has(from)) return;
    const key = `${to}:${d.li}`;
    const pending = room.pendingPvpHitAcks.get(key);
    const dealt = Number(d.a);
    if (!pending || pending.from !== to || pending.to !== from || pending.expiresAt <= Date.now() || !Number.isFinite(dealt)) return;
    room.pendingPvpHitAcks.delete(key);
    d = { t: 'pha', to, li: d.li, a: Math.max(0, Math.min(pending.maxDamage, Math.round(dealt))) };
  }
  // Bot hit acknowledgements are single-recipient replies to the room host.
  if (d && d.t === 'bca' && (to !== room.host || !room.players.has(from)
    || !Number.isInteger(d.bi) || !Number.isInteger(d.hi))) return;
  // Bot damage/control events are authoritative only from the room host. The
  // host may be allied with the victim while its Bot is the opposing team, so
  // those events carry a Bot UID and use that team for friendly-fire routing.
  const botCombat = d && ['pdmg', 'pcc'].includes(d.t) && d.bi != null;
  if (botCombat && (from !== room.host
    || !Number.isInteger(Number(d.bi))
    || ![0, 1].includes(Number(d.bt))
    || to == null || !room.players.has(to))) return;
  // Bot spell VFX carry source/team metadata so clients can apply the fog gate
  // to enemy Bot effects even though the packet is relayed from the host player.
  if (d && d.t === 'fx' && d.bi != null && (from !== room.host
    || !Number.isInteger(Number(d.bi)) || ![0, 1].includes(Number(d.bt)))) return;
  // 同队免伤守门：非友伤房间里，队友之间的 pdmg 不转发（避免误伤/恶意）
  if (d && ['pdmg', 'pcc'].includes(d.t) && !room.friendlyFire && !botCombat) {
    const a = room.players.get(from);
    const b = room.players.get(d.to);
    if (a && b && a.teamId != null && a.teamId === b.teamId) return;
  }
  if (d && d.t === 'pdmg' && d.bi == null && d.li != null) {
    const rawDamage = Number(d.a);
    if (!Number.isSafeInteger(d.li) || d.li <= 0 || d.b !== 1 || !Number.isFinite(rawDamage)
      || rawDamage < 0 || to == null || to === from || !room.players.has(from) || !room.players.has(to)) return;
    const now = Date.now();
    for (const [key, pending] of room.pendingPvpHitAcks) {
      if (pending.expiresAt <= now) room.pendingPvpHitAcks.delete(key);
    }
    const key = `${from}:${d.li}`;
    if (room.pendingPvpHitAcks.has(key)) return;
    while (room.pendingPvpHitAcks.size >= 512) {
      room.pendingPvpHitAcks.delete(room.pendingPvpHitAcks.keys().next().value);
    }
    room.pendingPvpHitAcks.set(key, {
      from, to, expiresAt: now + 5000,
      maxDamage: Math.ceil(rawDamage * 2.55 + 2),
    });
  }
  const msg = { t: 'relay', from, d };
  if (to) {
    const p = room.players.get(to);
    if (p) deliver(p, msg);
  } else {
    broadcast(room, msg, from);
  }
}

function removePlayer(room, p, reason = 'leave') {
  if (!room.players.has(p.id)) return;
  room.players.delete(p.id);
  for (const [key, claim] of room.containerClaims) {
    if (claim.playerId === p.id) room.containerClaims.delete(key);
  }
  for (const [key, pending] of room.pendingPvpHitAcks) {
    if (pending.from === p.id || pending.to === p.id) room.pendingPvpHitAcks.delete(key);
  }
  // 从队伍列表中移除
  if (p.teamId != null && room.teams[p.teamId]) {
    const i = room.teams[p.teamId].indexOf(p.id);
    if (i >= 0) room.teams[p.teamId].splice(i, 1);
  }
  if (p.ws) {
    try {
      p.ws.close();
    } catch (e) {
      /* ignore */
    }
  }
  for (const w of p.waiters.splice(0)) {
    clearTimeout(w.timer);
    w.res(JSON.stringify({ msgs: [{ t: 'sys', ev: 'closed', reason }], players: [], host: null }));
  }
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.host === p.id) {
    room.host = room.players.keys().next().value;
    sys(room, 'host', { player: publicPlayers(room).find((x) => x.id === room.host) });
  }
  sys(room, 'leave', { player: { id: p.id, name: p.name } });
}

function joinRoom({ room, name, hero, mode, create, wantTeam, preTeamId, isBot, botProfile }) {
  let r = null;
  if (create) {
    r = makeRoom(mode);
  } else if (room) {
    r = rooms.get(String(room).toUpperCase());
    if (!r) return { error: '房间不存在' };
    if (r.started && r.mode !== 'coop') return { error: '对战已开始' };
    if (r.players.size >= (MAX_PLAYERS[r.mode] || 3)) return { error: '房间已满' };
  } else {
    return { error: '缺少房间号' };
  }
  // 队伍分配：匹配系统预分配优先，否则按 wantTeam / 人数平衡
  let slot = null;
  const cfg = MODE_CFG[r.mode];
  if (preTeamId != null && preTeamId < cfg.teams && r.teams[preTeamId].length < cfg.teamSize) {
    slot = { teamId: preTeamId, team: cfg.factions[preTeamId] };
  }
  if (!slot) slot = assignTeam(r, wantTeam);
  if (!slot) return { error: '房间已满' };
  const id = r.nextId++;
  const p = {
    id,
    name: String(name || '召唤师' + id).slice(0, 16),
    hero: String(hero || 'ezreal').slice(0, 16),
    ws: null,
    queue: [],
    waiters: [],
    lastSeen: Date.now(),
    room: r,
    score: 0,
    team: slot.team,
    teamId: slot.teamId,
    isBot: !!isBot,
    botProfile: botProfile || null,
  };
  r.players.set(id, p);
  r.teams[slot.teamId].push(id);
  if (!r.host) r.host = id;
  r.lastActive = Date.now();
  return {
    id, code: r.code, mode: r.mode, host: r.host, players: publicPlayers(r), seed: r.seed,
    started: r.started, team: p.team, teamId: p.teamId, teams: teamCounts(r), allowBots: r.allowBots,
  };
}

// ---------- HTTP ----------
function readJson(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 512 * 1024) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function sendJson(res, obj, code = 200) {
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(s);
}

function handleApi(req, res, url) {
  const p = url.pathname;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
    res.end();
    return;
  }
  if (p === '/api/rooms' && req.method === 'GET') {
    const list = [];
    for (const r of rooms.values()) {
      if (r.started) continue;
      list.push({
        code: r.code, mode: r.mode, players: r.players.size, max: MAX_PLAYERS[r.mode] || 3,
        host: r.host, teamSizes: teamCounts(r), factions: MODE_CFG[r.mode]?.factions || ['blue'], allowBots: r.allowBots,
      });
    }
    sendJson(res, { rooms: list });
    return;
  }
  if (p === '/api/join' && req.method === 'POST') {
    readJson(req).then((body) => {
      if (!body) return sendJson(res, { error: '请求格式错误' }, 400);
      const out = joinRoom(body);
      if (out.error) return sendJson(res, out, 400);
      const r = rooms.get(out.code);
      const pl = r.players.get(out.id);
      sys(r, 'join', { player: { id: out.id, name: body.name, hero: body.hero, team: pl.team, teamId: pl.teamId, isBot: !!pl.isBot } });
      sendJson(res, out);
    });
    return;
  }
  if (p === '/api/send' && req.method === 'POST') {
    readJson(req).then((body) => {
      const r = body && rooms.get(body.room);
      const pl = r && r.players.get(body.id);
      if (!pl) return sendJson(res, { error: '会话失效' }, 410);
      pl.lastSeen = Date.now();
      r.lastActive = Date.now();
      for (const m of body.msgs || []) handleClientMsg(r, pl, m);
      sendJson(res, { ok: true, players: publicPlayers(r), host: r.host, started: r.started });
    });
    return;
  }
  if (p === '/api/poll' && req.method === 'GET') {
    const r = rooms.get(url.searchParams.get('room'));
    const pl = r && r.players.get(Number(url.searchParams.get('id')));
    if (!pl) return sendJson(res, { error: '会话失效' }, 410);
    pl.lastSeen = Date.now();
    if (pl.queue.length) {
      const msgs = pl.queue.splice(0).map((s) => JSON.parse(s));
      return sendJson(res, { msgs, players: publicPlayers(r), host: r.host, started: r.started });
    }
    const waiter = { res, timer: null };
    waiter.timer = setTimeout(() => {
      const i = pl.waiters.indexOf(waiter);
      if (i >= 0) pl.waiters.splice(i, 1);
      sendJson(res, { msgs: [], players: publicPlayers(r), host: r.host, started: r.started });
    }, 20000);
    pl.waiters.push(waiter);
    req.on('close', () => {
      clearTimeout(waiter.timer);
      const i = pl.waiters.indexOf(waiter);
      if (i >= 0) pl.waiters.splice(i, 1);
    });
    return;
  }
  if (p === '/api/leave' && req.method === 'POST') {
    readJson(req).then((body) => {
      const r = body && rooms.get(body.room);
      const pl = r && r.players.get(body.id);
      if (pl) removePlayer(r, pl, 'leave');
      sendJson(res, { ok: true });
    });
    return;
  }
  // 加入/创建匹配队列（小队：同一 partyId 视为一队）
  if (p === '/api/matchmaking' && req.method === 'POST') {
    readJson(req).then((body) => {
      if (!body) return sendJson(res, { error: '请求格式错误' }, 400);
      const mode = MODE_CFG[body.mode]?.match ? body.mode : null;
      if (!mode) return sendJson(res, { error: '该模式不支持匹配' }, 400);
      let partyId = body.partyId;
      if (!partyId) {
        partyId = newParty();
        parties.set(partyId, { id: partyId, mode, strictParty: !!body.strictParty, members: [], createdAt: Date.now() });
      }
      const party = parties.get(partyId);
      if (!party) return sendJson(res, { error: '小队不存在' }, 400);
      if (party.mode !== mode) return sendJson(res, { error: '小队模式不一致' }, 400);
      if (party.members.length >= TEAM_SIZE[mode]) return sendJson(res, { error: '小队已满' }, 400);
      const ticket = newTicket();
      tickets.set(ticket, {
        ticket, mode, name: String(body.name || '召唤师' + party.members.length).slice(0, 16),
        hero: String(body.hero || 'ezreal').slice(0, 16), partyId,
        joinedAt: Date.now(), expiresAt: Date.now() + MATCH.timeoutMs, matchedRoom: null,
      });
      party.members.push(ticket);
      const q = matchQueues.get(mode) || [];
      q.push(ticket);
      matchQueues.set(mode, q);
      sendJson(res, {
        ticket, partyId, mode, queueSize: q.length, needed: MAX_PLAYERS[mode],
        pollMs: MATCH.pollMs, expiresAt: Date.now() + MATCH.timeoutMs,
      });
    });
    return;
  }
  // 查询匹配状态
  if (p === '/api/matchmaking' && req.method === 'GET') {
    const ticket = url.searchParams.get('ticket');
    const t = tickets.get(ticket);
    if (!t) return sendJson(res, { state: 'expired', queueSize: 0, needed: 0 });
    if (t.matchedRoom) {
      const r = rooms.get(t.matchedRoom);
      if (r) {
        return sendJson(res, {
          state: 'matched', queueSize: 0, needed: MAX_PLAYERS[t.mode], waitMs: 0,
          match: {
            code: r.code, mode: r.mode, seed: r.seed, host: r.host,
            teamId: t.teamId ?? 0, teams: teamCounts(r), players: publicPlayers(r),
          },
        });
      }
    }
    const q = matchQueues.get(t.mode) || [];
    if (Date.now() > t.expiresAt) {
      return sendJson(res, { state: 'bot_fill', queueSize: q.length, needed: MAX_PLAYERS[t.mode], waitMs: MATCH.timeoutMs, hintMs: MATCH.hintBotsMs });
    }
    return sendJson(res, {
      state: 'queued', queueSize: q.length, needed: MAX_PLAYERS[t.mode],
      waitMs: Math.max(0, MATCH.timeoutMs - (Date.now() - (t.joinedAt || Date.now()))), hintMs: MATCH.hintBotsMs,
    });
  }
  // 取消匹配
  if (p === '/api/queue/cancel' && req.method === 'POST') {
    readJson(req).then((body) => {
      const t = tickets.get(body.ticket);
      if (t) {
        const q = matchQueues.get(t.mode) || [];
        const i = q.indexOf(t.ticket);
        if (i >= 0) q.splice(i, 1);
        matchQueues.set(t.mode, q);
        const party = parties.get(t.partyId);
        if (party) {
          const j = party.members.indexOf(t.ticket);
          if (j >= 0) party.members.splice(j, 1);
          if (!party.members.length) parties.delete(t.partyId);
        }
        tickets.delete(t.ticket);
      }
      sendJson(res, { ok: true });
    });
    return;
  }
  // Bot 补位（房主专用）：服务端只插入 isBot 占位记录，不实现 Bot AI
  if (p === '/api/bots/fill' && req.method === 'POST') {
    readJson(req).then((body) => {
      const r = body && rooms.get(body.room);
      const host = r && r.players.get(body.id);
      if (!r || !host || r.host !== host.id) return sendJson(res, { error: '仅房主可补位' }, 403);
      const slots = Array.isArray(body.slots) ? body.slots : [];
      const cfg = MODE_CFG[r.mode];
      for (const s of slots) {
        const preTeamId = Number(s.teamId);
        if (preTeamId < 0 || preTeamId >= cfg.teams) continue;
        const out = joinRoom({ room: r.code, name: s.name || '电脑', hero: s.hero || 'ezreal', preTeamId, isBot: true, botProfile: s.botProfile || null });
        if (!out.error) {
          const bp = r.players.get(out.id);
          sys(r, 'join', { player: { id: out.id, name: bp.name, hero: bp.hero, team: bp.team, teamId: bp.teamId, isBot: true } });
        }
      }
      sendJson(res, { ok: true, players: publicPlayers(r) });
    });
    return;
  }
  sendJson(res, { error: 'not found' }, 404);
}

function handleClientMsg(room, pl, m) {
  if (!m || typeof m !== 'object') return;
  const s = JSON.stringify(m);
  if (s.length > MAX_MSG) return;
  if (m.t === 'hello') {
    if (m.name) pl.name = String(m.name).slice(0, 16);
    if (m.hero) pl.hero = String(m.hero).slice(0, 16);
    sys(room, 'meta', { player: { id: pl.id, name: pl.name, hero: pl.hero, team: pl.team, teamId: pl.teamId } });
    return;
  }
  if (m.t === 'start') {
    if (room.host !== pl.id) return;
    // 人数/队伍校验：未满员时只有 force（非满员开局）或 allowBots（补位）才放行
    if (!isRoomReady(room) && !m.force) {
      const cfg = MODE_CFG[room.mode];
      const need = cfg.teams * cfg.teamSize;
      return deliver(pl, { t: 'sys', ev: 'start_rejected', need, reason: 'not_ready' });
    }
    room.started = true;
    const teams = room.teams.map((ids) => ids.map((id) => {
      const tp = room.players.get(id);
      return tp && { id: tp.id, name: tp.name, hero: tp.hero, team: tp.team, teamId: tp.teamId, isBot: !!tp.isBot };
    }).filter(Boolean));
    sys(room, 'start', { seed: room.seed, mode: room.mode, allowBots: room.allowBots, short: !!m.force, teams });
    return;
  }
  // 房主手动分队
  if (m.t === 'team') {
    if (room.host !== pl.id || room.started) return;
    const cfg = MODE_CFG[room.mode];
    const idx = cfg.factions.indexOf(m.team);
    if (idx < 0 || room.teams[idx].length >= cfg.teamSize) return;
    const target = room.players.get(m.to);
    if (!target) return;
    if (target.teamId != null) {
      const old = room.teams[target.teamId];
      const oi = old ? old.indexOf(target.id) : -1;
      if (oi >= 0) old.splice(oi, 1);
    }
    target.teamId = idx;
    target.team = cfg.factions[idx];
    room.teams[idx].push(target.id);
    sys(room, 'team', { player: { id: target.id, name: target.name, hero: target.hero, team: target.team, teamId: target.teamId } });
    return;
  }
  // 房主切换 Bot 补位
  if (m.t === 'bots') {
    if (room.host !== pl.id) return;
    room.allowBots = !!m.allow;
    sys(room, 'bots', { allowBots: room.allowBots });
    return;
  }
  if (m.t === 'ping') {
    deliver(pl, { t: 'pong', ts: m.ts });
    return;
  }
  if (m.t === 'openClaim') {
    const validId = Number.isSafeInteger(m.id) && m.id >= 0;
    const validNonce = Number.isSafeInteger(m.n) && m.n > 0;
    if (!room.started || !validId || !validNonce) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openDenied', id: m.id, n: m.n, reason: 'invalid' } });
      return;
    }
    const key = String(m.id);
    const now = Date.now();
    for (const [claimKey, claim] of room.containerClaims) {
      if (claim.expiresAt <= now) room.containerClaims.delete(claimKey);
    }
    if (room.openedContainers.has(key)) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openDenied', id: m.id, n: m.n, reason: 'claimed' } });
      return;
    }
    if (room.containerClaims.has(key)) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openDenied', id: m.id, n: m.n, reason: 'busy' } });
      return;
    }
    // A lease gives one player time to roll/apply the loot. Only commit closes
    // the shared container; a disconnect or lost claim cannot permanently lock it.
    room.containerClaims.set(key, { playerId: pl.id, nonce: m.n, expiresAt: now + 30000 });
    deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openGranted', id: m.id, n: m.n } });
    return;
  }
  if (m.t === 'openCommit') {
    if (!Number.isSafeInteger(m.id) || m.id < 0 || !Number.isSafeInteger(m.n) || m.n <= 0) return;
    const key = String(m.id);
    const committed = room.committedContainers.get(key);
    if (committed?.playerId === pl.id && committed.nonce === m.n) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openCommitted', id: m.id, n: m.n } });
      return;
    }
    const claim = room.containerClaims.get(key);
    if (!claim || claim.playerId !== pl.id || claim.nonce !== m.n || claim.expiresAt <= Date.now()) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openCommitDenied', id: m.id, n: m.n } });
      return;
    }
    room.containerClaims.delete(key);
    if (room.openedContainers.has(key)) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openCommitDenied', id: m.id, n: m.n } });
      return;
    }
    room.openedContainers.add(key);
    room.committedContainers.set(key, { playerId: pl.id, nonce: m.n });
    broadcast(room, { t: 'relay', from: pl.id, d: { t: 'open', id: m.id, by: pl.id } }, pl.id);
    deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openCommitted', id: m.id, n: m.n } });
    return;
  }
  if (m.t === 'openStatus') {
    if (!Number.isSafeInteger(m.id) || m.id < 0 || !Number.isSafeInteger(m.n) || m.n <= 0) return;
    const key = String(m.id);
    const committed = room.committedContainers.get(key);
    if (committed?.playerId === pl.id && committed.nonce === m.n) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openCommitted', id: m.id, n: m.n } });
      return;
    }
    const claim = room.containerClaims.get(key);
    if (claim?.playerId === pl.id && claim.nonce === m.n && claim.expiresAt > Date.now()) {
      deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openStatusResult', id: m.id, n: m.n, state: 'claimed' } });
      return;
    }
    deliver(pl, { t: 'relay', from: pl.id, d: { t: 'openStatusResult', id: m.id, n: m.n, state: 'missing' } });
    return;
  }
  if (m.t === 'openCancel') {
    if (!Number.isSafeInteger(m.id) || m.id < 0 || !Number.isSafeInteger(m.n) || m.n <= 0) return;
    const key = String(m.id);
    const claim = room.containerClaims.get(key);
    if (claim?.playerId === pl.id && claim.nonce === m.n) room.containerClaims.delete(key);
    return;
  }
  // These packets are server decisions. A client may only request a claim,
  // commit, or cancel it; it cannot forge grants, acknowledgements, or closure.
  if (['openGranted', 'openDenied', 'openCommitted', 'openCommitDenied', 'openStatusResult'].includes(m.t)) return;
  // The legacy `open` relay is only for item-drop cleanup (string IDs). Numeric
  // raid containers must be closed exclusively through the claim/commit path.
  if (m.t === 'open' && typeof m.id !== 'string') return;
  if (m.t === 'leave') {
    removePlayer(room, pl, 'leave');
    return;
  }
  relay(room, pl.id, m);
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  // Self-host ESM dependencies for browser import maps without a CDN.
  const dependencyRequest = rel.startsWith('/node_modules/');
  const base = dependencyRequest ? NODE_MODULES : PUBLIC;
  const relative = dependencyRequest ? rel.slice('/node_modules/'.length) : rel.replace(/^[/\\]+/, '');
  const file = path.resolve(base, relative);
  const fromBase = path.relative(base, file);
  if (fromBase.startsWith('..') || path.isAbsolute(fromBase)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': rel.startsWith('/vendor/') || dependencyRequest ? 'public, max-age=86400' : 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://x');
  } catch (e) {
    res.writeHead(400);
    res.end();
    return;
  }
  // 子路径部署：剥掉 /game 前缀。不在前缀下的请求保持原样（本地开发 URL_PREFIX 为空）。
  if (URL_PREFIX) url.pathname = stripUrlPrefix(url.pathname);
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  if (url.pathname === '/healthz') {
    res.writeHead(200);
    res.end('ok');
    return;
  }
  serveStatic(req, res, url);
});

// ---------- WebSocket（RFC6455 最小实现） ----------
server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  if (URL_PREFIX) url.pathname = stripUrlPrefix(url.pathname);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  const room = rooms.get(url.searchParams.get('room'));
  const pl = room && room.players.get(Number(url.searchParams.get('id')));
  if (!pl) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '\r\n'].join('\r\n'));
  socket.setNoDelay(true);
  pl.ws = { readyState: 1, send: (s) => sendFrame(socket, s), close: () => socket.end() };
  pl.lastSeen = Date.now();
  // 补发队列中积压的消息
  if (pl.queue.length) {
    const msgs = pl.queue.splice(0);
    for (const s of msgs) pl.ws.send(s);
  }
  let buf = Buffer.alloc(0);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (pl.ws && pl.ws.readyState === 1) pl.ws = null;
    try {
      socket.destroy();
    } catch (e) {
      /* ignore */
    }
  };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0], b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const hi = buf.readUInt32BE(2);
        if (hi !== 0) return close();
        len = buf.readUInt32BE(6);
        off = 10;
      }
      if (len > MAX_MSG) return close();
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const mask = buf.subarray(off, off + 4);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      }
      buf = buf.subarray(need);
      if (op === 8) return close();
      if (op === 9) {
        sendFrame(socket, payload.toString('utf8'), 0x0a);
        continue;
      }
      if (op === 1 && fin) {
        let m = null;
        try {
          m = JSON.parse(payload.toString('utf8'));
        } catch (e) {
          continue;
        }
        pl.lastSeen = Date.now();
        if (room.players.has(pl.id)) handleClientMsg(room, pl, m);
      }
    }
  });
  socket.on('close', close);
  socket.on('error', close);
});

function sendFrame(socket, str, opcode = 0x01) {
  const data = Buffer.from(str, 'utf8');
  const len = data.length;
  let head;
  if (len < 126) {
    head = Buffer.allocUnsafe(2);
    head[1] = len;
  } else if (len < 65536) {
    head = Buffer.allocUnsafe(4);
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.allocUnsafe(10);
    head[1] = 127;
    head.writeUInt32BE(0, 2);
    head.writeUInt32BE(len, 6);
  }
  head[0] = 0x80 | opcode;
  try {
    socket.write(Buffer.concat([head, data]));
  } catch (e) {
    /* ignore */
  }
}

// ---------- 匹配 tick（Node 单线程，同步无 await，防重入） ----------
function matchTick() {
  if (matchTicking) return;
  matchTicking = true;
  try {
    const now = Date.now();
    for (const [mode] of Object.entries(MODE_CFG)) {
      const cfg = MODE_CFG[mode];
      if (!cfg.match) continue;
      const q = matchQueues.get(mode) || [];
      const live = q.filter((ticket) => {
        const t = tickets.get(ticket);
        if (!t || t.matchedRoom) return false;
        if (t.expiresAt <= now) {
          // 超时不立即删除：标记 bot_fill，由客户端决定补位或解散
          return true;
        }
        return true;
      });
      const need = MAX_PLAYERS[mode];
      if (live.length >= need) {
        // 取前 need 张票（同一 party 尽量连续），创建房间并按 teamId 分配
        const picked = pickGroup(live, cfg).slice(0, need);
        const room = makeRoom(mode);
        room.queueSource = 'matchmaking';
        room.matchTicketIds = picked.slice();
        picked.forEach((ticket, i) => {
          const t = tickets.get(ticket);
          const teamId = Math.floor(i / cfg.teamSize);
          const out = joinRoom({ room: room.code, name: t.name, hero: t.hero, preTeamId: teamId });
          t.matchedRoom = room.code;
          t.teamId = out.teamId != null ? out.teamId : teamId;
          if (out.error) console.warn('match join failed', out.error);
        });
        sys(room, 'queue', { ev: 'matched', code: room.code, teams: teamCounts(room) });
        // 从队列移除已匹配票
        for (const ticket of picked) {
          const i = live.indexOf(ticket);
          if (i >= 0) live.splice(i, 1);
        }
      }
      matchQueues.set(mode, live);
    }
  } finally {
    matchTicking = false;
  }
}

// 同一 party 的票尽量连续（整队对整队），否则按入队顺序
function pickGroup(live, cfg) {
  const byParty = new Map();
  for (const ticket of live) {
    const t = tickets.get(ticket);
    if (!t) continue;
    const key = t.partyId || ticket;
    if (!byParty.has(key)) byParty.set(key, []);
    byParty.get(key).push(ticket);
  }
  const out = [];
  for (const arr of byParty.values()) out.push(...arr);
  return out;
}

// ---------- 清理 ----------
setInterval(() => {
  const now = Date.now();
  for (const r of [...rooms.values()]) {
    for (const p of [...r.players.values()]) {
      if (p.isBot) continue; // Bot 无心跳，跳过 idle 判定
      const idle = now - p.lastSeen;
      const limit = p.ws ? 90 * 1000 : 35 * 1000;
      if (idle > limit) removePlayer(r, p, 'timeout');
    }
    const humans = [...r.players.values()].some((p) => !p.isBot);
    if (now - r.lastActive > 15 * 60 * 1000 && (!humans || r.players.size === 0)) rooms.delete(r.code);
  }
}, 5000);

setInterval(matchTick, MATCH.tickMs);

// 双栈监听：本机 localhost 优先解析到 IPv6 (::1)，只绑 0.0.0.0 会让
// powershell/预览面板的 localhost 探测先连 ::1 失败再回退 IPv4，耗时数秒
// 触发 SCAN_INCOMPLETE timeout。省略 host 让 Node 绑定 :: 并同时接受 IPv4。
server.listen(PORT, () => {
  console.log(`暗影峡谷联机服务已启动: http://localhost:${PORT} (IPv4 + IPv6 双栈)`);
});
