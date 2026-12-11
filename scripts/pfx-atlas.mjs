// 特效图鉴：固定相机，把 fx.js 真实调用的特效逐个摆出来截图，用于人工验收
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5173;
const URL = `http://127.0.0.1:${PORT}/`;
const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });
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
  if (m.type() === 'error') console.log('console.error: ' + m.text());
});
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1500);
await page.evaluate(() => {
  window.__game.manual = true;
});

// 把相机固定在玩家上方斜后方，俯视一片空地
await page.evaluate(() => {
  const g = window.__game, r = g.raid;
  const p = r.player.pos;
  r.camera.position.set(p.x, 13, p.z + 15);
  r.camera.lookAt(p.x, 1.0, p.z - 2);
  r.camera.updateMatrixWorld();
  g.renderer.render(r.scene, r.camera);
});
await page.screenshot({ path: `${OUT}/atlas-0.png` });

const cases = [
  ['ring', 'fx.ring(x, z, 1, 2.2, 0.6, 0x0ac8b9)'],
  ['flash', 'fx.flash(x, 1.6, z, 1.6, 0.6, 0xffe27a)'],
  ['burst', 'fx.burst(x, 1.4, z, 0xff5a4a, 20, 6, 0.6, 6)'],
  ['disc', 'fx.disc(x, z, 2.4, 1.5, 0x8a5cff)'],
  ['arc', 'fx.arc(x, z, 0, 3.2, 0.8, 0.6, 0x4aa8ff)'],
  ['smite', "fx.named('holy/smite', x, 2.0, z, { fit: 5 })"],
  ['voidorb', "fx.named('shadow/void-orb', x, 2.0, z, { fit: 3.6, life: 2 })"],
  ['plasma', "fx.named('explosions/plasma-explosion', x, 2.0, z, { fit: 5 })"],
  ['beam', 'fx.beam(x-2.5, 2.2, z, x+2.5, 2.2, z, 0.8, 0.8, 0xfff2a8)'],
  ['tele', 'fx.telegraphCircle(x, z, 3, 1.6, 0xff3b30)'],
];

for (let i = 0; i < cases.length; i++) {
  const [name] = cases[i];
  const stat = await page.evaluate(
    (idx) => {
      const g = window.__game, r = g.raid, p = r.player.pos, fx = r.fx;
      fx.pfx.clear();
      // 清掉几何预警
      for (const e of fx.effects) r.scene.remove(e.mesh);
      fx.effects.length = 0;
      const x = p.x + (idx - 4.5) * 1.15, z = p.z - 2;
      switch (idx) {
        case 0: fx.ring(x, z, 1, 2.2, 0.6, 0x0ac8b9); break;
        case 1: fx.flash(x, 1.6, z, 1.6, 0.6, 0xffe27a); break;
        case 2: fx.burst(x, 1.4, z, 0xff5a4a, 20, 6, 0.6, 6); break;
        case 3: fx.disc(x, z, 2.4, 1.5, 0x8a5cff); break;
        case 4: fx.arc(x, z, 0, 3.2, 0.8, 0.6, 0x4aa8ff); break;
        case 5: fx.named('holy/smite', x, 2.0, z, { fit: 5 }); break;
        case 6: fx.named('shadow/void-orb', x, 2.0, z, { fit: 3.6, life: 2 }); break;
        case 7: fx.named('explosions/plasma-explosion', x, 2.0, z, { fit: 5 }); break;
        case 8: fx.beam(x - 2.5, 2.2, z, x + 2.5, 2.2, z, 0.8, 0.8, 0xfff2a8); break;
        case 9: fx.telegraphCircle(x, z, 3, 1.6, 0xff3b30); break;
      }
      // 推进到特效的峰值时刻（按实际播放时长 dur，而不是原始 duration）
      const first = fx.pfx.items[0];
      const D = first ? first.dur : 1;
      const loop = first ? !!first.meta.loop : false;
      const peak = loop ? 0.5 * D : 0.28 * D;
      const steps = Math.max(1, Math.round(peak / 0.05));
      for (let k = 0; k < steps; k++) {
        fx.pfx.update(0.05, r.camera);
        fx.particles.update(0.05);
        for (const e of fx.effects) {
          e.t += 0.05;
          if (e.onUpdate) e.onUpdate(e);
        }
      }
      r.camera.position.set(p.x, 13, p.z + 15);
      r.camera.lookAt(p.x, 1.0, p.z - 2);
      r.camera.updateMatrixWorld();
      g.renderer.render(r.scene, r.camera);
      // 读回合成后 canvas 的主色（非透明像素平均 RGB），判断 tint 是否生效
      const colorOf = (it) => {
        const d = it.ctx.getImageData(0, 0, it.w, it.h).data;
        let n = 0, r = 0, g = 0, b = 0, maxA = 0;
        for (let k = 0; k < d.length; k += 4) {
          if (d[k + 3] > 24) { n++; r += d[k]; g += d[k + 1]; b += d[k + 2]; }
          if (d[k + 3] > maxA) maxA = d[k + 3];
        }
        if (!n) return { n: 0 };
        const hx = (v) => Math.round(v / n).toString(16).padStart(2, '0');
        return { n, rgb: '#' + hx(r) + hx(g) + hx(b), maxA };
      };
      return {
        count: fx.pfx.count,
        items: fx.pfx.items.map((it) => ({
          id: it.id, mode: it.mode,
          w: +it.obj.scale.x.toFixed(2), h: +it.obj.scale.y.toFixed(2),
          t: +it.inst.t.toFixed(2), dur: +it.dur.toFixed(2),
          tint: it.tint, canvas: colorOf(it),
        })),
      };
    },
    i
  );
  await page.screenshot({ path: `${OUT}/atlas-${i + 1}-${name}.png` });
  console.log(name, JSON.stringify(stat));
}
await browser.close();
