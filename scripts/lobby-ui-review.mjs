import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const out = 'shots/ux-review/live';
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const viewport of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'landscape', width: 844, height: 390 }]) {
  const page = await browser.newPage();
  await page.setViewport({ width: viewport.width, height: viewport.height, isMobile: viewport.name === 'landscape', hasTouch: viewport.name === 'landscape' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  await page.screenshot({ path: `${out}/${viewport.name}.png`, fullPage: true });
  const layout = await page.evaluate(() => Object.fromEntries(['#lobby header', '#lobbyMain', '.home-art', '.home-panel', '.home-rail', '.home-strip', '.home-card .hc-ic', '.home-card .hc-ic .ai-skill-illustration'].map((selector) => {
    const el = document.querySelector(selector), r = el?.getBoundingClientRect();
    const s = el ? getComputedStyle(el) : null;
    return [selector, r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), scrollW: el.scrollWidth, scrollH: el.scrollHeight, display: s.display, background: s.backgroundImage, visibility: s.visibility, opacity: s.opacity } : null];
  })));
  console.log(viewport.name, JSON.stringify({ layout, errors }));
  await page.close();
}
await browser.close();
