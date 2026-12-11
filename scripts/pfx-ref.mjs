// 对照实验：同一位置放 pixelfx sprite 与一个已知尺寸的普通 Mesh，判断是投影问题还是 sprite 尺寸问题
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT) || 5173;
const URL = `http://127.0.0.1:${PORT}/`;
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
await sleep(1500);
await page.evaluate(() => {
  window.__game.manual = true;
});

const info = await page.evaluate(async () => {
  const THREE = await import('three');
  const g = window.__game, r = g.raid, p = r.player.pos, fx = r.fx;
  fx.pfx.clear();
  const cam = r.camera;
  cam.position.set(p.x, 13, p.z + 15);
  cam.lookAt(p.x, 1.0, p.z - 2);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  // 对照：5m × 5m 的纯色面片，位置与特效相同
  const ref = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide }));
  ref.position.set(p.x - 6, 2, p.z - 2);
  r.scene.add(ref);

  const it = fx.pfx.spawn('holy/smite', { x: p.x + 6, y: 2, z: p.z - 2, fit: 5, life: 5, priority: true });
  for (let k = 0; k < 6; k++) fx.pfx.update(0.05, cam);

  // 投影计算：内容包围盒在屏幕上的像素范围
  const project = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(cam);
    return [(v.x * 0.5 + 0.5) * 1280, (-v.y * 0.5 + 0.5) * 720];
  };
  const half = 2.5;
  const c = [p.x + 6, 2, p.z - 2];
  const sp = it.obj;
  return {
    camFov: cam.fov, camAspect: cam.aspect, camZoom: cam.zoom, camNear: cam.near, camFar: cam.far,
    rendererSize: [g.renderer.domElement.width, g.renderer.domElement.height],
    pixelRatio: g.renderer.getPixelRatio(),
    spriteScale: [sp.scale.x, sp.scale.y, sp.scale.z],
    spriteCenter: [sp.center.x, sp.center.y],
    spriteSizeAttenuation: sp.material.sizeAttenuation,
    box: [it.box.x0, it.box.y0, it.box.x1, it.box.y1],
    contentMeters: [(it.box.x1 - it.box.x0 + 1) * 0.05 * (it.obj.scale.x / (it.w * 0.05)), (it.box.y1 - it.box.y0 + 1) * 0.05 * (it.obj.scale.y / (it.h * 0.05))],
    projRefLeft: project(p.x - 6 - half, 2, p.z - 2),
    projRefRight: project(p.x - 6 + half, 2, p.z - 2),
    projSpriteCenter: project(c[0], c[1], c[2]),
    projSpriteLeft: project(c[0] - half, c[1], c[2]),
    projSpriteRight: project(c[0] + half, c[1], c[2]),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.evaluate(() => {
  const g = window.__game, r = g.raid;
  g.renderer.render(r.scene, r.camera);
});
await page.screenshot({ path: './shots/ref-compare.png' });
await browser.close();
