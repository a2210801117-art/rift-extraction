import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5225;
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
  const rocks=s.meshes.filter(m=>m.name.startsWith('rock-'));
  const bushes=s.meshes.filter(m=>m.name.startsWith('bush-'));
  return {
    rocks: rocks.map(m=>({name:m.name, cls:m.getClassName?.(), thin:m.thinInstanceCount||0, on:m.isEnabled()&&m.isVisible,
      verts:m.getTotalVertices?.()||0, mat:m.material?m.material.name:null,
      diffuse:m.material&&m.material.diffuseColor?[+m.material.diffuseColor.r.toFixed(2),+m.material.diffuseColor.g.toFixed(2),+m.material.diffuseColor.b.toFixed(2)]:null,
      hasTex:!!(m.material&&m.material.diffuseTexture)})),
    bushes: bushes.map(m=>({name:m.name, cls:m.getClassName?.(), thin:m.thinInstanceCount||0, verts:m.getTotalVertices?.()||0, mat:m.material?m.material.name:null,
      diffuse:m.material&&m.material.diffuseColor?[+m.material.diffuseColor.r.toFixed(2),+m.material.diffuseColor.g.toFixed(2),+m.material.diffuseColor.b.toFixed(2)]:null})),
    treeMats: s.meshes.filter(m=>m.name.startsWith('crown-')).map(m=>({name:m.name,cls:m.getClassName?.(),thin:m.thinInstanceCount||0,diffuse:m.material&&m.material.diffuseColor?[+m.material.diffuseColor.r.toFixed(2),+m.material.diffuseColor.g.toFixed(2),+m.material.diffuseColor.b.toFixed(2)]:null})),
  };
});
console.log(JSON.stringify(out,null,2));
console.log('errors', errs.length, errs.slice(0,3));
await browser.close(); if(server)server.kill();
