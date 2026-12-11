// 游戏静态数据：稀有度 / 物品 / 英雄 / 符文 / 敌人 / 战利品表 / 播报

export const RARITY = {
  common: { name: '普通', color: '#9aa4b2', order: 0 },
  uncommon: { name: '优秀', color: '#3ddc84', order: 1 },
  rare: { name: '稀有', color: '#4aa8ff', order: 2 },
  epic: { name: '史诗', color: '#c066ff', order: 3 },
  legendary: { name: '传说', color: '#ffb43c', order: 4 },
  mythic: { name: '大红 · 神话', color: '#ff365d', order: 5 },
};

export const RARITY_KEYS = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
// 装备掉落品质（以该次抽中装备为条件）：白22% / 绿12% / 蓝6% / 紫30% / 金20% / 大红10%。
// 装备总体掉率仍由各 loot table 中装备条目的权重控制。
export const EQUIP_RARITY_DROP_CHANCES = { common: .22, uncommon: .12, rare: .06, epic: .30, legendary: .20, mythic: .10 };
// 商城寻宝芯片：保留装备总掉率，只把装备品质大幅推向金/大红，使用者与敌方遵循同一规则。
export const LUCKY_EQUIP_RARITY_DROP_CHANCES = { common: .03, uncommon: .06, rare: .06, epic: .30, legendary: .30, mythic: .25 };

// ---------- 属性说明 ----------
export const STAT_NAMES = {
  ad: '攻击力',
  ap: '法术强度',
  as: '攻击速度',
  crit: '暴击率',
  armor: '护甲',
  mr: '魔法抗性',
  hp: '生命值',
  mp: '法力值',
  ms: '移动速度',
  ls: '生命偷取',
  cdr: '技能急速',
  pen: '护甲穿透',
  mpen: '法术穿透',
  hpRegen: '生命回复',
  mpRegen: '法力回复',
  tenacity: '韧性',
};
export const STAT_SUFFIX = {
  as: '%',
  crit: '%',
  ms: '%',
  ls: '%',
  pen: '%',
  mpen: '%',
  hpRegen: '%',
  mpRegen: '%',
  tenacity: '%',
  cdr: '',
};

// ---------- 物品 ----------
// type: equip 装备 / cons 消耗品 / mat 材料 / trophy 收藏品
// price: 出售价；buy: 商店售价（仅 shop=true 的物品可购买）
const E = (id, name, rarity, price, stats, desc, extra = {}) => ({
  id, name, rarity, type: 'equip', price, stats, desc, icon: extra.icon || '⚔️', size: extra.size || RARITY_SIZE[rarity] || { w: 1, h: 1 }, ...extra,
});
const C = (id, name, rarity, price, desc, extra = {}) => ({
  id, name, rarity, type: 'cons', price, desc, icon: extra.icon || '🧪', size: extra.size || { w: 1, h: 1 }, stack: 5, ...extra,
});
const M = (id, name, rarity, price, desc, extra = {}) => ({
  id, name, rarity, type: 'mat', price, desc, icon: extra.icon || '💎', size: extra.size || RARITY_SIZE[rarity] || { w: 1, h: 1 }, stack: 20, ...extra,
});

const RARITY_SIZE = {
  common: { w: 1, h: 1 }, uncommon: { w: 1, h: 2 }, rare: { w: 2, h: 2 },
  epic: { w: 2, h: 3 }, legendary: { w: 3, h: 3 }, mythic: { w: 3, h: 6 },
};

export const ITEMS = {};
const add = (it) => {
  it.buy = it.buy ?? Math.round(it.price * 1.5);
  ITEMS[it.id] = it;
  return it;
};

// 基础 / 商店装备
add(E('doran_blade', '多兰之刃', 'common', 150, { ad: 10, hp: 80, ls: 3 }, '新手出门装，攻守兼备。', { icon: '🗡️', shop: true, buy: 300 }));
add(E('doran_ring', '多兰之戒', 'common', 150, { ap: 18, hp: 90, mpRegen: 20 }, '法师出门装。', { icon: '💍', shop: true, buy: 300 }));
add(E('doran_shield', '多兰之盾', 'common', 150, { hp: 120, hpRegen: 0.5 }, '战士出门装。', { icon: '🛡️', shop: true, buy: 300 }));
// 打野刀：对野怪造成 200% 伤害，并提升清野续航。用户指定的核心装备。
add(E('jungle_knife', '猎手短刃', 'uncommon', 260, { ad: 8, ls: 4 }, '打野出门装。对普通野怪伤害提升至 160%，对虚空精英仅提升 18%，击杀野怪额外回复生命。', {
  icon: '🔱', shop: true, buy: 800, junglePower: 1.6, jungleLifesteal: 0.25,
}));
add(E('boots_berserker', '狂战士胫甲', 'uncommon', 320, { as: 35, ms: 12 }, '大幅提升攻击速度。', { icon: '👢', shop: true }));
add(E('boots_sorcerer', '法师之靴', 'uncommon', 320, { mpen: 18, ms: 12 }, '提升法术穿透。', { icon: '👞', shop: true }));
add(E('boots_steel', '铁板靴', 'uncommon', 320, { armor: 25, ms: 12 }, '提升护甲。', { icon: '🥾', shop: true }));
add(E('boots_mercury', '水银之靴', 'uncommon', 320, { mr: 25, tenacity: 30, ms: 12 }, '提升魔抗与韧性。', { icon: '🩴', shop: true }));
add(E('long_sword', '长剑', 'common', 120, { ad: 12 }, '基础攻击力。', { icon: '🔪', shop: true, buy: 200 }));
add(E('amp_tome', '增幅典籍', 'common', 120, { ap: 20 }, '基础法术强度。', { icon: '📘', shop: true, buy: 200 }));
add(E('cloth_armor', '布甲', 'common', 120, { armor: 18 }, '基础护甲。', { icon: '🧥', shop: true, buy: 200 }));
add(E('null_mantle', '负极斗篷', 'common', 120, { mr: 20 }, '基础魔法抗性。', { icon: '🧣', shop: true, buy: 200 }));
add(E('ruby_crystal', '红水晶', 'common', 150, { hp: 180 }, '基础生命值。', { icon: '♦️', shop: true, buy: 250 }));

// 物理
add(E('infinity_edge', '无尽之刃', 'legendary', 2100, { ad: 60, crit: 25 }, '暴击伤害提升 40%。', { icon: '🗡️', critDmg: 0.4 }));
add(E('trinity_force', '三相之力', 'legendary', 2000, { ad: 45, as: 33, hp: 333, ms: 5, cdr: 15 }, '普攻附带 60% 攻击力的额外物理伤害。', { icon: '🔱', onhitAd: 0.6 }));
add(E('botrk', '破败王者之刃', 'epic', 1700, { ad: 40, as: 25, ls: 10 }, '普攻附带目标当前生命值 6% 的额外物理伤害（对 Boss 仅 1.5%）。', { icon: '🦇', onhitCurHp: 0.06 }));
add(E('bloodthirster', '饮血剑', 'epic', 1800, { ad: 55, ls: 18 }, '高额生命偷取。', { icon: '🩸' }));
add(E('phantom_dancer', '幻影之舞', 'epic', 800, { as: 30, crit: 25, ms: 7 }, '攻速与暴击兼备。', { icon: '💃' }));
add(E('black_cleaver', '黑色切割者', 'epic', 1600, { ad: 40, hp: 400, cdr: 20, pen: 25 }, '护甲穿透。', { icon: '🪓' }));
add(E('collector', '收集者', 'epic', 1600, { ad: 55, crit: 20 }, '对生命值低于 10% 的敌人造成额外 15% 伤害。', { icon: '🎯', execute: 0.1 }));
add(E('serylda', '赛瑞尔达的怨恨', 'epic', 1500, { ad: 45, pen: 30 }, '普攻与技能会减速敌人 30%，持续 1.5 秒。', { icon: '❄️', slowOnHit: 0.3 }));
add(E('lord_dominik', '多米尼克领主的致意', 'epic', 1650, { ad: 45, crit: 25, pen: 35 }, '对付高护甲目标。', { icon: '🏹' }));
add(E('maw', '玛莫提乌斯之噬', 'epic', 1500, { ad: 40, mr: 50 }, '生命值低于 35% 时获得 300 点魔法护盾（冷却 90 秒）。', { icon: '🐉', shieldLow: 300 }));
add(E('death_dance', '死亡之舞', 'epic', 1650, { ad: 55, armor: 45 }, '受到的伤害降低 12%。', { icon: '💀', dmgReduce: 0.12 }));
add(E('frost_hammer', '冰霜之锤', 'epic', 1500, { ad: 30, hp: 550 }, '普攻减速敌人 25%。', { icon: '🔨', slowOnHit: 0.25 }));
add(E('ghostblade', '幽梦之灵', 'epic', 1450, { ad: 55, ms: 10, cdr: 10, pen: 10 }, '移速与穿透。', { icon: '👻' }));
add(E('eclipse', '星蚀', 'epic', 1500, { ad: 60, hp: 300 }, '技能命中后获得 120 点护盾（冷却 12 秒）。', { icon: '🌘', shieldOnSkill: 120 }));
add(E('divine_sunderer', '神圣分离者', 'epic', 1900, { ad: 40, hp: 300, as: 20 }, '普攻附带 80% 攻击力的额外伤害。', { icon: '✨', onhitAd: 0.8 }));
add(E('guinsoo', '鬼索的狂暴之刃', 'epic', 1550, { ad: 30, ap: 30, as: 30 }, '普攻每次叠加 6% 攻速，最多 5 层。', { icon: '🔥', stackAs: 6 }));
add(E('nashor_tooth', '纳什之牙', 'epic', 1500, { ap: 80, as: 40 }, '攻速与法强。', { icon: '🦷' }));
add(E('guardian_angel', '守护天使', 'legendary', 2200, { ad: 40, armor: 40 }, '受到致命伤害时原地复活并恢复 50% 生命（每局 1 次）。', { icon: '🪽', revive: true }));
add(E('worldbreaker_edge', '大红 · 世界裂隙', 'mythic', 8500, { ad: 115, crit: 30, pen: 45, hp: 450 }, '大红级传说武器。普攻命中会撕开裂隙，额外造成 120 点真实伤害（每 2 秒一次）。', { icon: '🟥', size: { w: 3, h: 6 }, trueDamage: 120, trueDamageCd: 2 }));
add(E('night_edge', '夜之锋刃', 'epic', 1500, { ad: 55, hp: 250 }, '每隔 60 秒获得一层可抵挡一次技能的护盾。', { icon: '🌙', spellShield: true }));
add(E('stormrazor', '岚切', 'rare', 1300, { ad: 45, as: 25, crit: 20 }, '均衡的射手装备。', { icon: '⚡' }));
add(E('rapid_fire', '疾射火炮', 'rare', 800, { as: 35, crit: 20, ms: 5 }, '攻速与暴击。', { icon: '🎇' }));

