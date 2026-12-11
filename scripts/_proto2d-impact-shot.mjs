// Capture DNF-style hit feedback chain and prove hitstop window exists.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT='shots/proto2d-impact';
fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={errors:[],normal:{},crit:{}};
try{
  const page=await browser.newPage();
  await page.setViewport({width:1280,height:720});
  page.on('pageerror',e=>report.errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')report.errors.push('console:'+m.text());});
  page.on('requestfailed',r=>report.errors.push('fail:'+r.url()+' '+r.failure()?.errorText));
  await page.goto('http://127.0.0.1:5173/proto2d-impact.html?closeup=1',{waitUntil:'networkidle2',timeout:40000});
  await new Promise(r=>setTimeout(r,1200));

  async function capture(tier){
    await page.evaluate(()=>window.__impactProbe.resetHistory());
    await page.evaluate(t=>window.__impactProbe.fire(t),tier);
    // sample at hitstop window (~40ms) and knockback (~260ms)
    await new Promise(r=>setTimeout(r,45));
    const during=await page.evaluate(()=>window.__impactProbe.state);
    await page.screenshot({path:`${OUT}/${tier}-hitstop.png`});
    await new Promise(r=>setTimeout(r,230));
    const after=await page.evaluate(()=>window.__impactProbe.state);
    await page.screenshot({path:`${OUT}/${tier}-knockback.png`});
    const hist=await page.evaluate(()=>window.__impactProbe.history);
    // count frames where game time froze while real time advanced
    let frozenFrames=0,maxGap=0;
    for(let i=1;i<hist.length;i++){
      const dr=hist[i].r-hist[i-1].r, dg=hist[i].g-hist[i-1].g;
      if(dr>0&&dg<0.0005){frozenFrames++;maxGap=Math.max(maxGap,dr);}
    }
    return {during,after,frozenFrames,maxGapMs:Math.round(maxGap*1000),sample:[hist[0],hist[1],hist[2],hist[3],hist[4]].filter(Boolean)};
  }

  report.normal=await capture('normal');
  await new Promise(r=>setTimeout(r,700));
  report.crit=await capture('crit');

  await page.setViewport({width:844,height:390});
  await new Promise(r=>setTimeout(r,300));
  await page.evaluate(()=>window.__impactProbe.fire('crit'));
  await new Promise(r=>setTimeout(r,55));
  await page.screenshot({path:`${OUT}/mobile-landscape.png`});
  report.mobile={scrollW:await page.evaluate(()=>document.documentElement.scrollWidth),vw:844};
}finally{await browser.close();}
console.log(JSON.stringify(report,null,2));
