import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5240;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,150));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1400));
const names=await page.evaluate(()=>{
  const s=window.__arenaWorld.renderer.scene;
  const g={};
  for(const m of s.meshes){const k=m.name.replace(/-\d+$/,'');g[k]=(g[k]||0)+1;}
  return g;
});
console.log('mesh groups', JSON.stringify(names));
async function shot(tag, code){
  await page.evaluate(new Function(code));
  await new Promise(r=>setTimeout(r,700));
  await page.screenshot({path:`shots/engine-parity/d2-${tag}.png`});
}
await shot('base','1;');
await shot('no-rock',`const s=window.__arenaWorld.renderer.scene;for(const m of s.meshes){m.setEnabled(!m.name.startsWith('rock-'));}`);
await shot('only-rock',`const s=window.__arenaWorld.renderer.scene;for(const m of s.meshes){m.setEnabled(m.name.startsWith('rock-'));}`);
await browser.close(); if(server)server.kill();
