// 十名英雄 Q/W/E/R 视觉预览：在真实游戏引擎里逐个施放并截图，同时导出参数字典。
// 输出：shots/skills/<hero>-<key>-{aim,cast}.png + shots/skills/index.html + skills.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'shots/skills';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('CONSOLE ' + m.text()); });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

// 参数字典（名称/图标/冷却/消耗/描述 + 视觉参数）
const meta = await page.evaluate(async () => {
  const { CHAMPIONS, CHAMPION_ORDER } = await import('/src/data.js');
  const { SKILL_VISUAL } = await import('/src/skill-visual.js');
  const out = {};
  for (const id of CHAMPION_ORDER) {
    const c = CHAMPIONS[id];
    out[id] = {
      name: c.name, title: c.title, role: c.role,
      color: '#' + c.color.toString(16).padStart(6, '0'),
      accent: '#' + c.accent.toString(16).padStart(6, '0'),
      projColor: '#' + (c.projColor || c.color).toString(16).padStart(6, '0'),
      attackType: c.attackType, range: c.base.range,
      skills: Object.fromEntries(Object.entries(c.skills).map(([k, s]) => [k, {
        name: s.name, icon: s.icon, cd: s.cd, cost: s.cost, desc: s.desc,
        visual: (SKILL_VISUAL[id] && SKILL_VISUAL[id][k]) || null,
      }])),
    };
  }
  return out;
});

const shots = [];
const failures = [];

async function shoot(heroId, key, phase) {
  const ok = await page.evaluate(async ({ heroId, key, phase }) => {
    const g = window.__game;
    if (!g.raid || g.raid.heroId !== heroId) {
      g.profile.hero = heroId;
      g.startRaid();
      await new Promise((r) => setTimeout(r, 350));
    }
    const r = g.raid;
    if (!r || r.state === 'ended') return false;
    const p = r.player;
    g.manual = true;
    p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.pitch = -0.30;
    p.hp = p.maxHp; p.mp = p.maxMp || 1;
    // 用 gainXp 正规升到 18 级（保证解锁大招并刷新属性），而不是硬改 level
    if (p.level < 18) { p.xp = 0; p.gainXp(999999); }
    p.level = Math.max(p.level, 18);
    p.hp = p.maxHp; p.mp = p.maxMp || 1;
    p.cd = { q: 0, w: 0, e: 0, r: 0, d: 0 };
    p.channel = null; p.silence = 0; p.stun = 0; p.dead = false;
    p.buffs = [];
    // 关掉升级三选一弹窗与升级公告，避免挡住截图
    try {
      g.ui.queueAugmentDraft = () => {};
      g.ui.annT = 0;
      const an = document.getElementById('announce');
      if (an) an.innerHTML = '';
      document.getElementById('modal')?.classList.add('hidden');
    } catch {}
    // 清掉附近所有敌人，避免大体积单位挡住技能特效；再在正前方 10 单位放一个无害标靶
    for (const e of r.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - 134, e.pos.z - 170);
      if (d < 34) { e.pos.x = 40; e.pos.z = 40; e.aggroT = 0; }
    }
    // 选一个小体型标靶（避免魔像/巨像这类 6 单位高的单位挡镜头）
    const alive = r.enemies.filter((e) => e.alive && !e.def.boss && !e.def.structure && !e.def.hero);
    const small = alive.filter((e) => (e.height || 9) < 2.6);
    const target = (small.length ? small : alive)[0];
    if (target) {
      target.pos.x = 134; target.pos.z = 139; target.aggroT = 0;
      target.revealedT = 9;
      target.atkCd = 99;          // 不让标靶反击，避免引导被伤害打断
      target.stun = 99;
    }
    p.invuln = 5;                 // 取证期间不受伤，保证引导完整播完
    for (let i = 0; i < 8; i++) r.update(1 / 60, g.input);
    if (phase === 'cast') {
      const { castSkill } = await import('/src/skills.js');
      const res = castSkill(r, p, key);
      const s = (await import('/src/data.js')).CHAMPIONS[p.heroId].skills[key];
      // 推进到"效果已出现但未消散"的时刻：引导类等到引导完成 + 少量帧
      const hold = Math.min(1.1, (s.cd > 40 ? 1.05 : 0.12));
      const steps = Math.round(hold * 60);
      for (let i = 0; i < steps; i++) r.update(1 / 60, g.input);
      return { cast: res, advanced: steps };
    }
    return { cast: null };
  }, { heroId, key, phase });
  return ok;
}

