// Babylon 竞技场（P0）：静态世界 + 第三人称漫游。
// 用途一：验证 Babylon 后端能承载本作的世界观感；用途二：给 engine-parity 提供同机位对比载体。
// 边界：本页不含任何战斗逻辑，不引用 raid/enemies/skills，避免与 Three 主线互相污染。
import { Color3, PBRMaterial, Quaternion, SceneLoader, TransformNode, Vector3 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
import { createBabylonRenderer } from './render/engine-babylon.js';
import { buildWorldBabylon, updateWorldBabylon, world } from './render/world-babylon.js';
import { buildMapData, mapInfo, resolveCircle } from './map.js';
import { bindSculptToBabylonRig } from './babylon-sculpt-binding.js';
import { bindWeaponToBabylonRig } from './babylon-weapon-binding.js';
import { cleanHeroVertexColors } from './hero-surface-babylon.js';
import { BABYLON_HERO_ROSTER, resolveBabylonHero } from './hero-roster-babylon.js';
import { applyAnnieIdentityBabylon, applyAsheContinuousIdentityBabylon, applyJinxCyberpunkIdentityBabylon, applyLuxContinuousIdentityBabylon, applyLuxIdentityBabylon, applyTeemoCyberpunkAccentsBabylon, applyTeemoIdentityBabylon } from './hero-identity-babylon.js';
import { createAsheActionGroups, createLuxActionGroups, createTeemoActionGroups, updateProceduralActionGroup } from './character-actions-babylon.js';

const params = new URLSearchParams(location.search);
const quality = params.get('quality') || 'high';
const seed = Number(params.get('seed')) || 20261205;
const heroId = resolveBabylonHero(params.get('hero'));
const heroConfig = BABYLON_HERO_ROSTER[heroId];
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

// ---- 玩家角色：复用已选盖伦雕塑与 KayKit 骨架，场景/操控仍由 Babylon 驱动 ----
const spawn = mapInfo.spawns?.[0] || { x: 0, z: 0 };
const player = {
  x: spawn.x,
  z: spawn.z,
  yaw: Math.atan2(-spawn.x, -spawn.z),
  speed: 11,
};

function setActorYaw(root, playerYaw) {
  const angle = Math.PI + playerYaw;
  // GLB roots carry rotationQuaternion. Babylon ignores Euler rotation writes
  // while that quaternion is present, so update the transform actually used by
  // rendering as the player changes movement heading.
  root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), angle);
  root.rotation.set(0, angle, 0);
  root.computeWorldMatrix(true);
}

