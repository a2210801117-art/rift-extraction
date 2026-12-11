// 峡谷地图：网格数据生成、碰撞、视线、寻路
import { mulberry32 } from './util.js';

export const N = 80; // 网格边长
export const CS = 4; // 每格世界尺寸
export const HALF = (N * CS) / 2; // 160
export const T = { GROUND: 0, WALL: 1, RIVER: 2, BUSH: 3, LANE: 4, BASE: 5 };
const PRIO = [0, -1, 2, 3, 4, 5]; // 覆盖优先级（高的覆盖低的；墙最低）

export const grid = new Uint8Array(N * N).fill(T.WALL);
export const zone = new Uint8Array(N * N); // 0 中立 1 蓝方基地 2 红方基地

export const mapInfo = {
  camps: [],
  turrets: [],
  containers: [],
  eliteSpawns: [],
  extractions: {},
  spawns: [],
  rooms: [],
  obstacles: [], // {x,z,r}
  crystals: [],
  bases: { blue: null, red: null },
  waypoints: [],
};

export const cx2w = (c) => (c + 0.5) * CS - HALF;
export const w2c = (v) => Math.floor((v + HALF) / CS);
export const idx = (cx, cz) => cz * N + cx;
export const inGrid = (cx, cz) => cx >= 0 && cz >= 0 && cx < N && cz < N;

export function typeAt(x, z) {
  const cx = w2c(x), cz = w2c(z);
  if (!inGrid(cx, cz)) return T.WALL;
  return grid[idx(cx, cz)];
}
export function isWallAt(x, z) {
  return typeAt(x, z) === T.WALL;
}
export function isBushAt(x, z) {
  return typeAt(x, z) === T.BUSH;
}
export function isRiverAt(x, z) {
  return typeAt(x, z) === T.RIVER;
}

