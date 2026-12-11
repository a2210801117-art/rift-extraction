// 导出 pixelfx 特效原始合成 canvas（在浏览器里画，直接 toDataURL）
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
fs.mkdirSync('./shots', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 800, height: 600 },
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => { window.__game.manual = true; });

const cases = [
  ['holy/smite', 0.5], ['holy/smite', 0.9],
  ['impacts/blunt-hit', 0.25], ['explosions/plasma-explosion', 0.5],
];
for (const [id, t] of cases) {
  const dataUrl = await page.evaluate(async ({ id, t }) => {
    const { FX, createFrame, clearFrame, createFx } = await import('/vendor/pixelfx/pixelfx.bundle.js');
    const mod = FX[id]; if (!mod) return null;
    const meta = mod.meta || {}, size = meta.size || [96, 96];
    const origin = meta.origin || [Math.floor(size[0] / 2), size[1]];
    const frame = createFrame(size[0], size[1], origin[0], origin[1]);
    const inst = createFx(mod, { x: origin[0], y: origin[1], seed: 7 });
    inst.update(t);
    clearFrame(frame); inst.draw(frame);
    // 用项目自己的 Pfx.draw 逻辑合成
    const { Pfx } = await import('/src/pfx.js');
    const pfx = new Pfx(new (await import('three')).Scene());
    const it = pfx.spawn(id, { x: 0, y: 0, z: 0 });
    if (!it) return null;
    // 直接把 frame 画到 it 的画布
    it.inst = inst;
    pfx.draw(it);
    // 统计
    const d = it.ctx.getImageData(0, 0, it.w, it.h).data;
    let opaque = 0, white = 0;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3] > 200) { opaque++; if (d[k] > 240 && d[k + 1] > 240 && d[k + 2] > 240) white++; }
    }
    return { url: it.canvas.toDataURL(), stats: { size, opaque, white } };
  }, { id, t });
  if (!dataUrl) { console.log(id, 'spawn failed'); continue; }
  const name = `./shots/canvas-${id.replace('/', '-')}-t${t}.png`;
  fs.writeFileSync(name, Buffer.from(dataUrl.url.split(',')[1], 'base64'));
  console.log(id, 't=' + t, JSON.stringify(dataUrl.stats), '->', name);
}
await browser.close();
