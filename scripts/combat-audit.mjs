// 战斗数值客观基线审计（不依赖任何评审结论，只从源码取数）
// 用法: node scripts/combat-audit.mjs [label]
// 输出: shots/balance/combat-audit.<label>.json
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w):/, '$1:')), '..');
const label = process.argv[2] || 'current';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// 项目 package.json 未声明 type:module，src/*.js 被 Node 当 CommonJS。
// 与 economy-audit.mjs 同口径：剥掉 import/export 后用 Function 注入。
const DATA = new Function(`${read('public/src/data.js').replace(/^export\s+/gm, '')}
  return { CHAMPIONS, ENEMIES, XP_PER_LEVEL, MAX_LEVEL, ITEMS };`)();
const { CHAMPIONS, ENEMIES, XP_PER_LEVEL, MAX_LEVEL, ITEMS } = DATA;
const STATS = new Function('ITEMS', `${read('public/src/stats.js').replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, '')}
  return { computeStats };`)(ITEMS);
const { computeStats } = STATS;
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const sum = (a) => a.reduce((s, x) => s + x, 0);

// 护甲减伤口径与 raid.js:494 / 533 一致
const mit = (armor) => 100 / (100 + Math.max(0, armor || 0));

// 玩家面板：无装备、无符文、无强化，只看英雄基础成长
const LEVELS = [1, 6, 12, 18];
const playerPanels = {};
for (const [id, hero] of Object.entries(CHAMPIONS)) {
  if (!hero?.base) continue;
  playerPanels[id] = LEVELS.map((level) => {
    const s = computeStats({ hero, level, equip: [], runes: new Set(), augments: {} }).stats;
    return {
      level,
      hp: round(s.hp, 0), mp: round(s.mp, 0), ad: round(s.ad, 1),
      ap: round(s.ap, 1), armor: round(s.armor, 1), mr: round(s.mr, 1),
      as: round(s.as, 3), dps: round(s.ad * s.as, 1),
    };
  });
}

// 单位面板：TTK = 玩家纯普攻击杀耗时；TTD = 单位打玩家耗时
const refHero = CHAMPIONS.ashe || CHAMPIONS.garen || Object.values(CHAMPIONS)[0];
const units = Object.entries(ENEMIES).map(([id, e]) => {
  const rows = LEVELS.map((level) => {
    const s = computeStats({ hero: refHero, level, equip: [], runes: new Set(), augments: {} }).stats;
    const playerDps = s.ad * s.as * mit(e.armor);
    const ttk = round(e.hp / Math.max(1, playerDps), 1);
    const unitDps = (e.dmg || 0) / Math.max(0.1, e.atkCd || 1) * mit(s.armor);
    const ttd = unitDps > 0 ? round(s.hp / unitDps, 1) : null;
    return { level, playerDps: round(playerDps, 1), ttk, unitDps: round(unitDps, 1), ttd };
  });
  return {
    id, name: e.name, tier: e.tier ?? null, hp: e.hp, dmg: e.dmg,
    armor: e.armor, mr: e.mr, speed: e.speed, range: e.range, atkCd: e.atkCd,
    xp: e.xp ?? 0, gold: e.gold ?? 0, aggro: e.aggro ?? 0, leash: e.leash ?? 0,
    drop: e.drop, flags: [e.boss && 'boss', e.elite && 'elite', e.hero && 'hero', e.flee && 'flee', e.structure && 'structure', e.fixed && 'fixed'].filter(Boolean),
    rows,
  };
});

// 等级曲线
const levelCurve = {
  maxLevel: MAX_LEVEL,
  totalXpToMax: sum(Array.from({ length: MAX_LEVEL - 1 }, (_, i) => XP_PER_LEVEL(i + 1))),
  perLevel: Array.from({ length: MAX_LEVEL - 1 }, (_, i) => ({ level: i + 1, xp: XP_PER_LEVEL(i + 1), cumulative: sum(Array.from({ length: i + 1 }, (_, j) => XP_PER_LEVEL(j + 1))) })),
};

// 兵线节奏（从 minions.js 正则读取，避免 import 依赖 three.js）
const minSrc = read('public/src/minions.js');
const num = (re, fallback) => { const m = minSrc.match(re); return m ? Number(m[1]) : fallback; };
const wave = {
  interval: num(/WAVE_INTERVAL\s*=\s*(\d+)/, 24),
  firstAt: num(/FIRST_WAVE_AT\s*=\s*(\d+)/, 14),
  cannonEvery: num(/CANNON_EVERY\s*=\s*(\d+)/, 3),
  scaleStepSec: num(/SCALE_STEP_SEC\s*=\s*(\d+)/, 90),
  scalePerStep: num(/SCALE_PER_STEP\s*=\s*([\d.]+)/, 0.16),
  gold: { melee: num(/melee:\s*(\d+)/, 22), ranged: num(/ranged:\s*(\d+)/, 26), cannon: num(/cannon:\s*(\d+)/, 52) },
};
const RAID_TIME = 900;
wave.wavesPerRaid = Math.floor((RAID_TIME - wave.firstAt) / wave.interval) + 1;
wave.minionsPerRaid = wave.wavesPerRaid * 3 + Math.floor(wave.wavesPerRaid / wave.cannonEvery);
wave.goldPerRaidAllLanes = wave.minionsPerRaid * 22; // 单线近战兵基准（不叠加倍率）

// 技能硬编码伤害证据（从 skills.js 抽取含 dmg 的行）
const skillSrc = read('public/src/skills.js').split('\n');
const skillDamageLines = skillSrc
  .map((line, i) => ({ line: i + 1, text: line.trim() }))
  .filter((x) => /dmg\s*[:=]/.test(x.text))
  .slice(0, 400);

const report = {
  label, generatedAt: new Date().toISOString(),
  mitigationFormula: '100/(100+armor)',
  levelCurve, playerPanels, units, wave, skillDamageLines,
};

const outDir = path.join(ROOT, 'shots', 'balance');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `combat-audit.${label}.json`);
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`WROTE ${out}`);
console.log(`units=${units.length} heroes=${Object.keys(playerPanels).length} xpToMax=${levelCurve.totalXpToMax} waves=${wave.wavesPerRaid}`);