// ---------- 生成 ----------
export function buildMapData(seed = 20261205) {
  const rng = mulberry32(seed);
  grid.fill(T.WALL);
  zone.fill(0);
  mapInfo.camps = [];
  mapInfo.turrets = [];
  mapInfo.containers = [];
  mapInfo.eliteSpawns = [];
  mapInfo.obstacles = [];
  mapInfo.rooms = [];
  // 漏重置会让数组随每次 buildMapData 累积：main.js 启动时建一次、每局 startRaid 又建一次，
  // 结果是第 2 局起水晶变 4 个、第 3 局 6 个……并触发 THREE "object not an instance of Object3D"。
  mapInfo.crystals = [];
  mapInfo.waypoints = [];
  mapInfo.spawns = [];
  mapInfo.extra = mapInfo.extra || {};

  const setCell = (cx, cz, t) => {
    if (cx < 1 || cz < 1 || cx > N - 2 || cz > N - 2) return;
    const i = idx(cx, cz);
    if (PRIO[t] > PRIO[grid[i]]) grid[i] = t;
  };
  const carveRect = (x0, z0, x1, z1, t) => {
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) setCell(x, z, t);
  };
  const carveCircle = (cx, cz, r, t) => {
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (Math.hypot(x + 0.5 - cx - 0.5, z + 0.5 - cz - 0.5) <= r) setCell(x, z, t);
      }
    }
  };
  const carveLine = (x0, z0, x1, z1, w, t) => {
    const hw = w / 2;
    const minX = Math.floor(Math.min(x0, x1) - hw - 1), maxX = Math.ceil(Math.max(x0, x1) + hw + 1);
    const minZ = Math.floor(Math.min(z0, z1) - hw - 1), maxZ = Math.ceil(Math.max(z0, z1) + hw + 1);
    const dx = x1 - x0, dz = z1 - z0;
    const len2 = dx * dx + dz * dz || 1;
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, pz = z + 0.5;
        let u = ((px - x0) * dx + (pz - z0) * dz) / len2;
        u = Math.max(0, Math.min(1, u));
        const d = Math.hypot(px - (x0 + u * dx), pz - (z0 + u * dz));
        if (d <= hw) setCell(x, z, t);
      }
    }
  };

  // 关键点（格子坐标）
  const P = {
    blueBase: [10, 69],
    redBase: [69, 10],
    blueBuffB: [22, 44],
    wolvesB: [13, 34],
    redBuffB: [36, 60],
    birdsB: [34, 50],
    frogB: [28, 68],
    stonesB: [44, 70],
    redBuffR: [43, 19],
    birdsR: [45, 29],
    frogR: [51, 11],
    stonesR: [35, 9],
    blueBuffR: [57, 35],
    wolvesR: [66, 45],
    crab1: [32, 32],
    crab2: [48, 48],
    baron: [24, 18],
    dragon: [55, 61],
  };
  const mirror = (p) => [79 - p[0], 79 - p[1]];

  // 基地
  carveRect(3, 61, 19, 77, T.BASE);
  carveRect(61, 3, 77, 19, T.BASE);
  for (let z = 61; z <= 77; z++) for (let x = 3; x <= 19; x++) zone[idx(x, z)] = 1;
  for (let z = 3; z <= 19; z++) for (let x = 61; x <= 77; x++) zone[idx(x, z)] = 2;

  // 三路
  carveLine(5, 61, 5, 5, 6, T.LANE);
  carveLine(5, 5, 61, 5, 6, T.LANE);
  carveLine(19, 75, 75, 75, 6, T.LANE);
  carveLine(75, 75, 75, 19, 6, T.LANE);
  carveLine(17, 63, 63, 17, 6, T.LANE);
  // 河道
  carveLine(14, 14, 66, 66, 7, T.RIVER);

  // 野区房间
  const rooms = [P.blueBuffB, P.wolvesB, P.redBuffB, P.birdsB, P.frogB, P.stonesB, P.redBuffR, P.birdsR, P.frogR, P.stonesR, P.blueBuffR, P.wolvesR];
  for (const r of rooms) {
    carveCircle(r[0], r[1], 4.6, T.GROUND);
    mapInfo.rooms.push({ cx: r[0], cz: r[1], r: 4.6 });
  }
  // 大龙 / 小龙坑
  carveCircle(P.baron[0], P.baron[1], 5.6, T.GROUND);
  carveCircle(P.dragon[0], P.dragon[1], 5.6, T.GROUND);
  mapInfo.rooms.push({ cx: P.baron[0], cz: P.baron[1], r: 5.6, pit: 'baron' });
  mapInfo.rooms.push({ cx: P.dragon[0], cz: P.dragon[1], r: 5.6, pit: 'dragon' });

  // 野区通道（蓝方一侧定义，红方镜像）
  const edges = [
    [P.blueBuffB, [5, 44]],
    [P.blueBuffB, P.wolvesB],
    [P.wolvesB, [5, 30]],
    [P.blueBuffB, P.crab1],
    [P.blueBuffB, [30, 50]],
    [P.redBuffB, P.birdsB],
    [P.birdsB, [30, 50]],
    [P.birdsB, P.blueBuffB],
    [P.redBuffB, P.crab2],
    [P.redBuffB, P.frogB],
    [P.frogB, [28, 76]],
    [P.frogB, P.stonesB],
    [P.stonesB, [44, 76]],
    [P.redBuffB, P.stonesB],
    [P.baron, [20, 20]],
    [[14, 14], [8, 8]],
    [P.blueBuffB, [12, 63]], // 通往蓝方基地后门
  ];
  for (const [a, b] of edges) {
    carveLine(a[0], a[1], b[0], b[1], 3.2, T.GROUND);
    carveLine(...mirror(a), ...mirror(b), 3.2, T.GROUND);
  }

  // 草丛：野区/河道沿岸按噪声成片
  const noise = (x, z) => {
    const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const smooth = (x, z) => {
    const f = (cx, cz) => noise(Math.floor(cx / 3), Math.floor(cz / 3));
    const fx = (x / 3) % 1, fz = (z / 3) % 1;
    const a = f(x, z), b = f(x + 3, z), c = f(x, z + 3), d = f(x + 3, z + 3);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
  for (let z = 1; z < N - 1; z++) {
    for (let x = 1; x < N - 1; x++) {
      const i = idx(x, z);
      const t = grid[i];
      if (t !== T.GROUND && t !== T.RIVER) continue;
      // 靠近墙体的格子更可能是草丛
      let nearWall = false;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (grid[idx(x + dx, z + dz)] === T.WALL) nearWall = true;
      const v = smooth(x, z) + (nearWall ? 0.12 : -0.2);
      if (v > 0.72) grid[i] = T.BUSH;
    }
  }
  // 路边草丛
  const laneBush = (cells) => {
    for (const [x, z] of cells) if (grid[idx(x, z)] === T.LANE || grid[idx(x, z)] === T.GROUND) grid[idx(x, z)] = T.BUSH;
  };
  laneBush([[2, 52], [3, 52], [2, 53], [3, 53], [2, 54], [8, 36], [8, 37], [8, 38], [7, 37], [2, 20], [2, 21], [3, 20], [3, 21], [2, 22]]);
  laneBush([[2, 52], [3, 52]].map(mirror));
  laneBush([[30, 77], [31, 77], [32, 77], [30, 76], [52, 77], [53, 77], [54, 77], [53, 76], [60, 73], [61, 73], [62, 73]]);
  laneBush([[30, 77], [31, 77], [52, 77], [53, 77]].map(mirror));
  laneBush([[28, 52], [29, 51], [30, 50], [38, 42], [39, 41], [40, 40], [41, 39], [42, 38], [50, 30], [51, 29], [52, 28]]);

  // 防御塔
  // 阵营归属：离己方基地更近的一方。蓝方基地在左下 (10,69)，红方在右上 (69,10)，对角关系。
  // 我方塔不攻击玩家，敌方塔才攻击——这是玩家明确要求的规则。
  const turretCells = [
    [5, 50], [5, 30], [20, 5], [40, 5],
    [30, 75], [50, 75], [75, 60], [75, 40],
    [24, 56], [36, 44], [44, 36], [56, 24],
    [7, 63], [72, 16],
  ];
  const blueBase = P.blueBase || [10, 69];
  const redBase = P.redBase || [69, 10];
  for (const [cx, cz] of turretCells) {
    grid[idx(cx, cz)] = T.WALL;
    const dBlue = Math.hypot(cx - blueBase[0], cz - blueBase[1]);
    const dRed = Math.hypot(cx - redBase[0], cz - redBase[1]);
    // team: 'blue' = 我方（不攻击玩家），'red' = 敌方（攻击玩家）
    const team = dBlue <= dRed ? 'blue' : 'red';
    mapInfo.turrets.push({ cx, cz, x: cx2w(cx), z: cx2w(cz), team, dBlue: Math.round(dBlue), dRed: Math.round(dRed) });
  }

  // 基地水晶（占格）
  const blockCell = (cx, cz, r = 2.2, team = 0) => {
    grid[idx(cx, cz)] = T.WALL;
    mapInfo.obstacles.push({ x: cx2w(cx), z: cx2w(cz), r });
    if (team) mapInfo.crystals.push({ x: cx2w(cx), z: cx2w(cz), team });
  };
  mapInfo.bases.blue = { cx: P.blueBase[0], cz: P.blueBase[1], x: cx2w(P.blueBase[0]), z: cx2w(P.blueBase[1]) };
  mapInfo.bases.red = { cx: P.redBase[0], cz: P.redBase[1], x: cx2w(P.redBase[0]), z: cx2w(P.redBase[1]) };
  blockCell(P.blueBase[0] - 5, P.blueBase[1] - 4, 1.6, 1); // 蓝方水晶
  blockCell(P.redBase[0] + 5, P.redBase[1] + 4, 1.6, 2); // 红方水晶

  // 野怪营地
  const camp = (c, type, n, extra = {}) => mapInfo.camps.push({ cx: c[0], cz: c[1], x: cx2w(c[0]), z: cx2w(c[1]), type, n, ...extra });
  camp(P.blueBuffB, 'golem_blue', 1);
  camp(P.wolvesB, 'wolf', 3, { alpha: true });
  camp(P.redBuffB, 'golem_red', 1);
  camp(P.birdsB, 'bird', 3);
  camp(P.frogB, 'frog', 1);
  camp(P.stonesB, 'stone', 2);
  camp(P.redBuffR, 'golem_red', 1);
  camp(P.birdsR, 'bird', 3);
  camp(P.frogR, 'frog', 1);
  camp(P.stonesR, 'stone', 2);
  camp(P.blueBuffR, 'golem_blue', 1);
  camp(P.wolvesR, 'wolf', 3, { alpha: true });
  camp(P.crab1, 'crab', 1);
  camp(P.crab2, 'crab', 1);
  camp(P.baron, 'baron', 1, { boss: true });
  camp(P.dragon, 'dragon', 1, { boss: true });

  // 精英（虚空英雄）出生点：野区房间
  const eliteRooms = [P.redBuffR, P.stonesB, P.blueBuffR, P.frogR, P.wolvesB, P.birdsB, P.wolvesR, P.frogB];
  const eliteTypes = ['void_archer', 'void_mage', 'void_assassin', 'void_knight', 'void_archer', 'void_mage', 'void_archer', 'void_assassin'];
  eliteRooms.forEach((r, i) => mapInfo.eliteSpawns.push({ cx: r[0], cz: r[1], x: cx2w(r[0]), z: cx2w(r[1]), type: eliteTypes[i] }));

  // 寻路/巡逻路点
  mapInfo.waypoints = [...rooms, P.crab1, P.crab2, P.blueBase, P.redBase, [5, 5], [75, 75], [5, 40], [40, 5], [75, 40], [40, 75], [40, 40]].map((p) => ({ x: cx2w(p[0]), z: cx2w(p[1]) }));

  // 撤离点
  mapInfo.extractions = {
    blueFountain: { x: cx2w(P.blueBase[0] + 2), z: cx2w(P.blueBase[1] + 2) },
    enemyFountain: { x: cx2w(P.redBase[0] - 2), z: cx2w(P.redBase[1] - 2) },
  };

  // 玩家出生点：从己方（蓝方，左下角）基地向外展开。
  // 不再散布到全图——玩家反馈"出生地有问题"，应当从自家基地出发，
  // 与敌方（右上角）形成对角推进关系。多人时依次错开。
  const blueCell = P.blueBase || [10, 69];
  const redCell = P.redBase || [69, 10];
  const outward = Math.atan2(redCell[1] - blueCell[1], redCell[0] - blueCell[0]);
  const spawns = [];
  // 以基地为圆心、朝敌方方向做半圆展开，半径 9~13 格
  const ringOffsets = [0, -0.5, 0.5, -0.95, 0.95, -1.35, 1.35];
  for (let i = 0; i < 7; i++) {
    const a = outward + (ringOffsets[i] || 0);
    const rad = 9 + (i % 2) * 3;
    const cx = Math.round(blueCell[0] + Math.cos(a) * rad);
    const cz = Math.round(blueCell[1] + Math.sin(a) * rad);
    const w = nearestWalkable(cx2w(cx), cx2w(cz));
    // 避免落在墙里或离基地太远
    if (Math.hypot(w.x - cx2w(blueCell[0]), w.z - cx2w(blueCell[1])) > 70) continue;
    spawns.push({ x: w.x, z: w.z });
  }
  // 兜底：基地正前方
  if (!spawns.length) {
    const w = nearestWalkable(cx2w(blueCell[0] + 6), cx2w(blueCell[1] - 6));
    spawns.push({ x: w.x, z: w.z });
  }
  mapInfo.spawns = spawns;
  // 记录阵营信息，供 HUD/小地图区分我方与敌方
  mapInfo.teams = {
    player: 'blue',
    enemy: 'red',
    blueBase: { x: cx2w(blueCell[0]), z: cx2w(blueCell[1]) },
    redBase: { x: cx2w(redCell[0]), z: cx2w(redCell[1]) },
  };

  // 容器
  placeContainers(rng);
  return mapInfo;
}

function placeContainers(rng) {
  const list = mapInfo.containers;
  const used = new Set();
  const cellKey = (cx, cz) => cz * N + cx;
  const occupied = (cx, cz) => {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (used.has(cellKey(cx + dx, cz + dz))) return true;
    return false;
  };
  const tryPlace = (cx, cz, type, opts = {}) => {
    if (!inGrid(cx, cz)) return false;
    const t = grid[idx(cx, cz)];
    if (t === T.WALL) return false;
    if (occupied(cx, cz)) return false;
    if (!opts.force) {
      // 不挡营地中心、撤离点、出生点
      for (const c of mapInfo.camps) if (Math.hypot(c.cx - cx, c.cz - cz) < 3) return false;
      for (const k in mapInfo.extractions) {
        const e = mapInfo.extractions[k];
        if (Math.hypot(w2c(e.x) - cx, w2c(e.z) - cz) < 4) return false;
      }
      for (const s of mapInfo.spawns) if (Math.hypot(w2c(s.x) - cx, w2c(s.z) - cz) < 4) return false;
    }
    used.add(cellKey(cx, cz));
    const item = { type, x: cx2w(cx), z: cx2w(cz), cx, cz, locked: opts.locked || null };
    list.push(item);
    mapInfo.obstacles.push({ x: item.x, z: item.z, r: 1.2 });
    return true;
  };

  // 基地
  [[6, 76], [14, 76], [4, 64], [19, 70]].forEach((p) => tryPlace(p[0], p[1], 'supply', { force: true }));
  tryPlace(17, 72, 'gear', { force: true });
  [[73, 3], [65, 3], [75, 15], [62, 8]].forEach((p) => tryPlace(p[0], p[1], 'supply', { force: true }));
  tryPlace(60, 12, 'gear', { force: true });
  tryPlace(71, 17, 'gear', { force: true });
  tryPlace(66, 6, 'void', { force: true });

  // 大龙 / 小龙坑
  tryPlace(27, 16, 'baron', { locked: 'baron', force: true });
  tryPlace(28, 20, 'void', { force: true });
  tryPlace(52, 63, 'void', { force: true });
  tryPlace(51, 59, 'gear', { force: true });

  // 野区房间
  for (const r of mapInfo.rooms) {
    if (r.pit) continue;
    for (let k = 0; k < 2; k++) {
      const ang = rng() * Math.PI * 2;
      const rad = r.r - 1.2;
      const cx = Math.round(r.cx + Math.cos(ang) * rad);
      const cz = Math.round(r.cz + Math.sin(ang) * rad);
      tryPlace(cx, cz, rng() < 0.28 ? 'gear' : 'supply');
    }
  }

  // 防御塔旁
  mapInfo.turrets.forEach((t, i) => {
    if (i % 2) return;
    for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      if (tryPlace(t.cx + dx, t.cz + dz, 'supply')) break;
    }
  });

  // 沿路 / 河道随机
  let tries = 0;
  let placed = 0;
  while (placed < 10 && tries < 4000) {
    tries++;
    const cx = 2 + Math.floor(rng() * (N - 4));
    const cz = 2 + Math.floor(rng() * (N - 4));
    const t = grid[idx(cx, cz)];
    if (t !== T.LANE && t !== T.RIVER && t !== T.GROUND) continue;
    if (zone[idx(cx, cz)]) continue;
    let nearWall = false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (grid[idx(cx + dx, cz + dz)] === T.WALL) nearWall = true;
    if (!nearWall) continue;
    const roll = rng();
    const type = t === T.RIVER ? (roll < 0.25 ? 'gear' : 'supply') : roll < 0.12 ? 'gear' : roll < 0.16 ? 'void' : 'supply';
    if (tryPlace(cx, cz, type)) placed++;
  }
}

