// Babylon 版静态世界：地面贴图、水面、岩壁、草丛、树、基地平台与水晶、野区晶簇、远景天际线。
// 只读 map.js 的网格与 mapInfo，不改碰撞、路线、出生点。
// 与 world.js 的分工：世界.js 继续服务 Three 主线；本文件是 Babylon 后端的等价实现。
import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { HALF, N, CS, T, grid, cx2w, idx, inGrid, mapInfo } from '../map.js';
import { mulberry32 } from '../util.js';
import {
  makeGroundCanvas,
  makeMaskCanvas,
  makeNoiseCanvas,
  makeRockCanvas,
} from './textures.js';

export const world = {
  root: null,
  bushClusters: [],
  crystals: [],
  fountains: [],
  enemyBaseProps: [],
  water: null,
  time: 0,
  drawStats: { thinInstances: 0, instances: 0, meshes: 0 },
};

function canvasTexture(scene, cv, name, opts = {}) {
  const tex = new DynamicTexture(name, { width: cv.width, height: cv.height }, scene, false);
  tex.getContext().drawImage(cv, 0, 0);
  tex.update(false);
  tex.hasAlpha = !!opts.alpha;
  if (opts.repeat) {
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
  }
  // three 的 PlaneGeometry 旋转后 v 轴朝 +z，Babylon CreateGround 的 v 轴朝 -z，需要镜像
  tex.vScale = -1;
  tex.vOffset = 1;
  return tex;
}

// Babylon 的 Color3.FromHexString 直接把 sRGB 数值当线性用，而 three 的
// new THREE.Color('#xxx') 在 colorManagement 下会转线性。不转换的话深色材质会亮 2~3 倍
// （实测岩壁发白、地面偏亮就是这个原因）。统一在这里做 sRGB→线性。
const toLin = (hex) => Color3.FromHexString(hex).toLinearSpace();

function stdMat(scene, name, cfg = {}) {
  const m = new StandardMaterial(name, scene);
  if (cfg.color != null) m.diffuseColor = toLin(cfg.color);
  else m.diffuseColor = new Color3(1, 1, 1);
  if (cfg.emissive != null) m.emissiveColor = toLin(cfg.emissive);
  if (cfg.specular != null) m.specularColor = toLin(cfg.specular);
  // 默认高光压到接近 0：three 侧多数世界物件是 Lambert / 高 roughness，Babylon 的
  // StandardMaterial 默认高光在淡蓝补光下会泛出青白色（实测岩石变青白球），必须压掉。
  else m.specularColor = new Color3(0.012, 0.013, 0.015);
  if (cfg.specularPower != null) m.specularPower = cfg.specularPower;
  else m.specularPower = 96;
  if (cfg.unlit) {
    m.disableLighting = true;
    m.emissiveColor = cfg.color != null ? toLin(cfg.color) : new Color3(1, 1, 1);
    m.diffuseColor = new Color3(0, 0, 0);
  }
  if (cfg.alpha != null) m.alpha = cfg.alpha;
  if (cfg.backFace) m.backFaceCulling = false;
  return m;
}

// 建筑体块用方形：二十面体不管换什么颜色，轮廓都还是"石头"。
// 早期版本在这里做顶点抖动模拟岩石，赛博朋克化后必须放弃——直角体块才读得出被拆毁的街区。
function createRockMesh(scene) {
  const rock = MeshBuilder.CreateBox('rock-base', { width: 1, height: 1, depth: 1 }, scene);
  rock.isVisible = false;
  return rock;
}

function thinInstanceMesh(mesh, matrices, colors) {
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, false);
  if (colors && colors.length) mesh.thinInstanceSetBuffer('color', new Float32Array(colors), 4, false);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  mesh.isPickable = false;
  return mesh;
}

const _m = new Matrix();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();

