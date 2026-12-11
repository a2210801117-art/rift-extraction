// 诊断方形白块来源：分别截图 pixelfx 层 / 几何层 / 两者叠加
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('./shots', { recursive: true });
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

const setup = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player.pos;
  // 固定相机，正对玩家前方空地
  r.camera.position.set(p.x, 10, p.z + 13);
  r.camera.lookAt(p.x, 1.5, p.z - 4);
  r.camera.updateMatrixWorld();
  window.__diag = { x: p.x + 2, z: p.z - 4 };
  return { x: p.x, z: p.z };
});
console.log('player', JSON.stringify(setup));

// 三种模式：only-pfx / only-geo / both
for (const mode of ['only-pfx', 'only-geo', 'both']) {
  await page.evaluate((m) => {
    const g = window.__game, r = g.raid, fx = r.fx;
    const { x, z } = window.__diag;
    fx.clear();
    // 暂存原方法
    if (!fx.__orig) fx.__orig = { pulseOrb: fx.pulseOrb, shockRing: fx.shockRing, spawn: fx.pfx.spawn.bind(fx.pfx) };
    fx.pulseOrb = m === 'only-pfx' ? () => {} : fx.__orig.pulseOrb;
    fx.shockRing = m === 'only-pfx' ? () => {} : fx.__orig.shockRing;
    fx.pfx.spawn = m === 'only-geo' ? () => null : fx.__orig.spawn;
    // 触发 smite
    fx.named('holy/smite', x, 2.0, z, { fit: 5, life: 2.8 });
    // 推进到 0.5s（白块出现时刻）
    for (let k = 0; k < 10; k++) fx.pfx.update(0.05, r.camera);
    for (const e of fx.effects) { e.t += 0.5; if (e.onUpdate) e.onUpdate(e); }
    g.renderer.render(r.scene, r.camera);
  }, mode);
  await page.screenshot({ path: `./shots/white-${mode}.png` });
  console.log('saved', mode);
}
await browser.close();