const heroState = { root: null, idle: null, walk: null, active: null, actions: new Map(), moving: false, busy: false, ready: false, failed: null, vertices: 0 };
let surfaceFinish = null;
let heroIdentityFinish = null;
async function createPlayerHero() {
  const scene = renderer.scene;
  if (heroConfig.fullBodyAsset) {
    const imported = await SceneLoader.ImportMeshAsync(null, '/assets/hero-prototypes/', heroConfig.fullBodyAsset, scene);
    const sourceRoot = imported.meshes.find((mesh) => !mesh.parent) || imported.meshes[0];
    // Keep the imported glTF root as the actor root. Adding another parent above
    // a skinned GLB changes its bind-space during animation playback.
    const root = sourceRoot;
    setActorYaw(root, 0);
    let bounds = sourceRoot.getHierarchyBoundingVectors(true);
    const sourceHeight = Math.max(0.01, bounds.max.y - bounds.min.y);
    root.scaling.setAll(heroConfig.height / sourceHeight);
    root.computeWorldMatrix(true);
    bounds = sourceRoot.getHierarchyBoundingVectors(true);
    root.position.x -= (bounds.min.x + bounds.max.x) * 0.5;
    root.position.y -= bounds.min.y;
    root.position.z -= (bounds.min.z + bounds.max.z) * 0.5;
    const skeleton = imported.skeletons[0];
    if (!skeleton) throw new Error(`完整角色 GLB 缺少骨架：${heroConfig.fullBodyAsset}`);
    const skinMeshes = imported.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0);
    const identityFinish = heroId === 'teemo'
      ? applyTeemoCyberpunkAccentsBabylon({ scene, skeleton, meshes: skinMeshes, root, player })
      : heroId === 'jinx'
        ? applyJinxCyberpunkIdentityBabylon({ scene, skeleton, meshes: skinMeshes, root })
        : heroId === 'lux'
          ? applyLuxContinuousIdentityBabylon({ scene, skeleton, meshes: skinMeshes, root })
          : heroId === 'ashe'
            ? applyAsheContinuousIdentityBabylon({ scene, skeleton, meshes: skinMeshes, root })
        : null;
    heroIdentityFinish = identityFinish;
    const importedGroups = imported.animationGroups;
    const getGroup = (name) => importedGroups.find((group) => group.name.toLowerCase() === name.toLowerCase());
    const idle = getGroup(heroConfig.idleAnimation || 'idle') || getGroup('idle');
    const walk = getGroup('walk') || getGroup('walking_a');
    for (const group of importedGroups) group.stop();
    idle?.start(true);
    idle?.goToFrame(idle.from);
    scene.render();
    const groups = [...importedGroups,
      ...(heroId === 'teemo' ? createTeemoActionGroups(scene, skeleton) : []),
      ...(heroId === 'lux' ? createLuxActionGroups(scene, skeleton) : []),
      ...(heroId === 'ashe' ? createAsheActionGroups(scene, skeleton) : [])];
    for (const group of groups) group.stop();
    idle?.start(true);
    idle?.goToFrame(idle.from);
    const hand = skeleton.bones.find((bone) => ['hand_r', 'weaponr'].includes(bone.name.toLowerCase()))?.getTransformNode();
    let muzzle = null;
    if (hand) {
      muzzle = new TransformNode('muzzle', scene);
      muzzle.parent = heroId === 'teemo' && identityFinish?.muzzleAnchor ? identityFinish.muzzleAnchor : hand;
      muzzle.position.set(0, 0, heroId === 'jinx' ? 1.0 : heroId === 'teemo' ? 0.50 : 0.37);
    }
    for (const mesh of imported.meshes) {
      mesh.receiveShadows = true;
      if (mesh.getTotalVertices?.() > 0 && renderer.shadows) renderer.shadows.addShadowCaster(mesh, true);
    }
    root.position.x = player.x;
    root.position.z = player.z;
    setActorYaw(root, player.yaw);
    heroState.root = root;
    heroState.idle = idle;
    heroState.walk = walk;
    heroState.active = idle;
    heroState.actions = new Map(groups.map((group) => [group.name, group]));
    heroState.ready = true;
    heroState.vertices = imported.meshes.reduce((sum, mesh) => sum + (mesh.getTotalVertices?.() || 0), 0);
    window.__arena = window.__arena || {};
    window.__arena.hero = { loaded: true, id: heroId, label: heroConfig.label, body: heroConfig.fullBodyAsset,
      height: heroConfig.height, vertices: heroState.vertices, sculptVertices: heroState.vertices,
      weaponVertices: 0, weaponFit: 'integrated blowgun', surfaceFinish: 'full-body GLB', bones: skeleton.bones.length,
      rigNodes: skeleton.bones.map((bone) => bone.name), animations: groups.map((group) => group.name), muzzle: muzzle?.name || null,
      identityFinish: identityFinish?.accessory || null };
    window.__teemoArt = { root, muzzle, skeleton, groups };
    return;
  }
  const rigged = await SceneLoader.ImportMeshAsync(null, '/assets/kaykit-adventurers/', heroConfig.rig, scene);
  const rigSourceRoot = rigged.meshes.find((mesh) => !mesh.parent) || rigged.meshes[0];
  const root = new TransformNode(`local-player-${heroId}`, scene);
  setActorYaw(root, 0);
  rigSourceRoot.parent = root;
  root.computeWorldMatrix(true);
  let rigBounds = rigSourceRoot.getHierarchyBoundingVectors(true);
  const rigHeight = Math.max(0.01, rigBounds.max.y - rigBounds.min.y);
  root.scaling.setAll(heroConfig.height / rigHeight);
  root.computeWorldMatrix(true);
  rigBounds = rigSourceRoot.getHierarchyBoundingVectors(true);
  root.position.x -= (rigBounds.min.x + rigBounds.max.x) * 0.5;
  root.position.y -= rigBounds.min.y;
  root.position.z -= (rigBounds.min.z + rigBounds.max.z) * 0.5;

  const skeleton = rigged.skeletons[0];
  if (!skeleton) throw new Error('Babylon 角色骨架缺失。');
  const groups = [...rigged.animationGroups];
  const idle = groups.find((group) => group.name.toLowerCase() === 'idle');
  // Babylon can auto-start the first GLTF animation on import. Stop every
  // imported clip before selecting idle, otherwise it keeps overwriting the
  // procedural combat poses on the shared linked bone nodes.
  for (const group of groups) group.stop();
  idle?.start(true);
  idle?.goToFrame(idle.from);
  scene.render();

  let bound = { meshes: [], vertices: 0, handAnchors: { left: null, right: null } };
  if (heroConfig.body) {
    const sculpt = await SceneLoader.ImportMeshAsync(null, '/assets/hero-prototypes/', heroConfig.body, scene);
    const sculptRoot = sculpt.meshes.find((mesh) => !mesh.parent) || sculpt.meshes[0];
    const sculptMeshes = sculpt.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0);
    bound = bindSculptToBabylonRig({ scene, root, skeleton, sourceRoot: sculptRoot, sourceMeshes: sculptMeshes, targetHeight: rigHeight });
    surfaceFinish = cleanHeroVertexColors(scene, bound.meshes);
    for (const mesh of rigged.meshes) if (mesh.getTotalVertices?.() > 0) {
      const garenGreatsword = heroId === 'garen' && mesh.name === '2H_Sword';
      mesh.isVisible = garenGreatsword;
      if (garenGreatsword) {
        mesh.scaling.scaleInPlace(1.28);
        const steel = new PBRMaterial('Garen_Demacian_Greatsword_Steel', scene);
        steel.albedoColor = Color3.FromHexString('#91b4cc');
        steel.metallic = 0.64;
        steel.roughness = 0.36;
        steel.directIntensity = 0.65;
        steel.environmentIntensity = 0.32;
        mesh.material = steel;
      }
    }
  } else if (heroConfig.identity === 'teemo') {
    applyTeemoIdentityBabylon({ scene, rigged, skeleton, root });
  } else if (heroConfig.identity === 'lux') {
    applyLuxIdentityBabylon({ scene, rigged, skeleton, root });
  } else if (heroConfig.identity === 'annie') {
    applyAnnieIdentityBabylon({ scene, rigged, skeleton });
  }
  if (heroId === 'lux') {
    // Capture Lux action rest poses after the Mage idle has been applied and
    // the identity proportions are in place; otherwise the first cast snaps
    // back to the raw bind pose captured before idle initialization.
    idle?.stop();
    idle?.start(true);
    idle?.goToFrame(idle.from);
    scene.render();
    groups.push(...createLuxActionGroups(scene, skeleton));
  }
  let weaponBound = [];
  if (heroConfig.weapon) {
    const weapon = await SceneLoader.ImportMeshAsync(null, '/assets/hero-prototypes/', heroConfig.weapon, scene);
    const weaponRoot = weapon.meshes.find((mesh) => !mesh.parent) || weapon.meshes[0];
    weaponBound = bindWeaponToBabylonRig({
      scene, root, skeleton, sourceRoot: weaponRoot,
      sourceMeshes: weapon.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0),
      normalization: bound.root, anchors: bound.handAnchors,
    }) || [];
  }
  for (const mesh of bound.meshes) {
    mesh.receiveShadows = true;
    if (renderer.shadows) renderer.shadows.addShadowCaster(mesh, true);
  }
  if (!heroConfig.body) for (const mesh of rigged.meshes) {
    if (mesh.getTotalVertices?.() > 0 && mesh.isVisible && renderer.shadows) renderer.shadows.addShadowCaster(mesh, true);
  }
  for (const mesh of weaponBound) {
    mesh.receiveShadows = true;
    if (renderer.shadows) renderer.shadows.addShadowCaster(mesh, true);
  }
  root.position.x = player.x;
  root.position.z = player.z;
  setActorYaw(root, player.yaw);
  heroState.root = root;
  heroState.idle = idle;
  heroState.walk = groups.find((group) => group.name.toLowerCase() === 'walking_a');
  heroState.active = idle;
  heroState.actions = new Map(groups.map((group) => [group.name, group]));
  heroState.ready = true;
  const visualVertices = bound.vertices || rigged.meshes.reduce((sum, mesh) => sum + (mesh.getTotalVertices?.() || 0), 0);
  heroState.vertices = visualVertices;
  window.__arena.hero = { loaded: true, id: heroId, label: heroConfig.label, body: heroConfig.body, height: heroConfig.height,
    vertices: visualVertices, sculptVertices: bound.vertices, weaponVertices: weaponBound.reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0),
    weaponFit: weaponBound.fit || null, surfaceFinish, bones: skeleton.bones.length, rigNodes: rigged.transformNodes.map((node) => node.name), animations: groups.map((group) => group.name) };
}

