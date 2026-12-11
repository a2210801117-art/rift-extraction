import { setChampionDowned } from './models.js';

// 倒地与救援：玩家血量归零后进入"倒地"状态（不是立即阵亡），
// 在有救援窗口内由队友按住交互救起，复活后血量上限减半；可无限次被救，每次再减半。
// 单人模式下没有队友，改为「自我急救」：按住交互键自扶，时间更长、上限同样减半。

export const DOWN = {
  window: 30, // 倒地后可被救援的时间（秒）
  reviveTime: 3.0, // 队友持续救援所需时间（秒）
  reviveRange: 4.2, // 救援距离
  healthPenalty: 0.5, // 每次复活后的血量上限倍率
  minMaxHpRatio: 0.08, // 血量上限下限（防止无限减半到 0）
  reviveHpRatio: 0.4, // 复活时获得当前上限的 40%
  invulnAfter: 2.0, // 复活后无敌时间
  // 单人自我急救：比队友救援慢，且不能移动（自救时无处躲）
  selfReviveTime: 5.0,
  selfHealHpRatio: 0.35,
  // 复活代价递增（用户要求"下一次复活时间要比第一次久，才平衡"）。
  // 第 1 次 = 基础值，之后每多一次 +40%，并线性加长倒地等待窗口。
  reviveTimeGrowth: 0.4,
  windowGrowth: 6,
  maxWindow: 75,
  // 自我急救也一起变慢，但比队友救援慢得少一点（单人没有队友，别惩罚过重）
  selfReviveGrowth: 0.3,
};

// 第 n 次复活需要的救援时间 / 倒地窗口
export function reviveTimeFor(count) {
  const n = Math.max(0, count | 0);
  return DOWN.reviveTime * Math.pow(1 + DOWN.reviveTimeGrowth, n);
}
export function selfReviveTimeFor(count) {
  const n = Math.max(0, count | 0);
  return DOWN.selfReviveTime * Math.pow(1 + DOWN.selfReviveGrowth, n);
}
export function downWindowFor(count) {
  const n = Math.max(0, count | 0);
  return Math.min(DOWN.maxWindow, DOWN.window + n * DOWN.windowGrowth);
}

// 倒地表现：玩家趴下、无法行动，头顶显示救援进度
export class DownState {
  constructor(raid) {
    this.raid = raid;
    this.active = false;
    this.timer = 0;
    this.rescuer = null;
    this.progress = 0;
    this.reviveCount = 0;
  }

  // 玩家倒下：有队友时进入"待救援"，单人时进入"自我急救"
  enter(player) {
    const raid = this.raid;
    const hasAlly = this.hasLivingAlly();
    this.selfMode = !hasAlly;
    this.active = true;
    // 第 N 次倒地：等待窗口随次数加长（越到后期越难被秒放弃，但救援也更费时）
    this.window = downWindowFor(this.reviveCount);
    this.timer = this.window;
    this.rescuer = null;
    this.progress = 0;
    this.selfPressing = false;
    if (player.motion) {
      player.motion.height = 0;
      player.motion.vy = 0;
      player.motion.grounded = true;
      player.motion.cooldown = 0;
      player.motion.speed = 0;
      player.motion.jumpsUsed = 0;
    }
    player.pos.y = 0;
    player.interruptSkillWindups?.();
    player.downed = true;
    setChampionDowned(player.model,true);
    player.dead = false; // 未真正阵亡
    player.hp = 0;
    player.channel = null;
    player.stun = 0;
    player.root = 0;
    // 进入倒地一定是"对局进行中"：显式复位，避免上一次阵亡流程残留的
    // state='dead' / deadT 让倒地窗口被 2.6 秒的阵亡动画提前打断。
    raid.state = 'playing';
    raid.deadT = 0;
    raid.search = null;
    raid.extract = null;
    if (raid.net) raid.net.send({ t: 'pdown', t2: this.window, n: this.reviveCount });
    if (this.selfMode) {
      raid.ui?.announce('你已倒地', `按住交互键自我急救（${selfReviveTimeFor(this.reviveCount).toFixed(1)} 秒 · 第 ${this.reviveCount + 1} 次倒地）`, 'warn');
    } else {
      raid.ui?.announce('你已倒地', `队友可在 ${this.window.toFixed(0)} 秒内救起你，救援需 ${reviveTimeFor(this.reviveCount).toFixed(1)} 秒`, 'warn');
    }
    raid.fx?.named('shadow/dark-explosion', player.pos.x, 1.0, player.pos.z, { fit: 6, color: 0x8a3aff, life: 0.8 });
    raid.fx?.ring(player.pos.x, player.pos.z, 0.6, 3, 0.6, 0x8a3aff);
    return true;
  }

  hasLivingAlly() {
    const raid = this.raid;
    const p = raid.player;
    // coop 队友（RemotePlayer）或 pvp 的远端玩家
    if (raid.remotes && raid.remotes.size) {
      for (const r of raid.remotes.values()) if (r && !r.removed && !r.extracted && !r.downed && !r.dead) return true;
    }
    if (raid.enemies) {
      for (const e of raid.enemies) if (e && e.isRemotePlayer && e.alive && !e.downed) return true;
    }
    return false;
  }

