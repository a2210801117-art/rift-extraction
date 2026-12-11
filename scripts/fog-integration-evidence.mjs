// 战争迷雾 + 新角色 + 技能图标 + 强化卡 联调证据（回应 17:19 回合 4 项要求）
// 输出：shots/fog/*.png + fog.json, shots/icons/*.png, shots/augment/*.png
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

for (const d of ['shots/fog', 'shots/icons', 'shots/augment']) fs.mkdirSync(d, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text().slice(0, 160)); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1500);

const results = {};

// ---------- 1. 普通视野边界 / 墙后 / 草丛 ----------
results.vision = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  window.__game.manual = true;
  p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.pitch = -0.42;
  const find = (dist, wantLos) => {
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const x = p.pos.x + Math.cos(a) * dist, z = p.pos.z + Math.sin(a) * dist;
      if (m.isWallAt(x, z)) continue;
      if (m.losClear(p.pos.x, p.pos.z, x, z) === wantLos) return { x, z, angle: a };
    }
    return null;
  };
  const inside = find(24, true);    // 36 内且有视线
  const outside = find(48, true);   // 超过 36
  // 36 内但墙后：逐距离扫，找第一个无视线的点
  let behind = null;
  for (const d of [14, 18, 22, 26, 30, 34]) {
    behind = find(d, false);
    if (behind) break;
  }
  const samples = [];
  for (const [name, spot, expect] of [['inside-24', inside, true], ['outside-48', outside, false], ['behind-wall-22', behind, false]]) {
    if (!spot) { samples.push({ name, missing: true }); continue; }
    const cx = Math.floor((spot.x + m.HALF) / m.CS), cz = Math.floor((spot.z + m.HALF) / m.CS);
    const center = { x: (cx + 0.5) * m.CS - m.HALF, z: (cz + 0.5) * m.CS - m.HALF };
    samples.push({
      name,
      x: +spot.x.toFixed(1), z: +spot.z.toFixed(1),
      dist: Math.round(Math.hypot(spot.x - p.pos.x, spot.z - p.pos.z)),
      losExact: m.losClear(p.pos.x, p.pos.z, spot.x, spot.z),
      losCellCenter: m.losClear(p.pos.x, p.pos.z, center.x, center.z),
      cellCenter: { x: +center.x.toFixed(1), z: +center.z.toFixed(1) },
      visible: r.isPositionVisible(spot.x, spot.z),
      expect,
    });
  }
  return { samples, fogMeshExists: !!r.scene.getObjectByName('MOBA_Vision_Fog') };
});

// 把视野样本放到敌人身上并用镜头取景
results.visionShots = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  const find = (dist, wantLos) => {
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const x = p.pos.x + Math.cos(a) * dist, z = p.pos.z + Math.sin(a) * dist;
      if (m.isWallAt(x, z)) continue;
      if (m.losClear(p.pos.x, p.pos.z, x, z) === wantLos) return { x, z };
    }
    return null;
  };
  const alive = r.enemies.filter((e) => e.alive && !e.def.boss && !e.def.structure && !e.def.hero && (e.height || 9) < 2.6);
  const a = find(24, true), c = find(48, true);
  const out = {};
  if (alive[0] && a) { alive[0].pos.x = a.x; alive[0].pos.z = a.z; alive[0].aggroT = 0; out.insideUid = alive[0].uid; }
  if (alive[1] && c) { alive[1].pos.x = c.x; alive[1].pos.z = c.z; alive[1].aggroT = 0; out.outsideUid = alive[1].uid; }
  for (let i = 0; i < 30; i++) r.update(1 / 60, window.__game.input);
  out.insideVisible = alive[0] ? alive[0].group.visible : null;
  out.outsideVisible = alive[1] ? alive[1].group.visible : null;
  out.insideBarHidden = alive[0] && alive[0].bar ? alive[0].bar.hidden : null;
  out.outsideBarHidden = alive[1] && alive[1].bar ? alive[1].bar.hidden : null;
  return out;
});
await page.screenshot({ path: 'shots/fog/01-vision-boundary.png' });

// ---------- 2. 草丛显隐 ----------
results.grass = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  let cell = null;
  for (let cz = 0; cz < 80 && !cell; cz++) {
    for (let cx = 0; cx < 80; cx++) {
      if (m.grid[m.idx(cx, cz)] !== m.T.BUSH) continue;
      const x = m.cx2w(cx), z = m.cx2w(cz);
      const bodyClear = [[1,0],[-1,0],[0,1],[0,-1],[.7,.7],[-.7,.7],[.7,-.7],[-.7,-.7]]
        .every(([dx,dz]) => !m.isWallAt(x + dx * 1.1, z + dz * 1.1));
      if (bodyClear && Math.hypot(x - p.pos.x, z - p.pos.z) < 80) { cell = { x, z }; break; }
    }
  }
  if (cell) {
    p.pos.x = cell.x; p.pos.z = cell.z; p.stillT = 0; p.revealT = 0;
    window.__game.input.keys.clear(); window.__game.input.pressed.clear(); window.__game.input.mouseDown = false;
  }
  for (let i = 0; i < 36; i++) r.update(1 / 60, window.__game.input);
  return { movedTo: cell, inBush: !!p.inBush, stillT: +p.stillT.toFixed(2), stealthed: !!p.stealthed };
});
await page.screenshot({ path: 'shots/fog/02-grass.png' });