// 法系
add(E('rabadon', '灭世者的死亡之帽', 'legendary', 2300, { ap: 120 }, '法术强度额外提升 30%。', { icon: '🎩', apMul: 0.3 }));
add(E('heart_of_the_rift', '大红 · 裂隙之心', 'mythic', 9000, { hp: 1400, armor: 110, mr: 110, cdr: 25 }, '大红级传说护具。受到致命伤害时原地复活并恢复 50% 生命（每局一次）。', { icon: '🔴', size: { w: 3, h: 6 }, revive: true }));
add(E('ludens', '卢登的伙伴', 'epic', 1700, { ap: 80, cdr: 10, mp: 500 }, '技能命中时对目标及周围造成额外 60 魔法伤害（冷却 6 秒）。', { icon: '🔮', splash: 60 }));
add(E('void_staff', '虚空之杖', 'epic', 1600, { ap: 70, mpen: 40 }, '大量法术穿透。', { icon: '🪄' }));
add(E('zhonya', '中娅沙漏', 'epic', 1650, { ap: 65, armor: 45 }, '生命值低于 30% 时进入 2 秒无敌（冷却 120 秒）。', { icon: '⏳', stasis: true }));
add(E('morello', '莫雷洛秘典', 'epic', 1550, { ap: 80, hp: 350, mpen: 10 }, '造成伤害施加重伤：目标受到的治疗降低 40%。', { icon: '📕', grievous: true }));
add(E('rylais', '瑞莱的冰晶节杖', 'epic', 1500, { ap: 65, hp: 350 }, '技能会减速敌人 30%。', { icon: '🧊', slowOnSkill: 0.3 }));
add(E('rod_of_ages', '时光之杖', 'epic', 1550, { ap: 60, hp: 350, mp: 400 }, '法强、生命与法力。', { icon: '🕰️' }));
add(E('lich_bane', '巫妖之祸', 'epic', 1650, { ap: 100, cdr: 10 }, '施放技能后，下一次普攻附带 60% 法强的额外魔法伤害。', { icon: '💠', spellblade: 0.6 }));
add(E('infinity_orb', '无限法球', 'epic', 1700, { ap: 80, mp: 500, cdr: 10 }, '技能可以暴击。', { icon: '🪐', skillCrit: true }));
add(E('banshee', '女妖面纱', 'epic', 1500, { ap: 45, mr: 50 }, '每隔 60 秒获得一层可抵挡一次技能的护盾。', { icon: '🪞', spellShield: true }));
add(E('liandry', '兰德里的折磨', 'epic', 1550, { ap: 70, hp: 300 }, '技能命中后灼烧目标 3 秒。', { icon: '🔥', burnOnSkill: 40 }));
add(E('archangel', '大天使之杖', 'rare', 650, { ap: 60, mp: 600, mpRegen: 30 }, '法力与法强。', { icon: '👼' }));
add(E('cosmic_drive', '星界驱驰', 'rare', 1300, { ap: 70, hp: 250, cdr: 20 }, '技能急速。', { icon: '🌌' }));

// 防御
add(E('randuin', '兰顿之兆', 'epic', 1500, { armor: 75, hp: 350, cdr: 10 }, '被普攻命中时使攻击者减速 20%。', { icon: '🛡️', slowAttackers: 0.2 }));
add(E('thornmail', '荆棘之甲', 'epic', 1400, { armor: 80, hp: 150 }, '被普攻命中时反弹 20% 攻击力的魔法伤害。', { icon: '🌵', thorns: 0.2 }));
add(E('sunfire', '日炎圣盾', 'epic', 1500, { hp: 450, armor: 50 }, '每秒灼烧周围敌人 30 点魔法伤害。', { icon: '☀️', auraDmg: 30 }));
add(E('spirit_visage', '振奋盔甲', 'epic', 1500, { hp: 450, mr: 55, hpRegen: 0.8 }, '生命回复与魔抗。', { icon: '🎽' }));
add(E('steraks', '斯特拉克的挑战护手', 'epic', 1550, { ad: 40, hp: 400 }, '生命值低于 35% 时获得 350 点护盾（冷却 90 秒）。', { icon: '🧤', shieldLow: 350 }));
add(E('warmog', '狂徒铠甲', 'epic', 1550, { hp: 750, hpRegen: 1.5 }, '大量生命值与回复。', { icon: '❤️' }));
add(E('deadman', '亡者的板甲', 'epic', 1400, { hp: 450, armor: 50, ms: 5 }, '生命与护甲。', { icon: '🪨' }));
add(E('frozen_heart', '冰霜之心', 'epic', 1400, { armor: 90, cdr: 15 }, '高额护甲。', { icon: '💙' }));
add(E('abyssal', '深渊面具', 'epic', 1450, { hp: 450, mr: 60 }, '高额魔抗。', { icon: '🌀' }));
add(E('locket', '钢铁烈阳之匣', 'rare', 1250, { hp: 300, armor: 30, mr: 30 }, '均衡的双抗。', { icon: '🔆' }));
add(E('force_nature', '振奋之力', 'rare', 1250, { hp: 350, mr: 50, ms: 5 }, '生命与魔抗。', { icon: '🌿' }));
add(E('mercurial', '水银饰带', 'rare', 450, { mr: 30, tenacity: 30 }, '提升韧性与魔抗。', { icon: '🧪' }));

// 消耗品
add(C('hp_potion', '生命药水', 'common', 25, '立即恢复 150 点生命值。', { icon: '🧪', shop: true, buy: 50, use: { heal: 150 } }));
add(C('mp_potion', '清醒药剂', 'common', 25, '立即恢复 200 点法力值。', { icon: '💧', shop: true, buy: 50, use: { mana: 200 } }));
add(C('elixir_iron', '钢铁合剂', 'uncommon', 90, '120 秒内获得 35 护甲与魔法抗性。', { icon: '🛡️', shop: true, buy: 150, use: { buff: 'iron' } }));
add(C('elixir_sorcery', '巫术合剂', 'uncommon', 90, '120 秒内获得 45 法术强度与 15% 法穿。', { icon: '🔮', shop: true, buy: 150, use: { buff: 'sorcery' } }));
add(C('elixir_wrath', '愤怒合剂', 'uncommon', 90, '120 秒内获得 30 攻击力与 15% 攻速。', { icon: '💢', shop: true, buy: 150, use: { buff: 'wrath' } }));
add(C('ward', '侦查图腾', 'uncommon', 60, '在脚下放置一个侦查守卫，揭示周围 45 米内的敌人，持续 90 秒。', { icon: '👁️', shop: true, buy: 100, use: { ward: true }, stack: 3 }));
add(C('recall_scroll', '回城卷轴', 'rare', 180, '立即开始回城引导（5 秒），回到己方泉水。', { icon: '📜', shop: true, buy: 300, use: { recall: true }, stack: 2 }));
add(C('hextech_luck_chip', '海克斯寻宝芯片', 'rare', 180, '使用后，接下来 4 个含装备池的容器搜索中装备掉落权重翻倍；抽中装备时品质为白 3% / 绿 6% / 蓝 6% / 紫 30% / 金 30% / 大红 25%。最多储存 12 次。', { icon: '💠', shop: true, buy: 420, use: { lootLuckContainers: 4 }, stack: 3 }));

// 材料 / 收藏品（只能出售）
add(M('essence_shard', '精粹碎片', 'common', 40, '分解装备得到的碎片。', { icon: '🔹' }));
add(M('blue_essence', '蓝色精粹', 'uncommon', 90, '可用于解锁英雄的精粹。', { icon: '💠' }));
add(M('rune_dust', '符文碎片', 'common', 70, '符文系统的边角料。', { icon: '🔸' }));
add(M('magic_dust', '魔法粉尘', 'common', 55, '附魔用的基础材料。', { icon: '✨' }));
add(M('wolf_fang', '暗影狼牙', 'common', 85, '锋利的狼牙。', { icon: '🦷' }));
add(M('bird_feather', '锋喙鸟羽', 'common', 75, '轻盈的羽毛。', { icon: '🪶' }));
add(M('frog_leg', '魔沼蛙腿', 'uncommon', 110, '还在微微抽动。', { icon: '🐸' }));
add(M('stone_core', '石甲虫核心', 'uncommon', 150, '坚硬的石头核心。', { icon: '🪨' }));
add(M('crab_shell', '河道蟹壳', 'uncommon', 160, '带水渍的蟹壳。', { icon: '🦀' }));
add(M('red_ember', '红 Buff 余烬', 'rare', 280, '熔渣巨像留下的余烬。', { icon: '🔥' }));
add(M('blue_essence_core', '蓝 Buff 精华', 'rare', 280, '苍蓝雕纹魔像的精华。', { icon: '💧' }));
add(M('void_crystal', '虚空晶石', 'rare', 380, '被虚空侵蚀的晶体。', { icon: '🔮' }));
add(M('hextech_crystal', '海克斯水晶', 'rare', 320, '海克斯科技的核心材料。', { icon: '💎' }));
add(M('turret_plate', '防御塔镀层', 'rare', 300, '从防御塔上剥落的镀层。', { icon: '🧱' }));
add(M('summoner_badge', '召唤师徽章', 'uncommon', 220, '某位召唤师遗落的徽章。', { icon: '🎖️' }));
add(M('ancient_coin', '远古硬币', 'uncommon', 180, '恕瑞玛的古币。', { icon: '🪙' }));
add(M('void_eye', '虚空之眼', 'epic', 450, '仍然在转动。', { icon: '👁️' }));
add(M('hero_shard', '英雄碎片', 'rare', 350, '集齐可解锁英雄。', { icon: '🧩' }));
add(M('skin_shard', '皮肤碎片', 'epic', 600, '可以合成皮肤。', { icon: '🎨' }));
add(M('emote_trophy', '限定表情', 'epic', 480, '一个稀有的表情。', { icon: '😎' }));
add(M('portal_key', '传送门钥匙', 'epic', 520, '能打开海克斯传送门。', { icon: '🗝️' }));
add(M('dragon_scale', '亚龙鳞片', 'epic', 900, '元素亚龙脱落的鳞片。', { icon: '🐉' }));
add(M('champion_cup', '冠军奖杯碎片', 'legendary', 1500, '全球总决赛奖杯的一角。', { icon: '🏆' }));
add(M('baron_fang', '纳什男爵之牙', 'legendary', 2600, '峡谷最强生物的牙齿。', { icon: '🦷' }));
add(M('baron_ichor', '男爵之血', 'epic', 800, '蕴含着虚空之力。', { icon: '🩸' }));

