// 诊断 fx.js 实际用到的特效 id：是否存在、测量包围盒、实际世界尺寸、palette 影响
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT) || 5173;
const URL = `http://127.0.0.1:${PORT}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(m.type() + ': ' + m.text());
});
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1200);
await page.evaluate(() => {
  window.__game.manual = true;
});

const res = await page.evaluate(async () => {
  const { FX } = await import('/vendor/pixelfx/pixelfx.bundle.js');
  const { ramp } = await import('/src/pfx.js');
  const pfx = window.__game.raid.fx.pfx;
  const ids = ['impacts/hit-spark', 'impacts/ground-slam', 'impacts/blunt-hit', 'arcane/rune-circle', 'explosions/plasma-explosion', 'projectiles/laser-bolt', 'shadow/hex-sigil', 'holy/smite', 'shadow/void-orb'];
  const out = [];
  for (const id of ids) {
    const mod = FX[id];
    if (!mod) {
      out.push({ id, exists: false });
      continue;
    }
    const it = pfx.spawn(id, { x: 0, y: 5, z: 0, fit: 4, life: 5, priority: true, palette: ramp(0x0ac8b9) });
    if (!it) {
      out.push({ id, exists: true, spawned: false });
      continue;
    }
    for (let k = 0; k < 8; k++) it.inst.update(0.05 * it.speed);
    pfx.draw(it);
    const d = it.ctx.getImageData(0, 0, it.w, it.h).data;
    let nz = 0, sumA = 0, maxA = 0;
    for (let k = 3; k < d.length; k += 4) {
      if (d[k] > 0) { nz++; sumA += d[k]; }
      if (d[k] > maxA) maxA = d[k];
    }
    out.push({
      id, exists: true, spawned: true,
      canvas: [it.w, it.h],
      box: [it.box.x0, it.box.y0, it.box.x1, it.box.y1],
      measured: it.box.measured,
      content: [it.box.x1 - it.box.x0 + 1, it.box.y1 - it.box.y0 + 1],
      world: [+(it.obj.scale.x).toFixed(2), +(it.obj.scale.y).toFixed(2)],
      pixels: nz, avgA: nz ? Math.round(sumA / nz) : 0, maxA,
      duration: it.meta.duration ?? null, loop: !!it.meta.loop,
      t: +it.inst.t.toFixed(2),
      hasPaletteOpt: !!(mod.meta.options && mod.meta.options.palette),
      defaultPaletteLen: mod.meta.options && mod.meta.options.palette ? mod.meta.options.palette.length : 0,
      options: mod.meta.options ? Object.keys(mod.meta.options) : [],
    });
  }
  pfx.clear();
  return out;
});
for (const o of res) console.log(JSON.stringify(o));
await browser.close();
