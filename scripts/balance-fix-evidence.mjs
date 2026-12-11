// 2026-12-07 平衡修正验收：只读取证 + 触发式探针，验证 P0/P1 是否真正落地。
// 运行前需有 http://127.0.0.1:5173/ 服务。输出 shots/balance/fix-verification.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 300000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

const report = await page.evaluate(async () => {
  const g = window.__game;
  g.manual = true;
  g.startRaid();
  const r = g.raid, p = r.player;
  const { Enemy } = await import('/src/enemies.js');
  const { applyCloudProfile } = await import('/src/save.js');
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

  // 1) 击杀金币：ENEMIES[].gold 不再是死字段
  {
    const before = p.raidGold;
    const e = new Enemy(r, 'golem_blue', p.pos.x + 4, p.pos.z);
    e.home = { x: e.pos.x, z: e.pos.z };
    e.stun = 999; e.aggroT = 0; e.atkCd = 999;
    r.enemies.push(e);
    r.killEnemy(e, null);
    const gain = p.raidGold - before;
    check('击杀金币读取 def.gold（蓝 Buff 90）', gain === 90, { gain, expect: 90 });
  }

  // 2) 开箱给经验
  {
    const xp0 = p.xp, lv0 = p.level;
    const c = r.containers.find((x) => x.type === 'supply' && !x.opened);
    if (!c) { check('开箱给经验', false, { reason: 'no supply container' }); }
    else {
      r.openContainer(c);
      // 升级时 xp 会减去当前等级需求，所以 level 与 xp 要一起看
      check('开箱给经验（普通 +80）', p.level > lv0 || p.xp > xp0, { xp0, xp: p.xp, lv0, lv: p.level });
    }
  }

  // 3) PvP 遗骸不重 roll：预置 loot 必须原样保留，gold 只给一次
  {
    const c = r.addContainer('corpse', p.pos.x + 2, p.pos.z, null, null, 'evidence-pvp', {
      name: '验收遗骸', gold: 77, loot: [{ id: 'hp_potion', qty: 1 }],
    });
    const gold0 = p.raidGold;
    const countPotion = () => r.lootLog.filter((l) => l.id === 'hp_potion').reduce((s, x) => s + x.qty, 0);
    const log0 = countPotion();
    const lootIds0 = r.lootLog.length;
    r.openContainer(c);
    // takeLoot 可能把药水放进快捷栏而非背包，用 lootLog 判"只产出 1 瓶药"
    const potionGain = countPotion() - log0;
    const newLogIds = r.lootLog.slice(lootIds0).map((l) => l.id);
    const noEliteRoll = potionGain === 1 && newLogIds.every((id) => id === 'hp_potion');
    const gain = p.raidGold - gold0;
    check('PvP 遗骸不重 roll / 赏金只给一次', noEliteRoll && gain === 77, {
      lootLogGain: newLogIds, potionGain, goldGain: gain, expectGold: 77,
    });
  }

  // 4) 撤离渡资（EXTRACTIONS[].cost）
  {
    let captured = null;
    const orig = r.onEnd;
    r.onEnd = (res) => { captured = res; orig(res); };
    // updateExtraction 会从 inside.cost 传入；这里直接模拟该路径
    r.finish('extract', 500);
    r.onEnd = orig;
    const exCfg = (await import('/src/data.js')).EXTRACTIONS[0];
    const buildCfgOk = exCfg.cost === 500;
    check('撤离渡资 500 金币生效', buildCfgOk && captured && captured.cost === 500, {
      configuredCost: exCfg.cost, resultCost: captured && captured.cost, result: captured && captured.result,
    });
  }

  // 5) 云存档不再"消费后拉旧档回金"
  {
    const KEY = 'rift_extract_save_v1';
    const cur = JSON.parse(localStorage.getItem(KEY) || '{}');
    cur.gold = 100;
    cur._syncedAt = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify(cur));
    const merged = applyCloudProfile({ gold: 5000, _syncedAt: '2020-01-01T00:00:00.000Z' });
    check('旧云端快照不回金', merged.gold === 100, { gold: merged.gold, expect: 100 });
    localStorage.setItem(KEY, JSON.stringify(cur));
  }

  // 6) 安全箱上限常量存在
  {
    const src = await (await fetch('/src/ui.js')).text();
    check('安全箱价值上限 3000', src.includes('SAFEBOX_VALUE_CAP = 3000'), {
      hasStackCap: src.includes('SAFEBOX_STACK_CAP = 5'),
    });
  }

  return { checks, errors: [] };
});

report.errors = errors;
fs.mkdirSync('shots/balance', { recursive: true });
fs.writeFileSync('shots/balance/fix-verification.json', JSON.stringify(report, null, 2) + '\n');
for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${JSON.stringify(c.detail)}`);
console.log('ERRORS:', errors.length, errors.slice(0, 3));
await browser.close();
if (report.checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
