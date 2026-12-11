// 人机 Bot（电脑玩家）：系统侧最小闭环。
// 设计依据：shots/ux-review/BOT_AI_DESIGN.md
// 硬边界：0-120s 禁主动 PVP；5 位置分工；等级/装备随时间成长；8Hz 决策；房主权威快照。
// 不触碰角色侧模型/动画/特效文件：只调用 makeChampionModel / RemotePlayer / makeRemotePlayerEnemy 既有接口。
import * as THREE from 'three';
import { Player } from './player.js';
import { RemotePlayer } from './remote.js';
import { makeRemotePlayerEnemy } from './enemies.js';
import { ITEMS, MAX_LEVEL, XP_PER_LEVEL } from './data.js';
import { mapInfo, cx2w, resolveCircle, resolveObstacles, nearestWalkable, findPath, losWide } from './map.js';
import { playChampionAttackMotion, playChampionSkillMotion, cancelChampionSkillMotion } from './models.js';
import { dist2, clamp } from './util.js';
import { sfx } from './audio.js';

export const BOT_DIFFICULTY = {
  easy:   { hz: 5,  allow: 2, catchup: 60, aimJitter: 0.08, reaction: 0.30 },
  normal: { hz: 8,  allow: 1, catchup: 60, aimJitter: 0.04, reaction: 0.22 },
  hard:   { hz: 10, allow: 0, catchup: 90, aimJitter: 0.02, reaction: 0.16 },
};

// 时间地板：只通过 gainXp() 追赶，不直接写 level（design §2.3）
export const BOT_LEVEL_FLOOR = [
  [0, 1], [60, 2], [120, 3], [180, 4], [240, 5], [360, 7],
  [480, 8], [600, 10], [720, 12], [900, 15],
];

// 位置分工（design §4）：坐标为格坐标，运行时用 cx2w 换算；红队镜像。
export const BOT_ROLES = {
  TOP:    { hero: 'garen',  start: 'doran_shield', lane: [[8, 66], [5, 50], [5, 30], [20, 6]],                 camps: [],                              supply: true },
  JUNGLE: { hero: 'leona',  start: 'jungle_knife', lane: [[22, 44], [13, 34], [34, 50], [36, 60], [32, 32]], camps: ['golem_blue', 'wolf', 'bird', 'golem_red', 'crab'], supply: false },
  MID:    { hero: 'lux',    start: 'doran_ring',   lane: [[24, 56], [36, 44], [44, 36], [56, 24]],            camps: [],                              supply: true },
  ADC:    { hero: 'ezreal', start: 'doran_blade',  lane: [[30, 75], [50, 75], [75, 60], [75, 40]],            camps: [],                              supply: true },
  SUP:    { hero: 'leona',  start: 'doran_shield', lane: [[31, 75], [51, 75], [74, 61], [74, 42]],            camps: ['crab'],                        supply: true },
};

export const BOT_ROLE_KEYS = Object.keys(BOT_ROLES);
const sideLaneX = (x, z) => (x - z) * 0.5;

// 局内补装（design §2.4）：只扣 Bot 自己的 raidGold，不改玩家商店与 ITEMS 价格。
export const BOT_BUILD = {
  ADC:    [[0, 'doran_blade'], [90, 'boots_berserker'], [180, 'long_sword'], [300, 'stormrazor'], [480, 'phantom_dancer'], [660, 'infinity_edge'], [780, 'collector']],
  MID:    [[0, 'doran_ring'], [90, 'boots_sorcerer'], [180, 'amp_tome'], [300, 'ludens'], [480, 'void_staff'], [660, 'rabadon'], [780, 'zhonya']],
  TOP:    [[0, 'doran_shield'], [90, 'boots_steel'], [180, 'cloth_armor'], [300, 'black_cleaver'], [480, 'death_dance'], [660, 'guardian_angel'], [780, 'warmog']],
  JUNGLE: [[0, 'jungle_knife'], [90, 'boots_steel'], [180, 'long_sword'], [300, 'botrk'], [480, 'black_cleaver'], [660, 'steraks'], [780, 'randuin']],
  SUP:    [[0, 'doran_shield'], [90, 'boots_mercury'], [180, 'cloth_armor'], [300, 'locket'], [480, 'spirit_visage'], [660, 'thornmail'], [780, 'frozen_heart']],
};

const floorLevelAt = (t) => {
  let lv = 1;
  for (const [at, floor] of BOT_LEVEL_FLOOR) if (t >= at) lv = floor;
  return lv;
};

const roleOrder = (keys, index) => keys[index % keys.length];

// Bot 的输入只用于驱动自身属性计时；真正的走位/攻击由 Bot 自己结算，
// 不调用 Player.update()，避免写死 raid.player 的普攻/技能路径被 Bot 触发。
class BotInput {
  constructor() { this.sens = 1; }
  isDown() { return false; }
  wasPressed() { return false; }
  endFrame() {}
}

export class Bot {
  constructor(raid, opts = {}) {
    this.raid = raid;
    this.id = opts.id;
    this.uid = opts.uid ?? (1000 + this.id);
    this.name = opts.name || `人机-${this.id}`;
    this.role = opts.role || 'ADC';
    this.teamId = opts.teamId ?? 1;
    this.team = this.teamId === 0 ? 'blue' : 'red';
    this.difficulty = opts.difficulty || 'normal';
    this.cfg = BOT_DIFFICULTY[this.difficulty] || BOT_DIFFICULTY.normal;
    this.plan = BOT_ROLES[this.role] || BOT_ROLES.ADC;
    this.state = 'LANING';
    this.stateT = 0;
    this.dead = false;
    this.respawnAt = 0;
    this.thinkT = Math.random() * 0.125;
    this.catchupT = 0;
    this.catchupLowFor = 0;
    this.shopT = 0;
    this.shopIdx = 0;
    this.atkTimer = 0;
    this.atkSeq = 0;
    this.skillSeq = 0;
    this.skillActionLock = 0;
    this.skillMotion = null;
    this.spinTick = 0;
    this.spinAngle = null;
    this.garenQExpiresAt = 0;
    this.ezWMark = null;
    this.pendingEzWMarks = new Map();
    this.channelingRSeq = null;
    this.channelingRInterrupted = false;
    this.lastEnemyHeroHitAt = -Infinity;
    this.waypoint = 0;
    this.path = null;
    this.pathGoal = null;
    this.pathT = 0;
    this.stuckT = 0;
    this.lastPos = { x: 0, z: 0 };
    this.intent = { targetKind: null, target: null, pvp: false };
    this.pendingAction = null;
    this.stats = { lastHits: 0, jungleKills: 0, towerKills: 0, playerDamage: 0, pvpAttempts: 0, playerHits: 0 };
    this.campsVisited = new Set();
    this.buildLog = [];

    // 出生点：队伍镜像到本位置的集合点（不是泉水正中），避免前 2 分钟全在赶路、
    // 看起来像"Bot 什么都没做"。真实玩家从泉水出发，Bot 从兵线/营地集合点入场。
    const mirrored = this.teamId === 1;
    const slot = Math.max(0, Math.min(4, BOT_ROLE_KEYS.indexOf(this.role)));
    const first = this.plan.lane[0];
    const cell = mirrored ? [79 - first[0], 79 - first[1]] : first;
    let sp = nearestWalkable(cx2w(cell[0]) + (slot % 2 ? 2 : -2), cx2w(cell[1]) + (slot < 2 ? 2 : -2));
    if (raid.sideView) sp = { x: sideLaneX(sp.x, sp.z), z: raid.sideLaneCenterZ };
    const savedSpawn = raid.spawnPoint;
    raid.spawnPoint = { x: sp.x, z: sp.z, yaw: Math.atan2(-sp.x, -sp.z) };
    const equip = new Array(6).fill(null);
    equip[0] = { id: this.plan.start };
    const profile = {
      hero: this.plan.hero, equip, quick: new Array(6).fill(null), safe: new Array(2).fill(null),
      runes: [], settings: { binds: {}, sens: 1 },
    };
    this.core = new Player(raid, profile);
    raid.spawnPoint = savedSpawn;
    // Player 自带模型不展示：Bot 的外观由 RemotePlayer + makeRemotePlayerEnemy 走角色侧既有接口
    raid.scene.remove(this.core.model.group);
    this.core.isBot = true;
    this.core.botId = this.id;
    this.core.teamId = this.teamId;
    this.core.team = this.team;
    this.core.side = this.team;
    this.core.name = this.name;
    this.core.raidGold = 300;
    this.core.dead = false;
    this.input = new BotInput();

    // 让 Player 实例对伤害结算表现为一个英雄单位（反伤/仇恨/塔索敌需要）
    Object.defineProperty(this.core, 'alive', { get() { return !this.dead; }, configurable: true });
    Object.defineProperty(this.core, 'armor', { get() { return this.stats?.armor || 0; }, configurable: true });
    Object.defineProperty(this.core, 'mr', { get() { return this.stats?.mr || 0; }, configurable: true });
    this.core.def = { hero: true };
    this.core.height = 2;

    this.avatar = new RemotePlayer(raid, {
      id: this.uid, name: this.name, hero: this.plan.hero,
      team: this.team, teamId: this.teamId, isBot: true,
    });
    this.avatar.pos.set(this.core.pos.x, 0, this.core.pos.z);
    this.avatar.tx = this.core.pos.x;
    this.avatar.tz = this.core.pos.z;
    this.avatar.hasPos = true;
    this.avatar.hp = this.core.hp;
    this.avatar.maxHp = this.core.maxHp;
    this.avatar.level = this.core.level;

    this.puppet = makeRemotePlayerEnemy(raid, this.avatar);
    this.puppet.isBot = true;
    this.puppet.botId = this.id;
    this.puppet.bot = this;
    this.puppet.name = this.name;
    this.core.remoteId = this.puppet.remoteId;
    this.puppet.maxHp = this.core.maxHp;
    this.puppet.hp = this.core.hp;
    this.puppet.applySnap([this.core.pos.x, this.core.pos.z, this.core.yaw, this.core.hp, 0, 0]);
    raid.enemies.push(this.puppet);
    raid.enemyByUid.set(this.puppet.uid, this.puppet);
    raid.remoteEnemies.set(this.uid, this.puppet);
    this.lastPos = { x: this.core.pos.x, z: this.core.pos.z };
  }

  // 0-120s 硬闸门（design §5）
  canAttackPlayer() {
    if (this.dead) return false;
    const t = this.raid.time;
    if (t < (this.raid.mode === 'duo' ? 90 : 120)) return false;
    const equipCount = this.core.equip.filter(Boolean).length;
    // 2v2 门槛下调：等级 >=4；其余 >=5
    const lvNeed = this.raid.mode === 'duo' ? 4 : 5;
    if (this.core.level < lvNeed || equipCount < 2) return false;
    return true;
  }

