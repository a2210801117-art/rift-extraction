// Confirm each hero's Q/W/E/R movement clip exists on its actual game rig.
import puppeteer from 'puppeteer-core';

const HEROES = ['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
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
      const g = window.__game;
      g.debugResetRaid(); g.profile.hero = id; g.startRaid();
    }, hero);
    await page.evaluate(async () => {
      const ready = window.__game?.raid?.player?.modelReady;
      if (ready) await ready;
    });
    const row = await page.evaluate(async (heroId) => {
      const { skillMotionTable } = await import('/src/skill-motion.js');
      const profile = skillMotionTable()[heroId];
      const model = window.__game.raid.player.model;
      const clips = model.external?.castActions || {};
      return {
        hero: heroId,
        skills: Object.fromEntries(Object.entries(profile).map(([key, spec]) => [key, {
          clip: spec[0], release: spec[1], duration: spec[2], available: Boolean(clips[spec[0]]),
        }])),
      };
    }, hero);
    rows.push(row); console.log(JSON.stringify(row));
  }
} finally {
  await browser.close();
}
