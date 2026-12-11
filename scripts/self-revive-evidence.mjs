// 单人模式「自我急救」验证
// 重点：单人倒地不再直接阵亡 → 按住交互键 5 秒自救 → 上限减半 → 可无限次 → 有保底
// 输出：shots/down/self-revive-*.png + self-revive.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/down';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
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
// 确认是单机：不建房，直接开局
await page.evaluate(() => window.__game.startRaid());
await wait(2500);

const report = { checks: {}, errors };

// ---------- 1. 单人倒地：不再直接阵亡 ----------
report.singleDown = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  const before = { maxHp: Math.round(p.maxHp), isNet: !!r.net };
  p.invuln = 0;
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const st = r.down && r.down.status();
  return {
    before,
    downed: !!p.downed,
    dead: !!p.dead,
    state: r.state,
    selfMode: !!(r.down && r.down.selfMode),
    status: st,
    hasAlly: r.down ? r.down.hasLivingAlly() : null,
  };
});
await wait(350);
await page.screenshot({ path: `${OUT}/self-revive-down.png` });

// HUD 文案检查
report.hud = await page.evaluate(() => {
  const bar = document.getElementById('downedBar');
  return {
    visible: bar ? !bar.classList.contains('hidden') : false,
    selfClass: bar ? bar.classList.contains('self') : false,
    title: (document.getElementById('downedTitle')?.textContent || '').trim(),
    hint: (document.getElementById('downedHint')?.textContent || '').trim(),
    timer: (document.getElementById('downedTimer')?.textContent || '').trim(),
  };
});

// ---------- 2. 不按键：进度不涨 / 慢慢回退 ----------
report.idle = await page.evaluate(() => {
  const g = window.__game, r = g.raid;
  const idleInput = { isDown: () => false };
  for (let i = 0; i < 90; i++) r.down.update(1 / 60, idleInput);
  return { progress: Number(r.down.progress.toFixed(2)), timer: Number(r.down.timer.toFixed(1)) };
});

// ---------- 3. 中途松手：进度回退 ----------
report.partial = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  const kb = p.binds || {};
  const key = kb.interact || 'Space';
  const down = { isDown: (k) => k === key };
  const up = { isDown: () => false };
  for (let i = 0; i < 120; i++) r.down.update(1 / 60, down); // 按住 2 秒
  const afterHold = Number(r.down.progress.toFixed(2));
  for (let i = 0; i < 60; i++) r.down.update(1 / 60, up); // 松手 1 秒
  const afterRelease = Number(r.down.progress.toFixed(2));
  return { key, afterHold, afterRelease, downedStill: !!p.downed };
});

// ---------- 4. 按住到底：自我急救成功，上限减半 ----------
await page.evaluate(() => {
  // 重置倒地状态，从头干净测一次完整自救
  const g = window.__game, r = g.raid;
  if (r.down && r.down.active) { r.down.active = false; r.down.progress = 0; }
});
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  p.downed = false; p.dead = false; p.hp = p.maxHp; p.invuln = 0;
  r.state = 'playing';
});
await wait(200);

report.selfRevive = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  p.invuln = 0;
  const maxHpBefore = p.maxHp;
  const hpFullBefore = p.hp;
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const entered = !!p.downed;
  const key = (p.binds && p.binds.interact) || 'Space';
  const down = { isDown: (k) => k === key };
  // 5 秒自救 + 余量
  let frames = 0;
  for (let i = 0; i < Math.round(6.0 * 60); i++) {
    r.down.update(1 / 60, down);
    frames++;
    if (!p.downed) break;
  }
  return {
    entered, key, frames,
    seconds: Number((frames / 60).toFixed(2)),
    revived: !p.downed,
    dead: !!p.dead,
    state: r.state,
    maxHpBefore: Math.round(maxHpBefore),
    hpFullBefore: Math.round(hpFullBefore),
    maxHpAfter: Math.round(p.maxHp),
    hpAfter: Math.round(p.hp),
    ratio: Number((p.maxHp / maxHpBefore).toFixed(2)),
    hpRatioOfMax: Number((p.hp / p.maxHp).toFixed(2)),
    invuln: Number(p.invuln.toFixed(1)),
    reviveCount: r.down.reviveCount,
  };
});
await wait(350);
await page.screenshot({ path: `${OUT}/self-revive-after.png` });

// ---------- 5. 连续自我急救：上限持续减半 + 保底 ----------
report.repeat = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  const key = (p.binds && p.binds.interact) || 'Space';
  const down = { isDown: (k) => k === key };
  const steps = [];
  for (let n = 0; n < 6; n++) {
    const before = p.maxHp;
    p.invuln = 0;
    r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
    if (!p.downed) { steps.push({ n, failed: 'not downed' }); break; }
    for (let i = 0; i < Math.round(6.5 * 60); i++) {
      r.down.update(1 / 60, down);
      if (!p.downed) break;
    }
    steps.push({
      n,
      maxHpBefore: Math.round(before),
      maxHpAfter: Math.round(p.maxHp),
      hpAfter: Math.round(p.hp),
      ratio: Number((p.maxHp / before).toFixed(2)),
      floor: Math.round((p.baseMaxHp || 0) * 0.08),
      revived: !p.downed,
    });
  }
  return steps;
});

// ---------- 6. 超时未自救 → 阵亡 ----------
report.timeout = await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player;
  // 先重置到能用状态
  if (r.down.active) { r.down.active = false; r.down.progress = 0; }
  p.downed = false; p.dead = false; p.hp = p.maxHp; p.invuln = 0; r.state = 'playing';
  const up = { isDown: () => false };
  r.damagePlayer(p.maxHp + 500, 'true', { name: '测试' }, {});
  const entered = !!p.downed;
  for (let i = 0; i < Math.round(32 * 60); i++) {
    r.down.update(1 / 60, up);
    if (!p.downed) break;
  }
  return { entered, downed: !!p.downed, dead: !!p.dead, state: r.state };
});

report.checks = {
  singleModeEntersDown: report.singleDown.downed === true && report.singleDown.dead === false,
  markedAsSelfMode: report.singleDown.selfMode === true,
  noAllyInSingle: report.singleDown.hasAlly === false,
  hudShowsSelfMode: report.hud.visible === true && report.hud.selfClass === true && /自我急救/.test(report.hud.title),
  hudHintMentionsKey: /按住/.test(report.hud.hint),
  idleNoProgress: report.idle.progress < 0.05,
  idleTimerRuns: report.idle.timer < 30,
  releaseRegresses: report.partial.afterRelease < report.partial.afterHold,
  selfReviveWorks: report.selfRevive.revived === true && report.selfRevive.dead === false,
  selfReviveTakesLongerThanAlly: report.selfRevive.seconds >= 4.7 && report.selfRevive.seconds <= 6.2,
  maxHpHalvedOnSelf: Math.abs(report.selfRevive.ratio - 0.5) <= 0.06,
  hpAfterSelfRevive: report.selfRevive.hpAfter > 0,
  repeatKeepsHalving: (() => {
    const ok = report.repeat.filter((s) => !s.failed);
    if (ok.length < 2) return false;
    return ok.every((s, i) => (i === 0 ? true : s.maxHpAfter <= ok[i - 1].maxHpAfter + 0.5));
  })(),
  hasFloor: report.repeat.every((s) => s.failed || s.maxHpAfter >= s.floor),
  timeoutStillKills: report.timeout.dead === true || report.timeout.state === 'ended',
  noErrors: errors.length === 0,
};
report.pass = Object.values(report.checks).every(Boolean);
fs.writeFileSync(`${OUT}/self-revive.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
