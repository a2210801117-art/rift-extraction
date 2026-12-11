// 开箱取舍验证：开箱不能自动全拿，必须由玩家选择带走哪几件。
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5331;
const isOpen = () => new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); res(true); }); s.on('error', () => res(false)); });
let server = null;
if (!(await isOpen())) {
  server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await isOpen()); i++) await new Promise((r) => setTimeout(r, 100));
}
fs.mkdirSync('./shots/ux-review', { recursive: true });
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
await p.evaluate(() => window.__game.startRaid());
await new Promise((r) => setTimeout(r, 1500));

const out = {};
// 1) 打开一个箱子：应出现决策区，且物品尚未进背包
out.open = await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  const c = r.containers.find((x) => !x.opened && x.table);
  g.manual = true;
  window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n && r.state !== 'ended'; i++) { r.update(dt, g.input); g.input.endFrame(); } };
  const bagBefore = r.player.backpack.filter(Boolean).length;
  r.openContainer(c);
  window.__step(30);
  return {
    containerLoot: (c.loot || []).length,
    bagBefore,
    bagAfterOpen: r.player.backpack.filter(Boolean).length,
    hasDecision: !!document.querySelector('.loot-decision'),
    hasSelectAll: !!document.querySelector('.loot-select-all'),
    hasTakeSelected: !!document.querySelector('.loot-take-selected'),
    hasLeave: !!document.querySelector('.loot-leave'),
    takeDisabledBeforeSelect: document.querySelector('.loot-take-selected')?.disabled,
  };
});
// 揭晓动画走的是真实计时器，必须真等
await new Promise((r) => setTimeout(r, 6000));
out.afterWait = await p.evaluate(() => ({
  hasDecision: !!document.querySelector('.loot-decision'),
  hasSelectAll: !!document.querySelector('.loot-select-all'),
  hasTakeSelected: !!document.querySelector('.loot-take-selected'),
  hasLeave: !!document.querySelector('.loot-leave'),
  takeDisabledBeforeSelect: document.querySelector('.loot-take-selected')?.disabled,
  bagNow: window.__game.raid.player.backpack.filter(Boolean).length,
}));
await p.screenshot({ path: './shots/ux-review/07-loot-choice.png' });

// 2) 只选第一件，点「拾取所选」：背包只能多出这一件，其余留在容器
out.pickOne = await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  const row = document.querySelector('#lootpopup .row.reveal');
  if (!row) return { error: 'no row' };
  row.click();
  const btn = document.querySelector('.loot-take-selected');
  const enabledAfterSelect = !btn.disabled;
  btn.click();
  const stillOpen = !!document.querySelector('.loot-decision');
  return {
    enabledAfterSelect,
    bagAfterPick: r.player.backpack.filter(Boolean).length,
    dialogClosed: !stillOpen,
  };
});

// 3) 再打开同一个箱子：剩余物资应还在，并且仍然走选择流程
out.reopen = await p.evaluate(() => {
  const g = window.__game, r = g.raid;
  const c = r.containers.find((x) => x.opened);
  if (!c) return { error: 'no opened container' };
  const lootLeft = (c.loot || []).length;
  r.openContainer(c);
  return {
    lootLeftInContainer: lootLeft,
    reopenedWithChoice: !!document.querySelector('.loot-decision'),
  };
});
await p.screenshot({ path: './shots/ux-review/08-loot-reopen.png' });

out.errors = errs;
console.log(JSON.stringify(out, null, 1));
await b.close();
if (server) server.kill();
