import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  page.on('requestfailed', (request) => errors.push(`${request.method()} ${request.url()} ${request.failure()?.errorText || ''}`));
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:5174/babylon-preview.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (process.env.CAPTURE_ACTION || process.env.CAPTURE_MOVE) {
    await page.waitForFunction(() => window.__arena?.hero?.loaded, { timeout: 30000 });
    if (process.env.CAPTURE_ACTION) {
      await page.evaluate((name) => [...document.querySelectorAll('.posebox button')]
        .find((button) => button.dataset.action === name || button.dataset.pose === name)?.click(), process.env.CAPTURE_ACTION);
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.CAPTURE_ACTION_DELAY) || 700));
    } else {
      await page.keyboard.down(process.env.CAPTURE_MOVE);
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.CAPTURE_MOVE_MS) || 900));
      await page.keyboard.up(process.env.CAPTURE_MOVE);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  } else {
    await page.waitForFunction(() => Boolean(window.__babylonPreview), { timeout: 30000 });
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.PREVIEW_DELAY) || 10000));
  }
  if (process.env.PREVIEW_CAMERA_ALPHA || process.env.PREVIEW_CAMERA_BETA || process.env.PREVIEW_CAMERA_RADIUS) {
    await page.evaluate(({ alpha, beta, radius }) => {
      const camera = window.__babylonPreview?.camera;
      if (!camera) return;
      if (Number.isFinite(alpha)) camera.alpha = alpha;
      if (Number.isFinite(beta)) camera.beta = beta;
      if (Number.isFinite(radius)) camera.radius = radius;
      camera.getViewMatrix(true);
      window.__babylonPreview.scene.render();
    }, {
      alpha: Number(process.env.PREVIEW_CAMERA_ALPHA),
      beta: Number(process.env.PREVIEW_CAMERA_BETA),
      radius: Number(process.env.PREVIEW_CAMERA_RADIUS),
    });
  }
  const screenshot = process.env.PREVIEW_IMAGE || 'shots/babylon-migration/garen-cyberpunk-preview.png';
  await page.screenshot({ path: screenshot });
  const diagnostics = await page.evaluate(() => ({
    preview: window.__babylonPreview && ({
      camera: window.__babylonPreview.camera.position.asArray(),
      heroId: window.__babylonPreview.heroId,
      rigMeshes: window.__babylonPreview.rigMeshes,
      identityMeshes: window.__babylonPreview.identityMeshes,
      target: window.__babylonPreview.camera.target.asArray(),
      sculptVertices: window.__babylonPreview.sculptVertices,
      weaponVertices: window.__babylonPreview.weaponVertices,
      weaponFit: window.__babylonPreview.weaponFit,
      deformBones: window.__babylonPreview.deformBones,
      clipNames: window.__babylonPreview.clipNames,
      bones: window.__babylonPreview.bones,
      artPipeline: window.__babylonPreview.artPipeline,
      bodyMeshes: window.__babylonPreview.bodyMeshes,
      armorMeshes: window.__babylonPreview.armorMeshes,
      animationTargets: window.__babylonPreview.animationTargets,
      skyline: (window.__babylonPreview.skyline || []).map((mesh) => ({ name: mesh.name, position: mesh.position.asArray() })),
    }),
    arena: window.__arena && ({
      hero: window.__arena.hero || null,
      activeAction: window.__arena.heroState?.active?.name || null,
      actionBusy: window.__arena.heroState?.busy || false,
      stats: window.__arena.stats?.() || null,
    }),
  }));
  console.log(JSON.stringify({ engine: await page.$eval('#engineLabel', (el) => el.textContent), screenshot, errors, diagnostics }));
} finally {
  await browser.close();
}
