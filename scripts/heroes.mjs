// 英雄造型展示：把十名英雄并排摆出来，固定相机截图，用于验收角色美术
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const PORT = Number(process.env.PORT) || 5173;
const artMode = process.env.HERO_ART_MODE;
const query = new URLSearchParams();
if (artMode) query.set('heroArt', artMode);
if (process.env.HERO_ONLY) query.set('heroOnly', process.env.HERO_ONLY);
if (process.env.HERO_FACE) query.set('heroFace', process.env.HERO_FACE);
if (process.env.HERO_POSE) query.set('heroPose', process.env.HERO_POSE);
const URL = `http://127.0.0.1:${PORT}/${query.size ? `?${query}` : ''}`;
const OUT = './shots';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console.error: ' + m.text());
});
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');
await page.evaluate(() => window.__game.startRaid());
await page.addStyleTag({ content: '#hud{display:none!important}' });
await sleep(1500);
await page.evaluate(() => {
  window.__game.manual = true;
});

// 隐藏玩家自己的模型，避免和展示模型叠在一起
const info = await page.evaluate(async () => {
  const THREE = await import('three');
  const { makeChampionModel, animHumanoid, upgradeChampionModel, updateChampionAnimation, playChampionAttackMotion } = await import('/src/models.js');
  const g = window.__game, r = g.raid, p = r.player.pos;
  r.player.model.group.visible = false;
  const roster = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];
  const selected = new URLSearchParams(location.search).get('heroOnly');
  const ids = selected ? roster.filter((id) => id === selected) : roster;
  const models = [];
  const fw = { x: Math.sin(r.player.yaw), z: Math.cos(r.player.yaw) };
  const rt = { x: -Math.cos(r.player.yaw), z: Math.sin(r.player.yaw) };
  for (const [i, id] of ids.entries()) {
    const m = makeChampionModel(id);
    await upgradeChampionModel(m, id);
    const columns = Math.min(5, ids.length);
    const row = Math.floor(i / columns);
    const col = i % columns;
    const side = (col - (columns - 1) / 2) * 2.05;
    const depth = ids.length === 1 ? 2.8 : 6.8 + row * 3.5;
    m.group.position.set(p.x + fw.x * depth + rt.x * side, 0, p.z + fw.z * depth + rt.z * side);
    m.group.scale.multiplyScalar(ids.length === 1 ? 0.9 : 0.8);
    // The review camera stands behind the player and looks forward. Turn the
    // model back toward it for a front portrait; keep the gameplay-facing view
    // available with HERO_FACE=back.
    m.group.rotation.y = r.player.yaw + (new URLSearchParams(location.search).get('heroFace') === 'front' ? Math.PI : 0);
    r.scene.add(m.group);
    models.push(m);
  }
  // 走两步，摆出动态姿势
  const portraitIdle = ids.length === 1 && new URLSearchParams(location.search).get('heroPose') !== 'attack';
  models.forEach((m, i) => {
    if (m.external) {
      updateChampionAnimation(m, portraitIdle ? 0 : 0.7, !portraitIdle, false, 0);
      if (m.heroId === 'garen' && !portraitIdle) playChampionAttackMotion(m, 'garen', 0, 0.42);
    } else if (m.parts?.body) animHumanoid(m, 0.4 + i * 0.2, true, 0);
  });
  // 展示图使用比普通战斗镜头更近的取景，让装备轮廓和脸部细节能被检查。
  const cameraOffset = ids.length === 1 ? 0.4 : 1.0;
  const lookDepth = ids.length === 1 ? 2.8 : 7.4;
  r.camera.position.set(p.x - fw.x * cameraOffset, ids.length === 1 ? 1.55 : 2.7, p.z - fw.z * cameraOffset);
  r.camera.lookAt(p.x + fw.x * lookDepth, 1.1, p.z + fw.z * lookDepth);
  r.camera.updateMatrixWorld();
  if (r.sky) r.sky.position.copy(r.camera.position);
  if (r.sun) {
    r.sun.position.set(p.x + r.sunOffset.x, r.sunOffset.y, p.z + r.sunOffset.z);
    r.sun.target.position.set(p.x, 0, p.z);
    r.sun.target.updateMatrixWorld();
  }
  g.renderer.render(r.scene, r.camera);
  return {
    heroes: ids,
    meshes: models.map((m) => m.group.children.length),
    sculptClips: models.map((m) => ({ hero: m.heroId, sculpted: m.sculpted, clips: Object.keys(m.external?.actions || {}) })),
    sculptColorStats: models.map((m) => ({ hero: m.heroId, meshes: (m.external?.sculptBinding?.meshes || []).map(({ mesh }) => {
      const colors = mesh.geometry.getAttribute('color');
      if (!colors) return { name: mesh.name, colors: 0 };
      const sum = [0, 0, 0], max = [0, 0, 0];
      for (let i = 0; i < colors.count; i++) for (let c = 0; c < 3; c++) {
        const value = colors.getComponent(i, c); sum[c] += value; max[c] = Math.max(max[c], value);
      }
      return { name: mesh.name, colors: colors.count, avg: sum.map((v) => Number((v / colors.count).toFixed(3))), max,
        materialColor: mesh.material?.color?.getHexString?.(), vertexColors: mesh.material?.vertexColors,
        roughness: mesh.material?.roughness, metalness: mesh.material?.metalness };
    }) })),
  };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: `${OUT}/heroes-front.png` });

// 侧面/背面视角
await page.evaluate(() => {
  const g = window.__game, r = g.raid, p = r.player.pos;
  const fw = { x: Math.sin(r.player.yaw), z: Math.cos(r.player.yaw) };
  const rt = { x: -Math.cos(r.player.yaw), z: Math.sin(r.player.yaw) };
  r.camera.position.set(p.x + fw.x * 8 + rt.x * 6.5, 3.2, p.z + fw.z * 8 + rt.z * 6.5);
  r.camera.lookAt(p.x + fw.x * 8, 1.0, p.z + fw.z * 8);
  r.camera.updateMatrixWorld();
  if (r.sky) r.sky.position.copy(r.camera.position);
  g.renderer.render(r.scene, r.camera);
});
await page.screenshot({ path: `${OUT}/heroes-side.png` });
await browser.close();
