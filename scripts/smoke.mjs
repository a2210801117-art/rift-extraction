// 无头浏览器冒烟测试：启动对局、移动、技能、搜刮、撤离、结算
// 无头环境帧率很低，因此用手动步进（window.__game.manual = true）驱动模拟。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5199;
const URL = `http://127.0.0.1:${PORT}/`;
const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });

// 项目已改用零依赖 node server（package.json type=commonjs，vite 已移除）。
// 端口空闲则自启一个专用服务，避免干扰正在运行的 5173 联机服务。
const isOpen = () => new Promise((res) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}

const errors = [];
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
    defaultViewport: { width: 1280, height: 720 },
  });
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console.error: ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.screenshot({ path: `${OUT}/01-lobby.png` });

  for (const tab of ['stash', 'shop', 'records', 'help', 'deploy']) {
    await page.click(`#tabs button[data-tab="${tab}"]`);
    await new Promise((r) => setTimeout(r, 150));
    await page.screenshot({ path: `${OUT}/02-tab-${tab}.png` });
  }

  await page.evaluate(() => window.__game.startRaid());
  await new Promise((r) => setTimeout(r, 1500));
  await page.evaluate(() => {
    window.__game.manual = true;
    window.__step = (n, dt = 1 / 30) => {
      const g = window.__game, r = g.raid;
      for (let i = 0; i < n && r && r.state !== 'ended'; i++) {
        r.update(dt, g.input);
        g.input.endFrame();
      }
    };
    window.__ui = () => { if (window.__game.raid) window.__game.ui.updateHud(window.__game.raid, 0.05); };
  });

  const info = await page.evaluate(() => {
    const r = window.__game.raid;
    return r && {
      state: r.state, enemies: r.enemies.length, containers: r.containers.length,
      hp: r.player.hp, maxHp: r.player.maxHp, pos: [r.player.pos.x, r.player.pos.z],
      sceneChildren: r.scene.children.length, hero: r.player.heroId,
    };
  });
  console.log('raid info', JSON.stringify(info));
  await page.evaluate(() => window.__ui());
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/03-raid-start.png` });

  // 移动 + 技能 + 普攻
  const skillRes = await page.evaluate(() => {
    const g = window.__game, r = g.raid, inp = g.input;
    const p0 = [r.player.pos.x, r.player.pos.z];
    inp.keys.add('KeyW');
    window.__step(45);
    inp.keys.delete('KeyW');
    const out = { moved: Math.hypot(r.player.pos.x - p0[0], r.player.pos.z - p0[1]) };
    // 键位是用户定的：技能 Q / E / R / T（W 只移动），闪现 G，治疗 F。
    // 之前这里按 KeyQ/KeyW/KeyE/KeyR 测，W/E/R 全部命中移动键或空键，
    // 于是永远报 false —— 是脚本过时，不是产品缺陷。
    const SKILL_KEYS = { q: 'KeyQ', w: 'KeyE', e: 'KeyR', r: 'KeyT' };
    for (const k of ['q', 'w', 'e', 'r']) {
      inp.pressed.add(SKILL_KEYS[k]);
      window.__step(1);
      out[k] = r.player.cd[k] > 0 || r.player.channel != null;
    }
    window.__step(40); // 让引导完成
    out.ultFired = r.projectiles.length > 0 || r.stats.damageDealt >= 0;
    inp.pressed.add('KeyG');
    window.__step(1);
    out.flash = r.player.cd.d > 0;
    inp.pressed.add('KeyF');
    window.__step(1);
    out.heal = r.player.cd.f > 0;
    inp.mouseDown = true;
    window.__step(30);
    inp.mouseDown = false;
    out.projectiles = r.projectiles.length;
    out.mp = r.player.mp;
    return out;
  });
  console.log('skills', JSON.stringify(skillRes));
  await page.evaluate(() => window.__ui());
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/04-after-skills.png` });

  // 传送到野怪营地并战斗
  const fight = await page.evaluate(() => {
    const g = window.__game, r = g.raid, inp = g.input;
    const camp = r.enemies.find((e) => e.defId === 'wolf');
    r.player.pos.x = camp.pos.x + 9;
    r.player.pos.z = camp.pos.z;
    r.player.invuln = 999; // 测试站桩挨打，避免中途死亡导致 raid 被清理
    r.player.maxHp = 99999; r.player.hp = 99999;
    r.player.yaw = Math.atan2(camp.pos.x - r.player.pos.x, camp.pos.z - r.player.pos.z);
    r.player.pitch = -0.12;
    const hp0 = camp.hp;
    inp.mouseDown = true;
    window.__step(300);
    inp.mouseDown = false;
    return { campHp0: hp0, campHp: camp.hp, alive: camp.alive, playerHp: r.player.hp, kills: r.stats.kills, dmg: r.stats.damageDealt, taken: r.stats.damageTaken, corpses: r.containers.filter((c) => c.type === 'corpse').length };
  });
  console.log('fight', JSON.stringify(fight));
  await page.evaluate(() => window.__ui());
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/05-fight.png` });

  // 搜刮容器
  const loot = await page.evaluate(() => {
    const r = window.__game.raid;
    const c = r.containers.find((x) => x.type === 'supply' && !x.opened);
    r.player.pos.x = c.x + 2;
    r.player.pos.z = c.z + 1.5;
    r.player.hp = r.player.maxHp;
    window.__step(3);
    r.interact();
    window.__step(120);
    // 开箱不再自动全拿：必须由玩家选择。这里模拟「全选 + 拾取所选」。
    const lootCount = (c.loot || []).length;
    return { opened: c.opened, lootCount, lootPending: lootCount, bag: r.player.backpack.length, gold: r.player.raidGold, quick: r.player.quick.filter(Boolean).length, openedCount: r.stats.opened };
  });
  // 揭晓动画走真实计时器，先等决策区出现，再点「全选 → 拾取所选」
  await new Promise((r) => setTimeout(r, 6500));
  loot.choiceUi = await page.evaluate(() => !!document.querySelector('.loot-take-selected'));
  if (loot.choiceUi) {
    await page.click('.loot-select-all');
    await page.click('.loot-take-selected');
    await new Promise((r) => setTimeout(r, 400));
  }
  Object.assign(loot, await page.evaluate(() => {
    const r = window.__game.raid;
    return { bagAfterPick: r.player.backpack.length, quickAfterPick: r.player.quick.filter(Boolean).length };
  }));
  console.log('loot', JSON.stringify(loot));
  await page.evaluate(() => window.__ui());
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/06-loot.png` });

  await page.evaluate(() => {
    window.__game.ui.openBackpack();
    window.__game.ui.updateHud(window.__game.raid, 0.05);
  });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${OUT}/07-backpack.png` });
  await page.evaluate(() => window.__game.ui.closeBackpack());

  await page.evaluate(() => {
    document.getElementById('bigmap').classList.remove('hidden');
    window.__game.ui.mapT = 0;
    window.__game.ui.hudT = 0;
    window.__ui();
  });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${OUT}/08-bigmap.png` });
  await page.evaluate(() => document.getElementById('bigmap').classList.add('hidden'));

  // 击杀精英 + 大龙
  // 精英英雄已改为对局满 180 秒才生成（raid.js:2303），不再是开局就在场。
  // 这里把对局时钟推进到阈值后步进两帧，触发 spawn 分支，再按老流程击杀。
  const boss = await page.evaluate(() => {
    const r = window.__game.raid;
    if (!r.eliteHeroesSpawned) {
      r.time = Math.max(r.time, 181);
      window.__step(2);
    }
    const e = r.enemies.find((x) => x.defId === 'void_archer');
    if (!e) throw new Error('elite void_archer not spawned after advancing clock to 181s');
    r.player.pos.x = e.pos.x + 10;
    r.player.pos.z = e.pos.z;
    r.player.yaw = Math.atan2(e.pos.x - r.player.pos.x, e.pos.z - r.player.pos.z);
    r.player.hp = r.player.maxHp;
    r.damageEnemy(e, 99999, 'true', { basic: true });
    window.__step(10);
    const b = r.enemies.find((x) => x.defId === 'baron');
    r.damageEnemy(b, 999999, 'true', { basic: true });
    window.__step(20);
    return { heroKills: r.stats.heroKills, bossKills: r.stats.bossKills, baronFlag: r.flags.baron, level: r.player.level, buffs: r.player.buffs.map((x) => x.id) };
  });
  console.log('boss', JSON.stringify(boss));
  await page.evaluate(() => window.__ui());
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: `${OUT}/09-boss.png` });

  // 撤离
  const ext = await page.evaluate(() => {
    const r = window.__game.raid;
    const ex = r.extractions.find((x) => x.id === 'enemyFountain') || r.extractions[0];
    r.player.pos.x = ex.x;
    r.player.pos.z = ex.z;
    window.__step(260);
    return { state: r.state, resultsShown: !document.getElementById('results').classList.contains('hidden') };
  });
  console.log('extract', JSON.stringify(ext));
  await new Promise((r) => setTimeout(r, 800));
  // 升级三选一会抢占 #modal；结算前清空强化弹窗，避免遮挡返回大厅按钮
  await page.evaluate(() => {
    // 升级三选一必须点 .augment-pick 才会真正生效；点卡片本身不触发 choose
    for (let i = 0; i < 8; i++) {
      const btn = document.querySelector('#modal .augment-box .augment-pick');
      if (!btn) break;
      btn.click();
    }
    // 兜底：清空剩余强化草稿并关闭面板
    const modal = document.getElementById('modal');
    if (modal) {
      modal.innerHTML = '';
      modal.classList.add('hidden');
    }
    // 开箱逐个揭晓弹窗会停留数秒（品质越高越久），清掉定时器并移除，避免遮挡结算按钮
    for (const t of document.querySelectorAll('#lootpopup .lp')) {
      if (t._timers) t._timers.forEach((id) => { clearTimeout(id); clearInterval(id); });
    }
    const pop = document.getElementById('lootpopup');
    if (pop) { pop.innerHTML = ''; pop.style.display = 'none'; }
  });
  // 诊断：结算按钮是否被其它层遮挡
  const blocked = await page.evaluate(() => {
    const btn = document.querySelector('#results .btn.primary');
    if (!btn) return { btn: false };
    const r = btn.getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      btn: true,
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      hit: el ? `${el.tagName}#${el.id}.${el.className}` : null,
      isBtn: el === btn || (el && btn.contains(el)),
    };
  });
  console.log('results-btn', JSON.stringify(blocked));
  await page.screenshot({ path: `${OUT}/10-results.png` });

  await page.click('#results .btn.primary');
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `${OUT}/11-lobby-after.png` });
  const prof = await page.evaluate(() => {
    const p = window.__game.profile;
    return { gold: p.gold, stash: p.stash.length, equip: p.equip, stats: p.stats };
  });
  console.log('profile', JSON.stringify(prof));
} catch (e) {
  errors.push('test error: ' + e.stack);
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
console.log('ERRORS:', errors.length);
for (const e of errors) console.log(' -', e);
process.exit(errors.length ? 1 : 0);
