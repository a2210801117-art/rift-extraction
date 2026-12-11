// 纯 Node 经济数值审计：直接从 data.js 取静态数据，输出可前后对比的 JSON。
// 用途：平衡调整前/后各跑一次，量化经验曲线、掉落期望、击杀收益与商店价差。
// 运行：node scripts/economy-audit.mjs [输出标签]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w):/, '$1:')), '..');
const src = fs.readFileSync(path.join(ROOT, 'public/src/data.js'), 'utf8')
  .replace(/^export\s+/gm, '');
const DATA = new Function(`${src}\nreturn { ITEMS, CHAMPIONS, ENEMIES, LOOT_TABLES, CONTAINERS, EXTRACTIONS, AUGMENTS, AUGMENT_LEVELS, RARITY, EQUIP_RARITY_DROP_CHANCES, RAID_TIME, MAX_LEVEL, XP_PER_LEVEL, BACKPACK_SIZE, SAFEBOX_SIZE, EQUIP_SLOTS, QUICK_SLOTS };`)();
const { ITEMS, ENEMIES, LOOT_TABLES, AUGMENTS, AUGMENT_LEVELS, MAX_LEVEL, XP_PER_LEVEL, RAID_TIME, EQUIP_RARITY_DROP_CHANCES } = DATA;

const label = process.argv[2] || 'current';
// --legacy：用 2026-12-07 调整前的稀有度曲线与"全目录补齐"，复现调整前基线。
const legacy = process.argv.includes('--legacy');
const LEGACY_CHANCES = { common: .22, uncommon: .12, rare: .06, epic: .30, legendary: .20, mythic: .10 };
const chances = legacy ? LEGACY_CHANCES : EQUIP_RARITY_DROP_CHANCES;
const OUT = path.join(ROOT, 'shots/balance');
fs.mkdirSync(OUT, { recursive: true });

const sum = (a) => a.reduce((x, y) => x + y, 0);
const round = (v, n = 1) => Number(Number(v).toFixed(n));
const avg = (a) => (a.length ? sum(a) / a.length : 0);
const range = (r) => Math.floor((r[0] + r[1]) / 2);

// 1. 等级曲线
const xpToLevel = [];
let cumulative = 0;
for (let lv = 1; lv < MAX_LEVEL; lv++) {
  cumulative += XP_PER_LEVEL(lv);
  xpToLevel.push({ from: lv, to: lv + 1, need: XP_PER_LEVEL(lv), cumulative });
}
const augmentXp = AUGMENT_LEVELS.map((lv) => {
  const row = xpToLevel.find((r) => r.to === lv);
  return { level: lv, cumulativeXp: row ? row.cumulative : null };
});

// 2. 敌人经济
const mobEconomy = Object.entries(ENEMIES).map(([id, e]) => ({
  id,
  name: e.name,
  tier: e.tier,
  hp: e.hp,
  dmg: e.dmg,
  xp: e.xp || 0,
  gold: e.gold ?? null,
  tierFallbackGold: e.tier * 6,
  goldPerHp: round((e.gold ?? e.tier * 6) / e.hp, 4),
  xpPerHp: round((e.xp || 0) / e.hp, 4),
  boss: !!e.boss,
  elite: !!e.elite,
}));