// ---------- 3. 敌方泉水：远处 vs 接近 ----------
results.fountain = await page.evaluate(async () => {
  const r = window.__game.raid, p = r.player;
  const ex = r.extractions.find((x) => x.id === 'enemyFountain') || r.extractions[0];
  const out = { far: null, near: null };
  // 远处（60+ 单位外）
  const farX = ex.x - 62, farZ = ex.z + 62;
  p.pos.x = farX; p.pos.z = farZ; p.yaw = Math.atan2(ex.x - farX, ex.z - farZ); p.pitch = -0.25;
  for (let i = 0; i < 30; i++) r.update(1 / 60, window.__game.input);
  out.far = {
    dist: Math.round(Math.hypot(p.pos.x - ex.x, p.pos.z - ex.z)),
    fountainVisible: r.isPositionVisible(ex.x, ex.z),
    containersNear: r.containers.filter((c) => Math.hypot(c.x - ex.x, c.z - ex.z) < 30).map((c) => ({ id: c.id, visible: r.isPositionVisible(c.x, c.z) })),
    enemiesNear: r.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - ex.x, e.pos.z - ex.z) < 30).map((e) => ({ uid: e.uid, visible: e.group.visible })),
  };
  return out;
});
await page.screenshot({ path: 'shots/fog/03-fountain-far.png' });

results.fountain.near = await page.evaluate(async () => {
  const r = window.__game.raid, p = r.player;
  const ex = r.extractions.find((x) => x.id === 'enemyFountain') || r.extractions[0];
  p.pos.x = ex.x; p.pos.z = ex.z + 10; p.yaw = Math.PI; p.pitch = -0.3;
  p.hp = p.maxHp;
  for (const e of r.enemies) if (e.alive) e.aggroT = 0;
  for (let i = 0; i < 30; i++) r.update(1 / 60, window.__game.input);
  return {
    dist: Math.round(Math.hypot(p.pos.x - ex.x, p.pos.z - ex.z)),
    fountainVisible: r.isPositionVisible(ex.x, ex.z),
    containersNear: r.containers.filter((c) => Math.hypot(c.x - ex.x, c.z - ex.z) < 30).map((c) => ({ id: c.id, visible: r.isPositionVisible(c.x, c.z) })),
    enemiesNear: r.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - ex.x, e.pos.z - ex.z) < 30).map((e) => ({ uid: e.uid, visible: e.group.visible })),
  };
});
await page.screenshot({ path: 'shots/fog/04-fountain-near.png' });

// ---------- 4. 先知之眼 T 键揭示前后 ----------
results.oracle = await page.evaluate(async () => {
  const r = window.__game.raid, p = r.player;
  p.augments = [...new Set([...(p.augments || []), 'oracle_eye'])];
  p.oracleEyeCd = 0;
  for (let i = 0; i < 4; i++) r.update(1 / 60, window.__game.input);
  const before = {
    revealed: r.enemies.filter((e) => e.alive && e.revealedT > 0).length,
    cd: p.oracleEyeCd,
    exploredCount: r.visionExplored ? r.visionExplored.reduce((a, b) => a + b, 0) : null,
  };
  return before;
});
await page.screenshot({ path: 'shots/fog/05-oracle-before.png' });
await page.keyboard.press('y');
await page.evaluate(() => { const r = window.__game.raid; for (let i = 0; i < 4; i++) r.update(1 / 60, window.__game.input); });
results.oracleAfter = await page.evaluate(() => {
  const r = window.__game.raid, p = r.player;
  return {
    revealed: r.enemies.filter((e) => e.alive && e.revealedT > 0).length,
    cd: Number((p.oracleEyeCd || 0).toFixed(1)),
    globalRevealT: Number((r.globalRevealT || 0).toFixed(2)),
    // 先知之眼不应把全图永久记为已探索
    exploredCount: r.visionExplored ? r.visionExplored.reduce((a, b) => a + b, 0) : null,
    totalCells: r.visionExplored ? r.visionExplored.length : null,
  };
});
await page.screenshot({ path: 'shots/fog/06-oracle-after.png' });