// ---------- 英雄 ----------
export const CHAMPIONS = {
  ezreal: {
    id: 'ezreal',
    name: '伊泽瑞尔',
    title: '探险家',
    role: '射手',
    color: 0x3fb6ff,
    accent: 0xffd34d,
    icon: '🏹',
    desc: '远程技能型射手。技能命中可缩短冷却，适合灵活游击与远程收割。',
    base: { hp: 600, mp: 380, ad: 64, armor: 24, mr: 30, as: 0.68, ms: 11, range: 26 },
    growth: { hp: 95, mp: 50, ad: 3.2, armor: 4, mr: 1.3, as: 2.5 },
    attackType: 'ranged',
    projSpeed: 62,
    projColor: 0xffe27a,
    skills: {
      q: { name: '秘术射击', icon: '🎯', cd: 4.5, cost: 30, desc: '发射一枚能量弹，造成 52 + 95% AD + 25% AP 的物理伤害。命中后缩短所有技能 1.0 秒冷却并回复 10 法力。' },
      w: { name: '精华跃动', icon: '🟡', cd: 9, cost: 45, desc: '发射一枚法球标记敌人，0.3 秒后可用普攻或技能引爆，造成 30 + 20% AP 直伤与 70 + 45% AP 引爆伤害，回复 30 法力。' },
      e: { name: '奥术跃迁', icon: '🌀', cd: 13, cost: 70, desc: '向准星方向瞬间位移一段距离，并使下一次普攻附带 50 + 55% AD + 25% AP 的魔法伤害。' },
      r: { name: '精准弹幕', icon: '🌟', cd: 60, cost: 100, desc: '引导 1 秒后射出贯穿全图的能量箭，对沿途所有敌人造成 350 + 100% AD + 90% AP 的魔法伤害。' },
    },
  },
  teemo: {
    id: 'teemo',
    name: '提莫',
    title: '迅捷斥候',
    role: '射手 / 法师',
    color: 0x7ed957,
    accent: 0xff5fa2,
    icon: '🍄',
    desc: '陷阱与持续伤害专家。静止不动可隐身，蘑菇能封锁路口、伏击追兵。',
    base: { hp: 610, mp: 340, ad: 63, armor: 26, mr: 30, as: 0.7, ms: 11.2, range: 22 },
    growth: { hp: 95, mp: 45, ad: 3, armor: 4, mr: 1.3, as: 2.5 },
    attackType: 'ranged',
    projSpeed: 55,
    projColor: 0x9dff6a,
    skills: {
      q: { name: '致盲吹箭', icon: '🎋', cd: 7, cost: 40, desc: '吹出一支毒箭，造成 118 + 70% AP + 50% AD 的魔法伤害，并使目标致盲 2.5 秒（普攻落空）。' },
      w: { name: '小莫快跑', icon: '💨', cd: 12, cost: 40, desc: '3 秒内移动速度提升 45%。' },
      e: { name: '种蘑菇', icon: '🍄', cd: 9, cost: 50, desc: '在脚下放置一个蘑菇陷阱。敌人踩中后爆炸，造成 80 + 45% AP 的魔法伤害并减速 40%，持续 3 秒。场上最多存在 10 个。' },
      r: { name: '蘑菇弹幕', icon: '💥', cd: 45, cost: 80, desc: '向准星方向投掷一枚孢子弹，落地后分裂出 4 个蘑菇散落在周围。' },
    },
  },
  lux: {
    id: 'lux',
    name: '拉克丝',
    title: '光辉女郎',
    role: '法师',
    color: 0xf7e38a,
    accent: 0xffffff,
    icon: '✨',
    desc: '远程爆发法师。拥有禁锢、护盾与大范围激光，清场与远程狙击能力极强。',
    base: { hp: 560, mp: 480, ad: 62, armor: 22, mr: 30, as: 0.66, ms: 10.8, range: 28 },
    growth: { hp: 88, mp: 60, ad: 2.6, armor: 4, mr: 1.3, as: 2.2 },
    attackType: 'mage',
    projSpeed: 58,
    projColor: 0xfff6c2,
    skills: {
      q: { name: '光之束缚', icon: '💛', cd: 8, cost: 50, desc: '发射一个光球，禁锢命中的第一个敌人 1.75 秒（对首领与防御塔无效），造成 132 + 65% AP 的魔法伤害。' },
      w: { name: '曲光屏障', icon: '🛡️', cd: 11, cost: 60, desc: '获得 100 + 60% AP 的护盾，持续 3 秒。' },
      e: { name: '透光奇点', icon: '🔆', cd: 8, cost: 65, desc: '在准星位置制造一个光区，0.7 秒后爆炸，对范围内敌人造成 130 + 80% AP 的魔法伤害并减速 35%。' },
      r: { name: '终极闪光', icon: '🌈', cd: 50, cost: 100, desc: '引导 1 秒后发射一道贯穿直线的激光，造成 300 + 110% AP 的魔法伤害。' },
    },
  },
  garen: {
    id: 'garen',
    name: '盖伦',
    title: '德玛西亚之力',
    role: '战士',
    color: 0x4f7dff,
    accent: 0xffd34d,
    icon: '🗡️',
    desc: '近战重装战士。无需法力，拥有加速、减伤、旋风斩与处决大招。',
    base: { hp: 720, mp: 0, ad: 66, armor: 38, mr: 32, as: 0.68, ms: 12, range: 6 },
    growth: { hp: 120, mp: 0, ad: 4.5, armor: 5, mr: 2, as: 2.5 },
    attackType: 'melee',
    projSpeed: 0,
    projColor: 0x9ec5ff,
    skills: {
      q: { name: '致命打击', icon: '⚡', cd: 7, cost: 0, desc: '3 秒内移速提升 35%，下一次普攻造成 60 + 140% AD 的物理伤害并沉默目标 1.5 秒。' },
      w: { name: '勇气', icon: '🛡️', cd: 14, cost: 0, desc: '3 秒内受到的伤害降低 40%，并获得 30 护甲与魔法抗性。' },
      e: { name: '审判', icon: '🌪️', cd: 8, cost: 0, desc: '旋转大剑 3 秒，每 0.25 秒对周围敌人造成 30% AD + 10 的物理伤害，期间可以移动。' },
      r: { name: '德玛西亚正义', icon: '⚔️', cd: 55, cost: 0, desc: '召唤德玛西亚之力制裁准星附近的敌人，造成 200 + 目标已损失生命值 30% 的真实伤害（对首领伤害减半）。' },
    },
  },
};
// 新增六名可选角色，沿用成熟职业模板的战斗规则并替换角色身份与基础数值。
const addChampionVariant = (id, source, name, title, role, color, accent, icon, desc, stats = {}, skillLabels = {}) => {
  const template = CHAMPIONS[source];
  const { projColor = template.projColor, ...baseStats } = stats;
  CHAMPIONS[id] = {
    ...template,
    id, name, title, role, color, accent, icon, desc, projColor,
    base: { ...template.base, ...baseStats },
    growth: { ...template.growth },
    skills: Object.fromEntries(Object.entries(template.skills).map(([key, skill]) => [key, { ...skill, ...(skillLabels[key] || {}) }])),
  };
};
addChampionVariant('ashe', 'ezreal', '艾希', '寒冰射手', '射手', 0x87b8dd, 0x9cecff, '🏹', '冰霜弓手，擅长远程压制与持续输出。', { hp: 590, range: 27, projColor: 0x9cecff }, {
  q: { name: '射手专注', icon: '❄️', desc: '冰晶箭快速连射。' }, w: { name: '万箭齐发', icon: '🌨️', desc: '向前方扇形射出冰箭。' }, e: { name: '鹰击长空', icon: '🦅', desc: '释放侦察脉冲，展示冰霜视野。' }, r: { name: '魔法水晶箭', icon: '🏹', desc: '射出长距离冰晶箭并击晕命中目标。' },
});
addChampionVariant('jinx', 'ezreal', '金克丝', '暴走萝莉', '射手', 0xe95d9a, 0x67eaff, '💥', '高机动火力手，依靠连续攻击快速清场。', { hp: 580, ad: 64, range: 25, projColor: 0x67eaff }, {
  q: { name: '枪炮切换', icon: '🔫', desc: '以高速弹丸攻击目标。' }, w: { name: '震荡电磁波', icon: '⚡', desc: '发射高速蓝色电磁弹。' }, e: { name: '嚼火者手雷', icon: '💣', desc: '投掷粉色陷阱并短暂禁锢。' }, r: { name: '超究极死神飞弹', icon: '🚀', desc: '发射火箭，落点引发大范围爆炸。' },
});
addChampionVariant('ahri', 'lux', '阿狸', '九尾妖狐', '法师 / 刺客', 0xf1e4d3, 0xd86a73, '🦊', '灵巧法师，以灵能法球与快速位移周旋战场。', { hp: 575, ms: 11.5, range: 26, projColor: 0x70e8df }, {
  q: { name: '欺诈宝珠', icon: '🔮', desc: '投出靈能宝珠并汲取命中目标的精魄。' }, w: { name: '妖异狐火', icon: '🔥', desc: '释放环绕自身的三团狐火。' }, e: { name: '魅惑妖术', icon: '💗', desc: '射出灵魄并禁锢命中目标。' }, r: { name: '灵魄突袭', icon: '✨', desc: '向前灵动突进并释放灵能。' },
});
addChampionVariant('annie', 'lux', '安妮', '黑暗之女', '法师', 0x704399, 0xff873c, '🔥', '火焰法师，使用范围法术快速压制敌人。', { hp: 600, mp: 460, range: 23, projColor: 0xff873c }, {
  q: { name: '碎裂之火', icon: '🔥', desc: '发射一团追踪火焰。' }, w: { name: '焚烧', icon: '🌋', desc: '向目标区域扇形喷出火焰。' }, e: { name: '熔岩护盾', icon: '🛡️', desc: '获得火焰护盾。' }, r: { name: '提伯斯之怒', icon: '🐻', desc: '召唤泰迪熊形火焰冲击目标区域。' },
});
addChampionVariant('leona', 'garen', '蕾欧娜', '曙光女神', '坦克 / 战士', 0xb75c4d, 0xffc64f, '☀️', '日耀重装战士，护盾与近身控制兼备。', { hp: 760, armor: 42, range: 6, projColor: 0xffc64f }, {
  q: { name: '破晓之盾', icon: '🛡️', desc: '以盾与剑打出近身日耀震击。' }, w: { name: '日蚀', icon: '☀️', desc: '展开日耀护盾并震荡周围敌人。' }, e: { name: '天顶之刃', icon: '🌟', desc: '沿直线突进并束缚敌人。' }, r: { name: '日炎耀斑', icon: '🌞', desc: '在目标区域召下太阳耀斑。' },
});
addChampionVariant('pyke', 'garen', '派克', '血港鬼影', '刺客', 0x384354, 0x43d8c6, '🗡️', '深海刺客，快速突进并收割虚弱目标。', { hp: 600, ad: 68, armor: 28, ms: 12.5, range: 7, projColor: 0x43d8c6 }, {
  q: { name: '透骨尖钉', icon: '🪝', desc: '向前投出幽绿钩刃。' }, w: { name: '幽潭潜行', icon: '🌫️', desc: '化作海雾迅速游移。' }, e: { name: '魅影浪洄', icon: '🌊', desc: '留下水影并向前突袭。' }, r: { name: '涌泉之恨', icon: '✖️', desc: '标记并处决目标区域中的敌人。' },
});
export const CHAMPION_ORDER = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];

