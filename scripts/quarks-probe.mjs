import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('shots/quarks', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 120000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 620 });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errs.push('CONSOLE ' + m.text()); });
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await page.goto('http://127.0.0.1:5173/probe-quarks.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
await new Promise((r) => setTimeout(r, 700)); // 粒子爆发早期
const state = await page.evaluate(() => ({ error: window.__probeError || null, probe: window.__q ? window.__q.probe() : null }));
await page.screenshot({ path: 'shots/quarks/probe-hit.png' });
await new Promise((r) => setTimeout(r, 900));
const state2 = await page.evaluate(() => ({ probe: window.__q ? window.__q.probe() : null }));
await page.screenshot({ path: 'shots/quarks/probe-after.png' });
console.log(JSON.stringify({ state, state2, errors: errs }, null, 2));
await browser.close();
