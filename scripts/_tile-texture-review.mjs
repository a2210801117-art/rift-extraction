import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const base=process.env.REVIEW_URL||'http://127.0.0.1:5174';
const out='shots/proto2d/ground-tile-repeat-3x3.png';
fs.mkdirSync('shots/proto2d',{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage();
await page.setViewport({width:1152,height:1152,deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.goto(`${base}/proto2d.html`,{waitUntil:'networkidle2',timeout:30000});
const metrics=await page.evaluate(async()=>{
  const img=new Image();img.src='./assets/ai-generated/tiles/iso-ground-base-1254.png';await img.decode();
  const sample=384,c=document.createElement('canvas');c.width=c.height=sample*3;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#101b2c';ctx.fillRect(0,0,c.width,c.height);
  for(let y=0;y<3;y++)for(let x=0;x<3;x++)ctx.drawImage(img,x*sample,y*sample,sample,sample);
  const src=document.createElement('canvas');src.width=img.naturalWidth;src.height=img.naturalHeight;
  const sctx=src.getContext('2d',{willReadFrequently:true});sctx.drawImage(img,0,0);
  const {data,width,height}=sctx.getImageData(0,0,src.width,src.height);
  const diff=(axis)=>{let total=0,n=0;for(let p=0;p<(axis==='x'?height:width);p++)for(let ch=0;ch<3;ch++){
    const i0=axis==='x'?(p*width)*4+ch:(p)*4+ch;
    const i1=axis==='x'?(p*width+width-1)*4+ch:((height-1)*width+p)*4+ch;
    total+=Math.abs(data[i0]-data[i1]);n++;
  }return +(total/n).toFixed(2);};
  document.body.innerHTML='';document.body.style.cssText='margin:0;background:#070d19;display:grid;place-items:center;overflow:hidden';
  c.id='tile-repeat';c.style.cssText='width:100vw;height:100vw;max-width:100vh;max-height:100vh;image-rendering:auto';document.body.appendChild(c);
  return{sourceWidth:img.naturalWidth,sourceHeight:img.naturalHeight,repeatSample:sample,edgeMeanAbsDiffRGB:{horizontal:diff('x'),vertical:diff('y')}};
});
await page.screenshot({path:out});
console.log(JSON.stringify({...metrics,errors,screenshot:out},null,2));
await browser.close();
