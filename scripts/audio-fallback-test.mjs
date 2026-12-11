// 验证「首选格式失败 → 自动回退另一格式」：拦截 3 个 OGG 让其 404，看是否回退到 MP3 且仍全部加载。
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BLOCK = ['sfx/ui-click.ogg', 'sfx/impact-heavy-1.ogg', 'music/combat-epic.ogg'];
const browser = await puppeteer.launch({
  executablePath: 'C://Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.setRequestInterception(true);
page.on('request', (req) => {
  const u = req.url();
  if (BLOCK.some((b) => u.endsWith('/assets/audio/' + b))) req.respond({ status: 404, contentType: 'text/plain', body: 'blocked for fallback test' });
  else req.continue();
});
await page.goto('http://127.0.0.1:5173/?audioDebug=1', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await page.evaluate(async () => {
  window.__audio = await import('/src/audio.js');
  window.__game.manual = true;
});
await page.waitForFunction(() => window.__audio.audioProbe().loaded.length >= 56, { timeout: 60000, polling: 500 });
await page.waitForFunction(() => window.__audio.audioProbe().music === 'epic', { timeout: 30000, polling: 500 });
const probe = await page.evaluate(() => window.__audio.audioProbe());
const result = {
  blocked: BLOCK,
  loaded: probe.loaded.length,
  failures: probe.failures,
  preferredFormat: probe.preferredFormat,
  loadedFormats: probe.loadedFormats,
  formatFallbacks: probe.formatFallbacks,
  music: probe.music,
  errors,
  pass: probe.failures === 0 && probe.loaded.length >= 57 && probe.formatFallbacks === BLOCK.length && errors.length === 0,
};
fs.mkdirSync('shots/audio', { recursive: true });
fs.writeFileSync('shots/audio/fallback-test.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
await browser.close();
process.exitCode = result.pass ? 0 : 1;
