// 量化敌方泉水撤离点是否被防御塔/敌方单位覆盖成"无法安全读条"的堵点。
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/review/rules';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C://Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1200);

const result = await page.evaluate(() => {
  const r = window.__game.raid;
  const ex = r.extractions.find((x) => x.id === 'enemyFountain') || r.extractions[0];
  const dist = (e) => Math.hypot(e.pos.x - ex.x, e.pos.z - ex.z);
  const turrets = r.enemies.filter((e) => e.def.structure).map((e) => ({
    id: e.uid, name: e.name, d: Number(dist(e).toFixed(1)),
    range: e.def.range, aggro: e.def.aggro, alive: e.alive,
    coversCenter: dist(e) <= e.def.range,
    coversEdge: dist(e) <= e.def.range + ex.radius,
  })).sort((a, b) => a.d - b.d);
  const units = r.enemies.filter((e) => e.alive && !e.def.structure).map((e) => ({
    id: e.uid, name: e.name, d: Number(dist(e).toFixed(1)), aggro: e.def.aggro || 0,
  })).sort((a, b) => a.d - b.d);
  return {
    extraction: { id: ex.id, name: ex.name, x: ex.x, z: ex.z, radius: ex.radius, hold: ex.hold, available: ex.available },
    nearestTurret: turrets[0] || null,
    turretsCoveringCenter: turrets.filter((t) => t.coversCenter),
    turretsCoveringEdge: turrets.filter((t) => t.coversEdge),
    allTurrets: turrets,
    unitsWithinRadiusPlus12: units.filter((u) => u.d <= ex.radius + 12),
    nearestUnits: units.slice(0, 6),
  };
});
result.errors = errors;
fs.writeFileSync(`${OUT}/extraction-blockers.json`, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
await browser.close();