// ---------- 5. HUD 技能图标（十英雄）----------
const iconShots = [];
for (const hero of ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke']) {
  await page.evaluate((h) => {
    const g = window.__game;
    g.debugResetRaid();
    g.profile.hero = h;
    g.startRaid();
  }, hero);
  await wait(1400);
  await page.evaluate((h) => {
    const g = window.__game, r = g.raid;
    if (!r) return;
    g.manual = true;
    const p = r.player;
    p.xp = 0; p.gainXp(999999);
    p.level = Math.max(p.level, 18);
    g.ui.annT = 0;
    const an = document.getElementById('announce'); if (an) an.innerHTML = '';
    document.getElementById('modal')?.classList.add('hidden');
  }, hero);
  await wait(500);
  // gainXp 会把强化弹窗异步 reopen，遮住技能栏；取证截图时临时隐藏，拍完恢复。
  await page.evaluate(() => { const m = document.getElementById('modal'); if (m) m.style.display = 'none'; });
  const f = `shots/icons/${hero}.png`;
  // 技能栏位置随 HUD 改版移动过，固定 clip 会拍到强化按钮；按实际元素取框。
  const skillsBox = await page.evaluate(() => {
    const b = document.querySelector('#skills')?.getBoundingClientRect();
    if (!b) return null;
    const x = Math.max(0, Math.floor(b.x - 8)), y = Math.max(0, Math.floor(b.y - 8));
    return {
      x, y,
      width: Math.min(1280 - x, Math.ceil(b.width + 16)),
      height: Math.min(720 - y, Math.ceil(b.height + 16)),
    };
  });
  if (skillsBox) await page.screenshot({ path: f, clip: skillsBox });
  else await page.screenshot({ path: f });
  await page.evaluate(() => { const m = document.getElementById('modal'); if (m) m.style.display = ''; });
  const info = await page.evaluate(() => {
    const r = window.__game.raid;
    const p = r && r.player;
    if (!p) return null;
    // #skills 下按 q/w/e/r 顺序渲染 4 个 .skill（前 4 个），每个含 .skill-icon svg 与 .skill-name
    const nodes = [...document.querySelectorAll('#skills .skill')].filter((el) => !el.classList.contains('summ')).slice(0, 4);
    return {
      hero: p.heroId,
      skills: ['q', 'w', 'e', 'r'].map((k, i) => {
        const el = nodes[i];
        // 图标载体已从内联 SVG 换成 AI 图集精灵（.ai-skill-illustration）。
        // 两种形态都算有效图标，并记录图集来源/坐标，便于发现映射错位。
        const svgEl = el?.querySelector('.skill-icon svg');
        const atlasEl = el?.querySelector('.skill-icon .ai-skill-illustration');
        const style = atlasEl ? getComputedStyle(atlasEl) : null;
        return {
          k,
          name: p.hero.skills[k].name,
          renderedName: el?.querySelector('.skill-name')?.textContent || '',
          icon: !!(svgEl || atlasEl),
          svg: !!svgEl,
          atlas: !!atlasEl,
          atlasSrc: style?.backgroundImage || '',
          atlasPos: style?.backgroundPosition || '',
          paths: svgEl ? svgEl.querySelectorAll('path, circle, polygon, line').length : 0,
        };
      }),
    };
  });
  iconShots.push({ hero, file: f, info });
}
results.icons = iconShots;

// ---------- 6. 强化卡：刷新前后 ----------
await page.evaluate(() => {
  const g = window.__game;
  g.debugResetRaid();
  g.profile.hero = 'garen';
  g.startRaid();
});
await wait(1500);
results.augment = await page.evaluate(async () => {
  const g = window.__game, r = g.raid;
  g.manual = true;
  const p = r.player;
  const out = { levels: [], raritiesSameAcrossRerolls: null };
  // 隐藏暂停菜单（input.unlock 会触发）与升级公告，避免遮挡强化卡
  document.getElementById('pauseMenu')?.classList.add('hidden');
  g.ui.annT = 0;
  const an = document.getElementById('announce'); if (an) an.innerHTML = '';
  // 直接打开 4 级三选一
  p.level = 3; p.xp = 0; p.gainXp(999999);
  await new Promise((res) => setTimeout(res, 300));
  document.getElementById('pauseMenu')?.classList.add('hidden');
  const cards = [...document.querySelectorAll('#modal .augment-card')];
  const augments = (await import('/src/data.js')).AUGMENTS;
  out.before = cards.map((c) => ({
    cls: [...c.classList].find((x) => x.startsWith('tier-')) || '',
    name: c.querySelector('strong')?.textContent || '',
    rarity: c.querySelector('.augment-rarity')?.textContent || '',
    id: augments.find((a) => a.name === c.querySelector('strong')?.textContent)?.id || '',
  }));
  out.boxCls = document.querySelector('#modal .augment-box')?.className || '';
  return out;
});
await page.screenshot({ path: 'shots/augment/01-before-refresh.png' });

