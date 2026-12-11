// 技能视觉参数字典：给角色美术 / UI 侧核对"图标与效果含义是否一致"。
// 这里只描述**已在 skills.js 实现**的表现，不是新特效；改特效时必须同步本表。
export const SKILL_VISUAL = {
  ezreal: {
    q: { shape: 'projectile', color: '#ffe27a', accent: '#ffd36b', size: 0.45, radius: 0.65, speed: 78, trail: 2, telegraph: 'none', impact: 'three.quarks 金色放射短火花 + 旧粒子层', note: '细长金色能量弹，命中点柔光核' },
    w: { shape: 'projectile', color: '#ffc23a', size: 0.6, radius: 0.8, speed: 60, telegraph: 'none', impact: '目标头顶"标记"飘字', note: '较慢的琥珀法球' },
    e: { shape: 'dash', color: 'hero', accent: 'hero', distance: 9, telegraph: 'none', impact: '起止点双段粒子 + 扩散环', note: '蓝金色跃迁拖尾' },
    r: { shape: 'channel+projectile', color: '#ffe27a', size: 1.5, radius: 2.3, speed: 85, range: 170, telegraph: '施法期间脚下金色粒子上升', impact: 'plasma-ball 光核 + 贯穿', note: '贯穿全图的金色能量箭，命中带屏震' },
  },
  teemo: {
    q: { shape: 'projectile', color: '#9dff6a', size: 0.4, radius: 0.55, speed: 68, telegraph: 'none', impact: '致盲 2.5s', note: '细小毒绿色吹箭' },
    w: { shape: 'buff', color: '#9dff6a', telegraph: 'none', impact: '脚下绿色粒子外扩', note: '速度增益，无地面预警' },
    e: { shape: 'trap', color: '#8cdb55', telegraph: 'none', impact: '放置蘑菇陷阱', note: '陷阱本体，静止放置' },
    r: { shape: 'lob+traps', color: '#d94a4a', size: 0.5, radius: 8, telegraph: '落地环', impact: 'big-explosion 红核 + 8 单位扩散环 + 6 蘑菇', note: '红色孢子抛投，落地分裂' },
  },
  lux: {
    q: { shape: 'projectile', color: '#fff2a8', size: 0.7, radius: 0.95, speed: 56, telegraph: 'none', impact: '禁锢 1.75s', note: '较大光球，命中即定身' },
    w: { shape: 'self-shield', color: '#fff2a8', telegraph: 'none', impact: '3.5 单位光环保盾', note: '自身为中心，无地面预警' },
    e: { shape: 'ground-aoe', color: '#ffe27a', radius: 5, telegraph: '5 单位圆形预警环 0.7s', impact: '白光爆闪 + 5.5 环 + 26 粒子', note: '**有 0.7 秒圆形预警**，预警色偏金' },
    r: { shape: 'channel+beam', color: '#fff6c2', width: 1.7, length: 75, telegraph: '施法期间脚下白光粒子', impact: '双层激光束 + sunburst + plasma-ball', note: '贯穿直线激光，命中带屏震' },
  },
  garen: {
    q: { shape: 'buff+empowered-hit', color: '#ffe27a', telegraph: 'none', impact: '脚下金色粒子', note: '强化普攻，无独立弹道' },
    w: { shape: 'self-buff', color: '#9ec5ff', telegraph: 'none', impact: '3.5 单位蓝色环', note: '减伤，蓝环为视觉标识' },
    e: { shape: 'spin', color: '#9ec5ff', radius: 5.6, telegraph: 'none', impact: '每 0.25s 扇形剑气弧', note: '持续旋转，扇形弧表示范围' },
    r: { shape: 'targeted-strike', color: '#ffe27a', radius: 7, telegraph: '光柱从天而降', impact: 'lightning-strike + flash + 7 单位环 + 40 粒子', note: '单体处决，落点为光柱' },
  },
  ashe: {
    q: { shape: 'projectile', color: '#9cecff', size: 0.34, radius: 0.5, speed: 62, telegraph: 'none', impact: '冰晶命中', note: '冰蓝细箭' },
    w: { shape: 'fan-5', color: '#b8f2ff', size: 0.27, radius: 0.35, telegraph: 'none', impact: '5 发扇形', note: '扇形五连，可见扩散角度' },
    e: { shape: 'recon-pulse', color: '#9cecff', radius: 5, telegraph: 'none', impact: '5 单位侦察环 + 上升冰粒', note: '无伤害侦察脉冲' },
    r: { shape: 'projectile', color: '#bef5ff', size: 0.9, radius: 1.05, speed: 78, range: 150, telegraph: 'none', impact: '击晕 1.7s', note: '大型冰晶箭，命中眩晕' },
  },
  jinx: {
    q: { shape: 'projectile', color: '#67eaff', size: 0.35, telegraph: 'none', impact: '高速弹丸', note: '蓝色弹丸' },
    w: { shape: 'projectile', color: '#69eaff', size: 0.28, radius: 0.38, speed: 72, range: 48, telegraph: 'none', impact: '电磁命中', note: '细长高速电磁弹' },
    e: { shape: 'ground-aoe', color: '#f05dce', radius: 4, telegraph: '4 单位粉紫预警环 0.8s', impact: 'big-explosion + 禁锢', note: '**有 0.8 秒圆形预警**，粉紫色' },
    r: { shape: 'lob+aoe', color: '#f05dce', size: 0.9, radius: 7, telegraph: '抛投落点', impact: '大范围爆炸 7 单位', note: '火箭抛投，落点爆炸' },
  },
  ahri: {
    q: { shape: 'projectile', color: '#70e8df', size: 0.55, radius: 0.75, telegraph: 'none', impact: '命中回血', note: '青绿灵能宝珠' },
    w: { shape: 'self-aoe', color: '#ff8fc9', radius: 7, telegraph: 'none', impact: '三团狐火环绕', note: '自身为中心' },
    e: { shape: 'projectile', color: '#ff8fc9', radius: 0.75, telegraph: 'none', impact: '魅惑禁锢 + 粉色粒子', note: '粉色灵魄' },
    r: { shape: 'dash+aoe', color: '#70e8df', distance: 8, radius: 6, telegraph: 'none', impact: '突进 + 6 单位环', note: '位移并造成范围伤害' },
  },
  annie: {
    q: { shape: 'projectile', color: '#ff873c', size: 0.42, telegraph: 'none', impact: '火焰命中粒子', note: '橙色火球' },
    w: { shape: 'ground-aoe', color: '#ff7136', radius: 5, telegraph: '5 单位瞬发', impact: 'big-explosion + 半径 5', note: '无延迟，直接爆发' },
    e: { shape: 'self-shield', color: '#ff9a45', telegraph: 'none', impact: '3.4 单位橙环 + 上升火星', note: '自身护盾' },
    r: { shape: 'ground-aoe', color: '#ff5e2f', radius: 7, telegraph: '7 单位预警 0.35s', impact: 'meteor + big-explosion + 眩晕', note: '**0.35 秒短预警**，橙色陨石' },
  },
  leona: {
    q: { shape: 'melee-arc', color: '#ffd35d', radius: 2.2, telegraph: 'none', impact: '扇形剑气弧 + 2.8 单位闪光', note: '近身日耀震击' },
    w: { shape: 'self-shield', color: '#ffd35d', radius: 4.2, telegraph: 'none', impact: '4.2 单位金环 + 18 粒子', note: '护盾，金环为标识' },
    e: { shape: 'dash+beam', color: '#ffdf83', distance: 7, radius: 4, telegraph: '突进前光柱', impact: '金色光束 + 4 单位禁锢', note: '直线突进' },
    r: { shape: 'ground-aoe', color: '#ffd35d', radius: 7, telegraph: '7 单位预警 0.7s', impact: 'sunburst + big-explosion + 眩晕', note: '**0.7 秒圆形预警**，金色太阳爆发' },
  },
  pyke: {
    q: { shape: 'projectile+beam', color: '#43d8c6', size: 0.55, radius: 0.7, telegraph: '出钩前短光束', impact: '减速 45%', note: '幽绿钩刃' },
    w: { shape: 'buff', color: '#43d8c6', radius: 3.5, telegraph: 'none', impact: '3.5 单位环 + 18 粒子', note: '潜行加速' },
    e: { shape: 'dash+beam', color: '#43d8c6', distance: 8, radius: 3.2, telegraph: '残影光束', impact: '3.2 单位眩晕', note: '留下水影' },
    r: { shape: 'targeted-strike', color: '#43d8c6', radius: 4.8, telegraph: '双道光柱', impact: '处决 + 30 粒子', note: '双柱落下，处决标记' },
  },
};

// 预警时长一览（给 UI 侧核对"预警是否够玩家反应"）
export const TELEGRAPH_SUMMARY = [
  { hero: 'lux', key: 'e', radius: 5, leadSec: 0.7, color: '#ffe27a' },
  { hero: 'jinx', key: 'e', radius: 4, leadSec: 0.8, color: '#f05dce' },
  { hero: 'annie', key: 'r', radius: 7, leadSec: 0.35, color: '#ff5e2f' },
  { hero: 'leona', key: 'r', radius: 7, leadSec: 0.7, color: '#ffd35d' },
  { hero: 'teemo', key: 'r', radius: 8, leadSec: 0.9, color: '#d94a4a' },
];
