// Capture 2D character animation POC at each action state.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT='shots/proto2d-anim';
fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={url:'/',errors:[],states:{}};
try{
  const page=await browser.newPage();
  await page.setViewport({width:1280,height:720});
  page.on('pageerror',e=>report.errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')report.errors.push('console:'+m.text());});
  page.on('requestfailed',r=>report.errors.push('404/fail:'+r.url()+' '+r.failure()?.errorText));
  await page.goto('http://127.0.0.1:5173/proto2d-anim.html?closeup=1',{waitUntil:'networkidle2',timeout:40000});
  await new Promise(r=>setTimeout(r,1500));

  const states=[
    {key:'idle',fire:null,wait:300},
    {key:'attack',fire:'attack',wait:180},
    {key:'cast',fire:'cast',wait:320},
    {key:'hurt',fire:'hurt',wait:160},
  ];
  for(const s of states){
    if(s.fire)await page.evaluate(f=>window.__animProbe.fire(f),s.fire);
    await new Promise(r=>setTimeout(r,s.wait));
    report.states[s.key]=await page.evaluate(()=>window.__animProbe.sprite);
    report.states[s.key].state=await page.evaluate(()=>window.__animProbe.state);
    await page.screenshot({path:`${OUT}/${s.key}.png`});
  }
  // Hero swap proof (Garen) at idle
  await page.evaluate(()=>window.__animProbe.hero(2));
  await new Promise(r=>setTimeout(r,400));
  await page.screenshot({path:`${OUT}/garen-idle.png`});
  report.heroSwap=await page.evaluate(()=>window.__animProbe.sprite);

  // Mobile landscape
  await page.setViewport({width:844,height:390});
  await new Promise(r=>setTimeout(r,400));
  await page.screenshot({path:`${OUT}/mobile-landscape.png`});
  report.mobile={scrollW:await page.evaluate(()=>document.documentElement.scrollWidth),vw:844};
}finally{
  await browser.close();
}
console.log(JSON.stringify(report,null,2));
