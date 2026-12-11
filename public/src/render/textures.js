// 引擎无关的地面/水面/岩壁贴图生成。
// 全部返回 HTMLCanvasElement，由调用方决定包成 three.CanvasTexture 还是 Babylon.DynamicTexture。
// 说明：本文件与 world.js 内的同名绘制逻辑等价，P1 阶段收敛为唯一实现。
import { N, T, grid, zone, idx, inGrid, cx2w } from '../map.js';
import { mulberry32 } from '../util.js';

const cellPx = (size) => size / N;

function hexToRgb(hex) {
  const v = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function lerpRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// 亮度偏移：等价于 three.Color.offsetHSL(0,0,d) 的感知效果，避免引入 HSL 往返误差
function offsetLightness(rgb, d) {
  const f = 1 + d * 2;
  return [
    Math.max(0, Math.min(255, rgb[0] * f)),
    Math.max(0, Math.min(255, rgb[1] * f)),
    Math.max(0, Math.min(255, rgb[2] * f)),
  ];
}

export function makeGroundCanvas(size = 2048) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const cp = cellPx(size);

  const biome = document.createElement('canvas');
  biome.width = biome.height = N;
  const bctx = biome.getContext('2d');
  const pixels = bctx.createImageData(N, N);
  const rng = mulberry32(77);

  // 赛博朋克夜城地坪，与 world.js paintGround 保持同一套色板。
  // 亮度压在 12%~20%：霓虹是唯一亮源，地面只提供冷色反光和材质信息。
  const river = hexToRgb('#12414a');
  const shore = hexToRgb('#3b4d5c');
  const cols = {
    [T.GROUND]: '#3b4c5e',
    [T.BUSH]: '#2b4248',
    [T.LANE]: '#4a5a6b',
    [T.RIVER]: '#14545d',
    [T.WALL]: '#1f2836',
  };

  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const t = grid[i];
      let c;
      if (t === T.BASE) c = hexToRgb(zone[i] === 1 ? '#173a5e' : zone[i] === 2 ? '#4d1a38' : '#28323f');
      else c = hexToRgb(cols[t]);
      if (t === T.LANE) {
        const d = Math.abs(cx - cz) / Math.SQRT2;
        if (d < 4.5) c = lerpRgb(c, river, (1 - d / 4.5) * 0.85);
      }
      if (t === T.GROUND || t === T.BUSH) {
        let wet = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx, nz = cz + dz;
            if (!inGrid(nx, nz)) continue;
            const nt = grid[idx(nx, nz)];
            if (nt === T.RIVER || (nt === T.LANE && Math.abs(nx - nz) / Math.SQRT2 < 4)) wet++;
          }
        }
        if (wet) c = lerpRgb(c, shore, Math.min(0.55, wet * 0.09));
      }
      c = offsetLightness(c, (rng() - 0.5) * 0.004);
      const p = (cz * N + cx) * 4;
      pixels.data[p] = Math.round(c[0]);
      pixels.data[p + 1] = Math.round(c[1]);
      pixels.data[p + 2] = Math.round(c[2]);
      pixels.data[p + 3] = 255;
    }
  }
  bctx.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(biome, 0, 0, size, size);

  // 墙边压暗（伪 AO）
  for (let cz = 1; cz < N - 1; cz++) {
    for (let cx = 1; cx < N - 1; cx++) {
      if (grid[idx(cx, cz)] === T.WALL) continue;
      const x = cx * cp, z = cz * cp, w = cp * 0.55;
      const edge = (x0, z0, x1, z1, rx, rz, rw, rh) => {
        const g = ctx.createLinearGradient(x0, z0, x1, z1);
        g.addColorStop(0, 'rgba(0,0,0,0.42)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx, rz, rw, rh);
      };
      if (grid[idx(cx, cz - 1)] === T.WALL) edge(x, z, x, z + w, x, z, cp, w);
      if (grid[idx(cx, cz + 1)] === T.WALL) edge(x, z + cp, x, z + cp - w, x, z + cp - w, cp, w);
      if (grid[idx(cx - 1, cz)] === T.WALL) edge(x, z, x + w, z, x, z, w, cp);
      if (grid[idx(cx + 1, cz)] === T.WALL) edge(x + cp, z, x + cp - w, z, x + cp - w, z, w, cp);
    }
  }

  for (let k = 0; k < 24000; k++) {
    const x = rng() * size, y = rng() * size;
    const light = rng() < 0.5;
    const alpha = 0.008 + rng() * 0.022;
    ctx.fillStyle = light ? `rgba(206,228,255,${alpha})` : `rgba(3,7,12,${alpha * 1.6})`;
    const rx = 1.2 + rng() * 4.8, ry = 0.7 + rng() * 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // 湿面霓虹倒影：横向拖尾，是夜城地面最强的识别特征
  const reflect = ['rgba(40,208,255,0.20)', 'rgba(255,64,150,0.15)', 'rgba(140,90,255,0.15)', 'rgba(60,240,210,0.16)'];
  for (let k = 0; k < 5200; k++) {
    const x = rng() * size, y = rng() * size;
    const cx = Math.floor(x / cp), cz = Math.floor(y / cp);
    if (grid[idx(cx, cz)] === T.WALL) continue;
    ctx.fillStyle = reflect[(rng() * reflect.length) | 0];
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rng() * 15, 1.0 + rng() * 2.6, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // 主干道分道线（断续白线）
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      if (grid[idx(cx, cz)] !== T.LANE || rng() > 0.55) continue;
      ctx.fillStyle = `rgba(190,220,235,${0.05 + rng() * 0.07})`;
      ctx.fillRect(cx * cp + cp * 0.1, cz * cp + cp * 0.48, cp * 0.8, cp * 0.045);
    }
  }
  return cv;
}

