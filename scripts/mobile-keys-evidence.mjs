// 手机端补齐 M / Y / B 三个触屏键的验证（真机尺寸 844×390）
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
const PORT = Number(process.env.PORT) || 5361;
const isOpen = () => new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); res(true); }); s.on('error', () => res(false)); });
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}
fs.mkdirSync('./shots/ux-review', { recursive: true });
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
});
const p = await b.newPage();
await p.setCacheEnabled(false);
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', cache: false });
await p.waitForSelector('#lobby:not(.hidden)');
await p.evaluate(() => { window.__game.profile.tutorial = true; window.__game.profile.tutorialTower = true; window.__game.startRaid(); });
await new Promise((r) => setTimeout(r, 1800));

const out = {};
// 0) 三个键是否存在、是否在视口内、彼此不重叠、不压住摇杆
out.layout = await p.evaluate(() => {
  const ids = ['touchBigmap', 'touchOracle', 'touchRecall', 'touchBag', 'touchAttack', 'moveJoystick'];
  const R = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), display: cs.display, visible: cs.visibility !== 'hidden' && b.width > 0 }; };
  const r = {}; ids.forEach((id) => { r[id] = R(id); });
  const inView = Object.entries(r).filter(([, v]) => v).map(([k, v]) => ({ k, inside: v.x >= 0 && v.y >= 0 && v.x + v.w <= innerWidth && v.y + v.h <= innerHeight }));
  const ov = (a, b) => { if (!a || !b) return 0; const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return ox * oy; };
  return { rects: r, inView, overlapJoystick: ov(r.moveJoystick, r.touchBigmap) + ov(r.moveJoystick, r.touchOracle) + ov(r.moveJoystick, r.touchRecall), overlapAttack: ov(r.touchAttack, r.touchRecall) };
});
await p.screenshot({ path: './shots/ux-review/14-mobile-keys.png' });

// 1) 点「地图 M」→ 大地图打开
const tap = async (id) => {
  const box = await p.evaluate((i) => { const e = document.getElementById(i); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, id);
  await p.touchscreen.tap(box.x, box.y);
  await new Promise((r) => setTimeout(r, 350));
};
await tap('touchBigmap');
out.bigmap = await p.evaluate(() => !document.getElementById('bigmap').classList.contains('hidden'));
await p.screenshot({ path: './shots/ux-review/15-mobile-bigmap.png' });
await tap('touchBigmap');
out.bigmapClosed = await p.evaluate(() => document.getElementById('bigmap').classList.contains('hidden'));

// 2) 点「回城 B」→ 进入 6 秒引导
await tap('touchRecall');
out.recall = await p.evaluate(() => {
  const r = window.__game.raid;
  return { channel: !!r.player.channel, isRecall: !!(r.player.channel && r.player.channel.recall), dur: r.player.channel?.dur };
});

// 3) 点「先知 Y」→ 未拥有时应有明确提示（不是静默）
out.oracle = await p.evaluate(async () => {
  const r = window.__game.raid;
  r.player.channel = null;
  r.player.augments = r.player.augments.filter((a) => a !== 'oracle_eye');
  document.getElementById('toast').textContent = '';
  return { augs: r.player.augments.length };
});
await tap('touchOracle');
out.oracleToast = await p.evaluate(() => document.getElementById('toast').textContent);

// 4) 授予先知之眼后点 Y → 真正的全图揭示
await p.evaluate(() => { window.__game.raid.player.augments.push('oracle_eye'); window.__game.raid.player.oracleEyeCd = 0; });
const beforeReveal = await p.evaluate(() => window.__game.raid.globalRevealT);
await tap('touchOracle');
out.oracleReveal = await p.evaluate((b) => ({ before: b, after: window.__game.raid.globalRevealT, cd: window.__game.raid.player.oracleEyeCd }), beforeReveal);

out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close();
if (server) server.kill();
