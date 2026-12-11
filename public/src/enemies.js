// 敌人：野怪 / 红蓝 Buff / 虚空英雄 / 防御塔 / 大龙 / 小龙 / 小兵
// 联机：房主（host）负责 AI 与权威血量；非房主把敌人当"傀儡"（puppet）插值显示
import * as THREE from 'three';
import { ENEMIES } from './data.js';
import { makeEnemyModel, animEnemy, animHumanoid, makeChampionModel, upgradeEnemyVisual, upgradeEnemyCharacter, updateEnemyCharacter } from './models.js';
import { resolveCircle, losClear, findPath } from './map.js';
import { clamp, dist2, angleDiff, rand, pick } from './util.js';
import { sfx } from './audio.js';

const HERO_WARMUP_SECONDS = 180;
const HERO_NOTICE_RANGE = 24;

// ---------- 仇恨值（threat）系统 ----------
// 参考 MOBA/MMORPG 通用仇恨模型：当前锁定、受到伤害、距离、保护友军、嘲讽。
// 仇恨只在「同类目标」内部排序；塔/英雄/小兵的阶级差由 classRank*1000 硬分层，
// 保证用户要求的「小兵同时看到敌兵和塔时优先打塔」不会被仇恨值覆盖。
export const THREAT = {
  CAP_PER_SRC: 120,     // 单来源仇恨上限
  DECAY_PER_SEC: 4,     // 每秒线性衰减
  EXPIRE_SEC: 8,        // 距上次写入超过 8s 删除
  MAX_ENTRIES: 12,      // 每单位最多 12 个仇恨源
  MINION: 8,            // 近战/远程小兵普攻
  CANNON: 18,           // 炮兵普攻
  PLAYER_BASIC: 25,     // 玩家普攻
  PLAYER_SKILL: 35,     // 玩家技能
  TURRET: 60,           // 防御塔攻击
  MOB: 12,              // 野怪/其他
  PROTECT: 40,          // 友军在 12 单位内被攻击
  TAUNT: 100,           // 预留嘲讽（不新增键位）
  LOCK: 12,             // 当前目标锁定加成
};

// 为伤害来源生成稳定的仇恨 key（同一来源跨帧一致）
export function threatKeyOf(src, raid) {
  if (!src) return 'none';
  if (src === raid.player) return 'hero:self';
  if (src.isRemotePlayer) return `hero:${src.remoteId ?? src.id ?? 'r'}`;
  if (src.isMinion) return `minion:${src.uid}`;
  if (src.def?.structure) return `tower:${src.uid}`;
  if (src.isBot) return `bot:${src.botId ?? src.uid}`;
  return `mob:${src.uid ?? src.name ?? 'x'}`;
}

export class Enemy {
  constructor(raid, defId, x, z, opts = {}) {
    const def = opts.def || ENEMIES[defId];
    this.baseDef=def;
    this.worldScaleStep=-1;
    this.raid = raid;
    this.def = def;
    this.defId = defId;
    this.name = def.name;
    this.pos = new THREE.Vector3(x, 0, z);
    this.home = { x, z };
    this.yaw = Math.random() * Math.PI * 2;
    const sc = def.scale || 1;
    this.radius = opts.radius != null ? opts.radius : def.structure ? 2.6 : def.model === 'baron' ? 4.2 : def.boss ? 2.6 : 0.85 * sc;
    // 墙体解算半径：大体积单位（Boss/建筑）用更大的上限，避免视觉穿墙；
    // 但固定单位（塔/男爵）保持 1.6 以免被挤出位置。golem 等 1.15 半径不受影响。
    this.wallRadius = def.fixed ? Math.min(this.radius, 1.6) : Math.min(this.radius, 2.2);
    this.maxHp = opts.maxHp || def.hp;
    this.hp = this.maxHp;
    this.armor = def.armor;
    this.mr = def.mr;
    this.shield = 0;
    this.alive = true;
    this.removed = false;
    this.dying = 0;
    this.aggroT = 0;
    this.atkTimer = rand(0.3, 1);
    this.atkAnim = 0;
    this.cd = {};
    this.slows = [];
    this.stun = 0;
    this.root = 0;
    this.blind = 0;
    this.silence = 0;
    this.dots = [];
    this.mark = null;
    this.luxMark = 0;
    this.paStacks = 0;
    this.paT = 0;
    this.elecHits = 0;
    this.elecT = 0;
    this.phaseHits = 0;
    this.phaseT = 0;
    this.path = null;
    this.pathT = 0;
    this.pathGoal = null;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = rand(1, 3);
    this.revealedT = 0;
    // Bot 清野标记：Bot 不在 raid.targets，野怪不会把它当交战目标，
    // 旧脱战回血 5%/s 会盖过 Bot 普攻 DPS，导致营地永远打不死。由 damageEnemy(actor=bot) 写入。
    this.botAggroT = 0;
    this.animT = Math.random() * 10;
    this.lastHitT = 99;
    this.ramp = 0;
    this.warned = false;
    this.summoned = false;
    this.summoned=!!opts.summoned;
    this.summonOwner=opts.owner||null;
    this.summonTtl=Number.isFinite(opts.summonTtl)?opts.summonTtl:(this.summoned?9:0);
    this.camp = opts.camp || null;
    this.isMinion = !!opts.minion;
    this.goal = opts.goal || null;
    // 联机
    this.uid = opts.uid != null ? opts.uid : raid.nextUid ? raid.nextUid() : 0;
    this.puppet = !!opts.puppet;
    this.isRemotePlayer = !!opts.isRemotePlayer;
    this.remoteId = opts.remoteId || null;
    this.tgt = null;
    this.retT = 0;
    // 仇恨表：key -> { src, value, t, reason }。权威端派生状态，不进联机快照。
    this.threat = new Map();
    this.turretRetT = 0;                  // 建筑独立的目标重选节流
    this.towerRamp = new Map();           // 建筑按目标分别记连续命中层数
    this.returningHome = false;
    this.side = opts.side || null;
    this.team = opts.team || this.side;
    this.friendly = !!opts.friendly;
    this.tx = x;
    this.tz = z;
    this.tyaw = this.yaw;
    this.snapMoving = false;
    this.snapAtk = 0;
    this.seenT = 0;
    this.model = opts.model || makeEnemyModel(def.model, sc, defId);
    // 小兵/虚空电脑英雄/野怪统一升级为带骨骼攻击动画的模型（用户反馈"建模没生成、普攻没动作"）。
    if(!opts.model)this.modelReady=upgradeEnemyCharacter(this).catch(err=>{console.warn('敌人骨骼模型加载失败，保留原模型',err);return false;});
    this.height = this.model.height;
    this.group = this.model.group;
    this.group.position.set(x, 0, z);
    raid.scene.add(this.group);
    this.bar = null;
    this.rangeRing = null;
    if (def.structure) this.makeRangeRing();
  }

