// 英雄技能、召唤师技能、回城
import { mapInfo, resolveCircle, resolveObstacles } from './map.js';
import { clamp, dist2, angleDiff } from './util.js';
import { sfx } from './audio.js';
import { playChampionSkillMotion, cancelChampionSkillMotion } from './models.js';
import { skillMotion } from './skill-motion.js';

// 瞄准：getAimPoint 在摄像机前方视角内自动锁定；精准准星目标优先。
// 这里复用它记下的 aimLocked，避免弹道方向与 HUD 锁定目标各算一套。
function aimDir(raid, p, from, maxRange = 48, projectile = true) {
  const rangeBonus = (p.augmentStats.skillRangePct || 0) + (projectile ? (p.augmentStats.projectileRangePct || 0) : 0);
  const effectiveRange = maxRange * (1 + rangeBonus);
  const a = raid.getAimPoint({ maxRange: effectiveRange });
  const target = raid.aimLocked || null;
  let dx = a.x - from.x, dy = a.y - from.y, dz = a.z - from.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / l, y: dy / l, z: dz / l, ax: a.x, ay: a.y, az: a.z, dist: l, target };
}

// 水平方向上的落点（限制最大距离）
function aimGround(raid, p, maxDist, projectile = false) {
  const rangeBonus = (p.augmentStats.skillRangePct || 0) + (projectile ? (p.augmentStats.projectileRangePct || 0) : 0);
  maxDist *= 1 + rangeBonus;
  const a = raid.getAimPoint({ maxRange: maxDist });
  const candidate = raid.aimLocked || null;
  let dx = a.x - p.pos.x, dz = a.z - p.pos.z;
  const d = Math.hypot(dx, dz);
  const target=candidate&&Math.hypot(candidate.pos.x-p.pos.x,candidate.pos.z-p.pos.z)<=maxDist?candidate:null;
  if (d > maxDist) {
    dx = (dx / d) * maxDist;
    dz = (dz / d) * maxDist;
  }
  return { x: target?target.pos.x:p.pos.x + dx, z: target?target.pos.z:p.pos.z + dz, dist: Math.min(d, maxDist), target };
}

function dash(raid, p, dist, onComplete = null, duration = 0.22) {
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  const startX = p.pos.x, startZ = p.pos.z;
  const start = { x: startX, z: startZ };
  const target = { x: startX, z: startZ };
  let left = dist;
  while (left > 0) {
    const step = Math.min(0.5, left);
    const beforeX = target.x, beforeZ = target.z;
    target.x += fx * step;
    target.z += fz * step;
    resolveCircle(target, p.radius);
    resolveObstacles(target, p.radius);
    if (Math.hypot(target.x - beforeX, target.z - beforeZ) < step * 0.35) break;
    left -= step;
  }
  const dx = target.x - startX, dz = target.z - startZ;
  raid.fx.castSprite(startX, Math.max(.55,(p.model.height||2)*.45), startZ, p.yaw, p.hero.color, 'twirl_01', 1.5, .42, -.16);
  sfx.skill('dash');
  const finish = () => {
    raid.fx.castSprite(p.pos.x, Math.max(.55,(p.model.height||2)*.45), p.pos.z, p.yaw, p.hero.accent, 'slash_03', 1.8, .38, -.24);
    raid.fx.ring(p.pos.x, p.pos.z, 0.5, 3, 0.35, p.hero.accent);
    onComplete?.();
  };
  if (Math.hypot(dx, dz) < 0.12) {
    // 被墙或障碍完全挡住时不触发“落点命中/落地增益”；本次施法仍按按下即消耗规则结算。
    return;
  }
  p.moveSpeedT = 0;
  p.dashMotion = { startX, startZ, dx, dz, yaw: Math.atan2(dx, dz), elapsed: 0, duration, onComplete: finish };
}

// 闪现是瞬移型召唤师技能；英雄位移技能则走上面的连续 dashMotion。
function blink(raid, p, dist) {
  // 闪现覆盖当前连续冲刺；若不清掉旧轨迹，Player.update 会在下一帧把位置拉回冲刺插值线上。
  if (p.dashMotion) p.interruptSkillWindups?.();
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  const startX = p.pos.x, startZ = p.pos.z;
  let left = dist;
  while (left > 0) {
    const step = Math.min(0.5, left);
    p.pos.x += fx * step;
    p.pos.z += fz * step;
    resolveCircle(p.pos, p.radius);
    resolveObstacles(p.pos, p.radius);
    left -= step;
  }
  raid.fx.castSprite(startX, Math.max(.55,(p.model.height||2)*.45), startZ, p.yaw, p.hero.color, 'twirl_01', 1.5, .42, -.16);
  raid.fx.castSprite(p.pos.x, Math.max(.55,(p.model.height||2)*.45), p.pos.z, p.yaw, p.hero.accent, 'slash_03', 1.8, .38, -.24);
  sfx.skill('dash');
}

function themedShot(raid, p, { color, dmg, range = 36, radius = 0.58, size = 0.42, speed = 64, type = 'magic', onHit = null, trailFx = null, hitFx = null, hitFxScale = 1.8 }) {
  const m = p.muzzleWorld, d = aimDir(raid, p, m, range);
  raid.spawnProjectile({ x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z, speed, range, radius, team: 'player', dmg, type, skill: true, color, size, trail: trailFx?0:2, trailFx, hitFx, hitFxScale, onHit, homing:!!d.target, tgt:d.target });
}

