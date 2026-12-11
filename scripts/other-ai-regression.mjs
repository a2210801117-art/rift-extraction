// 另一位 AI 本轮提交的功能回归验证（他自述「静态改动未做浏览器拾取流程回归」）
// 覆盖：首局三步引导 / 首次搜箱提示 / 结算战利品名称与品质 / 再来一局 / 手机 6 格快捷栏
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5341;
const isOpen = () => new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); res(true); }); s.on('error', () => res(false)); });
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}
fs.mkdirSync('./shots/ux-review', { recursive: true });
const out = {};
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
const p = await b.newPage();
await p.setCacheEnabled(false);
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle0', cache: false });
await p.waitForSelector('#lobby:not(.hidden)');

// 强制当成"从没玩过"的新档，验证首局引导
await p.evaluate(() => {
  const pf = window.__game.profile;
  pf.tutorial = false; pf.tutorialLoot = false; pf.tutorialExtract = false;
});
await p.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1600));
await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  g.manual = true;
  window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n && r.state !== 'ended'; i++) { r.update(dt, g.input); g.input.endFrame(); } };
  window.__ui = () => g.ui.updateHud(r, 0.05);
});
await p.evaluate(() => { window.__step(20); window.__ui(); });

// ① 首局三步引导条是否出现、文案是否正确
out.tutorial = await p.evaluate(() => {
  const el = document.getElementById('raidTutorial');
  return {
    visible: el && !el.classList.contains('hidden'),
    text: document.getElementById('raidTutorialText')?.textContent || '',
    hasCloseBtn: !!document.getElementById('raidTutorialClose'),
    zIndex: el ? getComputedStyle(el).zIndex : null,
  };
});
await p.screenshot({ path: './shots/ux-review/09-tutorial.png' });

// ② 走到第一个箱子旁：提示应切成"空格搜刮"
out.nearContainerHint = await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  const c = r.containers.find((x) => !x.opened && x.table);
  r.player.pos.x = c.x + 2; r.player.pos.z = c.z + 1.5;
  window.__step(5); window.__ui();
  return { text: document.getElementById('raidTutorialText')?.textContent || '' };
});

// ③ 开箱：走取舍流程（我这轮改的 B10），并确认提示切到"选物"
// interact() 会先发起读条搜索，必须把读条走完才会 openContainer
await p.evaluate(() => { window.__game.raid.interact(); });
await p.evaluate(() => { window.__step(240); }); // 读条时长按 dt 推进
await new Promise((r) => setTimeout(r, 7000)); // 揭晓动画是真实计时器
out.lootHint = await p.evaluate(() => ({
  text: document.getElementById('raidTutorialText')?.textContent || '',
  choiceUi: !!document.querySelector('.loot-take-selected'),
  takeDisabled: document.querySelector('.loot-take-selected')?.disabled,
}));
await p.evaluate(() => { document.querySelector('.loot-select-all')?.click(); document.querySelector('.loot-take-selected')?.click(); });
await new Promise((r) => setTimeout(r, 400));

// ④ 结算：战利品要有名称与品质文字，且单人出现"再来一局"
await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  r.finish('extract');
});
await new Promise((r) => setTimeout(r, 900));
out.results = await p.evaluate(() => {
  const res = document.getElementById('results');
  const txt = (res?.innerText || '').replace(/\s+/g, ' ');
  return {
    visible: res && !res.classList.contains('hidden'),
    hasLootNames: /白|绿|蓝|紫|金|大红|稀有|史诗|传说/.test(txt),
    playAgainBtn: [...(res?.querySelectorAll('button') || [])].some((x) => x.textContent.includes('再来一局')),
    excerpt: txt.slice(0, 320),
  };
});
await p.screenshot({ path: './shots/ux-review/10-results.png' });

// ⑤ 再来一局：点一下应能重开
out.playAgain = await p.evaluate(async () => {
  const btns = [...document.querySelectorAll('#results button')];
  const again = btns.find((x) => x.textContent.includes('再来一局'));
  if (!again) return { found: false };
  again.click();
  await new Promise((r) => setTimeout(r, 2500));
  const g = window.__game;
  return { found: true, newRaid: !!(g.raid && g.raid.state === 'playing'), hudVisible: !document.getElementById('hud').classList.contains('hidden') };
});

// ⑥ 手机:6 格快捷栏
out.mobile = await p.evaluate(() => {
  const q = document.getElementById('quick');
  const slots = [...document.querySelectorAll('[data-item-slot]')].map((x) => x.dataset.itemSlot);
  return { quickSlots: q?.children.length, touchItemKeys: slots };
});

out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close();
if (server) server.kill();
