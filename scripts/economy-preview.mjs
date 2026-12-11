// Visual review of the warehouse economy pages at desktop and mobile widths.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

fs.mkdirSync('./shots/economy', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => {
  const key = 'rift_extract_save_v1';
  const p = JSON.parse(localStorage.getItem(key));
  p.collection = [{ id: 'worldbreaker_edge', qty: 1 }, { id: 'heart_of_the_rift', qty: 1 }, { id: 'infinity_edge', qty: 2 }];
  localStorage.setItem(key, JSON.stringify(p));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.click('[data-tab="shop"]');
await page.screenshot({ path: './shots/economy/shop-desktop.png', fullPage: true });
await page.click('[data-tab="collection"]');
await page.screenshot({ path: './shots/economy/gallery-desktop.png', fullPage: true });
await page.setViewport({ width: 390, height: 844 });
await page.screenshot({ path: './shots/economy/gallery-mobile.png', fullPage: true });
console.log(JSON.stringify({ errors, tabs: await page.$$eval('#tabs button', (els) => els.map((e) => e.textContent)), collectionCards: await page.$$eval('.collection-item', (els) => els.length) }, null, 2));
await browser.close();
if (errors.length) process.exitCode = 1;
