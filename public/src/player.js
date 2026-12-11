// 玩家：属性计算、移动、普攻、状态、等级
import * as THREE from 'three';
import { CHAMPIONS, ITEMS, MAX_LEVEL, XP_PER_LEVEL, BACKPACK_SIZE, AUGMENTS, AUGMENT_LEVELS, augmentRarityForLevel, isBuildChangingAugment } from './data.js';
import { makeChampionModel, upgradeChampionModel, updateChampionAnimation, playChampionAttackMotion, cancelChampionAttackMotion, cancelChampionSkillMotion, attachApexArmor } from './models.js';
import { resolveCircle, resolveObstacles, isBushAt, isRiverAt } from './map.js';
import { clamp, angleDiff, dist2 } from './util.js';
import { addToBackpack, addToList, removeFromList } from './save.js';
import { sfx } from './audio.js';
import { castSkill, flashSummoner, startRecall } from './skills.js';
import { resolveBinds } from './keybinds.js';
import { computeStats } from './stats.js';
import { CharacterMotion } from './character-motion.js';

export class Player {
  constructor(raid, profile) {
    this.raid = raid;
    this.isPlayer = true;
    this.team = 'player';
    this.heroId = profile.hero;
    this.hero = CHAMPIONS[profile.hero];
    const sp = raid.spawnPoint;
    this.pos = new THREE.Vector3(sp.x, 0, sp.z);
    this.yaw = sp.yaw || 0;
    this.visualYaw = this.yaw;
    this.attackFacingYaw = this.yaw;
    this.attackFacingT = 0;
    this.skillFacingYaw = this.yaw;
    this.skillFacingT = 0;
    this.skillFacingCastId = null;
    this.pitch = -0.14;
    this.radius = 0.6;
    // 碰撞体积与模型实际占地面积挂钩（不含高度）。身高可以做大，但横向占位必须受控，
    // 否则大个子角色会挤压/遮挡队友。详见 syncBodyRadius()。
    this.baseRadius = 0.6;
    this.bodyScale = 1;
    this.level = 1;
    this.xp = 0;
    this.augments = [];
    // 本局只展示一次：包含已选、初始发出和刷新替换掉的强化。
    // 记录在 Player 实例上，因此新对局自然重置，刷新时不会再抽回旧卡。
    this.augmentSeen = new Set();
    this.oracleEyeCd = 0;
    this.lootRadarCd = 0;
    this.lootLuckContainers = 0;
    this.augmentStats = { hpPct: 0, asPct: 0, skillDamagePct: 0, skillRangePct: 0, projectileRangePct: 0, attackRangePct: 0, itemPowerPct: 0, adPct: 0, msPct: 0, dmgReduce: 0, cdr: 0, healPowerPct: 0, mpPct: 0, mpRegenPct: 0, ls: 0, pen: 0, monsterDamagePct: 0, lowHpDamagePct: 0 };
    this.augmentProcCd = 0;
    this.augmentSecondWindCd = 0;
    this.augmentDoubleJumpCd = 0;
    this.augmentBasicStacks = 0;
    this.augmentArsenalStacks = 0;
    this.augmentSpellEchoStacks = 0;
    this.augmentBloodlineStacks = 0;
    this.augmentBloodlineCd = 0;
    this.augmentCrateStrikeT = 0;
    this.augmentFieldTriageCd = 0;
    this.augmentManaCellCd = 0;
    this.augmentVectorThrustersCd = 0;
    this.augmentVectorThrustersT = 0;
    this.augmentTargetHitsByEnemy = new Map();
    this.augmentHybridSkillUntil = 0;
    this.augmentHybridBasicUntil = 0;
    this.augmentHotzoneContainers = 0;
    this.equip = profile.equip.map((s) => (s ? s.id : null));
    this.quick = profile.quick.map((s) => (s ? { ...s } : null));
    this.safe = profile.safe.map((s) => (s ? { ...s } : null));
    this.backpack = [];
    this.raidGold = 0;
    this.cd = { q: 0, w: 0, e: 0, r: 0, d: 0, f: 0 };
    this.cdMax = { q: 1, w: 1, e: 1, r: 1, d: 1, f: 1 };
    this.buffs = [];
    this.slows = [];
    this.stun = 0;
    this.skillCastSeq = 0;
    this.pendingSkillCasts = new Map();
    this.root = 0;
    this.silence = 0;
    this.blind = 0;
    this.dots = [];
    this.atkTimer = 0;
    this.atkAnim = 0;
    this.attackSequence = 0;
    this.channel = null;
    this.moving = false;
    this.sprinting = false;
    this.sprintBlock = 0;
    this.stillT = 0;
    this.revealT = 0;
    this.combatT = 99;
    this.dead = false;
    this.invuln = 0;
    this.reviveUsed = false;
    this.runes = new Set(profile.runes);
    // 键位：来自存档 settings.binds，非法/占用保留键会被 resolveBinds 过滤
    this.binds = resolveBinds(profile.settings && profile.settings.binds);
    this.profileSettings = profile.settings || {};
    this.rs = { souls: 0, eyeballs: 0, dragon: 0 };
    this.rcd = {}; // 符文内置冷却
    this.flags = {};
    this.stats = {};
    this.model = makeChampionModel(this.heroId);
    raid.scene.add(this.model.group);
    this.modelReady = upgradeChampionModel(this.model, this.heroId).catch((err) => {
      console.warn(`英雄模型加载失败，保留本地备用模型：${this.heroId}`, err);
      return false;
    });
    this.modelReady.then(()=>{if(this.augments.includes('apex_plating'))attachApexArmor(this.model);});
    this.muzzleWorld = new THREE.Vector3();
    this.animT = 0;
    this.stepT = 0;
    this.motion = new CharacterMotion();
    this.recalc();
    this.hp = this.maxHp;
    this.mp = this.maxMp;
    if (this.runes.has('biscuits')) this.addItem('hp_potion', 3);
    this.shield = 0;
    this.shieldT = 0;
  }

