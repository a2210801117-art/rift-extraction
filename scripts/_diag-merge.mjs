import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5223;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,120));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});
const errs=[];page.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))});
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1200));
const out=await page.evaluate(()=>{
  const s=window.__arenaWorld.renderer.scene;
  const rows=s.meshes.map(m=>{
    const bb=m.getBoundingInfo().boundingBox;
    return {name:m.name, verts:m.getTotalVertices?.()||0, thin:m.thinInstanceCount||0,
      on:m.isEnabled()&&m.isVisible, mat:m.material?.name||null,
      size:[+(bb.extendSize.x*2).toFixed(1),+(bb.extendSize.y*2).toFixed(1),+(bb.extendSize.z*2).toFixed(1)]};
  });
  const pyl=[...s.meshes.filter(m=>m.name.startsWith('pylon'))];
  const cry=[...s.meshes.filter(m=>m.name.startsWith('crystal')||m.name.startsWith('cry-'))];
  return {
    total:s.meshes.length, active:s.getActiveMeshes().length,
    pylon: pyl.map(m=>({name:m.name, verts:m.getTotalVertices(), mat:m.material?.name, size:[+(m.getBoundingInfo().boundingBox.extendSize.x*2).toFixed(1),+(m.getBoundingInfo().boundingBox.extendSize.y*2).toFixed(1),+(m.getBoundingInfo().boundingBox.extendSize.z*2).toFixed(1)]})),
    crystal: cry.map(m=>({name:m.name, verts:m.getTotalVertices(), mat:m.material?.name})),
    topByVerts: rows.sort((a,b)=>b.verts-a.verts).slice(0,10),
  };
});
console.log(JSON.stringify(out,null,2));
console.log('errors', errs.length, errs.slice(0,4));
await browser.close(); if(server)server.kill();