createPlayerHero().catch((error) => {
  heroState.failed = error?.message || String(error);
  window.__arena = window.__arena || {};
  window.__arena.hero = { loaded: false, error: heroState.failed };
  const panel = document.getElementById('error');
  if (panel) { panel.style.display = 'block'; panel.textContent = `角色加载失败\n${error?.stack || error}`; }
  console.error('Babylon player hero failed', error);
});

let yaw = player.yaw;
let pitch = 0.30;
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let dragging = false;
let lastX = 0, lastY = 0;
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

let camDist = Math.max(8, Math.min(44, Number(params.get('distance')) || 12));

function stepPlayer(dt) {
  if (fixedCamera) return;
  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const moving = Boolean(fwd || strafe);
  heroState.moving = moving;
  if (!moving) {
    if (!heroState.busy && heroState.active !== heroState.idle && heroState.idle) {
      heroState.active?.stop(); heroState.idle.start(true); heroState.active = heroState.idle;
    }
    return;
  }
  const len = Math.hypot(fwd, strafe) || 1;
  const sp = player.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.8 : 1);
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
  // 前向 = (sinY, cosY)；右向 = (cosY, -sinY)
  const dx = (sinY * fwd + cosY * strafe) / len;
  const dz = (cosY * fwd - sinY * strafe) / len;
  player.x += dx * sp * dt;
  player.z += dz * sp * dt;
  const p = { x: player.x, z: player.z };
  resolveCircle(p, 0.65);
  player.x = p.x;
  player.z = p.z;
  player.yaw = Math.atan2(dx, dz);
  if (heroState.root) {
    heroState.root.position.x = player.x;
    heroState.root.position.z = player.z;
    setActorYaw(heroState.root, player.yaw);
  }
  if (!heroState.busy && heroState.active !== heroState.walk && heroState.walk) {
    heroState.active?.stop(); heroState.walk.start(true); heroState.active = heroState.walk;
  }
}

