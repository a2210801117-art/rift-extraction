// 2026-12-07 战斗/单位面板整改验收探针（运行时触发式，非静态阅读）
// 运行前需有 http://127.0.0.1:5173/ 服务。
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 300000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

const report = await page.evaluate(async () => {
  const g = window.__game;
  g.manual = true;
  g.startRaid();
  const r = g.raid, p = r.player;
  const { Enemy } = await import('/src/enemies.js');
  const { ENEMIES } = await import('/src/data.js');
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const quiet = (e) => { e.stun = 999; e.aggroT = 0; e.atkCd = 999; e.home = { x: e.pos.x, z: e.pos.z }; };

  // 1) Ezreal W 标记有 arming 窗口，施加当帧不会自引爆
  {
    const e = new Enemy(r, 'wolf', p.pos.x + 4, p.pos.z);
    quiet(e); r.enemies.push(e);
    e.mark = { t: 4, armedAt: r.time + 0.30, dmg: 70 };
    r.damageEnemy(e, 1, 'true', { skill: true });
    const stillMarked = !!e.mark;
    r.time += 0.4;
    r.damageEnemy(e, 1, 'true', { skill: true });
    check('Ezreal W 标记 0.3s 内不自引爆', stillMarked && !e.mark, { stillMarked, detonatedAfter: !e.mark });
  }

  // 2) 同类 DOT 最多 3 层
  {
    const e = new Enemy(r, 'wolf', p.pos.x + 5, p.pos.z);
    quiet(e); r.enemies.push(e);
    for (let i = 0; i < 8; i++) e.addDot(44, 3, 'true');
    check('红 Buff DOT 封顶 3 层', e.dots.length === 3, { dots: e.dots.length });
  }

  // 3) 单位互砍不算玩家击杀
  {
    const a = new Enemy(r, 'minion', p.pos.x + 9, p.pos.z);
    const b = new Enemy(r, 'minion', p.pos.x + 9.5, p.pos.z);
    quiet(a); quiet(b); r.enemies.push(a, b);
    a.hp = 1;
    const g0 = p.raidGold, xp0 = p.xp, lv0 = p.level, k0 = r.stats.kills;
    r.damageUnit(b, a, 999, 'phys');
    check('兵线互砍不发玩家金币/经验/击杀数',
      p.raidGold === g0 && p.xp === xp0 && p.level === lv0 && r.stats.kills === k0,
      { gold0: g0, gold: p.raidGold, xp0, xp: p.xp, kills0: k0, kills: r.stats.kills });
  }

  // 4) 塔击杀金为 0（不再 tier*12 兜底）
  {
    const t = new Enemy(r, 'turret', p.pos.x + 12, p.pos.z);
    quiet(t); r.enemies.push(t);
    const g0 = p.raidGold;
    r.killEnemy(t, null);
    check('拆塔击杀金 0', p.raidGold === g0, { gain: p.raidGold - g0, defGold: ENEMIES.turret.gold });
  }

  // 5) 河蟹面板：有反击且跑得比玩家快
  {
    const c = ENEMIES.crab;
    check('河蟹不再是零风险资源', c.dmg === 16 && c.aggro === 8 && c.speed === 13.5 && c.xp === 30,
      { dmg: c.dmg, aggro: c.aggro, speed: c.speed, xp: c.xp });
  }

  // 6) 打野刀倍率：普通野怪 1.6，虚空精英 1.18
  {
    const wolf = new Enemy(r, 'wolf', p.pos.x + 6, p.pos.z);
    const elite = new Enemy(r, 'void_archer', p.pos.x + 7, p.pos.z);
    quiet(wolf); quiet(elite); r.enemies.push(wolf, elite);
    const jp0 = p.junglePower;
    p.junglePower = 1.6;
    const dw = r.damageEnemy(wolf, 100, 'true', { noProc: true });
    const de = r.damageEnemy(elite, 100, 'true', { noProc: true });
    p.junglePower = jp0;
    check('打野刀 beast 1.6 / elite 1.18', dw === 160 && de === 118, { beast: dw, elite: de });
  }

  // 7) 营地整营清空后进入重生队列
  {
    const camp = r.enemies.find((e) => e.camp && e.camp.members && e.camp.members.length && !e.def.boss);
    if (!camp) check('营地重生队列', false, { reason: 'no camp enemy' });
    else {
      const c = camp.camp;
      for (const m of c.members) if (m.alive) r.killEnemy(m, null);
      const queued = r.campRespawns.length > 0;
      const delay = queued ? r.campRespawns[r.campRespawns.length - 1].at - r.time : 0;
      check('营地重生队列（60/90/120s）', queued && delay >= 60 && delay <= 120, { queued, delay });
    }
  }

  // 8) 技能硬编码数值已按评审落地（源码级断言，防止漏改）
  {
    const src = await (await fetch('/src/skills.js')).text();
    const ok = src.includes('52 + 0.95 * s.ad') && src.includes('(idx === 2 ? 1 : 0.4)')
      && src.includes('? .24 : .3') && src.includes('i < 4; i++')
      && src.includes('0.85 * p.stats.ad + missing') && !src.includes('0.36 : .3');
    check('技能伤害关键公式已更新', ok, { qNerf: src.includes('52 + 0.95 * s.ad'), asheW: src.includes('(idx === 2 ? 1 : 0.4)'), garenE: src.includes('? .24 : .3') });
  }

  return { checks, jsErrors: [] };
});

report.jsErrors = errors;
const out = 'shots/balance/combat-fix-verification.json';
fs.mkdirSync('shots/balance', { recursive: true });
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`WROTE ${out}`);
for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name}`, JSON.stringify(c.detail));
console.log(`ERRORS: ${errors.length}`);
for (const e of errors) console.log(e);
await browser.close();
if (report.checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
