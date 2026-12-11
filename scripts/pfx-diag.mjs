// pixelfx 诊断：检查每个特效实例的画布是否真的有像素，以及在世界中的可见性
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
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1500);
await page.evaluate(() => {
  window.__game.manual = true;
});
const step = (n) =>
  page.evaluate((k) => {
    const g = window.__game;
    for (let i = 0; i < k; i++) g.raid.update(0.05, g.input);
  }, n);
await step(6);

// 1) 沿相机前方排一排 billboard 特效（一定在视野内），先推进 0.35s 让特效展开再统计画布
const info = await page.evaluate(() => {
  const r = window.__game.raid, p = r.player, fx = r.fx;
  const pfx = fx.pfx;
  const fw = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
  const rt = { x: -Math.cos(p.yaw), z: Math.sin(p.yaw) };
  const ids = ['impacts/hit-spark', 'explosions/plasma-explosion', 'holy/smite', 'shadow/void-orb', 'projectiles/laser-bolt', 'arcane/rune-circle'];
  const out = [];
  ids.forEach((id, i) => {
    const side = (i - 2.5) * 2.7;
    const it = pfx.spawn(id, {
      x: p.pos.x + fw.x * 7.5 + rt.x * side,
      y: 2.6,
      z: p.pos.z + fw.z * 7.5 + rt.z * side,
      fit: 4, life: 3, priority: true,
    });
    if (!it) {
      out.push({ id, spawned: false, has: pfx.has(id) });
      return;
    }
    out.push({ id, it });
  });
  // 推进 0.35 秒
  for (let k = 0; k < 7; k++) {
    for (const o of out) if (o.it) o.it.inst.update(0.05 * o.it.speed);
  }
  const res = [];
  for (const o of out) {
    if (!o.it) {
      res.push({ id: o.id, spawned: false, has: pfx.has(o.id) });
      continue;
    }
    const it = o.it;
    pfx.draw(it);
    const d = it.ctx.getImageData(0, 0, it.w, it.h).data;
    let nz = 0, maxA = 0, sumA = 0;
    for (let k = 3; k < d.length; k += 4) {
      if (d[k] > 0) { nz++; sumA += d[k]; }
      if (d[k] > maxA) maxA = d[k];
    }
    res.push({
      id: o.id, spawned: true,
      size: [it.w, it.h], origin: [it.ox, it.oy],
      box: [it.box.x0, it.box.y0, it.box.x1, it.box.y1], measured: it.box.measured,
      content: [it.box.x1 - it.box.x0 + 1, it.box.y1 - it.box.y0 + 1],
      duration: it.meta.duration ?? null, loop: !!it.meta.loop,
      worldSize: [+(it.obj.scale.x).toFixed(2), +(it.obj.scale.y).toFixed(2)],
      pixels: nz, maxAlpha: maxA, avgAlpha: nz ? Math.round(sumA / nz) : 0,
      t: +it.inst.t.toFixed(2),
    });
  }
  return { out: res, player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw }, count: pfx.count };
});
console.log(JSON.stringify(info, null, 2));
await step(3);
await page.screenshot({ path: `${OUT}/diag-1.png` });

// 2) 强制关闭深度测试再截一张，判断是否被遮挡
await page.evaluate(() => {
  const pfx = window.__game.raid.fx.pfx;
  for (const it of pfx.items) {
    const m = (it.obj.userData.mesh || it.obj).material;
    if (m) {
      m.depthTest = false;
      m.needsUpdate = true;
    }
  }
});
await step(1);
await page.screenshot({ path: `${OUT}/diag-2.png` });

// 3) 渲染器/场景状态
const env = await page.evaluate(() => {
  const g = window.__game;
  const rd = g.renderer;
  const sc = g.raid.scene;
  return {
    outputColorSpace: rd.outputColorSpace,
    toneMapping: rd.toneMapping,
    exposure: rd.toneMappingExposure,
    shadowMap: rd.shadowMap.enabled,
    shadowType: rd.shadowMap.type,
    sunCast: g.raid.sun ? g.raid.sun.castShadow : null,
    camPos: g.raid.camera ? [g.raid.camera.position.x, g.raid.camera.position.y, g.raid.camera.position.z] : null,
    fog: sc.fog ? sc.fog.type || 'Fog' : null,
    bg: sc.background ? (sc.background.isColor ? sc.background.getHexString() : 'tex') : null,
    sky: !!g.raid.sky,
    lights: sc.children.filter((c) => c.isLight).map((c) => c.type + ':' + c.intensity),
  };
});
console.log('ENV', JSON.stringify(env));
if (errors.length) {
  console.log('页面告警/错误:');
  for (const e of errors.slice(0, 30)) console.log('  ' + e);
}
await browser.close();