function updateCamera() {
  if (fixedCamera) return;
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  const cx = player.x - Math.sin(yaw) * cosP * camDist;
  const cz = player.z - Math.cos(yaw) * cosP * camDist;
  const cy = 4.6 + sinP * camDist;
  renderer.camera.position.set(cx, cy, cz);
  renderer.camera.setTarget(new Vector3(player.x, 1.7, player.z));
  renderer.updateSunAnchor(player.x, player.z);
}

// ---- HUD ----
const $ = (id) => document.getElementById(id);
const hudFps = $('hudFps'), hudMs = $('hudMs'), hudObj = $('hudObj'), hudTris = $('hudTris');
let frames = 0, acc = 0;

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
    for (let i = 0; i < t.length; i++) {
      const m = t.data[i];
      const ind = m?.getTotalIndices?.() || 0;
      tris += ind / 3;
    }
    hudTris.textContent = tris > 1000 ? `${(tris / 1000).toFixed(1)}k` : String(Math.round(tris));
  }
  frames = 0;
  acc = 0;
}

function updateHeroAction(dt) {
  const clip = heroState.active;
  if (!clip?.metadata?.proceduralAction || !updateProceduralActionGroup(clip, dt)) return;
  heroState.busy = false;
  heroIdentityFinish?.setCombatPose?.(false);
  const resume = heroState.moving ? heroState.walk : heroState.idle;
  if (resume) { resume.start(true); heroState.active = resume; }
}

renderer.start((dt) => {
  const step = Math.min(0.05, dt);
  stepPlayer(step);
  updateCamera();
  updateWorldBabylon(step, player.x, player.z);
  updateHeroAction(step);
  updateHud(step);
});

updateCamera();
document.body.dataset.ready = '1';
window.__arena = {
  renderer,
  world,
  player,
  heroState,
  playHeroAction(name) {
    const clipName = heroConfig.actions?.[name] || name;
    const group = heroState.actions.get(clipName)
      || [...heroState.actions.entries()].find(([clip]) => clip.toLowerCase().startsWith(clipName.toLowerCase()))?.[1];
    if (!heroState.ready || !group || heroState.busy) return false;
    heroState.active?.stop();
    heroState.busy = true;
    heroState.active = group;
    heroIdentityFinish?.setCombatPose?.(/rifle fire|rifle reload|teemo_basic_attack|teemo_blinding_dart/i.test(group.name));
    if (group.metadata?.proceduralAction) {
      group.metadata.elapsed = 0;
      return true;
    }
    group.onAnimationGroupEndObservable.addOnce(() => {
      heroState.busy = false;
      heroIdentityFinish?.setCombatPose?.(false);
      const resume = heroState.moving ? heroState.walk : heroState.idle;
      if (resume) { resume.start(true); heroState.active = resume; }
    });
    group.start(false);
    return true;
  },
  get yaw() { return yaw; },
  set yaw(v) { yaw = v; },
  get quality() { return renderer.quality; },
  setQuality: (q) => renderer.applyQuality(q),
  stats: () => ({
    fps: renderer.engine.getFps(),
    activeMeshes: renderer.scene.getActiveMeshes().length,
    totalVertices: renderer.scene.getTotalVertices(),
    drawCalls: renderer.engine._drawCalls?.current ?? null,
    thinInstances: world.drawStats.thinInstances,
    meshes: renderer.scene.meshes.length,
    quality: renderer.quality,
  }),
};
