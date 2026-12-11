// Runtime visual check for the generated cyberpunk ground texture in the live Three.js world.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const url=process.env.REVIEW_URL||'http://127.0.0.1:5187';
const out=process.env.REVIEW_OUT||'shots/heroes-game/closeup/ground-material-review';
const overlayMode=process.argv[2]||'normal';
fs.mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();await page.setViewport({width:1280,height:720,deviceScaleFactor:1});
 await page.goto(`${url}/?audio=0`,{waitUntil:'domcontentloaded',timeout:30000});await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
 await page.evaluate(()=>{const g=window.__game;g.debugResetRaid();g.startRaid();g.manual=true;});
 await page.waitForFunction(()=>!!window.__game?.raid?.player?.modelReady,{timeout:30000});
 const data=await page.evaluate(async(mode)=>{const g=window.__game,r=g.raid,p=r.player;if(p.modelReady)await p.modelReady;for(let i=0;i<3;i++)r.update(1/60,g.input);document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,#promptText,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));let overlay=null;r.scene.traverse(o=>{if(o.name==='AI_Cyberpunk_Ground_Material_Overlay'){if(mode==='force'){o.material.alphaMap=null;o.material.opacity=1;o.material.transparent=false;o.material.blending=1;o.material.depthTest=false;}else if(mode==='opacity'){o.material.opacity=.75;o.material.transparent=true;o.material.blending=1;}overlay={visible:o.visible,opacity:o.material.opacity,blending:o.material.blending,textureLoaded:!!o.material.map?.image?.width,textureWidth:o.material.map?.image?.width,repeat:o.material.map?.repeat?.toArray(),maskWidth:o.material.alphaMap?.image?.width};}});g.renderer.render(r.scene,r.camera);return{overlay,player:[p.pos.x,p.pos.y,p.pos.z]};},overlayMode);
 await page.screenshot({path:`${out}/ground-ai-overlay-runtime.png`});console.log(JSON.stringify({url,out,...data}));
}finally{await browser.close();}
