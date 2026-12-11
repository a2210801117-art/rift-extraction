// 从已下载的 CC0 OGG 素材导出 MP3 副本（Safari 等不支持 OGG Vorbis 的浏览器用）。
// 本机无 ffmpeg，改用 headless Chrome 的 WebAudio 解码 + lamejs（纯 JS）编码，输出 44.1kHz。
// 用法：node scripts/export-mp3.mjs [--only music] [--force]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = 'public/assets/audio';
const MANIFEST = path.join(ROOT, 'manifest.json');
const LAME = fs.readFileSync('node_modules/lamejs/lame.min.js', 'utf8');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const force = args.includes('--force');

const SFX_KBPS = 128;
const MUSIC_KBPS = 160;

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const targets = manifest.files.filter((f) => f.file.endsWith('.ogg') && (!only || f.file.startsWith(only + '/')));

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 900000,
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// 借用同源页面，保证 fetch /assets/audio/* 可用
await page.goto('http://127.0.0.1:5173/assets/audio/manifest.json', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.addScriptTag({ content: LAME });

const convert = (url, kbps) => page.evaluate(async (u, kb) => {
  const res = await fetch(u);
  if (!res.ok) throw new Error(`${res.status} ${u}`);
  const ab = await res.arrayBuffer();
  const off = new OfflineAudioContext(2, 44100, 44100);
  const buf = await off.decodeAudioData(ab);
  const ch = Math.min(2, buf.numberOfChannels);
  const len = buf.length;
  const chans = [];
  for (let i = 0; i < ch; i++) {
    const f = buf.getChannelData(i);
    const s = new Int16Array(len);
    for (let j = 0; j < len; j++) {
      const v = f[j];
      s[j] = Math.max(-32768, Math.min(32767, Math.round(v < 0 ? v * 32768 : v * 32767)));
    }
    chans.push(s);
  }
  const enc = new lamejs.Mp3Encoder(ch, 44100, kb);
  const parts = [];
  const BLOCK = 1152;
  for (let i = 0; i < len; i += BLOCK) {
    const l = chans[0].subarray(i, i + BLOCK);
    const d = ch > 1 ? enc.encodeBuffer(l, chans[1].subarray(i, i + BLOCK)) : enc.encodeBuffer(l);
    if (d && d.length) parts.push(new Uint8Array(d));
  }
  const tail = enc.flush();
  if (tail && tail.length) parts.push(new Uint8Array(tail));
  const total = parts.reduce((a, b) => a + b.length, 0);
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const c of parts) { bytes.set(c, o); o += c.length; }
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return {
    b64: btoa(bin),
    duration: Number(buf.duration.toFixed(3)),
    srcChannels: buf.numberOfChannels,
    srcRate: buf.sampleRate,
    outChannels: ch,
    outRate: 44100,
  };
}, url, kbps);

const report = { generatedAt: new Date().toISOString(), encoder: 'lamejs@1.2.1 (pure JS, in headless Chrome)', outRate: 44100, files: [] };
let ok = 0;
let skipped = 0;
for (const f of targets) {
  const mp3Rel = f.file.replace(/\.ogg$/, '.mp3');
  const outPath = path.join(ROOT, mp3Rel);
  if (!force && fs.existsSync(outPath) && f.mp3 && f.mp3.sha256) { skipped++; continue; }
  const isMusic = f.file.startsWith('music/');
  const kbps = isMusic ? MUSIC_KBPS : SFX_KBPS;
  const t0 = Date.now();
  const r = await convert('/assets/audio/' + f.file, kbps);
  const buf = Buffer.from(r.b64, 'base64');
  fs.writeFileSync(outPath, buf);
  f.mp3 = {
    file: mp3Rel,
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    kbps,
    sampleRate: r.outRate,
    channels: r.outChannels,
    duration: r.duration,
    derivedFrom: f.file,
    note: '由 scripts/export-mp3.mjs 从同目录 OGG 转码，仅格式转换，未改动内容',
  };
  report.files.push({ file: mp3Rel, bytes: buf.length, kbps, duration: r.duration, srcChannels: r.srcChannels, srcRate: r.srcRate, ms: Date.now() - t0 });
  ok++;
  console.log(`${mp3Rel}  ${(buf.length / 1024).toFixed(1)}KB  ${r.duration}s  src ${r.srcRate}Hz/${r.srcChannels}ch  ${Date.now() - t0}ms`);
}

manifest.mp3Export = {
  ...report,
  files: undefined,
  fileCount: manifest.files.filter((f) => f.mp3).length,
  note: '每个 OGG 都有同名 MP3 副本；运行时按浏览器能力优先 OGG，不支持时用 MP3。',
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`\nconverted ${ok}, skipped ${skipped}, errors ${errors.length}`);
if (errors.length) console.log(errors.join('\n'));
await browser.close();
process.exitCode = errors.length ? 1 : 0;
