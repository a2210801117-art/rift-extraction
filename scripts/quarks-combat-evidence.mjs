// three.quarks 实战 A/B 证据：水面/暗色地面触发前中后 + 12 系统性能采样
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

fs.mkdirSync('./shots/quarks', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text()); });

await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await sleep(1400);
await page.evaluate(() => { window.__game.manual = true; });

// 手动推进特效，避免 frozen 时游戏循环不更新 fx
const step = (n) => page.evaluate((n) => {
  const g = window.__game, r = g.raid;
  for (let i = 0; i < n; i++) r.fx.update(1 / 30, r.camera, 1280, 720);
  g.renderer.render(r.scene, r.camera);
}, n);

async function sceneShots(label, cameraSetup, color) {
  await page.evaluate((setup) => {
    const g = window.__game, r = g.raid, p = r.player.pos;
    r.fx.clear();
    // eslint-disable-next-line no-new-func
    new Function('g', 'r', 'p', setup)(g, r, p);
    g.renderer.render(r.scene, r.camera);
  }, cameraSetup);
  await page.screenshot({ path: `./shots/quarks/${label}-before.png` });

  await page.evaluate(({ color }) => {
    const g = window.__game, r = g.raid, fx = r.fx, at = window.__reviewAt;
    fx.setQuarks(true);
    fx.quarksHit(at.x, 1.35, at.z, color, { scale: 1.9, count: 36, life: 0.72 });
    fx.ring(at.x, at.z, 0.6, 3.4, 0.4, color);
  }, { color });
  await step(4);
  await page.screenshot({ path: `./shots/quarks/${label}-mid.png` });
  await step(18);
  await page.screenshot({ path: `./shots/quarks/${label}-after.png` });
}

// 白天水面
await sceneShots('water', `
  r.camera.position.set(p.x, 10, p.z + 13);
  r.camera.lookAt(p.x, 1.5, p.z - 4);
  r.camera.updateMatrixWorld();
  window.__reviewAt = { x: p.x + 2, z: p.z - 5 };
`, 0xffd36b);

// 暗色地面/树林背景
await sceneShots('dark', `
  r.camera.position.set(p.x + 6, 6.5, p.z + 9);
  r.camera.lookAt(p.x - 4, 1.6, p.z - 6);
  r.camera.updateMatrixWorld();
  window.__reviewAt = { x: p.x, z: p.z - 5 };
`, 0xff8a3a);

// A/B：关闭 quarks，旧 particles.burst + pixelfx 保留
await page.evaluate(() => {
  const g = window.__game, r = g.raid, fx = r.fx, at = window.__reviewAt;
  fx.clear();
  fx.setQuarks(false);
  fx.burst(at.x, 1.35, at.z, 0xff8a3a, 28, 6, 0.6, 6);
  fx.ring(at.x, at.z, 0.6, 3.4, 0.4, 0xff8a3a);
});
await step(4);
await page.screenshot({ path: './shots/quarks/dark-old-mid.png' });
await page.evaluate(() => window.__game.raid.fx.setQuarks(true));

// 性能：解冻游戏循环，先测空场基线，再测 12 系统 + 13th 触发上限淘汰
const perf = await page.evaluate(async () => {
  const r = window.__game.raid, q = r.fx.quarks, p = r.player.pos;
  window.__game.manual = false;
  const sample = async (frames) => {
    const gaps = [];
    let last = performance.now();
    await new Promise((resolve) => {
      let n = 0;
      const loop = (now) => {
        gaps.push(now - last);
        last = now;
        if (++n < frames) requestAnimationFrame(loop);
        else resolve();
      };
      requestAnimationFrame(loop);
    });
    const sorted = [...gaps].sort((a, b) => a - b);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return {
      avgFrameMs: Number(avg.toFixed(3)),
      p95FrameMs: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(3)),
      fps: Math.round(1000 / avg),
    };
  };

  q.clear();
  await new Promise((resolve) => setTimeout(resolve, 250));
  const baseline = await sample(12);

  q.clear();
  for (let i = 0; i < 12; i++) {
    q.hit({ x: p.x + (i % 4) * 1.6 - 2.4, y: 1.2 + (i % 3) * 0.3, z: p.z - 4 - Math.floor(i / 4) * 1.4 }, 0xffd36b, { scale: 0.9, count: 24, life: 8 });
  }
  const capBefore = q.systems.length;
  q.hit({ x: p.x, y: 1.4, z: p.z - 4 }, 0x7fd0ff, { scale: 0.9, count: 24, life: 8 });
  const capAfter = q.systems.length;
  const withFx = await sample(12);
  const probe = q.probe();
  const result = {
    baseline,
    withFx,
    capBefore,
    capAfter,
    systems: q.systems.length,
    particles: probe.particles,
    quarkFrameMs: Number(probe.lastFrameMs.toFixed(3)),
    renderer: 'SwiftShader WebGL (software)',
  };
  const hud = document.createElement('div');
  hud.id = 'quarks-perf-hud';
  hud.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;background:#000b;color:#fff;padding:10px 12px;font:13px monospace;line-height:1.5;border:1px solid #ffd36b';
  hud.textContent = `three.quarks A/B · ${result.systems} systems / ${result.particles} particles\nquarks update ${result.quarkFrameMs}ms · WebGL ${result.baseline.fps}->${result.withFx.fps}fps (SwiftShader)\ncap ${result.capBefore}->${result.capAfter} · p95 ${result.withFx.p95FrameMs}ms`;
  document.body.appendChild(hud);
  // 截图保留 12 系统现场，截图后再清理
  return result;
});
await page.screenshot({ path: './shots/quarks/combat-perf.png' });
await page.evaluate(() => {
  const h = document.getElementById('quarks-perf-hud'); if (h) h.remove();
  window.__game.raid.fx.quarks.clear();
});
fs.writeFileSync('./shots/quarks/performance.json', JSON.stringify({ perf, errors }, null, 2));
console.log(JSON.stringify({ perf, errors, shots: 'shots/quarks/{water,dark}-*.png, shots/quarks/dark-old-mid.png, shots/quarks/combat-perf.png' }, null, 2));
await browser.close();
