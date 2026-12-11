// 轻量场景截图：只看地图建模效果，不跑特效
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
// 俯瞰视角看岩壁与地面
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player.pos;
  r.camera.position.set(p.x, 16, p.z + 12);
  r.camera.lookAt(p.x, 1, p.z - 8);
  r.camera.updateMatrixWorld();
  g.renderer.render(r.scene, r.camera);
});
await page.screenshot({ path: './shots/map-overview.png' });
console.log('saved map-overview.png');
await browser.close();
