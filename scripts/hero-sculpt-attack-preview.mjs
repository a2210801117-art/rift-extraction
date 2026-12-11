// Capture a real Garen attack clip against the isolated sculpt-binding prototype.
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto('http://127.0.0.1:5173/?audio=0&heroArt=rigged-sculpt-test', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  await page.evaluate(async () => {
    const game = window.__game;
    game.debugResetRaid();
    game.profile.hero = 'garen';
    game.startRaid();
    if (game.raid?.player?.modelReady) await game.raid.player.modelReady;
  });
  await page.evaluate(async () => {
    const game = window.__game, raid = game.raid, player = raid.player;
    game.manual = true;
    player.pos.x = 134; player.pos.z = 134; player.yaw = Math.PI;
    player.hp = player.maxHp; raid.fx.clear();
    for (let frame = 0; frame < 4; frame++) raid.update(1 / 60, game.input);
    player.yaw = 0;
    document.getElementById('bottom')?.style.setProperty('display', 'none');
    document.getElementById('top')?.style.setProperty('display', 'none');
    document.getElementById('minimap')?.style.setProperty('display', 'none');
    const { playChampionAttackMotion, updateChampionAnimation } = await import('/src/models.js');
    playChampionAttackMotion(player.model, 'garen', 0, 0.42);
    for (let frame = 0; frame < 7; frame++) updateChampionAnimation(player.model, 1 / 30, true, false, 0);
    raid.camera.position.set(134, 2.2, 128.8);
    raid.camera.lookAt(134, 1.5, 134);
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  await page.screenshot({
    path: 'shots/heroes-game/closeup/garen-rigged-sculpt-attack.png',
    clip: { x: 150, y: 100, width: 600, height: 640 },
  });
  console.log('Rendered the Garen sculpt attack preview.');
} finally {
  await browser.close();
}
