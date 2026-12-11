// 只拍角色近景（无特效、无 UI 干扰），用于客观评估 GLB 顶点色过曝
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup';
fs.mkdirSync(OUT, { recursive: true });
const HEROES = process.argv[2] ? [process.argv[2]] : ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];
const ART_MODE = process.argv[3] || '';
const VIEW = process.argv[4] || 'front';
const CAMERA_OFFSETS = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };
if (!CAMERA_OFFSETS[VIEW]) throw new Error(`Unknown view: ${VIEW}. Use front, back, left, or right.`);

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 900 });
await page.goto(`http://127.0.0.1:5173/?audio=0${ART_MODE ? `&heroArt=${ART_MODE}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

const rows = [];
for (const hero of HEROES) {
  await page.evaluate((h) => {
    const g = window.__game;
    g.debugResetRaid();
    g.profile.hero = h;
    g.startRaid();
  }, hero);
  await page.evaluate(async () => {
    const ready = window.__game?.raid?.player?.modelReady;
    if (ready) await ready;
  });
  await new Promise((r) => setTimeout(r, 250));

  const stats = await page.evaluate((heroId, viewOffset) => {
    const g = window.__game, r = g.raid;
    if (!r) return null;
    g.manual = true;
    const p = r.player;
    p.pos.x = 134; p.pos.z = 134; p.yaw = Math.PI;
    p.hp = p.maxHp;
    r.fx.clear();
    for (const e of r.enemies) if (e.alive) { e.aggroT = 0; }
    document.getElementById('pauseMenu')?.classList.add('hidden');
    document.getElementById('modal')?.classList.add('hidden');
    document.getElementById('bottom').style.display = 'none';
    document.getElementById('top') && (document.getElementById('top').style.display = 'none');
    document.getElementById('minimap') && (document.getElementById('minimap').style.display = 'none');
    document.querySelectorAll('#raidTutorial,#tutorial,#tutorialToast,.toast,.tutorial-toast').forEach((el) => el.style.setProperty('display', 'none', 'important'));
    for (let i = 0; i < 4; i++) r.update(1 / 60, g.input);

    // 相机贴近角色正前方做近景
    const cam = r.camera;
    // Face the character so this close-up actually checks the costume/front silhouette.
    p.yaw = 0;
    const closeupDistance = heroId === 'teemo' ? 3.7 : 5.2;
    const [viewX, viewZ] = viewOffset;
    cam.position.set(134 + viewX * closeupDistance, heroId === 'teemo' ? 1.8 : 2.2, 134 + viewZ * closeupDistance);
    cam.lookAt(134, heroId === 'teemo' ? 1.15 : 1.5, 134);

    // 分开读取材质底色和 GLB 实际 COLOR_0；材质白色是启用顶点色时的中性色底色。
    let total = 0, coloredMeshes = 0, maxVertexLum = 0, brightVertices = 0, vertexCount = 0;
    p.model.group.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      total++;
      const colors = o.geometry.getAttribute('color');
      if (colors) {
        coloredMeshes++;
        for (let i = 0; i < colors.count; i++) {
          const lum = 0.2126 * colors.getX(i) + 0.7152 * colors.getY(i) + 0.0722 * colors.getZ(i);
          if (lum > maxVertexLum) maxVertexLum = lum;
          if (lum > 0.92) brightVertices++;
          vertexCount++;
        }
      }
    });
    return { meshes: total, vertexColoredMeshes: coloredMeshes, vertexCount, brightVertices, maxVertexLuminance: Number(maxVertexLum.toFixed(3)) };
  }, hero, CAMERA_OFFSETS[VIEW]);
  await new Promise((r) => setTimeout(r, 200));
  const f = `${OUT}/${hero}${VIEW === 'front' ? '' : `-${VIEW}`}${ART_MODE ? `-${ART_MODE}` : ''}.png`;
  await page.screenshot({ path: f, clip: { x: 150, y: 100, width: 600, height: 640 } });
  rows.push({ hero, file: f, ...stats });
  console.log(hero, JSON.stringify(stats));
}

// Preserve the roster-wide metrics when reviewing a single hero.
const statsFile = `${OUT}/${VIEW === 'front' ? 'stats' : `stats-${VIEW}`}.json`;
let previousRows = [];
try { previousRows = JSON.parse(fs.readFileSync(statsFile, 'utf8')); } catch {}
const merged = new Map(previousRows.map((row) => [row.hero, row]));
for (const row of rows) merged.set(row.hero, row);
const order = ['ezreal', 'teemo', 'lux', 'garen', 'ashe', 'jinx', 'ahri', 'annie', 'leona', 'pyke'];
fs.writeFileSync(statsFile, JSON.stringify(order.filter((hero) => merged.has(hero)).map((hero) => merged.get(hero)), null, 2) + '\n');
await browser.close();