// Relaxed cooldown pacing for a fifteen-minute, fight-forward extraction run.
// The champion identity remains familiar while each kit gets more frequent turns.
const CASUAL_COOLDOWNS = {
  ezreal:{q:3.2,w:6.5,e:9,r:35}, teemo:{q:4.5,w:7.5,e:6.5,r:28},
  lux:{q:5.5,w:7.5,e:5.5,r:32}, garen:{q:4.5,w:9,e:6,r:34},
  ashe:{q:3.5,w:6,e:8,r:30}, jinx:{q:3.2,w:5.5,e:7,r:28},
  ahri:{q:4,w:7,e:6.5,r:28}, annie:{q:3.6,w:6.5,e:7,r:28},
  leona:{q:4,w:7.5,e:8,r:30}, pyke:{q:4,w:8,e:7.5,r:30},
};
for(const [heroId,cds] of Object.entries(CASUAL_COOLDOWNS)){
  const hero=CHAMPIONS[heroId];
  if(!hero)continue;
  for(const [key,cd] of Object.entries(cds))if(hero.skills[key])hero.skills[key].cd=cd;
  if(hero.base.mp>0)for(const skill of Object.values(hero.skills))skill.cost=Math.round(skill.cost*.88);
}

// ---------- 符文 ----------
// slot: key 基石 / minor 小符文
export const RUNES = {
  // 精密
  press_attack: { name: '强攻', tree: '精密', slot: 'key', icon: '🎯', desc: '连续 3 次普攻命中同一目标后，造成额外 8% 伤害（对同一目标 6 秒内只触发一次）。' },
  lethal_tempo: { name: '致命节奏', tree: '精密', slot: 'key', icon: '🎵', desc: '对英雄或精英造成伤害后，3 秒内攻击速度提升 40%。' },
  conqueror: { name: '征服者', tree: '精密', slot: 'key', icon: '⚔️', desc: '每次命中叠加 3 攻击力或 5 法强（最多 10 层），持续 8 秒；满层时造成伤害的 8% 转化为治疗。' },
  triumph: { name: '凯旋', tree: '精密', slot: 'minor', icon: '🏆', desc: '参与击杀后回复 12% 已损失生命值与 40 法力。' },
  alacrity: { name: '传说：欢欣', tree: '精密', slot: 'minor', icon: '🎻', desc: '攻击速度 +10%。' },
  bloodline: { name: '传说：血统', tree: '精密', slot: 'minor', icon: '🩸', desc: '生命偷取 +6%。' },
  coup_de_grace: { name: '致命一击', tree: '精密', slot: 'minor', icon: '💥', desc: '对生命值低于 40% 的敌人造成 10% 额外伤害。' },
  cut_down: { name: '砍倒', tree: '精密', slot: 'minor', icon: '🪓', desc: '对生命值高于你 30% 的敌人造成 10% 额外伤害。' },
  // 主宰
  electrocute: { name: '电刑', tree: '主宰', slot: 'key', icon: '⚡', desc: '3 秒内用 3 次独立命中命中同一目标时，额外造成 60 + 20% AD + 30% AP 的魔法伤害（冷却 12 秒）。' },
  dark_harvest: { name: '黑暗收割', tree: '主宰', slot: 'key', icon: '🌑', desc: '对生命值低于 50% 的敌人造成伤害时额外造成 40 + 25 × 灵魂数的魔法伤害，击杀英雄或精英获得 1 个灵魂。' },
  cheap_shot: { name: '恶意中伤', tree: '主宰', slot: 'minor', icon: '🗡️', desc: '对处于减速、眩晕或禁锢状态的敌人造成 10% 额外伤害。' },
  eyeball: { name: '眼球收集器', tree: '主宰', slot: 'minor', icon: '👁️', desc: '每次击杀英雄或精英获得 4 攻击力与 6 法强，最多 8 层。' },
  relentless: { name: '无情猎手', tree: '主宰', slot: 'minor', icon: '🏃', desc: '移动速度 +6%。' },
  // 巫术
  comet: { name: '奥术彗星', tree: '巫术', slot: 'key', icon: '☄️', desc: '技能命中敌人时召唤一颗彗星砸向目标，造成 50 + 20% AP 的魔法伤害（冷却 8 秒）。' },
  aery: { name: '召唤：艾黎', tree: '巫术', slot: 'key', icon: '🧚', desc: '普攻与技能命中时，额外造成 15 + 10% AP + 5% AD 的魔法伤害（冷却 3 秒）。' },
  phase_rush: { name: '相位猛冲', tree: '巫术', slot: 'key', icon: '💨', desc: '3 秒内用 3 次命中命中敌人后，3 秒内移动速度提升 30%。' },
  manaflow: { name: '法力流系带', tree: '巫术', slot: 'minor', icon: '🌊', desc: '法力回复 +50%。' },
  transcendence: { name: '超然', tree: '巫术', slot: 'minor', icon: '🔮', desc: '技能急速 +15。' },
  scorch: { name: '焦灼', tree: '巫术', slot: 'minor', icon: '🔥', desc: '技能命中时额外造成 25 魔法伤害（冷却 6 秒）。' },
  // 坚决
  grasp: { name: '不灭之握', tree: '坚决', slot: 'key', icon: '✊', desc: '普攻命中时回复 4% 最大生命值（冷却 4 秒）。' },
  aftershock: { name: '余震', tree: '坚决', slot: 'key', icon: '🌋', desc: '对敌人造成控制效果后，2.5 秒内获得 40 护甲与魔法抗性。' },
  bone_plating: { name: '骸骨镀层', tree: '坚决', slot: 'minor', icon: '🦴', desc: '受到伤害后，接下来 3 次受到的伤害降低 15%（冷却 30 秒）。' },
  conditioning: { name: '调节', tree: '坚决', slot: 'minor', icon: '🏛️', desc: '护甲与魔法抗性 +12。' },
  overgrowth: { name: '过度生长', tree: '坚决', slot: 'minor', icon: '🌳', desc: '最大生命值 +8%。' },
  second_wind: { name: '复苏之风', tree: '坚决', slot: 'minor', icon: '🌬️', desc: '受到伤害后 5 秒内回复 6% 已损失生命值（冷却 20 秒）。' },
  // 启迪
  glacial: { name: '冰川增幅', tree: '启迪', slot: 'key', icon: '🧊', desc: '普攻命中会使敌人减速 25%，持续 2 秒（冷却 5 秒）。' },
  perfect_timing: { name: '完美时机', tree: '启迪', slot: 'key', icon: '⏱️', desc: '开局获得一个秒表：生命值低于 30% 时无敌 2 秒（冷却 120 秒）。' },
  biscuits: { name: '饼干配送', tree: '启迪', slot: 'minor', icon: '🍪', desc: '开局额外携带 3 瓶生命药水。' },
  cosmic_insight: { name: '星界洞悉', tree: '启迪', slot: 'minor', icon: '🌠', desc: '技能急速 +10，召唤师技能冷却缩短 25%。' },
  approach_velocity: { name: '行进速率', tree: '启迪', slot: 'minor', icon: '🧭', desc: '生命值低于 50% 时移动速度提升 10%。' },
};
export const RUNE_ORDER = Object.keys(RUNES);
export const RUNE_SLOTS = ['key', 'minor', 'minor', 'minor', 'minor'];