// ---------- 碰撞 ----------
// 将半径 r 的圆推出墙体（原地修改 p.x / p.z），返回是否发生碰撞
export function resolveCircle(p, r) {
  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    const c0x = w2c(p.x - r), c1x = w2c(p.x + r);
    const c0z = w2c(p.z - r), c1z = w2c(p.z + r);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        if (inGrid(cx, cz) && grid[idx(cx, cz)] !== T.WALL) continue;
        const minX = cx * CS - HALF, maxX = minX + CS;
        const minZ = cz * CS - HALF, maxZ = minZ + CS;
        const nx = p.x < minX ? minX : p.x > maxX ? maxX : p.x;
        const nz = p.z < minZ ? minZ : p.z > maxZ ? maxZ : p.z;
        let dx = p.x - nx, dz = p.z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = nx + (dx / d) * r;
          p.z = nz + (dz / d) * r;
        } else {
          // 圆心在墙内：朝最近的边推出
          const l = p.x - minX, rr = maxX - p.x, u = p.z - minZ, dn = maxZ - p.z;
          const m = Math.min(l, rr, u, dn);
          if (m === l) p.x = minX - r;
          else if (m === rr) p.x = maxX + r;
          else if (m === u) p.z = minZ - r;
          else p.z = maxZ + r;
        }
      }
    }
  }
  return hit;
}