function themedBurst(raid, p, { x = p.pos.x, z = p.pos.z, color, radius, dmg, delay = 0, cc = null, onHit = null, groundSequence = null, sequenceScale = 1.95, sequenceAlphaTest = 0, sequenceAdditive = false }) {
  const skillKey = p.currentSkillKey || null;
  if (groundSequence) raid.fx.castGroundSequence(x,z,groundSequence,radius*sequenceScale,Math.max(.92,delay+.52),4,4,sequenceAlphaTest,sequenceAdditive);
  const explode = () => {
    raid.fx.ring(x, z, 0.7, radius, 0.38, color);
    if (!groundSequence) {
      raid.fx.skillImpact(x, .85, z, color, 1.8);
      raid.fx.named('explosions/big-explosion', x, 1, z, { fit: radius * 1.5, color, life: 0.45 });
    }
    for (const e of raid.enemiesInRadius(x, z, radius)) {
      raid.damageEnemy(e, dmg, 'magic', { skill: true, skillKey });
      if (cc) raid.applyCC(e, cc, e.def.boss ? 0.6 : 1.2);
      if (onHit) onHit(raid, e);
    }
    sfx.explode();
  };
  if (delay) { raid.fx.telegraphCircle(x, z, radius, delay, color); raid.delay(delay, explode); }
  else explode();
}

