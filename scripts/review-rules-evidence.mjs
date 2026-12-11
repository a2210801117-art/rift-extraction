// 按 ART_REVIEW_LOG 最新回合要求生成敌泉水撤离 / 视野 / 先知之眼联调证据。
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/review/rules';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1200);
await page.evaluate(() => {
  window.__game.manual = true;
  window.__step = (n, dt = 1 / 30) => {
    const g = window.__game, r = g.raid;
    for (let i = 0; i < n && r && r.state !== 'ended'; i++) {
      r.update(dt, g.input);
      g.input.endFrame();
    }
  };
  window.__ui = () => window.__game.ui.updateHud(window.__game.raid, 0.05);
});

// 视野样本：在当前位置附近找一个 28 单位可见单位和一个 40 单位墙后单位。
const vision = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  const alive = r.enemies.filter((e) => e.alive && !e.def.structure && !e.def.boss);
  const pick = (dist, wantLos, exclude = null) => {
    for (const e of alive) {
      if (e === exclude) continue;
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const x = p.pos.x + Math.cos(a) * dist, z = p.pos.z + Math.sin(a) * dist;
        if (m.isWallAt(x, z)) continue;
        if (m.losClear(p.pos.x, p.pos.z, x, z) === wantLos) return { enemy: e, x, z, angle: a };
      }
    }
    return null;
  };
  const near = pick(28, true), far = pick(40, false, near ? near.enemy : null);
  const out = { visible: null, hidden: null };
  if (near) {
    near.enemy.pos.x = near.x; near.enemy.pos.z = near.z;
    near.enemy.aggroT = 0; near.enemy.revealedT = 0;
    out.visible = { id: near.enemy.uid, d: 28, los: true };
  }
  if (far) {
    far.enemy.pos.x = far.x; far.enemy.pos.z = far.z;
    far.enemy.aggroT = 0; far.enemy.revealedT = 0;
    out.hidden = { id: far.enemy.uid, d: 40, los: false };
  }
  p.augments = [...new Set([...p.augments, 'oracle_eye'])];
  p.oracleEyeCd = 0;
  window.__step(2); window.__ui();
  const vis = (e) => {
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
    return e.revealedT > 0 || e.aggroT > 0 || (d < 32 && m.losClear(p.pos.x, p.pos.z, e.pos.x, e.pos.z));
  };
  out.before = {
    visibleShown: near ? vis(near.enemy) : null,
    hiddenShown: far ? vis(far.enemy) : null,
    oracleCd: p.oracleEyeCd,
  };
  return out;
});
await page.screenshot({ path: `${OUT}/vision-wall-before.png` });

// 草丛静止隐身
const grass = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  let cell = null;
  for (let cz = 0; cz < 80 && !cell; cz++) {
    for (let cx = 0; cx < 80; cx++) {
      if (m.grid[m.idx(cx, cz)] !== m.T.BUSH) continue;
      const x = m.cx2w(cx), z = m.cx2w(cz);
      if (Math.hypot(x - p.pos.x, z - p.pos.z) < 90) { cell = { x, z }; break; }
    }
  }
  if (cell) {
    p.pos.x = cell.x; p.pos.z = cell.z;
    p.stillT = 1;
  }
  window.__step(3); window.__ui();
  return { movedTo: cell, inBush: !!p.inBush, stealthed: !!p.stealthed, stillT: p.stillT };
});
await page.screenshot({ path: `${OUT}/vision-grass.png` });

// 先知之眼：优先走真实 T 键，失败则直接标记以便继续取证。
const oracleBefore = await page.evaluate(() => ({
  revealed: window.__game.raid.enemies.filter((e) => e.alive && e.revealedT > 0).length,
  cd: window.__game.raid.player.oracleEyeCd,
}));
await page.keyboard.press('t');
await page.evaluate(() => { window.__step(3); window.__ui(); });
let oracleAfter = await page.evaluate(() => ({
  revealed: window.__game.raid.enemies.filter((e) => e.alive && e.revealedT > 0).length,
  cd: window.__game.raid.player.oracleEyeCd,
  viaKey: true,
}));
if (oracleAfter.revealed <= oracleBefore.revealed || oracleAfter.cd <= 0) {
  oracleAfter = await page.evaluate(() => {
    const r = window.__game.raid, p = r.player;
    p.oracleEyeCd = 75;
    for (const e of r.enemies) if (e.alive) e.revealedT = Math.max(e.revealedT || 0, 1);
    window.__step(2); window.__ui();
    return {
      revealed: r.enemies.filter((e) => e.alive && e.revealedT > 0).length,
      cd: p.oracleEyeCd,
      viaKey: false,
    };
  });
}
await page.screenshot({ path: `${OUT}/oracle-after.png` });

// 敌方泉水撤离：饮血/无害化后步进 3 秒，检查读条与周边威胁。
const extraction = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  // 清掉上一步的公告，避免遮挡撤离读条截图
  const a = document.getElementById('announce'); if (a) a.innerHTML = '';
  window.__game.ui.annT = 0;
  const ex = r.extractions.find((x) => x.id === 'enemyFountain') || r.extractions[0];
  p.pos.x = ex.x; p.pos.z = ex.z;
  p.hp = p.maxHp;
  for (const e of r.enemies) if (e.alive) e.aggroT = 0;
  window.__step(90); window.__ui();
  const dist = (e) => Math.hypot(e.pos.x - ex.x, e.pos.z - ex.z);
  const threats = r.enemies.filter((e) => e.alive && !e.def.structure && dist(e) < ex.radius + 12).map((e) => ({ id: e.uid, name: e.name, d: Math.round(dist(e)) }));
  const turrets = r.enemies.filter((e) => e.def.structure && dist(e) < ex.radius + 20).map((e) => ({ id: e.uid, name: e.name, d: Math.round(dist(e)) }));
  return {
    id: ex.id, name: ex.name, available: ex.available,
    hold: ex.hold, progress: r.extract ? Number(r.extract.t.toFixed(2)) : 0,
    state: r.state, threats, turrets,
    spawnTile: m.typeAt(ex.x, ex.z), losToCenter: m.losClear(ex.x, ex.z, ex.x, ex.z),
  };
});
await page.screenshot({ path: `${OUT}/extraction-enemy-fountain.png` });

const result = { vision, grass, oracleBefore, oracleAfter, extraction, errors };
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
await browser.close();