// 圆形障碍（容器、水晶）
export function resolveObstacles(p, r) {
  let hit = false;
  for (const o of mapInfo.obstacles) {
    const dx = p.x - o.x, dz = p.z - o.z;
    const rr = r + o.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x = o.x + (dx / d) * rr;
      p.z = o.z + (dz / d) * rr;
      hit = true;
    }
  }
  return hit;
}

// 视线：墙体遮挡（草丛不遮挡）
export function losClear(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.01) return true;
  const steps = Math.ceil(dist / (CS * 0.25));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isWallAt(x0 + dx * t, z0 + dz * t)) return false;
  }
  return true;
}

// 沿射线到墙体的距离
export function rayDist(x0, z0, dx, dz, max) {
  const step = 0.5;
  for (let d = step; d <= max; d += step) {
    if (isWallAt(x0 + dx * d, z0 + dz * d)) return d - step;
  }
  return max;
}

// 找到最近的可行走格（世界坐标）
export function nearestWalkable(x, z) {
  let cx = w2c(x), cz = w2c(z);
  cx = Math.max(1, Math.min(N - 2, cx));
  cz = Math.max(1, Math.min(N - 2, cz));
  if (grid[idx(cx, cz)] !== T.WALL) return { cx, cz, x: cx2w(cx), z: cx2w(cz) };
  for (let r = 1; r < 12; r++) {
    let best = null, bd = 1e9;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x2 = cx + dx, z2 = cz + dz;
        if (!inGrid(x2, z2) || grid[idx(x2, z2)] === T.WALL) continue;
        const d = Math.hypot(dx, dz);
        if (d < bd) {
          bd = d;
          best = { cx: x2, cz: z2, x: cx2w(x2), z: cx2w(z2) };
        }
      }
    }
    if (best) return best;
  }
  return { cx, cz, x: cx2w(cx), z: cx2w(cz) };
}

