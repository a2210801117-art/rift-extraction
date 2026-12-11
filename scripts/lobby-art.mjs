// 大厅美术素材：① 高分辨率英雄立绘（透明底）② 峡谷氛围背景图
// 用法：node scripts/lobby-art.mjs [--skip-heroes] [--skip-bg]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';

const ids = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];
const heroDir = new URL('../public/assets/hero-lobby/', import.meta.url);
const bgDir = new URL('../public/assets/lobby-bg/', import.meta.url);
await fs.mkdir(heroDir, { recursive: true });
await fs.mkdir(bgDir, { recursive: true });

const W = 720, H = 900;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#lobby:not(.hidden)');

if (!process.argv.includes('--skip-heroes')) {
  for (const id of ids) {
    const dataUrl = await page.evaluate(async (heroId, W, H) => {
      const THREE = await import('three');
      const { makeChampionModel, upgradeChampionModel, updateChampionAnimation } = await import('/src/models.js');
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1); renderer.setSize(W, H);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xd6e7ff, 0x30394c, 2));
      const key = new THREE.DirectionalLight(0xffedcf, 3); key.position.set(-3, 6, 5); scene.add(key);
      const rim = new THREE.DirectionalLight(0x62b7ff, 1.4); rim.position.set(4, 3, -4); scene.add(rim);
      const camera = new THREE.OrthographicCamera(-1, 1, 1.25, -1.25, 0.1, 40);
      const model = makeChampionModel(heroId);
      await upgradeChampionModel(model, heroId);
      model.group.rotation.y = 0.22;
      scene.add(model.group);
      const height = model.height || 2.18;
      camera.left = -height * 0.78; camera.right = height * 0.78;
      camera.top = height * 0.62; camera.bottom = -height * 0.62;
      camera.updateProjectionMatrix();
      camera.position.set(0, height * 0.5, 6);
      camera.lookAt(0, height * 0.5, 0);
      updateChampionAnimation(model, 0.18, false, false, 0);
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    }, id, W, H);
    await fs.writeFile(new URL(`${id}.png`, heroDir), Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(`hero ${id}`);
  }
}

if (!process.argv.includes('--skip-bg')) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await page.evaluate(() => window.__game.startRaid());
  await sleep(2500);
  await page.evaluate(() => { window.__game.manual = true; });
  // 几个候选机位：斜俯视峡谷全景 / 沿河道低空 / 高空正俯
  const shots = [
    ['rift-wide', { pos: [0, 46, 74], look: [0, 0, 6], fov: 42 }],
    ['rift-low', { pos: [-34, 9, 44], look: [20, 4, -14], fov: 50 }],
    ['rift-top', { pos: [0, 96, 20], look: [0, 0, 0], fov: 38 }],
    ['rift-diag', { pos: [-58, 30, 58], look: [8, 0, -8], fov: 44 }],
  ];
  for (const [name, v] of shots) {
    const dataUrl = await page.evaluate((v) => {
      const g = window.__game, r = g.raid;
      const cam = r.camera;
      const oldFov = cam.fov;
      cam.fov = v.fov; cam.updateProjectionMatrix();
      cam.position.set(v.pos[0], v.pos[1], v.pos[2]);
      cam.lookAt(v.look[0], v.look[1], v.look[2]);
      cam.updateMatrixWorld();
      g.renderer.render(r.scene, cam);
      const url = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
      cam.fov = oldFov; cam.updateProjectionMatrix();
      return url;
    }, v);
    await fs.writeFile(new URL(`${name}.jpg`, bgDir), Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(`bg ${name}`);
  }
}

await browser.close();
console.log('done');