  isEnemyActor(e) {
    if (!e || e === this.core || e.dead || e.alive === false) return false;
    if (e === this.raid.player || e.isRemote || e.isRemotePlayer || e.isBot || e.isPlayer) {
      const teamId = e === this.raid.player
        ? this.raid.teamId
        : (e.teamId ?? (e.team === 'red' ? 1 : 0));
      return teamId !== this.teamId;
    }
    return false;
  }

  waypoints() {
    const mirror = (p) => [79 - p[0], 79 - p[1]];
    return this.plan.lane.map((c) => {
      const [cx, cz] = this.teamId === 1 ? mirror(c) : c;
      const w = nearestWalkable(cx2w(cx), cx2w(cz));
      return this.raid.sideView ? { x: sideLaneX(w.x, w.z), z: this.raid.sideLaneCenterZ } : { x: w.x, z: w.z };
    });
  }

  findWorldTarget() {
    const raid = this.raid;
    const core = this.core;
    const t = raid.time;
    const range = 26;
    let best = null, bestScore = -Infinity;
    for (const e of raid.enemies) {
      if (!e || !e.alive || raid.friendlyTo(e,core) || e === this.puppet) continue;
      const d = dist2(e.pos.x, e.pos.z, core.pos.x, core.pos.z);
      const isTower = !!e.def?.structure;
      // Bot 只能锁定自己视线内的世界单位；避免隔墙打兵/野怪或从未探索处
      // 获得全图目标信息。路径规划仍可绕墙接近之后再重新选目标。
      // 塔底座会占据墙格，因此对塔检查视线时把终点退到模型边缘，避免塔自身
      // 挡住射向中心的 LOS，导致 Bot 永远把可攻击的塔判成不可见。
      const rayEnd = isTower ? Math.max(0, d - Math.max(0.6, e.radius || 0.6) - 0.45) : d;
      const losX = d > 0.001 ? core.pos.x + (e.pos.x - core.pos.x) * rayEnd / d : e.pos.x;
      const losZ = d > 0.001 ? core.pos.z + (e.pos.z - core.pos.z) * rayEnd / d : e.pos.z;
      if (d > range || !losWide(core.pos.x, core.pos.z, losX, losZ, 0.35)) continue;
      const isMinion = !!e.isMinion;
      const isJungle = !!e.camp && !isMinion && !e.def?.structure;
      let score = -Infinity;
      if (isMinion) {
        // 补刀：血量落入一击区间优先
        const oneShot = core.stats.ad * (1 / Math.max(0.1, core.stats.as)) * 1.3;
        score = 100 + (e.hp <= oneShot ? 40 : 0) + (20 - d);
        if (t < 240) score += 60; // 农场优先到 240s
      } else if (isJungle) {
        // 前 240s 除打野位外一律先补兵，避免上单/ADC 被野区收益拐走、看起来像无脑打野。
        if (this.role !== 'JUNGLE' && t < 240) score = -Infinity;
        else score = 85 + (this.role === 'JUNGLE' ? 45 : 0) + (20 - d);
        if (this.role !== 'JUNGLE' && t >= 300) score = -Infinity;
      } else if (isTower) {
        if (t < 150) score = -Infinity;
        else score = 60 + (20 - d);
      }
      if (score > bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  playerTargetEligible(actor, { selfDefenseOnly = false, rangeLimit = 0 } = {}) {
    if (!this.canAttackPlayer() || !actor || actor === this.core || actor === this.avatar
      || actor.dead || actor.alive === false || actor.downed || actor.pendingDeath || actor.extracted || actor.removed
      || !this.isEnemyActor(actor)) return false;
    const core = this.core;
    const d = dist2(actor.pos.x, actor.pos.z, core.pos.x, core.pos.z);
    if (!losWide(core.pos.x, core.pos.z, actor.pos.x, actor.pos.z, 0.35) || (actor.stealthed && d > 6)) return false;
    if (d <= 8) return true;
    if (selfDefenseOnly) return false;
    // 主动进团需要队友同时能看到目标；2v2 使用稍宽的集结半径。
    const allyRange = this.raid.mode === 'duo' ? 20 : 18;
    const engageRange = Math.max(this.raid.mode === 'duo' ? 16 : 12, Number(rangeLimit) || 0);
    if (d > engageRange) return false;
    const allies = [this.raid.player, ...this.raid.remotes.values(), ...(this.raid.bots || []).map((b) => b.core)];
    return allies.some((mate) => {
      if (!mate || mate === this.core || mate === this.avatar || mate.dead || mate.downed || mate.pendingDeath || mate.extracted || mate.removed) return false;
      const tid = mate === this.raid.player
        ? this.raid.teamId
        : (mate.teamId ?? (mate.team === 'red' ? 1 : 0));
      return tid === this.teamId
        && dist2(mate.pos.x, mate.pos.z, actor.pos.x, actor.pos.z) <= allyRange
        && losWide(mate.pos.x, mate.pos.z, actor.pos.x, actor.pos.z, 0.35);
    });
  }

  findPlayerTarget({ selfDefenseOnly = false, rangeLimit = 18 } = {}) {
    const actors = [this.raid.player, ...this.raid.remotes.values()];
    let best = null, bd = Math.max(8, Number(rangeLimit) || 18);
    for (const actor of actors) {
      if (!this.playerTargetEligible(actor, { selfDefenseOnly, rangeLimit })) continue;
      const d = dist2(actor.pos.x, actor.pos.z, this.core.pos.x, this.core.pos.z);
      if (d < bd) { bd = d; best = actor; }
    }
    return best;
  }

  think() {
    const raid = this.raid;
    const core = this.core;
    if (this.dead) {
      this.state = raid.time >= this.respawnAt ? 'LANING' : 'DEAD';
      this.intent = { targetKind: null, target: null, pvp: false };
      return;
    }
    // 最后一分钟以撤离为最高优先级：不再因附近英雄或营地改变目的地，
    // 只保留 8m 内自卫，避免 Bot 在撤离阶段继续主动追击/清野。
    if (raid.timeLeft <= 60) {
      const foe = this.findPlayerTarget({ selfDefenseOnly: true });
      this.state = 'EXTRACT';
      this.intent = foe
        ? { targetKind: 'hero', target: foe, pvp: true }
        : { targetKind: null, target: null, pvp: false };
      return;
    }
    // 撤退：低血优先，0-120s 被玩家打到也会后撤而不是硬拼
    if (core.hp / core.maxHp < 0.3 || (core.hp / core.maxHp < 0.45 && this.findPlayerTarget())) {
      this.state = 'RETREAT';
      this.intent = { targetKind: null, target: null, pvp: false };
      return;
    }
    const foe = this.findPlayerTarget();
    if (foe) {
      this.state = 'TEAMFIGHT';
      this.intent = { targetKind: 'hero', target: foe, pvp: true };
      this.stats.pvpAttempts++;
      return;
    }
    // 农场/打野/推塔由评分给出；打野位优先营地
    const target = this.findWorldTarget();
    if (target) {
      const isJungle = !!target.camp && !target.isMinion && !target.def?.structure;
      this.intent = { targetKind: isJungle ? 'jungle' : (target.isMinion ? 'minion' : 'tower'), target, pvp: false };
      this.state = isJungle ? 'JUNGLING' : (target.isMinion ? 'LANING' : 'PUSH');
      return;
    }
    this.intent = { targetKind: null, target: null, pvp: false };
    this.state = raid.timeLeft <= 60 ? 'EXTRACT' : 'ROAM';
  }

  moveTo(x, z, dt) {
    const core = this.core;
    this.pathT -= dt;
    // 直线被墙挡住时必须走 A*：旧实现只做侧移，Bot 会在营地墙角/兵线拐角永久卡死。
    // 预算：每 Bot 最多 2 次/秒，目标位移 >6m 或卡住 1.2s 才重算。
    const goalMoved = !this.pathGoal || dist2(this.pathGoal.x, this.pathGoal.z, x, z) > 6;
    const direct = losWide(core.pos.x, core.pos.z, x, z, 1.2);
    if (direct) {
      this.path = null;
      this.pathGoal = null;
    } else if (!this.path || this.pathT <= 0 || goalMoved || this.stuckT > 1.2) {
      this.path = findPath(core.pos.x, core.pos.z, x, z) || [{ x, z }];
      this.pathGoal = { x, z };
      this.pathT = 0.5;
      this.stuckT = 0;
    }
    let tx = x, tz = z;
    if (this.path && this.path.length) {
      while (this.path.length && dist2(core.pos.x, core.pos.z, this.path[0].x, this.path[0].z) < 1.8) this.path.shift();
      if (this.path.length) { tx = this.path[0].x; tz = this.path[0].z; }
      // 最后一段恢复精确目标，避免在路径点半径内来回抖动
      if (losWide(core.pos.x, core.pos.z, x, z, 1.2)) this.path = null;
    }
    let dx = tx - core.pos.x, dz = tz - core.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.0) return !this.path || this.path.length === 0;
    dx /= d; dz /= d;
    const before = { x: core.pos.x, z: core.pos.z };
    const qSpeed = core.heroId === 'garen' && this.garenQExpiresAt > this.raid.time ? 1.35 : 1;
    const sp = (core.stats?.ms || 8) * (this.state === 'RETREAT' ? 1.15 : 1) * qSpeed;
    core.pos.x += dx * sp * dt;
    core.pos.z += dz * sp * dt;
    resolveCircle(core.pos, core.radius || 0.6);
    const moved = dist2(before.x, before.z, core.pos.x, core.pos.z);
    this.stuckT = moved < sp * dt * 0.25 ? this.stuckT + dt : 0;
    core.yaw = Math.atan2(dx, dz);
    return false;
  }

  attack(target, dt) {
    if (!target || this.atkTimer > 0 || this.pendingAction || this.core.getBuff('spin')) return;
    const core = this.core;
    const hero = core.hero;
    const range = (hero.base.range + (hero.attackType === 'melee' ? 2.4 : 8)) * (1 + core.augmentStats.attackRangePct);
    const d = dist2(target.pos.x, target.pos.z, core.pos.x, core.pos.z);
    if (d > range + (target.radius || 0.5)) return;
    const crit = Math.random() * 100 < core.stats.crit;
    const garenQ = core.heroId === 'garen' && this.garenQExpiresAt > this.raid.time;
    const ezMarkBonus = core.heroId === 'ezreal' ? this.consumeEzWMark(target) : 0;
    let ezEBonus = 0;
    if (core.heroId === 'ezreal' && core.getBuff('ezE')) {
      core.removeBuff('ezE');
      ezEBonus = 50 + .55 * core.stats.ad + .25 * core.stats.ap;
    }
    const ezEOverclock = ezEBonus > 0 && this.ezEOverclock;
    if (ezEBonus > 0) this.ezEOverclock = false;
    const baseDmg = (core.stats.ad + (garenQ ? 60 + 1.4 * core.stats.ad : 0)) * (crit ? 1.75 + (core.flags.critDmg || 0) : 1);
    const ezBonus = ezMarkBonus + ezEBonus;
    const dmg = baseDmg + ezBonus;
    if (target.camp?.def) this.campsVisited.add(target.camp.def.type);
    else if (target.defId) this.campsVisited.add(target.defId);
    this.atkTimer = 1 / Math.max(0.2, core.stats.as);
    core.atkAnim = 1;
    core.combatT = 0;
    // 只取瞄准点的"取数"，不调用角色侧技能/特效路径
    const jitter = (Math.random() - 0.5) * 2 * this.cfg.aimJitter;
    core.yaw = Math.atan2(target.pos.x - core.pos.x, target.pos.z - core.pos.z) + jitter;
    let dealt = 0;
    if (this.intent.pvp) {
      if (target === this.raid.player) {
        dealt = this.raid.damagePlayer(baseDmg, 'phys', core, {
          basic: true, skill: garenQ, skillKey: garenQ ? 'q' : undefined, garenQ, crit, weaponTier: this.raid.getAttackTier(core.equip),
          cc: garenQ ? { kind: 'silence', duration: 1.5 } : undefined,
          penPct: core.stats.pen || 0, mpenPct: core.stats.mpen || 0,
          bonusDamage: ezBonus, bonusType: 'magic',
        });
      } else if (this.raid.net) {
        dealt = this.raid.damageTarget(target, baseDmg, 'phys', core, {
          basic: true, skill: garenQ, skillKey: garenQ ? 'q' : undefined, garenQ, crit,
          cc: garenQ ? { kind: 'silence', duration: 1.5 } : undefined,
          bonusDamage: ezBonus, bonusType: 'magic',
        });
      }
      this.stats.playerDamage += dmg;
      this.stats.playerHits++;
    } else {
      dealt = this.raid.damageEnemy(target, baseDmg, 'phys', { actor: core, basic: true, skill: garenQ, skillKey: garenQ ? 'q' : undefined, garenQ, crit, silent: true, noProc: true });
      if (dealt > 0 && ezBonus > 0 && target.alive) this.raid.damageEnemy(target, ezBonus, 'magic', { actor: core, skill: true, skillKey: ezEBonus > 0 ? 'e' : 'w', noProc: true, silent: true });
      if (garenQ && dealt > 0) this.raid.applyCC(target, 'silence', 1.5);
    }
    if (dealt > 0 && ezEBonus > 0 && ezEOverclock && (target.def?.hero || this.isPlayerActor(target))) {
      core.cd.e = Math.max(0, core.cd.e - core.cdMax.e * .25);
      this.raid.fx.text(target.pos.x, (target.height || 1) + .7, target.pos.z, '奥术回航', 'buff');
    }
    if (garenQ) {
      this.garenQExpiresAt = 0;
      this.raid.fx.skillImpact(target.pos.x, target.height || 1, target.pos.z, 0xffe27a, 1.05);
    }
    playChampionAttackMotion(this.avatar.model, core.heroId, this.atkSeq++, this.atkTimer);
    this.puppet.applySnap([core.pos.x, core.pos.z, core.yaw, core.hp, 1, 1]);
  }

  qRange(target) {
    if (this.core.heroId === 'ezreal') return 44;
    if (this.core.heroId === 'lux') return 38;
    if (this.core.heroId === 'leona') return 4.4;
    const hero = this.core.hero;
    return (hero.base.range + (hero.attackType === 'melee' ? 2.4 : 8))
      * (1 + this.core.augmentStats.attackRangePct) + (target?.radius || 0.5);
  }

  validQTarget(target, range) {
    if (!target || target.dead || target.alive === false || target.downed || target.pendingDeath || target.extracted || target.removed) return false;
    const isPlayer = target === this.raid.player || target.isRemote || target.isRemotePlayer || target.isBot || target.isPlayer;
    if (isPlayer) {
      if (!this.isEnemyActor(target) || !this.canAttackPlayer()) return false;
      if (this.state === 'EXTRACT' || this.state === 'RETREAT') {
        if (dist2(target.pos.x, target.pos.z, this.core.pos.x, this.core.pos.z) > 8) return false;
        if (this.findPlayerTarget({ selfDefenseOnly: true }) !== target) return false;
      } else if (this.findPlayerTarget() !== target) return false;
    } else if (this.state === 'EXTRACT' || this.state === 'RETREAT'
      || !this.raid.enemies.includes(target) || this.raid.friendlyTo(target,this.core) || target.def?.structure) return false;
    const d = dist2(target.pos.x, target.pos.z, this.core.pos.x, this.core.pos.z);
    return d <= range && losWide(this.core.pos.x, this.core.pos.z, target.pos.x, target.pos.z, 0.35);
  }

  validRTarget(target, range) {
    if (!target || target.dead || target.alive === false || target.downed || target.pendingDeath || target.extracted || target.removed) return false;
    const d = dist2(target.pos.x, target.pos.z, this.core.pos.x, this.core.pos.z);
    if (d > range || !losWide(this.core.pos.x, this.core.pos.z, target.pos.x, target.pos.z, 0.35)) return false;
    if (this.isPlayerActor(target)) {
      if (this.state === 'RETREAT' || this.state === 'EXTRACT') return d <= 8 && this.playerTargetEligible(target, { selfDefenseOnly: true });
      return this.playerTargetEligible(target, { rangeLimit: range });
    }
    return this.raid.enemies.includes(target) && !this.raid.friendlyTo(target,this.core) && !target.def?.structure;
  }

  canGarenExecute(target) {
    if (!target || (!target.def?.hero && !target.def?.boss && !target.def?.elite && !this.isPlayerActor(target))) return false;
    const maxHp = Math.max(1, target.maxHp || target.hp || 1);
    const missing = Math.max(0, maxHp - target.hp);
    const executeDamage = (200 + .3 * missing) * (target.def?.boss ? .5 : 1);
    return target.hp <= executeDamage * 1.08;
  }

  tryCastW(target) {
    const raid = this.raid, core = this.core, heroId = core.heroId;
    if (!['ezreal', 'lux', 'garen', 'leona'].includes(heroId)) return false;
    if (!raid.isHost || raid.state !== 'playing' || this.dead || this.pendingAction || this.skillMotion || core.getBuff('spin') || this.skillActionLock > 0
      || core.stun > 0 || core.silence > 0 || core.cd.w > 0) return false;
    const skill = core.hero.skills.w;
    if (!skill || core.mp < skill.cost) return false;
    const wRange = heroId === 'ezreal' ? 40 : 8;
    const enemy = this.validQTarget(target, wRange);
    if (!enemy) return false;
    const isPlayer = target === raid.player || target.isRemote || target.isRemotePlayer || target.isBot || target.isPlayer;
    if (heroId === 'ezreal') {
      // W is an offensive setup, so only spend it when Q is ready and can follow
      // against the same live target after the cast/bolt travel window.
      if (core.cd.q > 0 || core.mp < skill.cost + core.hero.skills.q.cost) return false;
      if (!isPlayer && !target.def?.boss && !target.def?.elite) return false;
      if (this.ezWMark?.target === target && this.ezWMark.until > raid.time) return false;
    } else {
      // Defensive shields are reactive; do not fire them simply because they are ready.
      const hpRatio = core.hp / Math.max(1, core.maxHp);
      const threshold = heroId === 'garen' ? .78 : heroId === 'leona' ? .76 : .66;
      const recentHeroPressure = raid.time - this.lastEnemyHeroHitAt <= 4;
      const heroTarget = isPlayer || !!target.def?.hero;
      if (hpRatio > threshold || !heroTarget || (!this.intent.pvp && !recentHeroPressure)) return false;
    }

    core.mp -= skill.cost;
    core.cd.w = skill.cd * core.cdMult;
    core.cdMax.w = core.cd.w;
    core.combatT = 0;
    core.revealT = 1.3;
    this.skillActionLock = 1.2;
    const seq = ++this.skillSeq;
    const motion = playChampionSkillMotion(this.avatar.model, heroId, 'w', seq);
    this.lastSkill = { seq, key: 'w' };
    this.avatar.skillSeq = seq;
    const color = core.hero.accent || core.hero.color || 0x83eaff;
    const style = heroId === 'ezreal' ? 'ranged' : heroId === 'lux' ? 'arcane' : 'melee';
    sfx.skill(heroId === 'ezreal' ? 'cast' : 'shield');
    raid.fx.castStart(core.pos.x, Math.max(.6, (this.avatar.model.height || 2) * .66), core.pos.z, core.yaw, color, style, heroId, 'w');
    const cast = { seq, target, key: 'w' };
    this.pendingAction = cast;
    const release = () => {
      if (this.pendingAction !== cast) return;
      this.pendingAction = null;
      if (raid.state !== 'playing' || this.dead || core.dead || cast.interrupted || core.stun > 0 || core.silence > 0
        || !this.validQTarget(target, wRange)) {
        this.cancelledSkillSeq = seq;
        cancelChampionSkillMotion(this.avatar.model, seq);
        return;
      }
      const yaw = Math.atan2(target.pos.x - core.pos.x, target.pos.z - core.pos.z);
      core.yaw = yaw;
      const colorHeight = Math.max(.8, (this.avatar.model.height || 2) * .56);
      const muzzleX = core.pos.x + Math.sin(yaw) * .82;
      const muzzleZ = core.pos.z + Math.cos(yaw) * .82;
      raid.fx.castRelease(muzzleX, colorHeight, muzzleZ, yaw, color, style, heroId, 'w');
      if (heroId === 'ezreal') {
        const shot = { x: target.pos.x, z: target.pos.z };
        const flight = Math.hypot(shot.x - muzzleX, shot.z - muzzleZ) / 60;
        raid.fx.beam(muzzleX, colorHeight, muzzleZ, shot.x, Math.max(.6, (target.height || target.model?.height || 1) * .52), shot.z, .36, .13, 0xffc23a);
        const segs = Math.min(6, Math.max(2, Math.ceil(flight * 8)));
        for (let i = 1; i <= segs; i++) this.delay(flight * i / segs, () => {
          if (raid.state !== 'playing') return;
          const t = i / segs;
          raid.fx.castSprite(muzzleX + (shot.x - muzzleX) * t, 1.1, muzzleZ + (shot.z - muzzleZ) * t, yaw, 0xffc23a, 'magic_03', .72, .12, .02);
        });
        this.delay(flight, () => {
          if (raid.state !== 'playing' || !this.validQTarget(target, 40)
            || Math.hypot(target.pos.x - shot.x, target.pos.z - shot.z) > (target.radius || .6) + .65) return;
          raid.fx.skillImpact(shot.x, Math.max(.6, (target.height || 1) * .5), shot.z, 0xffc23a, 1.05);
          const baseDamage = 30 + .2 * core.stats.ap;
          const hitOpts = { skill: true, skillKey: 'w', weaponTier: raid.getAttackTier(core.equip), penPct: core.stats.pen || 0, mpenPct: core.stats.mpen || 0 };
          let dealt = 0;
          const isRemoteHuman = target.isRemote && !target.isBot;
          const mark = { target, armedAt: raid.time + .3, until: raid.time + 4, damage: 70 + .45 * core.stats.ap };
          if (isRemoteHuman && raid.net) {
            // Remote-player damage is only an estimate until the victim applies
            // spell-shield/invulnerability gates. Create the mark only after its ack.
            const hitId = ++raid.botHitConfirmSeq;
            this.pendingEzWMarks.set(hitId, { target, mark, hitAt: raid.time, expiresAt: raid.time + 3.5, damage: baseDamage });
            raid.damageTarget(target, baseDamage, 'magic', core, { ...hitOpts, botHitId: hitId });
          } else {
            if (target === raid.player) dealt = raid.damagePlayer(baseDamage, 'magic', core, hitOpts);
            else if (target.isRemote || target.isRemotePlayer || target.isBot || target.isPlayer) dealt = raid.damageTarget(target, baseDamage, 'magic', core, hitOpts);
            else dealt = raid.damageEnemy(target, baseDamage, 'magic', { ...hitOpts, actor: core });
            if (dealt > 0) {
              if (this.intent.pvp) { this.stats.playerDamage += baseDamage; this.stats.playerHits++; }
              this.setEzWMark(mark);
            }
          }
        });
      } else {
        if (heroId === 'garen') {
          core.addBuff('garenW', 3);
          core.recalc();
        } else {
          const shield = heroId === 'lux' ? 100 + .6 * core.stats.ap : 150 + .4 * core.stats.ap;
          core.shield += shield;
          core.shieldT = Math.max(core.shieldT || 0, heroId === 'lux' ? 3 : 4);
        }
        const radius = heroId === 'garen' ? 3.5 : heroId === 'leona' ? 4.2 : 3.2;
        raid.fx.ring(core.pos.x, core.pos.z, .45, radius, .48, color);
        raid.fx.flash(core.pos.x, Math.max(.8, (this.avatar.model.height || 2) * .55), core.pos.z, 1.7, .22, color, .45);
      }
      this.syncVisual(false);
    };
    if (motion.release > 0) this.delay(motion.release, release);
    else release();
    return true;
  }

  consumeEzWMark(target) {
    const mark = this.ezWMark, raid = this.raid;
    if (!mark || mark.target !== target || mark.until <= raid.time || mark.armedAt > raid.time || !target || target.alive === false || target.dead) return 0;
    this.ezWMark = null;
    raid.fx.text(target.pos.x, (target.height || 1) + .8, target.pos.z, '引爆!', 'buff');
    raid.fx.ring(target.pos.x, target.pos.z, .5, 3.5, .3, 0xffc23a);
    return mark.damage;
  }

  setEzWMark(mark) {
    if (!mark?.target || mark.target.alive === false || mark.target.dead) return false;
    this.ezWMark = mark;
    const target = mark.target;
    this.raid.fx.text(target.pos.x, (target.height || 1) + .5, target.pos.z, '标记', 'buff');
    return true;
  }

  confirmEzWHit(hitId, senderId, accepted) {
    const pending = this.pendingEzWMarks.get(hitId);
    if (!pending) return false;
    this.pendingEzWMarks.delete(hitId);
    const target = pending.target;
    const currentTarget = target === this.raid.player ? this.raid.player : this.raid.remotes.get(senderId);
    // The damage ACK confirms the projectile already hit. Don't re-run the
    // Bot's current target/LOS selection here: it may have moved or changed
    // intent while the ACK was in flight. Only reject stale/invalid actors.
    if (target.id !== senderId || currentTarget !== target || !accepted || this.raid.time > pending.expiresAt
      || this.raid.state !== 'playing' || this.dead || this.core.dead || target.dead || target.downed
      || target.pendingDeath || target.extracted || target.removed || target.hp <= 0) return false;
    if (!this.withFxSource(() => this.setEzWMark({ ...pending.mark, armedAt: this.raid.time + .3, until: this.raid.time + 4 }))) return false;
    if (this.intent.pvp) { this.stats.playerDamage += pending.damage; this.stats.playerHits++; }
    return true;
  }

  isPlayerActor(target) {
    return target === this.raid.player || !!(target?.isRemote || target?.isRemotePlayer || target?.isBot || target?.isPlayer);
  }

  withFxSource(fn) {
    const fx = this.raid.fx;
    const previous = fx.botSource;
    fx.botSource = this;
    try { return fn(); }
    finally { fx.botSource = previous; }
  }

  delay(seconds, fn) {
    this.raid.delay(seconds, () => this.withFxSource(fn));
  }

  damageSkillTarget(target, amount, type, skillKey, cc = null, extra = {}) {
    const raid = this.raid, core = this.core;
    if (!target || target.dead || target.alive === false || target.downed || target.pendingDeath || target.extracted || target.removed) return 0;
    const opts = {
      skill: true, skillKey, weaponTier: raid.getAttackTier(core.equip),
      penPct: core.stats.pen || 0, mpenPct: core.stats.mpen || 0,
      ...extra,
    };
    if (cc) opts.cc = cc;
    const playerActor = this.isPlayerActor(target);
    const dealt = target === raid.player
      ? raid.damagePlayer(amount, type, core, opts)
      : playerActor
        ? raid.damageTarget(target, amount, type, core, opts)
        : raid.damageEnemy(target, amount, type, { ...opts, actor: core });
    if (dealt > 0 && playerActor && this.intent.pvp) {
      this.stats.playerDamage += dealt;
      this.stats.playerHits++;
    }
    if (dealt > 0 && playerActor && target.isBot && target.bot && cc) target.bot.core.cc(cc.duration, cc.kind);
    if (dealt > 0 && !playerActor) {
      if (cc) raid.applyCC(target, cc.kind, cc.duration);
    }
    return dealt;
  }

  skillTargetsInRadius(x, z, radius, { rangeLimit = 0 } = {}) {
    const raid = this.raid;
    const candidates = new Set();
    for (const target of raid.enemiesInRadius(x, z, radius)) {
      if (target.isRemotePlayer && !target.isBot) {
        const actor = raid.remotes.get(target.remoteId);
        if (actor) candidates.add(actor);
        continue;
      }
      candidates.add(target);
    }
    candidates.add(raid.player);
    for (const actor of raid.remotes.values()) candidates.add(actor);
    return [...candidates].filter((target) => {
      if (!target || target.dead || target.alive === false || target.downed || target.pendingDeath
        || target.extracted || target.removed || raid.friendlyTo(target,this.core)) return false;
      if (this.isPlayerActor(target)) {
        if (!this.playerTargetEligible(target, { selfDefenseOnly: this.state === 'RETREAT' || this.state === 'EXTRACT', rangeLimit })) return false;
      }
      return dist2(x, z, target.pos.x, target.pos.z) <= radius + (target.radius || 0.5);
    });
  }

  skillTargetsAlongLine(x, z, dx, dz, length, width, { rangeLimit = 0 } = {}) {
    const raid = this.raid;
    const candidates = new Set();
    for (const target of raid.enemies) {
      if (target.isRemotePlayer && !target.isBot) {
        const actor = raid.remotes.get(target.remoteId);
        if (actor) candidates.add(actor);
      } else candidates.add(target);
    }
    candidates.add(raid.player);
    for (const actor of raid.remotes.values()) candidates.add(actor);
    return [...candidates].filter((target) => {
      if (!target || target.dead || target.alive === false || target.downed || target.pendingDeath
        || target.extracted || target.removed || raid.friendlyTo(target,this.core)) return false;
      if (this.isPlayerActor(target)) {
        if (!this.playerTargetEligible(target, { selfDefenseOnly: this.state === 'RETREAT' || this.state === 'EXTRACT', rangeLimit })) return false;
      } else if (!raid.enemies.includes(target) || !losWide(this.core.pos.x, this.core.pos.z, target.pos.x, target.pos.z, 0.25)) return false;
      const rx = target.pos.x - x, rz = target.pos.z - z;
      const along = rx * dx + rz * dz;
      if (along < 0 || along > length) return false;
      const px = x + dx * along, pz = z + dz * along;
      return Math.hypot(target.pos.x - px, target.pos.z - pz) <= width + (target.radius || 0.5);
    });
  }

  beginSkillDash(x, z, duration, onComplete) {
    const core = this.core;
    const startX = core.pos.x, startZ = core.pos.z;
    const dx = x - startX, dz = z - startZ;
    const length = Math.hypot(dx, dz);
    if (length < 0.65) return false;
    const safe = { x: startX, z: startZ };
    const steps = Math.ceil(length / 0.3);
    for (let i = 1; i <= steps; i++) {
      const step = Math.min(length, (length * i) / steps);
      const next = { x: startX + dx / length * step, z: startZ + dz / length * step };
      resolveCircle(next, core.radius || 0.6);
      resolveObstacles(next, core.radius || 0.6);
      if (dist2(safe.x, safe.z, next.x, next.z) < Math.max(0.08, length / steps * 0.28)) break;
      safe.x = next.x;
      safe.z = next.z;
    }
    const actual = dist2(startX, startZ, safe.x, safe.z);
    if (actual < 0.65) return false;
    this.skillMotion = { startX, startZ, x: safe.x, z: safe.z, elapsed: 0, duration, onComplete };
    core.yaw = Math.atan2(safe.x - startX, safe.z - startZ);
    return true;
  }

  tryCastE(target) {
    const raid = this.raid, core = this.core, heroId = core.heroId;
    if (!['ezreal', 'lux', 'garen', 'leona'].includes(heroId)) return false;
    if (!raid.isHost || raid.state !== 'playing' || this.dead || this.pendingAction || this.skillMotion || core.getBuff('spin')
      || this.skillActionLock > 0 || core.stun > 0 || core.silence > 0 || core.cd.e > 0) return false;
    const skill = core.hero.skills.e;
    if (!skill || core.mp < skill.cost) return false;
    const range = heroId === 'ezreal' ? 25 : heroId === 'lux' ? 26 : heroId === 'leona' ? 16 : 6.2;
    if (!this.validQTarget(target, range)) return false;
    const d = dist2(target.pos.x, target.pos.z, core.pos.x, core.pos.z);
    const hpRatio = core.hp / Math.max(1, core.maxHp);
    const retreatE = this.state === 'RETREAT' || this.state === 'EXTRACT' || hpRatio < 0.42;
    if (heroId === 'ezreal' && (retreatE ? (d < 1.5 || d > 8) : (d < 2 || d > 11))) return false;
    if (heroId === 'lux' && d > 22) return false;
    if (heroId === 'garen' && (d > 5.8 || target.isRemotePlayer && d > 4.5)) return false;
    if (heroId === 'leona' && (d < 4.3 || d > 11)) return false;
    if ((this.state === 'RETREAT' || this.state === 'EXTRACT') && (d > 8 || heroId !== 'ezreal')) return false;

    core.mp -= skill.cost;
    core.cd.e = skill.cd * core.cdMult;
    core.cdMax.e = core.cd.e;
    core.combatT = 0;
    core.revealT = 1.3;
    this.skillActionLock = heroId === 'lux' ? 1.0 : 0.65;
    const seq = ++this.skillSeq;
    const motion = playChampionSkillMotion(this.avatar.model, heroId, 'e', seq);
    this.lastSkill = { seq, key: 'e' };
    this.avatar.skillSeq = seq;
    const castColor = core.hero.accent || core.hero.color || 0x83eaff;
    const style = heroId === 'lux' ? 'arcane' : heroId === 'ezreal' ? 'ranged' : 'melee';
    sfx.skill(heroId === 'garen' ? 'spin' : heroId === 'ezreal' || heroId === 'leona' ? 'dash' : 'cast');
    raid.fx.castStart(core.pos.x, Math.max(.6, (this.avatar.model.height || 2) * .66), core.pos.z, core.yaw, castColor, style, heroId, 'e');
    const cast = { seq, target, key: 'e' };
    this.pendingAction = cast;
    const release = () => {
      if (this.pendingAction !== cast) return;
      this.pendingAction = null;
      if (raid.state !== 'playing' || this.dead || core.dead || cast.interrupted || core.stun > 0 || core.silence > 0
        || !this.validQTarget(target, heroId === 'leona' ? 11 : range)
        || heroId === 'leona' && dist2(target.pos.x, target.pos.z, core.pos.x, core.pos.z) < 4.3) {
        this.cancelledSkillSeq = seq;
        cancelChampionSkillMotion(this.avatar.model, seq);
        return;
      }
      const sx = core.pos.x, sz = core.pos.z;
      const tx = target.pos.x, tz = target.pos.z;
      const yaw = Math.atan2(tx - sx, tz - sz);
      const releaseDistance = dist2(tx, tz, sx, sz);
      core.yaw = yaw;
      raid.fx.castRelease(sx, Math.max(.8, (this.avatar.model.height || 2) * .56), sz, yaw, castColor, style, heroId, 'e');
      if (heroId === 'ezreal') {
        const escape = this.state === 'RETREAT' || this.state === 'EXTRACT' || core.hp / Math.max(1, core.maxHp) < 0.42;
        const angle = escape ? yaw + Math.PI : yaw + (this.id % 2 ? Math.PI / 2 : -Math.PI / 2);
        const len = escape ? 8 : Math.min(6.5, Math.max(4, releaseDistance * .55));
        const dest = { x: sx + Math.sin(angle) * len, z: sz + Math.cos(angle) * len };
        resolveCircle(dest, core.radius || 0.6);
        resolveObstacles(dest, core.radius || 0.6);
        if (dist2(sx, sz, dest.x, dest.z) < 2.5) return;
        core.pos.x = dest.x;
        core.pos.z = dest.z;
        core.yaw = yaw;
        core.addBuff('ezE', 4);
        this.ezEOverclock = core.augments.includes('ez_e_overclock');
        raid.fx.beam(sx, .8, sz, dest.x, .8, dest.z, .65, .32, 0x79e8ff);
        raid.fx.flash(sx, 1, sz, 2.1, .22, 0x79e8ff, .58);
        raid.fx.named('lightning/plasma-ball', dest.x, .8, dest.z, { fit: 2.2, color: 0x79e8ff, life: .34 });
      } else if (heroId === 'lux') {
        const x = tx, z = tz;
        const radius = core.augments.includes('lux_e_supernova') ? 6.75 : 5;
        raid.fx.telegraphCircle(x, z, radius, .62, 0xffe27a);
        this.delay(.62, () => {
          if (raid.state !== 'playing' || this.dead) return;
          raid.fx.flash(x, 1, z, radius * 1.04, .36, 0xfff2a8, .7);
          raid.fx.ring(x, z, 1, radius * 1.1, .38, 0xfff2a8);
          raid.fx.skillImpact(x, .8, z, 0xfff2a8, 2);
          raid.fx.named('holy/sunburst', x, .9, z, { fit: radius * 1.35, color: 0xfff2a8, life: .5 });
          sfx.explode();
          for (const enemy of this.skillTargetsInRadius(x, z, radius)) {
            this.damageSkillTarget(enemy, 130 + .8 * core.stats.ap, 'magic', 'e', null, { slow: { amount: .35, duration: 2 } });
          }
          if (core.augments.includes('lux_e_supernova')) this.delay(.16, () => {
            if (raid.state !== 'playing' || this.dead) return;
            raid.fx.flash(x, .8, z, 2.2, .28, 0xfff6c2, .55);
            for (const enemy of this.skillTargetsInRadius(x, z, 2.2)) this.damageSkillTarget(enemy, 35 + .2 * core.stats.ap, 'magic', 'e');
          });
        });
      } else if (heroId === 'garen') {
        const duration = core.augments.includes('garen_e_tempest') ? 4 : 3;
        core.addBuff('spin', duration);
        this.spinTick = 0;
        this.spinAngle = core.yaw;
        raid.fx.ring(sx, sz, .5, core.augments.includes('garen_e_tempest') ? 6 : 5.6, .38, 0x9ec5ff);
        raid.fx.named('nature/tornado', sx, .85, sz, { fit: 4.8, color: 0x9ec5ff, life: duration });
      } else if (heroId === 'leona') {
        const ux = (tx - sx) / Math.max(.01, releaseDistance), uz = (tz - sz) / Math.max(.01, releaseDistance);
        const travel = Math.min(7, Math.max(0, releaseDistance - 2.6));
        const destX = sx + ux * travel, destZ = sz + uz * travel;
        raid.fx.beam(sx, .65, sz, destX, .65, destZ, .68, .34, 0x43d8c6);
        const started = this.beginSkillDash(destX, destZ, .24, () => {
          if (raid.state !== 'playing' || this.dead || !this.validQTarget(target, 4.5)) return;
          raid.fx.flash(core.pos.x, .95, core.pos.z, 2.8, .3, 0xffd35d, .62);
          raid.fx.skillImpact(core.pos.x, .9, core.pos.z, 0xffd35d, 1.65);
          raid.fx.arc(sx, sz, yaw, 7, 1.1, .22, 0x43d8c6);
          for (const enemy of this.skillTargetsInRadius(core.pos.x, core.pos.z, 4)) {
            this.damageSkillTarget(enemy, 70 + .4 * core.stats.ap + .25 * core.stats.ad, 'magic', 'e', { kind: 'root', duration: enemy.def?.boss ? .5 : 1 });
          }
        });
        if (!started) {
          this.cancelledSkillSeq = seq;
          cancelChampionSkillMotion(this.avatar.model, seq);
        }
      }
      this.syncVisual(false);
    };
    if (motion.release > 0) this.delay(motion.release, release);
    else release();
    return true;
  }

  tryCastR(target) {
    const raid = this.raid, core = this.core, heroId = core.heroId;
    if (!['ezreal', 'lux', 'garen', 'leona'].includes(heroId)) return false;
    if (!raid.isHost || raid.state !== 'playing' || this.dead || this.pendingAction || this.skillMotion
      || core.getBuff('spin') || this.skillActionLock > 0 || core.stun > 0 || core.silence > 0 || core.cd.r > 0 || core.level < 6
      || this.state === 'RETREAT' || this.state === 'EXTRACT') return false;
    const skill = core.hero.skills.r;
    if (!skill || core.mp < skill.cost) return false;
    const range = heroId === 'ezreal' ? 70 : heroId === 'lux' ? 58 : heroId === 'leona' ? 24 : 8.5;
    if (!this.validRTarget(target, range)) return false;
    const d = dist2(target.pos.x, target.pos.z, core.pos.x, core.pos.z);
    const isPlayer = this.isPlayerActor(target);
    if (heroId === 'garen') {
      if (!this.canGarenExecute(target)) return false;
    } else if (!isPlayer && !target.def?.boss && !target.def?.elite) return false;
    if (heroId === 'ezreal' && isPlayer) {
      const dx = (target.pos.x - core.pos.x) / Math.max(.01, d);
      const dz = (target.pos.z - core.pos.z) / Math.max(.01, d);
      const lineLength = Math.min(range, raid.rayWall(core.pos.x, core.pos.z, dx, dz, range));
      const linePlayers = this.skillTargetsAlongLine(core.pos.x, core.pos.z, dx, dz, lineLength, 2.3, { rangeLimit: range })
        .filter((candidate) => this.isPlayerActor(candidate));
      const hpRatio = target.hp / Math.max(1, target.maxHp || target.hp || 1);
      if (hpRatio > .4 && linePlayers.length < 2) return false;
    } else if (heroId === 'ezreal' && target.hp / Math.max(1, target.maxHp || target.hp || 1) > .4) {
      // Farm bosses/elites are valid R targets only while low; the multi-hero
      // lane condition is reserved for visible PvP targets.
      return false;
    }

    core.mp -= skill.cost;
    core.cd.r = skill.cd * core.cdMult;
    core.cdMax.r = core.cd.r;
    core.combatT = 0;
    core.revealT = 1.8;
    this.skillActionLock = heroId === 'lux' ? 1.85 : heroId === 'ezreal' ? 1.55 : .85;
    const seq = ++this.skillSeq;
    const motion = playChampionSkillMotion(this.avatar.model, heroId, 'r', seq);
    this.lastSkill = { seq, key: 'r' };
    this.avatar.skillSeq = seq;
    const color = core.hero.accent || core.hero.color || 0xffd66d;
    const style = heroId === 'lux' ? 'arcane' : heroId === 'ezreal' ? 'ranged' : 'melee';
    sfx.skill('cast');
    raid.fx.castStart(core.pos.x, Math.max(.7, (this.avatar.model.height || 2) * .66), core.pos.z, core.yaw, color, style, heroId, 'r');
    const cast = { seq, target, key: 'r' };
    this.pendingAction = cast;
    const release = () => {
      if (this.pendingAction !== cast) return;
      this.pendingAction = null;
      if (raid.state !== 'playing' || this.dead || core.dead || cast.interrupted || core.stun > 0 || core.silence > 0
        || !this.validRTarget(target, range) || heroId === 'garen' && !this.canGarenExecute(target)) {
        this.cancelledSkillSeq = seq;
        cancelChampionSkillMotion(this.avatar.model, seq);
        return;
      }
      const sx = core.pos.x, sz = core.pos.z;
      const tx = target.pos.x, tz = target.pos.z;
      const yaw = Math.atan2(tx - sx, tz - sz);
      const releaseDistance = dist2(tx, tz, sx, sz);
      core.yaw = yaw;
      raid.fx.castRelease(sx, Math.max(.8, (this.avatar.model.height || 2) * .56), sz, yaw, color, style, heroId, 'r');
      if (heroId === 'ezreal') {
        const flat = Math.max(.01, releaseDistance);
        const dx = (tx - sx) / flat, dz = (tz - sz) / flat;
        const length = Math.min(range, raid.rayWall(sx, sz, dx, dz, range));
        const endX = sx + dx * length, endZ = sz + dz * length;
        raid.fx.beam(sx, 1.1, sz, endX, 1.1, endZ, .24, .18, 0xffe27a);
        raid.fx.castSprite(sx, 1.1, sz, yaw, 0xffe27a, 'muzzle_02', 1.2, .24, .04);
        raid.fx.named('lightning/plasma-ball', sx, 1.1, sz, { fit: 2.7, color: 0xffe27a, life: .48 });
        // The warning line gives players time to sidestep; the fired barrage
        // then pierces eligible targets along that fixed, wall-clipped path.
        this.channelingRSeq = seq;
        this.channelingRInterrupted = false;
        this.delay(.42, () => {
          const interrupted = this.channelingRSeq === seq && this.channelingRInterrupted;
          if (this.channelingRSeq === seq) {
            this.channelingRSeq = null;
            this.channelingRInterrupted = false;
          }
          if (raid.state !== 'playing' || this.dead || interrupted || core.stun > 0 || core.silence > 0 || !this.validRTarget(target, range)) {
            this.cancelledSkillSeq = seq;
            cancelChampionSkillMotion(this.avatar.model, seq);
            return;
          }
          raid.fx.beam(sx, 1.1, sz, endX, 1.1, endZ, 1.05, .42, 0xffe27a);
          raid.shake(.4);
          const flight = length / 55;
          const segments = Math.min(10, Math.max(2, Math.ceil(length / 8)));
          for (let i = 1; i <= segments; i++) this.delay(flight * i / segments, () => {
            if (raid.state !== 'playing') return;
            const t = i / segments;
            raid.fx.castSprite(sx + dx * length * t, 1.05, sz + dz * length * t, yaw, 0xffe27a, 'muzzle_02', .9, .14, .02);
          });
          this.delay(flight, () => {
            if (raid.state !== 'playing' || this.dead) return;
            const hits = this.skillTargetsAlongLine(sx, sz, dx, dz, length, 2.3, { rangeLimit: range });
            for (const enemy of hits) {
              raid.fx.skillImpact(enemy.pos.x, Math.max(.6, (enemy.height || 1) * .5), enemy.pos.z, 0xffe27a, 1.55);
              this.damageSkillTarget(enemy, 350 + .9 * core.stats.ad + .6 * core.stats.ap, 'magic', 'r');
            }
            if (hits.length) sfx.explode();
          });
        });
      } else if (heroId === 'lux') {
        const flat = Math.max(.01, releaseDistance);
        const dx = (tx - sx) / flat, dz = (tz - sz) / flat;
        const length = Math.min(55, raid.rayWall(sx, sz, dx, dz, 55));
        const endX = sx + dx * length, endZ = sz + dz * length;
        raid.fx.beam(sx, 1.25, sz, endX, 1.25, endZ, .2, .16, 0xfff6c2);
        raid.fx.named('arcane/magic-circle-cast', sx, .8, sz, { fit: 2.4, color: 0xfff6c2, life: .58 });
        // A thin warning lane precedes the full laser. Targets can move off it
        // or interrupt Lux before the wide beam and damage resolve.
        this.channelingRSeq = seq;
        this.channelingRInterrupted = false;
        this.delay(.55, () => {
          const interrupted = this.channelingRSeq === seq && this.channelingRInterrupted;
          if (this.channelingRSeq === seq) {
            this.channelingRSeq = null;
            this.channelingRInterrupted = false;
          }
          if (raid.state !== 'playing' || this.dead || interrupted || core.stun > 0 || core.silence > 0 || !this.validRTarget(target, range)) {
            this.cancelledSkillSeq = seq;
            cancelChampionSkillMotion(this.avatar.model, seq);
            return;
          }
          raid.fx.beam(sx, 1.25, sz, endX, 1.25, endZ, 1.65, .6, 0xfff6c2);
          raid.fx.beam(sx, 1.25, sz, endX, 1.25, endZ, .62, .8, 0xffffff);
          raid.fx.named('holy/sunburst', endX, 1.2, endZ, { fit: 5.5, color: 0xfff6c2, life: .6 });
          raid.shake(.58);
          for (const enemy of this.skillTargetsAlongLine(sx, sz, dx, dz, length, 2.6, { rangeLimit: range })) {
            this.damageSkillTarget(enemy, 300 + 1.1 * core.stats.ap, 'magic', 'r');
          }
          sfx.explode();
        });
      } else if (heroId === 'garen') {
        const missing = Math.max(0, (target.maxHp || target.hp) - target.hp);
        const damage = (200 + .3 * missing) * (target.def?.boss ? .5 : 1);
        raid.fx.divineStrike(tx, tz, 0xffe27a, 1.3);
        raid.fx.ring(tx, tz, 1, 5.2, .85, 0xffe27a, .9);
        raid.fx.ring(tx, tz, 1, 7, .5, 0xffe27a);
        raid.fx.skillImpact(tx, Math.max(.7, (target.height || 1) * .48), tz, 0xffe27a, 2.6);
        raid.shake(.62);
        this.damageSkillTarget(target, damage, 'true', 'r');
      } else {
        const radius = 7;
        raid.fx.telegraphCircle(tx, tz, radius, .7, 0xffd35d);
        raid.fx.named('holy/sunburst', tx, 1.2, tz, { fit: 8, color: 0xffd35d, life: .72 });
        this.delay(.7, () => {
          if (raid.state !== 'playing' || this.dead) return;
          raid.fx.flash(tx, 1, tz, radius * 1.12, .4, 0xffe58b, .72);
          raid.fx.skillImpact(tx, .8, tz, 0xffd35d, 2.35);
          raid.fx.named('explosions/big-explosion', tx, 1.2, tz, { fit: 9, color: 0xffd35d, life: .65 });
          for (const enemy of this.skillTargetsInRadius(tx, tz, radius, { rangeLimit: range })) {
            this.damageSkillTarget(enemy, 180 + .5 * core.stats.ap + .45 * core.stats.ad, 'magic', 'r', { kind: 'stun', duration: enemy.def?.boss ? .8 : 1.7 });
          }
          raid.shake(.45);
          sfx.explode();
        });
      }
      this.syncVisual(false);
    };
    if (motion.release > 0) this.delay(motion.release, release);
    else release();
    return true;
  }

  tryCastQ(target) {
    const raid = this.raid, core = this.core, heroId = core.heroId;
    if (!['ezreal', 'lux', 'garen', 'leona'].includes(heroId)) return false;
    if (!raid.isHost || this.dead || this.pendingAction || this.skillMotion || core.getBuff('spin') || this.skillActionLock > 0 || core.stun > 0 || core.silence > 0 || core.cd.q > 0) return false;
    const skill = core.hero.skills.q;
    const range = this.qRange(target);
    const d = target ? dist2(target.pos.x, target.pos.z, core.pos.x, core.pos.z) : Infinity;
    if (!this.validQTarget(target, range) || core.mp < skill.cost) return false;
    // Farm Q is reserved for a likely last hit/valuable camp. Player fights use
    // the target already admitted by the Bot's support, timing and vision gates.
    const isPlayer = target === raid.player || target.isRemote || target.isRemotePlayer || target.isBot || target.isPlayer;
    if (!isPlayer && heroId !== 'garen' && heroId !== 'leona') {
      const estimate = heroId === 'ezreal' ? 52 + .95 * core.stats.ad + .25 * core.stats.ap : 132 + .65 * core.stats.ap;
      if (target.hp > estimate * 1.25 && !target.def?.boss && !target.def?.elite) return false;
    }
    if (heroId === 'garen' && (d > range || this.atkTimer > this.cfg.reaction || this.garenQExpiresAt > raid.time)) return false;
    if (heroId === 'leona' && d > 3.8) return false;

    core.mp -= skill.cost;
    core.cd.q = skill.cd * core.cdMult;
    core.cdMax.q = core.cd.q;
    core.combatT = 0;
    core.revealT = 1.3;
    this.skillActionLock = 1.2;
    const seq = ++this.skillSeq;
    const motion = playChampionSkillMotion(this.avatar.model, heroId, 'q', seq);
    this.lastSkill = { seq, key: 'q' };
    this.avatar.skillSeq = seq;
    sfx.skill(heroId === 'garen' ? 'dash' : 'cast');
    const style = ['ezreal'].includes(heroId) ? 'ranged' : heroId === 'lux' ? 'arcane' : 'melee';
    const color = core.hero.accent || core.hero.color || 0x83eaff;
    raid.fx.castStart(core.pos.x, Math.max(.6, (this.avatar.model.height || 2) * .66), core.pos.z, core.yaw, color, style, heroId, 'q');
    const cast = { seq, target, at: raid.time, range };
    this.pendingAction = cast;
    const release = () => {
      if (this.pendingAction !== cast) return;
      this.pendingAction = null;
      if (raid.state !== 'playing' || this.dead || core.dead || cast.interrupted || core.stun > 0 || core.silence > 0 || !this.validQTarget(target, range)) {
        this.cancelledSkillSeq = seq;
        cancelChampionSkillMotion(this.avatar.model, seq);
        return;
      }
      const tx = target.pos.x, tz = target.pos.z;
      const yaw = Math.atan2(tx - core.pos.x, tz - core.pos.z);
      core.yaw = yaw;
      const muzzleX = core.pos.x + Math.sin(yaw) * .82;
      const muzzleZ = core.pos.z + Math.cos(yaw) * .82;
      raid.fx.castRelease(muzzleX, Math.max(.8, (this.avatar.model.height || 2) * .56), muzzleZ, yaw, color, style, heroId, 'q');
      if (heroId === 'ezreal' || heroId === 'lux') {
        const hitColor = heroId === 'ezreal' ? 0xffe27a : 0xfff2a8;
        const shot = { x: tx, z: tz };
        const distance = Math.hypot(tx - muzzleX, tz - muzzleZ);
        const speed = heroId === 'ezreal' ? 78 : 56;
        const flightTime = distance / speed;
        raid.fx.castSprite(muzzleX, 1.2, muzzleZ, yaw, hitColor, heroId === 'ezreal' ? 'muzzle_02' : 'magic_03', .95, .18, .02);
        raid.fx.beam(muzzleX, 1.2, muzzleZ, shot.x, Math.max(.6, (target.height || target.model?.height || 1) * .52), shot.z, heroId === 'lux' ? .38 : .28, .12, hitColor);
        const segments = Math.min(6, Math.max(2, Math.ceil(distance / 5)));
        for (let i = 1; i <= segments; i++) this.delay(flightTime * i / segments, () => {
          const t = i / segments;
          const px = muzzleX + (shot.x - muzzleX) * t;
          const pz = muzzleZ + (shot.z - muzzleZ) * t;
          raid.fx.castSprite(px, 1.05, pz, yaw, hitColor, heroId === 'ezreal' ? 'muzzle_02' : 'magic_03', .75, .12, .02);
        });
        this.delay(flightTime, () => {
          if (raid.state !== 'playing') return;
          const moved = Math.hypot(target.pos.x - shot.x, target.pos.z - shot.z);
          if (!this.validQTarget(target, range) || moved > (target.radius || .6) + .65) {
            raid.fx.particles.burst(shot.x, .45, shot.z, hitColor, 5, 1.8, .24, 1.2);
            return;
          }
          raid.fx.skillImpact(shot.x, Math.max(.6, (target.height || target.model?.height || 1) * .5), shot.z, hitColor, heroId === 'lux' ? 1.25 : 1.05);
          if (heroId === 'ezreal') {
            this.damageQTarget(target, 52 + .95 * core.stats.ad + .25 * core.stats.ap, 'phys');
            for (const key of ['q', 'w', 'e', 'r']) core.cd[key] = Math.max(0, core.cd[key] - 1);
            core.mp = Math.min(core.maxMp, core.mp + 10);
            const passive = core.getBuff('ezPassive');
            core.addBuff('ezPassive', 5, Math.min(5, ((passive && passive.data) || 0) + 1));
            core.recalc();
          } else if (target.def?.boss || target.def?.structure) {
            if (this.damageQTarget(target, 132 + .65 * core.stats.ap, 'magic') > 0) target.addSlow?.(.3, 1.2);
          } else {
            this.damageQTarget(target, 132 + .65 * core.stats.ap, 'magic', { kind: 'root', duration: 1.75 });
          }
        });
      } else if (heroId === 'leona') {
        raid.fx.flash(tx, .9, tz, 2.8, .3, 0xffd35d, .58);
        raid.fx.arc(core.pos.x, core.pos.z, yaw, 3.5, 1.2, .22, 0xffd35d);
        this.damageQTarget(target, 90 + .6 * core.stats.ad, 'phys', { kind: 'stun', duration: target.def?.boss ? .4 : .8 });
      } else if (heroId === 'garen') {
        raid.fx.castSprite(core.pos.x, .9, core.pos.z, yaw, 0xffe27a, 'slash_03', 1.6, .4, -.3);
        this.garenQExpiresAt = raid.time + 3;
      }
      this.syncVisual(false);
    };
    if (motion.release > 0) this.delay(motion.release, release);
    else release();
    return true;
  }

  damageQTarget(target, amount, type, cc = null) {
    const raid = this.raid, core = this.core;
    const ezMarkBonus = core.heroId === 'ezreal' ? this.consumeEzWMark(target) : 0;
    const opts = { skill: true, skillKey: 'q', weaponTier: raid.getAttackTier(core.equip), penPct: core.stats.pen || 0, mpenPct: core.stats.mpen || 0 };
    if (cc) opts.cc = cc;
    let dealt;
    if (target === raid.player) dealt = raid.damagePlayer(amount, type, core, { ...opts, bonusDamage: ezMarkBonus, bonusType: 'magic' });
    else if (target.isRemote || target.isRemotePlayer || target.isBot) dealt = raid.damageTarget(target, amount, type, core, { ...opts, bonusDamage: ezMarkBonus, bonusType: 'magic' });
    else {
      dealt = raid.damageEnemy(target, amount, type, { ...opts, actor: core });
      if (dealt > 0 && ezMarkBonus > 0 && target.alive) raid.damageEnemy(target, ezMarkBonus, 'magic', { actor: core, skill: true, skillKey: 'w', noProc: true });
      if (dealt > 0 && cc) raid.applyCC(target, cc.kind, cc.duration);
    }
    if (this.intent.pvp) { this.stats.playerDamage += amount + ezMarkBonus; this.stats.playerHits++; }
    return dealt;
  }

  grow(dt) {
    const core = this.core;
    // 时间地板追赶（design §2.3）：每 5s 检查，持续落后 20s 才补 XP
    this.catchupT += dt;
    if (this.catchupT >= 5) {
      this.catchupT = 0;
      const floor = floorLevelAt(this.raid.time) + (this.difficulty === 'hard' ? 1 : 0);
      // 后期不再容许落后，保证 15 分钟局收尾时 Bot 至少接近满级地板。
      const eff = this.raid.time >= 600 ? floor : floor - this.cfg.allow;
      if (core.level < eff) {
        this.catchupLowFor += 5;
        if (this.catchupLowFor >= 20) {
          // 软地板：仍然逐级走 gainXp()，不直接写 level；一次补齐到当前地板，
          // 避免旧版每 25 秒只给 60 XP、900 秒只有 7 级的漏底。
          let guard = 0;
          while (core.level < floor && guard++ < 24) {
            core.gainXp(Math.max(this.cfg.catchup, XP_PER_LEVEL(core.level) - core.xp), { silent: true, noAugment: true });
          }
          this.catchupLowFor = 0;
        }
      } else this.catchupLowFor = 0;
    }
    // 局内补装（design §2.4）
    this.shopT += dt;
    if (this.shopT >= 10) {
      this.shopT = 0;
      const build = BOT_BUILD[this.role] || BOT_BUILD.ADC;
      while (this.shopIdx < build.length) {
        const [at, id] = build[this.shopIdx];
        if (this.raid.time < at) break;
        if (core.equip.includes(id)) { this.shopIdx++; continue; }
        const price = ITEMS[id]?.price || 0;
        if (core.raidGold < price) break; // 金币不足，10s 后重试
        const slot = core.equip.findIndex((v) => !v);
        if (slot < 0) { this.shopIdx++; continue; }
        core.raidGold -= price;
        core.equip[slot] = id;
        core.recalc();
        this.buildLog.push([Math.round(this.raid.time), id, price]);
        this.shopIdx++;
      }
    }
  }

  update(dt) {
    const raid = this.raid;
    const core = this.core;
    core.combatT += dt;
    for (const k in core.cd) if (core.cd[k] > 0) core.cd[k] = Math.max(0, core.cd[k] - dt);
    for (const k in core.rcd) if (core.rcd[k] > 0) core.rcd[k] = Math.max(0, core.rcd[k] - dt);
    for (const [hitId, pending] of this.pendingEzWMarks) {
      if (pending.expiresAt <= raid.time) this.pendingEzWMarks.delete(hitId);
    }
    if (this.pendingAction && (core.stun > 0 || core.silence > 0)) this.pendingAction.interrupted = true;
    if (this.channelingRSeq != null && (core.stun > 0 || core.silence > 0)) this.channelingRInterrupted = true;
    if (core.stun > 0) core.stun -= dt;
    if (core.root > 0) core.root -= dt;
    if (core.silence > 0) core.silence = Math.max(0, core.silence - dt);
    if (core.blind > 0) core.blind = Math.max(0, core.blind - dt);
    if (core.invuln > 0) core.invuln -= dt;
    let buffChanged = false;
    for (let i = core.buffs.length - 1; i >= 0; i--) {
      core.buffs[i].t -= dt;
      if (core.buffs[i].t <= 0) { core.buffs.splice(i, 1); buffChanged = true; }
    }
    if (buffChanged) core.recalc();
    if (this.atkTimer > 0) this.atkTimer -= dt;
    if (this.skillActionLock > 0) this.skillActionLock = Math.max(0, this.skillActionLock - dt);
    if (core.atkAnim > 0) core.atkAnim = Math.max(0, core.atkAnim - dt * 4);
    if (core.shieldT > 0) { core.shieldT -= dt; if (core.shieldT <= 0) core.shield = 0; }
    // Bot 的持续伤害在 raid.damageEnemy(actor) 里通过 core.dots 写入，这里逐跳结算
    if (core.dots && core.dots.length) {
      for (let i = core.dots.length - 1; i >= 0; i--) {
        const d = core.dots[i];
        d.acc += dt;
        if (d.acc >= 0.5 && !this.dead) {
          let dmg = d.dps * d.acc;
          const resist = d.type === 'phys' ? core.stats.armor : d.type === 'magic' ? core.stats.mr : 0;
          if (d.type !== 'true') dmg *= 100 / (100 + Math.max(0, resist));
          dmg = Math.max(1, Math.round(dmg));
          if (core.shield > 0) { const absorbed = Math.min(core.shield, dmg); core.shield -= absorbed; dmg -= absorbed; }
          core.hp -= dmg;
          core.combatT = 0;
          if (core.hp <= 0) this.die(d.src || this.puppet);
          else this.syncVisual(true);
          d.acc = 0;
        }
        d.t -= dt;
        if (d.t <= 0) core.dots.splice(i, 1);
      }
    }
    if (!raid.isHost || raid.state !== 'playing') return;
    const previousFxBot = raid.fx.botSource;
    raid.fx.botSource = this;

    if (this.dead) {
      if (raid.time >= this.respawnAt) this.respawn();
      this.syncVisual(false);
      raid.fx.botSource = previousFxBot;
      return;
    }
    this.grow(dt);
    this.updateSpin(dt);
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 1 / this.cfg.hz; this.think(); }

    let moving = false;
    if (this.skillMotion && (core.stun > 0 || core.dead)) {
      this.skillMotion = null;
      this.cancelledSkillSeq = this.lastSkill?.seq || this.cancelledSkillSeq;
      cancelChampionSkillMotion(this.avatar.model, this.cancelledSkillSeq);
    }
    if (core.stun > 0) {
      moving = false;
    } else if (this.skillMotion) {
      const motion = this.skillMotion;
      motion.elapsed += dt;
      const t = Math.min(1, motion.elapsed / motion.duration);
      core.pos.x = motion.startX + (motion.x - motion.startX) * t;
      core.pos.z = motion.startZ + (motion.z - motion.startZ) * t;
      resolveCircle(core.pos, core.radius || 0.6);
      resolveObstacles(core.pos, core.radius || 0.6);
      moving = t < 1;
      if (t >= 1) {
        this.skillMotion = null;
        motion.onComplete?.();
      }
    }
    if (core.stun > 0) {
      // A stun interrupts a release dash and holds locomotion until control ends.
    } else if (this.skillMotion) {
      // The authored dash owns movement until it reaches its validated endpoint.
    } else if (this.state === 'RETREAT') {
      const home = mapInfo.bases?.[this.team] || { x: cx2w(10), z: cx2w(69) };
      const closeThreat = this.core.heroId === 'ezreal' ? this.findPlayerTarget({ selfDefenseOnly: true }) : null;
      if (closeThreat) this.tryCastE(closeThreat);
      if (!(this.core.heroId === 'ezreal' && this.pendingAction?.key === 'e')) moving = !this.moveTo(home.x, home.z, dt);
      if (core.hp >= core.maxHp * 0.7) this.state = 'LANING';
    } else if (this.state === 'EXTRACT') {
      const ex = mapInfo.extractions?.enemyFountain || mapInfo.bases?.red;
      // 自卫时仍朝撤离点移动；不为了反击停下或追击离开的敌人。
      if (this.intent.pvp && this.intent.target?.alive !== false) {
        this.tryCastW(this.intent.target);
        this.tryCastE(this.intent.target);
        this.tryCastQ(this.intent.target);
        this.attack(this.intent.target, dt);
      }
      if (!(this.core.heroId === 'ezreal' && this.pendingAction?.key === 'e') && ex) moving = !this.moveTo(ex.x, ex.z, dt);
    } else if (this.intent.target && this.intent.target.alive !== false) {
      const t = this.intent.target;
      const range = (core.hero.base.range + (core.hero.attackType === 'melee' ? 2.4 : 8)) * (1 + core.augmentStats.attackRangePct);
      const d = dist2(t.pos.x, t.pos.z, core.pos.x, core.pos.z);
      if (d > range * 0.8) moving = !this.moveTo(t.pos.x, t.pos.z, dt);
      this.tryCastW(t);
      const rRange = core.heroId === 'ezreal' ? 70 : core.heroId === 'lux' ? 58 : core.heroId === 'leona' ? 24 : 8.5;
      const rTarget = core.level >= 6 ? this.findPlayerTarget({ rangeLimit: rRange }) : null;
      const castR = this.tryCastR(rTarget || t);
      if (!castR && rTarget && rTarget !== t) this.tryCastR(t);
      this.tryCastE(t);
      this.tryCastQ(t);
      this.attack(t, dt);
    } else {
      const wps = this.waypoints();
      if (wps.length) {
        const wp = wps[this.waypoint % wps.length];
        if (this.moveTo(wp.x, wp.z, dt)) this.waypoint = (this.waypoint + 1) % wps.length;
        else moving = true;
      }
    }
    // 脱战回血（与玩家口径一致：5%/s）
    if (core.combatT > 5) core.hp = Math.min(core.maxHp, core.hp + core.maxHp * 0.05 * dt);
    if (core.maxMp > 0) core.mp = Math.min(core.maxMp, core.mp + core.maxMp * 0.012 * dt);
    this.syncVisual(moving);
    raid.fx.botSource = previousFxBot;
  }

  updateSpin(dt) {
    const core = this.core;
    if (!core.getBuff('spin')) {
      this.spinAngle = null;
      return;
    }
    this.spinAngle = (this.spinAngle ?? core.yaw) + dt * 22;
    this.spinTick -= dt;
    if (this.spinTick > 0) return;
    this.spinTick = 0.25;
    const empowered = core.augments.includes('garen_e_tempest');
    const radius = empowered ? 6 : 5.6;
    const damage = (empowered ? .24 : .3) * core.stats.ad + 10;
    this.raid.fx.arc(core.pos.x, core.pos.z, this.spinAngle, radius, Math.PI, .2, 0x9ec5ff);
    for (const target of this.skillTargetsInRadius(core.pos.x, core.pos.z, radius + .5)) {
      this.damageSkillTarget(target, damage, 'phys', 'e');
    }
    sfx.shoot('melee');
  }

  syncVisual(moving) {
    const core = this.core;
    this.avatar.tx = core.pos.x;
    this.avatar.tz = core.pos.z;
    this.avatar.pos.set(core.pos.x, core.pos.y || 0, core.pos.z);
    this.avatar.yaw = this.spinAngle ?? core.yaw;
    this.avatar.hp = core.hp;
    this.avatar.maxHp = core.maxHp;
    this.avatar.level = core.level;
    this.avatar.armorTier = 0;
    this.avatar.moving = !!moving;
    this.avatar.dead = this.dead;
    this.puppet.applySnap([core.pos.x, core.pos.z, this.spinAngle ?? core.yaw, core.hp, moving ? 1 : 0, core.atkAnim > 0 ? 1 : 0]);
    this.puppet.teamId = this.teamId;
    this.puppet.team = this.team;
    this.puppet.side = this.team;
  }

  // 被玩家/单位打到：由 raid.damageUnit 的 Bot 分支调用，房主权威结算
  damage(amount, type, src, opts = {}) {
    if (this.dead) return 0;
    if (this.isEnemyActor(src)) this.lastEnemyHeroHitAt = this.raid.time;
    const core = this.core;
    const penPct = type === 'phys'
      ? Math.max(0, Math.min(100, Number(opts.penPct) || 0))
      : type === 'magic' ? Math.max(0, Math.min(100, Number(opts.mpenPct) || 0)) : 0;
    const baseResist = type === 'phys' ? core.stats.armor : type === 'magic' ? core.stats.mr : 0;
    const resist = baseResist * (1 - penPct / 100);
    const weaponTier = Math.max(0, Number(opts.weaponTier) || 0);
    const defenseTier = Math.max(0, Number(opts.defenseTier) || 0);
    const gearScale = clamp(1 + (weaponTier - defenseTier) * 0.34, 0.38, 2.55);
    const reduction = clamp(Number(core.stats.dmgReduce) || 0, 0, 0.85);
    const dmg = Math.max(1, Math.round(amount * gearScale * 100 / (100 + Math.max(0, resist)) * (1 - reduction)));
    let rem = dmg;
    if (core.shield > 0) { const ab = Math.min(core.shield, rem); core.shield -= ab; rem -= ab; }
    if (opts.healthResult && typeof opts.healthResult === 'object') {
      opts.healthResult.healthLost = Math.min(Math.max(0, core.hp), rem);
    }
    core.hp -= rem;
    if (opts.slow) {
      const slowAmount = Math.max(0, Math.min(0.8, Number(opts.slow.amount) || 0));
      const slowDuration = Math.max(0, Math.min(5, Number(opts.slow.duration) || 0));
      if (slowAmount > 0 && slowDuration > 0) core.addSlow(slowAmount, slowDuration);
    }
    core.combatT = 0;
    if (core.hp <= 0) this.die(src);
    this.syncVisual(true);
    return dmg;
  }

  die(src) {
    if (this.dead) return;
    this.dead = true;
    if (this.skillMotion) {
      this.skillMotion = null;
      this.cancelledSkillSeq = this.lastSkill?.seq || this.cancelledSkillSeq;
      cancelChampionSkillMotion(this.avatar.model, this.cancelledSkillSeq);
    }
    this.core.hp = 0;
    this.core.dead = true;
    this.core.dots.length = 0;
    this.respawnAt = this.raid.time + 20 + Math.min(10, this.core.level * 0.6);
    this.state = 'DEAD';
    this.puppet.hp = 0;
    this.puppet.alive = false;
    this.avatar.dead = true;
    this.raid.ui?.killFeed?.(`${this.name} 已阵亡`, 'hero');
  }

  respawn() {
    const core = this.core;
    const home = mapInfo.bases?.[this.team] || { x: cx2w(10), z: cx2w(69) };
    const w = nearestWalkable(home.x, home.z);
    const sp = this.raid.sideView ? { x: sideLaneX(w.x, w.z), z: this.raid.sideLaneCenterZ } : w;
    core.pos.set(sp.x, 0, sp.z);
    core.hp = core.maxHp;
    core.mp = core.maxMp;
    core.dead = false;
    core.dots.length = 0;
    this.dead = false;
    this.puppet.hp = core.maxHp;
    this.puppet.alive = true;
    this.puppet.group.scale.setScalar(this.puppet.def.scale || 1);
    this.avatar.dead = false;
    this.state = 'LANING';
    this.waypoint = 0;
  }

  snapshot() {
    const core = this.core;
    return {
      i: this.uid, b: 1, bot: 1, id: this.id, h: core.heroId, ti: this.teamId, tm: this.team,
      r: this.role, n: this.name,
      x: Math.round(core.pos.x * 10) / 10, z: Math.round(core.pos.z * 10) / 10,
      y: Math.round((this.spinAngle ?? core.yaw) * 100) / 100,
      hp: Math.round(core.hp), mh: Math.round(core.maxHp), lv: core.level,
      mv: this.state !== 'DEAD' ? 1 : 0, at: core.atkAnim > 0 ? 1 : 0,
      cs: this.lastSkill?.seq || 0, ck: this.lastSkill?.key || '', cx: this.cancelledSkillSeq || 0,
      dd: this.dead ? 1 : 0, ar: 0, g: Math.round(core.raidGold),
      st: this.state, lh: this.stats.lastHits, jg: this.stats.jungleKills,
    };
  }

  dispose() {
    this.raid.scene.remove(this.core.model.group);
    this.raid.enemies = this.raid.enemies.filter((e) => e !== this.puppet);
    this.raid.enemyByUid?.delete(this.puppet.uid);
    this.raid.remoteEnemies?.delete(this.uid);
  }
}

export function levelForBotXp(xp) {
  let level = 1, left = xp;
  while (level < MAX_LEVEL && left >= XP_PER_LEVEL(level)) { left -= XP_PER_LEVEL(level); level++; }
  return level;
}
