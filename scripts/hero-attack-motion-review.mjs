// Render several phases of the actual in-game upper-body basic-attack clips.
// Usage: node scripts/hero-attack-motion-review.mjs [hero ...]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup/attack-review';
fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const sequenceArg = args.find((arg) => arg.startsWith('--seq='));
const SEQUENCE = sequenceArg ? Number(sequenceArg.slice(6)) || 0 : 0;
const HEROES = args.filter((arg) => !arg.startsWith('--'))
  .length
  ? args.filter((arg) => !arg.startsWith('--'))
  : ['jinx', 'lux', 'teemo', 'ahri', 'ashe'];

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});

try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  const results = [];

  for (const hero of HEROES) {
    await page.evaluate((id) => {
      const g = window.__game;
      g.debugResetRaid();
      g.profile.hero = id;
      g.startRaid();
    }, hero);
    await page.evaluate(async () => {
      const ready = window.__game?.raid?.player?.modelReady;
      if (ready) await ready;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));

    const setup = await page.evaluate(async (id, sequence) => {
      const g = window.__game, raid = g.raid, player = raid.player;
      g.manual = true;
      player.pos.x = 134; player.pos.z = 134; player.yaw = Math.PI;
      player.hp = player.maxHp;
      raid.fx.clear();
      for (const enemy of raid.enemies) if (enemy.alive) enemy.aggroT = 0;
      document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#tutorial,#tutorialToast,#raidTutorial,.toast,.tutorial-toast').forEach((el) => el.style.setProperty('display', 'none', 'important'));
      document.querySelectorAll('[role="dialog"]').forEach((el) => el.style.setProperty('display', 'none', 'important'));
      for (const el of document.querySelectorAll('body *')) {
        if (el.childElementCount || !el.textContent?.includes('靠近容器按空格键捡到')) continue;
        let box = el;
        while (box.parentElement && box.parentElement !== document.body && box.parentElement.getBoundingClientRect().height < 100) box = box.parentElement;
        box.style.setProperty('display', 'none', 'important');
      }
      for (const el of document.querySelectorAll('body *')) {
        const box = el.getBoundingClientRect();
        if (box.top < 40 && box.height > 0 && box.height < 90 && box.width > 300 && el.textContent?.includes('撤离')) {
          el.style.setProperty('display', 'none', 'important');
        }
      }
      for (let i = 0; i < 4; i++) raid.update(1 / 60, g.input);
      // Keep the world transform facing the camera. The game applies yaw to
      // the group during raid.update, so setting player.yaw after that is too late.
      const camera = raid.camera;
      const frameScale = Math.max(0.56, Math.min(1, (player.model.height || 2.18) / 2.18));
      camera.position.set(134, 2.2 * frameScale, 134 - 5.2 * frameScale);
      camera.lookAt(134, 1.5 * frameScale, 134);
      const { playChampionAttackMotion, updateChampionAnimation } = await import('/src/models.js');
      const attack = playChampionAttackMotion(player.model, id, sequence, 0.42);
      const ext = player.model.external;
      const names = ['upperarml', 'upperarmr', 'lowerarml', 'lowerarmr', 'handl', 'handr'];
      const boneAngles = () => Object.fromEntries(names.map((name) => {
        const bone = ext?.root?.getObjectByName(name);
        return [name, bone ? Number(bone.rotation.z.toFixed(3)) : null];
      }));
      return { attack, baseline: boneAngles() };
    }, hero, SEQUENCE);

    for (const [phase, frames] of [['windup', 6], ['strike', 7], ['recovery', 8]]) {
      const state = await page.evaluate(async (count) => {
        const { updateChampionAnimation } = await import('/src/models.js');
        const model = window.__game.raid.player.model;
        for (let i = 0; i < count; i++) updateChampionAnimation(model, 1 / 60, false, false, 0);
        const ext = model.external;
        return Object.fromEntries(['upperarml','upperarmr','lowerarml','lowerarmr','handl','handr'].map((name) => {
          const bone = ext?.root?.getObjectByName(name);
          return [name, bone ? Number(bone.rotation.z.toFixed(3)) : null];
        }));
      }, frames);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const file = `${OUT}/${hero}${SEQUENCE ? `-seq${SEQUENCE}` : ''}-${phase}.png`;
      await page.screenshot({ path: file, clip: { x: 150, y: 100, width: 600, height: 640 } });
      results.push({ hero, phase, angles: state, file });
    }
    console.log(JSON.stringify({ hero, sequence: SEQUENCE, attack: setup.attack, baseline: setup.baseline }));
    // Reloading the raid on the next iteration gives each hero a clean idle pose.
  }
  fs.writeFileSync(`${OUT}/motion-review${SEQUENCE ? `-seq${SEQUENCE}` : ''}.json`, JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
}
