// 赛博朋克地图风格取证：进对局后冻结相机，拍「玩家视角 / 中景 / 俯瞰」三档。
// 用途：确认地面、建筑体块、全息广告塔、排污渠的配色读起来是夜城而不是峡谷。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5231;
const OUT = './shots/cyberpunk-map';
fs.mkdirSync(OUT, { recursive: true });

const isOpen = () => new Promise((res) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 120));
}

const errors = [];
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
    defaultViewport: { width: 1280, height: 720 },
  });
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', timeout: 90000 });
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.evaluate(() => window.__game.startRaid());
  await new Promise((r) => setTimeout(r, 2200));

  // 冻结相机：接管 updateCamera，让后面的机位设置不被每帧覆盖
  await page.evaluate(() => {
    const r = window.__game.raid;
    r.updateCamera = () => {};
    window.__cam = (px, py, pz, tx, ty, tz) => {
      r.camera.position.set(px, py, pz);
      r.camera.lookAt(tx, ty, tz);
    };
  });

  const shots = [
    // 玩家实际视角高度：看地面材质、车道霓虹、建筑外墙
    { name: '01-player-view', cam: [-94, 9, 94, -60, 2, 60] },
    // 中景：整片街区 + 广告塔天际线
    { name: '02-mid-block', cam: [-70, 26, 110, -10, 4, 30] },
    // 俯瞰：网格布局、楼顶灯箱、排污渠走向
    { name: '03-overview', cam: [0, 78, 120, 0, 0, -10] },
    // 近地：草丛蒸汽、路面反光
    { name: '04-ground-detail', cam: [-88, 3.2, 88, -78, 1.6, 74] },
  ];
  for (const s of shots) {
    await page.evaluate((c) => window.__cam(...c), s.cam);
    await new Promise((r) => setTimeout(r, 500));
    await page.screenshot({ path: `${OUT}/${s.name}.png` });
  }

  // 亮度统计：canvas 未开 preserveDrawingBuffer，不能直接 drawImage；
  // 改从截图 PNG 解码后统计，结果与玩家看到的画面一致。
  const b64 = await page.screenshot({ encoding: 'base64' });
  const luma = await page.evaluate(async (data) => {
    const blob = await (await fetch('data:image/png;base64,' + data)).blob();
    const bmp = await createImageBitmap(blob);
    const c2 = document.createElement('canvas');
    c2.width = 160; c2.height = 90;
    const ctx = c2.getContext('2d');
    ctx.drawImage(bmp, 0, 0, 160, 90);
    const d = ctx.getImageData(0, 0, 160, 90).data;
    let sum = 0, dark = 0, bright = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sum += l;
      if (l < 12) dark++;
      if (l > 170) bright++;
    }
    const n = d.length / 4;
    return { avg: +(sum / n).toFixed(1), darkPct: +((dark / n) * 100).toFixed(1), brightPct: +((bright / n) * 100).toFixed(1) };
  }, b64);
  console.log(JSON.stringify({ luma, errors }));
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
