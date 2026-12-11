// pixelfx 桥接：把「代码画出来的像素特效」实时渲染成 three.js 贴图公告板
// 像素美术规则（见 gamedev-create-game-assets）：最近邻过滤、禁用 mipmap、sRGB 色彩空间、整数缩放感
import * as THREE from 'three';
import { FX, createFrame, clearFrame, createFx } from '../vendor/pixelfx/pixelfx.bundle.js';

export const PIXEL = 0.05; // 每个特效像素对应的世界单位
const MAX_ITEMS = 26;

const tmpC = new THREE.Color();
const hsl = { h: 0, s: 0, l: 0 };

// 取调色板里的高亮色作为「发光层的颜色」——pixelfx 的 light 层只存发光强度（RGB 值本身很暗，
// 例如 holy/smite 平均只有 #181024），必须染色后才会在 3D 场景里呈现出主色调而不是灰白。
const WHITE_TINT = [255, 255, 255];
function tintOf(palette) {
  if (!Array.isArray(palette) || palette.length < 2) return WHITE_TINT;
  const c = palette[Math.min(palette.length - 2, 4)]; // 倒数第二级：亮但没到纯白
  if (typeof c === 'number') return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : WHITE_TINT;
}

// 发光掩码：pixelfx 某些特效（如 holy/smite）的 light 层会在后期铺满整块画布，
// 若直接按发光强度生成 alpha 会变成一个纯白矩形（美术评审指出的「方形过曝白块」）。
// 只允许发光出现在 color 层内容及其 1 像素邻域内，光晕就有形状而不是方块。
let maskBuf = null;
function colorMask(C, w, h) {
  if (!maskBuf || maskBuf.length < w * h) maskBuf = new Uint8Array(w * h);
  const m = maskBuf;
  m.fill(0, 0, w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((C[y * w + x] >>> 24) === 0) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          m[yy * w + xx] = 1;
        }
      }
    }
  }
  return m;
}

/**
 * 自定义合成：pixelfx 有 color（调色板色）与 light（发光强度）两层。
 * - color 层有值 → 保留调色板色，再把发光叠加提亮
 * - 纯发光像素 → 用调色板高亮色染色，发光强度决定 alpha（且限制在 color 形状附近）
 * 这样发光体积是主色调亮色、有轮廓，不会铺成过曝白块。
 */
function merge(f, out, tint = WHITE_TINT, lightK = 1, gamma = 1) {
  const C = f.color, L = f.light, n = f.w * f.h, w = f.w, h = f.h;
  const tr = tint[0], tg = tint[1], tb = tint[2];
  const mask = colorMask(C, w, h);
  // 纯发光特效（color 层几乎为空，如 hit-spark / blunt-hit）不能用掩码，否则全被滤掉；
  // 这类特效画布小、本身稀疏，直接按发光强度合成即可。
  let colored = 0;
  for (let i = 0; i < n; i++) if ((C[i] >>> 24) > 0) { colored++; if (colored > 8) break; }
  const useMask = colored > 8;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const c = C[i], l = L[i] & 0xffffff;
    const ca = c >>> 24;
    let r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255, a = ca;
    if (l) {
      const lr = l & 255, lg = (l >>> 8) & 255, lb = (l >>> 16) & 255;
      const lum = lr > lg ? (lr > lb ? lr : lb) : lg > lb ? lg : lb; // 发光强度
      if (ca === 0) {
        r = tr; g = tg; b = tb; // 纯发光：染色
      } else {
        r += lr; g += lg; b += lb;
      }
      // 发光强度做软压缩：即使 light 峰值 255，alpha 也不直接顶满，避免纯白过曝块；
      // 落在内容形状外的光晕进一步压低，只保留微弱辉光。
      const soft = 255 * (1 - Math.exp(-lum / 150)); // 255→206，128→118，60→61
      const ga = soft * lightK * (useMask && !mask[i] ? 0.16 : 0.62);
      if (ga > a) a = ga;
    }
    if (gamma !== 1 && a > 0 && a < 255) a = 255 * Math.pow(a / 255, gamma);
    out[j] = r > 255 ? 255 : r;
    out[j + 1] = g > 255 ? 255 : g;
    out[j + 2] = b > 255 ? 255 : b;
    out[j + 3] = a;
  }
}

// 由一个主色生成 7 级色阶（暗 → 亮 → 白），供 pixelfx 调色板使用
export function ramp(color, sat = 1) {
  tmpC.set(color);
  tmpC.getHSL(hsl);
  const s = Math.min(1, hsl.s * sat);
  const mk = (l, k = 1) => '#' + new THREE.Color().setHSL(hsl.h, Math.min(1, s * k), l).getHexString();
  return [mk(0.12, 0.8), mk(0.25), mk(0.4), mk(0.54), mk(0.68), mk(0.82), '#ffffff'];
}

