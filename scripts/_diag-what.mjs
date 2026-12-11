import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5226;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,120));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1400));
async function shot(name, code){
  await page.evaluate(new Function(code));
  await new Promise(r=>setTimeout(r,800));
  await page.screenshot({path:`shots/engine-parity/w-${name}.png`});
  console.log('shot', name);
}
await shot('no-rock', `const s=window.__arenaWorld.renderer.scene;for(const m of s.meshes){if(m.name.startsWith('rock-'))m.setEnabled(false);}`);
await shot('no-bush', `const s=window.__arenaWorld.renderer.scene;for(const m of s.meshes){m.setEnabled(true);if(m.name.startsWith('bush-'))m.setEnabled(false);}`);
await shot('no-crown', `const s=window.__arenaWorld.renderer.scene;for(const m of s.meshes){m.setEnabled(true);if(m.name.startsWith('crown-'))m.setEnabled(false);}`);
await browser.close(); if(server)server.kill();
