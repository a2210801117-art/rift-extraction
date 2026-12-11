// 调试：复现出生点 (74,-2) 处的紫色平面
import puppeteer from 'puppeteer-core';

const PORT = 4173;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0' });
await page.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1500));
const out = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  p.pos.x = 74;
  p.pos.z = -2;
  p.yaw = -1.5438;
  p.pitch = -0.14;
  r.update(1 / 30, g.input);
  const res = [];
  r.scene.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const m = o.material;
    if (Array.isArray(m)) return;
    const wp = o.getWorldPosition(new o.position.constructor());
    const sc = o.getWorldScale(new o.position.constructor());
    const d = Math.hypot(wp.x - p.pos.x, wp.z - p.pos.z);
    if (d > 14) return;
    res.push({ type: o.geometry.type, col: m.color ? m.color.getHexString() : '', em: m.emissive ? m.emissive.getHexString() : '', pos: [wp.x.toFixed(1), wp.y.toFixed(1), wp.z.toFixed(1)], scale: [sc.x.toFixed(2), sc.y.toFixed(2), sc.z.toFixed(2)], d: d.toFixed(1), opacity: m.opacity, blending: m.blending, inst: o.isInstancedMesh ? o.count : undefined });
  });
  res.sort((a, b) => a.d - b.d);
  return { res: res.slice(0, 60), n: res.length, cam: r.camera.position.toArray().map((v) => v.toFixed(1)) };
});
console.log(JSON.stringify(out.res.map((x) => `${x.type} col=${x.col} em=${x.em} pos=${x.pos} scale=${x.scale} d=${x.d} op=${x.opacity} blend=${x.blending} inst=${x.inst}`), null, 1));
console.log('n', out.n, 'cam', out.cam);
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: './shots/debug-purple.png' });
await browser.close();
