// 兵线波次系统：每波拆成上/中/下三路，从双方基地对应入口出发，攻击沿路敌人和防御塔。
// 用户明确要求："双方小兵正常应该由泉水出发，以对方防御塔为目标，走路前往并攻击，
// 一波一波持续出，这也是玩家收集金币来源之一。"
// 依赖 mapInfo（基地/防御塔/塔的阵营），不改既有 Enemy AI，只负责"什么时候、在哪里、放什么、往哪走"。

import { ENEMIES } from './data.js';
import { mapInfo, cx2w } from './map.js';
import { Enemy } from './enemies.js';

// 波次节奏（秒）
export const WAVE_INTERVAL = 24; // 每 24 秒一波
export const FIRST_WAVE_AT = 14; // 开局 14 秒后第一波
export const CANNON_EVERY = 3; // 每 3 波出一个炮兵

// 随时间增强：每 90 秒（约 3.75 波）把兵的血量/伤害抬一档
export const SCALE_STEP_SEC = 90;
export const SCALE_PER_STEP = 0.16; // 每档 +16%

// 兵种数值（相对 data.js 里 minion 的倍率）
export const MINION_VARIANTS = {
  melee: { name: '虚空近战兵', hpMul: 1.0, dmgMul: 1.0, rangeMul: 0.35, scale: 0.72, goldMul: 1.0, color: 0xb44cff },
  ranged: { name: '虚空远程兵', hpMul: 0.8, dmgMul: 1.1, rangeMul: 1.0, scale: 0.66, goldMul: 1.15, color: 0x8f5cff },
  cannon: { name: '虚空炮兵', hpMul: 2.6, dmgMul: 2.2, rangeMul: 1.35, scale: 0.95, goldMul: 2.6, color: 0xff7a2a },
};

// 小兵击杀金币（玩家收金币的主要来源之一，用户明确要求）
// 2026-12-07：raid.js 曾额外 +4 金/只，导致面板值与实际发放差 4。
// 现把额外奖励并入这里，面板与实际一致。
export const MINION_GOLD = { melee: 26, ranged: 30, cannon: 56 };
const sideLaneX = (x, z) => (x - z) * 0.5;
const LANE_STARTS = {
  blue:{top:[5,61],mid:[17,63],bottom:[19,75]},
  red:{top:[61,5],mid:[63,17],bottom:[75,19]},
};
const LANE_TURRETS = {
  blue:{top:[[20,5],[40,5]],mid:[[56,24],[72,16]],bottom:[[75,60],[75,40]]},
  red:{top:[[5,30],[5,50]],mid:[[36,44],[24,56]],bottom:[[50,75],[30,75]]},
};
const LANE_POLYLINES={
  blue:{top:[[5,61],[5,5],[61,5]],mid:[[17,63],[63,17]],bottom:[[19,75],[75,75],[75,19]]},
  red:{top:[[61,5],[5,5],[5,61]],mid:[[63,17],[17,63]],bottom:[[75,19],[75,75],[19,75]]},
};

export function waveScaleAt(elapsedSec) {
  return 1 + Math.max(0, Math.floor(elapsedSec / SCALE_STEP_SEC)) * SCALE_PER_STEP;
}

export class MinionWaves {
  constructor(raid) {
    this.raid = raid;
    this.timer = FIRST_WAVE_AT;
    this.wave = 0;
    this.started = false;
    this.log = [];
  }

  update(dt) {
    const raid = this.raid;
    if (!raid || raid.state !== 'playing') return 0;
    if (this.laneMarkT > 0) this.laneMarkT = Math.max(0, this.laneMarkT - dt);
    this.timer -= dt;
    if (this.timer > 0) {
      // 第一波出发前给预告，避免玩家不知道兵线机制存在
      if (this.wave === 0 && this.timer <= 5 && !this.preWarned) {
        this.preWarned = true;
        raid.ui?.toast('兵线将在 5 秒后从双方泉水出发');
      }
      return 0;
    }
    this.timer += WAVE_INTERVAL;
    this.wave++;
    return this.spawnWave(this.wave);
  }

  // 泉水位置
  fountains() {
    const bases = mapInfo.bases || {};
    if (this.raid?.sideView) {
      const z = this.raid.sideLaneCenterZ;
      return {
        blue: { x: bases.blue ? sideLaneX(bases.blue.x, bases.blue.z) : sideLaneX(cx2w(10), cx2w(69)), z },
        red: { x: bases.red ? sideLaneX(bases.red.x, bases.red.z) : sideLaneX(cx2w(69), cx2w(10)), z },
      };
    }
    return {
      blue: bases.blue || { x: cx2w(10), z: cx2w(69) },
      red: bases.red || { x: cx2w(69), z: cx2w(10) },
    };
  }