// ---------- A* 寻路 ----------
const gScore = new Float32Array(N * N);
const came = new Int32Array(N * N);
const state = new Uint8Array(N * N); // 0 未访问 1 open 2 closed
const heap = [];

function heapPush(node, f) {
  heap.push({ node, f });
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p].f <= heap[i].f) break;
    [heap[p], heap[i]] = [heap[i], heap[p]];
    i = p;
  }
}
function heapPop() {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1;
      let m = i;
      if (l < heap.length && heap[l].f < heap[m].f) m = l;
      if (r < heap.length && heap[r].f < heap[m].f) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  }
  return top;
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

// 返回世界坐标路点数组（含终点），找不到返回 null
export function findPath(sx, sz, tx, tz) {
  const s = nearestWalkable(sx, sz);
  const t = nearestWalkable(tx, tz);
  const start = idx(s.cx, s.cz);
  const goal = idx(t.cx, t.cz);
  if (start === goal) return [{ x: tx, z: tz }];
  state.fill(0);
  heap.length = 0;
  gScore[start] = 0;
  came[start] = -1;
  state[start] = 1;
  heapPush(start, 0);
  let found = false;
  let guard = 0;
  while (heap.length && guard++ < 9000) {
    const cur = heapPop().node;
    if (cur === goal) {
      found = true;
      break;
    }
    if (state[cur] === 2) continue;
    state[cur] = 2;
    const cx = cur % N, cz = (cur / N) | 0;
    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 1 || nz < 1 || nx > N - 2 || nz > N - 2) continue;
      const ni = idx(nx, nz);
      if (grid[ni] === T.WALL || state[ni] === 2) continue;
      // 不允许斜穿墙角
      if (dx && dz && (grid[idx(cx + dx, cz)] === T.WALL || grid[idx(cx, cz + dz)] === T.WALL)) continue;
      const ng = gScore[cur] + cost;
      if (state[ni] === 0 || ng < gScore[ni]) {
        gScore[ni] = ng;
        came[ni] = cur;
        state[ni] = 1;
        const h = Math.hypot(nx - t.cx, nz - t.cz);
        heapPush(ni, ng + h * 1.05);
      }
    }
  }
  if (!found) return null;
  const cells = [];
  let c = goal;
  while (c !== -1) {
    cells.push(c);
    c = came[c];
  }
  cells.reverse();
  // 拉直
  const pts = cells.map((i) => ({ x: cx2w(i % N), z: cx2w((i / N) | 0) }));
  pts[pts.length - 1] = { x: t.x, z: t.z };
  const out = [];
  let anchor = 0;
  let i = 1;
  while (i < pts.length) {
    let far = i;
    for (let j = Math.min(pts.length - 1, i + 8); j > i; j--) {
      if (losWide(pts[anchor].x, pts[anchor].z, pts[j].x, pts[j].z, 1.3)) {
        far = j;
        break;
      }
    }
    out.push(pts[far]);
    anchor = far;
    i = far + 1;
  }
  if (!out.length) out.push(pts[pts.length - 1]);
  return out;
}

// 带宽度的视线检测（用于路径拉直）
export function losWide(x0, z0, x1, z1, w) {
  const dx = x1 - x0, dz = z1 - z0;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return true;
  const px = (-dz / d) * w, pz = (dx / d) * w;
  return losClear(x0, z0, x1, z1) && losClear(x0 + px, z0 + pz, x1 + px, z1 + pz) && losClear(x0 - px, z0 - pz, x1 - px, z1 - pz);
}
