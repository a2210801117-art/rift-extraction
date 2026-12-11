// 掉落品质光效证据：验证容器光束色与 UI 稀有度一致，并验证 32 单位/LOS 裁剪。
// 输出：shots/loot/{tiers.png, gating.png, report.json}
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/loot';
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
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text()); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1200);

// 1) 品质色表：核对容器光束色 == RARITY 颜色
const tiers = await page.evaluate(async () => {
  const r = window.__game.raid;
  const { CONTAINERS, RARITY, RARITY_KEYS, LOOT_TABLES, ITEMS } = await import('/src/data.js');
  const out = [];
  for (const [type, cfg] of Object.entries(CONTAINERS)) {
    const tier = r.lootTierColor(cfg.table);
    const tb = LOOT_TABLES[cfg.table];
    // 独立复核：从掉落池里找最高 order
    let best = -1, bestKey = 'common';
    for (const e of tb.pool) {
      const it = ITEMS[e.id];
      if (!it || !it.rarity || !RARITY[it.rarity]) continue;
      if (RARITY[it.rarity].order > best) { best = RARITY[it.rarity].order; bestKey = it.rarity; }
    }
    out.push({
      type, container: cfg.name, table: cfg.table,
      tierKey: tier && tier.key, tierHex: tier && '#' + tier.color.toString(16).padStart(6, '0'),
      expectedKey: bestKey, expectedHex: RARITY[bestKey].color,
      match: !!(tier && tier.key === bestKey),
    });
  }
  return out;
});

// 2) 视野裁剪：把三个容器分别放到"近处可见 / 远处超 32 / 墙后"三种位置
const gating = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const r = window.__game.raid, p = r.player;
  window.__game.manual = true;
  p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.pitch = -0.30;
  for (const e of r.enemies) if (e.alive) { e.pos.x = 40; e.pos.z = 40; e.aggroT = 0; }

  // 找有视线/无视线的落点
  const find = (dist, wantLos) => {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const x = p.pos.x + Math.cos(a) * dist, z = p.pos.z + Math.sin(a) * dist;
      if (m.isWallAt(x, z)) continue;
      if (m.losClear(p.pos.x, p.pos.z, x, z) === wantLos) return { x, z };
    }
    return null;
  };
  const near = find(12, true), far = find(44, false) || find(44, true), behind = find(20, false);

  // 借用三个真实容器，改位置
  const cs = r.containers.slice(0, 3);
  const spots = [near, far, behind];
  const info = [];
  cs.forEach((c, i) => {
    const s = spots[i];
    if (!s) return;
    c.x = s.x; c.z = s.z;
    c.model.group.position.set(s.x, 0, s.z);
    c.opened = false; c.anim = 0; c.beaconShown = undefined;
    c.model.parts.beacon.visible = true;
    info.push({ id: c.id, type: c.type, tier: c.tier, x: +s.x.toFixed(1), z: +s.z.toFixed(1), dist: Math.round(Math.hypot(s.x - p.pos.x, s.z - p.pos.z)) });
  });
  // 跑几帧让裁剪生效
  for (let i = 0; i < 10; i++) r.update(1 / 60, window.__game.input);
  return cs.map((c, i) => ({
    ...info[i],
    visible: r.containerVisible(c),
    beaconVisible: c.model.parts.beacon.visible,
    emissive: Number(c.model.parts.glowMat.emissiveIntensity.toFixed(2)),
    expectedVisible: i === 0,
  }));
});
await page.screenshot({ path: `${OUT}/gating.png` });

// 3) 品质对照：把各档容器并排放到玩家正前方
await page.evaluate(async () => {
  const r = window.__game.raid, p = r.player;
  p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.pitch = -0.55;
  const order = ['supply', 'gear', 'void', 'baron', 'corpse'];
  // 按容器类型各取一个，才能看出品质色差异（前 5 个可能全是补给箱）
  const cs = order.map((t) => r.containers.find((c) => c.type === t)).filter(Boolean);
  cs.forEach((c, i) => {
    const x = 134 + (i - (cs.length - 1) / 2) * 4.5, z = 142;
    c.x = x; c.z = z;
    c.model.group.position.set(x, 0, z);
    c.opened = false; c.anim = 0; c.beaconShown = undefined;
    c.model.parts.lidPivot.rotation.x = 0;
  });
  for (let i = 0; i < 8; i++) r.update(1 / 60, window.__game.input);
  // HUD 标注
  const hud = document.createElement('div');
  hud.id = 'loot-tier-hud';
  hud.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;background:#000c;color:#fff;padding:10px 12px;font:12px monospace;line-height:1.6;border:1px solid #4aa8ff;white-space:pre';
  hud.textContent = '品质光效（光束色 = 掉落表最高可能品质）\n' + cs.map((c) => `${c.name}  →  ${c.tier}  #${c.tierColor.toString(16).padStart(6, '0')}`).join('\n');
  document.body.appendChild(hud);
});
await page.screenshot({ path: `${OUT}/tiers.png` });

const allMatch = tiers.every((t) => t.match);
const gatingOk = gating.every((g) => g.visible === g.expectedVisible && g.beaconVisible === g.expectedVisible);
const report = { at: new Date().toISOString(), tiers, gating, checks: { allTierColorsMatchUI: allMatch, gatingFollowsVisionRule: gatingOk, noErrors: errors.length === 0 }, errors };
report.pass = allMatch && gatingOk && errors.length === 0;
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
