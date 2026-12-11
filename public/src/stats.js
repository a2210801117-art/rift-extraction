// 属性计算（玩家与大厅共用）
import { ITEMS } from './data.js';

export function computeStats({ hero, level, equip, runes, buffs = [], rs = {}, hp = Infinity, guinsooStacks = 0, augments = {} }) {
  const b = hero.base, g = hero.growth, L = level - 1;
  const has = (id) => runes.has(id);
  const s = {
    hp: b.hp + g.hp * L,
    mp: b.mp + g.mp * L,
    ad: b.ad + g.ad * L,
    ap: 0,
    armor: b.armor + g.armor * L,
    mr: b.mr + g.mr * L,
    as: b.as * (1 + (g.as / 100) * L),
    crit: 0,
    ms: b.ms,
    ls: 0,
    cdr: 0,
    pen: 0,
    mpen: 0,
    hpRegen: 0,
    mpRegen: 0,
    tenacity: 0,
  };
  let asPct = 0, msPct = 0, apMul = 1, dmgReduce = 0;
  const f = {};
  for (const id of equip) {
    if (!id) continue;
    const it = ITEMS[id];
    const st = it.stats || {};
    for (const k in st) {
      const value = st[k] * (1 + (augments.itemPowerPct || 0));
      if (k === 'as') asPct += value;
      else if (k === 'ms') msPct += value;
      // 装备超频对 AP 的额外部分封顶 +30，避免与 rabadon apMul 连乘失控
      else if (k === 'ap') s.ap = (s.ap || 0) + st.ap + Math.min(30, st.ap * (augments.itemPowerPct || 0));
      else s[k] = (s[k] || 0) + value;
    }
    for (const k of ['critDmg', 'onhitAd', 'onhitCurHp', 'execute', 'slowOnHit', 'shieldLow', 'dmgReduce', 'slowAttackers', 'thorns', 'auraDmg', 'apMul', 'splash', 'slowOnSkill', 'spellblade', 'burnOnSkill', 'stackAs']) {
      if (it[k]) f[k] = (f[k] || 0) + it[k];
    }
    for (const k of ['stasis', 'grievous', 'skillCrit', 'revive', 'spellShield']) if (it[k]) f[k] = true;
  }
  if (has('alacrity')) asPct += 10;
  if (has('bloodline')) s.ls += 6;
  if (has('relentless')) msPct += 6;
  if (has('manaflow')) s.mpRegen += 50;
  if (has('transcendence')) s.cdr += 15;
  if (has('conditioning')) {
    s.armor += 12;
    s.mr += 12;
  }
  if (has('overgrowth')) s.hp *= 1.08;
  s.hp *= 1 + (augments.hpPct || 0);
  s.mp *= 1 + (augments.mpPct || 0);
  s.ad *= 1 + (augments.adPct || 0);
  asPct += augments.asPct || 0;
  msPct += augments.msPct || 0;
  s.cdr += augments.cdr || 0;
  s.ls += augments.ls || 0;
  s.pen += augments.pen || 0;
  if (has('cosmic_insight')) s.cdr += 10;
  if (has('eyeball')) {
    s.ad += 4 * (rs.eyeballs || 0);
    s.ap += 6 * (rs.eyeballs || 0);
  }
  if (has('approach_velocity') && hp < s.hp * 0.5) msPct += 10;
  for (const bf of buffs) {
    switch (bf.id) {
      case 'blue':
        s.cdr += 20;
        s.mpRegen += 200;
        break;
      case 'baron':
        s.ad += 40;
        s.ap += 60;
        s.armor += 40;
        s.mr += 40;
        s.hpRegen += 1;
        break;
      case 'iron':
        s.armor += 35;
        s.mr += 35;
        break;
      case 'sorcery':
        s.ap += 45;
        s.mpen += 15;
        break;
      case 'wrath':
        s.ad += 30;
        asPct += 15;
        break;
      case 'teemoW':
        msPct += 45;
        break;
      case 'garenQ':
        msPct += 35;
        break;
      case 'garenW':
        dmgReduce += 0.4;
        s.armor += 30;
        s.mr += 30;
        break;
      case 'tempo':
        asPct += 40;
        break;
      case 'phase':
      case 'healMs':
        msPct += 30;
        break;
      case 'aftershock':
        s.armor += 40;
        s.mr += 40;
        break;
      case 'ezPassive':
        asPct += 10 * (bf.data || 0);
        break;
      case 'conqueror': {
        const n = bf.data || 0;
        s.ad += 3 * n;
        s.ap += 5 * n;
        break;
      }
      case 'bonePlating':
        dmgReduce += 0.15;
        break;
      default:
        break;
    }
  }
  if (f.stackAs && guinsooStacks) asPct += f.stackAs * guinsooStacks;
  s.as *= 1 + asPct / 100;
  s.ms *= 1 + msPct / 100;
  s.mpRegen *= 1 + (augments.mpRegenPct || 0);
  s.ap *= apMul;
  s.dmgReduce = Math.min(0.75, dmgReduce + (f.dmgReduce || 0) + (augments.dmgReduce || 0));
  s.dmgAmp = 1 + 0.08 * (rs.dragon || 0);
  return { stats: s, flags: f, maxHp: Math.round(s.hp), maxMp: Math.round(s.mp) };
}
