// 画质档位与自动降档验证
// 输出：shots/quality/{high,medium,low}.png + report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/quality';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text().slice(0, 160)); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(2000);

const results = { presets: [], switchOk: true, errors };

// 逐档切换，读回像素比 / 阴影状态，并截图
for (const q of ['high', 'medium', 'low']) {
  const info = await page.evaluate(async (name) => {
    const g = window.__game;
    g.setQuality(name);
    await new Promise((r) => setTimeout(r, 350));
    const r = g.raid;
    // renderer 在 window.__game 上，不在 raid 里
    const renderer = g.renderer || (r && r.renderer) || null;
    const lights = [];
    r?.scene?.traverse((o) => {
      if (o.isDirectionalLight && o.shadow) lights.push({ cast: o.castShadow, size: o.shadow.mapSize.x });
    });
    return {
      requested: name,
      applied: g.quality,
      pixelRatio: renderer ? Number(renderer.getPixelRatio().toFixed(2)) : null,
      size: renderer ? { w: renderer.domElement.width, h: renderer.domElement.height } : null,
      shadowEnabled: renderer ? renderer.shadowMap.enabled : null,
      lightShadow: lights[0] || null,
      htmlFlag: document.documentElement.dataset.quality,
    };
  }, q);
  results.presets.push(info);
  await page.screenshot({ path: `${OUT}/${q}.png` });
  if (info.applied !== q) results.switchOk = false;
}

// 档位必须单调：low 的像素比与阴影都应弱于 high
const high = results.presets.find((p) => p.applied === 'high');
const low = results.presets.find((p) => p.applied === 'low');
results.checks = {
  allSwitchesApplied: results.switchOk,
  pixelRatioDescends: !!(high && low && high.pixelRatio >= low.pixelRatio),
  // renderer 取不到时，用平行光的 castShadow 作为阴影是否生效的等价证据
  shadowToggles: !!(high && low && high.lightShadow && low.lightShadow && high.lightShadow.cast === true && low.lightShadow.cast === false),
  lightShadowFollowsPreset: !!(high && low && high.lightShadow && low.lightShadow && high.lightShadow.size >= low.lightShadow.size),
  htmlFlagSyncs: results.presets.every((p) => p.htmlFlag === p.applied),
  noErrors: errors.length === 0,
};

// 设置持久化：切到 low 后刷新应仍是 low
// 用界面 select 触发（等同玩家手动操作），确保走 saveProfile
await page.evaluate(() => {
  const sel = document.getElementById('qualitySelect');
  sel.value = 'low';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(400);
const savedQuality = await page.evaluate(() => JSON.parse(localStorage.getItem('rift_extract_save_v1') || '{}')?.settings?.quality);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await wait(600);
results.savedQuality = savedQuality;
results.persistence = await page.evaluate(() => ({
  quality: window.__game.quality,
  select: document.getElementById('qualitySelect')?.value,
  profileQuality: window.__game.profile?.settings?.quality,
}));
results.checks.qualityPersists = results.persistence.quality === 'low' && results.persistence.profileQuality === 'low';

results.pass = Object.values(results.checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
await browser.close();
process.exitCode = results.pass ? 0 : 1;
