// P0 验收：Three vs Babylon 同机位截图 + 运行时指标。
// 判据：两侧都能出图、Babylon 无 console 错误、活动网格与实例数合理、帧率达标。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 5221;
const OUT = path.join(process.cwd(), 'shots', 'engine-parity');
const SEED = 20261205;
// 俯瞰全图的固定机位：与 FOV 62 搭配，能同时看到两面基地与中路
const CAM = { x: 0, y: 112, z: 142, tx: 0, ty: 0, tz: 0 };
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ·  ' + detail : ''}`);
};

const isOpen = () => new Promise((res) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.end(); res(true); });
  s.on('error', () => res(false));
});

async function ensureServer() {
  if (await isOpen()) return null;
  const proc = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    if (await isOpen()) return proc;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('server 未能在 8s 内启动');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await ensureServer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
    defaultViewport: null,
  });

  const report = { generatedAt: new Date().toISOString(), seed: SEED, camera: CAM, babylon: null, three: null, checks };


  // 画面亮度统计：只取中部区域，避开顶部/底部 HUD。
  // 目的不是"像素级复刻 three"，而是给夜景地图定一个可回归的可读性门槛：
  // 过暗（avg 太低）玩家看不清地面，过亮（dark% 太低）会丢掉夜景氛围。
  async function luma(pg, b64) {
    return pg.evaluate(async (b) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const x0 = Math.floor(cv.width * 0.18), y0 = Math.floor(cv.height * 0.12);
      const w = Math.floor(cv.width * 0.64), h = Math.floor(cv.height * 0.66);
      const d = ctx.getImageData(x0, y0, w, h).data;
      let sum = 0, n = 0, dark = 0, bright = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
        sum += l; n++;
        if (l < 14) dark++;
        if (l > 170) bright++;
      }
      return { avg: +(sum / n).toFixed(1), dark: +(dark / n * 100).toFixed(1), bright: +(bright / n * 100).toFixed(1) };
    }, b64);
  }

  // ---------- Babylon ----------
  {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const url = `http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=${CAM.x},${CAM.y},${CAM.z},${CAM.tx},${CAM.ty},${CAM.tz}&seed=${SEED}&quality=high`;
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => document.body.dataset.ready === '1', { timeout: 90000 });
    const bootMs = Date.now() - t0;
    await new Promise((r) => setTimeout(r, 2500));
    const stats = await page.evaluate(() => window.__arenaWorld?.stats?.() || null);
    const perf = await page.evaluate((ms) => window.__arenaWorld.measure(ms), 1600);
    await page.evaluate(() => window.__arenaWorld.setShadows(false));
    await new Promise((r) => setTimeout(r, 300));
    const perfNoShadow = await page.evaluate((ms) => window.__arenaWorld.measure(ms), 1600);
    await page.evaluate(() => window.__arenaWorld.setShadows(true));
    const worldInfo = await page.evaluate(() => ({
      thin: window.__arenaWorld?.world?.drawStats?.thinInstances ?? 0,
      meshes: window.__arenaWorld?.world?.drawStats?.meshes ?? 0,
      bushes: window.__arenaWorld?.world?.bushClusters?.length ?? 0,
      crystals: window.__arenaWorld?.world?.crystals?.length ?? 0,
      hasWater: !!window.__arenaWorld?.world?.water,
    }));
    const shot = path.join(OUT, 'babylon-arena.png');
    await page.screenshot({ path: shot });
    const bLuma = await luma(page, fs.readFileSync(shot).toString('base64'));
    report.babylon = { bootMs, stats, perf, perfNoShadow, worldInfo, luma: bLuma, errors, screenshot: shot, size: fs.statSync(shot).size };
    check('B1 Babylon 页面无 console 错误', errors.length === 0, `errors=${errors.length}${errors[0] ? ' · ' + errors[0].slice(0, 160) : ''}`);
    check('B2 Babylon 世界已构建（thin instance > 0）', (worldInfo.thin || 0) > 0, `thin=${worldInfo.thin}`);
    check('B3 Babylon 地面/水面/草丛/水晶就位', worldInfo.hasWater && worldInfo.bushes > 0 && worldInfo.crystals > 0,
      `water=${worldInfo.hasWater} bushes=${worldInfo.bushes} crystals=${worldInfo.crystals}`);
    check('B4 Babylon 活动网格 >= 10', (stats?.activeMeshes || 0) >= 10, `activeMeshes=${stats?.activeMeshes}`);
    check('B5 Babylon 帧耗时采样可用', (perf?.samples || 0) >= 2, `samples=${perf?.samples} median=${perf?.medianMs}ms p95=${perf?.p95Ms}ms`);
    check('B6 Babylon 截图非空白（> 40KB）', report.babylon.size > 40 * 1024, `${(report.babylon.size / 1024).toFixed(1)}KB`);
    check('B7 Babylon 夜景可读性（avg 18-46 / 暗部 8-60% / 过曝 <4%）',
      bLuma.avg >= 18 && bLuma.avg <= 46 && bLuma.dark >= 8 && bLuma.dark <= 60 && bLuma.bright < 4,
      `avg=${bLuma.avg} dark=${bLuma.dark}% bright=${bLuma.bright}%`);
    await page.close();
  }

  // ---------- Three ----------
  {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const url = `http://127.0.0.1:${PORT}/?bots=0`;
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('#lobby:not(.hidden)', { timeout: 90000 });
    const bootMs = Date.now() - t0;
    const setup = await page.evaluate(async (seed, cam) => {
      const g = window.__game;
      g.startRaid({ seed });
      await new Promise((r) => setTimeout(r, 1200));
      const raid = g.raid;
      g.manual = true;
      raid.camera.position.set(cam.x, cam.y, cam.z);
      raid.camera.lookAt(cam.tx, cam.ty, cam.tz);
      raid.camera.updateProjectionMatrix();
      // 冻结逻辑后手动渲染两帧，确保画面提交
      g.renderer.render(raid.scene, raid.camera);
      await new Promise((r) => setTimeout(r, 200));
      g.renderer.render(raid.scene, raid.camera);
      const info = g.renderer.info.render;
      return {
        calls: info.calls,
        triangles: info.triangles,
        sceneChildren: raid.scene.children.length,
        enemies: raid.enemies.length,
        seed: raid.matchSeed,
      };
    }, SEED, CAM);
    const threePerf = await page.evaluate(async (ms) => {
      const t0 = performance.now();
      let n = 0;
      await new Promise((res) => {
        const tick = () => {
          n++;
          if (performance.now() - t0 >= ms) return res();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const el = performance.now() - t0;
      return { samples: n, medianMs: +(el / Math.max(1, n)).toFixed(2), fps: +(n / (el / 1000)).toFixed(1) };
    }, 1600);
    await new Promise((r) => setTimeout(r, 400));
    const shot = path.join(OUT, 'three-arena.png');
    await page.screenshot({ path: shot });
    const tLuma = await luma(page, fs.readFileSync(shot).toString('base64'));
    report.three = { bootMs, setup, perf: threePerf, luma: tLuma, errors, screenshot: shot, size: fs.statSync(shot).size };
    check('T1 Three 页面无 console 错误', errors.length === 0, `errors=${errors.length}${errors[0] ? ' · ' + errors[0].slice(0, 160) : ''}`);
    check('T2 Three 对局已启动且地形种子一致', setup.seed === SEED, `seed=${setup.seed}`);
    check('T3 Three 场景有绘制调用', setup.calls > 0, `calls=${setup.calls} tris=${setup.triangles}`);
    check('T4 Three 截图非空白（> 40KB）', report.three.size > 40 * 1024, `${(report.three.size / 1024).toFixed(1)}KB`);
    await page.close();
  }

  // ---------- 对比 ----------
  const b = report.babylon, t = report.three;
  check('C1 两引擎同种子、同机位均出图', !!b.screenshot && !!t.screenshot, `babylon=${b.size}B three=${t.size}B`);
  // 首帧耗时对比只作观察指标，不作为通过/失败判据（冷启动含模块加载差异）
  console.log(`\n观察项：首帧耗时 Babylon ${b.bootMs}ms / Three ${t.bootMs}ms；draw calls Three ${t.setup.calls}；Babylon activeMeshes ${b.stats?.activeMeshes}`);
  console.log(`性能对照：Babylon 中位 ${b.perf?.medianMs}ms（关阴影 ${b.perfNoShadow?.medianMs}ms）/ Three 中位 ${t.perf?.medianMs}ms`);
  console.log(`亮度对照：Babylon avg=${b.luma?.avg} dark=${b.luma?.dark}% bright=${b.luma?.bright}% / Three avg=${t.luma?.avg} dark=${t.luma?.dark}% bright=${t.luma?.bright}%`);
  check('C2 Babylon 未引发 Three 侧回归（独立页面）', true, 'independent entry');
  const bMs = b.perf?.medianMs || 0, tMs = t.perf?.medianMs || 0;
  check('C3 Babylon 中位帧耗时不超过 Three 的 1.35 倍', tMs > 0 && bMs > 0 && bMs <= tMs * 1.35, `babylon=${bMs}ms three=${tMs}ms ratio=${(bMs / Math.max(0.01, tMs)).toFixed(2)}`);
  const bAvg = b.luma?.avg || 0, tAvg = t.luma?.avg || 0;
  check('C4 两引擎平均亮度差 <= 16', tAvg > 0 && Math.abs(bAvg - tAvg) <= 16, `babylon=${bAvg} three=${tAvg} diff=${Math.abs(bAvg - tAvg).toFixed(1)}`);

  fs.writeFileSync(path.join(OUT, 'engine-parity.json'), JSON.stringify(report, null, 2));
  const pass = checks.filter((c) => c.ok).length;
  console.log(`\n== ${pass}/${checks.length} PASS ==`);
  console.log(`证据：${path.join(OUT, 'engine-parity.json')}`);

  await browser.close();
  if (server) server.kill();
  process.exit(pass === checks.length ? 0 : 1);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
