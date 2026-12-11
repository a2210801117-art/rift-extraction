// Bot AI 专项验收：Bot 等级/装备/补兵打野/分工/0-120s 禁 PVP/房主快照。
// 手动步进无头浏览器，避免无头环境低帧率影响判据。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.BOT_PORT) || 5207;
const URL = `http://127.0.0.1:${PORT}/?bots=5`;
const OUT = './shots/bot';
fs.mkdirSync(OUT, { recursive: true });

const isOpen = () => new Promise((res) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore',
  });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}

const errors = [];
const checks = [];
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); };
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
    defaultViewport: { width: 1280, height: 720 },
    protocolTimeout: 600000,
  });
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.evaluate(() => window.__game.startRaid());
  await new Promise((r) => setTimeout(r, 1200));

  const report = await page.evaluate(() => {
    const g = window.__game, r = g.raid;
    if (!r) return { fatal: 'raid 未启动' };
    g.manual = true;
    const dt = 1 / 15;
    const targets = [60, 120, 180, 240, 300, 480, 600, 780, 895];
    const samples = [];
    const botInfo = () => r.bots.map((b) => ({
      id: b.id, role: b.role, state: b.state, level: b.core.level, xp: b.core.xp,
      equip: b.core.equip.filter(Boolean).length, gold: Math.round(b.core.raidGold),
      x: Math.round(b.core.pos.x), z: Math.round(b.core.pos.z),
      lastHits: b.stats.lastHits, jungleKills: b.stats.jungleKills,
      towerKills: b.stats.towerKills, playerDamage: b.stats.playerDamage,
      pvpAttempts: b.stats.pvpAttempts, buildLog: b.buildLog.slice(),
      dead: b.dead, hp: Math.round(b.core.hp),
    }));
    const posAccum = {};
    for (const b of r.bots) posAccum[b.role] = { x: 0, z: 0, n: 0, camps: [] };
    const early = {};
    let steps = 0;
    for (const T of targets) {
      while (r.state === 'playing' && r.time < T) {
        r.update(dt, g.input);
        g.input.endFrame();
        steps++;
        if (r.time >= 60 && r.time <= 120) {
          for (const b of r.bots) {
            const a = posAccum[b.role];
            if (!a) continue;
            a.x += b.core.pos.x; a.z += b.core.pos.z; a.n++;
            for (const c of b.campsVisited) if (!a.camps.includes(c)) a.camps.push(c);
          }
        }
      }
      const s = { t: Math.round(r.time), bots: botInfo() };
      samples.push(s);
      if (T === 120) {
        early.pvpAttempts = r.bots.reduce((n, b) => n + b.stats.pvpAttempts, 0);
        early.playerDamage = r.bots.reduce((n, b) => n + b.stats.playerDamage, 0);
        early.lastHits = r.bots.reduce((n, b) => n + b.stats.lastHits, 0);
        early.jungleKills = r.bots.reduce((n, b) => n + b.stats.jungleKills, 0);
      }
    }
    const avg = {};
    for (const k of Object.keys(posAccum)) {
      const a = posAccum[k];
      avg[k] = { x: a.n ? Math.round(a.x / a.n) : 0, z: a.n ? Math.round(a.z / a.n) : 0, n: a.n, camps: a.camps };
    }
    const snap = r.bots[0]?.snapshot?.() || null;
    return {
      fatal: null, steps, state: r.state, time: r.time,
      botCount: r.bots.length, samples, early, avg, snap,
      hasSendBs: typeof r.sendBs === 'function',
      hasOnBs: typeof r.onBs === 'function',
      builder: typeof window.__game.startRaid === 'function',
    };
  });

  if (report.fatal) throw new Error(report.fatal);
  const at = (t) => report.samples.find((s) => s.t >= t - 2) || report.samples[report.samples.length - 1];
  const s0 = report.samples[0];
  const s120 = at(120), s240 = at(240), s300 = at(300), s780 = at(780), s895 = at(895);

  check('1. 创建 5 个 Bot', report.botCount === 5, `botCount=${report.botCount}`);
  check('2. 0-120s 零 PVP 意图', report.early.pvpAttempts === 0, `pvpAttempts=${report.early.pvpAttempts}`);
  check('3. 0-120s 对玩家零伤害', report.early.playerDamage === 0, `playerDamage=${report.early.playerDamage}`);
  check('4. 0-120s 补兵 >=5', report.early.lastHits >= 5, `lastHits=${report.early.lastHits}`);
  check('5. 0-120s 打野 >=2', report.early.jungleKills >= 2, `jungleKills=${report.early.jungleKills}`);
  const jungle = s120.bots.find((b) => b.role === 'JUNGLE');
  check('6. 打野位 0-120s 清野 >=2', !!jungle && jungle.jungleKills >= 2, `jungleKills=${jungle?.jungleKills}`);
  const lv = (b) => b?.level || 0;
  const maxLv = (s) => Math.max(...s.bots.map((b) => b.level));
  const maxEq = (s) => Math.max(...s.bots.map((b) => b.equip));
  check('7. Bot 群体等级随时间成长 60/120/240', maxLv(s0) >= 2 && maxLv(s120) >= 3 && maxLv(s240) >= 5,
    `${maxLv(s0)}/${maxLv(s120)}/${maxLv(s240)}`);
  check('8. 895s 最高等级 >=13', maxLv(s895) >= 13, `level=${maxLv(s895)}`);
  const eq = (b) => b?.equip || 0;
  check('9. Bot 群体装备随时间成长 120/300/780', maxEq(s120) >= 2 && maxEq(s300) >= 3 && maxEq(s780) >= 5,
    `${maxEq(s120)}/${maxEq(s300)}/${maxEq(s780)}`);
  check('10. 购买不透支金币', report.samples.every((s) => s.bots.every((b) => b.gold >= 0)),
    `minGold=${Math.min(...report.samples.flatMap((s) => s.bots.map((b) => b.gold)))}`);
  const avg = report.avg;
  check('11. 五位置路线分离', !!avg.TOP && !!avg.MID && !!avg.ADC && !!avg.JUNGLE && !!avg.SUP &&
    avg.TOP.x < avg.MID.x && avg.MID.x < avg.ADC.x,
    `TOP.x=${avg.TOP?.x} MID.x=${avg.MID?.x} ADC.x=${avg.ADC?.x}`);
  check('12. 打野位访问 >=3 个营地', (avg.JUNGLE?.camps.length || 0) >= 3, `camps=${JSON.stringify(avg.JUNGLE?.camps)}`);
  check('13. 辅助跟随 ADC 30m 内', !!avg.SUP && !!avg.ADC &&
    Math.hypot(avg.SUP.x - avg.ADC.x, avg.SUP.z - avg.ADC.z) <= 30,
    `d=${Math.round(Math.hypot((avg.SUP?.x || 0) - (avg.ADC?.x || 0), (avg.SUP?.z || 0) - (avg.ADC?.z || 0)))}`);
  check('14. 等级与 XP 不自相矛盾', report.samples.every((s) => s.bots.every((b) => b.level >= 1 && b.level <= 15 && b.xp >= 0)),
    'level 1-15, xp >= 0');
  check('15. 房主 bs 快照接口就位', report.hasSendBs && report.hasOnBs && !!report.snap && report.snap.bot === 1,
    `sendBs=${report.hasSendBs} onBs=${report.hasOnBs} snap=${JSON.stringify(report.snap)}`);
  check('16. 无 console 错误', errors.length === 0, `errors=${errors.length}`);
  const active = s895.bots.filter((b) => b.lastHits + b.jungleKills > 0).length;
  check('17. 895s 至少 3 个位置有补兵/清野记录', active >= 3, `active=${active}`);
  const earlyActive = s120.bots.filter((b) => b.lastHits + b.jungleKills > 0).length;
  check('18. 0-120s 至少 2 个位置参与发育', earlyActive >= 2, `active=${earlyActive}`);

  fs.writeFileSync(`${OUT}/bot-ai-evidence.json`, JSON.stringify({ checks, samples: report.samples, avg: report.avg, errors }, null, 2));
  await page.screenshot({ path: `${OUT}/bot-ai-raid.png` });
} catch (e) {
  errors.push('test error: ' + e.stack);
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}

let pass = 0, fail = 0;
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail}`);
  c.ok ? pass++ : fail++;
}
console.log('ERRORS:', errors.length);
for (const e of errors) console.log(' -', e);
console.log(`RESULT ${pass}/${checks.length}`);
process.exit(fail || errors.length ? 1 : 0);