const measureCache = new Map();
/**
 * 预演一个特效，量出它「真正画了东西」的像素包围盒。
 * pixelfx 的画布普遍远大于内容（例如 holy/smite 是 224×176 但只有约 280 个像素），
 * 直接按画布尺寸换算会让特效小到看不见。按内容包围盒换算，fit 才是「肉眼看到的直径」。
 */
function measure(mod) {
  if (measureCache.has(mod)) return measureCache.get(mod);
  const meta = mod.meta || {};
  const size = meta.size || [96, 96];
  const origin = meta.origin || [Math.floor(size[0] / 2), size[1]];
  const w = size[0], h = size[1], ox = origin[0], oy = origin[1];
  const frame = createFrame(w, h, ox, oy);
  let inst;
  try {
    inst = createFx(mod, { x: ox, y: oy, seed: 7 });
  } catch (e) {
    const full = { x0: 0, y0: 0, x1: w - 1, y1: h - 1, w, h, measured: false };
    measureCache.set(mod, full);
    return full;
  }
  const D = meta.duration || 1;
  // 采样时刻偏向特效的「爆发期」：多数 pixelfx 特效在 10%~45% 进度时最饱满，之后消散
  const marks = meta.loop ? [0.1, 0.4, 0.7] : [0.08, 0.18, 0.3, 0.45];
  const buf = new Uint8ClampedArray(w * h * 4);
  let minX = w, minY = h, maxX = -1, maxY = -1, solid = 0;
  // 阈值取「肉眼看得见的主体」：alpha 太低的只是光晕，算进包围盒会让特效小到看不见
  const SOLID = 110;
  for (const k of marks) {
    const target = k * D;
    if (target > inst.t) inst.update(target - inst.t);
    clearFrame(frame);
    inst.draw(frame);
    merge(frame, buf, WHITE_TINT, 1.2, 0.82);
    // 每个时间点单独计数，取峰值时刻（不能跨时间点累加，否则会高估密度）
    let n = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (buf[(y * w + x) * 4 + 3] > SOLID) {
          n++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (n > solid) solid = n;
  }
  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const res = maxX < 0 || cw < 6 || ch < 6
    ? { x0: 0, y0: 0, x1: w - 1, y1: h - 1, w, h, measured: false, solid: 0, density: 1 }
    : { x0: minX, y0: minY, x1: maxX, y1: maxY, w, h, measured: true, solid, density: solid / (cw * ch) };
  measureCache.set(mod, res);
  return res;
}

export class Pfx {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.max = MAX_ITEMS;
    this.dropped = 0;
  }

  get count() {
    return this.items.length;
  }

  has(id) {
    return !!FX[id];
  }

  /**
   * 生成一个特效。
   * o: { x, y, z, scale, mode: 'billboard'|'ground'|'beam', palette, flip, angle, seed, light,
   *      life (秒), speed (时间倍率), yaw, to:{x,y,z}, width, additive, priority }
   */
  spawn(id, o = {}) {
    const mod = FX[id];
    if (!mod || !mod.meta) return null;
    const meta = mod.meta;
    const size = meta.size || [96, 96];
    const origin = meta.origin || [Math.floor(size[0] / 2), size[1]];
    const w = size[0], h = size[1], ox = origin[0], oy = origin[1];
    if (this.items.length >= this.max) {
      // 优先丢弃最老的低优先级特效
      const i = this.items.findIndex((it) => !it.priority);
      if (i < 0) {
        this.dropped++;
        return null;
      }
      this.remove(this.items[i]);
    }
    const box = measure(mod);
    const cw = box.x1 - box.x0 + 1, ch = box.y1 - box.y0 + 1;
    // 内容包围盒的中心（画布像素）。世界坐标对齐到「内容中心」，这样 fit 才是肉眼看到的直径
    const ccx = (box.x0 + box.x1 + 1) / 2, ccy = (box.y0 + box.y1 + 1) / 2;
    // fit 的基准：密集特效用包围盒；稀疏特效（细光柱 + 大片暗淡光晕）按实心像素的等效边长，
    // 否则 fit 量到的是光晕边界，主体会小到看不见
    const eq = Math.sqrt(box.solid || 1) * 2.2;
    const basis = box.density < 0.15 ? Math.max(eq, Math.min(Math.max(cw, ch), eq * 1.6)) : Math.max(cw, ch);
    // fit = 特效内容（不是画布）的最大边在世界里占多少米
    const scale = o.scale || (o.fit ? o.fit / (basis * PIXEL) : 1);
    const opts = { x: ox, y: oy };
    if (o.palette) opts.palette = o.palette;
    if (o.flip) opts.flip = true;
    if (o.angle) opts.angle = o.angle;
    opts.seed = o.seed != null ? o.seed : Math.floor(Math.random() * 1000);
    if (o.light != null) opts.light = o.light;
    const frame = createFrame(w, h, ox, oy);
    let inst;
    try {
      inst = createFx(mod, opts);
    } catch (e) {
      console.warn('pixelfx spawn failed', id, e);
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    // 地面贴花要保住颜色（法阵/预警圈是"颜料"），空中特效才用加法混合去"发光"
    const blending = o.blending === 'normal' || (o.blending !== 'additive' && o.mode === 'ground')
      ? THREE.NormalBlending
      : THREE.AdditiveBlending;
    let obj;
    const mode = o.mode || 'billboard';
    if (mode === 'ground') {
      const geo = new THREE.PlaneGeometry(w * PIXEL * scale, h * PIXEL * scale);
      // 把内容包围盒的中心挪到平面原点（画布 y 向下、平面 y 向上，所以 y 向要取反）
      geo.translate((w / 2 - ccx) * PIXEL * scale, -(h / 2 - ccy) * PIXEL * scale, 0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending, side: THREE.DoubleSide }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 3;
      const g = new THREE.Group();
      g.add(mesh);
      g.position.set(o.x || 0, o.y != null ? o.y : 0.07, o.z || 0);
      g.rotation.y = o.yaw || 0;
      obj = g;
      obj.userData.mesh = mesh;
    } else if (mode === 'beam') {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending, side: THREE.DoubleSide }));
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      obj = mesh;
      obj.userData.mesh = mesh;
    } else {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending }));
      sp.center.set(ccx / w, 1 - ccy / h);
      sp.scale.set(w * PIXEL * scale, h * PIXEL * scale, 1);
      sp.position.set(o.x || 0, o.y != null ? o.y : 1, o.z || 0);
      sp.renderOrder = 6;
      obj = sp;
    }
    this.scene.add(obj);
    const dur = meta.loop ? (o.life != null ? o.life : 2) : o.life != null ? Math.min(o.life, meta.duration || 1) : meta.duration || 1;
    const speed = o.speed != null ? o.speed : meta.loop ? 1 : (meta.duration || 1) / Math.max(0.05, dur);
    const it = {
      id, meta, inst, frame, canvas, ctx, img, tex, obj, mode, w, h, ox, oy, box,
      t: 0, dur, speed, priority: !!o.priority, dead: false,
      tint: tintOf(o.palette),
      lightK: o.lightK != null ? o.lightK : 1.2,
      gamma: o.gamma != null ? o.gamma : 0.82,
      from: new THREE.Vector3(o.x || 0, o.y != null ? o.y : 1, o.z || 0),
      to: o.to ? new THREE.Vector3(o.to.x, o.to.y, o.to.z) : null,
      width: o.width || ch * PIXEL * scale,
      follow: o.follow || null,
      fade: o.fade != null ? o.fade : 0.25,
      dirty: true,
    };
    this.items.push(it);
    this.draw(it);
    return it;
  }

  draw(it) {
    clearFrame(it.frame);
    it.inst.draw(it.frame);
    merge(it.frame, it.img.data, it.tint, it.lightK, it.gamma);
    it.ctx.putImageData(it.img, 0, 0);
    it.tex.needsUpdate = true;
  }

  remove(it) {
    if (it.dead) return;
    it.dead = true;
    this.scene.remove(it.obj);
    const mesh = it.obj.userData.mesh || it.obj;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) mesh.material.dispose();
    it.tex.dispose();
    const i = this.items.indexOf(it);
    if (i >= 0) this.items.splice(i, 1);
  }

  update(dt, camera) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const over = it.t - it.dur;
      if (over > 0 && !it.meta.loop) {
        this.remove(it);
        continue;
      }
      if (over > 0 && it.meta.loop) {
        this.remove(it);
        continue;
      }
      it.inst.update(dt * it.speed);
      this.draw(it);
      // 透明度收尾
      const mat = (it.obj.userData.mesh || it.obj).material;
      if (mat) {
        const left = it.dur - it.t;
        mat.opacity = it.fade > 0 ? Math.min(1, left / it.fade) : 1;
      }
      if (it.follow) it.obj.position.set(it.follow.x, it.follow.y != null ? it.follow.y : it.obj.position.y, it.follow.z);
      if (it.mode === 'beam' && it.to && camera) {
        const dir = _v1.subVectors(it.to, it.from);
        const len = dir.length() || 0.001;
        dir.multiplyScalar(1 / len);
        const mid = _v2.addVectors(it.from, it.to).multiplyScalar(0.5);
        const toCam = _v3.subVectors(camera.position, mid).normalize();
        const side = _v4.crossVectors(dir, toCam).normalize();
        const nrm = _v5.crossVectors(dir, side).normalize();
        it.obj.matrix.makeBasis(_v1.copy(dir).multiplyScalar(len), _v2.copy(side).multiplyScalar(it.width), _v3.copy(nrm));
        it.obj.matrix.setPosition(mid);
        it.obj.matrixWorldNeedsUpdate = true;
      }
    }
  }

  clear() {
    for (const it of this.items.slice()) this.remove(it);
    this.items.length = 0;
  }
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