export function makeMaskCanvas(size = 512) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const mask = document.createElement('canvas');
  mask.width = mask.height = N;
  const mctx = mask.getContext('2d');
  const pixels = mctx.createImageData(N, N);
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const wet = grid[i] === T.RIVER || (grid[i] === T.LANE && Math.abs(cx - cz) / Math.SQRT2 < 4);
      const p = i * 4;
      pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = 255;
      pixels.data[p + 3] = wet ? 255 : 0;
    }
  }
  mctx.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mask, 0, 0, size, size);
  return cv;
}

// 预制混凝土挂板 + 金属压条（与 world.js makeRockTexture 同一套图案）。
// 岩壁在赛博朋克地图里已经不存在，这层纹理服务于建筑外墙。
export function makeRockCanvas(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const rng = mulberry32(1337);
  // 亮度必须与旧岩石灰浆同档（#8a8f88）：材质色 × 贴图是两重相乘，压暗会让外墙塌成黑块
  ctx.fillStyle = '#828c99';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = 'rgba(4,8,13,0.55)';
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = 'rgba(150,180,205,0.10)';
    ctx.fillRect(0, y + 2, size, 1);
  }
  for (let row = 0; row < size / 64; row++) {
    const offset = (row % 2) * 32;
    for (let x = offset; x < size; x += 64) {
      ctx.fillStyle = 'rgba(4,8,13,0.42)';
      ctx.fillRect(x, row * 64, 1.5, 64);
    }
  }
  for (let row = 0; row < size / 64; row++) {
    for (let x = (row % 2) * 32 + 8; x < size; x += 64) {
      ctx.fillStyle = 'rgba(180,200,220,0.13)';
      ctx.fillRect(x, row * 64 + 30, 1.8, 1.8);
    }
  }
  for (let k = 0; k < 9; k++) {
    const x = rng() * size, w = 1 + rng() * 3, h = 8 + rng() * 26;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(120,66,36,0.30)');
    g.addColorStop(1, 'rgba(120,66,36,0)');
    ctx.save();
    ctx.translate(x, rng() * size);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  for (let k = 0; k < 14; k++) {
    ctx.fillStyle = rng() < 0.6 ? 'rgba(60,220,255,0.22)' : 'rgba(255,70,160,0.18)';
    ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 3, 1);
  }
  for (let k = 0; k < 2000; k++) {
    const x = rng() * size, y = rng() * size;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(200,225,245,0.05)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
  }
  return cv;
}

export function makeNoiseCanvas(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0d3a3e';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(5);
  for (let k = 0; k < 260; k++) {
    const x = rng() * size, y = rng() * size, r = 4 + rng() * 16;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rng() < 0.45;
    g.addColorStop(0, light ? 'rgba(122,255,226,0.16)' : 'rgba(4,34,38,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return cv;
}

// 小地图底图：与引擎无关，Canvas 直接绘制
export function paintMinimapCanvas(canvas) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const cp = size / N;
  const cols = {
    [T.GROUND]: '#22303d',
    [T.BUSH]: '#1c3a42',
    [T.LANE]: '#3c5266',
    [T.RIVER]: '#12454d',
    [T.WALL]: '#0e141c',
  };
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const t = grid[i];
      if (t === T.BASE) ctx.fillStyle = zone[i] === 1 ? '#2a5f9e' : '#9e2a52';
      else ctx.fillStyle = cols[t];
      ctx.fillRect(cx * cp, cz * cp, cp + 0.5, cp + 0.5);
    }
  }
}

export { cx2w };