// 把一组「同材质」网格烘焙成世界坐标后合并成单个网格，压 draw call。
// parts: [{ mesh, x, y, z, rx, ry, rz, sx, sy, sz }]，坐标已是世界坐标。
// 半透明也不要走 thin instance（Babylon 有跨屏异常三角面的坑），合并网格是安全写法。
function mergeParts(parts, name) {
  const baked = [];
  for (const p of parts) {
    const m = p.mesh;
    m.parent = null;
    m.position.set(p.x || 0, p.y || 0, p.z || 0);
    m.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
    m.scaling.set(p.sx == null ? 1 : p.sx, p.sy == null ? 1 : p.sy, p.sz == null ? 1 : p.sz);
    m.bakeCurrentTransformIntoVertices(false);
    m.material = null;
    m.isVisible = true;
    baked.push(m);
  }
  if (!baked.length) return null;
  if (baked.length === 1) {
    const only = baked[0];
    only.name = name;
    return only;
  }
  const merged = Mesh.MergeMeshes(baked, true, true, undefined, false, false);
  if (merged) merged.name = name;
  return merged;
}

function pushMatrix(out, x, y, z, yaw, sx, sy, sz) {
  Quaternion.RotationAxisToRef(Vector3.UpReadOnly, yaw || 0, _q);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  Matrix.Compose(_s, _q, _p).copyToArray(out, out.length);
  return out;
}

