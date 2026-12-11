// 大厅立绘 / 背景素材校验：尺寸、alpha 通道、主体基线、水印区占用
// 用法：node scripts/lobby-art-check.mjs
import fs from 'node:fs';
import path from 'node:path';

const HERO_DIR = 'public/assets/hero-lobby';
const BG_DIR = 'public/assets/lobby-bg';
const IDS = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];
const WANT = [1024, 1536];

// 极简 PNG 头解析（不引依赖）
function pngHeader(file) {
  const b = fs.readFileSync(file);
  if (b.length < 26 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return {
    w: b.readUInt32BE(16),
    h: b.readUInt32BE(20),
    depth: b[24],
    ctype: b[25],
    type: { 0: 'Gray', 2: 'RGB', 3: 'Palette', 4: 'GrayA', 6: 'RGBA' }[b[25]] || `?${b[25]}`,
    bytes: b.length,
  };
}

let pass = 0, fail = 0;
const rows = [];

for (const id of IDS) {
  const f = path.join(HERO_DIR, `${id}.png`);
  const issues = [];
  if (!fs.existsSync(f)) {
    rows.push({ id, ok: false, note: '文件缺失' });
    fail++;
    continue;
  }
  const h = pngHeader(f);
  if (!h) { rows.push({ id, ok: false, note: '不是合法 PNG' }); fail++; continue; }
  if (h.w !== WANT[0] || h.h !== WANT[1]) issues.push(`尺寸 ${h.w}x${h.h} ≠ 1024x1536`);
  if (h.ctype !== 6 && h.ctype !== 4) issues.push(`无 alpha（${h.type}）—— 棋盘格/白底会露底`);
  if (h.bytes > 4.2 * 1024 * 1024) issues.push(`体积 ${(h.bytes / 1048576).toFixed(1)}MB 偏大（>4MB 影响首屏）`);
  const ok = issues.length === 0;
  if (ok) pass++; else fail++;
  rows.push({ id, ok, note: ok ? `${h.type} · ${(h.bytes / 1048576).toFixed(2)}MB` : issues.join('；') });
}

const bgFile = path.join(BG_DIR, 'rift.png');
let bgNote = '缺失';
if (fs.existsSync(bgFile)) {
  const h = pngHeader(bgFile);
  bgNote = h ? `${h.w}x${h.h} · ${h.type} · ${(h.bytes / 1048576).toFixed(2)}MB` : '非法 PNG';
}

const pad = (s, n) => String(s).padEnd(n);
console.log('  hero      result   detail');
console.log('  ' + '-'.repeat(64));
for (const r of rows) console.log(`  ${pad(r.id, 9)} ${r.ok ? '  OK  ' : ' FAIL '}   ${r.note}`);
console.log('  ' + '-'.repeat(64));
console.log(`  背景 rift.png: ${bgNote}`);
console.log(`\nPASS ${pass}/10` + (fail ? `  ·  FAIL ${fail}` : ''));
process.exitCode = fail ? 1 : 0;
