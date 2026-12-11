import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const out='shots/proto2d';fs.mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
try{
  const page=await browser.newPage();await page.setViewport({width:1280,height:720,deviceScaleFactor:1});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});
  const response=await page.goto('http://127.0.0.1:5173/proto2d-walkcycle.html',{waitUntil:'networkidle2'});
  await page.waitForFunction(()=>window.__walkcycleReady===true,{timeout:15000}).catch(()=>{});
  await new Promise(r=>setTimeout(r,500));
  const idle=await page.evaluate(()=>({phase:document.querySelector('#phase').textContent,textureWidth:window.__walkcycleTexture?.image?.naturalWidth||window.__walkcycleTexture?.image?.width||0}));
  await page.keyboard.down('d');const heroFrames=[];for(let i=0;i<24;i++){heroFrames.push(await page.evaluate(()=>window.__walkcycleTexture?.offset?.toArray().join(',')));await new Promise(r=>setTimeout(r,50));}
  const moving=await page.evaluate(()=>({phase:document.querySelector('#phase').textContent,x:window.__walkcyclePosition?.x??null,offset:window.__walkcycleTexture?.offset?.toArray()||null}));
  await page.screenshot({path:`${out}/garen-cyberpunk-walkcycle-desktop.png`});await page.keyboard.up('d');
  const mobile=await browser.newPage();await mobile.setViewport({width:844,height:390,deviceScaleFactor:1,isMobile:true,hasTouch:true});
  mobile.on('pageerror',e=>errors.push('mobile:'+e.message));mobile.on('console',m=>{if(m.type()==='error')errors.push('mobile:'+m.text())});mobile.on('response',r=>{if(r.status()>=400)errors.push(`mobile:${r.status()} ${r.url()}`)});
  await mobile.goto('http://127.0.0.1:5173/proto2d-walkcycle.html',{waitUntil:'networkidle2'});await mobile.locator('#auto-walk').click();await new Promise(r=>setTimeout(r,650));const mobileMotion=await mobile.evaluate(()=>({phase:document.querySelector('#phase').textContent,x:window.__walkcyclePosition?.x,autoButton:document.querySelector('#auto-walk').textContent}));await mobile.screenshot({path:`${out}/garen-cyberpunk-walkcycle-mobile.png`});
  console.log(JSON.stringify({http:response.status(),idle,moving,observedHeroAtlasFrames:[...new Set(heroFrames)].length,mobile:{...mobileMotion,viewport:await mobile.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth}))},errors},null,2));
  await mobile.close();
}finally{await browser.close()}
