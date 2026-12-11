// 开箱逐个揭晓验证：中性容器色 + 按品质递增的等待时长 + 逐件点亮顺序 + 最佳留最后。
// 输出：shots/loot/reveal-{frames}.png + reveal.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/loot';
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
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text()); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(1200);

// ---- 1. 容器中性色：所有容器光束色应一致，不透露品质 ----
const neutral = await page.evaluate(async () => {
  const r = window.__game.raid;
  const groups = {};
  for (const c of r.containers) {
    const hex = '#' + c.model.parts.glowMat.color.getHexString();
    groups[c.type] = groups[c.type] || { hex, count: 0 };
    groups[c.type].count++;
  }
  const allHex = [...new Set(Object.values(groups).map((g) => g.hex))];
  return { byType: groups, distinctColors: allHex, isNeutral: allHex.length === 1 && allHex[0] === '#9aa4b2' };
});

// ---- 2. 等待时长阶梯 ----
const delays = await page.evaluate(async () => {
  const r = window.__game.raid;
  const { ITEMS, RARITY } = await import('/src/data.js');
  const byRarity = {};
  for (const [id, def] of Object.entries(ITEMS)) {
    if (!def.rarity) continue;
    const d = r.revealDelay(id);
    const key = def.rarity;
    if (!byRarity[key] || d > byRarity[key].max) byRarity[key] = { max: d, sample: def.name };
  }
  return byRarity;
});

// ---- 3. 用男爵宝库开箱，抓逐件揭晓的时间线 ----
const timeline = await page.evaluate(async () => {
  const r = window.__game.raid;
  const p = r.player;
  window.__game.manual = true;
  p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.pitch = -0.45;
  for (const e of r.enemies) if (e.alive) { e.pos.x = 40; e.pos.z = 40; e.aggroT = 0; }
  const box = r.containers.find((c) => c.type === 'baron') || r.containers[0];
  box.x = 134; box.z = 139;
  box.model.group.position.set(134, 0, 139);
  box.opened = false; box.anim = 0;
  box.model.parts.lidPivot.rotation.x = 0;
  for (let i = 0; i < 6; i++) r.update(1 / 60, window.__game.input);

  // 记录 DOM 揭晓时刻。用 MutationObserver 只做"是否按序"的观测；
  // 等待时长本身用 setTimeout 的计划延迟核对（比观测实际时刻稳定得多，不受采样抖动影响）。
  window.__revealLog = [];
  window.__scheduled = [];
  const _st = window.setTimeout;
  window.setTimeout = function (fn, ms, ...rest) {
    if (typeof ms === 'number' && ms > 400) window.__scheduled.push(Math.round(ms));
    return _st.call(window, fn, ms, ...rest);
  };
  const t0 = performance.now();
  const obs = new MutationObserver(() => {
    document.querySelectorAll('#lootpopup .row.reveal.revealed').forEach((row) => {
      const i = Number(row.dataset.i);
      if (!window.__revealLog.some((x) => x.i === i)) {
        window.__revealLog.push({ i, at: Math.round(performance.now() - t0), delay: Number(row.dataset.delay) });
      }
    });
  });
  obs.observe(document.getElementById('lootpopup'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  // 触发开箱
  r.openContainer(box);
  window.__obs = obs;
  return {
    containerName: box.name,
    table: box.table,
    items: box.loot.map((it) => ({ id: it.id, qty: it.qty })),
    rows: [...document.querySelectorAll('#lootpopup .row.reveal')].map((row) => ({
      i: Number(row.dataset.i),
      delay: Number(row.dataset.delay),
      text: (row.querySelector('.loot-reveal')?.textContent || '').slice(0, 40),
      rarity: [...row.classList].find((c) => c.startsWith('r-')),
    })),
  };
});

// 逐帧截图：从开箱瞬间开始按绝对时间点抓
const marks = [['01-waiting', 300], ['02-first', 1200], ['03-mid', 3000], ['04-more', 4600], ['05-all', 6200]];
const shots = [];
let elapsed = 0;
for (const [name, at] of marks) {
  await wait(Math.max(0, at - elapsed));
  elapsed = at;
  const f = `reveal-${name}.png`;
  await page.screenshot({ path: `${OUT}/${f}` });
  const state = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#lootpopup .row.reveal')];
    return {
      total: rows.length,
      revealed: rows.filter((r) => r.classList.contains('revealed')).length,
      counter: document.querySelector('#lootpopup .lp-count')?.textContent || '',
      pending: rows.filter((r) => r.classList.contains('pending')).length,
    };
  });
  shots.push({ name, file: f, at, ...state });
}
await wait(1500);
const log = await page.evaluate(() => window.__revealLog || []);
const scheduled = await page.evaluate(() => window.__scheduled || []);

// ---- 4. 判定 ----
const order = log.map((x) => x.i);
const ascending = order.every((v, i) => i === 0 || v > order[i - 1]);
// 判定 1（强）：每件道具的等待时长必须等于 revealDelay 的累计值 —— 直接核对 setTimeout 计划延迟，
//   这是"品质决定等待时间"的真实实现依据，不受浏览器采样抖动影响。
const rowsDelay = (timeline.rows || []).map((r) => Math.round(r.delay * 1000));
const cum = [];
let acc = 0;
for (const d of rowsDelay) { acc += d; cum.push(acc); }
// 首件计划值 = 第一件延迟；后续 = 累计值。setTimeout 里还混有进度条与移除定时器，
// 所以只校验"每个累计值都真的被排入了计划"。
const cumOk = cum.every((v) => scheduled.some((s) => Math.abs(s - v) <= 70));
// 判定 2（弱）：实际观测到的揭晓顺序严格递增，且总时长与预期同量级（允许 0.5~2 倍）
const orderOK = log.every((x, i) => i === 0 || x.i > log[i - 1].i);
const totalExpected = cum.length ? cum[cum.length - 1] : 0;
const totalActual = log.length ? log[log.length - 1].at : 0;
const totalOK = totalExpected === 0 || (totalActual >= totalExpected * 0.5 && totalActual <= totalExpected * 2);
const gapsMatch = cumOk && orderOK && totalOK;
const gaps = { rowsDelay, cumulative: cum, scheduledSample: scheduled.filter((v) => v > 900).slice(0, 12), cumOk, orderOK, totalExpected, totalActual: Math.round(totalActual), totalOK };
const counterProgressive = shots.filter((s) => s.total > 0).map((s) => s.revealed);
const checks = {
  containerIsNeutral: neutral.isNeutral,
  delaysAscendByRarity: delays.mythic ? delays.mythic.max > delays.common.max && delays.legendary.max > delays.epic.max : true,
  revealSequential: ascending,
  revealGapsMatchDelays: gapsMatch,
  gapDetail: gaps,
  counterIncrements: counterProgressive.every((v, i) => i === 0 || v >= counterProgressive[i - 1]),
  noErrors: errors.length === 0,
};
const report = {
  at: new Date().toISOString(),
  neutral,
  delays,
  timeline: { ...timeline, log },
  shots,
  checks,
  errors,
};
report.pass = Object.values(checks).every(Boolean);
fs.writeFileSync(`${OUT}/reveal.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ checks, delays, log, shots, items: timeline.items, errors }, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
