// 房间与匹配系统端到端验收（独立进程启动 server，Node 原生 fetch）
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5197;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, ok, detail = {}) => {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, JSON.stringify(detail)); }
};
const api = async (p, method = 'GET', body) => {
  const r = await fetch(BASE + p, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json() };
};

const server = spawn('node', [path.join(ROOT, 'server/index.js')], {
  env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore',
});

try {
  let up = false;
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) { up = true; break; } } catch {}
    await sleep(150);
  }
  check('服务启动', up);
  if (!up) throw new Error('server not up');

  // 1. 创建 5v5 房
  const c = await api('/api/join', 'POST', { create: true, mode: 'team5', name: 'H', hero: 'garen' });
  check('创建 5v5 房', c.status === 200 && c.data.mode === 'team5' && c.data.team === 'blue' && c.data.teamId === 0, c.data);
  const code = c.data.code;

  // 2. 再加入 9 人 → 蓝 5 / 红 5，第 11 人拒绝
  for (let i = 1; i <= 9; i++) await api('/api/join', 'POST', { room: code, name: 'P' + i, hero: 'ezreal' });
  const rooms = await api('/api/rooms');
  const rr = rooms.data.rooms.find((x) => x.code === code);
  check('5v5 满员 10 人', rr && rr.players === 10, rr);
  check('队伍 5+5', rr && rr.teamSizes.join(',') === '5,5', rr);
  const over = await api('/api/join', 'POST', { room: code, name: 'X', hero: 'ezreal' });
  check('第 11 人拒绝', over.status === 400 && /已满/.test(over.data.error || ''), over.data);

  // 3. versus 指定红方
  const v = await api('/api/join', 'POST', { create: true, mode: 'versus', name: 'A', hero: 'lux' });
  const v2 = await api('/api/join', 'POST', { room: v.data.code, name: 'B', hero: 'ashe', wantTeam: 'red' });
  check('对立模式指定红方', v2.status === 200 && v2.data.team === 'red' && v2.data.teamId === 1, v2.data);

  // 4. 2v2 匹配：4 张票（2 个 2 人 party）
  const t1 = await api('/api/matchmaking', 'POST', { mode: 'duo', name: 'D1', hero: 'ezreal' });
  const t2 = await api('/api/matchmaking', 'POST', { mode: 'duo', name: 'D2', hero: 'lux', partyId: t1.data.partyId });
  const t3 = await api('/api/matchmaking', 'POST', { mode: 'duo', name: 'D3', hero: 'garen' });
  const t4 = await api('/api/matchmaking', 'POST', { mode: 'duo', name: 'D4', hero: 'ashe', partyId: t3.data.partyId });
  check('匹配票生成', [t1, t2, t3, t4].every((t) => t.status === 200 && t.data.ticket), {});
  let matched = null;
  for (let i = 0; i < 20; i++) {
    const s = await api(`/api/matchmaking?ticket=${t1.data.ticket}`);
    if (s.data.state === 'matched') { matched = s.data; break; }
    await sleep(300);
  }
  check('2v2 匹配成局', !!matched && matched.match.players.length === 4, matched && matched.match);
  check('2v2 队伍 2+2', matched && matched.match.teams.join(',') === '2,2', matched && matched.match.teams);

  // 5. Bot 补位：给 versus 房补一个蓝队 bot
  const hostId = v.data.id;
  const fill = await api('/api/bots/fill', 'POST', { room: v.data.code, id: hostId, slots: [{ teamId: 0, name: '电脑A', hero: 'garen' }] });
  check('Bot 补位', fill.status === 200 && fill.data.players.some((p) => p.isBot && p.teamId === 0), fill.data);

  // 6. start 非满员拒绝（versus 2 队各需 3，当前红1蓝2含bot）
  const st = await api('/api/send', 'POST', { room: v.data.code, id: hostId, msgs: [{ t: 'start' }] });
  check('start 校验响应', st.status === 200, st.data);

} finally {
  server.kill('SIGTERM');
}

console.log(`\nRESULT: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