  makeRangeRing() {
    const r = this.def.range;
    const m = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.25, r, 64),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(this.pos.x, 0.08, this.pos.z);
    m.visible = false;
    m.renderOrder = 2;
    this.raid.scene.add(m);
    this.rangeRing = m;
  }

  // ---------- 状态 ----------
  addSlow(amt, dur) {
    if (this.isBot && this.bot?.core) { this.bot.core.addSlow(amt, dur); return; }
    if (this.isRemotePlayer) {
      if (this.raid.net) this.raid.net.send({ t: 'pcc', to: this.remoteId, k: 'slow', a: clamp(amt, 0, 0.8), d: clamp(dur, 0, 5) });
      return;
    }
    if (this.def.structure) return;
    if (this.def.boss) amt *= 0.5;
    this.slows.push({ amt, t: dur });
  }

  get slowAmount() {
    let m = 0;
    for (const s of this.slows) m = Math.max(m, s.amt);
    return Math.min(0.8, m);
  }

  cc(kind, dur) {
    if (this.isBot && this.bot?.core) { this.bot.core.cc(dur, kind); return; }
    if (this.isRemotePlayer) {
      if (this.raid.net) this.raid.net.send({ t: 'pcc', to: this.remoteId, k: 'cc', c: kind, d: clamp(dur, 0, 5) });
      return;
    }
    if (this.def.structure) return;
    if (this.isRemotePlayer) return; // 由对方客户端自行结算控制
    if (kind === 'stun') this.stun = Math.max(this.stun, dur);
    else if (kind === 'root') this.root = Math.max(this.root, dur);
    else if (kind === 'blind') this.blind = Math.max(this.blind, dur);
    else if (kind === 'silence') this.silence = Math.max(this.silence, dur);
  }

  addDot(dps, dur, type = 'magic') {
    if (this.isBot && this.bot?.core) { this.bot.core.addDot(dps, dur, type); return; }
    if (this.isRemotePlayer) {
      if (this.raid.net) this.raid.net.send({ t: 'pcc', to: this.remoteId, k: 'dot', a: clamp(dps, 0, 500), d: clamp(dur, 0, 10), ty: ['phys', 'magic', 'true'].includes(type) ? type : 'magic' });
      return;
    }
    // 同类 DOT 最多 3 层；同来源重复施加刷新时长而非无限叠加。
    // 红 Buff 每 0.7s 挂一层，Lv18 原可堆到 176-220 真伤/秒，封顶后最多 132。
    const same = this.dots.filter((d) => d.type === type);
    if (same.length >= 3) {
      const target = same.reduce((a, b) => (b.dps >= a.dps ? b : a));
      target.t = Math.max(target.t, dur);
      if (dps > target.dps) target.dps = dps;
      return;
    }
    this.dots.push({ dps, t: dur, type, acc: 0 });
  }

  // ---------- 移动 ----------
  faceTo(dx, dz, dt, rate = 10) {
    const want = Math.atan2(dx, dz);
    this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * rate);
  }

  moveDir(vx, vz, dt, speed) {
    const l = Math.hypot(vx, vz) || 1;
    this.pos.x += (vx / l) * speed * dt;
    this.pos.z += (vz / l) * speed * dt;
    resolveCircle(this.pos, this.wallRadius);
  }

  moveToward(tx, tz, dt, speed) {
    let gx = tx, gz = tz;
    if (!losClear(this.pos.x, this.pos.z, tx, tz)) {
      this.pathT -= dt;
      const moved = this.pathGoal ? dist2(this.pathGoal.x, this.pathGoal.z, tx, tz) : 99;
      if (!this.path || this.pathT <= 0 || moved > 5) {
        if (this.raid.pathBudget > 0) {
          this.raid.pathBudget--;
          this.path = findPath(this.pos.x, this.pos.z, tx, tz);
          this.pathT = rand(0.6, 1.1);
          this.pathGoal = { x: tx, z: tz };
        }
      }
      if (this.path && this.path.length) {
        while (this.path.length > 1 && dist2(this.path[0].x, this.path[0].z, this.pos.x, this.pos.z) < 1.4) this.path.shift();
        gx = this.path[0].x;
        gz = this.path[0].z;
      } else {
        // 穿模修复 F4：寻路预算耗尽且无路径时不要朝原始目标直线移动（会穿墙），
        // 停在原地等下一帧拿到预算再算路径。resolveCircle 只能贴墙滑行，无法绕过厚墙。
        return false;
      }
    } else {
      this.path = null;
    }
    const dx = gx - this.pos.x, dz = gz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return false;
    this.pos.x += (dx / d) * speed * dt;
    this.pos.z += (dz / d) * speed * dt;
    resolveCircle(this.pos, this.wallRadius);
    this.faceTo(dx, dz, dt, 12);
    return true;
  }

  // 虚空英雄在野区巡逻
  patrol(dt) {
    this.patrolT = (this.patrolT || 0) - dt;
    if (!this.patrolGoal) {
      if (this.patrolT > 0) return false;
      const wps = this.raid.mapWaypoints || [];
      const near = wps.filter((w) => dist2(w.x, w.z, this.home.x, this.home.z) < 28 && dist2(w.x, w.z, this.pos.x, this.pos.z) > 8);
      if (!near.length) {
        this.patrolT = 10;
        return false;
      }
      this.patrolGoal = pick(near);
      this.patrolT = 45;
    }
    if (dist2(this.patrolGoal.x, this.patrolGoal.z, this.pos.x, this.pos.z) < 3.5) {
      this.patrolGoal = null;
      this.patrolT = rand(5, 12);
      return false;
    }
    this.moveToward(this.patrolGoal.x, this.patrolGoal.z, dt, this.def.speed * 0.42);
    return true;
  }

  // 近战命中：目标可能是玩家、另一阵营的小兵，或防御塔
  meleeHit(range, mul = 1, type = 'phys') {
    const raid = this.raid, p = this.tgt || raid.player;
    this.atkAnim = 1;
    sfx.shoot('melee');
    raid.delay(0.22, () => {
      if (!this.alive || p.dead) return;
      const d = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
      if (d > range + 1.4) return;
      if (this.blind > 0) {
        raid.fx.text(p.pos.x, 2.4, p.pos.z, '未命中', 'miss');
        return;
      }
      raid.damageUnit(this, p, this.def.dmg * mul, type, { basic: true });
      raid.fx.particles.burst(p.pos.x, Math.max(.6,(p.height||2)*.55), p.pos.z, this.def.hero ? 0xb44cff : 0xff6a5a, 10, 5, 0.32, 6);
    });
  }

  shootAtPlayer(mul = 1, opts = {}) {
    const raid = this.raid, p = this.tgt || raid.player;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const sx = this.pos.x + fx * (this.radius + (this.def.structure ? 0.15 : 0.6)), sz = this.pos.z + fz * (this.radius + (this.def.structure ? 0.15 : 0.6));
    const sy = this.def.structure ? this.height * 0.75 : Math.min(this.height * 0.62, 3.2);
    let dx = p.pos.x - sx, dy = 1.2 - sy, dz = p.pos.z - sz;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    this.atkAnim = 1;
    if (this.blind > 0) {
      // 致盲：射偏
      const a = rand(-0.5, 0.5);
      const c = Math.cos(a), s = Math.sin(a);
      const ndx = dx * c - dz * s, ndz = dx * s + dz * c;
      dx = ndx;
      dz = ndz;
    }
    raid.spawnProjectile({
      x: sx, y: sy, z: sz, dx, dy, dz,
      speed: opts.speed || this.def.projSpeed || 40,
      range: opts.range || this.def.range + 10,
      radius: opts.radius || 0.55,
      team: opts.team || (this.isMinion ? `minion:${this.side || 'red'}` : 'enemy'),
      src: this,
      tgt: p,
      dmg: this.def.dmg * mul,
      type: opts.type || 'phys',
      basic: true,
      color: opts.color || this.def.projColor || 0xff5a4a,
      size: opts.size || 0.4,
      aoe: opts.aoe || 0,
      homing: !!opts.homing,
      tower: !!opts.tower,
      towerStack: opts.towerStack || 0,
      towerMinion: !!opts.towerMinion,
      unitTarget: opts.unitTarget != null ? opts.unitTarget : (this.isMinion || !!(p && p !== raid.player && !p.isRemotePlayer)),
    });
    if (opts.sound !== false) sfx.shoot(p && p !== raid.player ? 'melee' : 'ranged');
  }

  // ---------- 仇恨值 API ----------
  addThreat(src, amount, reason = 'damage') {
    if (!src || src === this || this.puppet) return;   // 傀儡不做权威 AI
    const key = threatKeyOf(src, this.raid);
    let e = this.threat.get(key);
    if (!e) {
      if (this.threat.size >= THREAT.MAX_ENTRIES) return;
      e = { src, value: 0, t: 0, reason };
      this.threat.set(key, e);
    }
    e.value = Math.min(THREAT.CAP_PER_SRC, e.value + amount);
    e.t = 0;
    e.reason = reason;
    this.retT = 0;   // 立刻允许下一次选敌（最多 0.45s 延迟）
  }

  threatOf(src) {
    return this.threat.get(threatKeyOf(src, this.raid))?.value || 0;
  }

  clearThreatOf(src) {
    this.threat.delete(threatKeyOf(src, this.raid));
  }

  // 当前存活仇恨源里评分最高的原始来源（用于塔连续命中等需要回看来源的场景）
  topThreatSrc() {
    let best = null, bv = 0;
    for (const e of this.threat.values()) {
      if (e.value > bv && e.src && !e.src.dead && e.src.alive !== false) { bv = e.value; best = e.src; }
    }
    return best;
  }

  // ---------- 目标选择（联机：所有玩家都可能成为目标） ----------
  pickTarget(dt) {
    this.retT -= dt;
    const cur = this.tgt;
    // 小兵索敌（用户明确要求）：既打敌方小兵也打敌方防御塔；
    // 同时存在敌兵和塔时「优先打塔」。用 classRank*1000 做硬分层，
    // 仇恨只在同一层内排序（最大仇恨 120 + 锁定 12 远小于 1000，无法翻层）。
    if (this.isMinion && (!cur || cur.dead || cur.removed || this.retT <= 0)) {
      this.retT = 0.45;
      const mineSide = this.side || 'red';
      const goal=this.goal||this.home, gx=goal.x-this.pos.x, gz=goal.z-this.pos.z, gl=Math.hypot(gx,gz)||1;
      const laneX=gx/gl,laneZ=gz/gl;
      const candidates=[...(this.raid.enemies||[])];
      for(const b of this.raid.bots||[])candidates.push(b.core||b);
      for(const r of this.raid.remotes?.values?.()||[])candidates.push(r);
      if(this.raid.player)candidates.push(this.raid.player);
      let blocker=null,blockerScore=-Infinity,tower=null,towerDist=Infinity;
      for(const e of candidates){
        if(!e||e===this||e.dead||e.downed||e.pendingDeath||e.alive===false||e.removed||!e.pos)continue;
        const isTower=!!e.def?.structure;
        const otherSide=e.side||e.team||(isTower?'red':null);
        if(!otherSide||otherSide===mineSide)continue;
        const d=dist2(this.pos.x,this.pos.z,e.pos.x,e.pos.z);
        if(isTower){
          if(d<=(this.range||this.def.range||4)+(e.radius||2.6)+1&&d<towerDist){tower=e;towerDist=d;}
          continue;
        }
        if(!e.isMinion&&!e.isBot&&!e.isRemotePlayer&&!e.isPlayer&&!e.def?.hero)continue;
        const along=(e.pos.x-this.pos.x)*laneX+(e.pos.z-this.pos.z)*laneZ;
        const cross=Math.abs((e.pos.x-this.pos.x)*laneZ-(e.pos.z-this.pos.z)*laneX);
        // Only fight enemies physically obstructing the advance; otherwise keep pushing.
        if(along<-.5||along>22||cross>5.5||d>25)continue;
        const hero=e.isBot||e.isRemotePlayer||e.isPlayer||!!e.def?.hero;
        const score=this.threatOf(e)*1.8+(hero?42:0)+(e.isMinion?18:0)-d*.65+(cur===e?THREAT.LOCK:0);
        if(score>blockerScore){blocker=e;blockerScore=score;}
      }
      if(blocker){this.tgt=blocker;return this.tgt;}
      if(tower){this.tgt=tower;return this.tgt;}
      // No blocker in the lane: the destination stays the enemy tower. A dead
      // sentinel lets update() advance instead of treating the goal like a foe.
      this.tgt={dead:true,laneNoTarget:true,pos:goal};
      return this.tgt;
    }
    if (!cur || cur.dead || cur.removed || this.retT <= 0) {
      this.retT = 0.5;
      let best = null, bd = 1e9;
      for (const pl of this.raid.targets) {
        if (pl.dead || pl.downed || pl.pendingDeath) continue;
        const d = dist2(pl.pos.x, pl.pos.z, this.pos.x, this.pos.z);
        if (d < bd) {
          bd = d;
          best = pl;
        }
      }
      this.tgt = best || this.raid.player;
    }
    return this.tgt;
  }

  pickSummonTarget(){
    const owner=this.summonOwner, list=[...(this.raid.enemies||[]),...(this.raid.targets||[])];
    for(const b of this.raid.bots||[])list.push(b.core||b);
    let best=null,score=-Infinity;
    for(const e of list){
      if(!e||e===this||e===owner||e.dead||e.downed||e.pendingDeath||e.alive===false||e.removed||!e.pos||raid.friendlyTo?.(e,owner))continue;
      if(e.teamId!=null&&owner?.teamId!=null&&e.teamId===owner.teamId)continue;
      if(e.team&&owner?.team&&e.team===owner.team)continue;
      const d=dist2(this.pos.x,this.pos.z,e.pos.x,e.pos.z);
      if(d>(this.def.aggro||24))continue;
      const visible=!e.isRemotePlayer||this.raid.isCombatVisible?.(e)!==false;
      if(!visible)continue;
      const value=this.threatOf(e)*1.5+(e.def?.hero||e.isRemotePlayer||e.isBot?35:0)-d*.7;
      if(value>score){score=value;best=e;}
    }
    return best;
  }

  updateSummoned(dt){
    const raid=this.raid;
    this.summonTtl=Math.max(0,this.summonTtl-dt);
    if(this.summonTtl<=0){
      raid.fx.named('fire/meteor',this.pos.x,1,this.pos.z,{fit:3.2,color:0xff7136,life:.48});
      raid.fx.ring(this.pos.x,this.pos.z,.8,3.2,.35,0xff7136);
      this.die();return;
    }
    const target=this.pickSummonTarget();
    if(target){
      this.tgt=target;
      const dx=target.pos.x-this.pos.x,dz=target.pos.z-this.pos.z,d=Math.hypot(dx,dz);
      const reach=this.def.range+(target.radius||.6);
      if(d>reach-.25){const moving=this.moveToward(target.pos.x,target.pos.z,dt,this.def.speed);this.syncModel(dt,moving);return;}
      this.faceTo(dx,dz,dt,14);
      if(this.atkTimer<=0){
        this.atkTimer=this.def.atkCd;this.atkAnim=1;
        raid.fx.arc(this.pos.x,this.pos.z,this.yaw,reach,1.05,.22,0xff8b3d);
        raid.fx.particles?.burst?.(target.pos.x,Math.max(.5,(target.height||1.5)*.5),target.pos.z,0xff762e,7,3,.24,2);
        raid.delay(.2,()=>{
          if(!this.alive||target.alive===false||target.dead||dist2(this.pos.x,this.pos.z,target.pos.x,target.pos.z)>=reach+1)return;
          if(target.isRemotePlayer||target.isBot||target.isPlayer||target===raid.player)raid.damageTarget(target,this.def.dmg,'magic',this,{basic:true,noProc:true});
          else raid.damageEnemy(target,this.def.dmg,'magic',{basic:true,noProc:true,actor:this.summonActor||raid.player,creditId:this.summonOwner?.isRemote?this.summonOwner.id:undefined,src:this});
        });
      }
      this.syncModel(dt,false);return;
    }
    const owner=this.summonOwner;
    if(owner?.pos&&dist2(this.pos.x,this.pos.z,owner.pos.x,owner.pos.z)>5.5){
      const moving=this.moveToward(owner.pos.x,owner.pos.z,dt,this.def.speed*.9);this.syncModel(dt,moving);return;
    }
    this.tgt=null;this.syncModel(dt,false);
  }

  // ---------- 防御塔专用 AI ----------
  // 目标分层（用户要求）：玩家/敌方英雄 rank2 > 小兵 rank1，均 ×1000 硬分层，
  // 仇恨与距离只在同层内排序。我方塔（friendly）把玩家层整个排除。
  pickTurretTarget(dt) {
    const raid = this.raid, def = this.def;
    this.turretRetT -= dt;
    const cur = this.tgt;
    if (cur && !cur.dead && cur.alive !== false && cur.removed !== true && this.turretRetT > 0) return cur;
    this.turretRetT = 0.4;
    let best = null, bs = -Infinity;
    const consider = (u, cls) => {
      if (!u || u === this || u.dead || u.downed || u.pendingDeath || u.hp <= 0 || u.alive === false || u.removed) return;
      const d = dist2(this.pos.x, this.pos.z, u.pos.x, u.pos.z);
      if (d > def.range + (u.radius || 0.6)) return;
      const score = cls * 1000 + this.threatOf(u) - 0.25 * d + (cur === u ? THREAT.LOCK : 0);
      if (score > bs) { bs = score; best = u; }
    };
    // 英雄层：本地玩家 + 远端玩家 + Bot（我方塔排除）
    if (!this.friendly) {
      consider(raid.player, 2);
      for (const r of raid.remotes?.values?.() || []) consider(r, 2);
      for (const b of raid.bots || []) consider(b.core || b, 2);
    }
    // 小兵层：敌方阵营的小兵（我方塔打红兵；敌方塔打蓝兵）
    const mySide = this.side || this.team || 'red';
    for (const e of raid.enemies) {
      if (!e.alive || !e.isMinion) continue;
      const side = e.side || e.team;
      if (!side || side === mySide) continue;
      consider(e, 1);
    }
    return best;
  }

  turretUpdate(dt) {
    const raid = this.raid, def = this.def;
    // 塔永远不与玩家产生"aggroT"拉扯（避免旧逻辑把塔当野怪）
    this.aggroT = 0;
    if (this.rangeRing) {
      const p = raid.player;
      const d = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
      this.rangeRing.visible = d < def.range + 16;
      this.rangeRing.material.opacity = d < def.range ? 0.85 : 0.35;
    }
    const target = this.pickTurretTarget(dt);
    if (!target) { this.warned = false; return; }
    const d = dist2(this.pos.x, this.pos.z, target.pos.x, target.pos.z);
    const key = threatKeyOf(target, raid);
    if (this._turretKey !== key) {
      // 换目标：从按目标分层的 ramp 取回该目标已有层数，避免小兵插入清空玩家的层数
      this.ramp = this.towerRamp.get(key) || 0;
      this._turretKey = key;
    }
    const isHero = target === raid.player || target.isRemotePlayer || target.isBot || !!target.isPlayer;
    if (d > def.range || target.dead || target.hp <= 0) {
      this.warned = false;
      this.towerIdleT = (this.towerIdleT || 0) + dt;
      if (this.towerIdleT > 4) { this.towerRamp.delete(key); this.ramp = 0; this.towerIdleT = 0; }
      return;
    }
    this.towerIdleT = 0;
    if (isHero && !this.friendly && !this.warned) {
      this.warned = true;
      raid.ui.warn('防御塔正在瞄准你！');
      sfx.warn();
    }
    this.faceTo(target.pos.x - this.pos.x, target.pos.z - this.pos.z, dt, 6);
    if (this.atkTimer > 0) return;
    this.atkTimer = def.atkCd;
    this.tgt = target;
    this.emitRefractedShot(target);
    if (isHero) {
      // 英雄层：沿用既有 homing 弹道 + TOWER_RAMP 递增 + 5 下剩 1 血（damagePlayer 结算）
      this.ramp = (this.towerRamp.get(key) || 0) + 1;
      this.towerRamp.set(key, this.ramp);
      this.shootAtPlayer(1, {
        homing: true, speed: 48, radius: 0.7, color: (this.side||this.team)==='blue'?0x5cecff:0xff72d4, size: 0.46, range: def.range * 1.5,
        tower: true, towerStack: this.ramp,
      });
      sfx.turret();
      if (this.ramp >= 2) raid.fx.ring(this.pos.x, this.pos.z, 1.2, 3.4 + this.ramp * 0.5, 0.3, 0xff5a4a, 0.4);
    } else {
      // 小兵层：普通兵 1 下、炮兵 3 下。走 minion 阵营弹道命中敌方小兵，
      // damageUnit 里以 opts.towerMinion 按比例真伤结算（不受护甲/TOWER_RAMP 影响）。
      this.shootAtPlayer(1, {
        homing: true, speed: 48, radius: 0.7, color: (this.side||this.team)==='blue'?0x5cecff:0xff72d4, size: 0.46, range: def.range * 1.5,
        team: `minion:${this.side || this.team || 'red'}`, towerMinion: true, unitTarget: true, sound: false,
      });
      sfx.turret();
    }
  }

  emitRefractedShot(target) {
    if (!this.def.structure || !target?.pos) return;
    const raid=this.raid, faction=this.side||this.team||'red';
    const mainColor=faction==='blue'?0x5cecff:0xff72d4;
    const sx=this.pos.x+Math.sin(this.yaw)*(this.radius+.15), sz=this.pos.z+Math.cos(this.yaw)*(this.radius+.15), sy=this.height*.75;
    const tx=target.pos.x, tz=target.pos.z, ty=(target.pos.y||0)+Math.min((target.height||2)*.52,2.2);
    const dx=tx-sx,dz=tz-sz,sideX=Math.cos(this.yaw),sideZ=-Math.sin(this.yaw);
    // A brief collimated beam reaches the suspended prism, then splits into
    // three colored rays. The homing projectile still resolves gameplay damage.
    const px=sx+dx*.58, pz=sz+dz*.58, py=sy+(ty-sy)*.58+.45;
    raid.fx.beam(sx,sy,sz,px,py,pz,.42,.19,mainColor);
    raid.fx.beam(px,py,pz,tx+sideX*.52,ty+.06,tz+sideZ*.52,.23,.23,mainColor);
    raid.fx.beam(px,py,pz,tx,ty,tz,.38,.23,0xe9fdff);
    raid.fx.beam(px,py,pz,tx-sideX*.52,ty-.06,tz-sideZ*.52,.23,.23,0x85caff);
    raid.fx.particles?.burst?.(px,py,pz,0xcafaff,5,2.5,.18,3);
  }

  // ---------- 计时器 / 持续效果 ----------
  tickStatus(dt) {
    if (this.botAggroT > 0) this.botAggroT -= dt;
    if (this.aggroT > 0) this.aggroT -= dt;
    // 仇恨线性衰减 4/s，8s 未刷新删除
    if (this.threat.size) {
      for (const [k, e] of this.threat) {
        e.value = Math.max(0, e.value - THREAT.DECAY_PER_SEC * dt);
        e.t += dt;
        if (e.value <= 0 || e.t > THREAT.EXPIRE_SEC) this.threat.delete(k);
      }
    }
    if (this.atkTimer > 0) this.atkTimer -= dt;
    if (this.atkAnim > 0) this.atkAnim = Math.max(0, this.atkAnim - dt * 3.5);
    if (this.revealedT > 0) this.revealedT -= dt;
    if (this.luxMark > 0) this.luxMark -= dt;
    if (this.paT > 0) {
      this.paT -= dt;
      if (this.paT <= 0) this.paStacks = 0;
    }
    if (this.elecT > 0) {
      this.elecT -= dt;
      if (this.elecT <= 0) this.elecHits = 0;
    }
    if (this.phaseT > 0) {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.phaseHits = 0;
    }
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] -= dt;
    if (this.mark) {
      this.mark.t -= dt;
      if (this.mark.t <= 0) this.mark = null;
    }
    for (let i = this.slows.length - 1; i >= 0; i--) {
      this.slows[i].t -= dt;
      if (this.slows[i].t <= 0) this.slows.splice(i, 1);
    }
    for (let i = this.dots.length - 1; i >= 0; i--) {
      const d = this.dots[i];
      d.t -= dt;
      d.acc += dt;
      if (d.acc >= 0.5) {
        this.raid.damageEnemy(this, d.dps * d.acc, d.type, { dot: true });
        d.acc = 0;
      }
      if (d.t <= 0) this.dots.splice(i, 1);
    }
    if (this.blind > 0) this.blind -= dt;
    if (this.silence > 0) this.silence -= dt;
    if (this.root > 0) this.root -= dt;
  }

  // ---------- 傀儡（客户端） ----------
  applySnap(s) {
    // s: [x, z, yaw, hp, moving, atk]
    this.tx = s[0];
    this.tz = s[1];
    this.tyaw = s[2];
    if (s[3] != null) this.hp = this.isRemotePlayer ? s[3] : Math.min(this.hp, s[3]);
    this.snapMoving = !!s[4];
    this.snapAtk = s[5] || 0;
    this.seenT = 0;
  }

  updatePuppet(dt) {
    this.tickStatus(dt);
    const k = Math.min(1, dt * 14);
    const dx = this.tx - this.pos.x, dz = this.tz - this.pos.z;
    this.pos.x += dx * k;
    this.pos.z += dz * k;
    // 穿模修复 F5：傀儡插值直线可能切过墙角，非建筑单位夹回可行走区
    if (!this.def.fixed) resolveCircle(this.pos, this.wallRadius);
    this.yaw += angleDiff(this.yaw, this.tyaw) * Math.min(1, dt * 14);
    const moving = this.snapMoving || Math.hypot(dx, dz) > 0.15;
    if (this.snapAtk > this.atkAnim) this.atkAnim = this.snapAtk;
    if (this.def.structure && this.rangeRing) {
      const p = this.raid.player;
      const d = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
      this.rangeRing.visible = d < this.def.range + 16;
      this.rangeRing.material.opacity = d < this.def.range ? 0.85 : 0.35;
    }
    this.syncModel(dt, moving);
  }

  applyWorldScaling() {
    if(this.isMinion||this.summoned||this.def.structure||this.def.hero||this.isRemotePlayer)return;
    const step=Math.max(0,Math.floor((this.raid.time||0)/60));
    if(step===this.worldScaleStep)return;
    const hpFactor=1+step*.10, damageFactor=1+step*.07;
    const healthRatio=this.maxHp>0?this.hp/this.maxHp:1;
    this.def={...this.baseDef,
      hp:Math.round(this.baseDef.hp*hpFactor),
      dmg:Math.round(this.baseDef.dmg*damageFactor),
      armor:(this.baseDef.armor||0)+step*1.2,
      mr:(this.baseDef.mr||0)+step*1.2,
    };
    this.maxHp=this.def.hp;
    this.hp=Math.min(this.maxHp,Math.max(1,this.maxHp*healthRatio));
    this.armor=this.def.armor;
    this.mr=this.def.mr;
    this.worldScaleStep=step;
  }

  // ---------- 主循环 ----------
  update(dt) {
    const raid = this.raid, def = this.def;
    this.animT += dt;
    this.lastHitT += dt;
    if (!this.alive) {
      this.dying += dt;
      const k = Math.max(0, 1 - this.dying / 0.45);
      this.group.scale.setScalar((def.scale || 1) * k);
      this.group.position.y = -this.dying * 1.2;
      if (this.dying > 0.45) this.remove();
      return;
    }
    if (this.puppet) return this.updatePuppet(dt);
    this.applyWorldScaling();
    this.tickStatus(dt);
    // 防御塔（含我方塔）走独立的目标选择/开火逻辑：
    // 我方塔只打敌方小兵，绝不打玩家；敌方塔优先玩家，玩家不在射程时打小兵。
    if (def.structure) {
      this.turretUpdate(dt);
      this.syncModel(dt, false);
      return;
    }
    if (this.stun > 0) {
      this.stun -= dt;
      this.syncModel(dt, false);
      return;
    }
    if(this.summoned){this.updateSummoned(dt);return;}

    if (this.returningHome) {
      const homeD = dist2(this.pos.x, this.pos.z, this.home.x, this.home.z);
      if (homeD <= 0.45 && !this.botAggroT) {
        this.returningHome = false;
        this.patrolGoal = null;
        this.path = null;
        this.aggroT = 0;
        this.hp = this.maxHp;
        this.shield = 0;
        this.dots.length = 0;
        this.slows.length = 0;
      } else {
        const moving = this.moveToward(this.home.x, this.home.z, dt, def.speed * 0.85);
        if (!this.botAggroT) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
        this.syncModel(dt, moving);
        return;
      }
    }

    const p = this.pickTarget(dt);
    if(this.isMinion&&p?.laneNoTarget){
      this.aggroT=0;
      const moving=this.goal?this.moveToward(this.goal.x,this.goal.z,dt,def.speed):false;
      this.syncModel(dt,moving);
      return;
    }
    // 目标可能不是玩家而是另一阵营的小兵/防御塔：这些单位没有 isHiddenFrom 与 aggro 视野逻辑，
    // 直接用距离判定交战，否则会直接抛 TypeError 让整条 update 中断。
    if (p && p !== this.raid.player && !p.isRemotePlayer) {
      const ux = p.pos.x - this.pos.x, uz = p.pos.z - this.pos.z;
      const ud = Math.hypot(ux, uz);
      // 小兵的目标是另一阵营的单位：只有真正进入攻击距离才开打，
      // 否则继续沿兵线走。旧逻辑用 def.aggro=20，小兵隔着半个屏幕就"交战"而不前进了。
      const engageRange = this.isMinion
        ? (this.range || this.def.range || 4) + 2.5
        : (p.def?.structure ? this.def.aggro + 12 : this.def.aggro);
      if (ud < engageRange) {
        this.aggroT = Math.max(this.aggroT, 3.5);
      } else if (this.aggroT > 0 && this.aggroT < 0.1) {
        this.aggroT = 0;
      }
      const uMoving = this.aggroT > 0 ? this.combat(dt, ud, ux, uz, p) : false;
      if (!(this.aggroT > 0)) {
        // 目标太远/已死亡：清空后继续推进兵线（不要原地站着）
        this.tgt = null;
        this.retT = 0;
        if (this.isMinion && this.goal) {
          const gm = this.moveToward(this.goal.x, this.goal.z, dt, this.def.speed);
          this.syncModel(dt, gm);
          return;
        }
      }
      this.syncModel(dt, uMoving);
      return;
    }
    if (def.leash && !this.isMinion && this.aggroT > 0 && p?.pos) {
      const targetOutside = dist2(p.pos.x, p.pos.z, this.home.x, this.home.z) > def.leash;
      const mobOutside = dist2(this.pos.x, this.pos.z, this.home.x, this.home.z) > def.leash;
      if (targetOutside || mobOutside) {
        this.returningHome = true;
        this.aggroT = 0;
        this.tgt = null;
        this.path = null;
        this.dots.length = 0;
        this.slows.length = 0;
        const moving = this.moveToward(this.home.x, this.home.z, dt, def.speed * 0.85);
        if (!this.botAggroT) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
        this.syncModel(dt, moving);
        return;
      }
    }
    const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);

    let sees = false;
    const heroAwake = !def.hero || this.isRemotePlayer || this.raid.time >= HERO_WARMUP_SECONDS || this.aggroT > 0;
    const noticeRange = def.hero && !this.isRemotePlayer ? Math.min(def.aggro, HERO_NOTICE_RANGE) : def.aggro;
    if (heroAwake && !p.dead && d < noticeRange) {
      sees = !p.isHiddenFrom(this) && (def.structure || d < 6 || losClear(this.pos.x, this.pos.z, p.pos.x, p.pos.z));
    }
    if (sees) {
      if (this.aggroT <= 0) raid.alertCamp(this);
      this.aggroT = Math.max(this.aggroT, 3.5);
    }
    const engaged = this.aggroT > 0 && !p.dead;
    if (!engaged && this.ramp > 0) this.ramp = 0;

    let moving = false;
    if (engaged) {
      moving = this.combat(dt, d, dx, dz, p);
    } else {
      const hd = dist2(this.pos.x, this.pos.z, this.home.x, this.home.z);
      if (this.isMinion && this.goal) {
        // 小兵沿兵线推进
        if (hd > 1.5) {
          this.moveToward(this.home.x, this.home.z, dt, def.speed);
          moving = true;
        } else {
          const gd = dist2(this.pos.x, this.pos.z, this.goal.x, this.goal.z);
          if (gd < 6) {
            this.alive = false;
            this.dying = 1;
          } else {
            this.moveToward(this.goal.x, this.goal.z, dt, def.speed);
            moving = true;
          }
        }
      } else if (def.flee && d < 16 && !p.dead) {
        // 河道蟹逃跑
        if (this.root <= 0) {
          this.moveDir(this.pos.x - p.pos.x, this.pos.z - p.pos.z, dt, def.speed);
          moving = true;
        }
      } else if (def.hero && heroAwake && this.patrol(dt)) {
        moving = true;
        if (!this.botAggroT && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
      } else if (hd > 1.6) {
        this.moveToward(this.home.x, this.home.z, dt, def.speed);
        moving = true;
        if (!this.botAggroT && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
      } else if (!this.botAggroT && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
      }
    }
    this.syncModel(dt, moving);
  }

  combat(dt, d, dx, dz, p) {
    const def = this.def, raid = this.raid;
    const slow = this.slowAmount;
    const sp = def.speed * (1 - slow);
    const canMove = this.root <= 0;
    switch (def.ai) {
      case 'archer':
      case 'mage':
      case 'minion': {
        // 小兵用实例射程（炮兵 21.6），不用 def.range（16），否则炮兵超远射程形同虚设
        const range = this.isMinion ? (this.range || def.range) : def.range;
        let moving = false;
        if (d > range) {
          if (canMove) moving = this.moveToward(p.pos.x, p.pos.z, dt, sp);
        } else if (d < range * 0.38 && canMove && def.ai !== 'minion') {
          this.moveDir(-dx, -dz, dt, sp * 0.9);
          moving = true;
        } else if (canMove && def.ai !== 'minion') {
          this.strafeT -= dt;
          if (this.strafeT <= 0) {
            this.strafeT = rand(1.2, 3);
            this.strafeDir *= -1;
          }
          this.moveDir(-dz * this.strafeDir, dx * this.strafeDir, dt, sp * 0.5);
          moving = true;
        }
        this.faceTo(dx, dz, dt);
        const los = losClear(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
        if (this.atkTimer <= 0 && d <= range + 1 && los) {
          this.atkTimer = def.atkCd;
          this.shootAtPlayer();
        }
        if (def.ai !== 'minion' && this.silence <= 0 && los) this.castRanged(d, dx, dz, p);
        return moving;
      }
      case 'assassin': {
        const range = def.range + p.radius;
        if (this.silence <= 0 && !(this.cd.dash > 0) && d > 6 && d < 18 && this.root <= 0) {
          this.cd.dash = 6;
          const yaw = Math.atan2(dx, dz);
          raid.fx.telegraphRect(this.pos.x, this.pos.z, yaw, 2.6, d + 2, 0.5, 0xb44cff);
          const dist = Math.max(0, d - 1.6);
          raid.delay(0.5, () => {
            if (!this.alive) return;
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            let left = dist;
            while (left > 0) {
              const st = Math.min(0.6, left);
              this.pos.x += fx * st;
              this.pos.z += fz * st;
              resolveCircle(this.pos, 0.9);
              left -= st;
            }
            raid.fx.particles.burst(this.pos.x, 1.2, this.pos.z, 0xb44cff, 18, 6, 0.5, 2);
            sfx.skill('dash');
            if (dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z) < 3.2 && !p.dead) raid.damageTarget(p, def.dmg * 1.6, 'phys', this, { skill: true });
          });
          return false;
        }
        if (d > range) {
          if (!canMove) return false;
          const toward = this.moveToward(p.pos.x, p.pos.z, dt, sp);
          // 贴到攻击距离以内就站住，不再往前挤（否则会"粘着"玩家一起漂移）
          if (dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z) < range - 0.35) {
            this.moveDir(this.pos.x - p.pos.x, this.pos.z - p.pos.z, dt, sp * 0.7);
          }
          return toward;
        }
        this.faceTo(dx, dz, dt);
        if (this.atkTimer <= 0) {
          this.atkTimer = def.atkCd;
          this.meleeHit(range);
        }
        return false;
      }
      case 'knight': {
        const range = def.range + p.radius;
        if (this.silence <= 0 && !(this.cd.slam > 0) && d < 8) {
          this.cd.slam = 6.5;
          raid.fx.telegraphCircle(this.pos.x, this.pos.z, 6.5, 1.0, 0xb44cff);
          raid.delay(1.0, () => {
            if (!this.alive) return;
            raid.fx.ring(this.pos.x, this.pos.z, 1, 7, 0.45, 0xb44cff);
            raid.fx.particles.burst(this.pos.x, 0.6, this.pos.z, 0xb44cff, 30, 9, 0.7, 8);
            sfx.explode();
            if (!p.dead && dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z) < 6.5 + p.radius) {
              raid.damageTarget(p, def.dmg * 1.6, 'magic', this, { skill: true });
              p.addSlow(0.4, 2);
            }
          });
        }
        if (d > range) {
          if (!canMove) return false;
          const toward = this.moveToward(p.pos.x, p.pos.z, dt, sp);
          // 贴到攻击距离以内就站住，不再往前挤（否则会"粘着"玩家一起漂移）
          if (dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z) < range - 0.35) {
            this.moveDir(this.pos.x - p.pos.x, this.pos.z - p.pos.z, dt, sp * 0.7);
          }
          return toward;
        }
        this.faceTo(dx, dz, dt);
        if (this.atkTimer <= 0) {
          this.atkTimer = def.atkCd;
          this.meleeHit(range);
        }
        return false;
      }
      case 'turret_ai':
        return false;
      default:
        break;
    }
    // 防御塔
    if (def.structure) {
      if (this.rangeRing) {
        const show = d < def.range + 16;
        this.rangeRing.visible = show;
        this.rangeRing.material.opacity = d < def.range ? 0.85 : 0.35;
      }
      // 塔的"连续命中层数"在目标离开射程 4 秒后归零（用户要求"越打越痛"而不是开局就疼）
      this.towerIdleT = (this.towerIdleT || 0) + dt;
      if (this.towerIdleT > 4 && this.ramp > 0) { this.ramp = 0; this.towerIdleT = 0; }
      if (d <= def.range) {
        if (!this.warned) {
          this.warned = true;
          raid.ui.warn('防御塔正在瞄准你！');
          sfx.warn();
        }
        this.faceTo(dx, dz, dt, 6);
        this.towerIdleT = 0;
        if (this.atkTimer <= 0) {
          this.atkTimer = def.atkCd;
          this.ramp++;
          // 连续命中层数直接打到目标身上，由 damagePlayer 结算递增伤害与"5 下剩 1 血"上限。
          this.shootAtPlayer(1, {
            homing: true, speed: 48, radius: 0.7, color: 0xb44cff, size: 0.6, range: def.range * 1.5,
            tower: true, towerStack: this.ramp,
          });
          sfx.turret();
          if (this.ramp >= 2) {
            raid.fx.ring(this.pos.x, this.pos.z, 1.2, 3.4 + this.ramp * 0.5, 0.3, 0xff5a4a, 0.4);
          }
        }
      } else {
        this.warned = false;
      }
      return false;
    }
    // 大龙
    if (def.model === 'baron') {
      this.faceTo(dx, dz, dt, 2.5);
      if (this.hp < this.maxHp * 0.5 && !this.summoned) {
        this.summoned = true;
        raid.summonMinions(this.pos.x, this.pos.z, 3);
        raid.ui.warn('纳什男爵召唤了虚空小兵！');
        sfx.roar();
      }
      const cd = this.hp < this.maxHp * 0.5 ? 2.3 : 3.3;
      if (!(this.cd.ab > 0)) {
        this.cd.ab = cd;
        this.atkAnim = 1;
        this.baronAbility(p);
      }
      return false;
    }
    // 小龙
    if (def.model === 'dragon') {
      let moving = false;
      if (d > 15 && canMove) moving = this.moveToward(p.pos.x, p.pos.z, dt, sp);
      else this.faceTo(dx, dz, dt, 4);
      if (this.atkTimer <= 0 && d < def.range) {
        this.atkTimer = def.atkCd;
        this.shootAtPlayer(1, { speed: 34, radius: 0.9, size: 0.8, color: 0xff7a2a, type: 'magic', aoe: 3.5 });
        sfx.shoot('mage');
      }
      if (!(this.cd.breath > 0) && d < 26 && this.silence <= 0) {
        this.cd.breath = 7;
        const yaw = Math.atan2(dx, dz);
        raid.fx.telegraphRect(this.pos.x, this.pos.z, yaw, 6, 26, 1.2, 0xff7a2a);
        raid.delay(1.2, () => {
          if (!this.alive) return;
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          for (let i = 1; i <= 13; i++) {
            raid.fx.particles.burst(this.pos.x + fx * i * 2, 1.0, this.pos.z + fz * i * 2, 0xff7a2a, 5, 4, 0.6, 3);
          }
          raid.fx.beam(this.pos.x, 1.5, this.pos.z, this.pos.x + fx * 26, 1.5, this.pos.z + fz * 26, 2.8, 0.5, 0xff7a2a);
          sfx.explode();
          // 玩家是否在矩形内
          const px = p.pos.x - this.pos.x, pz = p.pos.z - this.pos.z;
          const along = px * fx + pz * fz, side = Math.abs(px * fz - pz * fx);
          if (!p.dead && along > 0 && along < 26 && side < 3 + p.radius) {
            raid.damageTarget(p, def.dmg * 1.7, 'magic', this, { skill: true });
            p.dots.push({ dps: def.dmg * 0.25, t: 3, type: 'magic', src: this, acc: 0 });
          }
        });
      }
      return moving;
    }
    // 普通近战：只在"够不到"时靠近。进入攻击距离后立刻站住，
    // 用户反馈"野怪黏住我、跟着我漂移"就是因为这里每帧 moveToward 到 range + p.radius，
    // 玩家跑它就一直贴身平移。
    const reach = def.range + p.radius;
    const stopAt = reach - 0.35; // 提前一点站定，避免在边界来回抖
    if (d > reach) {
      if (!canMove) return false;
      // 追击时不要贴到 0 距离：保持一个身位，只能追到 reach*0.92 就停
      const toward = this.moveToward(p.pos.x, p.pos.z, dt, sp);
      const nd = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
      if (nd < stopAt) {
        // 已经压得太近，往后撤半个身位，避免和玩家模型重叠
        this.moveDir(this.pos.x - p.pos.x, this.pos.z - p.pos.z, dt, sp * 0.7);
      }
      return toward;
    }
    // 站在攻击距离外沿：d 在 [stopAt, reach] 之间就不动，只转向和出手
    this.faceTo(dx, dz, dt);
    if (d < stopAt) {
      // 玩家主动撞进来时野怪往后让，不会把玩家顶飞或叠在一起
      this.moveDir(this.pos.x - p.pos.x, this.pos.z - p.pos.z, dt, sp * 0.8);
      return true;
    }
    if (this.atkTimer <= 0) {
      this.atkTimer = def.atkCd;
      this.meleeHit(reach);
    }
    return false;
  }

  castRanged(d, dx, dz, p) {
    const raid = this.raid, def = this.def;
    if (def.ai === 'archer' && !(this.cd.volley > 0)) {
      this.cd.volley = 7;
      const yaw = Math.atan2(dx, dz);
      const len = Math.min(d + 4, 32);
      raid.fx.telegraphRect(this.pos.x, this.pos.z, yaw, 3.2, len, 0.9, 0xb44cff);
      raid.delay(0.9, () => {
        if (!this.alive) return;
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        raid.spawnProjectile({
          x: this.pos.x + fx * 1.2, y: 1.5, z: this.pos.z + fz * 1.2,
          dx: fx, dy: 0, dz: fz, speed: 75, range: 36, radius: 1.5, team: 'enemy', src: this,
          dmg: def.dmg * 1.5, type: 'magic', skill: true, color: 0xd07aff, size: 0.9, aoe: 0,
        });
        sfx.shoot('mage');
      });
    } else if (def.ai === 'mage' && !(this.cd.zone > 0)) {
      this.cd.zone = 8;
      const tx = p.pos.x, tz = p.pos.z;
      raid.fx.telegraphCircle(tx, tz, 4.6, 1.1, 0xff4c8a);
      raid.delay(1.1, () => {
        if (!this.alive) return;
        raid.fx.flash(tx, 1.0, tz, 4.8, 0.4, 0xff4c8a, 0.7);
        raid.fx.ring(tx, tz, 1, 5, 0.4, 0xff4c8a);
        raid.fx.particles.burst(tx, 0.8, tz, 0xff4c8a, 26, 8, 0.6, 6);
        sfx.explode();
        if (!p.dead && dist2(p.pos.x, p.pos.z, tx, tz) < 4.6 + p.radius) raid.damageTarget(p, def.dmg * 1.8, 'magic', this, { skill: true });
      });
    }
  }

  baronAbility(p) {
    const raid = this.raid, def = this.def;
    const roll = Math.random();
    if (roll < 0.4) {
      // 酸液喷吐：三连圆形预警
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : rand(3, 7);
        const tx = p.pos.x + Math.cos(a) * r, tz = p.pos.z + Math.sin(a) * r;
        raid.fx.telegraphCircle(tx, tz, 4.2, 1.0 + i * 0.25, 0xc066ff);
        raid.delay(1.0 + i * 0.25, () => {
          raid.fx.flash(tx, 1.0, tz, 4.4, 0.4, 0x9dff6a, 0.7);
          raid.fx.ring(tx, tz, 1, 4.6, 0.4, 0xc066ff);
          raid.fx.particles.burst(tx, 0.8, tz, 0x9dff6a, 20, 8, 0.6, 6);
          sfx.explode();
          if (!p.dead && dist2(p.pos.x, p.pos.z, tx, tz) < 4.2 + p.radius) raid.damageTarget(p, def.dmg * 1.3, 'magic', this, { skill: true });
        });
      }
    } else if (roll < 0.7) {
      // 横扫
      raid.fx.telegraphCircle(this.pos.x, this.pos.z, 11.5, 1.1, 0xc066ff);
      raid.delay(1.1, () => {
        if (!this.alive) return;
        raid.fx.ring(this.pos.x, this.pos.z, 2, 12, 0.5, 0xc066ff);
        raid.fx.particles.burst(this.pos.x, 1.0, this.pos.z, 0xc066ff, 50, 14, 0.8, 6);
        raid.shake(0.5);
        sfx.explode();
        if (!p.dead && dist2(p.pos.x, p.pos.z, this.pos.x, this.pos.z) < 11.5 + p.radius) {
          raid.damageTarget(p, def.dmg * 2.0, 'phys', this, { skill: true });
          p.addSlow(0.4, 2);
        }
      });
    } else {
      // 虚空泥沼
      const tx = p.pos.x, tz = p.pos.z;
      raid.fx.telegraphCircle(tx, tz, 5.6, 1.6, 0x7dff6a);
      raid.delay(1.6, () => {
        raid.fx.disc(tx, tz, 5.6, 1.5, 0x7dff6a, 0.5);
        raid.fx.particles.burst(tx, 0.5, tz, 0x7dff6a, 30, 7, 1.0, 2);
        sfx.explode();
        if (!p.dead && dist2(p.pos.x, p.pos.z, tx, tz) < 5.6 + p.radius) {
          raid.damageTarget(p, def.dmg * 1.7, 'magic', this, { skill: true });
          p.cc(1.0, 'root');
        }
      });
    }
  }

  syncModel(dt, moving) {
    this.moving = moving;
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.group.rotation.y = this.yaw;
    // 与 remote.js 的能力判断保持一致：部分英雄（如盖伦）已换成无骨骼 GLB 雕塑，
    // model.parts 没有 legL/armL，直接调 animHumanoid 会抛异常并中断整个敌人更新循环。
    if (this.isRemotePlayer) {
      if (this.model?.parts?.legL && this.model?.parts?.armL) animHumanoid(this.model, this.animT, moving, this.atkAnim);
      else if (this.model?.external?.mixer) updateEnemyCharacter(this.model, dt, moving, this.atkAnim);
    }
    else if(this.model.external?.mixer)updateEnemyCharacter(this.model,dt,moving,this.atkAnim);
    else animEnemy(this.model, this.def.model, this.animT, moving, this.atkAnim);
    if(this.def.structure&&this.model.parts?.crystal){
      const recoil=this.lastHitT<.18?Math.sin(Math.PI*Math.min(1,this.lastHitT/.18))*.24:0;
      this.model.parts.crystal.rotation.x=recoil;
      this.model.parts.crystal.rotation.z=-recoil*.48;
      if(this.model.parts.ring)this.model.parts.ring.rotation.z=recoil*.30;
    }
    // Procedural beasts do not have a skeleton mixer; give them the same short
    // directional hit recoil at the model root. Skinned heroes get additive
    // chest/spine motion from updateEnemyCharacter above.
    if(this.isRemotePlayer||!this.model.external?.root){
      const hit=this.model.hitReact;
      if(hit){
        hit.t+=dt;
        const recoil=hit.t<hit.duration?Math.sin(Math.PI*Math.min(1,hit.t/hit.duration))*hit.strength:0;
        if(!recoil)this.model.hitReact=null;
        this.group.rotation.x=-recoil*.55;
        this.group.rotation.z=(hit.side||1)*recoil*.38;
      }else{this.group.rotation.x=0;this.group.rotation.z=0;}
    }
    // 血条
    const p = this.raid.player;
    const d = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
    // 血条是独立 DOM 层，不能只依赖 3D group.visible；否则迷雾中的远端玩家
    // 仍可能在近距离透出血条。单位显形与血条严格共用 updateVision 判定。
    const show = this.group.visible && (d < 32 || this.def.boss) && (this.isRemotePlayer || this.aggroT > 0 || this.revealedT > 0 || losClear(this.pos.x, this.pos.z, p.pos.x, p.pos.z));
    if (show && !this.bar) {
      this.bar = this.raid.fx.bar(this.pos.x, this.height + 0.6, this.pos.z);
      this.bar.name.textContent = this.def.hero || this.def.boss || this.isRemotePlayer ? this.name : '';
      this.bar.el.classList.add(this.def.boss ? 'boss' : this.def.hero || this.isRemotePlayer ? 'hero' : 'mob');
    }
    if (this.bar) {
      this.bar.hidden = !show;
      this.bar.pos.set(this.pos.x, this.height + 0.6, this.pos.z);
      const w = this.def.boss ? 190 : this.def.hero || this.isRemotePlayer ? 110 : 70;
      this.bar.el.style.width = w + 'px';
      this.bar.fill.style.width = Math.max(0, (this.hp / this.maxHp) * 100) + '%';
      if (this.shield > 0) this.bar.shield.style.width = Math.min(100, (this.shield / this.maxHp) * 100) + '%';
      else this.bar.shield.style.width = '0%';
    }
    // 受击只做短促冷色边缘亮起；旧版全身白色 emissive=0.7 在自动攻击连击时
    // 几乎持续覆盖模型，用户看到的就是野怪整只“白图”。
    if (this.lastHitT < 0.075) {
      if (!this.flashing) {
        this.flashing = true;
        this.group.traverse((o) => {
          if (o.isMesh && o.material && o.material.emissive) {
            o.userData.oe = o.material.emissive.clone();
            o.userData.oi = o.material.emissiveIntensity;
            o.material.emissive.set(0xbfeeff);
            o.material.emissiveIntensity = 0.2;
          }
        });
      }
    } else if (this.flashing) {
      this.flashing = false;
      this.group.traverse((o) => {
        if (o.isMesh && o.userData.oe) {
          o.material.emissive.copy(o.userData.oe);
          o.material.emissiveIntensity = o.userData.oi;
        }
      });
    }
    // 队友模型挡在相机与玩家之间时淡出，避免大模型遮住视野。
    // 只对玩家 puppet 生效，野怪不处理，防止战斗中敌人"隐身"。
    if (this.isRemotePlayer) this.setOcclusionFade(this.occludedByCamera ? 0.28 : 1);
  }

  // 相机遮挡淡出：整组材质半透明，回到 1 时恢复不透明以免影响性能
  setOcclusionFade(alpha) {
    if (this._fadeAlpha === alpha) return;
    this._fadeAlpha = alpha;
    const transparent = alpha < 0.999;
    this.group.traverse((o) => {
      if (!o.isMesh || !o.material || o.userData.shadow) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
        m.opacity = transparent ? alpha : 1;
        m.depthWrite = !transparent;
      }
    });
  }

  die() {
    this.alive = false;
    this.dying = 0;
    if (this.bar) {
      this.raid.fx.removeLabel(this.bar);
      this.bar = null;
    }
    if (this.rangeRing) {
      this.raid.scene.remove(this.rangeRing);
      this.rangeRing = null;
    }
    const c = this.def.structure ? 0xb44cff : this.def.boss ? 0xc066ff : 0xffffff;
    this.raid.fx.particles.burst(this.pos.x, this.height * 0.4, this.pos.z, c, this.def.boss ? 60 : 18, this.def.boss ? 14 : 7, 0.8, 8);
  }

  remove() {
    if (this.removed) return;
    this.removed = true;
    this.raid.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.dispose) o.material.dispose();
    });
    if (this.bar) {
      this.raid.fx.removeLabel(this.bar);
      this.bar = null;
    }
  }
}