  // 与队友做圆-圆分离：双方各让一半，避免大模型互穿、互相遮挡。
  // coop 模式队友在 raid.remotes（RemotePlayer），pvp 模式另有 puppet 在 raid.enemies，两处都要处理。
  separateFromAllies() {
    const raid = this.raid;
    if (!raid) return;
    const others = [];
    if (raid.remotes) for (const r of raid.remotes.values()) if (r && !r.removed && r.pos) others.push(r);
    if (raid.enemies) for (const e of raid.enemies) if (e && e.alive && e.isRemotePlayer) others.push(e);
    for (const o of others) {
      const dx = this.pos.x - o.pos.x;
      const dz = this.pos.z - o.pos.z;
      const minD = this.radius + (o.radius || 0.6);
      const d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD) continue;
      let d = Math.sqrt(d2);
      let nx;
      let nz;
      if (d < 1e-4) {
        // 完全重合时给一个确定方向，避免除零
        nx = 1;
        nz = 0;
        d = 0;
      } else {
        nx = dx / d;
        nz = dz / d;
      }
      const push = minD - d;
      // 自己让 60%，对方让 40%：本地玩家手感更"推得开"
      this.pos.x += nx * push * 0.6;
      this.pos.z += nz * push * 0.6;
      o.pos.x -= nx * push * 0.4;
      o.pos.z -= nz * push * 0.4;
    }
  }

  // 按模型实际横向占位重算碰撞半径。
  // 规则：只取 XZ 平面占地（不含高度），上限 1.0，避免大个子把队友挤开或挡住。
  // 身高变大不影响横向碰撞，这正是"可以变高但不能挡队友"的落点。
  syncBodyRadius() {
    const fallback = (reason) => {
      // 任何异常/无效值都回到安全的 0.6，绝不能让 NaN 进入碰撞解算
      this.baseRadius = Number.isFinite(this.baseRadius) ? this.baseRadius : 0.6;
      this.radius = clamp(this.baseRadius * (this.bodyScale || 1), 0.55, 1.15);
      if (!Number.isFinite(this.radius)) this.radius = 0.6;
      return this.radius;
    };
    const g = this.model && this.model.group;
    if (!g || !Number.isFinite(g.position.x) || !Number.isFinite(g.position.z)) return fallback('no-group');
    let halfX = 0.4, halfZ = 0.4;
    const box = new THREE.Box3();
    let any = false;
    g.updateWorldMatrix(true, true);
    g.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      // 跳过地面接触阴影与脚底光环，它们比身体大一圈，会把半径算虚高
      if (o.userData && o.userData.shadow) return;
      if (o.material && o.material.depthWrite === false) return;
      o.geometry.computeBoundingBox?.();
      if (!o.geometry.boundingBox) return;
      box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      if (!Number.isFinite(box.max.x) || !Number.isFinite(box.min.z)) return;
      any = true;
      halfX = Math.max(halfX, Math.abs(box.max.x - g.position.x), Math.abs(box.min.x - g.position.x));
      halfZ = Math.max(halfZ, Math.abs(box.max.z - g.position.z), Math.abs(box.min.z - g.position.z));
    });
    if (!any) return fallback('no-mesh');
    // 取 XZ 中较大者为占地半径，留 0.85 收缩系数让模型边缘可以轻微交叠（避免视觉缝隙）
    const foot = Math.max(halfX, halfZ) * 0.85;
    if (!Number.isFinite(foot)) return fallback('bad-foot');
    const target = clamp(foot, 0.55, 1.0);
    this.baseRadius = target;
    this.radius = clamp(target * (this.bodyScale || 1), 0.55, 1.15);
    if (!Number.isFinite(this.radius)) return fallback('bad-radius');
    return this.radius;
  }

  hasRune(id) {
    return this.runes.has(id);
  }

  // ---------- 属性 ----------
  recalc() {
    const prevMax = this.maxHp;
    const r = computeStats({
      hero: this.hero,
      level: this.level,
      equip: this.equip,
      runes: this.runes,
      augments: this.augmentStats,
      buffs: this.buffs,
      rs: this.rs,
      hp: this.hp,
      guinsooStacks: this.guinsooStacks,
    });
    this.stats = r.stats;
    this.flags = r.flags;
    this.maxHp = r.maxHp;
    // 倒地获救会永久削减血量上限（用户要求：每次复活上限减半，可无限次）。
    // baseMaxHp 记录未削减前的值，用于给上限一个不会被减到 0 的保底。
    if (!this.baseMaxHp) this.baseMaxHp = r.maxHp;
    if (this.maxHpScale != null && this.maxHpScale !== 1) {
      const floor = Math.max(40, Math.round(this.baseMaxHp * 0.08));
      this.maxHp = Math.max(floor, Math.round(r.maxHp * this.maxHpScale));
    }
    this.maxMp = r.maxMp;
    // 打野刀：把装备上的 junglePower / jungleLifesteal 汇总到玩家身上
    let jp = 1;
    let jl = 0;
    for (const id of this.equip) {
      const it = id && ITEMS[id];
      if (!it) continue;
      if (it.junglePower) jp = Math.max(jp, it.junglePower);
      if (it.jungleLifesteal) jl = Math.max(jl, it.jungleLifesteal);
    }
    this.junglePower = jp;
    this.jungleLifesteal = jl;
    this.hasJungleItem = jp > 1;
    if (prevMax && this.maxHp > prevMax && !this.dead && this.hp !== undefined) this.hp += this.maxHp - prevMax;
    if (this.hp !== undefined) this.hp = Math.min(this.hp, this.maxHp);
    if (this.mp !== undefined) this.mp = Math.min(this.mp, this.maxMp);
  }

  get cdMult() {
    return 100 / (100 + this.stats.cdr);
  }

  // ---------- Buff / 状态 ----------
  addBuff(id, dur, data = null, maxStacks = 1) {
    let bf = this.buffs.find((b) => b.id === id);
    if (bf) {
      bf.t = Math.max(bf.t, dur);
      bf.max = Math.max(bf.max, dur);
      if (data != null) bf.data = data;
      return bf;
    }
    bf = { id, t: dur, max: dur, data };
    this.buffs.push(bf);
    if (this.buffs.filter((b) => b.id === id).length > maxStacks) {
      const idx = this.buffs.findIndex((b) => b.id === id);
      this.buffs.splice(idx, 1);
    }
    this.dirty = true;
    return bf;
  }

  hasBuff(id) {
    return this.buffs.some((b) => b.id === id);
  }

  getBuff(id) {
    return this.buffs.find((b) => b.id === id);
  }

  removeBuff(id) {
    const i = this.buffs.findIndex((b) => b.id === id);
    if (i >= 0) {
      this.buffs.splice(i, 1);
      this.dirty = true;
    }
  }

  addSlow(amt, dur) {
    this.slows.push({ amt, t: dur });
  }

  addDot(dps, dur, type = 'magic', src = this.raid.player) {
    const same = this.dots.filter((d) => d.type === type);
    if (same.length >= 3) {
      const weakest = same.reduce((a, b) => (b.dps >= a.dps ? a : b));
      weakest.t = Math.max(weakest.t, dur);
      if (dps > weakest.dps) weakest.dps = dps;
      return;
    }
    this.dots.push({ dps, t: dur, type, acc: 0, src });
  }

  get slowAmount() {
    let m = 0;
    for (const s of this.slows) m = Math.max(m, s.amt);
    return Math.min(0.8, m);
  }

  cc(dur, kind = 'stun') {
    const d = dur * (1 - Math.min(0.8, this.stats.tenacity / 100));
    if (kind === 'stun') {
      this.stun = Math.max(this.stun, d);
      this.interruptSkillWindups();
      this.interrupt();
    } else if (kind === 'root') {
      this.root = Math.max(this.root, d);
    } else if (kind === 'silence') {
      this.silence = Math.max(this.silence, d);
      this.interruptSkillWindups();
      this.interrupt();
    } else if (kind === 'blind') {
      this.blind = Math.max(this.blind, d);
    }
  }

  interrupt() {
    if (this.channel && this.channel.interruptible) {
      const castId = this.channel.castId;
      this.channel = null;
      if (castId != null) {
        cancelChampionSkillMotion(this.model, castId);
        if (this.skillFacingCastId === castId) { this.skillFacingT = 0; this.skillFacingCastId = null; }
        if (this.raid?.net) this.raid.net.send({ t: 'scx', i: castId });
      }
      this.raid.ui.toast('引导被打断');
    }
  }

  interruptSkillWindups() {
    const pending = this.pendingSkillCasts || new Map();
    const ids = new Set([...pending.keys()]);
    const activeId = this.model?.activeSkillCastId;
    if (activeId != null) ids.add(activeId);
    if (this.skillFacingT > 0 && this.skillFacingCastId != null) ids.add(this.skillFacingCastId);
    const hadDash = !!this.dashMotion;
    if (!ids.size && !hadDash) return false;
    for (const id of ids) {
      cancelChampionSkillMotion(this.model, id);
      if (this.skillFacingCastId === id) { this.skillFacingT = 0; this.skillFacingCastId = null; }
      if (this.raid?.net) this.raid.net.send({ t: 'scx', i: id });
    }
    pending.clear();
    this.dashMotion = null;
    this.raid?.ui?.toast('技能动作被打断');
    return true;
  }

  // ---------- 物品 ----------
  addItem(id, qty = 1) {
    const left = addToBackpack(this.backpack, id, qty);
    return left === 0;
  }

  addQuick(id, qty) {
    const max = ITEMS[id].stack || 5;
    for (const q of this.quick) {
      if (q && q.id === id && q.qty < max) {
        const a = Math.min(qty, max - q.qty);
        q.qty += a;
        qty -= a;
        if (qty <= 0) return 0;
      }
    }
    for (let i = 0; i < this.quick.length && qty > 0; i++) {
      if (!this.quick[i]) {
        const a = Math.min(qty, max);
        this.quick[i] = { id, qty: a };
        qty -= a;
      }
    }
    return qty;
  }

  useQuick(i) {
    const q = this.quick[i];
    if (this.dead) return false;
    if (!q) {
      // 空槽按下不能静默：告诉玩家是“这一格没东西”，而不是“键坏了”
      this.raid.ui.denySkill('item' + i, 'target', `快捷栏 ${i + 1} 是空的`);
      return false;
    }
    const ok = this.useConsumable(q.id);
    if (!ok) return false;
    q.qty -= 1;
    if (q.qty <= 0) this.quick[i] = null;
    sfx.pickup();
    return true;
  }

  useConsumable(id) {
    const it = ITEMS[id];
    const use = it.use || {};
    const raid = this.raid;
    if (use.heal) {
      if (this.hp >= this.maxHp) {
        raid.ui.toast('生命值已满');
        return false;
      }
      raid.healPlayer(use.heal, 'heal');
    }
    if (use.mana) {
      if (this.maxMp <= 0) {
        raid.ui.toast('该英雄不需要法力');
        return false;
      }
      this.mp = Math.min(this.maxMp, this.mp + use.mana);
      raid.fx.text(this.pos.x, 2.6, this.pos.z, '+' + use.mana, 'mana');
    }
    if (use.buff) {
      this.addBuff(use.buff, 120);
      raid.ui.toast('已使用 ' + it.name);
    }
    if (use.ward) raid.placeWard(this.pos.x + Math.sin(this.yaw) * 1.5, this.pos.z + Math.cos(this.yaw) * 1.5);
    if (use.recall) startRecall(this, true);
    if (use.lootLuckContainers) {
      if (this.lootLuckContainers > 8) {
        raid.ui.toast(`寻宝祈运还剩 ${this.lootLuckContainers} 个容器，先开启至少 ${this.lootLuckContainers - 8} 个再用芯片`);
        return false;
      }
      this.lootLuckContainers += use.lootLuckContainers;
      raid.fx.ring(this.pos.x, this.pos.z, 0.5, 4.4, 0.7, 0x7dcfff);
      raid.fx.named('arcane/magic-circle-cast', this.pos.x, 0.7, this.pos.z, { fit: 3.8, color: 0x8edfff, life: 0.72 });
      sfx.skill('cast');
      raid.ui.toast(`寻宝芯片启动 · 装备权重翻倍 ${this.lootLuckContainers} 个容器`);
    }
    return true;
  }

  // ---------- 成长 ----------
  // opts.silent/noAugment：Bot 也需要真实经验曲线，但不能给本地玩家弹升级播报或三选一。
  // 经验公式与跳级条件完全不变，只是把纯表现层与强化抽取关掉。
  gainXp(n, opts = {}) {
    if (this.level >= MAX_LEVEL) return;
    this.xp += n;
    while (this.level < MAX_LEVEL && this.xp >= XP_PER_LEVEL(this.level)) {
      this.xp -= XP_PER_LEVEL(this.level);
      this.level++;
      this.dirty = true;
      this.recalc();
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.15);
      this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.15);
      if (!opts.silent) {
        sfx.levelup();
        this.raid.fx.ring(this.pos.x, this.pos.z, 1, 6, 0.8, 0xffe27a);
        this.raid.fx.burst(this.pos.x, 1.5, this.pos.z, 0xffe27a, 24, 7, 0.9, 4);
        this.raid.fx.named('holy/feather-burst', this.pos.x, 1.6, this.pos.z, { fit: 6, color: 0xffe27a, life: 1 });
        this.raid.ui.announce('升级！', `Lv.${this.level}` + (this.level === 6 ? ' · 终极技能已解锁' : ''), 'level');
      }
        if (!opts.noAugment && AUGMENT_LEVELS.includes(this.level)) this.openAugmentDraft(this.level);
    }
    if (this.level >= MAX_LEVEL) this.xp = 0;
  }

  openAugmentDraft(level) {
    const rarity = augmentRarityForLevel(this.raid.matchSeed, level);
    const eligible = (a) => a.rarity === rarity
      && (!a.hero || a.hero === this.heroId)
      && (a.skill !== 'r' || level >= 6)
      && !this.augments.includes(a.id)
      && !this.augmentSeen.has(a.id);
    const pool = AUGMENTS.filter(eligible);
    const picks = [];
    // Keep one slot for a mechanic/route/hero-specific choice when this tier
    // still has one available; the other slots remain fully random.
    const buildOptions = pool.filter(isBuildChangingAugment);
    if (buildOptions.length) {
      const pick = buildOptions[Math.floor(Math.random() * buildOptions.length)];
      pool.splice(pool.indexOf(pick), 1);
      this.augmentSeen.add(pick.id);
      picks.push(pick);
    }
    while (picks.length < 3 && pool.length) {
      const [pick] = pool.splice(Math.floor(Math.random() * pool.length), 1);
      this.augmentSeen.add(pick.id);
      picks.push(pick);
    }
    if (!picks.length) return;
    const refreshed = new Set();
    const refreshAlternatives = (index) => {
      if (!Number.isInteger(index) || !picks[index]) return [];
      const old = picks[index];
      const visible = new Set(picks.filter(Boolean).map((a) => a.id));
      let alternatives = AUGMENTS.filter((a) => eligible(a) && !visible.has(a.id) && a.id !== old.id);
      const keepsBuildChoice = picks.some((a, i) => i !== index && isBuildChangingAugment(a));
      // A draft starts with at least one playstyle/ability choice. Rerolling
      // that sole card prefers another build choice. If the unseen build pool
      // is exhausted, keep the one-time reroll usable with any unseen card.
      if (isBuildChangingAugment(old) && !keepsBuildChoice) {
        const buildAlternatives = alternatives.filter(isBuildChangingAugment);
        if (buildAlternatives.length) alternatives = buildAlternatives;
      }
      return alternatives;
    };
    this.raid.ui.queueAugmentDraft({
      level, rarity, picks,
      refresh: (index) => {
        if (refreshed.has(index) || !Number.isInteger(index) || !picks[index]) return null;
        const alternatives = refreshAlternatives(index);
        if (!alternatives.length) return null;
        const replacement = alternatives[Math.floor(Math.random() * alternatives.length)];
        // 只有成功找到并展示替换卡时才消耗本卡刷新机会。
        refreshed.add(index);
        this.augmentSeen.add(replacement.id);
        picks[index] = replacement;
        return picks[index];
      },
      canRefresh: (index) => {
        if (refreshed.has(index) || !picks[index]) return false;
        return refreshAlternatives(index).length > 0;
      },
      choose: (id) => this.applyAugment(id),
    });
  }

  applyAugment(id) {
    if (this.augments.includes(id)) return false;
    const a = AUGMENTS.find((x) => x.id === id);
    if (!a) return false;
    this.augments.push(id);
    for (const [key, value] of Object.entries(a.effect?.stats || {})) {
      this.augmentStats[key] = (this.augmentStats[key] || 0) + value;
    }
    switch (id) {
      case 'heart_of_titan':
        this.augmentStats.hpPct += 0.18;
        this.model.group.scale.multiplyScalar(1.07);
        this.bodyScale*=1.07;
        this.syncBodyRadius();
        break;
      case 'colossus_form':
        this.augmentStats.hpPct += 0.10;
        // 巨像形态：主要加身高（Y 轴），横向只轻微放大，避免挤压/遮挡队友
        this.model.group.scale.y *= 1.22;
        this.model.group.scale.x *= 1.05;
        this.model.group.scale.z *= 1.05;
        this.bodyScale = 1.05;
        this.syncBodyRadius();
        break;
      case 'long_reach':
        this.augmentStats.projectileRangePct += 0.18;
        this.augmentStats.attackRangePct += 0.18;
        break;
      case 'apex_plating':
        this.augmentStats.hpPct += 0.16;
        this.augmentStats.dmgReduce += 0.08;
        attachApexArmor(this.model);
        this.model.group.scale.x *= 1.15;
        this.model.group.scale.y *= 1.08;
        this.model.group.scale.z *= 1.15;
        this.syncBodyRadius();
        break;
      case 'swift_hands': this.augmentStats.asPct += 12; break;
      case 'oracle_eye': break;
      default: break;
    }
    this.recalc();
    if (id === 'heart_of_titan') this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.12);
    this.raid.fx.ring(this.pos.x, this.pos.z, 0.8, id === 'colossus_form' ? 4.5 : 3.2, 0.55, a.color);
    this.raid.fx.burst(this.pos.x, 1.5, this.pos.z, a.color, id === 'colossus_form' ? 28 : 18, 5, 0.7, 3);
    this.raid.fx.text(this.pos.x, 2.6, this.pos.z, a.name, 'buff');
    this.raid.ui.announce(`强化已选择 · ${a.name}`, a.desc, 'level');
    return true;
  }

  // ---------- 隐身 / 视野 ----------
  isHiddenFrom(e) {
    if (!this.stealthed) return false;
    const d = dist2(this.pos.x, this.pos.z, e.pos.x, e.pos.z);
    if (d < 4.5) return false;
    if (e.def.structure && d < 9) return false;
    return true;
  }

  // ---------- 每帧 ----------
  update(dt, input) {
    this.augmentProcCd = Math.max(0, this.augmentProcCd - dt);
    this.augmentBloodlineCd = Math.max(0, this.augmentBloodlineCd - dt);
    const lastStand= this.augments.includes('last_stand') && this.maxHp>0 && this.hp/this.maxHp<.35;
    if(lastStand!==this.lastStandVisualActive){
      const factor=lastStand?1.12:1/1.12;
      this.model.group.scale.multiplyScalar(factor);
      this.bodyScale*=factor;
      this.lastStandVisualActive=lastStand;
      this.syncBodyRadius();
      if(lastStand){this.raid.fx.ring(this.pos.x,this.pos.z,.5,3.3,.5,0xff8b78);this.raid.fx.named('fire/meteor',this.pos.x,1.2,this.pos.z,{fit:2.6,color:0xff5269,life:.42});}
    }
    this.augmentSecondWindCd = Math.max(0, this.augmentSecondWindCd - dt);
    this.oracleEyeCd = Math.max(0, this.oracleEyeCd - dt);
    this.augmentCrateStrikeT = Math.max(0, this.augmentCrateStrikeT - dt);
    this.augmentFieldTriageCd = Math.max(0, this.augmentFieldTriageCd - dt);
    this.augmentManaCellCd = Math.max(0, this.augmentManaCellCd - dt);
    this.augmentVectorThrustersCd = Math.max(0, this.augmentVectorThrustersCd - dt);
    this.augmentVectorThrustersT = Math.max(0, this.augmentVectorThrustersT - dt);
    const raid = this.raid;
    if (this.dead) return;
    if (this.augments.includes('loot_radar')) {
      this.lootRadarCd = Math.max(0, this.lootRadarCd - dt);
      if (this.lootRadarCd <= 0) {
        raid.pulseLootRadar();
        this.lootRadarCd = 52;
      }
    }
    // 倒地状态：不能移动/攻击/施法，只保留倒地动画与计时（由 raid.down 推进）
    if (this.downed) {
      this.animT += dt;
      const g = this.model.group;
      g.position.set(this.pos.x, this.pos.y, this.pos.z);
      g.rotation.y = this.yaw;
      updateChampionAnimation(this.model,dt,false,false,0);
      this.moving = false;
      this.sprinting = false;
      return;
    }
    this.animT += dt;
    this.combatT += dt;

    // 计时器
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    for (const k in this.rcd) if (this.rcd[k] > 0) this.rcd[k] = Math.max(0, this.rcd[k] - dt);
    if (this.stun > 0) this.stun -= dt;
    if (this.root > 0) this.root -= dt;
    if (this.silence > 0) this.silence -= dt;
    if (this.blind > 0) this.blind -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.revealT > 0) this.revealT -= dt;
    if (this.atkTimer > 0) this.atkTimer -= dt;
    if (this.augmentEscapeT > 0) this.augmentEscapeT = Math.max(0, this.augmentEscapeT - dt);
    if (this.augmentEscapeCd > 0) this.augmentEscapeCd = Math.max(0, this.augmentEscapeCd - dt);
    if (this.augmentDoubleJumpCd > 0) this.augmentDoubleJumpCd = Math.max(0, this.augmentDoubleJumpCd - dt);
    if (this.annieEmberT > 0) {
      this.annieEmberT -= dt;
      this.annieEmberTick = (this.annieEmberTick || 0) - dt;
      if (this.annieEmberTick <= 0) {
        this.annieEmberTick = .75;
        const near = raid.enemiesInRadius(this.pos.x, this.pos.z, 3.2);
        for (const e of near) raid.damageEnemy(e, 12 + .08 * this.stats.ap, 'magic', { skill:true, noProc:true });
        if (near.length) raid.fx.ring(this.pos.x,this.pos.z,.4,3.2,.22,0xffa35c);
      }
    }
    if (this.sprintBlock > 0) this.sprintBlock -= dt;
    if (this.atkAnim > 0) this.atkAnim = Math.max(0, this.atkAnim - dt * 4);
    let changed = false;
    for (let i = this.buffs.length - 1; i >= 0; i--) {
      const b = this.buffs[i];
      b.t -= dt;
      if (b.t <= 0) {
        if (b.id === 'bonePlating') this.rcd.bonePlating = 30;
        if (b.id === 'stasis') this.invuln = 0;
        this.buffs.splice(i, 1);
        changed = true;
      }
    }
    for (let i = this.slows.length - 1; i >= 0; i--) {
      this.slows[i].t -= dt;
      if (this.slows[i].t <= 0) this.slows.splice(i, 1);
    }
    // 持续伤害
    for (let i = this.dots.length - 1; i >= 0; i--) {
      const d = this.dots[i];
      d.t -= dt;
      d.acc += dt;
      if (d.acc >= 0.5) {
        raid.damagePlayer(d.dps * d.acc, d.type, d.src, { dot: true });
        d.acc = 0;
      }
      if (d.t <= 0) this.dots.splice(i, 1);
    }
    if (this.shieldT > 0) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) {
        if (this.shield > 0) raid.triggerShieldAugment(this);
        this.shield = 0;
      }
    }
    this.recalcT = (this.recalcT || 0) - dt;
    if (changed || this.dirty || this.recalcT <= 0) {
      this.recalc();
      this.dirty = false;
      this.recalcT = 0.25;
    }

    // 视角
    const sens = 0.0023 * input.sens;
    this.yaw -= input.dx * sens;
    this.pitch = clamp(this.pitch - input.dy * sens, -0.95, 0.6);

    // 引导
    if (this.channel) {
      const c = this.channel;
      c.t += dt;
      if (c.tick) c.tick(dt);
      if (c.t >= c.dur) {
        this.channel = null;
        if (c.done) c.done();
      }
    }

    // 移动
    const previousX = this.pos.x, previousZ = this.pos.z;
    const dashActive = !!this.dashMotion;
    if (dashActive) {
      const dash = this.dashMotion;
      if (this.stun > 0 || this.dead || this.downed) {
        this.dashMotion = null;
      } else {
        // 冲刺期间锁定到实际位移朝向，避免鼠标转向让模型横着滑过轨迹。
        this.yaw = dash.yaw;
        dash.elapsed += dt;
        const t = clamp(dash.elapsed / dash.duration, 0, 1);
        const eased = 1 - (1 - t) * (1 - t);
        this.pos.x = dash.startX + dash.dx * eased;
        this.pos.z = dash.startZ + dash.dz * eased;
        resolveCircle(this.pos, this.radius);
        resolveObstacles(this.pos, this.radius);
        if (this.raid.sideView) this.pos.z = clamp(this.pos.z, this.raid.sideLaneCenterZ - this.raid.sideLaneHalfDepth, this.raid.sideLaneCenterZ + this.raid.sideLaneHalfDepth);
        this.separateFromAllies();
        if (t >= 1) {
          this.dashMotion = null;
          dash.onComplete?.();
        }
      }
    }
    let f = 0, s = 0;
    if (input.isDown('KeyW')) f += 1;
    if (input.isDown('KeyS')) f -= 1;
    if (input.isDown('KeyD')) s += 1;
    if (input.isDown('KeyA')) s -= 1;
    // 方向键作为备用移动键
    if (input.isDown('ArrowUp')) f += 1;
    if (input.isDown('ArrowDown')) f -= 1;
    if (input.isDown('ArrowRight')) s += 1;
    if (input.isDown('ArrowLeft')) s -= 1;
    const canMove = !dashActive && this.stun <= 0 && this.root <= 0 && !(this.channel && this.channel.lockMove);
    const wantMove = canMove && (f !== 0 || s !== 0);
    this.sprinting = wantMove && (input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && f > 0 && this.sprintBlock <= 0 && !this.channel;
    this.moving = wantMove;

    // ---------- 移动手感：速度做短促加减速，避免"漂移" ----------
    // 旧实现直接按 dt 位移，松键立刻停、但转向时会沿着旧朝向"滑"出去，
    // 视觉上像溜冰。这里改成：输入方向用极短插值跟上（转向不再拖尾），
    // 速度用 0.09s 加速 / 0.06s 刹车，松键几乎瞬间停住。
    if (wantMove) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
      // DNF-like side view: A/D traverse the screen, W/S use a deliberately
      // shallow Z lane for dodging. Aim/facing remains mouse-driven.
      let dx = this.raid.sideView ? s : fx * f + rx * s;
      let dz = this.raid.sideView ? f * 0.42 : fz * f + rz * s;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      // 输入方向快速对齐（0.05s 内到位），消除"先按后滑"的延迟感
      const dirK = Math.min(1, dt * 20);
      if (this.moveDirX == null) { this.moveDirX = dx; this.moveDirZ = dz; }
      this.moveDirX += (dx - this.moveDirX) * dirK;
      this.moveDirZ += (dz - this.moveDirZ) * dirK;
      const dl = Math.hypot(this.moveDirX, this.moveDirZ) || 1;
      this.moveDirX /= dl;
      this.moveDirZ /= dl;
      // 速度快速拉满
      this.moveSpeedT = Math.min(1, (this.moveSpeedT || 0) + dt / 0.09);
    } else {
      // 松键：0.06s 内刹停，不留滑步
      this.moveSpeedT = Math.max(0, (this.moveSpeedT || 0) - dt / 0.06);
    }

    if (!dashActive && this.moveSpeedT > 0.001) {
      let sp = this.stats.ms * (1 - this.slowAmount);
      if (this.augmentEscapeT > 0) sp *= 1.18;
      if (this.augmentVectorThrustersT > 0) sp *= 1.10;
      if (this.sprinting) sp *= 1.3;
      if (this.channel && this.channel.slowMove) sp *= 0.55;
      if (isRiverAt(this.pos.x, this.pos.z)) sp *= 0.92;
      // 用缓动后的速度：起步/刹车都有短促过渡，而不是瞬间 0→满速
      sp *= this.moveSpeedT;
      const dxm = this.moveDirX || 0;
      const dzm = this.moveDirZ || 0;
      this.pos.x += dxm * sp * dt;
      this.pos.z += dzm * sp * dt;
      resolveCircle(this.pos, this.radius);
      resolveObstacles(this.pos, this.radius);
      if (this.raid.sideView) this.pos.z = clamp(this.pos.z, this.raid.sideLaneCenterZ - this.raid.sideLaneHalfDepth, this.raid.sideLaneCenterZ + this.raid.sideLaneHalfDepth);
      this.separateFromAllies();
      this.stepT -= dt * (this.sprinting ? 1.4 : 1) * this.moveSpeedT;
      if (this.stepT <= 0 && this.motion.grounded) {
        this.stepT = 0.34;
        sfx.step();
        if (isRiverAt(this.pos.x, this.pos.z)) raid.fx.particles.burst(this.pos.x, 0.2, this.pos.z, 0x9fdcff, 4, 2.5, 0.4, 8);
      }
    }
    if (raid.sideView) this.pos.z = clamp(this.pos.z, raid.sideLaneCenterZ - raid.sideLaneHalfDepth, raid.sideLaneCenterZ + raid.sideLaneHalfDepth);
    this.stillT = (wantMove || dashActive) ? 0 : this.stillT + dt;
    const draftOpen = raid.ui.augmentDraftActive;
    const jumpPressed = input.wasPressed(this.binds.jump);
    const jumpAllowed = canMove && !this.dead && !this.channel && (!raid.ui.panelOpen || draftOpen);
    const secondJumpPressed = jumpPressed && jumpAllowed && !this.motion.grounded && this.motion.jumpsUsed === 1;
    this.pos.y = this.motion.update(dt, jumpPressed, jumpAllowed);
    if (secondJumpPressed && this.augments.includes('double_jump_pulse') && this.augmentDoubleJumpCd <= 0) {
      this.augmentDoubleJumpCd = 12;
      const color = 0x6feaff;
      raid.fx.ring(this.pos.x, this.pos.z, 0.45, 4.2, 0.42, color);
      raid.fx.skillImpact(this.pos.x, Math.max(0.6, this.pos.y + 0.65), this.pos.z, color, 1.45);
      raid.fx.flash(this.pos.x, Math.max(0.8, this.pos.y + 0.7), this.pos.z, 2.1, 0.22, color, 0.36);
      sfx.skill('dash');
      for (const enemy of raid.enemiesInRadius(this.pos.x, this.pos.z, 4.2)) {
        if (Math.abs((enemy.pos.y || 0) - this.pos.y) > 2.6 || !raid.losTo(enemy)) continue;
        const slow = { amount: 0.2, duration: 1 };
        const dealt = raid.damageEnemy(enemy, 28 + 0.18 * this.stats.ap, 'magic', { skill: true, noProc: true, slow });
        if (dealt > 0 && !enemy.isRemotePlayer && !enemy.isBot) enemy.addSlow(slow.amount, slow.duration);
      }
    }
    this.motion.speed = Math.hypot(this.pos.x - previousX, this.pos.z - previousZ) / Math.max(dt, .001);
    this.moving = this.motion.speed > .05;
    this.model.motion = this.motion;

    // 草丛 / 隐身
    this.inBush = isBushAt(this.pos.x, this.pos.z);
    const teemo = this.heroId === 'teemo';
    this.stealthed = this.revealT <= 0 && ((this.inBush && this.stillT > 0.4) || (teemo && this.stillT > 2.2));
    if (this.stealthed) this.model.group.visible = true;

    // 回复
    const st = this.stats;
    let regen = st.hpRegen / 100;
    if (this.combatT > 5) regen += this.heroId === 'garen' ? 0.025 : 0.012;
    if (regen > 0) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * regen * (1 + (this.augmentStats.healPowerPct || 0)) * dt);
    if (this.maxMp > 0) this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.012 * (1 + st.mpRegen / 100) * dt);

    // 日炎
    if (this.flags.auraDmg) {
      this.auraT = (this.auraT || 0) - dt;
      if (this.auraT <= 0) {
        this.auraT = 1;
        raid.areaDamage(this.pos.x, this.pos.z, 5.5, this.flags.auraDmg, 'magic', { skill: false, aura: true });
        raid.fx.ring(this.pos.x, this.pos.z, 2, 5.5, 0.5, 0xff7a2a, 0.35);
      }
    }

    // 技能 / 召唤师技能 / 物品
    // 键位来自可自定义的 binds（默认 Q/E/R/T，W 留给移动，避免走路误放技能）
    const kb = this.binds || resolveBinds(this.profileSettings && this.profileSettings.binds);
    const autoRange=this.hero.attackType==='melee'
      ? (this.hero.base.range+.6)*(1+this.augmentStats.attackRangePct)
      : (this.hero.base.range+8)*(1+this.augmentStats.attackRangePct);
    // 准星优先索敌：只有准星锥角内的目标才会被自动锁定。
    // 拿不到 input 时退回窄锥角，保证行为一致。
    raid.inputRef = input;
    const autoTarget=raid.autoTargetFor(autoRange);
    this.lockTarget=autoTarget;
    if (this.stun > 0 && !this.dead) {
      // 眩晕期间整段技能循环不执行。玩家会觉得「按了没用 = 键坏了」，所以给一次节流提示。
      this.stunDenyT = (this.stunDenyT || 0) - dt;
      if (this.stunDenyT <= 0 && ['q', 'w', 'e', 'r'].some((k) => input.wasPressed(kb[k]))) {
        this.stunDenyT = 1.2;
        raid.ui.warn('受控中，无法施放技能');
        raid.ui.denySkill('stun');
      }
    }
    if (!this.dead && this.stun <= 0) {
      if (input.wasPressed(kb.q)) castSkill(raid, this, 'q');
      if (input.wasPressed(kb.w)) castSkill(raid, this, 'w');
      if (input.wasPressed(kb.e)) castSkill(raid, this, 'e');
      if (input.wasPressed(kb.r)) castSkill(raid, this, 'r');
      if (input.wasPressed(kb.summoner1)) flashSummoner(raid, this);
      if (input.wasPressed(kb.summoner2)) healSummoner(raid, this);
      if (input.wasPressed(kb.recall)) startRecall(this, false);
      if (input.wasPressed(kb.oracle)) {
        if (!this.augments.includes('oracle_eye')) {
          // 没有这个强化时必须给反馈，否则玩家会以为 Y 键坏了
          raid.ui.toast('本局未获得「先知之眼」强化（需在升级三选一中取得）');
        } else if (this.oracleEyeCd <= 0) {
          this.oracleEyeCd = 75;
          // 先知之眼：真正"拨开战争迷雾"3 秒（3D 迷雾层 + 小地图 + 大地图同步），
          // 不是只把单位显形。之前 1 秒太短，玩家几乎看不到效果。
          raid.globalRevealT = 3;
          raid.visionT = 0;
          raid.updateVision(0);
          for (const e of raid.enemies) {
            const revealTarget = !e.isMinion && !e.def?.structure && (e.def?.hero || e.camp || e.def?.elite || e.def?.boss);
            if (e.alive && revealTarget) e.revealedT = Math.max(e.revealedT || 0, 3);
          }
          raid.fx.ring(this.pos.x, this.pos.z, 2, 28, 0.7, 0x8de6ff);
          raid.fx.ring(this.pos.x, this.pos.z, 3, 60, 1.1, 0x8de6ff, 0.4);
          raid.fx.burst(this.pos.x, 1.6, this.pos.z, 0x8de6ff, 20, 7, 0.7, 3);
          raid.ui.announce('先知之眼', '战争迷雾已拨开 3 秒 · 全图敌方显形', 'level');
        } else raid.ui.toast(`先知之眼冷却中：${Math.ceil(this.oracleEyeCd)} 秒`);
      }
      for (let i = 0; i < 6; i++) if (input.wasPressed('Digit' + (i + 1))) this.useQuick(i);
      if (input.wasPressed(kb.interact)) raid.interact();
      if((!raid.ui.panelOpen||draftOpen)&&this.atkTimer<=0&&!this.channel?.lockAttack&&(autoTarget||input.mouseDown))this.tryAttack(input,autoTarget);
    }

    // 模型
    const g = this.model.group;
    g.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.attackFacingT = Math.max(0, this.attackFacingT - dt);
    this.skillFacingT = Math.max(0, this.skillFacingT - dt);
    if (this.skillFacingT <= 0) this.skillFacingCastId = null;
    const desiredFacing = this.skillFacingT > 0 ? this.skillFacingYaw : this.attackFacingT > 0 ? this.attackFacingYaw : this.yaw;
    this.visualYaw += angleDiff(this.visualYaw, desiredFacing) * Math.min(1, dt * 28);
    g.rotation.y = this.visualYaw;
    updateChampionAnimation(this.model, dt, this.moving, this.sprinting, this.atkAnim);
    // 隐身时半透明
    const op = this.stealthed ? 0.45 : 1;
    if (this.modelOpacity !== op) {
      this.modelOpacity = op;
      g.traverse((o) => {
        if (o.isMesh && o.material && o.material !== undefined && o.material.opacity !== undefined && !o.userData.shadow) {
          if (o.material.color && o.material.color.getHex() === 0x000000) return;
          o.material.transparent = true;
          o.material.opacity = op;
        }
      });
    }
    const muzzle = this.model.parts && this.model.parts.muzzle;
    if (muzzle) muzzle.getWorldPosition(this.muzzleWorld);
    else this.muzzleWorld.set(this.pos.x, 1.35, this.pos.z); // 模型缺少枪口节点时的回退，避免技能/弹道崩溃
  }

  // ---------- 普攻 ----------
  tryAttack(input, autoTarget = null) {
    const raid = this.raid;
    if (this.atkTimer > 0 || (this.channel && this.channel.lockAttack)) return;
    if (this.hasBuff('spin')) return;
    // 攻击不再长时间锁冲刺（原来 0.4s 会让人感觉"打完僵住"），只锁 0.12s
    this.sprintBlock = Math.min(this.sprintBlock, 0.12);
    const hero = this.hero;
    const as = this.stats.as;
    this.atkTimer = 1 / as;
    const hitDelay = Math.min(hero.attackType === 'melee' ? 0.14 : 0.10, this.atkTimer * 0.30);
    const attackSequence = this.attackSequence++;
    const lockedTarget = autoTarget;
    const lockedPoint = lockedTarget ? { x: lockedTarget.pos.x, y: (lockedTarget.pos.y || 0) + Math.min((lockedTarget.height || 2) * 0.55, 2.2), z: lockedTarget.pos.z } : null;
    const attackYaw = lockedTarget ? Math.atan2(lockedTarget.pos.x - this.pos.x, lockedTarget.pos.z - this.pos.z) : this.yaw;
    this.attackFacingYaw = attackYaw;
    this.attackFacingT = Math.max(0.28, hitDelay + 0.16);
    this.atkAnim = 1;
    playChampionAttackMotion(this.model,this.heroId,attackSequence,this.atkTimer,hitDelay);
    if (this.raid?.net) this.raid.net.send({ t: 'atk', i: this.atkTimer, h: hitDelay, s: attackSequence, a: attackYaw });
    this.revealT = 1.3;
    this.stillT = 0;
    this.combatT = 0;
    if (this.atkTimer > 0.3) this.atkAnim = 1;
    // Break looting as soon as the attack begins, then resolve damage/projectiles
    // on the visible swing/release frame so the hit feedback follows the pose.
    raid.onPlayerAttack();
    const resolveHit = () => {
      if (this.dead || this.downed || this.stun > 0 || this.channel?.lockAttack) {
        cancelChampionAttackMotion(this.model, attackSequence);
        this.attackFacingT = 0;
        if (raid.net) raid.net.send({ t: 'atkc', s: attackSequence });
        return;
      }
      const s = this.stats;
      const crit = Math.random() * 100 < s.crit;
      const critMul = 1.75 + (this.flags.critDmg || 0);
      const empoweredQ = this.heroId === 'garen' && this.hasBuff('garenQ');
      const blind = this.blind > 0;
      const airborneAttack = this.augments.includes('airborne_assault') && !this.motion.grounded;
      const attackMultiplier = airborneAttack ? 1.10 : 1;

      if (hero.attackType === 'melee') {
        sfx.shoot('melee');
        const range = (hero.base.range + 0.6) * (1 + this.augmentStats.attackRangePct);
        // 近战判定扇区按「武器实际扫掠角」对齐，而不是以 yaw 为中心的对称 ±1.0 rad。
        // 数据来自当前普攻动画序列的逐帧武器顶点采样：角度用 atan2(dx,dz)。
        // yaw=0 时 +Z 是正前方；负角是 -X 一侧。当前 Leona 的 1H_Sword
        // 挂在 handslotr，静止位置也落在 -X 一侧，因此这是右手剑侧而非镜像盾侧。
        //   盖伦 Chop / Stab 并集：约 -11.3° ~ +89.8°（2026-12-06 23:30 武器放大 1.25x +
        //     右移 .22 + 倾斜 -.42rad 后重新实测；旧值 -24.1°~+61.1° 的依据已过期）
        //   蕾欧娜 Chop / Slice_Diagonal 并集：约 -40.1° ~ +0.1°
        // 蕾欧娜第二段改为斜斩，使挥剑轨迹触及正前方；未列出的近战英雄沿用 ±1.0 rad。
        // 左侧保留 -0.43 的宽余量（宁可多打一点也不漏判）；右侧上限抬到覆盖当前剑尖 +89.8°。
        const ARC = {
          garen: { min: -0.43, max: 1.60 },   // -24.6° ~ +91.7°，覆盖放大后 Chop 的剑尖扫掠并留余量
          leona: { min: -0.71, max: 0.04 },   // -40.7° ~ +2.3°，覆盖 Chop 与斜斩并集并留余量
        };
        const arc = ARC[this.heroId] || { min: -1.0, max: 1.0 };
        const half = Math.max(Math.abs(arc.min), Math.abs(arc.max));
        const arcMid = (arc.min + arc.max) / 2;
        const sweepPixels = Math.max(0.12, (arc.max - arc.min) / 2);
        // 扇区可能不含正前方（蕾欧娜的挥击整段偏左）。但准星索敌只看锥角，
        // 于是会出现"准星锁定了正前方的敌人 → 挥刀 → 不掉血"的空挥。
        // 规则：准星明确指着的那个目标豁免扇区限制 —— 玩家瞄准了就该打中。
        // 扇区只用来约束"没瞄准时顺带扫到谁"。
        const aimTgt = lockedTarget
          ? (lockedTarget.alive && raid.isCombatVisible(lockedTarget) ? lockedTarget : null)
          : raid.selectEnemyTarget(range + 1, { aimTol: this.heroId === 'leona' ? 0.04 : 0.2, hpPriority: true });
        let hitAny = false;
        for (const e of raid.enemies) {
          if (!e.alive || raid.friendlyToMe(e) || !raid.isCombatVisible(e)) continue;
          const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > range + e.radius) continue;
          // 判定用非对称扇区；贴身（<1.6m）时放宽，避免贴脸砍不到
          const rel = angleDiff(attackYaw, Math.atan2(dx, dz));
          if (d > 1.6 && e !== aimTgt && (rel < arc.min || rel > arc.max)) continue;
          let dmg = s.ad * (crit ? critMul : 1);
          if (empoweredQ) dmg += 60 + 1.4 * s.ad;
          dmg *= attackMultiplier;
          raid.fx.arc(this.pos.x, this.pos.z, attackYaw + arcMid, range, sweepPixels, 0.22, empoweredQ ? 0xffe27a : airborneAttack ? 0x6feaff : 0x9ec5ff);
          raid.damageEnemy(e, blind ? 0 : dmg, 'phys', { basic: true, crit, miss: blind, skillKey: empoweredQ ? 'q' : undefined, garenQ: empoweredQ });
          if (empoweredQ && !blind) {
            raid.applyCC(e, 'silence', 1.5);
            this.removeBuff('garenQ');
          }
          hitAny = true;
        }
        if (!hitAny) raid.fx.arc(this.pos.x, this.pos.z, attackYaw + arcMid, range, sweepPixels, 0.22, airborneAttack ? 0x6feaff : 0x9ec5ff);
        if (empoweredQ) this.removeBuff('garenQ');
        return;
      }

      const targetVisible = lockedTarget && lockedTarget.alive && raid.isCombatVisible(lockedTarget);
      const aim = lockedTarget
        ? (targetVisible ? { x: lockedTarget.pos.x, y: (lockedTarget.pos.y || 0) + Math.min((lockedTarget.height || 2) * 0.55, 2.2), z: lockedTarget.pos.z } : lockedPoint)
        : raid.getAimPoint({ maxRange: (hero.base.range + 8) * (1 + this.augmentStats.attackRangePct) });
      const m = this.muzzleWorld;
      let dx = aim.x - m.x, dy = aim.y - m.y, dz = aim.z - m.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;
      const isMage = hero.attackType === 'mage';
      const baseAd=hero.base.ad+hero.growth.ad*(this.level-1);
      const bonusAd=Math.max(0,s.ad-baseAd);
      let dmg = isMage ? 0.4 * baseAd + bonusAd + 0.1 * s.ap : s.ad;
      if (crit) dmg *= critMul;
      dmg *= attackMultiplier;
      sfx.shoot(isMage ? 'mage' : 'ranged');
      raid.spawnProjectile({
        x: m.x, y: m.y, z: m.z, dx, dy, dz,
        speed: hero.projSpeed,
        range: (hero.base.range + 8) * (1 + this.augmentStats.attackRangePct),
        radius: 0.5,
        team: 'player',
        dmg,
        type: isMage ? 'magic' : 'phys',
        basic: true,
        crit,
        miss: blind,
        homing: !!targetVisible,
        tgt: targetVisible ? lockedTarget : null,
        color: airborneAttack ? 0x6feaff : hero.projColor,
        size: isMage ? 0.34 : 0.26,
      });
    };
    raid.delay(hitDelay, resolveHit);
  }
}

// 召唤师技能：治疗
export function healSummoner(raid, p) {
  if (p.cd.f > 0) {
    raid.ui.toast('治疗冷却中');
    return;
  }
  const cd = 120 * (p.hasRune('cosmic_insight') ? 0.75 : 1);
  p.cd.f = cd;
  p.cdMax.f = cd;
  const amt = 90 + 15 * p.level;
  raid.healPlayer(amt, 'heal');
  p.addBuff('healMs', 1.5);
  sfx.skill('shield');
  raid.fx.ring(p.pos.x, p.pos.z, 0.5, 4, 0.6, 0x7dff8a);
  raid.fx.particles.burst(p.pos.x, 1.2, p.pos.z, 0x7dff8a, 20, 5, 0.8, -3);
}
