// 联机冒烟测试：两个无头客户端创建/加入房间、开局、同步
// 用法：先 node server/index.js，再 node scripts/net-smoke.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5173;
const URL = `http://127.0.0.1:${PORT}/`;
const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});

async function open(tag) {
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  console.log(`[${tag}] 打开页面`);
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lobby:not(.hidden)');
  console.log(`[${tag}] 大厅就绪`);
  return page;
}

const step = (page, n = 10) =>
  page.evaluate((k) => {
    const g = window.__game;
    g.manual = true;
    if (!g.raid) return 0;
    for (let i = 0; i < k; i++) g.raid.update(0.05, g.input);
    return k;
  }, n);

const info = (page) =>
  page.evaluate(() => {
    const g = window.__game;
    const r = g.raid;
    return {
      net: g.net ? { room: g.net.room, mode: g.net.mode, id: g.net.id, host: g.net.host, transport: g.net.transport, players: g.net.players.length, ping: g.net.ping } : null,
      raid: r
        ? {
            state: r.state,
            isHost: r.isHost,
            enemies: r.enemies.length,
            puppets: r.enemies.filter((e) => e.puppet).length,
            remotes: [...r.remotes.values()].map((x) => ({ id: x.id, name: x.name, x: +x.pos.x.toFixed(1), z: +x.pos.z.toFixed(1), hp: x.hp, hasPos: x.hasPos })),
            me: { x: +r.player.pos.x.toFixed(1), z: +r.player.pos.z.toFixed(1), hp: Math.round(r.player.hp) },
            containers: r.containers.length,
            timeLeft: Math.round(r.timeLeft),
          }
        : null,
    };
  });

let ok = true;
try {
  const A = await open('A');
  const B = await open('B');

  // A 创建合作房间
  await A.evaluate(() => document.querySelector('#tabs button[data-tab="online"]').click());
  await sleep(300);
  console.log('A 点击联机页');
  await A.evaluate(() => {
    window.__game.netCreate('coop', '房主A');
  });
  await sleep(1500);
  const a0 = await info(A);
  console.log('A 建房:', JSON.stringify(a0.net));
  const code = a0.net.room;

  // B 加入
  await B.evaluate(() => document.querySelector('#tabs button[data-tab="online"]').click());
  await sleep(300);
  console.log('B 点击联机页');
  await B.evaluate((c) => {
    window.__game.netJoin(c, '队友B');
  }, code);
  await sleep(1500);
  console.log('B 加入:', JSON.stringify((await info(B)).net));
  await A.screenshot({ path: `${OUT}/net-room.png` });

  // A 开始
  console.log('A 开始对局');
  await A.evaluate(() => window.__game.netStart());
  await sleep(5000);
  for (let i = 0; i < 6; i++) {
    await step(A, 12);
    await step(B, 12);
    await sleep(400);
  }
  const a1 = await info(A);
  const b1 = await info(B);
  console.log('A 对局:', JSON.stringify(a1));
  console.log('B 对局:', JSON.stringify(b1));

  if (!a1.raid || !b1.raid) {
    console.log('✗ 双方未同时进入对局');
    ok = false;
  } else {
    if (a1.raid.remotes.length !== 1 || b1.raid.remotes.length !== 1) {
      console.log('✗ 远端玩家数量不对');
      ok = false;
    }
    if (!b1.raid.isHost && b1.raid.enemies === 0) {
      console.log('✗ 客户端没有收到敌人快照');
      ok = false;
    }
    // A 移动，B 观察
    await A.evaluate(() => {
      const r = window.__game.raid;
      r.player.pos.x += 6;
      r.player.pos.z += 3;
    });
    for (let i = 0; i < 4; i++) {
      await step(A, 8);
      await step(B, 8);
      await sleep(300);
    }
    const b2 = await info(B);
    console.log('B 看到的 A:', JSON.stringify(b2.raid.remotes));
    if (!b2.raid.remotes[0] || !b2.raid.remotes[0].hasPos) {
      console.log('✗ 客户端未收到队友位置');
      ok = false;
    }
    // B 打怪 → 房主血量下降
    const res = await B.evaluate(() => {
      const r = window.__game.raid;
      const e = r.enemies.find((x) => x.alive && !x.def.structure && !x.def.boss);
      if (!e) return null;
      const before = e.hp;
      r.damageEnemy(e, 200, 'true', { basic: true });
      return { uid: e.uid, before, after: e.hp };
    });
    await sleep(800);
    await step(A, 6);
    await step(B, 6);
    await sleep(600);
    const a2 = await A.evaluate((uid) => {
      const r = window.__game.raid;
      const e = r.enemyByUid.get(uid);
      return e ? { hp: e.hp, alive: e.alive } : null;
    }, res && res.uid);
    console.log('B 伤害:', JSON.stringify(res), '→ 房主侧:', JSON.stringify(a2));
    if (!res || !a2 || !(a2.hp < res.before)) {
      console.log('✗ 伤害转发失败');
      ok = false;
    }
    await A.screenshot({ path: `${OUT}/net-host.png` });
    await B.screenshot({ path: `${OUT}/net-client.png` });
  }
} catch (e) {
  console.log('异常:', e.message);
  ok = false;
}

if (errors.length) {
  console.log('页面错误:');
  for (const e of errors.slice(0, 20)) console.log('  ' + e);
  ok = false;
}
console.log(ok ? '✓ 联机冒烟测试通过' : '✗ 联机冒烟测试失败');
await browser.close();
process.exit(ok ? 0 : 1);
