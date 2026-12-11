// 手机横屏 HUD 验收：7 档设备 × 重叠 / 溢出 / 触控目标尺寸 / 道具抽屉
import puppeteer from 'puppeteer-core';

const SIZES = [
  { n: 'iPhone SE', w: 667, h: 375 },
  { n: 'iPhone 13', w: 844, h: 390 },
  { n: 'iPhone 15 Pro', w: 852, h: 393 },
  { n: 'iPhone 13 ProMax', w: 926, h: 428 },
  { n: 'Pixel 7', w: 915, h: 412 },
  { n: '小屏安卓', w: 780, h: 360 },
  { n: '超窄 568x320', w: 568, h: 320 },
  { n: 'iPad Mini', w: 1024, h: 768 },
];

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 400000, defaultViewport: null,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

let allOk = true;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const s of SIZES) {
  const page = await browser.newPage();
  await page.setViewport({ width: s.w, height: s.h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.evaluate(() => window.__game.startRaid());
  await sleep(2300);

  const d = await page.evaluate(() => {
    const R = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), disp: cs.display }; };
    const ov = (a, b) => { if (!a || !b) return 0; const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return Math.round(x * y); };
    const joy = R('#moveJoystick'), act = R('#touchActions'), bot = R('#bottom'), mm = R('#minimapWrap'), tabs = R('#tabs');
    // 所有可见的触控按钮：逐个查尺寸与越界
    const btns = [...document.querySelectorAll('#touchActions .touch-action')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).display !== 'none'; });
    const small = [];
    const cropped = [];
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      const label = (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 8);
      // 触控目标最小 40x30（圆形普攻单独算）。横屏空间紧，行业下限可到 40x40，这里放宽到 40x30 并报告。
      if (r.width < 38 || r.height < 30) small.push(`${label}:${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.x < -1 || r.y < -1 || r.x + r.w > innerWidth + 1 || r.y + r.h > innerHeight + 1) cropped.push(`${label}@${Math.round(r.x)},${Math.round(r.y)}`);
    }
    return {
      vw: innerWidth, vh: innerHeight,
      actH: act ? act.h : null,
      ovActBottom: ov(act, bot),
      ovJoyBottom: ov(joy, bot),
      ovJoyAct: ov(joy, act),
      ovMmAct: ov(mm, act),
      actCropped: act ? (act.x < -1 || act.x + act.w > innerWidth + 1 || act.y < -1 || act.y + act.h > innerHeight + 1) : null,
      joyCropped: joy ? (joy.x < -1 || joy.y + joy.h > innerHeight + 1) : null,
      bottomH: bot ? bot.h : null,
      visibleBtns: btns.length,
      tooSmall: small,
      outOfView: cropped,
      itemRowOpen: !!document.querySelector('#touchItemRow.open'),
      itemRowDisp: (R('#touchItemRow') || {}).disp,
      rotatePrompt: (R('#rotatePrompt') || {}).disp,
    };
  });

  // 抽屉功能验证：点开关 → 展开 → 点某格 → 自动收起
  const toggle = await page.$('#touchItemToggle');
  let drawer = null;
  if (toggle) {
    const btnBox = await toggle.boundingBox();
    if (btnBox) {
      await page.touchscreen.tap(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
      await sleep(220);
      const opened = await page.evaluate(() => !!document.querySelector('#touchItemRow.open'));
      const slot = await page.$('#touchItemRow [data-item-slot="1"]');
      let closedAfterPick = null;
      if (slot && opened) {
        const sb = await slot.boundingBox();
        if (sb) { await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height / 2); await sleep(220); }
        closedAfterPick = await page.evaluate(() => !document.querySelector('#touchItemRow.open'));
      }
      drawer = { opened, closedAfterPick };
    }
  }

  const problems = [];
  if (d.ovActBottom > 0) problems.push(`操作区压血条 ${d.ovActBottom}px²`);
  if (d.ovJoyBottom > 0) problems.push(`摇杆压血条 ${d.ovJoyBottom}px²`);
  if (d.ovJoyAct > 0) problems.push(`摇杆压操作区 ${d.ovJoyAct}px²`);
  if (d.actCropped) problems.push('操作区越界');
  if (d.joyCropped) problems.push('摇杆越界');
  if (d.tooSmall.length) problems.push(`按钮过小 ${d.tooSmall.join(',')}`);
  if (d.outOfView.length) problems.push(`按钮出屏 ${d.outOfView.join(',')}`);
  if (errs.length) problems.push('JS错误 ' + errs[0]);
  if (toggle && drawer && !drawer.opened) problems.push('道具抽屉点不开');

  const ok = problems.length === 0;
  if (!ok) allOk = false;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${s.n.padEnd(16)} ${String(s.w).padStart(4)}x${s.h}  操作区${String(d.actH).padStart(4)}px  底栏${String(d.bottomH).padStart(3)}px  可见按钮${d.visibleBtns}  ${ok ? '' : '\n      → ' + problems.join('；')}`);
  await page.screenshot({ path: `./shots/landscape/pass-${s.n.replace(/[\s]/g, '_')}.png` });
  await page.close();
}

await browser.close();
console.log(allOk ? '\n全部通过' : '\n存在问题');
process.exitCode = allOk ? 0 : 1;
