// 临时对比：宽扁面板下 object-position 纵向值对露出部位的影响
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('shots/portrait/pos', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1600));
await page.evaluate(() => {
  const m = document.getElementById('modal');
  if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
  const an = document.getElementById('announce'); if (an) an.innerHTML = '';
});
const clip = await page.evaluate(() => {
  const b = document.getElementById('bottom').getBoundingClientRect();
  return { x: Math.floor(b.x - 8), y: Math.floor(b.y - 8), width: Math.ceil(b.width + 16), height: Math.ceil(b.height + 16) };
});
for (const pos of ['68% 0%', '68% 8%', '68% 16%', '68% 30%', '68% 50%']) {
  await page.evaluate((p) => { document.querySelector('#portraitIcon img').style.objectPosition = p; }, pos);
  const name = pos.replace(/[^0-9]/g, '_');
  await page.screenshot({ path: `shots/portrait/pos/${name}.png`, clip });
}
await browser.close();
console.log('done');