// ---------- 敌人 ----------
export const ENEMIES = {
  wolf: { name: '暗影狼', hp: 260, dmg: 17, armor: 4, mr: 4, speed: 9.5, range: 3.2, atkCd: 1.1, xp: 36, gold: 16, aggro: 15, leash: 30, model: 'wolf', scale: 0.9, drop: 'beast', tier: 1 },
  wolf_alpha: { name: '暗影狼首领', hp: 640, dmg: 24, armor: 8, mr: 8, speed: 9.8, range: 3.6, atkCd: 1.0, xp: 115, gold: 55, aggro: 16, leash: 30, model: 'wolf', scale: 1.3, drop: 'beast', tier: 2 },
  bird: { name: '锋喙鸟', hp: 260, dmg: 14, armor: 2, mr: 2, speed: 10.5, range: 3.0, atkCd: 0.9, xp: 26, gold: 14, aggro: 11, leash: 26, model: 'bird', scale: 0.8, drop: 'beast', tier: 1 },
  frog: { name: '魔沼蛙', hp: 680, dmg: 28, armor: 12, mr: 12, speed: 8.5, range: 3.6, atkCd: 1.4, xp: 82, gold: 48, aggro: 14, leash: 28, model: 'frog', scale: 1.1, drop: 'beast', tier: 2 },
  stone: { name: '石甲虫', hp: 700, dmg: 28, armor: 22, mr: 8, speed: 7.5, range: 3.6, atkCd: 1.5, xp: 125, gold: 60, aggro: 14, leash: 28, model: 'stone', scale: 1.1, drop: 'beast', tier: 2 },
  golem_blue: { name: '苍蓝雕纹魔像', hp: 1450, dmg: 48, armor: 20, mr: 20, speed: 7.5, range: 4.2, atkCd: 1.6, xp: 175, gold: 90, aggro: 15, leash: 30, model: 'golemBlue', scale: 1.35, drop: 'buff', tier: 3, buff: 'blue', elite: true },
  golem_red: { name: '熔渣巨像', hp: 1450, dmg: 52, armor: 20, mr: 20, speed: 7.5, range: 4.2, atkCd: 1.6, xp: 175, gold: 90, aggro: 15, leash: 30, model: 'golemRed', scale: 1.35, drop: 'buff', tier: 3, buff: 'red', elite: true },
  // 河蟹：原 dmg0/aggro0/移速7.5 是零风险白给资源；改为会反击且跑得比玩家快
  crab: { name: '河道蟹', hp: 520, dmg: 16, armor: 14, mr: 14, speed: 13.5, range: 0, atkCd: 3.2, xp: 30, gold: 12, aggro: 8, leash: 18, model: 'crab', scale: 0.9, drop: 'crab', tier: 1, flee: true },
  void_archer: { name: '敌方·艾希', champion: 'ashe', hp: 1900, dmg: 62, armor: 28, mr: 28, speed: 9.5, range: 24, atkCd: 1.05, xp: 260, gold: 180, aggro: 30, leash: 60, model: 'voidArcher', scale: 1.05, drop: 'elite', tier: 4, hero: true, elite: true, projSpeed: 42, projColor: 0xb44cff, ai: 'archer' },
  void_mage: { name: '敌方·拉克丝', champion: 'lux', hp: 1700, dmg: 70, armor: 20, mr: 36, speed: 9, range: 22, atkCd: 1.3, xp: 280, gold: 200, aggro: 30, leash: 60, model: 'voidMage', scale: 1.05, drop: 'elite', tier: 4, hero: true, elite: true, projSpeed: 34, projColor: 0xff4c8a, ai: 'mage' },
  void_assassin: { name: '敌方·派克', champion: 'pyke', hp: 1800, dmg: 72, armor: 34, mr: 28, speed: 11, range: 4, atkCd: 0.85, xp: 320, gold: 240, aggro: 24, leash: 26, model: 'voidAssassin', scale: 1.05, drop: 'elite', tier: 4, hero: true, elite: true, ai: 'assassin' },
  void_knight: { name: '敌方·盖伦', champion: 'garen', hp: 3200, dmg: 110, armor: 55, mr: 45, speed: 8.8, range: 4.6, atkCd: 1.3, xp: 380, gold: 280, aggro: 30, leash: 60, model: 'voidKnight', scale: 1.3, drop: 'elite', tier: 5, hero: true, elite: true, ai: 'knight' },
  baron: { name: '纳什男爵', hp: 20000, dmg: 150, armor: 85, mr: 70, speed: 0, range: 30, atkCd: 2.2, xp: 1500, gold: 600, aggro: 30, leash: 0, model: 'baron', scale: 1, drop: 'baron', tier: 6, boss: true, fixed: true },
  dragon: { name: '元素亚龙', hp: 7500, dmg: 120, armor: 50, mr: 50, speed: 7, range: 26, atkCd: 2.0, xp: 800, gold: 450, aggro: 28, leash: 40, model: 'dragon', scale: 1, drop: 'dragon', tier: 5, boss: true },
  turret: { name: '腐化防御塔', hp: 2400, dmg: 95, armor: 60, mr: 60, speed: 0, range: 26, atkCd: 1.0, xp: 320, gold: 0, aggro: 26, leash: 0, model: 'turret', scale: 1, drop: 'turret', tier: 5, structure: true, fixed: true },
  // 小兵移速 7 -> 3.6：兵线要看得见地走，太快会瞬间冲出玩家视野
  minion: { name: '虚空小兵', hp: 240, dmg: 12, armor: 0, mr: 0, speed: 3.6, range: 16, atkCd: 1.3, xp: 22, aggro: 20, leash: 60, model: 'minion', scale: 0.75, drop: 'minion', tier: 0, projSpeed: 30, projColor: 0xb44cff, ai: 'minion' },
  tibbers: { name: '提伯斯', hp: 560, dmg: 95, armor: 30, mr: 24, speed: 9.5, range: 3.4, atkCd: 1.05, xp: 0, gold: 0, aggro: 25, leash: 0, model: 'tibbers', scale: 1.18, drop: null, tier: 0, ai: 'summon' },
};