  // 每路按本路防御塔顺序推进；塔全部被拆后退化为对方泉水，确保兵线继续前进。
  enemyTurretFor(side, from, laneKey = null) {
    const enemyTeam = side === 'blue' ? 'red' : 'blue';
    if (this.raid?.sideView) {
      const dir = side === 'blue' ? 1 : -1;
      const live = (this.raid.enemies || [])
        .filter((e) => e.alive && e.def?.structure && (e.side || e.team) === enemyTeam && (e.pos.x - from.x) * dir > 0)
        .sort((a, b) => Math.abs(a.pos.x - from.x) - Math.abs(b.pos.x - from.x))[0];
      if (live) return { x: live.pos.x, z: this.raid.sideLaneCenterZ, turret: true, turretRef: live };
      const fountain = this.fountains()[enemyTeam];
      return { x: fountain.x, z: fountain.z, turret: false };
    }
    const laneCells=laneKey&&LANE_TURRETS[side]?.[laneKey];
    if(laneCells){
      for(const [cx,cz] of laneCells){
        const x=cx2w(cx),z=cx2w(cz);
        const live=this.raid.enemies?.find((e)=>e.alive&&e.def?.structure&&(e.side||e.team)===enemyTeam&&Math.hypot(e.pos.x-x,e.pos.z-z)<2.5);
        if(live)return {x:live.pos.x,z:live.pos.z,turret:true,turretRef:live,laneKey};
      }
      const fountain=this.fountains()[enemyTeam];
      return {x:fountain.x,z:fountain.z,turret:false,laneKey};
    }
    let best = null, bd = Infinity;
    for (const t of mapInfo.turrets || []) {
      if ((t.team || 'red') !== enemyTeam) continue;
      const live=this.raid.enemies?.find((e)=>e.alive&&e.def?.structure&&(e.side||e.team)===enemyTeam&&Math.hypot(e.pos.x-t.x,e.pos.z-t.z)<2.5);
      if(!live)continue;
      const d = Math.hypot(t.x - from.x, t.z - from.z);
      if (d < bd) { bd = d; best = live; }
    }
    if (best) return { x: best.pos.x, z: best.pos.z, turret: true };
    const f = this.fountains();
    return side === 'blue' ? { x: f.red.x, z: f.red.z, turret: false } : { x: f.blue.x, z: f.blue.z, turret: false };
  }