export function buildWorldBabylon(scene, renderer) {
  const rng = mulberry32(99);
  const root = new TransformNode('world-root', scene);
  world.root = root;
  world.bushClusters = [];
  world.crystals = [];
  world.fountains = [];
  world.enemyBaseProps = [];
  world.drawStats = { thinInstances: 0, instances: 0, meshes: 0 };

  const cast = (mesh) => {
    if (renderer?.shadows) renderer.shadows.addShadowCaster(mesh);
    return mesh;
  };
  const receive = (mesh) => {
    if (renderer?.trackReceiveShadow) renderer.trackReceiveShadow(mesh);
    else mesh.receiveShadows = true;
    return mesh;
  };

  // ---- 地面 ----
  const ground = MeshBuilder.CreateGround('ground', { width: HALF * 2, height: HALF * 2, subdivisions: 2 }, scene);
  const groundMat = stdMat(scene, 'ground-mat', { specular: '#000000' });
  groundMat.diffuseTexture = canvasTexture(scene, makeGroundCanvas(2048), 'ground-tex');
  groundMat.specularColor = Color3.Black();
  ground.material = groundMat;
  ground.parent = root;
  ground.isPickable = false;
  receive(ground);
  world.ground = ground;

  // ---- 车道霓虹导引条 ----
  const laneCells = [];
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) if (grid[idx(cx, cz)] === T.LANE) laneCells.push([cx, cz]);
  }
  const stripCount = Math.ceil(laneCells.length / 2);
  if (stripCount) {
    // 逐实例颜色在 unlit 材质下不参与着色，按颜色分组各用一个材质与本 draw call
    const stripGroups = [
      { color: '#24cfff', mats: [] },
      { color: '#ff3d9d', mats: [] },
    ];
    for (let i = 0; i < stripCount; i++) {
      const [cx, cz] = laneCells[i * 2];
      const g = i % 4 === 0 ? stripGroups[1] : stripGroups[0];
      pushMatrix(g.mats, cx2w(cx), 0.035, cx2w(cz), Math.PI / 4, 1, 1, 1);
    }
    stripGroups.forEach((g, i) => {
      if (!g.mats.length) return;
      const mesh = MeshBuilder.CreateBox(`lane-strip-${i}`, { width: 2.2, height: 0.018, depth: 0.05 }, scene);
      mesh.material = stdMat(scene, `lane-strip-mat-${i}`, { unlit: true, color: g.color });
      mesh.parent = root;
      thinInstanceMesh(mesh, g.mats, null);
      world.drawStats.thinInstances += g.mats.length / 16;
    });
  }

  // ---- 导引塔（成对霓虹信标）----
  // 每座塔原本 7 个 mesh，成百座就是数百 draw call。改为按「金属 / 霓虹 / 屏幕」三个材质桶
  // 全图烘焙合并：无论多少座塔，最终只留 6 个网格（2 色 × 3 桶）。
  const pylonMetal = stdMat(scene, 'pylon-metal', { color: '#263b4d', specular: '#5c7f99', specularPower: 42 });
  const pylonBuckets = new Map();
  const pylonBucket = (hex) => {
    let b = pylonBuckets.get(hex);
    if (!b) {
      b = { metal: [], neon: [], screen: [] };
      pylonBuckets.set(hex, b);
    }
    return b;
  };
  const addPylon = (x, z, hex) => {
    const b = pylonBucket(hex);
    b.metal.push({ mesh: MeshBuilder.CreateCylinder('p-base', { diameterTop: 0.68, diameterBottom: 0.96, height: 0.22, tessellation: 8 }, scene), x, y: 0.11, z });
    b.metal.push({ mesh: MeshBuilder.CreateBox('p-mast', { width: 0.13, height: 2.7, depth: 0.13 }, scene), x, y: 1.48, z });
    b.neon.push({ mesh: MeshBuilder.CreateBox('p-core', { width: 0.09, height: 2.25, depth: 0.035 }, scene), x, y: 1.5, z: z + 0.09 });
    for (const y of [2.78, 2.22]) {
      b.neon.push({ mesh: MeshBuilder.CreateBox('p-bar', { width: 1.02, height: 0.055, depth: 0.06 }, scene), x, y, z: z + 0.14 });
    }
    b.screen.push({ mesh: MeshBuilder.CreatePlane('p-screen', { width: 0.88, height: 0.52 }, scene), x, y: 2.5, z: z + 0.13 });
  };
  for (let i = 26; i < laneCells.length; i += 64) {
    const [cx, cz] = laneCells[i];
    const x = cx2w(cx), z = cx2w(cz), offset = 2.9 / Math.SQRT2;
    addPylon(x + offset, z - offset, '#25cfff');
    addPylon(x - offset, z + offset, '#ff3d9d');
  }
  for (const [hex, b] of pylonBuckets) {
    const metal = mergeParts(b.metal, `pylon-metal-${hex}`);
    if (metal) {
      metal.material = pylonMetal;
      metal.parent = root;
      cast(metal);
      receive(metal);
      world.drawStats.meshes++;
    }
    const neon = mergeParts(b.neon, `pylon-neon-${hex}`);
    if (neon) {
      neon.material = stdMat(scene, `pylon-neon-${hex}`, { unlit: true, color: hex });
      neon.parent = root;
      world.drawStats.meshes++;
    }
    const screen = mergeParts(b.screen, `pylon-screen-${hex}`);
    if (screen) {
      screen.material = stdMat(scene, `pylon-screen-${hex}`, { unlit: true, color: hex, alpha: 0.28, backFace: true });
      screen.parent = root;
      world.drawStats.meshes++;
    }
  }

  // ---- 远景天际线（视觉only，落在可行走网格之外）----
  const skyMats = [];
  const winGroups = [
    { color: '#24cfff', mats: [] },
    { color: '#ff3d9d', mats: [] },
  ];
  for (let i = 0; i < 32; i++) {
    const edge = i % 4, slot = (i / 4) | 0, along = -HALF + 18 + slot * 38 + (rng() - 0.5) * 10;
    const width = 5 + rng() * 6, depth = 5 + rng() * 7, height = 15 + rng() * 22;
    const x = edge === 0 ? -HALF - 9 : edge === 1 ? HALF + 9 : along;
    const z = edge === 2 ? -HALF - 9 : edge === 3 ? HALF + 9 : along;
    pushMatrix(skyMats, x, height * 0.5, z, 0, width, height, depth);
    for (let side = 0; side < 2; side++) {
      const faceX = edge < 2 ? x + (edge === 0 ? 1 : -1) * (width * 0.5 + 0.06) : x + (side ? width * 0.22 : -width * 0.22);
      const faceZ = edge >= 2 ? z + (edge === 2 ? 1 : -1) * (depth * 0.5 + 0.06) : z + (side ? depth * 0.22 : -depth * 0.22);
      const g = (i + side) % 3 === 0 ? winGroups[1] : winGroups[0];
      pushMatrix(g.mats, faceX, height * 0.55, faceZ, 0, 0.10, height * 0.72, 0.09);
    }
  }
  const skyBase = MeshBuilder.CreateBox('skyline-base', { width: 1, height: 1, depth: 1 }, scene);
  skyBase.material = stdMat(scene, 'skyline-mat', { color: '#4a6b88', emissive: '#16283c', specular: '#22384a', specularPower: 30 });
  skyBase.parent = root;
  thinInstanceMesh(skyBase, skyMats, null);
  winGroups.forEach((g, i) => {
    if (!g.mats.length) return;
    const winBase = MeshBuilder.CreateBox(`skyline-win-${i}`, { width: 1, height: 1, depth: 1 }, scene);
    winBase.material = stdMat(scene, `skyline-win-mat-${i}`, { unlit: true, color: g.color });
    winBase.parent = root;
    thinInstanceMesh(winBase, g.mats, null);
  });
  world.drawStats.thinInstances += skyMats.length / 16 + (winGroups[0].mats.length + winGroups[1].mats.length) / 16;

  // ---- 水面 ----
  const water = MeshBuilder.CreateGround('water', { width: HALF * 2, height: HALF * 2, subdivisions: 2 }, scene);
  const waterMat = stdMat(scene, 'water-mat', { alpha: 0.50, backFace: true });
  const noiseTex = canvasTexture(scene, makeNoiseCanvas(128), 'water-noise', { repeat: true });
  noiseTex.uScale = 14;
  noiseTex.vScale = -14;
  const maskTex = canvasTexture(scene, makeMaskCanvas(512), 'water-mask', { alpha: true });
  waterMat.diffuseTexture = noiseTex;
  waterMat.opacityTexture = maskTex;
  waterMat.opacityTexture.getAlphaFromRGB = false;
  waterMat.diffuseColor = toLin('#35e0c0');
  waterMat.disableLighting = true;
  waterMat.emissiveColor = toLin('#35e0c0');
  waterMat.specularColor = Color3.Black();
  water.material = waterMat;
  water.position.y = 0.06;
  water.parent = root;
  water.alphaIndex = 1;
  water.isPickable = false;
  world.water = water;

  // ---- 岩壁：临路墙拆成错落岩石，内部墙保持整块 ----
  const wallCells = [];
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) if (grid[idx(cx, cz)] === T.WALL) wallCells.push([cx, cz]);
  }
  const rockBase = createRockMesh(scene);
  const rockTex = canvasTexture(scene, makeRockCanvas(128), 'rock-tex', { repeat: true });
  // Babylon 的 thin instance 逐实例 color buffer 在 StandardMaterial 下不稳定（实测被忽略，
  // 岩石全变成材质基色的亮白）。改用「按色调分 5 桶 + 每桶独立材质」，与树冠同一套可靠做法。
  const rockBuckets = [[], [], [], [], []];
  // 楼顶灯箱按颜色分桶，最后每桶一个 thin instance
  const roofBuckets = new Map();
  const roofPalette = ['#2ad0ff', '#2ad0ff', '#18f0d0', '#ff3d9d', '#8b5cff', '#ffc23d'];
  const roofBucket = (hex) => {
    let b = roofBuckets.get(hex);
    if (!b) { b = []; roofBuckets.set(hex, b); }
    return b;
  };
  // 建筑外墙色：冷蓝灰预制混凝土。亮度对齐原岩石灰（#8e998a~#bec9b3），
  // 只是色相从绿转到蓝——压暗会直接让墙塌成黑块。
  const rockColors = ['#7a8a9e', '#8798ac', '#94a5ba', '#a1b2c7', '#aebfd4'];
  rockBase.setEnabled(true);
  rockBase.isVisible = true;

  const treeCells = [];
  for (const [cx, cz] of wallCells) {
    let open = 0, jungle = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x2 = cx + dx, z2 = cz + dz;
        if (!inGrid(x2, z2)) continue;
        const t = grid[idx(x2, z2)];
        if (t !== T.WALL) {
          open++;
          if (t === T.GROUND || t === T.BUSH) jungle++;
        }
      }
    }
    const wx = cx2w(cx), wz = cx2w(cz);
    const rubble = open >= 3 && rng() < 0.7;
    const chunks = rubble ? 2 + (rng() < 0.5 ? 1 : 0) : 1;
    let topH = 0;
    for (let k = 0; k < chunks; k++) {
      const h = rubble ? 1.55 + rng() * 2.55 : open ? 2.7 + rng() * 2.6 : 4.2 + rng() * 2.8;
      topH = Math.max(topH, h);
      const rot = (rng() - 0.5) * 0.5;
      const ox = rubble ? (rng() - 0.5) * CS * 0.7 : 0;
      const oz = rubble ? (rng() - 0.5) * CS * 0.7 : 0;
      const w = rubble ? CS * (0.72 + rng() * 0.46) : CS * (1.04 + rng() * 0.16);
      const sx = w * (0.92 + rng() * 0.18), sz = w * (0.86 + rng() * 0.22);
      const bi = Math.min(4, (rng() * 5) | 0);
      // Box 原点在几何中心，抬到半高才是「立在地面上」
      pushMatrix(rockBuckets[bi], wx + ox, h * 0.5, wz + oz, rot, sx, h, sz);
    }
    // 只有露在外面的建筑给灯箱，内部实心块保持黑，避免全图均匀发亮
    if (open > 0) {
      const hex = roofPalette[(rng() * roofPalette.length) | 0];
      pushMatrix(roofBucket(hex), wx, topH + 0.035, wz, 0, CS * (0.40 + rng() * 0.18), 1, CS * (0.40 + rng() * 0.18));
    }
    if (open && jungle >= 2 && rng() < 0.42) treeCells.push([cx, cz, rubble ? 2.6 : 5]);
  }
  // 楼顶灯箱：每色一个 thin instance，全图只增加 5 个 draw call
  for (const [hex, mats] of roofBuckets) {
    if (!mats.length) continue;
    const roof = MeshBuilder.CreateBox(`roof-${hex}`, { width: 1, height: 0.05, depth: 1 }, scene);
    roof.material = stdMat(scene, `roof-mat-${hex}`, { unlit: true, color: hex, alpha: 0.55 });
    roof.material.backFaceCulling = false;
    roof.parent = root;
    thinInstanceMesh(roof, mats, null);
    world.drawStats.meshes++;
  }
  let rockInstances = 0;
  rockBuckets.forEach((bucket, i) => {
    if (!bucket.length) return;
    const mesh = i === 0 ? rockBase : rockBase.clone(`rock-${i}`);
    mesh.name = `rock-${i}`;
    mesh.setEnabled(true);
    mesh.isVisible = true;
    mesh.parent = root;
    const mat = stdMat(scene, `rock-mat-${i}`, { color: rockColors[i], specular: '#3a4a5c', specularPower: 26 });
    mat.diffuseTexture = rockTex;
    mesh.material = mat;
    thinInstanceMesh(mesh, bucket, null);
    cast(mesh);
    rockInstances += bucket.length / 16;
  });
  world.drawStats.thinInstances += rockInstances;
  world.rocks = rockBase;

  // ---- 全息广告塔（替代原「树」）：金属桁架 + 逐层错位发光屏 ----
  // 地图上只要还长着树，第一眼就是峡谷而不是夜城，所以形态必须换掉。
  const trunkBase = MeshBuilder.CreateBox('pole-base', { width: 0.42, height: 1, depth: 0.42 }, scene);
  trunkBase.material = stdMat(scene, 'pole-mat', { color: '#2b3441', specular: '#6b8299', specularPower: 48 });
  trunkBase.parent = root;
  const crownBase = MeshBuilder.CreateBox('panel-base', { width: 1, height: 1, depth: 0.20 }, scene);
  const crownMats = new Map();
  const crownBuckets = [[], [], []];
  const trunkMats = [];
  const trunkCols = [];
  for (const [cx, cz, h] of treeCells) {
    const tall = rng() < 0.35;
    const layers = tall ? 3 : 2;
    const baseR = tall ? 1.05 + rng() * 0.45 : 1.7 + rng() * 0.85;
    const poleH = (tall ? 7.2 : 5.6) + rng() * 2.2;
    const x0 = cx2w(cx), z0 = cx2w(cz);
    pushMatrix(trunkMats, x0, h + poleH * 0.5, z0, rng() * 6.28, 1, poleH, 1);
    const faceYaw = Math.atan2(-x0, -z0);
    for (let l = 0; l < layers; l++) {
      const w = baseR * (2.2 - l * 0.25);
      const ph = (tall ? 2.1 : 1.8) + rng() * 0.6;
      const py = h + poleH * 0.52 + (l - (layers - 1) / 2) * (ph + 0.28);
      const idxBucket = tall ? 2 : (rng() < 0.5 ? 0 : 1);
      const bucket = crownBuckets[idxBucket];
      pushMatrix(bucket, x0, py, z0, faceYaw, w, ph, 1);
    }
  }
  if (trunkMats.length) {
    thinInstanceMesh(trunkBase, trunkMats, trunkCols.length ? trunkCols : null);
    cast(trunkBase);
    world.drawStats.thinInstances += trunkMats.length / 16;
  }
  // 青为主色，品红/紫点缀；unlit 保证广告屏自发光，不被夜景主光压暗
  const crownColors = ['#2ad0ff', '#ff3d9d', '#8b5cff'];
  crownBuckets.forEach((bucket, i) => {
    if (!bucket.length) return;
    const mesh = crownBase.clone(`crown-${i}`);
    mesh.parent = root;
    const mat = stdMat(scene, `crown-mat-${i}`, { unlit: true, color: crownColors[i] });
    mesh.material = mat;
    crownMats.set(i, mat);
    thinInstanceMesh(mesh, bucket, null);
    cast(mesh);
    world.drawStats.thinInstances += bucket.length / 16;
  });
  crownBase.setEnabled(false);

  // ---- 草丛：按连通域合并，靠近时整体变透明 ----
  const visited = new Uint8Array(N * N);
  const bushBase = MeshBuilder.CreateSphere('bush-base', { diameter: 1, segments: 10 }, scene);
  bushBase.setEnabled(false);
  const bushMatCache = [];
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const start = idx(cx, cz);
      if (grid[start] !== T.BUSH || visited[start]) continue;
      const cells = [];
      const stack = [start];
      visited[start] = 1;
      while (stack.length) {
        const cur = stack.pop();
        cells.push(cur);
        const x = cur % N, z = (cur / N) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x2 = x + dx, z2 = z + dz;
          if (!inGrid(x2, z2)) continue;
          const ni = idx(x2, z2);
          if (grid[ni] === T.BUSH && !visited[ni]) {
            visited[ni] = 1;
            stack.push(ni);
          }
        }
      }
      let sx = 0, sz = 0;
      // Babylon 的 thin instance 在多簇共几何 + 半透明组合下会产生异常大三角面，
      // 这里改为「烘焙变换后合并成单个网格」，与 Three 版 mergeGeometries 等价。
      const parts = [];
      for (const ci of cells) {
        const x = cx2w(ci % N), z = cx2w((ci / N) | 0);
        sx += x;
        sz += z;
        for (let k = 0; k < 4; k++) {
          const r = 1.25 + rng() * 0.72;
          const h = 0.82 + rng() * 0.52;
          const tmp = bushBase.clone('bush-part');
          tmp.setEnabled(true);
          tmp.position.set(x + (rng() - 0.5) * CS * 0.52, h * 0.86, z + (rng() - 0.5) * CS * 0.52);
          tmp.rotation.y = rng() * 6.28;
          tmp.scaling.set(r, h * 1.3, r * (0.78 + rng() * 0.32));
          tmp.bakeCurrentTransformIntoVertices();
          parts.push(tmp);
        }
      }
      const mat = stdMat(scene, `bush-mat-${world.bushClusters.length}`, {
        color: '#1d4a52',
        alpha: 0.72,
      });
      mat.backFaceCulling = false;
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      merged.name = `bush-${world.bushClusters.length}`;
      merged.parent = root;
      merged.material = mat;
      merged.isPickable = false;
      receive(merged);
      bushMatCache.push(mat);
      let radius = 0;
      const ax = sx / cells.length, az = sz / cells.length;
      for (const ci of cells) radius = Math.max(radius, Math.hypot(cx2w(ci % N) - ax, cx2w((ci / N) | 0) - az));
      world.bushClusters.push({ mesh: merged, mat, x: ax, z: az, radius: radius + 2.5, opacity: 0.72 });
    }
  }

  // ---- 基地：泉水平台 ----
  const makePlatform = (x, z, hex) => {
    const node = new TransformNode('platform', scene);
    node.position.set(x, 0, z);
    node.parent = root;
    const base = MeshBuilder.CreateCylinder('plat-base', { diameterTop: 12.4, diameterBottom: 13.6, height: 0.35, tessellation: 40 }, scene);
    base.material = stdMat(scene, 'plat-mat', { color: '#2b3442' });
    base.position.y = 0.17;
    base.parent = node;
    receive(base);
    const ring = MeshBuilder.CreateTorus('plat-ring', { diameter: 10.2, thickness: 1.0, tessellation: 48 }, scene);
    ring.material = stdMat(scene, 'plat-ring-mat', { unlit: true, color: hex, alpha: 0.75, backFace: true });
    ring.position.y = 0.38;
    ring.scaling.y = 0.06;
    ring.parent = node;
    const inner = MeshBuilder.CreateDisc('plat-inner', { radius: 4.6, tessellation: 48 }, scene);
    inner.rotation.x = Math.PI / 2;
    inner.material = stdMat(scene, 'plat-inner-mat', { unlit: true, color: hex, alpha: 0.18, backFace: true });
    inner.position.y = 0.37;
    inner.parent = node;
    if (hex.toLowerCase() === '#ff5a4a') world.fountains.push({ mesh: node, x, z });
    world.drawStats.meshes += 3;
  };
  makePlatform(mapInfo.extractions.blueFountain.x, mapInfo.extractions.blueFountain.z, '#4aa8ff');
  makePlatform(mapInfo.extractions.enemyFountain.x, mapInfo.extractions.enemyFountain.z, '#ff5a4a');

  // ---- 基地水晶 ----
  // 每颗水晶原本 28 个 mesh。基座/台阶/环/柱按「石 / 边 / 镶边」三桶合并，
  // 只有会自转浮动的宝石与 4 枚碎片保持独立（它们需要逐帧改 transform）。
  const cryStone = stdMat(scene, 'cry-stone', { color: '#343c49', specular: '#4a5560', specularPower: 26 });
  const cryEdge = stdMat(scene, 'cry-edge', { color: '#9ba8b5', specular: '#dfe8ef', specularPower: 90 });
  const cryPalette = {
    1: {
      gem: stdMat(scene, 'cry-gem-blue', { color: '#4aa8ff', emissive: '#4aa8ff', specular: '#ffffff', specularPower: 120 }),
      trim: stdMat(scene, 'cry-trim-blue', { color: '#7ce8ff', emissive: '#4aa8ff', specular: '#ffffff', specularPower: 80 }),
    },
    0: {
      gem: stdMat(scene, 'cry-gem-red', { color: '#ff4a4a', emissive: '#ff4a4a', specular: '#ffffff', specularPower: 120 }),
      trim: stdMat(scene, 'cry-trim-red', { color: '#ff9877', emissive: '#ff4a4a', specular: '#ffffff', specularPower: 80 }),
    },
  };
  for (const cr of mapInfo.crystals) {
    const isBlue = cr.team === 1;
    const pal = cryPalette[isBlue ? 1 : 0];
    const stoneParts = [], edgeParts = [], trimParts = [];
    const put = (bucket, mesh, lx, ly, lz, rot, scl) => {
      bucket.push({
        mesh, x: cr.x + lx, y: ly, z: cr.z + lz,
        rx: rot?.x, ry: rot?.y, rz: rot?.z,
        sx: scl?.x, sy: scl?.y, sz: scl?.z,
      });
    };

    put(stoneParts, MeshBuilder.CreateCylinder('cry-ped', { diameterTop: 6.3, diameterBottom: 7.1, height: 0.56, tessellation: 12 }, scene), 0, 0.28, 0);
    put(edgeParts, MeshBuilder.CreateCylinder('cry-step', { diameterTop: 5.4, diameterBottom: 6.2, height: 0.32, tessellation: 12 }, scene), 0, 0.72, 0);
    put(trimParts, MeshBuilder.CreateTorus('cry-oring', { diameter: 6.04, thickness: 0.18, tessellation: 48 }, scene), 0, 0.91, 0, null, { y: 0.4 });
    put(edgeParts, MeshBuilder.CreateTorus('cry-iring', { diameter: 4.48, thickness: 0.09, tessellation: 48 }, scene), 0, 0.96, 0, null, { y: 0.4 });
    put(trimParts, MeshBuilder.CreateTorus('cry-halo', { diameter: 2.84, thickness: 0.14, tessellation: 40 }, scene), 0, 3.05, 0, null, { y: 0.35 });

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3, px = Math.cos(a) * 2.75, pz = Math.sin(a) * 2.75;
      put(stoneParts, MeshBuilder.CreateCylinder('cry-pillar', { height: 2.6, diameterTop: 0.58, diameterBottom: 0.86, tessellation: 7 }, scene),
        px, 1.55, pz, { z: -Math.cos(a) * 0.12, x: Math.sin(a) * 0.12 });
      put(trimParts, MeshBuilder.CreatePolyhedron('cry-cap', { type: 1, size: 0.43 }, scene), px, 2.95, pz, null, { y: 1.45 });
      put(edgeParts, MeshBuilder.CreateTorus('cry-collar', { diameter: 0.74, thickness: 0.09, tessellation: 16 }, scene), px, 2.55, pz, { x: Math.PI / 2 });
    }

    for (const [bucket, mat, label] of [
      [stoneParts, cryStone, 'stone'],
      [edgeParts, cryEdge, 'edge'],
      [trimParts, pal.trim, 'trim'],
    ]) {
      const merged = mergeParts(bucket, `crystal-${label}`);
      if (!merged) continue;
      merged.material = mat;
      merged.parent = root;
      world.drawStats.meshes++;
      if (label === 'stone') { cast(merged); receive(merged); }
    }

    // 动画件：主宝石 + 4 枚环绕碎片（必须独立网格）
    const gem = MeshBuilder.CreatePolyhedron('cry-gem', { type: 1, size: 1.55 }, scene);
    gem.material = pal.gem;
    gem.position.set(cr.x, 3.15, cr.z);
    gem.scaling.set(0.88, 1.55, 0.88);
    gem.parent = root;
    world.drawStats.meshes++;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const shard = MeshBuilder.CreatePolyhedron('cry-shard', { type: 1, size: 0.48 }, scene);
      shard.material = pal.gem;
      shard.position.set(cr.x + Math.cos(a) * 1.85, 2.2 + (i % 2) * 0.48, cr.z + Math.sin(a) * 1.85);
      shard.scaling.set(0.72, 1.45, 0.72);
      shard.parent = root;
      world.crystals.push({ mesh: shard, baseY: shard.position.y, speed: 0.8 + i * 0.08, amp: 0.12 });
      world.drawStats.meshes++;
    }
    world.crystals.push({ mesh: gem, baseY: 3.15, speed: 0.55, amp: 0.2 });
    if (!isBlue) world.enemyBaseProps.push({ mesh: gem, x: cr.x, z: cr.z });
  }

  // ---- 野区发光晶簇 ----
  const decoMats = [];
  for (const r of mapInfo.rooms) {
    if (r.pit) continue;
    for (let k = 0; k < 3; k++) {
      const a = rng() * Math.PI * 2;
      const rad = r.r + 1.2;
      const x = cx2w(r.cx) + Math.cos(a) * rad * CS;
      const z = cx2w(r.cz) + Math.sin(a) * rad * CS;
      const gx = Math.floor((x + HALF) / CS), gz = Math.floor((z + HALF) / CS);
      if (inGrid(gx, gz) && grid[idx(gx, gz)] === T.WALL) {
        pushMatrix(decoMats, x, 4.6 + rng() * 0.8, z, rng() * 6.28, 1 + rng(), 1.6 + rng() * 1.5, 1 + rng());
      }
    }
  }
  if (decoMats.length) {
    const decoBase = MeshBuilder.CreatePolyhedron('deco-base', { type: 1, size: 0.6 }, scene);
    decoBase.material = stdMat(scene, 'deco-mat', { color: '#8a5cff', emissive: '#5a2cff', specular: '#b9a0ff', specularPower: 60 });
    decoBase.parent = root;
    thinInstanceMesh(decoBase, decoMats, null);
    world.drawStats.thinInstances += decoMats.length / 16;
  }

  return world;
}

export function updateWorldBabylon(dt, px, pz) {
  world.time += dt;
  if (world.water?.material?.diffuseTexture) {
    const t = world.water.material.diffuseTexture;
    t.uOffset = (world.time * 0.012) % 1;
    t.vOffset = -(world.time * 0.03) % 1;
  }
  for (const c of world.crystals) {
    c.mesh.rotation.y += dt * (c.speed || 0.6);
    c.mesh.rotation.x += dt * 0.11;
    c.mesh.position.y = c.baseY + Math.sin(world.time * 1.4 + c.baseY) * (c.amp || 0.25);
  }
  for (const b of world.bushClusters) {
    const near = Math.hypot(px - b.x, pz - b.z) < b.radius + 2;
    const target = near ? 0.14 : 0.72;
    if (Math.abs(b.opacity - target) > 0.005) {
      b.opacity += (target - b.opacity) * Math.min(1, dt * 8);
      b.mat.alpha = b.opacity;
    }
  }
}
