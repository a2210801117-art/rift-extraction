import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5228;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,120));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1200));
const lights=await page.evaluate(()=>{
  const s=window.__arenaWorld.renderer.scene;
  return s.lights.map(l=>({name:l.name, cls:l.getClassName(), intensity:l.intensity,
    diffuse:[+l.diffuse.r.toFixed(2),+l.diffuse.g.toFixed(2),+l.diffuse.b.toFixed(2)]}));
});
console.log('lights', JSON.stringify(lights));
// 采样岩石区域像素 + 强制关光照对比
async function shot(name, code){
  await page.evaluate(new Function(code));
  await new Promise(r=>setTimeout(r,700));
  await page.screenshot({path:`shots/engine-parity/l-${name}.png`});
  const c=await page.evaluate(()=>{
    const cv=window.__arenaWorld.renderer.engine.getRenderingCanvas();
    const gl=cv.getContext('webgl2')||cv.getContext('webgl');
    const px=new Uint8Array(4);
    // 采样点：画面中部偏左的岩壁区（约 x=30%, y=72%）
    const w=cv.width,h=cv.height;
    const x=Math.floor(w*0.30), y=Math.floor(h*0.72);
    gl.readPixels(x, h-y, 1,1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return Array.from(px);
  });
  console.log(name, 'pixel', JSON.stringify(c));
}
await shot('normal', `1;`);
await shot('unlit', `
  const s=window.__arenaWorld.renderer.scene;
  for(const m of s.meshes){ if(m.name.startsWith('rock-')&&m.material){ m.material.disableLighting=true; m.material.emissiveColor=m.material.diffuseColor.clone(); m.material.diffuseColor.set(0,0,0);} }
`);
await browser.close(); if(server)server.kill();
