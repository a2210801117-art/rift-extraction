// Capture current readable hit reactions and downed pose from the live model.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT='shots/heroes-game/closeup/hit-down-review';fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],protocolTimeout:600000});
try{
 const page=await browser.newPage({viewport:{width:900,height:900}});await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
 await page.evaluate(()=>{const g=window.__game;g.debugResetRaid();g.profile.hero='garen';g.startRaid();});
 await page.evaluate(async()=>{const g=window.__game,p=g.raid.player;if(p.modelReady)await p.modelReady;g.manual=true;p.pos.set(134,0,134);p.yaw=Math.PI;for(let i=0;i<4;i++)g.raid.update(1/60,g.input);document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#tutorial,#tutorialToast,#raidTutorial,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));const c=g.raid.camera;c.position.set(134,2.2,128.8);c.lookAt(134,1.5,134);});
 const records=[];
 for(const name of ['idle','light-hit','heavy-hit','downed']){
  const state=await page.evaluate(async(name)=>{
   const {triggerChampionHitReact,setChampionDowned,updateChampionAnimation}=await import('/src/models.js');const m=window.__game.raid.player.model,ext=m.external;
   const step=n=>{for(let i=0;i<n;i++)updateChampionAnimation(m,1/60,false,false,0);};
   if(name==='idle'){setChampionDowned(m,false);step(8);}
   if(name==='light-hit'){setChampionDowned(m,false);step(28);triggerChampionHitReact(m,false,1);step(5);}
   if(name==='heavy-hit'){setChampionDowned(m,false);step(28);triggerChampionHitReact(m,true,-1);step(7);}
   if(name==='downed'){setChampionDowned(m,true);step(80);}
   const pose=Object.fromEntries(['spine','chest','head'].map(n=>{const b=ext.root.getObjectByName(n);return[n,b?{x:+b.rotation.x.toFixed(3),y:+b.rotation.y.toFixed(3),z:+b.rotation.z.toFixed(3)}:null];}));
   return {name,downedPose:m.downedPose,hitReact:m.hitReact?{t:+m.hitReact.t.toFixed(3),duration:m.hitReact.duration,strength:m.hitReact.strength,side:m.hitReact.side}:null,clip:ext.current?.getClip?.().name||null,clipTime:+(ext.current?.time||0).toFixed(3),pose};
  },name);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const file=`${OUT}/${name}.png`;await page.screenshot({path:file,clip:{x:150,y:100,width:600,height:640}});records.push({...state,file});
 }
 const report={hero:'garen',states:records};fs.writeFileSync(`${OUT}/review.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();}
