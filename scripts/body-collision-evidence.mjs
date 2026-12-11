// 身高放大 + 碰撞体积 + 队友不遮挡 验证
// 输出：shots/body/{collision,occlusion,stature}.png + report.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/body';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
});
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 双客户端：A 房主（被测）、B 队友（提供真实 puppet）
async function newClient(tag, hero) {
  const ctx = await browser.createBrowserContext();
  const pg = await ctx.newPage();
  await pg.setViewport({ width: 1280, height: 720 });
  pg.on('pageerror', (e) => errors.push(`${tag} PAGEERROR ${e.message}`));
  pg.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(`${tag} ${m.text().slice(0, 140)}`); });
  await pg.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await pg.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  await pg.evaluate((h) => { window.__game.profile.hero = h; }, hero);
  return pg;
}
const page = await newClient('A', 'ahri');
const pageB = await newClient('B', 'garen');

// ---------- 1. 各英雄碰撞半径（应与横向占地挂钩，且被夹在合理区间）----------
const radii = await page.evaluate(async () => {
  const g = window.__game;
  const out = [];
  for (const h of ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke']) {
    g.debugResetRaid();
    g.profile.hero = h;
    g.startRaid();
    await new Promise((r) => setTimeout(r, 2500));
    const rd = g.raid;
    if (!rd || !rd.player) { out.push({ hero: h, missing: true }); continue; }
    const p = rd.player;
    p.syncBodyRadius();
    out.push({
      hero: h,
      radius: Number(p.radius.toFixed(3)),
      baseRadius: Number(p.baseRadius.toFixed(3)),
      height: Number(p.model.height ? p.model.height.toFixed(2) : 0),
      sculpted: !!p.model.sculpted,
    });
  }
  return out;
});

// ---------- 2. 巨像形态：只加身高，横向碰撞受控 ----------
await page.evaluate(() => {
  const g = window.__game;
  g.debugResetRaid();
  g.profile.hero = 'garen';
});
await wait(300);

// 建立联机房间，让 A 拥有真实队友 puppet
await page.evaluate(() => window.__game.netCreate('coop', '房主'));
await wait(1800);
const room = await page.evaluate(() => window.__game.net?.room || null);
if (room) {
  await pageB.evaluate((c) => window.__game.netJoin(c, '队友'), room);
  await wait(2000);
  await page.evaluate(() => window.__game.netStart());
  await wait(3500);
}
const stature = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  g.manual = true;
  p.pos.x = 134; p.pos.z = 134; p.yaw = Math.PI; p.pitch = -0.30;
  for (let i = 0; i < 4; i++) r.update(1 / 60, g.input);
  const before = {
    scaleY: Number(p.model.group.scale.y.toFixed(3)),
    scaleX: Number(p.model.group.scale.x.toFixed(3)),
    radius: Number(p.radius.toFixed(3)),
  };
  p.applyAugment('colossus_form');
  p.syncBodyRadius();
  for (let i = 0; i < 4; i++) r.update(1 / 60, g.input);
  const after = {
    scaleY: Number(p.model.group.scale.y.toFixed(3)),
    scaleX: Number(p.model.group.scale.x.toFixed(3)),
    radius: Number(p.radius.toFixed(3)),
  };
  return { before, after, heightGain: Number((after.scaleY / before.scaleY).toFixed(3)), widthGain: Number((after.scaleX / before.scaleX).toFixed(3)) };
});
await page.screenshot({ path: `${OUT}/stature.png` });

// ---------- 3. 队友分离：把 puppet 放到与玩家重合/很近的位置 ----------
const collision = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player;
  // coop 模式队友是 raid.remotes 里的 RemotePlayer（不是 enemies 里的 puppet）
  let e = [...(r.remotes?.values() || [])].find((x) => x && !x.removed && x.pos);
  if (!e) e = r.enemies.find((x) => x.isRemotePlayer && x.alive);
  if (!e) return { skipped: true, reason: '没有远程玩家，需联机环境' };

  const out = { cases: [] };
  for (const gap of [0, 0.2, 0.8]) {
    // 完全重合 / 轻微重叠 / 明显重叠
    p.pos.x = 134; p.pos.z = 134;
    e.pos.x = 134 + gap; e.pos.z = 134;
    e.tx = e.pos.x; e.tz = e.pos.z;
    const d0 = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    for (let i = 0; i < 40; i++) { p.separateFromAllies(); }
    const d1 = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    const need = p.radius + (e.radius || 0.6);
    out.cases.push({
      gapIn: Number(gap.toFixed(2)),
      distBefore: Number(d0.toFixed(3)),
      distAfter: Number(d1.toFixed(3)),
      minRequired: Number(need.toFixed(3)),
      separatedOk: d1 >= need * 0.98,
    });
  }
  // 恢复位置，供遮挡测试
  p.pos.x = 134; p.pos.z = 134;
  e.pos.x = 134; e.pos.z = 128;
  window.__ally = e;
  return out;
});

