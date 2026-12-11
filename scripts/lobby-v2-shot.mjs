// 大厅改版截图：桌面 / 窄屏 / 手机竖屏，并检查元素重叠与溢出
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = './shots/lobby-v2';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 300000,
  defaultViewport: null,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const views = [
  { name: 'desktop', w: 1440, h: 900 },
  { name: 'laptop', w: 1280, h: 800 },
  { name: 'narrow', w: 1024, h: 768 },
  { name: 'tablet', w: 820, h: 1100 },
  { name: 'phone-landscape', w: 844, h: 390 },
  { name: 'phone', w: 390, h: 844 },
];

for (const v of views) {
  const page = await browser.newPage();
  await page.setViewport({ width: v.w, height: v.h, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.waitForFunction(() => {
    const im = document.querySelector('.home-art-img');
    return im && im.complete && im.naturalWidth > 0;
  }, { timeout: 15000 }).catch(() => {});
  await sleep(700);

  const diag = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    const overlap = (a, b) => {
      if (!a || !b) return 0;
      const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      return Math.round(x * y);
    };
    const panel = r('.home-panel'), art = r('.home-art'), rail = r('.home-rail'),
      strip = r('.home-strip'), start = r('.home-start'), tabs = r('#tabs'), hdr = r('#lobby header');
    const vw = innerWidth, vh = innerHeight;
    const out = [];
    // 只判「横向溢出」和「负偏移」。纵向超出折叠线在窄屏是正常的，
    // 那是可滚动内容，不是布局错误。
    const push = (n, b) => {
      if (!b) return;
      if (b.x < -1 || b.x + b.w > vw + 1) out.push(`${n} 横向溢出 ${JSON.stringify(b)} vw=${vw}`);
      if (b.y < -1) out.push(`${n} 顶部越界 ${JSON.stringify(b)}`);
    };
    push('panel', panel); push('art', art); push('rail', rail); push('strip', strip); push('start', start); push('tabs', tabs);
    const main = r('#lobbyMain');
    return {
      panel, art, rail, strip, start, header: hdr, main,
      overlapPanelArt: overlap(panel, art),
      overlapPanelRail: overlap(panel, rail),
      overlapStartRail: overlap(start, rail),
      overlapStripArt: overlap(strip, art),
      overflowIssues: out,
      homeExists: !!document.querySelector('.home'),
      heroName: (document.querySelector('.home-hero') || {}).textContent,
      artLoaded: (() => { const i = document.querySelector('.home-art-img'); return i ? i.naturalWidth : 0; })(),
      tabsCount: document.querySelectorAll('#tabs button').length,
      tabsOn: document.querySelectorAll('#tabs button.on').length,
      cards: document.querySelectorAll('.home-card').length,
      stripItems: document.querySelectorAll('.hs-item').length,
      stripOn: document.querySelectorAll('.hs-item.on').length,
      mainScrollY: main ? (() => { const e = document.querySelector('#lobbyMain'); return e.scrollHeight - e.clientHeight; })() : null,
    };
  });

  console.log(`\n=== ${v.name} ${v.w}x${v.h} ===`);
  console.log(JSON.stringify(diag, null, 1));
  if (errs.length) console.log('ERRORS:', errs);
  await page.screenshot({ path: `${OUT}/${v.name}.png` });
  await page.close();
}

await browser.close();
console.log('\ndone');
