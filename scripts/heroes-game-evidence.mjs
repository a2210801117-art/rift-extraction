// 十名新角色战斗镜头轮廓抽查：正/侧/背三视角 + 特效遮挡检查
// 输出：shots/heroes-game/<hero>-{front,side,back}.png, shots/heroes-game/skills/<hero>-r.png, report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game';
fs.mkdirSync(OUT + '/skills', { recursive: true });

const HEROES = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];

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

const report = { at: new Date().toISOString(), heroes: [], errors };

for (const hero of HEROES) {
  await page.evaluate((h) => {
    const g = window.__game;
    g.debugResetRaid();
    g.profile.hero = h;
    g.startRaid();
  }, hero);
  await wait(1600);

  const meta = await page.evaluate(() => {
    const g = window.__game, r = g.raid;
    if (!r) return null;
    g.manual = true;
    const p = r.player;
    p.xp = 0; p.gainXp(999999);
    p.level = Math.max(p.level, 18);
    p.pos.x = 134; p.pos.z = 134; p.hp = p.maxHp;
    // 隐藏 UI 与暂停，突出角色轮廓
    document.getElementById('pauseMenu')?.classList.add('hidden');
    document.getElementById('modal')?.classList.add('hidden');
    document.getElementById('announce') && (document.getElementById('announce').innerHTML = '');
    g.ui.annT = 0;
    for (const e of r.enemies) if (e.alive) { e.aggroT = 0; }
    // 记录模型尺寸信息，用于评估"可辨认度"的客观依据
    const box = new (p.model.group.constructor === Object ? Object : window.THREEBOX || Object)();
    let meshes = 0;
    const bounds = { minY: 1e9, maxY: -1e9, minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
    p.model.group.updateWorldMatrix(true, true);
    p.model.group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      o.geometry.computeBoundingBox?.();
      const bb = o.geometry.boundingBox;
      if (!bb) return;
      const v = o.position;
      bounds.minY = Math.min(bounds.minY, v.y + bb.min.y);
      bounds.maxY = Math.max(bounds.maxY, v.y + bb.max.y);
      bounds.minX = Math.min(bounds.minX, v.x + bb.min.x);
      bounds.maxX = Math.max(bounds.maxX, v.x + bb.max.x);
      bounds.minZ = Math.min(bounds.minZ, v.z + bb.min.z);
      bounds.maxZ = Math.max(bounds.maxZ, v.z + bb.max.z);
    });
    return {
      hero: p.heroId,
      name: p.hero.name,
      height: +(bounds.maxY - bounds.minY).toFixed(2),
      width: +(bounds.maxX - bounds.minX).toFixed(2),
      depth: +(bounds.maxZ - bounds.minZ).toFixed(2),
      meshes,
      hasMuzzle: !!(p.model.parts && p.model.parts.muzzle),
      modelType: p.model.asset ? 'glb' : 'procedural',
    };
  });
  if (!meta) { report.heroes.push({ hero, missing: true }); continue; }

  // 三视角：转动角色 yaw 而不是移动相机，保证背景一致
  for (const [view, yaw] of [['front', Math.PI], ['side', Math.PI / 2], ['back', 0]]) {
    await page.evaluate((y) => {
      const r = window.__game.raid, p = r.player;
      p.yaw = y;
      p.cd = { q: 0, w: 0, e: 0, r: 0, d: 0 };
      p.channel = null;
      // 清掉上一个视角残留的特效/粒子，避免光斑盖住角色轮廓
      r.fx.clear();
      for (let i = 0; i < 3; i++) r.update(1 / 60, window.__game.input);
    }, yaw);
    await wait(120);
    await page.screenshot({ path: `${OUT}/${hero}-${view}.png`, clip: { x: 420, y: 180, width: 440, height: 460 } });
  }

  // 每个英雄放一次 R 技能，检查是否遮挡主体
  const ultInfo = await page.evaluate(async () => {
    const g = window.__game, r = g.raid, p = r.player;
    p.pos.x = 134; p.pos.z = 134; p.yaw = Math.PI; p.pitch = -0.32;
    p.cd = { q: 0, w: 0, e: 0, r: 0, d: 0 };
    p.mp = p.maxMp || 1; p.channel = null;
    const { castSkill } = await import('/src/skills.js');
    const ok = castSkill(r, p, 'r');
    const steps = Math.round(1.05 * 60);
    for (let i = 0; i < steps; i++) r.update(1 / 60, g.input);
    return { cast: ok, level: p.level };
  });
  await wait(80);
  await page.screenshot({ path: `${OUT}/skills/${hero}-r.png` });
  report.heroes.push({ ...meta, ult: ultInfo });
}

report.errors = errors;
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ heroes: report.heroes, errors }, null, 2));
await browser.close();