// ---------- 战利品表 ----------
// 条目：{ id, w, qty:[min,max] } 或 { gold:[min,max], w }
export const LOOT_TABLES = {
  supply: {
    name: '补给箱',
    rolls: [2, 4],
    gold: [20, 90],
    pool: [
      { id: 'hp_potion', w: 22, qty: [1, 2] },
      { id: 'mp_potion', w: 8, qty: [1, 1] },
      { id: 'essence_shard', w: 16, qty: [1, 3] },
      { id: 'rune_dust', w: 12, qty: [1, 2] },
      { id: 'magic_dust', w: 12, qty: [1, 2] },
      { id: 'blue_essence', w: 9, qty: [1, 2] },
      { id: 'ancient_coin', w: 7, qty: [1, 1] },
      { id: 'summoner_badge', w: 5, qty: [1, 1] },
      { id: 'long_sword', w: 5, qty: [1, 1] },
      { id: 'amp_tome', w: 5, qty: [1, 1] },
      { id: 'cloth_armor', w: 4, qty: [1, 1] },
      { id: 'null_mantle', w: 4, qty: [1, 1] },
      { id: 'ruby_crystal', w: 4, qty: [1, 1] },
      { id: 'ward', w: 5, qty: [1, 1] },
      { id: 'elixir_iron', w: 3, qty: [1, 1] },
      { id: 'elixir_wrath', w: 3, qty: [1, 1] },
      { id: 'elixir_sorcery', w: 3, qty: [1, 1] },
      { id: 'boots_berserker', w: 2, qty: [1, 1] },
      { id: 'boots_steel', w: 2, qty: [1, 1] },
      { id: 'boots_sorcerer', w: 2, qty: [1, 1] },
    ],
  },
  gear: {
    name: '装备箱',
    // 用户反馈"装备爆出来概率太高，太容易神装"：每箱最多 2 件，且高品质权重下调
    rolls: [1, 2],
    gold: [40, 120],
    pool: [
      // 权重整体下调（用户要求降低装备爆率）。成品装变少，白装/消耗品占比自然升高。
      { id: 'hp_potion', w: 18, qty: [1, 2] }, { id: 'ward', w: 8, qty: [1, 1] },
      { id: 'long_sword', w: 12, qty: [1, 1] }, { id: 'amp_tome', w: 12, qty: [1, 1] },
      { id: 'cloth_armor', w: 10, qty: [1, 1] }, { id: 'null_mantle', w: 10, qty: [1, 1] },
      { id: 'ruby_crystal', w: 10, qty: [1, 1] },
      { id: 'boots_berserker', w: 3 }, { id: 'boots_sorcerer', w: 3 }, { id: 'boots_steel', w: 3 }, { id: 'boots_mercury', w: 3 },
      { id: 'stormrazor', w: 2.4 }, { id: 'rapid_fire', w: 2.4 }, { id: 'archangel', w: 2.4 }, { id: 'cosmic_drive', w: 2.4 },
      { id: 'locket', w: 2.4 }, { id: 'force_nature', w: 2.4 }, { id: 'mercurial', w: 2.4 },
      { id: 'ghostblade', w: 1.7 }, { id: 'serylda', w: 1.7 }, { id: 'lord_dominik', w: 1.7 }, { id: 'maw', w: 1.7 },
      { id: 'death_dance', w: 1.7 }, { id: 'frost_hammer', w: 1.7 }, { id: 'eclipse', w: 1.7 }, { id: 'divine_sunderer', w: 1.7 },
      { id: 'guinsoo', w: 1.7 }, { id: 'nashor_tooth', w: 1.7 }, { id: 'ludens', w: 1.7 }, { id: 'void_staff', w: 1.7 },
      { id: 'zhonya', w: 1.7 }, { id: 'morello', w: 1.7 }, { id: 'rylais', w: 1.7 }, { id: 'rod_of_ages', w: 1.7 },
      { id: 'lich_bane', w: 1.7 }, { id: 'liandry', w: 1.7 }, { id: 'randuin', w: 1.7 }, { id: 'thornmail', w: 1.7 },
      { id: 'sunfire', w: 1.7 }, { id: 'spirit_visage', w: 1.7 }, { id: 'steraks', w: 1.7 }, { id: 'warmog', w: 1.7 },
      { id: 'deadman', w: 1.7 }, { id: 'frozen_heart', w: 1.7 }, { id: 'abyssal', w: 1.7 }, { id: 'night_edge', w: 1.7 },
      { id: 'banshee', w: 1.7 }, { id: 'collector', w: 1.7 }, { id: 'black_cleaver', w: 1.7 }, { id: 'phantom_dancer', w: 1.7 },
      { id: 'botrk', w: 1.1 }, { id: 'bloodthirster', w: 1.1 }, { id: 'infinity_orb', w: 1.1 },
      { id: 'infinity_edge', w: 0.34 }, { id: 'trinity_force', w: 0.34 }, { id: 'rabadon', w: 0.34 }, { id: 'guardian_angel', w: 0.34 },
      { id: 'worldbreaker_edge', w: 0.4 }, { id: 'heart_of_the_rift', w: 0.4 },
    ],
  },
  void: {
    name: '虚空秘匣',
    rolls: [2, 3],
    gold: [150, 400],
    pool: [
      { id: 'void_crystal', w: 20, qty: [1, 2] }, { id: 'hextech_crystal', w: 18, qty: [1, 2] }, { id: 'void_eye', w: 12, qty: [1, 1] },
      { id: 'hero_shard', w: 12, qty: [1, 1] }, { id: 'skin_shard', w: 9, qty: [1, 1] }, { id: 'emote_trophy', w: 8, qty: [1, 1] },
      { id: 'portal_key', w: 8, qty: [1, 1] }, { id: 'recall_scroll', w: 6, qty: [1, 1] },
      { id: 'infinity_edge', w: 2 }, { id: 'trinity_force', w: 2 }, { id: 'rabadon', w: 2 }, { id: 'guardian_angel', w: 2 },
      { id: 'ludens', w: 2.5 }, { id: 'zhonya', w: 2.5 }, { id: 'void_staff', w: 2.5 }, { id: 'lich_bane', w: 2.5 },
      { id: 'botrk', w: 2.5 }, { id: 'bloodthirster', w: 2.5 }, { id: 'collector', w: 2.5 }, { id: 'night_edge', w: 2.5 },
      { id: 'warmog', w: 2 }, { id: 'randuin', w: 2 }, { id: 'sunfire', w: 2 }, { id: 'infinity_orb', w: 2 },
      { id: 'long_sword', w: 18 }, { id: 'amp_tome', w: 18 }, { id: 'cloth_armor', w: 18 }, { id: 'boots_steel', w: 12 }, { id: 'boots_sorcerer', w: 12 }, { id: 'stormrazor', w: 10 },
      { id: 'champion_cup', w: 2, qty: [1, 1] },
    ],
  },
  baron: {
    name: '男爵宝库',
    rolls: [4, 5],
    gold: [600, 1200],
    pool: [
      { id: 'baron_fang', w: 10, qty: [1, 1] }, { id: 'baron_ichor', w: 14, qty: [1, 2] }, { id: 'void_eye', w: 12, qty: [1, 2] },
      { id: 'champion_cup', w: 10, qty: [1, 1] }, { id: 'void_crystal', w: 12, qty: [2, 3] }, { id: 'hextech_crystal', w: 12, qty: [2, 3] },
      { id: 'skin_shard', w: 10, qty: [1, 1] }, { id: 'portal_key', w: 8, qty: [1, 1] },
      { id: 'infinity_edge', w: 3 }, { id: 'trinity_force', w: 3 }, { id: 'rabadon', w: 3 }, { id: 'guardian_angel', w: 3 },
      { id: 'zhonya', w: 2.5 }, { id: 'ludens', w: 2.5 }, { id: 'void_staff', w: 2.5 }, { id: 'warmog', w: 2.5 }, { id: 'night_edge', w: 2.5 },
      { id: 'worldbreaker_edge', w: 0.4 }, { id: 'heart_of_the_rift', w: 0.4 },
      { id: 'long_sword', w: 45 }, { id: 'amp_tome', w: 45 }, { id: 'cloth_armor', w: 45 }, { id: 'boots_steel', w: 20 }, { id: 'boots_sorcerer', w: 20 }, { id: 'stormrazor', w: 12 },
    ],
  },
  beast: {
    name: '野兽掉落',
    rolls: [1, 1],
    gold: [10, 40],
    pool: [
      { id: 'wolf_fang', w: 18, qty: [1, 2] }, { id: 'bird_feather', w: 18, qty: [1, 2] }, { id: 'frog_leg', w: 12, qty: [1, 1] },
      { id: 'stone_core', w: 12, qty: [1, 1] }, { id: 'essence_shard', w: 10, qty: [1, 2] }, { id: 'hp_potion', w: 8, qty: [1, 1] },
      { id: 'rune_dust', w: 6, qty: [1, 1] }, { id: 'blue_essence', w: 5, qty: [1, 1] },
    ],
  },
  buff: {
    name: 'Buff 掉落',
    rolls: [2, 2],
    gold: [80, 160],
    pool: [
      { id: 'red_ember', w: 16, qty: [1, 1] }, { id: 'blue_essence_core', w: 16, qty: [1, 1] }, { id: 'void_crystal', w: 6, qty: [1, 1] },
      { id: 'stone_core', w: 10, qty: [1, 2] }, { id: 'blue_essence', w: 10, qty: [1, 2] }, { id: 'hextech_crystal', w: 6, qty: [1, 1] },
      { id: 'hp_potion', w: 8, qty: [1, 2] },
    ],
  },
  crab: { name: '河道蟹掉落', rolls: [1, 1], gold: [25, 55], pool: [{ id: 'crab_shell', w: 12, qty: [1, 1] }, { id: 'blue_essence', w: 8, qty: [1, 2] }, { id: 'ancient_coin', w: 6, qty: [1, 1] }, { id: 'hp_potion', w: 6, qty: [1, 1] }] },
  elite: {
    name: '虚空英雄掉落',
    rolls: [2, 3],
    gold: [120, 320],
    pool: [
      { id: 'void_crystal', w: 16, qty: [1, 2] }, { id: 'void_eye', w: 8, qty: [1, 1] }, { id: 'hero_shard', w: 12, qty: [1, 1] },
      { id: 'hextech_crystal', w: 12, qty: [1, 2] }, { id: 'skin_shard', w: 5, qty: [1, 1] }, { id: 'emote_trophy', w: 5, qty: [1, 1] },
      { id: 'stormrazor', w: 3 }, { id: 'rapid_fire', w: 3 }, { id: 'archangel', w: 3 }, { id: 'cosmic_drive', w: 3 },
      { id: 'locket', w: 3 }, { id: 'force_nature', w: 3 }, { id: 'mercurial', w: 3 },
      { id: 'ghostblade', w: 2.5 }, { id: 'serylda', w: 2.5 }, { id: 'lord_dominik', w: 2.5 }, { id: 'maw', w: 2.5 }, { id: 'death_dance', w: 2.5 },
      { id: 'eclipse', w: 2.5 }, { id: 'divine_sunderer', w: 2.5 }, { id: 'guinsoo', w: 2.5 }, { id: 'nashor_tooth', w: 2.5 },
      { id: 'ludens', w: 2.5 }, { id: 'void_staff', w: 2.5 }, { id: 'zhonya', w: 2.5 }, { id: 'morello', w: 2.5 }, { id: 'rylais', w: 2.5 },
      { id: 'rod_of_ages', w: 2.5 }, { id: 'lich_bane', w: 2.5 }, { id: 'liandry', w: 2.5 }, { id: 'randuin', w: 2.5 }, { id: 'thornmail', w: 2.5 },
      { id: 'sunfire', w: 2.5 }, { id: 'spirit_visage', w: 2.5 }, { id: 'steraks', w: 2.5 }, { id: 'warmog', w: 2.5 }, { id: 'night_edge', w: 2.5 },
      { id: 'banshee', w: 2.5 }, { id: 'collector', w: 2.5 }, { id: 'black_cleaver', w: 2.5 }, { id: 'phantom_dancer', w: 2.5 },
      { id: 'botrk', w: 1.5 }, { id: 'bloodthirster', w: 1.5 }, { id: 'infinity_orb', w: 1.5 },
      { id: 'infinity_edge', w: 0.75 }, { id: 'trinity_force', w: 0.75 }, { id: 'rabadon', w: 0.75 }, { id: 'guardian_angel', w: 0.75 },
      { id: 'long_sword', w: 28 }, { id: 'amp_tome', w: 28 }, { id: 'cloth_armor', w: 28 }, { id: 'boots_steel', w: 16 }, { id: 'boots_sorcerer', w: 16 },
    ],
  },
  dragon: {
    name: '亚龙掉落',
    rolls: [3, 4],
    gold: [400, 700],
    pool: [
      { id: 'dragon_scale', w: 18, qty: [1, 2] }, { id: 'hextech_crystal', w: 12, qty: [2, 3] }, { id: 'void_crystal', w: 10, qty: [1, 2] },
      { id: 'hero_shard', w: 10, qty: [1, 1] }, { id: 'skin_shard', w: 8, qty: [1, 1] }, { id: 'champion_cup', w: 4, qty: [1, 1] },
      { id: 'infinity_edge', w: 2.5 }, { id: 'trinity_force', w: 2.5 }, { id: 'rabadon', w: 2.5 }, { id: 'guardian_angel', w: 2.5 },
      { id: 'warmog', w: 2.5 }, { id: 'bloodthirster', w: 2.5 }, { id: 'ludens', w: 2.5 }, { id: 'zhonya', w: 2.5 },
      { id: 'long_sword', w: 36 }, { id: 'amp_tome', w: 36 }, { id: 'cloth_armor', w: 36 }, { id: 'boots_steel', w: 20 }, { id: 'boots_sorcerer', w: 20 }, { id: 'stormrazor', w: 14 },
    ],
  },
  turret: {
    name: '防御塔掉落',
    rolls: [2, 3],
    gold: [150, 300],
    pool: [
      { id: 'turret_plate', w: 20, qty: [1, 2] }, { id: 'hextech_crystal', w: 10, qty: [1, 2] }, { id: 'summoner_badge', w: 8, qty: [1, 1] },
      { id: 'void_crystal', w: 6, qty: [1, 1] }, { id: 'recall_scroll', w: 5, qty: [1, 1] },
    ],
  },
  minion: { name: '小兵掉落', rolls: [0, 1], gold: [12, 30], pool: [{ id: 'essence_shard', w: 10, qty: [1, 1] }, { id: 'hp_potion', w: 3, qty: [1, 1] }] },
};

// 容器外观
export const CONTAINERS = {
  supply: { name: '补给箱', table: 'supply', searchTime: 2.2, color: 0x8a6a3c, glow: 0x9aa4b2 },
  gear: { name: '装备箱', table: 'gear', searchTime: 3.0, color: 0x4a5a78, glow: 0x4aa8ff },
  void: { name: '虚空秘匣', table: 'void', searchTime: 4.0, color: 0x4a2a6a, glow: 0xc066ff },
  baron: { name: '男爵宝库', table: 'baron', searchTime: 5.0, color: 0x6a4a1a, glow: 0xffb43c },
  airdrop: { name: '海克斯空投舱', table: 'supply', searchTime: 3.8, color: 0x704722, glow: 0xffbd54 },
  corpse: { name: '遗骸', table: 'elite', searchTime: 2.5, color: 0x3a3a3a, glow: 0x4aa8ff },
};

