import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',defaultViewport:null,protocolTimeout:300000,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const sizes = [
  {n:'iPhone SE 横', w:667, h:375},
  {n:'iPhone 13 横', w:844, h:390},
  {n:'iPhone 13 Pro Max 横', w:926, h:428},
  {n:'iPhone 15 Pro 横', w:852, h:393},
  {n:'Pixel 7 横', w:915, h:412},
  {n:'iPad Mini 横', w:1024, h:768},
  {n:'小屏安卓 横', w:780, h:360},
];
for (const s of sizes) {
  const page = await browser.newPage();
  await page.setViewport({width:s.w, height:s.h, isMobile:true, hasTouch:true, deviceScaleFactor:2});
  await page.goto('http://127.0.0.1:5173/', {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#lobby:not(.hidden)');
  await page.evaluate(()=>window.__game.startRaid());
  await new Promise(r=>setTimeout(r,2200));
  const d = await page.evaluate(()=>{
    const R=(q)=>{const e=document.querySelector(q);if(!e)return null;const b=e.getBoundingClientRect();const cs=getComputedStyle(e);return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),disp:cs.display};};
    const ov=(a,b)=>{if(!a||!b)return 0;const x=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));const y=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));return Math.round(x*y);};
    const joy=R('#moveJoystick'), act=R('#touchActions'), bot=R('#bottom'), mm=R('#minimapWrap'), rot=R('#rotatePrompt');
    return {
      vw:innerWidth, vh:innerHeight,
      joy, act, bottom:bot, minimap:mm,
      rotateShown: rot ? rot.disp !== 'none' : false,
      touchShown: (R('#touchControls')||{}).disp,
      ovJoyAct: ov(joy,act), ovJoyBottom: ov(joy,bot), ovActBottom: ov(act,bot),
      ovMinimapBottom: ov(mm,bot), ovMinimapJoy: ov(mm,joy),
      actCount: document.querySelectorAll('#touchActions .touch-action').length,
      actCropped: act ? (act.x < 0 || act.x+act.w > innerWidth+1 || act.y+act.h > innerHeight+1) : null,
      joyCropped: joy ? (joy.x < 0 || joy.y+joy.h > innerHeight+1) : null,
    };
  });
  console.log(s.n, `${s.w}x${s.h}`, JSON.stringify(d));
  await page.screenshot({path:`./shots/landscape/${s.n.replace(/\s/g,'_')}.png`}).catch(()=>{});
  await page.close();
}
await browser.close();