results.augment.after = await page.evaluate(async () => {
  const beforeButtons = [...document.querySelectorAll('#modal .augment-refresh')];
  if (beforeButtons[0]) beforeButtons[0].click();
  await new Promise((res) => setTimeout(res, 250));
  const cards = [...document.querySelectorAll('#modal .augment-card')];
  const augments = (await import('/src/data.js')).AUGMENTS;
  return {
    cards: cards.map((c) => ({
      cls: [...c.classList].find((x) => x.startsWith('tier-')) || '',
      name: c.querySelector('strong')?.textContent || '',
      rarity: c.querySelector('.augment-rarity')?.textContent || '',
      id: augments.find((a) => a.name === c.querySelector('strong')?.textContent)?.id || '',
    })),
    refreshDisabled: [...document.querySelectorAll('#modal .augment-refresh')].map((b) => b.disabled),
  };
});
results.augment.recheck = await page.evaluate(async () => {
  const first = document.querySelector('#modal .augment-refresh');
  first?.click();
  await new Promise((res) => setTimeout(res, 250));
  return [...document.querySelectorAll('#modal .augment-card strong')].map((el) => el.textContent || '');
});
await page.screenshot({ path: 'shots/augment/02-after-refresh.png' });

results.errors = errors;
const checks = {
  fogMeshPresent: results.vision.fogMeshExists,
  visionBoundaryCorrect: results.vision.samples.filter((s) => !s.missing).every((s) => s.visible === s.expect),
  // 单列：格子中心采样导致的"墙后看穿"，用于向角色侧报告精度问题（不算本脚本失败项，但会写进日志）
  cellSamplingArtifacts: results.vision.samples.filter((s) => !s.missing && s.visible !== s.expect && s.losExact !== s.losCellCenter).map((s) => s.name),
  enemyVisibilityFollowsFog: results.visionShots.insideVisible === true && results.visionShots.outsideVisible === false,
  grassStealthWorks: results.grass.stealthed === true,
  fountainHiddenWhenFar: results.fountain.far.fountainVisible === false,
  fountainVisibleWhenNear: results.fountain.near.fountainVisible === true,
  oracleReveals: (results.oracleAfter.revealed || 0) > (results.oracle.revealed || 0),
  oracleKeepsCooldown: results.oracleAfter.cd > 0,
  oracleDoesNotMarkAllExplored: (results.oracleAfter.exploredCount || 0) < (results.oracleAfter.totalCells || 1),
  allTenHeroesRendered: results.icons.length === 10 && results.icons.every((i) => i.info && i.info.skills.every((s) => s.icon && s.renderedName === s.name)),
  augmentCardsHaveTier: (results.augment.before || []).length >= 3 && (results.augment.before || []).every((c) => c.cls.startsWith('tier-')),
  augmentRefreshKeepsTier: (() => {
    const b = results.augment.before || [], a = results.augment.after?.cards || [];
    if (!b.length || !a.length) return false;
    return b[0].cls === a[0].cls; // 第一张刷新后品质不变
  })(),
  augmentRefreshChangesOnlyTargetSlot: (() => {
    const b = results.augment.before || [], a = results.augment.after?.cards || [];
    return b.length === 3 && a.length === 3 && b[0].id !== a[0].id && b[1].id === a[1].id && b[2].id === a[2].id;
  })(),
  augmentRefreshNeverRepeatsSeenCard: (() => {
    const b = results.augment.before || [], a = results.augment.after?.cards || [];
    return b.length === 3 && a.length === 3 && !!a[0].id && !b.some((x) => x.id === a[0].id) && new Set(a.map((x) => x.id)).size === 3;
  })(),
  augmentRefreshIsOneUsePerSlot: (() => {
    const disabled = results.augment.after?.refreshDisabled || [];
    const names = results.augment.after?.cards?.map((x) => x.name) || [];
    return disabled.length === 3 && disabled[0] === true && disabled[1] === false && disabled[2] === false
      && JSON.stringify(names) === JSON.stringify(results.augment.recheck || []);
  })(),
  noErrors: errors.length === 0,
};
results.checks = checks;
results.pass = Object.values(checks).every(Boolean);
fs.writeFileSync('shots/fog/fog.json', JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify({ checks, pass: results.pass, errors, vision: results.vision, oracle: results.oracle, oracleAfter: results.oracleAfter, fountainFar: results.fountain.far, fountainNear: results.fountain.near }, null, 2));
await browser.close();
process.exitCode = results.pass ? 0 : 1;
