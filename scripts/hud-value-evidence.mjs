// 验证：① 开箱显示估值 ② 结算显示单件估值与合计 ③ 底部 HUD 非战斗淡出、交战恢复
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
const PORT = Number(process.env.PORT) || 5351;
const isOpen = () => new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); res(true); }); s.on('error', () => res(false)); });
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}
fs.mkdirSync('./shots/ux-review', { recursive: true });
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 1280, height: 720 } });
const p = await b.newPage(); await p.setCacheEnabled(false);
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', cache: false });
await p.waitForSelector('#lobby:not(.hidden)');
await p.evaluate(() => { window.__game.profile.tutorial = true; window.__game.profile.tutorialTower = true; window.__game.startRaid(); });
await new Promise((r) => setTimeout(r, 1600));
await p.evaluate(() => {
  const g = window.__game, r = g.raid; g.manual = true;
  window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n && r.state !== 'ended'; i++) { r.update(dt, g.input); g.input.endFrame(); } };
  window.__ui = () => g.ui.updateHud(r, 0.05);
  window.__step(10); window.__ui();
});
const out = {};
// ① HUD 非战斗淡出
out.hudIdle = await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  r.player.combatT = 99; window.__ui();
  const idle = document.getElementById('bottom').classList.contains('idle');
  const op = getComputedStyle(document.getElementById('bottom')).opacity;
  r.player.combatT = 0; window.__ui();
  const afterCombat = document.getElementById('bottom').classList.contains('idle');
  return { idleWhenNoCombat: idle, opacityIdle: op, idleAfterCombat: afterCombat };
});

// ② 开箱估值
await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  const c = r.containers.find((x) => !x.opened && x.table);
  r.player.pos.x = c.x + 2; r.player.pos.z = c.z + 1.5;
  r.interact(); window.__step(240);
});
await new Promise((r) => setTimeout(r, 7000));
out.lootPrice = await p.evaluate(() => {
  const rows = [...document.querySelectorAll('#lootpopup .row.reveal small')].map((x) => x.textContent.trim());
  return { rows: rows.slice(0, 3), hasPriceWord: rows.some((t) => /金币/.test(t)) };
});
await p.screenshot({ path: './shots/ux-review/12-loot-price.png' });
await p.evaluate(() => { document.querySelector('.loot-select-all')?.click(); document.querySelector('.loot-take-selected')?.click(); });
await new Promise((r) => setTimeout(r, 500));

// ③ 结算估值
await p.evaluate(() => window.__game.raid.finish('extract'));
await new Promise((r) => setTimeout(r, 900));
out.results = await p.evaluate(() => {
  const res = document.getElementById('results');
  const vals = [...(res?.querySelectorAll('.res-loot-val') || [])].map((x) => x.textContent.trim());
  const sum = res?.querySelector('.res-loot-sum')?.textContent.trim() || '';
  const total = res?.querySelector('.res-total')?.textContent.replace(/\s+/g, ' ').trim() || '';
  return { perItemValues: vals, sumLine: sum, totalLine: total.slice(0, 160) };
});
await p.screenshot({ path: './shots/ux-review/13-results-value.png' });
out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close(); if (server) server.kill();