// 小兵
export function spawnMinions(raid, x, z, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const e = new Enemy(raid, 'minion', x + Math.cos(a) * 2.5, z + Math.sin(a) * 2.5, { minion: true, goal: raid.minionGoal });
    e.aggroT = 0;
    raid.enemies.push(e);
  }
}

// 对战模式：把远端玩家包装成可被攻击的"敌人"
export function makeRemotePlayerEnemy(raid, remote) {
  const def = {
    name: remote.name,
    model: 'champion',
    hero: true,
    elite: true,
    boss: false,
    structure: false,
    hp: remote.maxHp,
    armor: 30,
    mr: 30,
    dmg: 0,
    tier: 3,
    xp: 160,
    drop: null,
    scale: 1,
    ai: 'none',
    range: 0,
    aggro: 0,
    speed: 0,
    atkCd: 1,
    projColor: 0xffffff,
  };
  const e = new Enemy(raid, 'remote_player', remote.pos.x, remote.pos.z, {
    def,
    model: remote.model,
    radius: 0.6,
    maxHp: remote.maxHp,
    puppet: true,
    isRemotePlayer: true,
    remoteId: remote.id,
    uid: 100000 + remote.id,
  });
  e.name = remote.name;
  // 队伍字段：供小兵弹道 / 塔索敌 / 敌我判定识别
  e.teamId = remote.teamId ?? null;
  e.team = remote.team || 'remote';
  e.side = remote.side || remote.team || 'red';
  return e;
}