// 3. 战利品表期望值（按权重解析，模拟 40000 次）
const SIM = 40000;
let seed = 20261207;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = (pool) => {
  const total = sum(pool.map((p) => p.w));
  let x = rnd() * total;
  for (const p of pool) { x -= p.w; if (x <= 0) return p; }
  return pool[pool.length - 1];
};
// 复刻 raid.js rollLoot 的装备稀有度重分配（含"低阶表不补齐高层品质"修正）
const buildWeightedPool = (tb) => {
  const equipEntries = tb.pool.filter((e) => ITEMS[e.id]?.type === 'equip');
  const pool = tb.pool.filter((e) => ITEMS[e.id]?.type !== 'equip').map((e) => ({ ...e }));
  if (equipEntries.length) {
    const equipWeight = equipEntries.reduce((s, e) => s + e.w, 0);
    const catalog = Object.values(ITEMS).filter((i) => i.type === 'equip');
    for (const [rarity, chance] of Object.entries(chances)) {
      let candidates = equipEntries.filter((e) => ITEMS[e.id]?.rarity === rarity);
      if (legacy && !candidates.length) candidates = catalog.filter((i) => i.rarity === rarity).map((i) => ({ id: i.id, w: 1 }));
      const subtotal = candidates.reduce((s, e) => s + e.w, 0);
      if (!subtotal) continue;
      for (const e of candidates) pool.push({ ...e, w: equipWeight * chance * e.w / subtotal });
    }
  }
  return pool;
};
const lootTables = Object.entries(LOOT_TABLES).map(([id, tb]) => {
  const equipRarity = {};
  const weightedPool = buildWeightedPool(tb);
  let goldSum = 0, itemSum = 0, equipCount = 0, mythicCount = 0;
  for (let i = 0; i < SIM; i++) {
    const n = Math.floor(rnd() * (tb.rolls[1] - tb.rolls[0] + 1)) + tb.rolls[0];
    goldSum += Math.floor(rnd() * (tb.gold[1] - tb.gold[0] + 1)) + tb.gold[0];
    for (let j = 0; j < n; j++) {
      const p = pick(weightedPool);
      if (!p.id) continue;
      const def = ITEMS[p.id];
      if (!def) continue;
      const qty = p.qty ? Math.floor(rnd() * (p.qty[1] - p.qty[0] + 1)) + p.qty[0] : 1;
      itemSum += def.price * qty;
      if (def.type === 'equip') {
        equipCount++;
        equipRarity[def.rarity] = (equipRarity[def.rarity] || 0) + 1;
        if (def.rarity === 'mythic' || def.rarity === 'legendary') mythicCount += def.rarity === 'mythic' ? 1 : 0;
      }
    }
  }
  for (const k of Object.keys(equipRarity)) equipRarity[k] = round(equipRarity[k] / SIM, 3);
  return {
    id, name: tb.name, rolls: tb.rolls, goldRange: tb.gold,
    expectedGold: round(goldSum / SIM),
    expectedItemSellValue: round(itemSum / SIM),
    expectedTotalPerOpen: round((goldSum + itemSum) / SIM),
    expectedEquipPerOpen: round(equipCount / SIM, 3),
    mythicPerOpen: round(mythicCount / SIM, 4),
    equipRarityPerOpen: equipRarity,
  };
});

// 4. 商店价差与关键价格
const shopItems = Object.values(ITEMS).filter((it) => it.shop);
const keyIds = ['doran_blade', 'doran_ring', 'doran_shield', 'jungle_knife', 'boots_berserker', 'hp_potion', 'ward', 'recall_scroll', 'infinity_edge', 'rabadon', 'guardian_angel', 'worldbreaker_edge', 'heart_of_the_rift'];
const shop = {
  shopCount: shopItems.length,
  avgBuySellRatio: round(avg(shopItems.map((it) => it.buy / it.price)), 3),
  buySellRatioRange: [round(Math.min(...shopItems.map((it) => it.buy / it.price)), 3), round(Math.max(...shopItems.map((it) => it.buy / it.price)), 3)],
  keyPrices: Object.fromEntries(keyIds.map((id) => [id, { buy: ITEMS[id]?.buy ?? null, sell: ITEMS[id]?.price ?? null }])),
  arbitragePossible: shopItems.some((it) => it.buy < it.price),
};

// 5. 强化经济项
const economyAugments = AUGMENTS.filter((a) => /金币|价值|装备|属性|撤离/.test(a.desc)).map((a) => ({ id: a.id, name: a.name, rarity: a.rarity, desc: a.desc }));

const report = {
  label,
  generatedAt: new Date().toISOString(),
  raidTimeSec: RAID_TIME,
  levelCurve: { maxLevel: MAX_LEVEL, totalXpToMax: cumulative, perLevel: xpToLevel, augmentMilestones: augmentXp },
  mobEconomy,
  lootTables,
  shop,
  economyAugments,
  constants: { backpack: DATA.BACKPACK_SIZE, safeBox: DATA.SAFEBOX_SIZE, equipSlots: DATA.EQUIP_SLOTS, quickSlots: DATA.QUICK_SLOTS },
};
const file = path.join(OUT, `economy-audit.${label}.json`);
fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n');

console.log(JSON.stringify({
  file,
  totalXpToMax: cumulative,
  augmentMilestones: augmentXp,
  loot: lootTables.map((l) => ({ id: l.id, gold: l.expectedGold, items: l.expectedItemSellValue, equip: l.expectedEquipPerOpen, mythic: l.mythicPerOpen })),
  shop,
}, null, 2));
