// 取证：直接读 pixelfx 原始 frame 的 color/light 两层像素统计
// 目的：确认调色板颜色落在哪一层、发光层是否把颜色冲白
import fs from 'node:fs';
// package.json 是 commonjs，bundle 在浏览器里是 ESM；用 data URL 让 node 也按 ESM 读
const code = fs.readFileSync(new URL('../public/vendor/pixelfx/pixelfx.bundle.js', import.meta.url), 'utf8');
const { FX, createFrame, clearFrame, createFx } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const ids = [
  'impacts/ground-slam', 'arcane/rune-circle', 'explosions/plasma-explosion',
  'impacts/blunt-hit', 'holy/smite', 'impacts/hit-spark',
  'projectiles/laser-bolt', 'shadow/hex-sigil', 'shadow/void-orb',
];

// 一个紫色主色的调色板（模拟 ramp(0x8a5cff)）
const palette = ['#1a1030', '#33205c', '#4d2f88', '#6a3fb4', '#8a5cff', '#b48cff', '#ffffff'];

function stat(f, layer) {
  const A = layer === 'color' ? f.color : f.light;
  let n = 0, r = 0, g = 0, b = 0, maxA = 0;
  for (let i = 0; i < A.length; i++) {
    const v = A[i] & 0xffffff;
    const a = A[i] >>> 24;
    if (v || a) {
      n++; r += v & 255; g += (v >>> 8) & 255; b += (v >>> 16) & 255;
      if (a > maxA) maxA = a;
    }
  }
  if (!n) return { n: 0 };
  const toHex = (x) => Math.round(x / n).toString(16).padStart(2, '0');
  return { n, rgb: '#' + toHex(r) + toHex(g) + toHex(b), maxA };
}

for (const id of ids) {
  const mod = FX[id];
  if (!mod) { console.log(id.padEnd(30), 'MISSING'); continue; }
  const meta = mod.meta || {};
  const size = meta.size || [96, 96];
  const origin = meta.origin || [Math.floor(size[0] / 2), size[1]];
  const frame = createFrame(size[0], size[1], origin[0], origin[1]);
  let inst;
  try {
    inst = createFx(mod, { x: origin[0], y: origin[1], seed: 7, palette });
  } catch (e) { console.log(id.padEnd(30), 'ERR', e.message); continue; }
  const D = meta.duration || 1;
  const k = 0.25; // 爆发期
  inst.update(k * D);
  clearFrame(frame);
  inst.draw(frame);
  const c = stat(frame, 'color'), l = stat(frame, 'light');
  console.log(
    id.padEnd(30),
    `size=${size.join('x')}`.padEnd(12),
    `color n=${String(c.n).padStart(5)} ${c.rgb || '-'} a=${c.maxA || 0}`,
    ` light n=${String(l.n).padStart(5)} ${l.rgb || '-'} a=${l.maxA || 0}`
  );
}
