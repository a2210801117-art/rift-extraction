// Neutral, high-resolution champion studio for silhouette and material review.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = './shots';
const heroFocus = process.env.HERO_STUDIO_HERO || '';
const heroArt = process.env.HERO_ART || '';
const artTag = process.env.HERO_STUDIO_TAG ? `-${process.env.HERO_STUDIO_TAG}` : heroArt ? `-${heroArt}` : '';
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1600, height: 960 },
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console.error: ' + m.text()); });
page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173/' + (heroArt ? `?heroArt=${encodeURIComponent(heroArt)}` : ''), { waitUntil: 'domcontentloaded' });
await page.evaluate(async (focus) => {
  const THREE = await import('three');
  const { makeChampionModel, upgradeChampionModel, updateChampionAnimation } = await import('/src/models.js');
  const heroes = [
    ['ezreal', '伊泽瑞尔', '能量护手 · 探险装束', 0x55c9ff],
    ['teemo', '提莫', '小体型 · 绿色侦察帽', 0x8cdb55],
    ['lux', '拉克丝', '白金长袍 · 光辉法杖', 0xffe99a],
    ['garen', '盖伦', '德玛西亚重甲 · 宽刃大剑', 0x6ea9ff],
    ['ashe', '艾希', '寒冰弓 · 冰羽披肩', 0x9cecff],
    ['jinx', '金克丝', '粉蓝长辫 · 自制火箭筒', 0xff69bc],
    ['ahri', '阿狸', '狐耳 · 九尾与灵珠', 0xf69ac0],
    ['annie', '安妮', '孩童体型 · 提伯斯玩偶', 0xff873c],
    ['leona', '蕾欧娜', '太阳重甲 · 日轮盾', 0xffc64f],
    ['pyke', '派克', '兜帽面罩 · 海绿色钩刃', 0x43d8c6],
  ];
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#101827;font-family:system-ui,"Microsoft YaHei",sans-serif;color:#eef4ff';
  document.body.append(host);
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; host.append(canvas);
  const legend = document.createElement('div');
  legend.style.cssText = 'position:absolute;left:3%;right:3%;bottom:2.4%;display:flex;justify-content:space-around;text-align:center;gap:10px';
  host.append(legend);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x41464d);
  scene.add(new THREE.HemisphereLight(0xc9ddff, 0x30394c, 1.8));
  const key = new THREE.DirectionalLight(0xffefcf, 3.3); key.position.set(-4, 9, 8); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); scene.add(key);
  key.shadow.bias=-0.0006;key.shadow.normalBias=.035;
  const rim = new THREE.DirectionalLight(0x75b7ff, 2.0); rim.position.set(5, 5, -6); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x786b5a, 0.8); fill.position.set(0, 2, 8); scene.add(fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x34383b, roughness: 0.92 }));
  ground.receiveShadow = true;
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.08; scene.add(ground);
  const camera = new THREE.OrthographicCamera(-5.42, 5.42, 3.25, -3.25, 0.1, 80);
  camera.position.set(0, 3.8, 14); camera.lookAt(0, 1.34, 0);
  const oldModels = [];
  const build = async (start) => {
    while (oldModels.length) scene.remove(oldModels.pop());
    const focusedHero = focus ? heroes.find(([id]) => id === focus) : null;
    const solo = !!focusedHero || start === 10;
    const selected = focusedHero ? [focusedHero] : solo ? [heroes[3]] : heroes.slice(start, start + 5);
    for (const [i, [id]] of selected.entries()) {
      const x = solo ? 0 : (i - 2) * 2.34;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.16, 32), new THREE.MeshStandardMaterial({ color: 0x26364e, roughness: 0.62, metalness: 0.28 }));
      base.position.set(x, -0.01, 0); scene.add(base); oldModels.push(base);
      const model = makeChampionModel(id);
      await upgradeChampionModel(model, id);
      model.group.scale.multiplyScalar(1.03);
      model.group.position.set(x, 0.08, 0); model.group.rotation.y = solo ? 0.3 : 0;
      updateChampionAnimation(model, 0.1, false, false, 0); scene.add(model.group); oldModels.push(model.group);
    }
    legend.innerHTML = selected.map((hero) =>
      `<div style="width:20%;text-shadow:0 2px 8px #000"><strong style="display:block;color:#${hero[3].toString(16).padStart(6, '0')};font-size:20px">${hero[1]}</strong><span style="color:#aebbd0;font-size:12px">${hero[2]}</span></div>`
    ).join('');
    renderer.render(scene, camera);
    const frameHeight = focusedHero ? (focus === 'teemo' ? 1.5 : 2.62) : solo ? 3.24 : 6.5;
    camera.left = -frameHeight * (1600 / 960) * 0.5; camera.right = frameHeight * (1600 / 960) * 0.5;
    camera.top = frameHeight * 0.5; camera.bottom = -frameHeight * 0.5;
    camera.updateProjectionMatrix(); camera.lookAt(0, focusedHero ? (focus === 'teemo' ? 0.68 : 1.12) : solo ? 1.12 : 1.34, 0);
    renderer.render(scene, camera);
  };
  window.__studio = { build };
  await build(0);
}, heroFocus);
await new Promise((resolve) => setTimeout(resolve, 250));
if (heroFocus) {
  await page.screenshot({ path: `${OUT}/hero-${heroFocus}${artTag}-detail.png` });
} else {
  await page.screenshot({ path: `${OUT}/hero-studio-1${artTag}.png` });
  await page.evaluate(() => window.__studio.build(5));
  await new Promise((resolve) => setTimeout(resolve, 150));
  await page.screenshot({ path: `${OUT}/hero-studio-2${artTag}.png` });
  await page.evaluate(() => window.__studio.build(10));
  await new Promise((resolve) => setTimeout(resolve, 150));
  await page.screenshot({ path: `${OUT}/hero-selected-closeup${artTag}.png` });
}
await browser.close();
