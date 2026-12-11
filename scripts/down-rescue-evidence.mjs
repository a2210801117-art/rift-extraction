// 倒地 / 队友救援 / 血量上限递减 验证（真实双客户端 coop）
// 输出：shots/down/{downed,rescued}.png + report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/down';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function newClient(tag, hero) {
  const ctx = await browser.createBrowserContext();
  const pg = await ctx.newPage();
  await pg.setViewport({ width: 1280, height: 720 });
  pg.on('pageerror', (e) => errors.push(`${tag} PAGEERROR ${e.message}`));
  pg.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(`${tag} ${m.text().slice(0, 140)}`); });
  await pg.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pg.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  await pg.evaluate((h) => { window.__game.profile.hero = h; }, hero);
  return pg;
}

const A = await newClient('A', 'garen');
const B = await newClient('B', 'lux');

// 建房 + 加入 + 开局
await A.evaluate(() => window.__game.netCreate('coop', '房主A'));
await wait(1800);
const room = await A.evaluate(() => window.__game.net?.room || null);
if (room) {
  await B.evaluate((c) => window.__game.netJoin(c, '队友B'), room);
  await wait(2000);
  await A.evaluate(() => window.__game.netStart());
  await wait(4000);
}

const report = { room, checks: {}, errors };

// ---------- 1. 单人时倒地直接阵亡（不受影响）----------
// ---------- 2. coop 下有队友 → 进入倒地 ----------
report.down = await A.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  const beforeHp = p.maxHp;
  // 制造致命伤害
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const st = r.down && r.down.status();
  return {
    downed: !!p.downed,
    dead: !!p.dead,
    state: r.state,
    status: st,
    maxHpBefore: Math.round(beforeHp),
    baseMaxHp: Math.round(p.baseMaxHp || 0),
  };
});
await wait(300);
await A.screenshot({ path: `${OUT}/downed.png` });

// ---------- 3. 无救援 30 秒后阵亡 ----------
report.timeout = await A.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  if (!r.down || !r.down.active) return { skipped: 'not downed' };
  // 快进 31 秒（不救）
  for (let i = 0; i < 31 * 60; i++) r.update(1 / 60, g.input);
  return { downed: !!p.downed, state: r.state, dead: !!p.dead };
});

// 重新开一局测救援成功路径
await A.evaluate(() => window.__game.debugResetRaid());
await wait(400);
await A.evaluate(() => window.__game.netCreate('coop', '房主A2'));
await wait(1800);
const room2 = await A.evaluate(() => window.__game.net?.room || null);
if (room2) {
  await B.evaluate(() => window.__game.netLeave());
  await wait(600);
  await B.evaluate((c) => window.__game.netJoin(c, '队友B'), room2);
  await wait(2000);
  await A.evaluate(() => window.__game.netStart());
  await wait(4000);
}
report.room2 = room2;

// ---------- 4. 有队友 + 队友在范围内按住交互 → 救起，上限减半 ----------
report.rescue = await A.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  const ally = [...(r.remotes?.values() || [])][0];
  if (!ally) return { skipped: 'no ally' };
  const maxHpBefore = p.maxHp;
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const entered = !!p.downed;
  // 把队友挪到身边
  ally.pos.x = p.pos.x + 1.2;
  ally.pos.z = p.pos.z;
  r.down.update(1 / 120, g.input);
  const inRange = !!r.down.rescuer;
  // 模拟队友按住交互：直接驱动 rescuePressing 与进度
  ally.rescuePressing = true;
  for (let i = 0; i < Math.round(3.6 * 60); i++) r.down.update(1 / 60, g.input);
  return {
    entered, inRange,
    revived: !p.downed,
    maxHpBefore: Math.round(maxHpBefore),
    maxHpAfter: Math.round(p.maxHp),
    hpAfter: Math.round(p.hp),
    ratio: Number((p.maxHp / maxHpBefore).toFixed(2)),
    reviveCount: r.down.reviveCount,
    state: r.state,
  };
});
await wait(300);
await A.screenshot({ path: `${OUT}/rescued.png` });

// ---------- 5. 连续多次复活：上限持续减半但有下限 ----------
report.repeat = await A.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  const ally = [...(r.remotes?.values() || [])][0];
  const steps = [];
  for (let n = 0; n < 5; n++) {
    const before = p.maxHp;
    // 复活后有 2 秒无敌，必须先清掉才能再次被打倒
    p.invuln = 0;
    r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
    if (!p.downed) { steps.push({ n, failed: 'not downed', maxHp: Math.round(before) }); break; }
    ally.pos.x = p.pos.x + 1.2; ally.pos.z = p.pos.z;
    ally.rescuePressing = true;
    for (let i = 0; i < Math.round(3.6 * 60); i++) r.down.update(1 / 60, g.input);
    steps.push({
      n,
      maxHpBefore: Math.round(before),
      maxHpAfter: Math.round(p.maxHp),
      ratio: Number((p.maxHp / before).toFixed(2)),
      floor: Math.round((p.baseMaxHp || 0) * 0.08),
    });
  }
  return steps;
});

report.checks = {
  coopEntersDownNotDeath: report.down.downed === true && report.down.dead === false,
  downWindowCountsDown: !!(report.down.status && report.down.status.timer > 25),
  timesOutToDeath: report.timeout.state === 'ended' || report.timeout.dead === true,
  allyRescues: report.rescue.revived === true,
  maxHpHalved: report.rescue.ratio != null && Math.abs(report.rescue.ratio - 0.5) <= 0.06,
  reviveHpPositive: report.rescue.hpAfter > 0,
  // 每次复活上限都应变小（直到触底），但触底后保持不变是正确行为，不能要求永远 0.5
  repeatHalving: report.repeat.every((s, i) => {
    if (s.failed) return false;
    if (i === 0) return true;
    const prev = report.repeat[i - 1];
    // 要么减半，要么已经触底保持不变
    return s.maxHpAfter <= prev.maxHpAfter + 0.5;
  }),
  actuallyHalvedAtLeastTwice: report.repeat.filter((s) => s.ratio != null && s.ratio <= 0.55).length >= 2,
  hasFloor: report.repeat.every((s) => s.maxHpAfter == null || s.maxHpAfter >= s.floor),
  noErrors: errors.length === 0,
};
report.pass = Object.values(report.checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
