// 大厅改版回归：7 个入口都能打开、首页入口卡可跳转、logo 可回首页、英雄可切换
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 300000, defaultViewport: null,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };

// 1. 默认落在首页
const onHome = await page.evaluate(() => !!document.querySelector('.home') && document.querySelectorAll('#tabs button.on').length === 0);
check('默认进入主视觉首页', onHome);

// 2. 7 个导航入口逐个点击
const tabIds = await page.evaluate(() => [...document.querySelectorAll('#tabs button')].map((b) => b.dataset.tab));
check('导航共 7 个入口', tabIds.length === 7, tabIds.join(','));
for (const id of tabIds) {
  await page.click(`#tabs button[data-tab="${id}"]`);
  await sleep(180);
  const st = await page.evaluate((id) => ({
    on: document.querySelector('#tabs button.on')?.dataset.tab,
    cls: document.querySelector('#lobbyMain').className,
    html: document.querySelector('#lobbyMain').innerHTML.length,
    home: !!document.querySelector('.home'),
  }), id);
  check(`入口「${id}」可打开`, st.on === id && st.cls === 'tab-' + id && st.html > 200 && !st.home, `cls=${st.cls} len=${st.html}`);
}

// 3. 首页 4 张入口卡能跳转
await page.evaluate(() => { document.querySelector('.logo').click(); });
await sleep(200);
check('点 logo 回到首页', await page.evaluate(() => !!document.querySelector('.home')));
const cards = await page.evaluate(() => [...document.querySelectorAll('.home-card')].map((c) => c.dataset.go));
check('首页有 4 张入口卡', cards.length === 4, cards.join(','));
for (const go of cards) {
  await page.evaluate(() => { document.querySelector('.logo').click(); });
  await sleep(150);
  await page.click(`.home-card[data-go="${go}"]`);
  await sleep(180);
  const on = await page.evaluate(() => document.querySelector('#tabs button.on')?.dataset.tab);
  check(`入口卡「${go}」可跳转`, on === go, `实际=${on}`);
}

// 4. 「更换英雄」跳到出击页
await page.evaluate(() => { document.querySelector('.logo').click(); });
await sleep(150);
await page.click('.home-switch');
await sleep(200);
check('「更换英雄」进入出击页', await page.evaluate(() => document.querySelector('#tabs button.on')?.dataset.tab === 'deploy'));

// 5. 英雄快捷切换条：点第 3 个英雄，首页标题应变化
await page.evaluate(() => { document.querySelector('.logo').click(); });
await sleep(200);
const before = await page.evaluate(() => ({ name: document.querySelector('.home-hero').textContent, src: document.querySelector('.home-art-img').getAttribute('src') }));
await page.evaluate(() => { document.querySelectorAll('.hs-item')[2].click(); });
await sleep(400);
const after = await page.evaluate(() => ({ name: document.querySelector('.home-hero').textContent, src: document.querySelector('.home-art-img').getAttribute('src'), on: document.querySelectorAll('.hs-item.on').length, loaded: (() => { const i = document.querySelector('.home-art-img'); return i.naturalWidth; })() }));
check('点英雄条切换英雄', before.name !== after.name && before.src !== after.src, `${before.name} → ${after.name}`);
check('切换后立绘加载成功', after.loaded > 0, `naturalWidth=${after.loaded}`);
check('英雄条只高亮 1 个', after.on === 1);

// 6. 出击页英雄列表 10 个且不出滚动（之前的截断问题）
await page.evaluate(() => { document.querySelector('#tabs button[data-tab="deploy"]').click(); });
await sleep(300);
const deploy = await page.evaluate(() => {
  const list = document.querySelector('.hero-list');
  const cards = document.querySelectorAll('.hero-card');
  const last = cards[cards.length - 1].getBoundingClientRect();
  const lr = list.getBoundingClientRect();
  return {
    count: cards.length,
    clipped: list.scrollHeight > list.clientHeight + 2,
    lastInside: last.bottom <= lr.bottom + 2,
    lastText: cards[cards.length - 1].querySelector('.nm')?.textContent,
    cols: getComputedStyle(list).gridTemplateColumns.split(' ').length,
  };
});
check('出击页 10 个英雄全部可见', deploy.count === 10 && !deploy.clipped && deploy.lastInside, `最后=${deploy.lastText} 列数=${deploy.cols}`);

// 7. 「开始搜打撤」能真正进对局
await page.evaluate(() => { document.querySelector('.logo').click(); });
await sleep(200);
await page.click('.home-start');
await sleep(2500);
const inRaid = await page.evaluate(() => {
  const g = window.__game;
  return { lobbyHidden: document.querySelector('#lobby').classList.contains('hidden'), state: g?.raid?.state || null, hero: g?.raid?.player?.heroId };
});
check('开始按钮进入对局', inRaid.lobbyHidden && inRaid.state === 'playing', `state=${inRaid.state} hero=${inRaid.hero}`);

if (errs.length) console.log('\nERRORS:', errs);
console.log(`\n通过 ${results.filter((r) => r.ok).length}/${results.length}`);
await browser.close();
process.exitCode = results.every((r) => r.ok) && !errs.length ? 0 : 1;
