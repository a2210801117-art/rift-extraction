// 验证：倒地期间对局倒计时冻结；只有倒地窗口耗尽才结束；时间耗尽且未倒地仍按超时结束。
// 输出：shots/timer/report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/timer';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text().slice(0, 160)); });

await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
await page.evaluate(() => window.__game.startRaid());
await wait(2500);

const report = {};

// ---------- 1. 倒地时对局倒计时不推进 ----------
report.downFreezesTimer = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  p.invuln = 0;
  p.hp = p.maxHp;
  // 制造致命伤 → 倒地
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const downed = !!p.downed;
  const tlBefore = r.timeLeft;
  const idle = { isDown: () => false, wasPressed: () => false };
  // 推进 3 秒（不救援）
  for (let i = 0; i < 180 && r.state !== 'ended'; i++) r.update(1 / 60, idle);
  const tlAfter = r.timeLeft;
  return {
    downed,
    timerFrozen: Math.abs(tlAfter - tlBefore) < 0.02,
    tlBefore: Number(tlBefore.toFixed(2)),
    tlAfter: Number(tlAfter.toFixed(2)),
    state: r.state,
    dead: !!p.dead,
  };
});

// ---------- 2. 时间只剩 0.5 秒时倒地：不应立即结束，而是走完倒地窗口 ----------
report.noPrematureEnd = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  // 重置到可测状态（含 deadT 与 state，避免上一次阵亡流程残留）
  if (r.down.active) { r.down.active = false; r.down.progress = 0; }
  p.downed = false; p.dead = false; p.hp = p.maxHp; p.invuln = 0;
  r.state = 'playing'; r.deadT = 0;
  r.timeLeft = 0.5; // 只剩 0.5 秒
  const idle = { isDown: () => false, wasPressed: () => false };
  // 先让时间正常流一点，确认没倒地时会超时
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const downed = !!p.downed;
  // 推进 8 秒：如果实现正确，倒地期间计时冻结，不应结束
  for (let i = 0; i < 480 && r.state !== 'ended'; i++) r.update(1 / 60, idle);
  return {
    downed,
    stateAfter8s: r.state,
    notEndedWhileDown: r.state !== 'ended',
    timeLeft: Number(r.timeLeft.toFixed(2)),
  };
});

// ---------- 3. 倒地窗口耗尽（30 秒不救）→ 正常结束 ----------
report.timeoutAfterWindow = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  if (r.down.active) { r.down.active = false; r.down.progress = 0; }
  p.downed = false; p.dead = false; p.hp = p.maxHp; p.invuln = 0;
  r.state = 'playing'; r.deadT = 0;
  r.timeLeft = 60; // 时间充足，只有倒地窗口该起作用
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const downed = !!p.downed;
  const idle = { isDown: () => false, wasPressed: () => false };
  let frames = 0;
  for (let i = 0; i < 40 * 60 && r.state !== 'ended'; i++) { r.update(1 / 60, idle); frames++; }
  return {
    downed,
    seconds: Number((frames / 60).toFixed(1)),
    state: r.state,
    ended: r.state === 'ended',
  };
});

// ---------- 4. 未倒地时时间耗尽仍按超时结束 ----------
report.normalTimeout = await page.evaluate(async () => {
  const g = window.__game;
  // 重开一局，干净测超时
  g.debugResetRaid();
  await new Promise((res) => setTimeout(res, 500));
  g.startRaid();
  await new Promise((res) => setTimeout(res, 1800));
  const r = g.raid, p = r.player;
  g.manual = true;
  const idle = { isDown: () => false, wasPressed: () => false };
  r.timeLeft = 0.2;
  for (let i = 0; i < 60 && r.state !== 'ended'; i++) r.update(1 / 60, idle);
  return { state: r.state, ended: r.state === 'ended', timeLeft: Number(r.timeLeft.toFixed(2)) };
});

report.checks = {
  downFreezesTimer: report.downFreezesTimer.timerFrozen === true,
  downDoesNotEnd: report.downFreezesTimer.state !== 'ended',
  noPrematureEndAtZeroTime: report.noPrematureEnd.downed === true && report.noPrematureEnd.notEndedWhileDown === true,
  endsAfterDownWindow: report.timeoutAfterWindow.ended === true,
  downWindowAbout30s: report.timeoutAfterWindow.seconds >= 29 && report.timeoutAfterWindow.seconds <= 33,
  normalTimeoutWorks: report.normalTimeout.ended === true,
  noErrors: errors.length === 0,
};
report.errors = errors;
report.pass = Object.values(report.checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