// ---------- 各英雄技能 ----------
const SKILLS = {
  ezreal: {
    q(raid, p) {
      const m = p.muzzleWorld, d = aimDir(raid, p, m, 44), s = p.stats;
      sfx.skill('cast');
      raid.spawnProjectile({
        x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z,
        speed: 78, range: 44, radius: 0.65, team: 'player',
        dmg: 52 + 0.95 * s.ad + 0.25 * s.ap, type: 'phys', skill: true,
        color: 0xffe27a, size: 0.45,
        homing:!!d.target,tgt:d.target,
        onHit: (r, e) => {
          // Q 命中返还收紧：基础 1.0s；「秘术回涌」额外 +0.8s（原空文案已实装）
          const refund = 1.0 + (p.augments.includes('ez_q_afterburn') ? 0.8 : 0);
          for (const k of ['q', 'w', 'e', 'r']) p.cd[k] = Math.max(0, p.cd[k] - refund);
          if (p.maxMp > 0) p.mp = Math.min(p.maxMp, p.mp + 10);
          const bf = p.getBuff('ezPassive');
          p.addBuff('ezPassive', 5, Math.min(5, ((bf && bf.data) || 0) + 1));
          // A/B 原型：只给 Ezreal Q 命中叠加 three.quarks 细放射粒子，旧粒子层保留
          if (e) r.fx.quarksHit(e.pos.x, Math.max(0.6, e.height * 0.45), e.pos.z, 0xffd36b, { scale: 1.35, count: 30, life: 0.58 });
          if (p.augments.includes('ez_q_chain')) {
            const next = r.enemiesInRadius(e.pos.x, e.pos.z, 6).find((o) => o !== e);
            if (next) { r.fx.beam(e.pos.x, e.height*.5, e.pos.z, next.pos.x, next.height*.5, next.pos.z, .3, .25, 0x73dfff); r.damageEnemy(next, (52 + .95*s.ad + .25*s.ap)*.45, 'magic', { skill:true, noProc:true }); }
          }
        },
      });
    },
    w(raid, p) {
      const m = p.muzzleWorld, d = aimDir(raid, p, m, 40), s = p.stats;
      sfx.skill('cast');
      raid.spawnProjectile({
        x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z,
        speed: 60, range: 40, radius: 0.8, team: 'player',
        dmg: 30 + 0.2 * s.ap, type: 'magic', skill: true,
        color: 0xffc23a, size: 0.6,
        onHit: (r, e) => {
          // armedAt 防止同一发弹道在 onHit→damageEnemy→procOnHit 链条里自引爆。
          // 标记后 0.3 秒才允许被后续普攻/技能引爆。
          e.mark = { t: 4, armedAt: raid.time + 0.30, dmg: 70 + 0.45 * p.stats.ap };
          r.fx.text(e.pos.x, e.height + 0.5, e.pos.z, '标记', 'buff');
        },
      });
    },
    e(raid, p) {
      dash(raid, p, 9, () => {
        p.addBuff('ezE', 4);
        if (p.augments.includes('ez_e_overclock')) p.ezEOverclock = true;
      });
    },
    r(raid, p) {
      const s = p.stats;
      p.channel = {
        t: 0, dur: 1.0, lockAttack: true, slowMove: true, interruptible: true,
        tick: () => {
          if (Math.random() < 0.6) raid.fx.castSprite(p.pos.x, 1.35, p.pos.z, p.yaw, 0xffe27a, 'twirl_01', 1.15, .22, 0);
        },
        done: () => {
          const m = p.muzzleWorld, d = aimDir(raid, p, m, 170);
          
          raid.shake(0.5);
          raid.fx.named('lightning/plasma-ball', m.x, m.y, m.z, { fit: 3, color: 0xffe27a, life: 0.5 });
          raid.spawnProjectile({
            x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z,
            speed: 85, range: 170, radius: 2.3, team: 'player',
            dmg: 350 + 1.0 * s.ad + 0.9 * s.ap, type: 'magic', skill: true, pierce: true,
            color: 0xffe27a, size: 1.5, trail: 3,
            homing:!!d.target,tgt:d.target,
          });
        },
      };
      sfx.skill('cast');
    },
  },

  teemo: {
    q(raid, p) {
      const m = p.muzzleWorld, d = aimDir(raid, p, m, 32), s = p.stats;
      sfx.shoot('ranged');
      raid.spawnProjectile({
        x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z,
        speed: 68, range: 32, radius: 0.55, team: 'player',
        dmg: 118 + 0.7 * s.ap + 0.5 * s.ad, type: 'magic', skill: true,
        color: 0x9dff6a, size: 0.4,
        onHit: (r, e) => {r.applyCC(e, 'blind', (e.def.boss ? 1.2 : 2.5)+(p.augments.includes('teemo_q_venom') ? .8 : 0));if(p.augments.includes('teemo_q_venom'))e.addDot(14+.15*p.stats.ap,3,'magic');if(p.augments.includes('teemo_q_spore')){r.fx.ring(e.pos.x,e.pos.z,.25,3.2,.38,0xa8ef62);r.fx.particles.burst(e.pos.x,.5,e.pos.z,0xa8ef62,14,3,.5,1.5);for(const n of r.enemiesInRadius(e.pos.x,e.pos.z,2.6))if(n!==e){n.addDot(12+.1*p.stats.ap,2,'magic');r.damageEnemy(n,28+.18*p.stats.ap,'magic',{skill:true,noProc:true});}}},
      });
    },
    w(raid, p) {
      p.addBuff('teemoW', 3);
      sfx.skill('dash');
      raid.fx.castSprite(p.pos.x, .8, p.pos.z, p.yaw, 0x9dff6a, 'twirl_01', 1.45, .42, -.15);
    },
    e(raid, p) {
      // Plant just ahead of Teemo so the trap stays visible instead of being
      // hidden under his small yordle silhouette. The short rune bloom marks
      // the hand-to-ground release without leaving a persistent reveal aura.
      const x=p.pos.x+Math.sin(p.yaw)*.78+Math.cos(p.yaw)*.48,z=p.pos.z+Math.cos(p.yaw)*.78-Math.sin(p.yaw)*.48;
      raid.placeMushroom(x,z);
      raid.fx.castSprite(x,.62,z,p.yaw,0x9dff6a,'magic_01',1.08,.44,.08);
      raid.fx.ring(x,z,.22,.96,.36,0x9dff6a);
      sfx.skill('cast');
    },
    r(raid, p) {
      const t = aimGround(raid, p, 24, true);
      sfx.skill('cast');
      raid.spawnLob({
        x: p.pos.x, y: 1.8, z: p.pos.z, tx: t.x, tz: t.z, time: 0.9, height: 7,
        color: 0xd94a4a, size: 0.5,
        onLand: (r, x, z) => {
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
            const rr = 3 + Math.random() * 4;
            r.placeMushroom(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
          }
          r.fx.castGroundSequence(x,z,'/assets/ai-generated/vfx/teemo-r-poison-mushroom-impact-4x4.png',8,.74,4,4,.16,true);
          sfx.explode();
        },
      });
    },
  },

  lux: {
    q(raid, p) {
      const m = p.muzzleWorld, d = aimDir(raid, p, m, 38), s = p.stats;
      sfx.skill('cast');
      raid.spawnProjectile({
        x: m.x, y: m.y, z: m.z, dx: d.x, dy: d.y, dz: d.z,
        speed: 56, range: 38, radius: 0.95, team: 'player',
        dmg: 132 + 0.65 * s.ap, type: 'magic', skill: true,
        color: 0xfff2a8, size: 0.7,
        onHit: (r, e) => {
          if (!e.def.boss && !e.def.structure) r.applyCC(e, 'root', 1.75);
          if(p.augments.includes('lux_q_prism')){const n=r.enemiesInRadius(e.pos.x,e.pos.z,5).find(o=>o!==e);if(n){r.fx.beam(e.pos.x,e.height*.5,e.pos.z,n.pos.x,n.height*.5,n.pos.z,.34,.28,0xffe99a);r.damageEnemy(n,(132+.65*s.ap)*.4,'magic',{skill:true,noProc:true});n.addSlow(.25,1.2);}}
        },
      });
    },
    w(raid, p) {
      const s = p.stats;
      p.shield += 100 + 0.6 * s.ap;
      p.shieldT = 3;
      if(p.augments.includes('lux_w_afterglow'))p.luxAfterglowT=3;
      sfx.skill('shield');
      raid.fx.ring(p.pos.x, p.pos.z, 0.5, 3.5, 0.5, 0xfff2a8);
      raid.fx.flash(p.pos.x, 1.3, p.pos.z, 2.2, 0.4, 0xfff2a8, 0.4);
    },
    e(raid, p) {
      const s = p.stats;
      const t = aimGround(raid, p, 26);
      sfx.skill('cast');
      const radius=p.augments.includes('lux_e_supernova') ? 6.75 : 5;
      raid.fx.telegraphCircle(t.x, t.z, radius, 0.7, 0xffe27a);
      raid.delay(0.7, () => {
        raid.fx.flash(t.x, 1.0, t.z, radius*1.04, 0.4, 0xfff2a8, 0.7);
        raid.fx.ring(t.x, t.z, 1, radius*1.1, 0.4, 0xfff2a8);
        raid.fx.castGroundSequence(t.x,t.z,'/assets/ai-generated/vfx/lux-e-prism-4x4.png',radius*1.95,.72,4,4,.55,true);
        raid.fx.skillImpact(t.x, .8, t.z, 0xfff2a8, 2);
        sfx.explode();
        for (const e of raid.enemiesInRadius(t.x, t.z, radius)) {
          raid.damageEnemy(e, 130 + 0.8 * p.stats.ap, 'magic', { skill: true });
          e.addSlow(0.35, 2);
        }
        if(p.augments.includes('lux_e_supernova'))raid.delay(.16,()=>{raid.fx.flash(t.x,.8,t.z,2.2,.28,0xfff6c2,.55);for(const e of raid.enemiesInRadius(t.x,t.z,2.2))raid.damageEnemy(e,35+.2*p.stats.ap,'magic',{skill:true});});
      });
    },
    r(raid, p) {
      p.channel = {
        t: 0, dur: 1.0, lockAttack: true, slowMove: true, interruptible: true,
        tick: () => {
          if (Math.random() < 0.7) raid.fx.castSprite(p.pos.x, 1.5, p.pos.z, p.yaw, 0xfff2a8, 'magic_03', 1.4, .22, .04);
        },
        done: () => {
          const beamRange = 75 * (1 + (p.augmentStats.skillRangePct || 0));
          const m = p.muzzleWorld, d = aimDir(raid, p, m, 75, false);
          const flat = Math.hypot(d.x, d.z) || 1;
          const len = Math.min(raid.rayWall(p.pos.x, p.pos.z, d.x / flat, d.z / flat, beamRange), beamRange);
          const ex = m.x + d.x * len, ey = m.y + d.y * len, ez = m.z + d.z * len;
          
          raid.shake(0.6);
          raid.fx.castBeamSequence(m.x,m.z,ex,ez,'/assets/ai-generated/vfx/lux-r-beam-4x4.png',3.8,.72,4,4,.38);
          raid.fx.beam(m.x, m.y, m.z, ex, ey, ez, 1.7, 0.6, 0xfff6c2);
          raid.fx.beam(m.x, m.y, m.z, ex, ey, ez, 0.7, 0.8, 0xffffff);
          raid.fx.named('holy/sunburst', ex, 1.2, ez, { fit: 7, color: 0xfff6c2, life: 0.7 });
          raid.fx.named('lightning/plasma-ball', m.x, m.y, m.z, { fit: 3.2, color: 0xfff6c2, life: 0.6 });
          for (const e of raid.enemies) {
            if (!e.alive) continue;
            // 点到线段距离
            const px = e.pos.x - m.x, pz = e.pos.z - m.z;
            const t = clamp(px * d.x + pz * d.z + (1.2 - m.y) * d.y, 0, len);
            const cx = m.x + d.x * t, cy = m.y + d.y * t, cz = m.z + d.z * t;
            if (Math.hypot(e.pos.x - cx, cz - e.pos.z, (e.height * 0.5 - cy) * 0.5) < 2.6 + e.radius) {
              raid.damageEnemy(e, 300 + 1.1 * p.stats.ap, 'magic', { skill: true });
            }
          }
        },
      };
      sfx.skill('cast');
    },
  },

  garen: {
    q(raid, p) {
      p.addBuff('garenQ', 3);
      sfx.skill('dash');
      raid.fx.castSprite(p.pos.x, .9, p.pos.z, p.yaw, 0xffe27a, 'slash_03', 1.5, .4, -.3);
    },
    w(raid, p) {
      p.addBuff('garenW', 3);
      if(p.augments.includes('garen_w_counter'))p.garenCounterArmed=true;
      sfx.skill('shield');
      raid.fx.ring(p.pos.x, p.pos.z, 0.5, 3.5, 0.5, 0x9ec5ff);
    },
    e(raid, p) {
      p.addBuff('spin', p.augments.includes('garen_e_tempest')?4:3);
      p.spinTick = 0;
      sfx.skill('spin');
    },
    can(raid, p) {
      const t = pickGarenTarget(raid, p);
      if (!t) {
        raid.ui.toast('没有可制裁的目标');
        return false;
      }
      return true;
    },
    r(raid, p) {
      const t = pickGarenTarget(raid, p);
      if (!t) return;
      const missing = t.maxHp - t.hp;
      let dmg = 200 + 0.3 * missing;
      if (t.def.boss) dmg *= 0.5;
      
      raid.shake(0.6);
      raid.fx.castGroundSequence(t.pos.x,t.pos.z,'/assets/ai-generated/vfx/garen-r-solar-execution-4x4.png',6.4,.84,4,4,.18,true);
      raid.damageEnemy(t, dmg, 'true', { skill: true, ult: true });
    },
  },

  ashe: {
    q(raid, p) { sfx.shoot('ranged'); themedShot(raid, p, { color: 0x9cecff, dmg: 100 + 0.7 * p.stats.ad, range: 42, size: 0.34, radius: 0.5, onHit:(r,e)=>{if(p.augments.includes('ashe_q_hail')){r.fx.ring(e.pos.x,e.pos.z,.25,2.5,.3,0xc5f4ff);for(const n of r.enemiesInRadius(e.pos.x,e.pos.z,2.5))if(n!==e)r.damageEnemy(n,p.stats.ad*.4,'magic',{skill:true,noProc:true});}} }); },
    w(raid, p) {
      sfx.shoot('ranged'); const m = p.muzzleWorld, d = aimDir(raid, p, m, 27);
      // 中心箭吃满，侧箭每支只算 40%：单目标全中从 685 降到约 356，仍保留清线。
      const hitTargets = new Set();
      let refunded = false;
      [-0.26, -0.13, 0, 0.13, 0.26].forEach((a, idx) => raid.spawnProjectile({ x: m.x, y: m.y, z: m.z, dx: d.x * Math.cos(a) + d.z * Math.sin(a), dy: d.y, dz: d.z * Math.cos(a) - d.x * Math.sin(a), speed: 60, range: 27, radius: 0.35, team: 'player', dmg: (55 + 0.3 * p.stats.ad) * (idx === 2 ? 1 : 0.4), type: 'phys', skill: true, color: 0xb8f2ff, size: 0.27, onHit:(r,e)=>{hitTargets.add(e);if(p.augments.includes('ashe_w_frostline')&&hitTargets.size>=2&&!refunded){refunded=true;p.cd.w=Math.max(0,p.cd.w-p.cdMax.w*.2);r.fx.text(e.pos.x,e.height+.5,e.pos.z,'寒潮回响','buff');}} }));
    },
    e(raid, p) { raid.fx.ring(p.pos.x, p.pos.z, 2, 5, 0.65, 0x9cecff); raid.fx.castSprite(p.pos.x, 2.2, p.pos.z, p.yaw, 0xd8f8ff, 'twirl_01', 2.2, .65, .12); sfx.skill('cast'); },
    r(raid, p) {
      raid.shake(0.25);
      const m=p.muzzleWorld,d=aimDir(raid,p,m,150),length=Math.min(14,d.dist);
      // A short authored ice-lance ribbon makes the long arrow readable at
      // MOBA camera height; the moving projectile and its sprite trail carry
      // the shot beyond this launch beat.
      raid.fx.beam(m.x,m.y,m.z,m.x+d.x*length,Math.max(.35,m.y+d.y*length),m.z+d.z*length,.95,.52,0xbef5ff);
      themedShot(raid, p, {
        color: 0xbef5ff, dmg: 300 + 0.85 * p.stats.ad, range: 150,
        radius: 1.05, size: 0.9, speed: 78, type: 'magic',
        trailFx:'muzzle_02', hitFx:'spark_02', hitFxScale:3.1,
        onHit: (r, e) => {
          r.applyCC(e, 'stun', e.def.boss ? 0.8 : 1.7);
          if(p.augments.includes('ashe_r_hail')){
            r.fx.flash(e.pos.x,e.height*.5,e.pos.z,3,.3,0x9cecff,.55);
            for(const near of r.enemiesInRadius(e.pos.x,e.pos.z,3)){
              near.addSlow(.45,2);
              r.damageEnemy(near,55+.2*p.stats.ad,'magic',{skill:true});
            }
          }
        },
      });
    },
  },
  jinx: {
    q(raid, p) { sfx.shoot('ranged'); themedShot(raid, p, { color: 0x67eaff, dmg: 80 + 0.8 * p.stats.ad, type: 'phys', size: 0.35 }); },
    w(raid, p) { sfx.shoot('ranged'); themedShot(raid, p, { color: 0x69eaff, dmg: 100 + 0.9 * p.stats.ad, range: 48, radius: 0.38, size: 0.28, speed: 72, type: 'phys' }); },
    e(raid, p) { const t = aimGround(raid, p, 18); themedBurst(raid, p, { x: t.x, z: t.z, color: 0xf05dce, radius: 4, dmg: 100 + 0.65 * p.stats.ad, delay: 0.8, cc: 'root', onHit:(r,e)=>{if(p.augments.includes('jinx_e_concussion')){e.addSlow(.35,1.5);r.fx.ring(e.pos.x,e.pos.z,.25,2.3,.25,0xf2a9ff);}} }); },
    r(raid, p) { const t = aimGround(raid, p, 38, true); raid.spawnLob({ x: p.pos.x, y: 1.6, z: p.pos.z, tx: t.x, tz: t.z, target:t.target, time: 0.8, height: 7, color: 0xf05dce, size: 0.9, onLand: (r, x, z) => {
      const empowered = p.augments.includes('jinx_r_blast');
      themedBurst(r, p, { x, z, color: 0xf05dce, radius: empowered ? 9.1 : 7, dmg: 300 + 0.9 * p.stats.ad, groundSequence:'/assets/ai-generated/vfx/jinx-r-rocket-impact-4x4.png', sequenceScale:1.48, sequenceAlphaTest:.16 });
      // Launch feedback is delivered on cast release; the heavy shake/hit-stop
      // belongs to the real landing frame so the rocket's travel has a payoff.
      r.feel('large');
      if (empowered) r.delay(.12, () => {
        r.fx.flash(x, .8, z, 4.2, .32, 0xff83dc, .62);
        r.fx.ring(x, z, .6, 4.2, .42, 0xff83dc);
        r.fx.named('explosions/big-explosion', x, .55, z, { fit: 4.4, color: 0xff83dc, life: .4 });
        for (const e of r.enemiesInRadius(x, z, 4.2)) r.damageEnemy(e, 85 + .28 * p.stats.ad, 'phys', { skill: true, noProc: true });
      });
    } }); },
  },
  ahri: {
    q(raid, p) { sfx.skill('cast'); let impactArtShown=false; themedShot(raid, p, { color: 0x70e8df, dmg: 100 + 0.65 * p.stats.ap, range: 34, radius: 0.75, size: 0.55, onHit: (r,e) => {
      if(!impactArtShown){impactArtShown=true;r.fx.castGroundSequence(e.pos.x,e.pos.z,'/assets/ai-generated/vfx/ahri-q-spirit-orb-impact-4x4.png',3.8,.56,4,4,.16,true);}
      const empowered = p.augments.includes('ahri_q_return');
      r.healPlayer((empowered ? 70 : 35) + 0.15 * p.stats.ap, 'heal');
      if (empowered) {
        const fromY = Math.max(.55, e.height * .45), toY = 1.1 + p.pos.y;
        const dx = p.pos.x - e.pos.x, dy = toY - fromY, dz = p.pos.z - e.pos.z;
        const length = Math.hypot(dx, dy, dz);
        r.fx.beam(e.pos.x, fromY, e.pos.z, p.pos.x, toY, p.pos.z, .48, .45, 0x70e8df);
        r.fx.burst(e.pos.x, fromY, e.pos.z, 0x70e8df, 18, 5, .48, 1);
        if (length > .2) {
          const returning = r.spawnProjectile({
            x: e.pos.x, y: fromY, z: e.pos.z,
            dx: dx / length, dy: dy / length, dz: dz / length,
            speed: 58, range: length + 1.5, radius: .52, team: 'player',
            dmg: (100 + .65 * p.stats.ap) * .4, type: 'magic', skill: true,
            color: 0x70e8df, size: .36, trail: 3, hitFx: 'spark_02', hitFxScale: 1.25,
          });
          // 返程灵波不能二次命中最初的目标，只穿过其余敌人。
          returning.hitSet.add(e);
        }
      }
    } }); },
    w(raid, p) { sfx.skill('cast'); for (let i = 0; i < 3; i++) { const a=p.yaw+i*2.1,x=p.pos.x+Math.sin(a)*1.28,z=p.pos.z+Math.cos(a)*1.28; raid.fx.castSprite(x,1.55+Math.sin(i*2.1)*.12,z,a,0xff8fc9,'muzzle_02',1.42,.72,.1); } raid.fx.ring(p.pos.x,p.pos.z,1,7,.4,0xff8fc9); raid.fx.flash(p.pos.x,1.25,p.pos.z,2.15,.28,0xff8fc9,.38); for (const e of raid.enemiesInRadius(p.pos.x, p.pos.z, 7)) {raid.damageEnemy(e, 65 + 0.40 * p.stats.ap, 'magic', { skill: true });if(p.augments.includes('ahri_w_foxfire'))raid.damageEnemy(e,22.75+.14*p.stats.ap,'magic',{skill:true,noProc:true});} },
    e(raid, p) { sfx.skill('cast'); themedShot(raid, p, { color: 0xff8fc9, dmg: 80 + 0.55 * p.stats.ap, range: 30, onHit: (r, e) => { r.applyCC(e, 'root', e.def.boss ? 0.6 : 1.2); r.fx.skillImpact(e.pos.x,e.height*.5,e.pos.z,0xff8fc9,1.1);if(p.augments.includes('ahri_e_charm')&&e.def.hero){p.cd.e=Math.max(0,p.cd.e-p.cdMax.e*.2);e.revealedT=2;r.fx.text(e.pos.x,e.height+.8,e.pos.z,'灵魄显形','buff');} } }); },
    r(raid, p) { dash(raid, p, 8, () => { for (const e of raid.enemiesInRadius(p.pos.x, p.pos.z, 6)) raid.damageEnemy(e, 110 + 0.55 * p.stats.ap, 'magic', { skill: true }); raid.fx.ring(p.pos.x, p.pos.z, 0.5, 6, 0.35, 0x70e8df); }); },
  },
  annie: {
    q(raid, p) { sfx.skill('cast'); themedShot(raid, p, { color: 0xff873c, dmg: 100 + 0.75 * p.stats.ap, size: 0.42, onHit: (r, e) => { r.fx.skillImpact(e.pos.x,e.height*.48,e.pos.z,0xffa34f,1.15);if(p.augments.includes('annie_q_spark')&&!e.alive){p.cd.q=0;p.mp=Math.min(p.maxMp,p.mp+20);r.fx.text(p.pos.x,2.6,p.pos.z,'余烬回响','buff');} } }); },
    w(raid, p) { sfx.skill('cast'); const t = aimGround(raid, p, 12); themedBurst(raid, p, { x: t.x, z: t.z, color: 0xff7136, radius: 5, dmg: 110 + 0.7 * p.stats.ap }); },
    e(raid, p) { p.shield += 100 + 0.6 * p.stats.ap; p.shieldT = 3; if(p.augments.includes('annie_e_ember'))p.annieEmberT=3; raid.fx.ring(p.pos.x, p.pos.z, 0.5, 3.4, 0.5, 0xff9a45); raid.fx.castSprite(p.pos.x,1.1,p.pos.z,p.yaw,0xffb25c,'circle_01',2.1,.48,0); sfx.skill('shield'); },
    r(raid, p) { const t = aimGround(raid, p, 18), empowered=p.augments.includes('annie_r_tibbers');  themedBurst(raid, p, { x: t.x, z: t.z, color: 0xff5e2f, radius: empowered?8.75:7, dmg: 240 + 0.85 * p.stats.ap, delay: 0.35, cc: 'stun', groundSequence:'/assets/ai-generated/vfx/annie-r-summon-4x4.png' }); raid.delay(.43,()=>raid.summonTibbers(p,t.x,t.z,empowered));if(empowered)raid.delay(.36,()=>{raid.fx.named('fire/meteor',t.x,1.4,t.z,{fit:3.4,color:0xffa34f,life:.8});raid.fx.ring(t.x,t.z,1,3.4,.45,0xff7136);for(const e of raid.enemiesInRadius(t.x,t.z,3.4))raid.damageEnemy(e,45+.2*p.stats.ap,'magic',{skill:true,noProc:true});}); },
  },
  leona: {
    q(raid, p) { sfx.skill('cast'); raid.fx.flash(p.pos.x, 1.2, p.pos.z, 2.8, 0.3, 0xffd35d, 0.6); raid.fx.arc(p.pos.x, p.pos.z, p.yaw, 3.5, 1.2, 0.22, 0xffd35d); for (const e of raid.enemiesInRadius(p.pos.x + Math.sin(p.yaw) * 2, p.pos.z + Math.cos(p.yaw) * 2, 2.2)) { raid.damageEnemy(e, 90 + 0.6 * p.stats.ad, 'phys', { skill: true }); raid.applyCC(e, 'stun', e.def.boss ? 0.4 : 0.8);if(p.augments.includes('leona_q_solar')&&e.def?.hero){raid.damageEnemy(e,p.stats.ad*.2,'magic',{skill:true,noProc:true});e.addSlow(.25,1.2);} } },
    w(raid, p) { p.shield += 150 + 0.4 * p.stats.ap; p.shieldT = 4; if(p.augments.includes('leona_w_dawn'))p.leonaAfterglow=true; sfx.skill('shield'); raid.fx.ring(p.pos.x, p.pos.z, 1, 4.2, 0.6, 0xffd35d); raid.fx.castSprite(p.pos.x,1.2,p.pos.z,p.yaw,0xffe9a0,'circle_01',2.6,.56,0); },
    e(raid, p) { const sx = p.pos.x, sz = p.pos.z; dash(raid, p, 7, () => { for (const e of raid.enemiesInRadius(p.pos.x, p.pos.z, 4)) { raid.damageEnemy(e, 70 + 0.4 * p.stats.ap + 0.25 * p.stats.ad, 'magic', { skill: true }); raid.applyCC(e, 'root', e.def.boss ? 0.5 : 1); } raid.fx.beam(sx, 1.3, sz, p.pos.x + Math.sin(p.yaw) * 5, 1.3, p.pos.z + Math.cos(p.yaw) * 5, 0.6, 0.3, 0xffdf83); }, .24); },
    r(raid, p) { const t = aimGround(raid, p, 22),empowered=p.augments.includes('leona_r_sunfall'),radius=empowered?8.75:7; themedBurst(raid, p, { x: t.x, z: t.z, color: 0xffd35d, radius, dmg: 180 + 0.5 * p.stats.ap + 0.45 * p.stats.ad, delay: 0.7, cc: 'stun', groundSequence:'/assets/ai-generated/vfx/leona-r-solar-flare-4x4.png', sequenceScale:1.28, sequenceAlphaTest:.42, sequenceAdditive:true });if(empowered)raid.delay(.72,()=>{for(const e of raid.enemiesInRadius(t.x,t.z,8.75))e.addSlow(.3,2);}); },
  },
  pyke: {
    q(raid, p) { sfx.shoot('ranged'); themedShot(raid, p, { color: 0x43d8c6, dmg: 130 + 0.9 * p.stats.ad, range: 28, radius: 0.7, size: 0.55, onHit: (r, e) => {const empowered=p.augments.includes('pyke_q_hook')&&e.def?.hero;e.addSlow(.45,empowered?1.8:1.2);if(empowered){e.revealedT=2;r.fx.text(e.pos.x,e.height+.7,e.pos.z,'深渊标记','buff');}} }); raid.fx.beam(p.pos.x, 1.2, p.pos.z, p.pos.x + Math.sin(p.yaw) * 5, 1.2, p.pos.z + Math.cos(p.yaw) * 5, 0.32, 0.45, 0x43d8c6); },
  w(raid, p) { p.addBuff('teemoW', 2.5); raid.fx.castSprite(p.pos.x,.8,p.pos.z,p.yaw,0x43d8c6,'twirl_01',1.7,.55,.18); raid.fx.ring(p.pos.x, p.pos.z, 1, 3.5, 0.4, 0x43d8c6); sfx.skill('dash'); },
    e(raid, p) { const sx = p.pos.x, sz = p.pos.z; dash(raid, p, 8, () => { raid.fx.beam(sx, 0.6, sz, p.pos.x, 0.6, p.pos.z, 0.5, 0.7, 0x43d8c6); for (const e of raid.enemiesInRadius(p.pos.x, p.pos.z, 3.2)) { raid.damageEnemy(e, 95 + 0.8 * p.stats.ad, 'phys', { skill: true }); raid.applyCC(e, 'stun', e.def.boss ? 0.5 : 1); }if(p.augments.includes('pyke_e_phantom')){const dx=p.pos.x-sx,dz=p.pos.z-sz,len2=dx*dx+dz*dz;raid.fx.beam(sx,.35,sz,p.pos.x,.35,p.pos.z,.8,.55,0x72e9d8);for(const e of raid.enemies){if(!e.alive||raid.friendlyToMe(e)||!raid.isCombatVisible(e))continue;const t=len2>1e-6?clamp(((e.pos.x-sx)*dx+(e.pos.z-sz)*dz)/len2,0,1):0;const px=sx+dx*t,pz=sz+dz*t;if(Math.hypot(e.pos.x-px,e.pos.z-pz)<=1.8+(e.radius||0))raid.damageEnemy(e,38+.25*p.stats.ad,'magic',{skill:true,noProc:true});}} }, .24); },
    r(raid, p) { const t = pickGarenTarget(raid, p); if (!t) { raid.ui.toast('没有可处决的目标'); return; } const x = t.pos.x, z = t.pos.z,missing=t.maxHp-t.hp;  raid.fx.ring(x, z, 0.5, 4.8, 0.3, 0x43d8c6); raid.fx.beam(x - 2, 18, z - 2, x, 0.3, z, 1.3, 0.4, 0x43d8c6); raid.fx.beam(x + 2, 18, z + 2, x, 0.3, z, 1.3, 0.4, 0x43d8c6); raid.fx.skillImpact(x, .9, z, 0x43d8c6, 2.2); raid.damageEnemy(t, 200 + 0.85 * p.stats.ad + missing * (p.augments.includes('pyke_r_execute') ? .25 : .15), 'true', { skill: true, ult: true });if(p.augments.includes('pyke_r_execute')&&!t.alive)p.cd.r*=.7; },
  },
};

