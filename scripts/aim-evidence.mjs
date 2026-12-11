// 瞄准重构验证：准星指向谁，就打谁。
// 场景：一座敌方防御塔 + 一个小兵（小兵血量更低、离得更近，正是旧逻辑会抢走目标的情形）。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5321;
const isOpen = () => new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); res(true); }); s.on('error', () => res(false)); });
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}
fs.mkdirSync('./shots/ux-review', { recursive: true });
const out = {};
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
const p = await b.newPage();
await p.setCacheEnabled(false);
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', cache: false });
await p.waitForSelector('#lobby:not(.hidden)');
await p.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1500));

out.result = await p.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  // 挑一座敌方塔和一个敌方小兵，把玩家放到塔前
  const towers = r.enemies.filter((e) => e.def && e.def.structure && !e.friendly && e.alive);
  const tower = towers[0];
  if (!tower) return { error: 'no enemy tower found' };

  // 把玩家挪到塔正前方 14 米，面向塔
  const ang = Math.PI * 0.25;
  p.pos.x = tower.pos.x + Math.sin(ang) * 14;
  p.pos.z = tower.pos.z + Math.cos(ang) * 14;
  // 相机朝塔
  const lookYaw = Math.atan2(tower.pos.x - p.pos.x, tower.pos.z - p.pos.z);
  p.yaw = lookYaw;
  p.pitch = -0.06;
  // 用真实第三人称相机，别手动钉在玩家身上（否则相机→目标向量会几乎重合）
  r.updateCamera(0.016);

  const near = r.camForward();
  const camYaw = Math.atan2(near.x, near.z);

  const res = {};

  // ① 准星对准塔 → 应锁定塔
  p.yaw = camYaw;
  r.getAimPoint();
  res.aimAtTower = r.aimLocked ? (r.aimLocked.def && r.aimLocked.def.structure ? 'tower' : 'other') : 'none';

  // ② 造一个"更近、血更少"的小兵，放在准星外侧 35°，验证准星外的小兵不会被抢走。
  //    这正是旧逻辑（按血量升序全局吸附）会失败的情形。
  r.summonMinions(p.pos.x + Math.sin(camYaw + 0.62) * 6, p.pos.z + Math.cos(camYaw + 0.62) * 6, 1);
  const minion = r.enemies.filter((e) => e.isMinion && e.alive).slice(-1)[0];
  res.minionFound = !!minion;
  if (minion) {
    const side = 0.62; // ~35°
    minion.pos.x = p.pos.x + Math.sin(camYaw + side) * 6;
    minion.pos.z = p.pos.z + Math.cos(camYaw + side) * 6;
    minion.hp = 1;
    res.aimAtTowerWithWeakMinionBeside = (r.getAimPoint(), r.aimLocked ? (r.aimLocked.def && r.aimLocked.def.structure ? 'tower' : 'other') : 'none');

    // ③ 准星转到小兵身上 → 应锁定小兵
    p.yaw = camYaw + side;
    r.updateCamera(0.016);
    r.getAimPoint();
    res.aimAtMinion = r.aimLocked === minion ? 'minion' : (r.aimLocked ? 'other' : 'none');
    p.yaw = camYaw;
  }

  // ④ 准星朝天（背对一切）→ 不应锁定任何东西
  p.yaw = camYaw + Math.PI;
  r.updateCamera(0.016);
  r.getAimPoint();
  res.aimAway = r.aimLocked ? 'locked' : 'none';

  p.yaw = camYaw;
  r.updateCamera(0.016);
  res.camPos = [r.camera.position.x, r.camera.position.y, r.camera.position.z].map((v) => +v.toFixed(2));
  res.tolDeg = +(0.16 * 180 / Math.PI).toFixed(1);
  return res;
});

// 实战：准星对着塔连续普攻，看塔血有没有掉
out.towerDamage = await p.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n && r && r.state !== 'ended'; i++) { r.update(dt, g.input); g.input.endFrame(); } };
  const tower = r.enemies.find((e) => e.def && e.def.structure && !e.friendly && e.alive);
  if (!tower) return { error: 'no tower' };
  p.pos.x = tower.pos.x + Math.sin(Math.PI * 0.25) * 14;
  p.pos.z = tower.pos.z + Math.cos(Math.PI * 0.25) * 14;
  p.yaw = Math.atan2(tower.pos.x - p.pos.x, tower.pos.z - p.pos.z);
  p.pitch = -0.05;
  p.hp = p.maxHp = 99999; // 只测输出，不被塔反杀
  const before = tower.hp;
  g.input.mouseDown = true;
  window.__step(90);
  g.input.mouseDown = false;
  window.__step(10);
  return { before, after: Math.round(tower.hp), dealt: Math.round(before - tower.hp), locked: r.aimLocked ? (r.aimLocked.def && r.aimLocked.def.structure ? 'tower' : 'other') : 'none' };
});

out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await p.screenshot({ path: './shots/ux-review/06-aim-tower.png' });
await b.close();
if (server) server.kill();
