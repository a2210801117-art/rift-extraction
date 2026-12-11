import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5229;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,120));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});

async function stats(b64, label){
  const s = await page.evaluate(async (b)=>{
    const img=new Image(); img.src='data:image/png;base64,'+b; await img.decode();
    const cv=document.createElement('canvas'); cv.width=img.width; cv.height=img.height;
    const ctx=cv.getContext('2d',{willReadFrequently:true}); ctx.drawImage(img,0,0);
    // 只统计画面中部 60% 区域，避开 HUD
    const x0=Math.floor(cv.width*0.18), y0=Math.floor(cv.height*0.12);
    const w=Math.floor(cv.width*0.64), h=Math.floor(cv.height*0.66);
    const d=ctx.getImageData(x0,y0,w,h).data;
    let sum=0,n=0,dark=0,bright=0;
    for(let i=0;i<d.length;i+=4){const l=d[i]*0.2126+d[i+1]*0.7152+d[i+2]*0.0722;sum+=l;n++;if(l<14)dark++;if(l>170)bright++;}
    return {avg:+(sum/n).toFixed(1), dark:+(dark/n*100).toFixed(1), bright:+(bright/n*100).toFixed(1)};
  }, b64);
  console.log(label.padEnd(26), 'avg='+String(s.avg).padStart(6), 'dark%='+String(s.dark).padStart(5), 'bright%='+String(s.bright).padStart(5));
  return s;
}

// Babylon 世界
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1500));
const b1 = (await page.screenshot({encoding:'base64'}));
await stats(b1, 'babylon world');

// Three 主入口（对局内）
await page.goto(`http://127.0.0.1:${PORT}/?seed=20261205`,{waitUntil:'networkidle0',timeout:90000});
await page.waitForSelector('#lobby:not(.hidden)',{timeout:60000});
await page.evaluate(async ()=>{
  const g=window.__game; g.startRaid({seed:20261205});
  await new Promise(r=>setTimeout(r,1200));
  const raid=g.raid; g.manual=true;
  raid.camera.position.set(0,112,142);
  raid.camera.lookAt(0,0,0);
  raid.camera.updateProjectionMatrix();
  for(const el of document.querySelectorAll('#hud, #topbar, #minimap, .hud, #lobby, .box')) el.style.display='none';
  g.renderer.render(raid.scene, raid.camera);
});
await new Promise(r=>setTimeout(r,900));
const t1 = (await page.screenshot({encoding:'base64'}));
await stats(t1, 'three raid');

await browser.close(); if(server)server.kill();