function pickGarenTarget(raid, p) {
  // 处决/斩杀类技能是"贴身最近目标"，不看准星，否则转头就会丢斩杀。
  const range = 14 * (1 + (p.augmentStats.skillRangePct || 0));
  return raid.selectEnemyTarget(range, { anyAngle: true, hpPriority: true }) || raid.selectEnemyTarget(range, { hpPriority: true });
}

export function castSkill(raid, p, key) {
  const sk = p.hero.skills[key];
  // 所有失败分支都要有可感知的反馈：抖动 + 拒绝音 + 一句原因。
  // 之前冷却中/引导中是静默 return，玩家分不清「没按到」和「按了没用」。
  if (p.silence > 0) {
    raid.ui.denySkill(key, 'silence');
    return false;
  }
  if (key === 'r' && p.level < 6) {
    raid.ui.denySkill(key, 'level');
    return false;
  }
  if (p.cd[key] > 0) {
    raid.ui.denySkill(key, 'cd', `${p.cd[key].toFixed(1)} 秒`);
    return false;
  }
  if (p.mp < sk.cost) {
    raid.ui.denySkill(key, 'mana');
    return false;
  }
  if (p.channel && p.channel.lockAttack) {
    raid.ui.denySkill(key, 'channel');
    return false;
  }
  const impl = SKILLS[p.heroId][key];
  if (impl.can && !impl.can(raid, p)) {
    raid.ui.denySkill(key, 'target');
    return false;
  }
  p.mp -= sk.cost;
  const cd = sk.cd * p.cdMult;
  p.cd[key] = cd;
  p.cdMax[key] = cd;
  p.revealT = 1.3;
  p.stillT = 0;
  p.combatT = 0;
  p.sprintBlock = 0.4;
  const voiceLine=sfx.voiceLine(p.heroId,key);
  if(voiceLine)raid.ui.toast(`${p.hero.name||p.heroId}：${voiceLine}`);
  const cast = { id: ++p.skillCastSeq };
  p.pendingSkillCasts.set(cast.id, cast);
  const facingTarget=raid.aimLocked;
  const castFacingYaw=facingTarget&&raid.isCombatVisible(facingTarget)
    ? Math.atan2(facingTarget.pos.x-p.pos.x,facingTarget.pos.z-p.pos.z)
    : p.yaw;
  const extendedSpin=p.heroId==='garen'&&key==='e'&&p.augments.includes('garen_e_tempest');
  const motionProfile=skillMotion(p.heroId,key,{extendedSpin});
  const motionOptions = {
    extendedSpin,
    castFacingYaw,
    // Keep the cast facing through the authored recovery, then blend back to
    // live movement aim. This prevents long spell poses from twisting away
    // before their hands/weapon finish the gesture.
    facingHold: Math.max(.2,motionProfile.duration+.12),
  };
  p.skillFacingYaw=castFacingYaw;
  p.skillFacingT=motionOptions.facingHold;
  p.skillFacingCastId=cast.id;
  const motion=playChampionSkillMotion(p.model,p.heroId,key,cast.id,motionOptions);
  const style=['ezreal','teemo','ashe','jinx'].includes(p.heroId)?'ranged':['garen','leona','pyke'].includes(p.heroId)?'melee':'arcane';
  const color=p.hero.accent||p.hero.color||0x83eaff;
  raid.fx.castStart(p.pos.x,Math.max(.6,(p.model.height||2)*.66),p.pos.z,castFacingYaw,color,style,p.heroId,key);
  raid.onPlayerSkill(key,p.heroId,cast.id,motionOptions);
  const release=()=>{
    if (!p.pendingSkillCasts.has(cast.id)) return;
    p.pendingSkillCasts.delete(cast.id);
    if (p.dead || p.downed || p.stun > 0 || p.silence > 0) {
      cancelChampionSkillMotion(p.model, cast.id);
      if(p.skillFacingCastId===cast.id){p.skillFacingT=0;p.skillFacingCastId=null;}
      if (raid.net) raid.net.send({ t: 'scx', i: cast.id });
      return;
    }
    const m=p.muzzleWorld;
    if(key==='r'){
      // Keep the dramatic ultimate feedback on the authored release frame.
      // castStart is the anticipation cue; the actual skill implementation
      // owns target impact so we do not fake a hit on the caster at button-down.
      sfx.ultimate(p.heroId);
      raid.ui.ultimateFlash(p.heroId);
      raid.shake(.18);
    }
    raid.fx.castRelease(m.x,m.y,m.z,castFacingYaw,color,style,p.heroId,key);
    const previousSkillKey = p.currentSkillKey;
    const previousYaw=p.yaw;
    p.yaw=castFacingYaw;
    p.currentSkillKey = key;
    try {
      impl(raid,p);
    } finally {
      p.currentSkillKey = previousSkillKey;
      p.yaw=previousYaw;
    }
    if (p.channel?.interruptible) p.channel.castId = cast.id;
  };
  if(motion.release>0)raid.delay(motion.release,release);else release();
  return true;
}

