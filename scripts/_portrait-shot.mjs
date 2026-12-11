// 临时取证：技能栏角色立绘改为竖长方形铺满后的实际渲染
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('shots/portrait', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1600);
await page.evaluate(() => {
  const m = document.getElementById('modal');
  if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
  const an = document.getElementById('announce'); if (an) an.innerHTML = '';
});
await wait(300);

const info = await page.evaluate(() => {
  const p = document.getElementById('portrait');
  const img = document.querySelector('#portraitIcon img');
  const cs = getComputedStyle(p), is = img ? getComputedStyle(img) : null;
  return {
    portraitBox: (() => { const b = p.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; })(),
    borderRadius: cs.borderRadius,
    border: cs.border,
    imgSrc: img?.getAttribute('src') || '',
    imgComplete: img?.complete || false,
    natural: img ? { w: img.naturalWidth, h: img.naturalHeight } : null,
    objectFit: is?.objectFit || '',
    objectPosition: is?.objectPosition || '',
    renderedBox: img ? (() => { const b = img.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; })() : null,
    bottomBox: (() => { const b = document.getElementById('bottom').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })(),
  };
});

const clipOf = async (sel, pad = 6) => page.evaluate((s, p) => {
  const b = document.querySelector(s)?.getBoundingClientRect();
  if (!b) return null;
  return { x: Math.max(0, Math.floor(b.x - p)), y: Math.max(0, Math.floor(b.y - p)), width: Math.ceil(b.width + p * 2), height: Math.ceil(b.height + p * 2) };
}, sel, pad);

const bottomClip = await clipOf('#bottom', 8);
if (bottomClip) await page.screenshot({ path: 'shots/portrait/01-bottom.png', clip: bottomClip });
const portraitClip = await clipOf('#portrait', 4);
if (portraitClip) await page.screenshot({ path: 'shots/portrait/02-portrait-zoom.png', clip: portraitClip });
await page.screenshot({ path: 'shots/portrait/03-full.png' });

console.log(JSON.stringify({ info, errors }, null, 2));
await browser.close();
