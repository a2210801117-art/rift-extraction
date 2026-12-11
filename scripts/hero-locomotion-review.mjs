// Capture actual player walk/jump motion through the game update loop.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup/locomotion-review';
const HEROES = ['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});

try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  const rows = [];
  for (const hero of HEROES) {
    await page.evaluate((id) => {
      const g = window.__game; g.debugResetRaid(); g.profile.hero = id; g.startRaid();
    }, hero);
    await page.evaluate(async () => {
      const ready = window.__game?.raid?.player?.modelReady;
      if (ready) await ready;
    });

    await page.evaluate(() => {
      const g = window.__game, raid = g.raid, p = raid.player;
      g.manual = true; g.input.keys.clear(); g.input.pressed.clear();
      p.pos.x = 134; p.pos.z = 134; p.yaw = 0; p.hp = p.maxHp;
      p.moveSpeedT = 0; p.moveDirX = 0; p.moveDirZ = 1; p.motion.height = 0; p.motion.vy = 0; p.motion.grounded = true;
      raid.fx.clear();
      for (const e of raid.enemies) if (e.alive) e.aggroT = 0;
      document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,.toast,.tutorial-toast').forEach((el) => el.style.setProperty('display','none','important'));
    });

    const advance = async (frames, press = null, release = null) => page.evaluate((n, down, up) => {
      const g = window.__game;
      if (down) g.input.press(down);
      for (let i = 0; i < n; i++) { g.raid.update(1/60, g.input); g.input.pressed.clear(); }
      if (up) g.input.release(up);
      const p = g.raid.player, yaw = p.yaw, scale = Math.max(.56, Math.min(1, (p.model.height || 2.18) / 2.18));
      const side = 1.1 * scale, back = 4.6 * scale;
      g.raid.camera.position.set(p.pos.x - Math.sin(yaw)*back + Math.cos(yaw)*side, 2.0*scale + p.pos.y, p.pos.z - Math.cos(yaw)*back - Math.sin(yaw)*side);
      g.raid.camera.lookAt(p.pos.x, .95*scale + p.pos.y, p.pos.z);
      return { x: Number(p.pos.x.toFixed(2)), z: Number(p.pos.z.toFixed(2)), y: Number(p.pos.y.toFixed(2)), grounded: p.motion.grounded, speed: Number(p.motion.speed.toFixed(2)), clip: p.model.external?.currentName || null };
    }, frames, press, release);

    await advance(22, 'KeyW');
    const capture = async (phase, state) => {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const file = `${OUT}/${hero}-${phase}.png`;
      await page.screenshot({ path: file, clip: { x: 150, y: 100, width: 600, height: 640 } });
      rows.push({ hero, phase, file, ...state });
    };
    const walk = await advance(0);
    await capture('walk', walk);
    const sprint = await advance(18, 'ShiftLeft');
    await capture('sprint', sprint);
    await advance(0, null, 'ShiftLeft');
    const jumpStart = await advance(5, 'KeyC', 'KeyC');
    await capture('jump-start', jumpStart);
    const jump = await advance(13);
    await capture('jump-apex', jump);
    const landing = await advance(24);
    await capture('landing', landing);
    await advance(20, null, 'KeyW');
    console.log(JSON.stringify({ hero, frames: rows.slice(-5).map(({ phase, x, z, y, grounded, speed, clip }) => ({ phase, x, z, y, grounded, speed, clip })) }));
  }
  fs.writeFileSync(`${OUT}/motion-review.json`, JSON.stringify(rows, null, 2) + '\n');
} finally {
  await browser.close();
}
