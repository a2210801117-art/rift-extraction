// 美术评审证据：实际游戏镜头（白天水面 + 暗色地面），特效触发前/中/后
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('./shots/review', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1500);
await page.evaluate(() => { window.__game.manual = true; });

const step = (n) => page.evaluate((n) => {
  const g = window.__game, r = g.raid;
  for (let i = 0; i < n; i++) {
    r.fx.update(1 / 30, r.camera, 1280, 720);
    r.fx.particles.update(1 / 30);
    for (const e of r.fx.effects) { e.t += 1 / 30; if (e.onUpdate) e.onUpdate(e); }
  }
  g.renderer.render(r.scene, r.camera);
}, n);

// 场景 A：白天水面（玩家初始位置）
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player.pos;
  r.camera.position.set(p.x, 10, p.z + 13);
  r.camera.lookAt(p.x, 1.5, p.z - 4);
  r.camera.updateMatrixWorld(); g.renderer.render(r.scene, r.camera);
});
await page.screenshot({ path: './shots/review/water-before.png' });

// 玩家前方触发一组特效
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player.pos, fx = r.fx;
  fx.clear();
  const x = p.x + 2, z = p.z - 5;
  fx.flash(x, 1.5, z, 3.2, 0.5, 0xffe27a);
  fx.ring(x, z, 1, 4, 0.5, 0x0ac8b9);
  fx.burst(x, 1.4, z, 0xff5a4a, 18, 6, 0.6, 6);
  fx.named('holy/smite', x + 3, 2, z - 2, { fit: 5, color: 0xffe27a });
});
await step(4);
await page.screenshot({ path: './shots/review/water-mid.png' });
await step(14);
await page.screenshot({ path: './shots/review/water-after.png' });

// 场景 B：暗色地面（不传送玩家，改相机对准树林墙根，特效仍在玩家前方空地）
await page.evaluate(() => {
  const g = window.__game, r = g.raid, fx = r.fx;
  fx.clear();
  const p = r.player.pos;
  // 低机位、朝向左侧树林墙，背景是暗色岩壁/树林
  r.camera.position.set(p.x + 6, 6.5, p.z + 9);
  r.camera.lookAt(p.x - 4, 1.6, p.z - 6);
  r.camera.updateMatrixWorld(); g.renderer.render(r.scene, r.camera);
  window.__reviewAt = { x: p.x, z: p.z };
});
await page.screenshot({ path: './shots/review/dark-before.png' });
await page.evaluate(() => {
  const g = window.__game, r = g.raid, fx = r.fx, at = window.__reviewAt;
  fx.flash(at.x, 1.5, at.z - 5, 3, 0.5, 0x8a5cff);
  fx.ring(at.x, at.z - 5, 1, 4, 0.5, 0x8a5cff);
  fx.burst(at.x, 1.4, at.z - 5, 0x4aa8ff, 18, 6, 0.6, 6);
});
await step(4);
await page.screenshot({ path: './shots/review/dark-mid.png' });
await step(14);
await page.screenshot({ path: './shots/review/dark-after.png' });
console.log('saved 6 review screenshots to shots/review/');
await browser.close();
