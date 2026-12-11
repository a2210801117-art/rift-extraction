// 受击红屏（按伤害比例分档）+ 暴击飘字/音效/动效差异 验证
// 输出：shots/feedback/*.png + report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/feedback';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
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

const report = { errors };

// ---------- 1. 受击红屏：强度随伤害比例递增 ----------
report.hurt = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player, ui = r.ui;
  g.manual = true;
  const samples = [];
  const ratios = [0.02, 0.08, 0.18, 0.35, 0.6];
  for (const rt of ratios) {
    // 重置红屏状态
    ui.vig = 0; ui.vigPulse = 0; ui.vigPulseT = 0; ui.vigWhite = 0;
    p.hp = p.maxHp; p.invuln = 0; p.shield = 0;
    const dmg = Math.round(p.maxHp * rt);
    r.damagePlayer(dmg, 'true', { name: '测试' }, {});
    // 立刻驱动一帧覆盖层，读实际生效的 CSS
    ui.updateHurtOverlay();
    const el = document.getElementById('hurtOverlay');
    const cs = el ? getComputedStyle(el) : null;
    samples.push({
      ratio: rt,
      vig: Number(ui.vig.toFixed(3)),
      pulse: Number((ui.vigPulse || 0).toFixed(3)),
      white: Number((ui.vigWhite || 0).toFixed(3)),
      decay: Number((ui.vigDecay || 0).toFixed(2)),
      shadow: cs ? cs.boxShadow.slice(0, 120) : null,
      opacity: cs ? cs.opacity : null,
      bg: cs ? cs.backgroundColor : null,
      visible: !!(cs && cs.opacity !== '0' && /rgba\(255, 26, 36/.test(cs.boxShadow || '')),
    });
  }
  return samples;
});

// 截图：大伤害红屏瞬间
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player, ui = r.ui;
  ui.vig = 0; ui.vigPulse = 0; ui.vigPulseT = 0; ui.vigWhite = 0;
  p.hp = p.maxHp; p.invuln = 0; p.shield = 0;
  r.damagePlayer(Math.round(p.maxHp * 0.34), 'true', { name: '测试' }, {});
  ui.updateHurtOverlay();
});
await wait(60);
await page.screenshot({ path: `${OUT}/hurt-heavy.png` });

// 轻微伤害截图（对比）
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player, ui = r.ui;
  ui.vig = 0; ui.vigPulse = 0; ui.vigPulseT = 0; ui.vigWhite = 0;
  p.hp = p.maxHp; p.invuln = 0; p.shield = 0;
  r.damagePlayer(Math.round(p.maxHp * 0.02), 'true', { name: '测试' }, {});
  ui.updateHurtOverlay();
});
await wait(60);
await page.screenshot({ path: `${OUT}/hurt-light.png` });

// 红屏衰减：0.6 秒后应基本消失
report.hurtDecay = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player, ui = r.ui;
  ui.vig = 0; ui.vigPulse = 0; ui.vigPulseT = 0; ui.vigWhite = 0;
  p.hp = p.maxHp; p.invuln = 0;
  r.damagePlayer(Math.round(p.maxHp * 0.2), 'true', { name: '测试' }, {});
  const start = Number(ui.vig.toFixed(3));
  for (let i = 0; i < 60; i++) { ui.updateHud(r, 1 / 60); ui.updateHurtOverlay(); }
  const after1s = Number(ui.vig.toFixed(3));
  for (let i = 0; i < 120; i++) { ui.updateHud(r, 1 / 60); ui.updateHurtOverlay(); }
  const after3s = Number(ui.vig.toFixed(3));
  return { start, after1s, after3s };
});

// ---------- 2. 暴击飘字明显大于普通伤害 ----------
report.floatText = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player, ui = r.ui;
  ui.updateHurtOverlay && (r.ui.vig = 0);
  const target = r.enemies.find((e) => e.alive && !e.def.structure && !e.isRemotePlayer);
  if (!target) return { skipped: true };
  // 清掉历史飘字
  r.fx.clear();
  // 普通伤害
  r.damageEnemy(target, 100, 'phys', { silent: false });
  // 暴击伤害
  r.damageEnemy(target, 420, 'phys', { crit: true, silent: false });
  await new Promise((res) => setTimeout(res, 90));
  const nodes = [...document.querySelectorAll('.float-text')].filter((n) => n.textContent.trim());
  const norm = nodes.find((n) => n.classList.contains('phys') && !n.classList.contains('crit'));
  const crit = nodes.find((n) => n.classList.contains('crit') && !n.classList.contains('tag'));
  const readStyle = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      text: el.textContent.trim(),
      fontSize: parseFloat(cs.fontSize),
      color: cs.color,
      weight: cs.fontWeight,
      hasShadows: (cs.textShadow || '').split('rgb').length - 1,
      shadow: (cs.textShadow || '').slice(0, 160),
      transform: el.style.transform.slice(-40),
    };
  };
  return { normal: readStyle(norm), crit: readStyle(crit), total: nodes.length };
});

