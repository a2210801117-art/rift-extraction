// Babylon 世界基线（P0 · 系统侧独占文件）
// 与 arena-babylon.js 的分工：那个页面归角色/美术侧，用于验证英雄管线；
// 本页面只负责「静态世界 + 第三人称漫游 + 固定机位对比」，不加载任何英雄资产。
import { Vector3 } from '@babylonjs/core';
import { createBabylonRenderer } from './render/engine-babylon.js';
import { buildWorldBabylon, updateWorldBabylon, world } from './render/world-babylon.js';
import { buildMapData, mapInfo, resolveCircle } from './map.js';

const params = new URLSearchParams(location.search);
const quality = params.get('quality') || 'high';
const seed = Number(params.get('seed')) || 20261205;
const canvas = document.getElementById('renderCanvas');

let fixedCamera = null;
const camParam = params.get('cam');
if (camParam) {
  const v = camParam.split(',').map(Number);
  if (v.length >= 6 && v.every((n) => Number.isFinite(n))) {
    fixedCamera = { x: v[0], y: v[1], z: v[2], tx: v[3], ty: v[4], tz: v[5] };
  }
}

const renderer = createBabylonRenderer(canvas, { quality, fixedCamera });
buildMapData(seed);
buildWorldBabylon(renderer.scene, renderer);

const spawn = mapInfo.spawns?.[0] || { x: 0, z: 0 };
const player = { x: spawn.x, z: spawn.z, yaw: Math.atan2(-spawn.x, -spawn.z), speed: 11 };

let yaw = player.yaw;
let pitch = 0.30;
let camDist = Math.max(8, Math.min(44, Number(params.get('distance')) || 20));

const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let dragging = false;
let lastX = 0;
let lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointerup', (e) => {
  dragging = false;
  canvas.releasePointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= (e.clientX - lastX) * 0.005;
  pitch = Math.max(-0.15, Math.min(1.05, pitch + (e.clientY - lastY) * 0.0035));
  lastX = e.clientX;
  lastY = e.clientY;
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camDist = Math.max(8, Math.min(44, camDist + Math.sign(e.deltaY) * 2.4));
}, { passive: false });

function stepPlayer(dt) {
  if (fixedCamera) return;
  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (!fwd && !strafe) return;
  const len = Math.hypot(fwd, strafe) || 1;
  const sp = player.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.8 : 1);
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
  const dx = (sinY * fwd + cosY * strafe) / len;
  const dz = (cosY * fwd - sinY * strafe) / len;
  player.x += dx * sp * dt;
  player.z += dz * sp * dt;
  const p = { x: player.x, z: player.z };
  resolveCircle(p, 0.65);
  player.x = p.x;
  player.z = p.z;
  player.yaw = Math.atan2(dx, dz);
}

function updateCamera() {
  if (fixedCamera) return;
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  renderer.camera.position.set(
    player.x - Math.sin(yaw) * cosP * camDist,
    4.6 + sinP * camDist,
    player.z - Math.cos(yaw) * cosP * camDist,
  );
  renderer.camera.setTarget(new Vector3(player.x, 1.7, player.z));
  renderer.updateSunAnchor(player.x, player.z);
}

const $ = (id) => document.getElementById(id);
const hudFps = $('hudFps'), hudMs = $('hudMs'), hudObj = $('hudObj'), hudTris = $('hudTris');
let frames = 0;
let acc = 0;

function updateHud(dt) {
  acc += dt;
  frames++;
  if (acc < 0.5) return;
  const fps = frames / acc;
  if (hudFps) hudFps.textContent = fps.toFixed(0);
  if (hudMs) hudMs.textContent = (1000 / Math.max(0.001, fps)).toFixed(2);
  if (hudObj) hudObj.textContent = String(renderer.scene.getActiveMeshes().length);
  if (hudTris) {
    const t = renderer.scene.getActiveMeshes();
    let tris = 0;
    for (let i = 0; i < t.length; i++) tris += (t.data[i]?.getTotalIndices?.() || 0) / 3;
    hudTris.textContent = tris > 1000 ? `${(tris / 1000).toFixed(1)}k` : String(Math.round(tris));
  }
  frames = 0;
  acc = 0;
}

renderer.start((dt) => {
  const step = Math.min(0.05, dt);
  stepPlayer(step);
  updateCamera();
  updateWorldBabylon(step, player.x, player.z);
  updateHud(step);
  // 采样必须用未 clamp 的真实帧耗时，否则慢帧会被压成 50ms 上限
  sampleFrame(Math.max(0.0001, dt));
});

updateCamera();
document.body.dataset.ready = '1';

// 帧耗时采样：脚本用它拿稳定值，而不是 engine.getFps() 的瞬时值
const frameSamples = [];
function sampleFrame(dt) {
  frameSamples.push(dt);
  if (frameSamples.length > 240) frameSamples.shift();
}

window.__arenaWorld = {
  renderer,
  world,
  player,
  frameSamples,
  sampleFrame,
  get quality() { return renderer.quality; },
  setQuality: (q) => renderer.applyQuality(q),
  setShadows: (on) => {
    renderer.sun.shadowEnabled = on;
    renderer.shadows.getShadowMap().refreshRate = on ? 1 : 0;
  },
  stats: () => ({
    fps: renderer.engine.getFps(),
    activeMeshes: renderer.scene.getActiveMeshes().length,
    totalVertices: renderer.scene.getTotalVertices(),
    thinInstances: world.drawStats.thinInstances,
    meshes: renderer.scene.meshes.length,
    materials: renderer.scene.materials.length,
    quality: renderer.quality,
  }),
  measure: (ms = 1500) => new Promise((resolve) => {
    frameSamples.length = 0;
    const t0 = performance.now();
    const tick = () => {
      if (performance.now() - t0 >= ms) {
        const arr = frameSamples.slice().sort((a, b) => a - b);
        const med = arr.length ? arr[Math.floor(arr.length / 2)] : 0;
        resolve({
          samples: arr.length,
          medianMs: +(med * 1000).toFixed(2),
          avgMs: +(arr.reduce((s, v) => s + v, 0) / Math.max(1, arr.length) * 1000).toFixed(2),
          p95Ms: +(arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))] * 1000).toFixed(2),
          fps: +(1 / Math.max(0.001, med)).toFixed(1),
        });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }),
};
