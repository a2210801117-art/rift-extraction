import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

// 用法：node scripts/audio-probe.mjs [--fmt ogg|mp3]   不带参数则按浏览器能力自动选择
const argv = process.argv.slice(2);
const fmt = argv.includes('--fmt') ? argv[argv.indexOf('--fmt') + 1] : null;
const suffix = fmt ? `-${fmt}` : '';

fs.mkdirSync('shots/audio', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('requestfailed', (r) => errors.push('REQUEST ' + r.url() + ' ' + r.failure()?.errorText));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(`http://127.0.0.1:5173/?audioDebug=1${fmt ? `&audioFmt=${fmt}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await page.evaluate(async () => {
  window.__audio = await import('/src/audio.js');
  window.__game.manual = true;
});
// SwiftShader 下解码较慢，等待资源真正就绪而不是固定 sleep。
await page.waitForFunction(() => window.__audio.audioProbe().loaded.length >= 56, { timeout: 60000, polling: 500 });
await page.waitForFunction(() => window.__audio.audioProbe().music === 'epic', { timeout: 30000, polling: 500 });
const before = await page.evaluate(() => window.__audio.audioProbe());

const afterCues = await page.evaluate(async () => {
  const a = window.__audio;
  a.sfx.monsterHit('phys');
  a.sfx.minionHit('magic');
  a.sfx.bossHit('phys');
  a.sfx.skill('big');
  a.sfx.enemyDown({ isMinion: true });
  await new Promise((r) => setTimeout(r, 100));
  return a.audioProbe();
});
const musicBeforePeak = afterCues.music;

await page.evaluate(() => window.__audio.sfx.announce(true));
await page.waitForFunction(() => window.__audio.audioProbe().music === 'boss', { timeout: 45000, polling: 500 }).catch(() => {});
const afterPeak = await page.evaluate(() => window.__audio.audioProbe());

await page.evaluate(({ loaded, failures, context, hero, musicBefore, musicAfter, voices, preferred, formats, fallbacks }) => {
  const hud = document.createElement('div');
  hud.id = 'audio-probe-hud';
  hud.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;background:#000c;color:#fff;padding:10px 12px;font:12px monospace;line-height:1.6;border:1px solid #7fd0ff;white-space:pre';
  hud.textContent = [
    `CC0 audio assets: ${loaded} loaded / ${failures} failed`,
    `Format: prefer ${preferred} · ogg ${formats.ogg || 0} / mp3 ${formats.mp3 || 0} · fallbacks ${fallbacks}`,
    `AudioContext: ${context} · hero: ${hero}`,
    `Music: ${musicBefore} -> ${musicAfter}`,
    `Active voices after cues: ${voices}`,
  ].join('\n');
  document.body.appendChild(hud);
}, {
  loaded: before.loaded.length,
  failures: before.failures,
  context: before.context,
  hero: before.hero,
  musicBefore: musicBeforePeak,
  musicAfter: afterPeak.music,
  voices: afterCues.activeVoices,
  preferred: before.preferredFormat,
  formats: before.loadedFormats,
  fallbacks: before.formatFallbacks,
});

await page.screenshot({ path: `shots/audio/probe${suffix}.png` });
const result = {
  loaded: before.loaded.length,
  failures: before.failures,
  context: before.context,
  hero: before.hero,
  preferredFormat: before.preferredFormat,
  canOgg: before.canOgg,
  loadedFormats: before.loadedFormats,
  formatFallbacks: before.formatFallbacks,
  musicStart: before.music,
  musicBeforePeak: musicBeforePeak,
  musicAfterPeak: afterPeak.music,
  voicesAfterCues: afterCues.activeVoices,
  errors,
};
fs.writeFileSync(`shots/audio/probe${suffix}.json`, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
await browser.close();