for (const heroId of Object.keys(meta)) {
  for (const key of ['q', 'w', 'e', 'r']) {
    await shoot(heroId, key, 'aim');
    const a = `${heroId}-${key}-aim.png`;
    await page.screenshot({ path: `${OUT}/${a}` });
    shots.push({ hero: heroId, key, phase: 'aim', file: a });
    const r = await shoot(heroId, key, 'cast');
    if (r && r.cast === false) failures.push({ hero: heroId, key, reason: 'castSkill returned false' });
    await wait(60);
    const c = `${heroId}-${key}-cast.png`;
    await page.screenshot({ path: `${OUT}/${c}` });
    shots.push({ hero: heroId, key, phase: 'cast', file: c });
  }
  // 换英雄重开一局
  await page.evaluate(() => window.__game.debugResetRaid());
  await wait(250);
}

const result = { generatedAt: new Date().toISOString(), heroes: meta, shots, failures, errors };
fs.writeFileSync(`${OUT}/skills.json`, JSON.stringify(result, null, 2) + '\n');

// 生成图鉴页
const cards = Object.entries(meta).map(([id, h]) => `
  <section class="hero" style="--c:${h.color};--a:${h.accent}">
    <h2>${h.icon || ''} ${h.name} <small>${h.title} · ${h.role}</small></h2>
    <div class="row">
      ${['q', 'w', 'e', 'r'].map((k) => {
        const s = h.skills[k];
        const v = s.visual || {};
        return `<figure>
          <figcaption><b>${k.toUpperCase()}</b> ${s.icon} ${s.name}<br><span class="meta">CD ${s.cd}s · 消耗 ${s.cost}</span></figcaption>
          <img src="${id}-${k}-aim.png" alt="${id} ${k} 施法前">
          <img src="${id}-${k}-cast.png" alt="${id} ${k} 施放">
          <p class="vis"><span class="dot" style="background:${v.color === 'hero' ? h.color : (v.color || '#888')}"></span>
          <b>${v.shape || '-'}</b> · ${v.telegraph || '-'}</p>
          <p class="note">${v.note || ''}</p>
        </figure>`;
      }).join('')}
    </div>
  </section>`).join('');

fs.writeFileSync(`${OUT}/index.html`, `<!DOCTYPE html>
<html lang="zh-CN"><meta charset="utf-8"><title>技能视觉预览 · 暗影峡谷</title>
<style>
  body{background:#0d1117;color:#e6edf3;font:14px/1.6 -apple-system,"Segoe UI",sans-serif;margin:0;padding:24px}
  h1{font-size:20px;margin:0 0 4px} .lead{color:#8b949e;margin:0 0 24px}
  .hero{border:1px solid #30363d;border-radius:10px;padding:16px;margin-bottom:20px}
  h2{font-size:17px;margin:0 0 12px;color:var(--c)} h2 small{color:#8b949e;font-weight:400;font-size:12px}
  .row{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
  figure{margin:0;background:#161b22;border:1px solid #21262d;border-radius:8px;padding:10px}
  figcaption{font-size:13px;margin-bottom:8px} .meta{color:#8b949e;font-size:11px}
  img{width:100%;border-radius:4px;display:block;margin-bottom:6px;background:#000}
  .vis{font-size:12px;margin:4px 0} .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:middle}
  .note{font-size:11px;color:#8b949e;margin:2px 0 0}
</style>
<h1>技能视觉预览 — 十名英雄 Q/W/E/R</h1>
<p class="lead">每格两张：左为施法前（机位/准星），右为施放瞬间。截图来自真实游戏引擎，与线上表现一致。生成时间 ${new Date().toISOString()}</p>
${cards}
</html>
`);

console.log(JSON.stringify({ heroes: Object.keys(meta).length, shots: shots.length, failures, errors }, null, 2));
await browser.close();
process.exitCode = failures.length || errors.length ? 1 : 0;
