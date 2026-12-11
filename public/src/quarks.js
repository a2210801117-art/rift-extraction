/**
 * three.quarks 3D 粒子特效桥接（v0.18，MIT，bundle: public/vendor/three.quarks）
 * 用途：给技能命中补一个「真 3D GPU 批渲染粒子」原型，与 pixelfx 像素贴花互补。
 * 设计约束（对齐 ART_REVIEW_LOG 的统一方向）：
 *   - 软圆点贴图，不做硬方块；尺寸小于角色，不遮挡；生命周期淡出，不残留。
 *   - 颜色用主色 -> 暗色的暖冷渐变，不用纯白核心。
 *   - 只有一个 BatchedRenderer 挂在 scene 上，多个技能共用，避免多次 draw 调度。
 */
import * as THREE from 'three';
import {
  BatchedRenderer, ParticleSystem,
  SphereEmitter, ConeEmitter, PointEmitter,
  ConstantValue, IntervalValue, ColorRange, ColorOverLife, SizeOverLife,
  Gradient, GravityForce, PiecewiseBezier, Bezier,
  Vector2, Vector3, Vector4, RenderMode,
} from '../vendor/three.quarks/quarks.bundle.js';

let sparkTex = null;
function softDot() {
  if (sparkTex) return sparkTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  sparkTex = new THREE.CanvasTexture(c);
  sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
}

const C = (hex) => new THREE.Color(hex);

export class QuarksFx {
  constructor(scene) {
    this.renderer = new BatchedRenderer();
    this.scene = scene;
    if (scene) scene.add(this.renderer);
    this.systems = [];
    this.maxSystems = 12; // 并发上限，防止堆叠
    this.enabled = true;
    this.stats = { created: 0, alive: 0, particles: 0, lastFrameMs: 0 };
  }