// ---------- 4. 队友遮挡淡出 ----------
// 直接调用 updateAllyOcclusion 并显式传入相机/玩家端点：
// 联机时 RemotePlayer.pos 每帧会被网络快照覆盖，靠摆位置法测不稳。
const occlusion = await page.evaluate(async () => {
  const g = window.__game, r = g.raid, p = r.player, e = window.__ally;
  // 与已验证的单元测试一致：相机在玩家正后方 6 单位、高度 3.4
  const cam = { x: p.pos.x, y: 3.4, z: p.pos.z - 6 };
  const end = { x: p.pos.x, y: 2.05, z: p.pos.z };
  const probe = (label, ex, ez) => {
    e.pos.x = ex; e.pos.z = ez;
    r.updateAllyOcclusion(end.x, end.y, end.z, cam.x, cam.y, cam.z);
    // 让淡出生效（setOcclusionFade 在 RemotePlayer 渲染里调用）
    e.setOcclusionFade(e.occludedByCamera ? 0.28 : 1);
    const grp = e.model && e.model.group;
    let faded = 0;
    if (grp) grp.traverse((o) => { if (o.isMesh && o.material && o.material.opacity < 0.999) faded++; });
    return {
      label, occluded: !!e.occludedByCamera, fadeAlpha: e._fadeAlpha, fadedMeshes: faded,
      // 诊断：把输入打出来，便于定位为什么没判定为遮挡
      debug: {
        px: +p.pos.x.toFixed(2), pz: +p.pos.z.toFixed(2), ex: +e.pos.x.toFixed(2), ez: +e.pos.z.toFixed(2),
        radius: e.radius, height: e.model && e.model.height, hasModel: !!(e.model && e.model.group),
        // 关键：updateAllyOcclusion 遍历的是 raid.remotes，确认传进去的 e 是否就是其中一员
        inRemotes: [...(r.remotes?.values() || [])].includes(e),
        remoteCount: (r.remotes?.size || 0),
        remotePos: [...(r.remotes?.values() || [])].map((x) => [+x.pos.x.toFixed(1), +x.pos.z.toFixed(1)]),
      },
    };
  };
  // 真实遮挡位置：队友紧贴玩家（距 1.5）时，俯视视线穿过其躯干才真正挡住玩家。
  // 站得再远（如中点）时视线高度已高于队友头顶，物理上并不遮挡 —— 这是正确行为。
  const mid = probe('blocking', p.pos.x, p.pos.z - 1.5);
  const side = probe('offset-side', p.pos.x + 4, p.pos.z - 1.5);
  const far = probe('far-away', p.pos.x + 14, p.pos.z + 14);
  return { mid, side, far };
});

// 截图：队友挡在中间时的画面
await page.evaluate(() => {
  const r = window.__game.raid, p = r.player, e = window.__ally;
  const cam = r.camera;
  const mx = (cam.position.x + p.pos.x) / 2, mz = (cam.position.z + p.pos.z) / 2;
  for (let i = 0; i < 8; i++) { e.pos.x = mx; e.pos.z = mz; r.update(1 / 60, window.__game.input); }
});
await page.screenshot({ path: `${OUT}/occlusion.png` });
await page.evaluate(() => {
  const r = window.__game.raid, p = r.player, e = window.__ally;
  e.pos.x = p.pos.x + 2.6; e.pos.z = p.pos.z - 1.2;
  e.tx = e.pos.x; e.tz = e.pos.z;
  for (let i = 0; i < 8; i++) r.update(1 / 60, window.__game.input);
});
await page.screenshot({ path: `${OUT}/collision.png` });

const checks = {
  allHeroesHaveRadius: radii.every((r) => !r.missing && r.radius >= 0.55 && r.radius <= 1.0),
  radiusNotOversized: radii.every((r) => r.radius <= 1.0),
  colossusMostlyHeight: stature.heightGain >= 1.15 && stature.widthGain <= 1.1,
  colossusRadiusCapped: stature.after.radius <= 1.15,
  alliesSeparate: collision.cases.every((c) => c.separatedOk),
  allyFadesWhenBlocking: occlusion.mid.occluded === true && occlusion.mid.fadeAlpha < 0.5 && occlusion.mid.fadedMeshes > 0,
  allyNotFadedWhenSide: occlusion.side.occluded === false && occlusion.side.fadedMeshes === 0,
  allyNotFadedWhenFar: occlusion.far.occluded === false && occlusion.far.fadedMeshes === 0,
  noErrors: errors.length === 0,
};
const report = { at: new Date().toISOString(), radii, stature, collision, occlusion, checks, errors };
report.pass = Object.values(checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ checks, pass: report.pass, radii, stature, collision, occlusion, errors }, null, 2));
await browser.close();
process.exitCode = report.pass ? 0 : 1;
