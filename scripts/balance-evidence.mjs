// 量测「打小兵/野怪需要几秒、几下普攻、几个技能」，用于数值平衡验收。
// 输出：shots/balance/report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/balance';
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

const report = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  const HEROES = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];

  // 测一名英雄 1 级：对小兵打满几下能杀 / 几个技能能杀
  async function measure(heroId) {
    const m = await import('/src/data.js');
    const champ = m.CHAMPIONS[heroId];
    const level = 1;
    // 1 级属性（base + growth*(level-1) 即 base）
    const ad = champ.base.ad;
    const minionDef = m.ENEMIES.minion;
    const wolf = m.ENEMIES.wolf;
    // 普攻单次伤害：AD × 100/(100+护甲)
    const aaVsMinion = ad * 100 / (100 + minionDef.armor);
    const aaVsWolf = ad * 100 / (100 + wolf.armor);
    // 打满需要的普攻次数
    const aaHitsMinion = Math.ceil(minionDef.hp / aaVsMinion);
    const aaHitsWolf = Math.ceil(wolf.hp / aaVsWolf);
    // 技能伤害（取 Q 技能典型倍率，含 AP 部分按 0 计算，保守）
    const skillDmg = {
      ezreal: ad * 1.2,          // Q 120% AD
      teemo: 80,                  // Q 80 固定
      lux: 90,                    // Q 90 固定
      garen: 60 + ad * 1.4,       // Q 60 + 140% AD
      ashe: ad * 1.2,
      jinx: ad * 1.2,
      ahri: 90,
      annie: 90,
      leona: 60 + ad * 1.4,
      pyke: 60 + ad * 1.4,
    }[heroId];
    const skillEffMinion = skillDmg * 100 / (100 + minionDef.armor);
    const skillEffWolf = skillDmg * 100 / (100 + wolf.armor);
    return {
      hero: heroId, ad,
      minion: {
        hp: minionDef.hp, armor: minionDef.armor,
        aaHits: aaHitsMinion, aaDmg: Number(aaVsMinion.toFixed(1)),
        skillHits: Math.ceil(minionDef.hp / skillEffMinion),
        skillDmg: Number(skillEffMinion.toFixed(1)),
      },
      wolf: {
        hp: wolf.hp, armor: wolf.armor,
        aaHits: aaHitsWolf, aaDmg: Number(aaVsWolf.toFixed(1)),
        skillHits: Math.ceil(wolf.hp / skillEffWolf),
      },
    };
  }

  const out = { heroes: [], errors: [] };
  for (const h of HEROES) out.heroes.push(await measure(h));

  // 实机验证：真打一个兵，数普攻次数与耗时
  const live = await (async () => {
    const m = await import('/src/data.js');
    const { Enemy } = await import('/src/enemies.js');
    const test = new Enemy(r, 'minion', p.pos.x + 3, p.pos.z + 3);
    test.home = { x: test.pos.x, z: test.pos.z };
    test.stun = 999; test.aggroT = 0; test.atkCd = 999;
    test.maxHp = m.ENEMIES.minion.hp; test.hp = test.maxHp;
    r.enemies.push(test);
    const startHp = test.hp;
    let hits = 0;
    const t0 = performance.now();
    // 模拟 8 秒普攻循环
    for (let i = 0; i < 8 * 60 && test.alive; i++) {
      p.pos.x = test.pos.x - 2; p.pos.z = test.pos.z;
      p.atkTimer = 0;
      const before = test.hp;
      r.damageEnemy(test, p.stats.ad, 'phys', { basic: true, silent: true, noProc: true });
      if (test.hp < before) hits++;
      r.update(1 / 60, { wasPressed: () => false, isDown: () => false });
    }
    const secs = (performance.now() - t0) / 1000;
    test.alive && (test.hp = 0);
    return { startHp, hits, alive: test.alive, hpLeft: Math.round(test.hp), secs: Number(secs.toFixed(2)) };
  })();
  out.live = live;
  return out;
});

report.errors = errors;
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