  /** 技能命中：爆发粒子团。pos 世界坐标；color 主色；opts.scale 控制大小 */
  hit(pos, color = 0xffcc55, opts = {}) {
    if (!this.enabled) return null;
    if (this.systems.length >= this.maxSystems) this._remove(this.systems[0]);
    const scale = opts.scale || 1;
    const n = opts.count || 28;
    const life = opts.life || 0.65;
    const speed = opts.speed || 6.4 * scale;
    // 0.1s 内一次性喷完：放射状细粒子，而不是持续发射堆成实心团
    const emitDur = 0.1;
    const base = C(color);
    const dark = base.clone().multiplyScalar(0.2);

    const mat = new THREE.MeshBasicMaterial({
      map: softDot(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // 主色 -> 暗色渐变 + 淡出（不是纯白核心）
    const colorOverLife = new ColorOverLife(new Gradient(
      [
        [new Vector3(base.r, base.g, base.b), 0],
        [new Vector3(base.r * 0.62, base.g * 0.62, base.b * 0.62), 0.45],
        [new Vector3(dark.r, dark.g, dark.b), 1],
      ],
      [[0, 1], [0.45, 0.65], [1, 0]],
    ));

    const system = new ParticleSystem({
      duration: emitDur,
      looping: false,
      autoDestroy: false,
      prewarm: false,
      // PointEmitter 在中心随机均匀方向发射，形成放射状火花；ConeEmitter 会向单一方向堆成团
      shape: new PointEmitter(),
      startLife: new IntervalValue(life * 0.75, life * 1.05),
      startSpeed: new IntervalValue(speed * 0.65, speed * 1.25),
      startSize: new IntervalValue(0.45 * scale, 0.9 * scale),
      startColor: new ColorRange(
        new Vector4(base.r, base.g, base.b, 1),
        new Vector4(base.r, base.g, base.b, 1),
      ),
      emissionOverTime: new ConstantValue(n / emitDur),
      emissionBursts: [],
      material: mat,
      // 按速度拉长的面片：粒子沿发射方向形成短火花条，不是孤立圆点
      renderMode: RenderMode.StretchedBillBoard,
      speedFactor: 0.13,
      lengthFactor: 0.22,
      behaviors: [
        colorOverLife,
        new SizeOverLife(new PiecewiseBezier([[new Bezier(0.35, 0.8, 1, 1), 0], [new Bezier(0.7, 0.9, 1, 1), 0.4], [new Bezier(0.1, 0, 0, 0), 1]])),
        new GravityForce(new Vector3(0, 0, 0), -2.4 * scale),
      ],
      softParticles: false,
      softNearFade: 0.1,
      softFarFade: 2,
      renderOrder: 6,
      worldSpace: true,
    });
    // v0.18：ParticleSystem 构造时已自带 emitter，不要自己 new（否则 system 用的是另一个）
    const emitter = system.emitter;
    emitter.position.set(pos.x, pos.y, pos.z);
    if (this.scene) this.scene.add(emitter); // emitter 必须在场景图里，matrixWorld 才会更新
    this.renderer.addSystem(system);
    this.systems.push({ system, emitter, t: 0, total: life + 0.4, mat });
    this.stats.created++;
    return system;
  }

  /** 持续型：地面光环向上冒的能量流（用于大招蓄力/男爵坑氛围） */
  aura(pos, color = 0x8a5cff, opts = {}) {
    if (!this.enabled) return null;
    if (this.systems.length >= this.maxSystems) this._remove(this.systems[0]);
    const scale = opts.scale || 1;
    const base = C(color);
    const mat = new THREE.MeshBasicMaterial({
      map: softDot(), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const system = new ParticleSystem({
      duration: opts.life || 2,
      looping: false,
      autoDestroy: false,
      shape: new ConeEmitter({ radius: 0.9 * scale, angle: 0.25, arc: Math.PI * 2, spread: 0.2, speed: new ConstantValue(0.9 * scale) }),
      startLife: new IntervalValue(0.9, 1.5),
      startSpeed: new ConstantValue(1),
      startSize: new IntervalValue(0.18 * scale, 0.4 * scale),
      startColor: new ColorRange(new Vector4(base.r, base.g, base.b, 1), new Vector4(base.r, base.g, base.b, 1)),
      emissionOverTime: new ConstantValue(opts.rate || 18),
      material: mat,
      renderMode: RenderMode.BillBoard,
      behaviors: [
        new ColorOverLife(new Gradient(
          [[new Vector3(base.r, base.g, base.b), 0], [new Vector3(base.r * 0.3, base.g * 0.3, base.b * 0.3), 1]],
          [[0, 0.9], [1, 0]],
        )),
        new SizeOverLife(new PiecewiseBezier([[new Bezier(0.3, 0, 0, 0), 0], [new Bezier(1, 0, 0, 0), 0.5], [new Bezier(0, 0, 0, 0), 1]])),
      ],
      softParticles: false, renderOrder: 5, worldSpace: true,
    });
    // v0.18：位置只改 system.emitter，system 本身没有 position
    const emitter = system.emitter;
    emitter.position.set(pos.x, pos.y, pos.z);
    if (this.scene) this.scene.add(emitter);
    this.renderer.addSystem(system);
    this.systems.push({ system, emitter, t: 0, total: (opts.life || 2) + 1.6, mat });
    this.stats.created++;
    return system;
  }

  _remove(s) {
    if (!s) return;
    try { this.renderer.deleteSystem(s.system); } catch (_) { /* noop */ }
    if (s.emitter && s.emitter.parent) s.emitter.parent.remove(s.emitter);
    try { s.system.dispose(); } catch (_) { /* noop */ }
    s.mat.dispose();
    const i = this.systems.indexOf(s);
    if (i >= 0) this.systems.splice(i, 1);
  }

  /** 每帧驱动（传秒）。用 THREE.Clock 的真实时间差，不用逻辑 dt */
  update(dt) {
    // three.quarks 不接受负 dt；首个 rAF 时间戳可能早于 performance.now()
    dt = Math.max(0, Math.min(0.05, Number(dt) || 0));
    if (!this.enabled || !this.systems.length) return;
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    // renderer.update(dt) 内部已驱动每个 system.update(dt) 与 batch 更新，不能重复更新
    for (let i = this.systems.length - 1; i >= 0; i--) this.systems[i].t += dt;
    this.renderer.update(dt);
    for (let i = this.systems.length - 1; i >= 0; i--) {
      if (this.systems[i].t >= this.systems[i].total) this._remove(this.systems[i]);
    }
    this.stats.lastFrameMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.stats.alive = this.systems.length;
    this.stats.particles = this.systems.reduce((a, s) => a + (s.system.particleNum || 0), 0);
  }

  clear() {
    for (const s of [...this.systems]) this._remove(s);
    this.stats.alive = 0;
    this.stats.particles = 0;
    this.stats.lastFrameMs = 0;
  }

  /** 退出/重开对局时完全移除 renderer，避免遗留 GPU 资源 */
  dispose() {
    this.clear();
    if (this.renderer && this.scene) this.scene.remove(this.renderer);
    if (this.renderer && typeof this.renderer.dispose === 'function') {
      try { this.renderer.dispose(); } catch (_) { /* noop */ }
    }
    this.enabled = false;
  }

  probe() {
    return {
      enabled: this.enabled,
      engine: 'three.quarks v0.18.0 (BatchedRenderer / GPU instanced)',
      ...this.stats,
    };
  }
}
