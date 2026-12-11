// 全流程交互体检：键位覆盖、UI 状态机、错误提示、边界情况、性能
// 输出：shots/audit/report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/audit';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
const warns = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text().slice(0, 180));
  if (m.type() === 'warning') warns.push(m.text().slice(0, 160));
});
page.on('requestfailed', (r) => {
  if (!r.url().includes('favicon')) errors.push('REQFAIL ' + r.url().split('/').pop() + ' ' + r.failure()?.errorText);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const report = { at: new Date().toISOString(), sections: {}, errors, warns };

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

// ---------- 1. 大厅：所有可点元素是否存在、可读、无重复绑定 ----------
report.sections.lobby = await page.evaluate(() => {
  const ids = ['lobby', 'btnDeploy', 'skills', 'bottom', 'minimap', 'timer', 'backpackPanel', 'bigmap', 'pauseMenu', 'lootpopup'];
  const found = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    found[id] = el ? { exists: true, display: getComputedStyle(el).display } : { exists: false };
  }
  // 统计所有按钮，找出空文案 / 无监听
  const buttons = [...document.querySelectorAll('button')].map((b) => ({
    id: b.id || '',
    text: (b.textContent || '').trim().slice(0, 16),
    hidden: b.offsetParent === null,
    disabled: b.disabled,
  }));
  return { found, buttons: buttons.filter((b) => !b.hidden), emptyText: buttons.filter((b) => !b.hidden && !b.text).map((b) => b.id || '(no-id)') };
});

// ---------- 2. 键位清单：从源码与运行时分发里归纳 ----------
report.sections.keybinds = await page.evaluate(() => {
  // 已知键位（来自 index.html 帮助与 raid/player 逻辑）
  const declared = [
    { key: 'W/A/S/D', action: '移动' },
    { key: 'Shift', action: '冲刺' },
    { key: 'Q/W/E/R', action: '技能' },
    { key: 'D/F', action: '闪现/治疗' },
    { key: 'Tab', action: '背包' },
    { key: 'M', action: '大地图' },
    { key: 'V', action: '队伍语音' },
    { key: 'T', action: '先知之眼' },
    { key: '1-4', action: '消耗品' },
    { key: 'B', action: '回城' },
    { key: 'Esc', action: '暂停' },
  ];
  return { declared };
});

// ---------- 3. 开局后逐键测试：不应有异常 ----------
await page.evaluate(() => window.__game.startRaid());
await wait(2000);
const keyTests = [];
for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'Tab', 'KeyM', 'KeyB', 'Digit1', 'KeyT']) {
  const before = errors.length;
  await page.keyboard.down(k);
  await wait(120);
  await page.keyboard.up(k);
  await wait(150);
  // 关掉可能弹出的面板，避免影响后续
  await page.evaluate(() => {
    document.getElementById('backpackPanel')?.classList.add('hidden');
    document.getElementById('bigmap')?.classList.add('hidden');
    document.getElementById('modal')?.classList.add('hidden');
  });
  keyTests.push({ key: k, newErrors: errors.length - before });
}
report.sections.keyPress = { tests: keyTests, totalNewErrors: keyTests.reduce((a, b) => a + b.newErrors, 0) };

// ---------- 4. 设置持久化：改灵敏度/音量后刷新是否保留 ----------
await page.evaluate(() => {
  const s = document.getElementById('sensRange');
  const v = document.getElementById('volRange');
  if (s) { s.value = '1.85'; s.dispatchEvent(new Event('input', { bubbles: true })); }
  if (v) { v.value = '0.35'; v.dispatchEvent(new Event('input', { bubbles: true })); }
});
await wait(400);
const savedRaw = await page.evaluate(() => localStorage.getItem('rift_extract_save_v1'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await wait(500);
report.sections.settings = await page.evaluate(() => {
  const s = document.getElementById('sensRange');
  const v = document.getElementById('volRange');
  const p = window.__game.profile;
  return {
    domSens: s ? s.value : null,
    domVol: v ? v.value : null,
    profileSens: p?.settings?.sens,
    profileVol: p?.settings?.volume,
    persisted: s?.value === '1.85' && v?.value === '0.35',
  };
});
report.sections.settings.hadSave = !!savedRaw;

// ---------- 5. 窗口尺寸变化 / 极端分辨率 ----------
const sizes = [[800, 600], [1920, 1080], [1024, 640]];
const resizeResults = [];
for (const [w, h] of sizes) {
  await page.setViewport({ width: w, height: h });
  await wait(350);
  const r = await page.evaluate((vw, vh) => {
    const canvas = document.querySelector('canvas');
    const bottom = document.getElementById('bottom');
    const hud = document.getElementById('hud') || document.getElementById('top');
    return {
      canvasOk: canvas ? Math.abs(canvas.width - vw * devicePixelRatio) < 8 : false,
      bottomInView: bottom ? bottom.getBoundingClientRect().bottom <= vh + 2 : null,
      bottomOverflow: bottom ? bottom.getBoundingClientRect().right > vw + 2 : null,
    };
  }, w, h);
  resizeResults.push({ size: `${w}x${h}`, ...r });
}
report.sections.resize = resizeResults;

// ---------- 6. 性能：帧率与内存 ----------
await page.setViewport({ width: 1280, height: 720 });
await page.evaluate(() => { const g = window.__game; g.debugResetRaid(); g.startRaid(); });
await wait(2500);
report.sections.perf = await page.evaluate(async () => {
  const g = window.__game, r = g.raid;
  if (!r) return { missing: true };
  const gaps = [];
  let last = performance.now();
  await new Promise((res) => {
    let n = 0;
    const loop = (now) => {
      gaps.push(now - last);
      last = now;
      if (++n < 90) requestAnimationFrame(loop);
      else res();
    };
    requestAnimationFrame(loop);
  });
  const sorted = [...gaps].sort((a, b) => a - b);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const mem = performance.memory ? {
    usedMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
    totalMB: Math.round(performance.memory.totalJSHeapSize / 1048576),
  } : null;
  return {
    avgFrameMs: Number(avg.toFixed(1)),
    p95FrameMs: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(1)),
    fps: Math.round(1000 / avg),
    renderer: r.renderer?.info ? {
      calls: r.renderer.info.render.calls,
      triangles: r.renderer.info.render.triangles,
      geometries: r.renderer.info.memory.geometries,
      textures: r.renderer.info.memory.textures,
    } : null,
    mem,
  };
});

// ---------- 7. 交互反馈完整性：关键动作是否有视觉/听觉反馈入口 ----------
report.sections.feedback = await page.evaluate(() => {
  const r = window.__game.raid;
  const fx = r?.fx;
  return {
    hasFx: !!fx,
    fxApi: fx ? ['ring', 'flash', 'beam', 'text', 'telegraphCircle', 'quarksHit', 'named'].filter((k) => typeof fx[k] === 'function') : [],
    hasUiToast: typeof window.__game.raid?.ui?.toast === 'function',
    hasUiWarn: typeof window.__game.raid?.ui?.warn === 'function',
  };
});

report.errors = errors;
report.warns = warns;
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