// 盖伦旋风斩等周期性效果
export function updatePlayerEffects(raid, p, dt) {
  const spin = p.getBuff('spin');
  if (spin) {
    p.spinTick -= dt;
    p.spinYawOffset=angleDiff(0,(p.spinYawOffset||0)+dt*22);
    p.model.group.rotation.y=(p.visualYaw??p.yaw)+p.spinYawOffset;
    const radius=p.augments.includes('garen_e_tempest') ? 6.0 : 5.6;
    if (p.spinTick <= 0) {
      p.spinTick = 0.25;
      raid.fx.arc(p.pos.x, p.pos.z, p.model.group.rotation.y, radius, Math.PI, 0.2, 0x9ec5ff);
      for (const e of raid.enemiesInRadius(p.pos.x, p.pos.z, radius + 0.5)) {
        raid.damageEnemy(e, (p.augments.includes('garen_e_tempest') ? .24 : .3) * p.stats.ad + 10, 'phys', { skill: true, spin: true });
      }
      sfx.shoot('melee');
    }
  } else if (p.spinYawOffset > 0.001) {
    // Preserve the accumulated spin heading and ease it back to locomotion
    // yaw, avoiding the ~180-degree snap when the normal spin ends mid-turn.
    p.spinYawOffset *= Math.exp(-dt/.18);
    p.model.group.rotation.y=(p.visualYaw??p.yaw)+p.spinYawOffset;
  } else if (p.spinYawOffset) {
    p.spinYawOffset=0;
  }
}