  laneWaypoints(side,laneKey,target,current=null){
    if (this.raid?.sideView) return [{ x: target.x, z: this.raid.sideLaneCenterZ }];
    const route=(LANE_POLYLINES[side]?.[laneKey]||[]).map(([x,z])=>({x:cx2w(x),z:cx2w(z)}));
    if(route.length<2)return [{x:target.x,z:target.z}];
    const closestAlong=(point)=>{
      let along=0,best=Infinity,total=0;
      for(let i=0;i<route.length-1;i++){
        const a=route[i],b=route[i+1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1;
        const u=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.z-a.z)*dz)/(len*len)));
        const d=Math.hypot(point.x-(a.x+dx*u),point.z-(a.z+dz*u));
        if(d<best){best=d;along=total+len*u;}
        total+=len;
      }
      return along;
    };
    const along=closestAlong(target),progress=current?closestAlong(current):0;
    const points=[];let total=0;
    for(let i=1;i<route.length;i++){
      total+=Math.hypot(route[i].x-route[i-1].x,route[i].z-route[i-1].z);
      if(total>progress+2&&total<along-2)points.push(route[i]);
    }
    points.push({x:target.x,z:target.z});
    return points;
  }

  laneRoutes(){
    if (this.raid?.sideView) {
      const f = this.fountains();
      return [{ id: 'side', points: [f.blue, f.red] }];
    }
    return Object.entries(LANE_POLYLINES.blue).map(([id,route])=>({id,points:route.map(([x,z])=>({x:cx2w(x),z:cx2w(z)}))}));
  }

  spawnWave(index) {
    const raid = this.raid;
    const scale = waveScaleAt(raid.time || 0);
    const isCannonWave = index % CANNON_EVERY === 0;
    let spawned = 0;

    for (const side of ['blue', 'red']) {
      const lanes = raid.sideView ? ['mid'] : ['top','mid','bottom'];
      for(const laneKey of lanes){
      const [sx,sz]=LANE_STARTS[side][laneKey];
      const from=raid.sideView?this.fountains()[side]:{x:cx2w(sx),z:cx2w(sz)};
      const target = this.enemyTurretFor(side, from,laneKey);
      const kinds = ['melee','melee','ranged'];
      if (isCannonWave&&laneKey==='mid') kinds[kinds.length-1]='cannon';
      const dx = target.x - from.x, dz = target.z - from.z;
      const len = Math.hypot(dx, dz) || 1;
      const px = -dz / len, pz = dx / len;
      for (let i = 0; i < kinds.length; i++) {
        // 从泉水外沿成两列走出，避免全挤在一条直线上
        const col = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(i / 2);
        const off = col * 1.5;
        const ahead = 3 + row * 1.6;
        const e = this.spawnOne(kinds[i], from.x + px * off + (dx / len) * ahead, from.z + pz * off + (dz / len) * ahead, scale, side, target,laneKey);
        if (e) spawned++;
      }
      }
    }
    this.log.push({ wave: index, at: Number((raid.time || 0).toFixed(1)), scale: Number(scale.toFixed(2)), cannon: isCannonWave, spawned });
    if (this.log.length > 40) this.log.shift();
    if (spawned) {
      raid.ui?.toast(`第 ${index} 波兵线已从泉水出发${isCannonWave ? '（含炮兵）' : ''} · 强度 ×${scale.toFixed(2)}`);
      // 第一波给一个显眼的播报 + 大地图引导标记，否则玩家完全不知道兵线开始了
      if (index === 1) {
        raid.ui?.announce('兵线已出发', '双方小兵从泉水沿兵线推进，击杀可得金币', 'turret');
        this.markLane(raid);
      }
    }
    return spawned;
  }

  // 兵线可见提示：给双方兵线各打一个持续 6 秒的引导环 + 小地图标记
  markLane(raid) {
    const minions = (raid.enemies || []).filter((e) => e.isMinion && e.alive);
    const seen = new Set();
    for (const m of minions) {
      if (seen.has(m.side)) continue;
      seen.add(m.side);
      const col = m.side === 'blue' ? 0x6ae0ff : 0xff7a5a;
      raid.fx?.ring(m.pos.x, m.pos.z, 1.2, 9, 3.2, col, 0.5);
      raid.fx?.particles?.burst(m.pos.x, 1.2, m.pos.z, col, 18, 6, 1.2, 2);
    }
    this.laneMarkT = 8;
  }

  spawnOne(kind, x, z, scale, side, target,laneKey='mid') {
    const raid = this.raid;
    const base = ENEMIES.minion;
    const v = MINION_VARIANTS[kind];
    if (!base || !v) return null;
    const e = new Enemy(raid, 'minion', x, z, {
      minion: true,
      side,
      team: side,
      friendly: side === 'blue',
      goal: { x: target.x, z: target.z },
      radius: kind === 'cannon' ? 1.0 : 0.7,
    });
    if (!e) return null;
    e.minionKind = kind;
      e.laneKey=laneKey;
    e.laneWaypoints=this.laneWaypoints(side,laneKey,target,e.pos);
    e.team = side;
    e.name = v.name;
    // Enemy 的巡逻逻辑会先"回到 home"再走向 goal，小兵的 home 必须就是推进目标，
    // 否则它会原地折返、看起来完全不动（上一版就是这样卡住的）。
    e.home = { x: target.x, z: target.z };
    e.goal = { x: target.x, z: target.z };
    e.targetTurret = target.turret ? target : null;
    // 数值缩放
    e.maxHp = Math.round(base.hp * v.hpMul * scale);
    e.hp = e.maxHp;
    e.dmg = Math.round(base.dmg * v.dmgMul * scale);
    e.baseDmg = e.dmg;
    const armor=Math.round((scale-1)*7),mr=Math.round((scale-1)*6);
    e.armor=armor;e.mr=mr;
    // Combat/projectiles read per-instance def values; writing only e.dmg left
    // late waves visually scaled but still dealing the level-one damage.
    e.def={...e.def,hp:e.maxHp,dmg:e.dmg,armor,mr};
    e.baseDef=e.def;
    // 强度每 90 秒 +16%，奖励按平方根同步成长（末波 ×1.56），
    // 避免末波炮兵 TTK 翻倍却还是给同样的金币/经验。
    const rewardScale = Math.sqrt(scale);
    e.goldBounty = Math.round((MINION_GOLD[kind] || 22) * rewardScale);
    e.xpValue = Math.round((base.xp || 22) * v.goldMul * rewardScale);
    e.range = Math.max(3, (base.range || 16) * v.rangeMul);
    if (e.model && e.model.group) e.model.group.scale.setScalar(v.scale);
    e.height = (e.height || 1.6) * v.scale;
    raid.enemies.push(e);
    return e;
  }
}

// 小兵沿所属路线推进；塔被打掉后自动改打本路下一座：
// 这里给 Enemy 一个轻量 hook，避免每帧遍历全部塔。
export function reassignMinionGoal(enemy) {
  if (!enemy.isMinion || !enemy.raid) return;
  const waves = enemy.raid.waves;
  if (!waves) return;
  const oldTurret = enemy.targetTurret;
  const t = waves.enemyTurretFor(enemy.side || 'blue', enemy.pos,enemy.laneKey||'mid');
  enemy.home = { x: t.x, z: t.z };
  enemy.goal = { x: t.x, z: t.z };
  enemy.targetTurret = t.turret ? t : null;
  enemy.laneWaypoints=waves.laneWaypoints(enemy.side||'blue',enemy.laneKey||'mid',t,enemy.pos);
  enemy.path = null;
  // 塔被摧毁后清掉对废墟的仇恨并强制重选，避免整条兵线停在废墟上攻击已死目标
  if (oldTurret) enemy.clearThreatOf?.(oldTurret);
  enemy.tgt = null;
  enemy.retT = 0;
}