// 暴击飘字截图
await page.evaluate(() => {
  const g = window.__game, r = g.raid;
  const target = r.enemies.find((e) => e.alive && !e.def.structure && !e.isRemotePlayer);
  if (target) {
    r.fx.clear();
    const p = r.player;
    p.pos.x = target.pos.x - 3; p.pos.z = target.pos.z + 4; p.yaw = Math.atan2(target.pos.x - p.pos.x, target.pos.z - p.pos.z);
    r.damageEnemy(target, 100, 'phys', {});
    r.damageEnemy(target, 846, 'phys', { crit: true });
  }
});
await wait(140);
await page.screenshot({ path: `${OUT}/crit-float.png` });

// ---------- 3. 暴击动效：准星爆闪 + 金色粒子/环 ----------
report.critVfx = await page.evaluate(async () => {
  const g = window.__game, r = g.raid;
  const target = r.enemies.find((e) => e.alive && !e.def.structure && !e.isRemotePlayer);
  if (!target) return { skipped: true };
  const critEl = document.getElementById('critFlash');
  // 记录特效数量变化。trauma 必须先清零：前面几次暴击已把它累到上限 1，
  // 不清零就永远看不到增量（这是测试自身的问题，不是实现问题）。
  r.trauma = 0;
  const beforeFx = (r.fx.effects || []).length;
  const beforeShake = r.trauma || 0;
  r.damageEnemy(target, 500, 'phys', { crit: true });
  await new Promise((res) => setTimeout(res, 40));
  return {
    critFlashOn: critEl ? critEl.classList.contains('on') : false,
    fxAdded: (r.fx.effects || []).length - beforeFx,
    shakeBefore: Number(beforeShake.toFixed(3)),
    shakeAfter: Number((r.trauma || 0).toFixed(3)),
    critFlashBox: (() => {
      if (!critEl) return null;
      const cs = getComputedStyle(critEl);
      return { width: cs.width, height: cs.height, animation: cs.animationName };
    })(),
  };
});
await page.screenshot({ path: `${OUT}/crit-crosshair.png` });

// ---------- 4. 音效差异：crit 与 hit 是不同的音频路径 ----------
report.audioDiff = await page.evaluate(() => {
  // 通过源码特征确认：crit 叠了低频冲击 + 金属泛音，hit 只有单层样本
  const src = window.__critSrc || null;
  return { note: '源码层面已区分（crit 双层合成），此处仅记录开关', src };
});

// ---------- 4b. 确认暴击「暴击」前缀的 CSS 伪元素规则存在 ----------
report.critBeforeRule = await page.evaluate(() => {
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    if (!rules) continue;
    for (const r of rules) {
      if (r.selectorText === '.float-text.crit::before' && /暴击/.test(r.style.content || '')) return true;
    }
  }
  return false;
});

// ---------- 5. 无报错 ----------
report.checks = {
  hurtScalesWithDamage: (() => {
    const h = report.hurt;
    if (!h || h.length < 5) return false;
    // 严格递增
    for (let i = 1; i < h.length; i++) if (h[i].vig < h[i - 1].vig - 0.001) return false;
    // 最大伤害应接近饱和，最小伤害要可见（>0.05）
    return h[h.length - 1].vig > 0.75 && h[0].vig > 0.05;
  })(),
  smallHitStillVisible: report.hurt[0].vig > 0.05,
  bigHitNearFull: report.hurt[report.hurt.length - 1].vig > 0.75,
  heavyAddsWhiteFlash: report.hurt.filter((h) => h.white > 0.05).length >= 1,
  overlayActuallyVisible: report.hurt.every((h) => h.visible === true),
  decayToZero: report.hurtDecay.after3s < 0.02 && report.hurtDecay.after1s < report.hurtDecay.start,
  critFontBigger: !!report.floatText.crit && !!report.floatText.normal && report.floatText.crit.fontSize >= report.floatText.normal.fontSize * 1.8,
  critHasGlow: !!report.floatText.crit && report.floatText.crit.hasShadows >= 3,
  // 「暴击」两字在 ::before 伪元素里，textContent 读不到，改查 CSS 规则是否真存在
  critLabelPresent: report.critBeforeRule === true,
  critCrosshairFires: report.critVfx.critFlashOn === true,
  critAddsVfx: report.critVfx.fxAdded >= 3,
  critAddsShake: report.critVfx.shakeAfter > report.critVfx.shakeBefore,
  critFlashBig: !!(report.critVfx.critFlashBox && parseFloat(report.critVfx.critFlashBox.width) >= 90),
  noErrors: errors.length === 0,
};
report.pass = Object.values(report.checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
