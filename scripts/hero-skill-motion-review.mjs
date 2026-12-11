// Capture cast wind-up, release and follow-through using each hero's real game rig.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup/skill-review';
fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const keyArg = args.find((arg) => arg.startsWith('--key='));
const KEY = keyArg ? keyArg.slice(6).toLowerCase() : process.env.SKILL_KEY || 'r';
const LIVE = args.includes('--live');
const HERO_ARGS = args.filter((arg) => !arg.startsWith('--'));
const HEROES = HERO_ARGS.length
  ? HERO_ARGS
  : ['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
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
  const rows = [];
  for (const hero of HEROES) {
    await page.evaluate((id) => {
      const g = window.__game; g.debugResetRaid(); g.profile.hero = id; g.startRaid();
    }, hero);
    await page.evaluate(async () => {
      const ready = window.__game?.raid?.player?.modelReady;
      if (ready) await ready;
    });
    const motion = await page.evaluate(async (id, key, live) => {
      const g = window.__game, raid = g.raid, player = raid.player;
      g.manual = true; player.pos.x = 134; player.pos.z = 134; player.yaw = Math.PI;
      for (const enemy of raid.enemies) if (enemy.alive) enemy.aggroT = 0;
      document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial').forEach((el) => el.style.setProperty('display', 'none', 'important'));
      for (let i = 0; i < 4; i++) raid.update(1 / 60, g.input);
      if (live) {
        const { castSkill } = await import('/src/skills.js');
        player.level = Math.max(10, player.level || 1);
        player.mp = player.maxMp || 999;
        player.cd[key] = 0;
        player.channel = null;
        // Garen/Pyke ultimates require a nearby execute target. Put a living
        // enemy in range so the live capture shows the actual ultimate.
        if (key === 'r' && (id === 'garen' || id === 'pyke')) {
          const target = raid.enemies.find((enemy) => enemy.alive);
          if (target) {
            target.pos.x = player.pos.x;
            target.pos.z = player.pos.z - 3.5;
            target.hp = Math.max(1, target.maxHp * 0.35);
            target.aggroT = 0;
          }
        }
        if (!castSkill(raid, player, key)) throw new Error(`Live skill cast rejected: ${id} ${key}`);
      }
      // Close enough to judge limbs and weapon silhouettes on short heroes
      // without clipping their feet or head in the 600px review crop.
      raid.camera.position.set(player.pos.x, 2.1, player.pos.z - 3.0); raid.camera.lookAt(player.pos.x, 1.15, player.pos.z);
      const { playChampionSkillMotion } = await import('/src/models.js');
      if (live) {
        const { skillMotion } = await import('/src/skill-motion.js');
        return skillMotion(id, key);
      }
      return playChampionSkillMotion(player.model, id, key);
    }, hero, KEY, LIVE);
    let time = 0;
    for (const [phase, target] of [
      ['windup', Math.max(0.025, motion.release * 0.55)],
      ['release', motion.release],
      ['follow', Math.max(motion.release + 0.03, motion.duration * 0.72)],
    ]) {
      const dt = Math.max(0, target - time); time = target;
      await page.evaluate(async (duration, live) => {
        const g = window.__game;
        if (live) {
          for (let i = 0; i < Math.ceil(duration * 60); i++) {
            g.raid.update(1 / 60, g.input);
            const p = g.raid.player;
            g.raid.camera.position.set(p.pos.x, 2.1, p.pos.z - 3.0);
            g.raid.camera.lookAt(p.pos.x, 1.15, p.pos.z);
          }
        } else {
          const { updateChampionAnimation } = await import('/src/models.js');
          const model = g.raid.player.model;
          for (let i = 0; i < Math.ceil(duration * 60); i++) updateChampionAnimation(model, 1 / 60, false, false, 0);
        }
      }, dt, LIVE);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const file = `${OUT}/${hero}-${KEY}-${phase}.png`;
      await page.screenshot({ path: file, clip: { x: 150, y: 100, width: 600, height: 640 } });
      rows.push({ hero, key: KEY, phase, file, live: LIVE });
    }
    console.log(JSON.stringify({ hero, key: KEY, ...motion }));
  }
  fs.writeFileSync(`${OUT}/${KEY}-motion-review.json`, JSON.stringify(rows, null, 2) + '\n');
} finally {
  await browser.close();
}
