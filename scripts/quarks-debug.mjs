import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 120000,
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://127.0.0.1:5173/probe-quarks.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
for (const wait of [100, 200, 300, 500]) {
  await new Promise((r) => setTimeout(r, wait));
  const d = await page.evaluate(() => {
    const q = window.__q;
    if (!q) return { err: window.__probeError };
    const s = q.systems[0];
    const sys = s && s.system;
    return {
      systems: q.systems.length,
      renderSystems: q.renderer.systems ? q.renderer.systems.length : 'n/a',
      batches: q.renderer.batches ? q.renderer.batches.length : 'n/a',
      t: s && s.t,
      particleNum: sys && sys.particleNum,
      duration: sys && sys.duration,
      paused: sys && sys.paused,
      emitEnded: sys && sys.emitEnded,
      hasRenderer: !!(sys && sys._renderer),
      emitterParent: sys && sys.emitter && sys.emitter.parent && sys.emitter.parent.type,
      emitterPos: sys && sys.emitter && [sys.emitter.position.x, sys.emitter.position.y, sys.emitter.position.z],
      time: sys && sys.time,
      stats: q.stats,
    };
  });
  console.log(JSON.stringify(d));
}
await browser.close();