// ---------- 击杀播报 ----------
export const MULTI_KILL = ['', '第一滴血', '双杀', '三杀', '四杀', '五杀'];
export const MULTI_KILL_EN = ['', 'First Blood', 'Double Kill', 'Triple Kill', 'Quadra Kill', 'Penta Kill'];
export const STREAKS = [
  { n: 2, text: '大杀特杀', en: 'Killing Spree' },
  { n: 3, text: '暴走', en: 'Rampage' },
  { n: 4, text: '无人能挡', en: 'Unstoppable' },
  { n: 5, text: '主宰比赛', en: 'Dominating' },
  { n: 6, text: '接近神', en: 'Godlike' },
  { n: 7, text: '超神', en: 'Legendary' },
];

// ---------- 撤离点 ----------
export const EXTRACTIONS = [
  { id: 'enemyFountain', name: '敌方泉水', desc: '抵达敌方泉水并守住撤离引导 · 渡资 500 金币', hold: 6, cost: 500, color: 0xff5a4a },
];

// ---------- 全局常量 ----------
export const RAID_TIME = 15 * 60;

// 本地撤离对局的强化池：按英雄构筑提供每次三选一，不直接复用 Riot 的命名或素材。
export const AUGMENTS = [
  { id: 'heart_of_titan', name: '巨人之心', icon: '♥', rarity: '白', desc: '最大生命值提高 18%。选择时获得相当于最大生命值 12% 的治疗。', color: 0xff6688 },
  { id: 'colossus_form', name: '巨像形态', icon: '⬡', rarity: '棱彩', desc: '身高提高 22%，横向体型与碰撞半径提高 5%，最大生命值提高 10%。', color: 0xffc857 },
  { id: 'long_reach', name: '远域校准', icon: '⌖', rarity: '白', desc: '普攻与飞行道具技能射程提高 18%。', color: 0x76d9ff },
  { id: 'kinetic_rhythm', name: '动能回响', icon: '⟳', rarity: '金', desc: '普攻命中时，Q/E/R 技能各减少 0.35 秒冷却；每 0.35 秒最多触发一次。', buildChanging: true, color: 0x8fffe0 },
  { id: 'arsenal_overdrive', name: '浮游军械', icon: '⚒', rarity: '金', desc: '每第 4 次普攻命中时，双侧翼位同时发射追踪能源弹并造成额外伤害。', buildChanging: true, color: 0xffa85c },
  { id: 'ability_resonance', name: '施法残响', icon: '✦', rarity: '金', desc: '每第 3 次技能命中时生成相位法阵，并在短暂延迟后追加一次回响伤害。', buildChanging: true, color: 0xc69aff },
  { id: 'bounty_hunter', name: '猎手的战利品', icon: '◈', rarity: '白', desc: '成功撤离时额外带出局内金币的 25%（最多 400 金币）；本局阵亡时不生效。', buildChanging: true, color: 0xffe27a },
  { id: 'second_wind', name: '不屈余烬', icon: '✚', rarity: '棱彩', desc: '生命低于 35% 时获得相当于 22% 最大生命的护盾，持续 3 秒（每 45 秒一次）。', buildChanging: true, color: 0xff9c75 },
  { id: 'swift_hands', name: '疾风连击', icon: '»', rarity: '金', desc: '普攻速度提高 12%；连续命中 5 次时，第 5 次命中额外造成 50% 攻击力伤害。', buildChanging: true, color: 0xffdc78 },
  { id: 'extraction_insurance', name: '撤离保价', icon: '▣', rarity: '金', desc: '成功撤离时额外带出 120 金币；本局阵亡时不生效。', buildChanging: true, color: 0x8de6a5 },
  { id: 'oracle_eye', name: '先知之眼', icon: '◉', rarity: '棱彩', desc: '按 Y 拨开战争迷雾，揭示全图敌方英雄与野怪 3 秒；冷却 75 秒。', buildChanging: true, color: 0x8de6ff },
  { id: 'loot_radar', name: '战利品雷达', icon: '⌖', rarity: '金', desc: '每 52 秒透过战争迷雾标记自身 42 米内最近的 3 个未开启补给容器 6 秒；队友同步看到位置，不揭示内容。', buildChanging: true, color: 0x72f4ff },
  { id: 'cargo_broker', name: '高价值托运', icon: '▰', rarity: '金', desc: '成功撤离时，背包战利品估值的 10% 转为额外金币（最多 300）；不计算装备与安全箱，阵亡失效。', buildChanging: true, color: 0xffca72 },
  { id: 'airborne_assault', name: '空中火控', icon: '⌁', rarity: '白', desc: '滞空时普攻伤害提高 10%，弹道或挥击显示青色脉冲。', buildChanging: true, color: 0x6feaff },
  { id: 'double_jump_pulse', name: '跃迁震荡', icon: 'ϟ', rarity: '金', desc: '按 V 触发二段跳时释放脉冲；对视线无遮挡且高度相近的周围敌人造成 28 + 0.18AP 魔法伤害并减速 20%，冷却 12 秒。', buildChanging: true, color: 0x6feaff },
  { id: 'ez_q_afterburn', hero:'ezreal', skill:'q', name:'秘术回涌', icon:'✦', rarity:'白', desc:'Q 命中时额外返还 0.8 秒技能冷却，并迸发奥术能量环。', color:0x68dfff },
  { id: 'teemo_q_venom', hero:'teemo', skill:'q', name:'剧毒针簇', icon:'☠', rarity:'金', desc:'Q 命中后追加 3 秒毒伤，致盲时间延长 0.8 秒。', color:0x9dff6a },
  { id: 'lux_e_supernova', hero:'lux', skill:'e', name:'奇点超新星', icon:'✹', rarity:'棱彩', desc:'E 爆炸范围提高 35%，命中时再绽放一次较小光爆。', color:0xfff2a8 },
  { id: 'garen_e_tempest', hero:'garen', skill:'e', name:'风暴判决', icon:'⟳', rarity:'金', desc:'E 持续时间延长 1 秒至 4 秒，旋风半径扩至 6.0，每跳伤害系数由 30% 降至 24%。', color:0x9ec5ff },
  { id: 'ashe_r_hail', hero:'ashe', skill:'r', name:'永冻追猎', icon:'❄', rarity:'棱彩', desc:'R 命中后对目标周围造成冰霜爆裂伤害，并使周围敌人减速 45%、持续 2 秒。', color:0x9cecff },
  { id: 'jinx_r_blast', hero:'jinx', skill:'r', name:'鱼骨头增压', icon:'🚀', rarity:'金', desc:'R 爆炸半径提高 30%，爆心额外造成一次范围震荡。', color:0xf05dce },
  { id: 'ahri_q_return', hero:'ahri', skill:'q', name:'双生灵珠', icon:'☯', rarity:'白', desc:'Q 命中后额外回复 35 生命并发出返程灵波；返程命中其他敌人造成 Q 基础伤害 40% 的魔法伤害。', color:0x70e8df },
  { id: 'annie_r_tibbers', hero:'annie', skill:'r', name:'提伯斯降临', icon:'🐻', rarity:'棱彩', desc:'R 召唤提伯斯并肩作战 12 秒；选择后提升至 18 秒，并强化其体型、生命与伤害。', buildChanging:true, color:0xff7136 },
  { id: 'leona_r_sunfall', hero:'leona', skill:'r', name:'日冕坠落', icon:'☀', rarity:'金', desc:'R 范围扩大 25%，边缘目标也会受到短暂减速。', color:0xffd35d },
  { id: 'pyke_r_execute', hero:'pyke', skill:'r', name:'深渊收割', icon:'✖', rarity:'棱彩', desc:'R 对低血量目标追加最高 25% 已损失生命值伤害，处决成功后返还 30% 冷却。', color:0x43d8c6 },
  // 通用强化：效果由 effect.stats / effect.proc 在角色属性和命中流程中统一应用。
  { id:'adrenal_drive', name:'开箱过载', icon:'➤', rarity:'白', desc:'搜刮未开启容器后 8 秒内，下一次普攻额外造成 16% 攻击力的物理伤害。', color:0x9bc8ff, effect:{ proc:'crate_strike' } },
  { id:'vector_thrusters', name:'矢量推进器', icon:'»', rarity:'白', desc:'普攻命中后移动速度提高 10%，持续 1 秒；冷却 7 秒。', color:0x63e8f1, effect:{ proc:'vector_thrusters' } },
  { id:'flux_mantle', name:'受击相位甲', icon:'⬡', rarity:'白', desc:'每 10 秒首次受到伤害时展开棱镜护甲，伤害降低 35%，并闪相留下可见光痕。', buildChanging:true, color:0x8be1d1 },
  { id:'chrono_lattice', name:'时序晶格', icon:'⟳', rarity:'白', desc:'每第 3 次技能命中引发一次时停脉冲，短暂减速附近敌人并显示相位圆环。', buildChanging:true, color:0xb9a4ff },
  { id:'field_triage', name:'战地纳米医疗', icon:'✚', rarity:'白', desc:'搜刮未开启容器时恢复 4% 最大生命和法力；冷却 12 秒。无最大法力时仅恢复生命。', color:0x9ce8a2, effect:{ proc:'field_triage' } },
  { id:'targeting_array', name:'标记寻机', icon:'⌖', rarity:'白', desc:'5 秒内累计 3 次普攻命中同一目标时，第三次额外造成 16% 攻击力的物理伤害并减速 15%，持续 1 秒。', color:0x75d9ff, effect:{ proc:'targeting_array' } },
  { id:'mana_cell', name:'法力回响', icon:'◉', rarity:'白', desc:'技能命中敌人时恢复 3% 最大法力；冷却 6 秒。无最大法力时随机减少 Q/E/R 中一项 0.35 秒冷却。', color:0x7fcfff, effect:{ proc:'mana_cell' } },
  { id:'bloodline_circuit', name:'噬生甲壳', icon:'♥', rarity:'金', desc:'普攻命中敌方英雄后获得一层血脉：最大生命提高 2%、体型增长 2.5%，最多 8 层。', color:0xff8296, buildChanging:true },
  { id:'overclock_array', name:'折跃弹幕', icon:'ϟ', rarity:'金', desc:'每第 5 次普攻命中时，三枚折跃刃从不同角度追击目标并造成额外伤害。', color:0xffd36e, buildChanging:true },
  { id:'armor_piercer', name:'穿甲钻头', icon:'⌁', rarity:'金', desc:'每第 3 次普攻打出贯穿钻头，穿过目标并刮伤直线路径上的敌人。', buildChanging:true, color:0xffa86c },
  { id:'volatile_rounds', name:'余震弹匣', icon:'✹', rarity:'金', desc:'每第 4 次普攻命中时，对目标周围造成 35% 攻击力的范围伤害。', color:0xff9d5f, effect:{ proc:'volatile_rounds' } },
  { id:'arc_overload', name:'电弧过载', icon:'⌁', rarity:'金', desc:'每第 3 次技能命中时，向附近敌人释放一次 45% 技能伤害的电弧。', color:0x78e5ff, effect:{ proc:'arc_overload' } },
  { id:'hunter_protocol', name:'猎场猎爪', icon:'⌖', rarity:'金', desc:'连续命中野怪时积攒猎意；第 3 击释放青绿猎爪，造成额外伤害并留下冲击痕。', buildChanging:true, color:0xb6e887 },
  { id:'kill_feed', name:'击杀回充', icon:'✚', rarity:'金', desc:'击败敌方英雄或精英野怪后，回复 6% 最大生命并获得 25 金币。', color:0xffdc77, effect:{ proc:'kill_feed' } },
  { id:'last_stand', name:'绝境协议', icon:'⚡', rarity:'金', desc:'生命低于 35% 时，造成的伤害提高 12%。', color:0xff8b78, effect:{ stats:{ lowHpDamagePct:0.12 } } },
  { id:'escape_velocity', name:'受击推进', icon:'➟', rarity:'金', desc:'受到敌方英雄伤害后，移动速度提高 18%，持续 1.2 秒；冷却 8 秒。', color:0x77e6db, effect:{ proc:'escape_velocity' } },
  { id:'singularity_cannon', name:'奇点炮芯', icon:'✦', rarity:'棱彩', desc:'技能命中开启引力井，牵引并减速附近敌人；每 5 秒触发一次。', buildChanging:true, color:0xe39cff },
  { id:'redline_overclock', name:'红线超频', icon:'ϟ', rarity:'棱彩', desc:'第 5 次普攻触发肩后红色双翼光束与范围爆发，对周围敌人造成冲击伤害。', buildChanging:true, color:0xff7693 },
  { id:'apex_plating', name:'攻城外骨骼', icon:'⬢', rarity:'棱彩', desc:'机甲外骨骼展开：模型横向扩张 15%、身高提高 8%，最大生命提高 16%，受到的伤害降低 8%。', color:0xa7d7ff },
  // 英雄专属技能改造：沿用原英雄施法动画，并让对应技能钩子承接升级效果。
  { id:'ez_q_chain', hero:'ezreal', skill:'q', name:'秘术折射', icon:'✦', rarity:'金', desc:'Q 命中后折射至附近第二个目标，造成 45% 伤害；每次施放最多折射一次。', color:0x73dfff },
  { id:'ez_e_overclock', hero:'ezreal', skill:'e', name:'奥术回航', icon:'⟳', rarity:'棱彩', desc:'E 后的强化普攻命中敌方英雄时，返还 25% E 冷却。', color:0x8feaff },
  { id:'teemo_q_spore', hero:'teemo', skill:'q', name:'孢子针簇', icon:'☠', rarity:'金', desc:'Q 命中时在目标脚下溅出毒雾，对附近敌人造成少量毒伤。', color:0xa8ef62 },
  { id:'teemo_r_cluster', hero:'teemo', skill:'r', name:'蘑菇链爆', icon:'🍄', rarity:'棱彩', desc:'蘑菇爆炸后引发 4 波孢子回响，对范围内敌人追加魔法伤害；不会再次触发蘑菇。', color:0x8bdb55 },
  { id:'lux_q_prism', hero:'lux', skill:'q', name:'棱镜束缚', icon:'✧', rarity:'金', desc:'Q 命中后折射至附近第二个目标，造成 40% 伤害并使其减速 25%、持续 1.2 秒。', color:0xffe99a },
  { id:'lux_w_afterglow', hero:'lux', skill:'w', name:'余辉护幕', icon:'⬡', rarity:'棱彩', desc:'W 护盾结束或被打破时，向周围释放一次小型光爆。', color:0xfff2b2 },
  { id:'garen_q_overdrive', hero:'garen', skill:'q', name:'审判超载', icon:'⚔', rarity:'金', desc:'强化 Q 击败目标时，返还 50% Q 冷却。', color:0x9ec5ff },
  { id:'garen_w_counter', hero:'garen', skill:'w', name:'不屈反震', icon:'⬢', rarity:'棱彩', desc:'W 生效期间首次承受英雄伤害时，向附近敌人释放减速冲击波。', color:0xa8d4ff },
  { id:'ashe_w_frostline', hero:'ashe', skill:'w', name:'寒潮箭幕', icon:'❄', rarity:'金', desc:'W 命中至少 2 个敌人时返还 20% W 冷却；每次施放最多触发一次。', color:0x9cecff },
  { id:'ashe_q_hail', hero:'ashe', skill:'q', name:'冰晶连发', icon:'❄', rarity:'棱彩', desc:'Q 命中后对周围其他敌人造成 40% 攻击力的魔法溅射伤害。', color:0xc5f4ff },
  { id:'jinx_q_rocket', hero:'jinx', skill:'q', name:'鱼骨火箭', icon:'🚀', rarity:'金', desc:'每第 3 次普攻触发小型火箭爆炸，额外造成 30% 攻击力范围伤害。', color:0xff75c7 },
  { id:'jinx_e_concussion', hero:'jinx', skill:'e', name:'震荡捕网', icon:'⌁', rarity:'棱彩', desc:'E 爆炸范围内敌人额外减速 35%，持续 1.5 秒，并出现震荡环。', color:0xf2a9ff },
  { id:'ahri_w_foxfire', hero:'ahri', skill:'w', name:'狐火回旋', icon:'☯', rarity:'金', desc:'W 命中的范围敌人受到一次额外 35% 伤害。', color:0xf69ac0 },
  { id:'ahri_e_charm', hero:'ahri', skill:'e', name:'灵魄魅引', icon:'♡', rarity:'棱彩', desc:'E 命中英雄时返还 20% E 冷却，并显露目标 2 秒。', color:0xffb7dc },
  { id:'annie_q_spark', hero:'annie', skill:'q', name:'余烬回响', icon:'🔥', rarity:'金', desc:'Q 击败目标时返还全部 Q 冷却，并回复少量法力。', color:0xff873c },
  { id:'annie_e_ember', hero:'annie', skill:'e', name:'炽焰护体', icon:'🔥', rarity:'棱彩', desc:'E 护盾存在期间，近身敌人每 0.75 秒受到一次灼烧伤害。', color:0xffa35c },
  { id:'leona_q_solar', hero:'leona', skill:'q', name:'日耀重击', icon:'☀', rarity:'金', desc:'Q 命中敌方英雄时额外造成 20% 攻击力伤害并施加短暂减速。', color:0xffd35d },
  { id:'leona_w_dawn', hero:'leona', skill:'w', name:'黎明余辉', icon:'☼', rarity:'棱彩', desc:'W 护盾破裂或结束时，对周围 4 米内敌人造成 32 + 0.18AP 魔法伤害；命中至少 1 名敌人时返还 20% W 冷却。', color:0xffe58b },
  { id:'pyke_q_hook', hero:'pyke', skill:'q', name:'深渊倒钩', icon:'⚓', rarity:'金', desc:'Q 命中英雄时延长减速并短暂显露目标。', color:0x43d8c6 },
  { id:'pyke_e_phantom', hero:'pyke', skill:'e', name:'幽影残迹', icon:'☠', rarity:'棱彩', desc:'E 结束时，幽影路径爆发一次并伤害路径附近敌人。', color:0x72e9d8 },
  // 新强化参考 Mayhem 的普攻/技能交替构筑与 Dota 的技能升级改造；只借鉴机制方向，保持项目自有命名和表现。
  { id:'hybrid_catalyst', name:'相位连携', icon:'⇄', rarity:'金', desc:'普攻命中为下一次技能充能；技能命中再为下一次普攻充能。交替命中使对应一击伤害提高 22%，充能 5 秒后消失。', buildChanging:true, color:0x7ce9ff },
  { id:'hotzone_contract', name:'高危补给契约', icon:'⌖', rarity:'棱彩', desc:'每开启第 3 个含装备池的容器，额外获得一次战利品抽取；同时你脱潜暴露 6 秒，敌人进入正常视野后可发现你。', effect:{ proc:'hotzone_contract' }, color:0xff8f66 },
];
export const isBuildChangingAugment = (a) => !!(a && (a.hero || a.effect?.proc || a.buildChanging));
export const AUGMENT_LEVELS = [4, 7, 10, 13, 16];
export function augmentRarityForLevel(matchSeed, level) {
  let x = matchSeed >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  const bag = ['白', '白', '金', '金', '棱彩'];
  let state = x;
  for (let i = bag.length - 1; i > 0; i--) {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    const j = state % (i + 1);
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  const slot = Math.max(0, AUGMENT_LEVELS.indexOf(level));
  return bag[slot];
}
export const BACKPACK_COLS = 9;
export const BACKPACK_ROWS = 9;
export const BACKPACK_SIZE = BACKPACK_COLS * BACKPACK_ROWS;
export const SAFEBOX_SIZE = 4;
export const EQUIP_SLOTS = 6;
// 用户指定道具键为 1–6，所以快捷栏必须是 6 格。
// 之前是 4 格：按 5/6 取到 undefined 直接静默返回，变成“哑键”，
// 背包里第 5、6 瓶药也无处可放。
export const QUICK_SLOTS = 6;
export const MAX_LEVEL = 18;
// 15 分钟搜打撤：下调成长门槛，让 13/16 级强化有机会在最终交战前出现。
// 1→16 累计 6,750 XP（旧曲线 9,000，降低 25%），同一公式供玩家与 Bot 使用。
export const XP_PER_LEVEL = (lvl) => 90 + lvl * 45;
