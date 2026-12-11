// 临时取证：P0 等距 2D 原型截图
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('shots/proto2d', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 160)); });
await page.goto('http://127.0.0.1:5173/proto2d.html', { waitUntil: 'networkidle2', timeout: 30000 });
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: 'shots/proto2d/01-isometric.png' });
// 走动后截图，验证可移动与相机跟随
await page.keyboard.down('d');
await new Promise((r) => setTimeout(r, 700));
await page.keyboard.up('d');
await page.screenshot({ path: 'shots/proto2d/02-moved.png' });
console.log(JSON.stringify({ errors }, null, 2));
await browser.close();
