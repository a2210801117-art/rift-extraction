// 美术冒烟：开局并触发一批特效，截图检查 pixelfx 渲染
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5173;
const URL = `http://127.0.0.1:${PORT}/`;
const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console.error: ' + m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1500);
await page.evaluate(() => {
  window.__game.manual = true;
});
const step = (n) =>
  page.evaluate((k) => {
    const g = window.__game;
    for (let i = 0; i < k; i++) g.raid.update(0.05, g.input);
  }, n);
await step(6);

// 沿相机前方近距离摆一排特效（都在视野内、且不被岩壁遮挡）
await page.evaluate(() => {
  const r = window.__game.raid, p = r.player, fx = r.fx;
  const fw = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
  const rt = { x: -Math.cos(p.yaw), z: Math.sin(p.yaw) };
  const at = (d, side = 0) => ({ x: p.pos.x + fw.x * d + rt.x * side, z: p.pos.z + fw.z * d + rt.z * side });
  const a = at(4.5, -4.2);
  fx.ring(a.x, a.z, 1, 2.2, 0.5, 0x0ac8b9);
  const b = at(4.5, -1.4);
  fx.flash(b.x, 1.6, b.z, 1.5, 0.5, 0xffe27a);
  const c = at(4.5, 1.4);
  fx.burst(c.x, 1.4, c.z, 0xff5a4a, 20, 6, 0.5, 6);
  const d = at(4.5, 4.2);
  fx.named('holy/smite', d.x, 1.8, d.z, { fit: 4.5 });
  const e = at(7, -2.6);
  fx.named('shadow/void-orb', e.x, 2.0, e.z, { fit: 3.2, life: 2 });
  const f = at(7, 2.6);
  fx.disc(f.x, f.z, 2.2, 1.2, 0x8a5cff);
  const g = at(3, 0);
  fx.beam(g.x - rt.x * 2.4, 2.6, g.z - rt.z * 2.4, g.x + rt.x * 2.4, 2.6, g.z + rt.z * 2.4, 0.8, 0.7, 0xfff2a8);
  const h = at(9, 0);
  fx.telegraphCircle(h.x, h.z, 3.2, 1.4, 0xff3b30);
});
await step(5);
await page.screenshot({ path: `${OUT}/art-1.png` });
await step(6);
await page.screenshot({ path: `${OUT}/art-2.png` });

const stat = await page.evaluate(() => {
  const r = window.__game.raid;
  return { pfx: r.fx.pfx.count, labels: r.fx.labels.length, enemies: r.enemies.length };
});
console.log('状态:', JSON.stringify(stat));
if (errors.length) {
  console.log('页面错误:');
  for (const e of errors.slice(0, 20)) console.log('  ' + e);
}
await browser.close();
process.exit(errors.length ? 1 : 0);
