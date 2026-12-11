import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const PORT=5227;
const isOpen=()=>new Promise(res=>{const s=net.connect(PORT,'127.0.0.1');s.on('connect',()=>{s.end();res(true)});s.on('error',()=>res(false))});
let server=null;
if(!(await isOpen())){server=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(PORT)},stdio:'ignore'});for(let i=0;i<60&&!(await isOpen());i++)await new Promise(r=>setTimeout(r,120));}
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:null});
const page=await browser.newPage();
await page.setViewport({width:960,height:540});
await page.goto(`http://127.0.0.1:${PORT}/arena-world-babylon.html?cam=0,112,142,0,0,0&seed=20261205&quality=low`,{waitUntil:'domcontentloaded',timeout:90000});
await page.waitForFunction(()=>document.body.dataset.ready==='1',{timeout:90000});
await new Promise(r=>setTimeout(r,1400));

const probe = await page.evaluate(()=>{
  const s=window.__arenaWorld.renderer.scene;
  const m=s.getMeshByName('rock-0');
  const mat=m.material;
  // 读贴图实际像素
  const tex=mat.diffuseTexture;
  let px=null;
  try{
    const ctx=tex.getContext();
    const d=ctx.getImageData(0,0,4,4).data;
    px=Array.from(d).slice(0,16);
  }catch(e){px='err:'+e.message;}
  return {
    matName:mat.name, diffuse:[mat.diffuseColor.r,mat.diffuseColor.g,mat.diffuseColor.b],
    emissive:[mat.emissiveColor.r,mat.emissiveColor.g,mat.emissiveColor.b],
    ambient:[mat.ambientColor.r,mat.ambientColor.g,mat.ambientColor.b],
    specular:[mat.specularColor.r,mat.specularColor.g,mat.specularColor.b],
    disableLighting:mat.disableLighting, alpha:mat.alpha,
    texSize:tex.getSize(), texGamma:tex.gammaSpace,
    useVertexColor:mat.useVertexColor, meshUseVertexColors:m.useVertexColors,
    hasColorBuf: !!m._thinInstanceDataStorage?.instancesData?.color,
    alphaMode: mat.alphaMode,
    defines: (mat._materialDefines ? Object.keys(mat._materialDefines).filter(k=>mat._materialDefines[k]===true && (k.includes('VERTEX')||k.includes('COLOR'))).slice(0,10) : (mat._defines? Object.keys(mat._defines).filter(k=>String(mat._defines[k])!=='false' && (k.includes('VERTEX')||k.includes('COLOR'))).slice(0,10) : 'none')),
    instCount: m.thinInstanceCount,
  };
});
console.log(JSON.stringify(probe,null,2));
await browser.close(); if(server)server.kill();