  // 每帧推进：队友救援 / 单人自我急救
  update(dt, input) {
    const raid = this.raid;
    const p = raid.player;
    if (!this.active) return;
    this.timer -= dt;

    // 单人自我急救：本地玩家按住交互键累积
    if (this.selfMode) {
      const kb = p.binds;
      const key = kb && kb.interact ? kb.interact : 'Space';
      const pressing = !!(input && input.isDown && input.isDown(key));
      this.selfPressing = pressing;
      if (pressing) {
        this.progress += dt;
        if (this.progress >= selfReviveTimeFor(this.reviveCount)) {
          this.revive(p, true);
          return;
        }
      } else {
        this.progress = Math.max(0, this.progress - dt * 0.8);
      }
      if (this.timer <= 0) this.fail();
      return;
    }

    // 队友离开或被救 -> 复位
    const rescuerNear = this.findRescuer();
    if (rescuerNear) {
      // 救援进度按"有人按住交互"累积
      const pressing = this.isRescuerPressing(rescuerNear);
      if (pressing) {
        this.rescuer = rescuerNear;
        this.progress += dt;
        if (this.progress >= reviveTimeFor(this.reviveCount)) {
          this.revive(p);
          return;
        }
      } else {
        this.rescuer = rescuerNear;
        // 松开则缓慢回退，避免误触
        this.progress = Math.max(0, this.progress - dt * 0.6);
      }
    } else {
      this.rescuer = null;
      this.progress = Math.max(0, this.progress - dt * 1.2);
    }
    // 倒地窗口耗尽 -> 真正阵亡
    if (this.timer <= 0) {
      this.fail();
    }
  }

  findRescuer() {
    const raid = this.raid;
    const p = raid.player;
    let best = null;
    let bestD = 1e9;
    const consider = (obj) => {
      if (!obj || obj.downed || obj.dead || obj.extracted) return;
      const d = Math.hypot(obj.pos.x - p.pos.x, obj.pos.z - p.pos.z);
      if (d <= DOWN.reviveRange && d < bestD) { bestD = d; best = obj; }
    };
    if (raid.remotes) for (const r of raid.remotes.values()) consider(r);
    if (raid.enemies) for (const e of raid.enemies) if (e.isRemotePlayer) consider(e);
    return best;
  }

  // 远程队友的"交互键"状态由网络消息驱动
  isRescuerPressing(obj) {
    if (!obj) return false;
    if (obj.isRemotePlayer) return !!obj.rescuePressing;
    return !!obj.rescuePressing;
  }

  // 复活：血量上限减半（可无限次），给当前上限一定比例的血量
  revive(p, self = false) {
    const raid = this.raid;
    this.active = false;
    this.progress = 0;
    this.reviveCount++;
    this.lastKiller = null;
    p.downed = false;
    setChampionDowned(p.model,false);
    p.dead = false;
    // 血量上限递减，但有下限
    const floor = Math.round(p.baseMaxHp ? p.baseMaxHp * DOWN.minMaxHpRatio : 40);
    p.maxHpScale = (p.maxHpScale == null ? 1 : p.maxHpScale) * DOWN.healthPenalty;
    p.recalc();
    if (p.maxHp < floor) {
      p.maxHp = floor;
    }
    const hpRatio = self ? DOWN.selfHealHpRatio : DOWN.reviveHpRatio;
    p.hp = Math.max(1, Math.round(p.maxHp * hpRatio));
    p.invuln = DOWN.invulnAfter;
    p.stun = 0;
    p.root = 0;
    raid.state = 'playing';
    if (raid.net) raid.net.send({ t: 'previve', hp: Math.round(p.hp), mh: p.maxHp, n: this.reviveCount });
    const next = self ? selfReviveTimeFor(this.reviveCount) : reviveTimeFor(this.reviveCount);
    if (self) {
      raid.ui?.announce('自我急救成功', `上限 ${Math.round(p.maxHp)}（第 ${this.reviveCount} 次）· 下次需 ${next.toFixed(1)} 秒`, 'level');
    } else {
      raid.ui?.announce('被队友救起', `上限 ${Math.round(p.maxHp)}（第 ${this.reviveCount} 次）· 下次需 ${next.toFixed(1)} 秒`, 'level');
    }
    raid.ui?.toast(`复活代价递增：下一次倒地需 ${next.toFixed(1)} 秒救援`);
    raid.fx?.named('holy/heal-aoe', p.pos.x, 1.4, p.pos.z, { fit: 7, color: 0x7fe3a0, life: 1.0 });
    raid.fx?.ring(p.pos.x, p.pos.z, 1, 6, 0.7, 0x7fe3a0);
    raid.fx?.particles.burst(p.pos.x, 1.2, p.pos.z, 0x7fe3a0, 30, 8, 1.0, 2);
    if (self) {
      // 自我急救额外一圈金色环，区别于队友救援
      raid.fx?.ring(p.pos.x, p.pos.z, 1.4, 7, 0.8, 0xffd36b);
    }
  }

  fail() {
    const raid = this.raid;
    this.active = false;
    this.progress = 0;
    const p = raid.player;
    p.downed = false;
    setChampionDowned(p.model,false);
    // 倒地计时结束后走正式阵亡协议，广播死亡序号、击杀归属和遗骸。
    raid.tryKillPlayer(this.lastKiller, true);
  }

  // 给 UI 用的状态
  status() {
    if (!this.active) return null;
    const self = !!this.selfMode;
    const need = self ? selfReviveTimeFor(this.reviveCount) : reviveTimeFor(this.reviveCount);
    return {
      timer: Math.max(0, this.timer),
      progress: Math.min(1, this.progress / need),
      need,
      rescuerName: this.rescuer ? this.rescuer.name : null,
      inRange: self ? true : !!this.rescuer,
      window: this.window || downWindowFor(this.reviveCount),
      self,
      pressing: self ? !!this.selfPressing : !!this.rescuer,
    };
  }
}
