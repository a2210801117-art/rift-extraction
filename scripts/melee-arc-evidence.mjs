// 近战判定扇区对齐验证（按角色侧逐帧实测的武器扫掠角）
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
const PORT = Number(process.env.PORT) || 5391;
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

const testHero = async (heroId) => {
  await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', cache: false });
  await p.waitForSelector('#lobby:not(.hidden)');
  await p.evaluate((h) => { window.__game.profile.hero = h; window.__game.profile.tutorial = true; window.__game.profile.tutorialTower = true; window.__game.startRaid(); }, heroId);
  await new Promise((r) => setTimeout(r, 1700));
  return p.evaluate((h) => {
    const g = window.__game, r = g.raid, pl = r.player;
    g.manual = true;
    window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n && r.state !== 'ended'; i++) { r.update(dt, g.input); g.input.endFrame(); } };
    // 找一个敌人放到指定相对角度
    const probe = (deg) => {
      const cand = r.enemies.find((e) => e.alive && !e.friendly && !e.def?.structure);
      if (!cand) return null;
      const rad = deg * Math.PI / 180;
      pl.pos.x = 0; pl.pos.z = 0; pl.yaw = 0;
      cand.pos.x = Math.sin(rad) * 2.2; cand.pos.z = Math.cos(rad) * 2.2;
      cand.hp = 99999; cand.maxHp = 99999;
      const before = cand.hp;
      pl.atkTimer = 0;
      g.input.mouseDown = true;
      pl.tryAttack(g.input);
      g.input.mouseDown = false;
      return before - cand.hp > 0;
    };
    // 盖伦：武器 23:30 放大倾斜后实测 -11.3° ~ +89.8°，判定上限抬到 +91.7°；
    // 蕾欧娜的准星豁免收窄到 ±2.3°。
    const res = {};
    for (const deg of [-70, -50, -30, -15, 0, 2, 5, 20, 40, 55, 70, 85, 90]) res[deg] = probe(deg);
    return { hero: h, hits: res, arc: h === 'garen' ? '[-24.6°, +91.7°]' : h === 'leona' ? '[-40.7°, +2.3°]' : '[-57.3°, +57.3°]' };
  }, heroId);
};

const out = {};
out.garen = await testHero('garen');
out.leona = await testHero('leona');
out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close(); if (server) server.kill();
