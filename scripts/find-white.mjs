// 逐个触发证据场景里的 4 个特效，定位白块来源
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => { window.__game.manual = true; });

const cases = [
  ['flash', "fx.flash(x, 1.5, z, 3.2, 0.5, 0xffe27a)"],
  ['ring', "fx.ring(x, z, 1, 4, 0.5, 0x0ac8b9)"],
  ['burst', "fx.burst(x, 1.4, z, 0xff5a4a, 18, 6, 0.6, 6)"],
  ['smite', "fx.named('holy/smite', x + 3, 2, z - 2, { fit: 5, color: 0xffe27a })"],
];
for (const [name, code] of cases) {
  await page.evaluate((code) => {
    const g = window.__game, r = g.raid, p = r.player.pos, fx = r.fx;
    fx.clear();
    const x = p.x + 2, z = p.z - 5;
    const f = new Function('fx', 'x', 'z', code);
    f(fx, x, z);
    for (let k = 0; k < 4; k++) {
      fx.pfx.update(1 / 30, r.camera);
      fx.particles.update(1 / 30);
      for (const e of fx.effects) { e.t += 1 / 30; if (e.onUpdate) e.onUpdate(e); }
    }
    r.camera.position.set(p.x, 10, p.z + 13);
    r.camera.lookAt(p.x, 1.5, p.z - 4);
    r.camera.updateMatrixWorld(); g.renderer.render(r.scene, r.camera);
  }, code);
  await page.screenshot({ path: `./shots/review/isolate-${name}.png` });
  console.log('saved', name);
}
await browser.close();
