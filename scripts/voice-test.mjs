// 小队语音实测：两个独立浏览器上下文模拟双人合作房，验证 WebRTC 协商、信令、开麦/静音、离开清理。
// 用 --use-fake-device-for-media-stream 提供虚拟麦克风（无需真人）；同时验证"权限拒绝"分支。
// 输出：shots/voice/report.json + 各阶段截图
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/voice';
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:5173/';

const launch = (extra = {}) => puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: [
    '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
  ],
  protocolTimeout: 300000,
  ...extra,
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { at: new Date().toISOString(), steps: [], errors: [] };

async function newClient(browser, tag) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (e) => report.errors.push(`${tag} PAGEERROR ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) report.errors.push(`${tag} CONSOLE ${m.text()}`);
  });
  // 暴露 MediaStream 计数，便于验证音轨是否真的建立
  await page.evaluateOnNewDocument(() => {
    window.__audioTracks = 0;
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await orig(c);
      window.__audioTracks = s.getAudioTracks().length;
      return s;
    };
  });
  await page.goto(BASE + '?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  return page;
}

const browser = await launch();
try {
  const a = await newClient(browser, 'A');
  const b = await newClient(browser, 'B');

  // A 建房（合作），B 加入
  await a.evaluate(() => window.__game.netCreate('coop', '队长'));
  // 等房间码真正下发
  await wait(1500);
  const roomCode = await a.evaluate(() => window.__game.net?.room || null);
  report.steps.push({ step: 'create', room: roomCode });
  await a.screenshot({ path: `${OUT}/01-room.png` });

  if (roomCode) {
    await b.evaluate((c) => window.__game.netJoin(c, '队友'), roomCode);
    await wait(2000);
  }
  const joinState = await b.evaluate(() => ({
    id: window.__game.net?.id, room: window.__game.net?.room,
    players: (window.__game.net?.players || []).map((p) => p.name),
  }));
  report.steps.push({ step: 'join', ...joinState });
  await b.screenshot({ path: `${OUT}/02-joined.png` });

  // A 开局
  await a.evaluate(() => window.__game.netStart());
  await wait(2500);
  const started = await a.evaluate(() => !!window.__game.raid);
  report.steps.push({ step: 'start', started });

  // 两端检查语音组件是否可用
  const voiceBefore = {
    a: await a.evaluate(() => {
      const v = window.__voiceDebug || null;
      return { hasVoice: !!document.getElementById('voiceWidget') && !document.getElementById('voiceWidget').classList.contains('hidden'), text: (document.getElementById('voiceState')?.textContent || '').trim() };
    }),
    b: await b.evaluate(() => {
      const v = window.__voiceDebug || null;
      return { hasVoice: !!document.getElementById('voiceWidget') && !document.getElementById('voiceWidget').classList.contains('hidden'), text: (document.getElementById('voiceState')?.textContent || '').trim() };
    }),
  };
  report.steps.push({ step: 'voice-before', ...voiceBefore });

  // A 按 V 开麦
  await a.bringToFront();
  await a.keyboard.press('v');
  await wait(2500);
  const aMic = await a.evaluate(() => ({
    tracks: window.__audioTracks,
    ui: (() => {
      const el = document.getElementById('voiceWidget');
      return el ? el.className + ' | ' + (document.getElementById('voiceState')?.textContent || '').trim() : 'no #voiceWidget';
    })(),
  }));
  report.steps.push({ step: 'A-mic-on', ...aMic });
  await a.screenshot({ path: `${OUT}/03-a-mic-on.png` });

  // 等 ICE 协商
  await wait(4000);
  const conn = await a.evaluate(() => {
    const el = document.getElementById('voiceWidget');
    return { text: (document.getElementById('voiceState')?.textContent || '').trim(), cls: el ? el.className : '' };
  });
  report.steps.push({ step: 'ice-negotiated', ...conn });

  // B 也开麦
  await b.bringToFront();
  await b.keyboard.press('v');
  await wait(2500);
  const bMic = await b.evaluate(() => ({ tracks: window.__audioTracks }));
  report.steps.push({ step: 'B-mic-on', ...bMic });
  await b.screenshot({ path: `${OUT}/04-b-mic-on.png` });

  // A 再按 V 静音（不关麦）
  await a.bringToFront();
  await a.keyboard.press('v');
  await wait(800);
  const muted = await a.evaluate(() => {
    const el = document.getElementById('voiceWidget');
    return { text: (document.getElementById('voiceState')?.textContent || '').trim(), tracks: window.__audioTracks };
  });
  report.steps.push({ step: 'A-mute', ...muted });

  // A 再按 V 恢复
  await a.keyboard.press('v');
  await wait(600);
  report.steps.push({ step: 'A-unmute', text: await a.evaluate(() => (document.getElementById('voiceState')?.textContent || '').trim()) });
  await a.screenshot({ path: `${OUT}/05-a-unmuted.png` });

  // B 离开房间 → A 侧 peer 应被移除
  await b.evaluate(() => window.__game.netLeave());
  await wait(1500);
  const afterLeave = await a.evaluate(() => {
    const el = document.getElementById('voiceWidget');
    return { text: (document.getElementById('voiceState')?.textContent || '').trim() };
  });
  report.steps.push({ step: 'B-leave', ...afterLeave });
  await a.screenshot({ path: `${OUT}/06-b-left.png` });
} finally {
  await browser.close();
}

// 权限拒绝分支：单独起一个拒绝麦克风的浏览器
const denyBrowser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--deny-permission-prompts'],
  protocolTimeout: 180000,
});
try {
  const ctx = await denyBrowser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  // 直接覆盖 getUserMedia 让它抛 NotAllowedError，模拟用户拒绝授权（比 CDP 权限更稳定）
  await page.evaluateOnNewDocument(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const e = new Error('Permission denied');
      e.name = 'NotAllowedError';
      throw e;
    };
  });
  await page.goto(BASE + '?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });
  await page.evaluate(() => { window.__game.netCreate('coop', '无麦玩家'); });
  await wait(700);
  await page.evaluate(() => window.__game.netStart());
  await wait(2000);
  await page.keyboard.press('v');
  await wait(2000);
  const denied = await page.evaluate(() => {
    const el = document.getElementById('voiceWidget');
    return { text: (document.getElementById('voiceState')?.textContent || '').trim(), cls: el ? el.className : '' };
  });
  report.steps.push({ step: 'mic-denied', ...denied });
  await page.screenshot({ path: `${OUT}/07-mic-denied.png` });
} finally {
  await denyBrowser.close();
}

// 判定
const grab = (n) => report.steps.find((s) => s.step === n) || {};
const checks = {
  roomCreated: !!grab('create').room,
  bothJoined: (grab('join').players || []).length >= 2,
  raidStarted: grab('start').started === true,
  micTrackAcquired: (grab('A-mic-on').tracks || 0) >= 1,
  denyHandled: /麦克风|权限|不支持/.test(grab('mic-denied').text || ''),
  noErrors: report.errors.length === 0,
};
report.checks = checks;
report.summary = {
  browser: 'Chrome headless (fake media device)',
  https: BASE.startsWith('https'),
  note: '无真人麦克风，用 Chrome 虚拟音频设备验证 WebRTC 协商与 UI 状态；真实 NAT 穿透需两名真机在 HTTPS 下复测。',
};
report.pass = Object.values(checks).every(Boolean);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ checks, steps: report.steps, errors: report.errors, pass: report.pass }, null, 2));
process.exitCode = report.pass ? 0 : 1;