// ---------- 召唤师技能：闪现 ----------
export function flashSummoner(raid, p) {
  if (p.cd.d > 0) {
    raid.ui.toast('闪现冷却中');
    return;
  }
  const cd = 90 * (p.hasRune('cosmic_insight') ? 0.75 : 1);
  p.cd.d = cd;
  p.cdMax.d = cd;
  blink(raid, p, 12);
  raid.fx.flash(p.pos.x, 1.3, p.pos.z, 2.5, 0.3, 0xfff2a8, 0.7);
  p.revealT = 1.0;
}

// ---------- 回城 ----------
export function startRecall(p, fromScroll) {
  const raid = p.raid;
  if (p.dead || p.channel) return;
  if (p.stun > 0) return;
  const dur = fromScroll ? 5 : 6;
  p.channel = {
    t: 0, dur, lockMove: true, lockAttack: true, interruptible: true, recall: true,
    tick: (dt) => {
      p.recallFxT = (p.recallFxT || 0) - dt;
      if (p.recallFxT <= 0) {
        p.recallFxT = 0.5;
        raid.fx.ring(p.pos.x, p.pos.z, 0.5, 3.2, 0.5, 0x4aa8ff);
        raid.fx.particles.burst(p.pos.x, 0.3, p.pos.z, 0x4aa8ff, 8, 3, 0.8, -4);
      }
    },
    done: () => {
      const f = mapInfo.extractions.blueFountain;
      p.pos.x = f.x;
      p.pos.z = f.z;
      raid.fx.flash(p.pos.x, 1.3, p.pos.z, 3, 0.5, 0x4aa8ff, 0.8);
      sfx.skill('dash');
      raid.ui.toast('已回到泉水');
    },
  };
  sfx.skill('cast');
  raid.ui.toast('正在回城…移动或受到伤害会打断');
}
