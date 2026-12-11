// Capture the real Q/W/E/R cast flow for all playable champions.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const heroes=['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
const slots=['q','w','e','r'];
const out='shots/heroes-game/closeup/skill-vfx-matrix';
fs.mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],protocolTimeout:600000});
try{
  const page=await browser.newPage({viewport:{width:960,height:720}});
  await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
  const results=[];
  for(const hero of heroes){
    await page.evaluate(id=>{const g=window.__game;g.debugResetRaid();g.profile.hero=id;g.startRaid();},hero);
    await page.evaluate(async()=>{const p=window.__game.raid.player;if(p.modelReady)await p.modelReady;});
    for(const slot of slots){
      const result=await page.evaluate(async(heroId,key)=>{
        const {castSkill}=await import('/src/skills.js');
        const {skillMotion}=await import('/src/skill-motion.js');
        const g=window.__game,r=g.raid,p=r.player;
        g.manual=true;g.input.keys.clear();g.input.pressed.clear();p.pos.set(40,0,40);p.yaw=0;p.level=10;p.mp=p.maxMp;
        p.cd.q=p.cd.w=p.cd.e=p.cd.r=0;
        const castY=Math.max(.6,(p.model.height||2)*.66);p.muzzleWorld.set(p.pos.x,castY,p.pos.z+.62);
        for(const e of r.enemies){e.alive=false;e.group.visible=false;}
        const target=r.enemies.find(e=>!e.def?.structure);
        if(target){
          const x=p.pos.x+Math.sin(p.yaw)*10,z=p.pos.z+Math.cos(p.yaw)*10;
          target.alive=true;target.hp=target.maxHp;target.dying=0;target.stun=4;
          target.pos.set(x,0,z);target.group.position.set(x,0,z);target.group.visible=true;target.update=()=>{};
        }
        document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));
        r.fx.clear();
        const motion=skillMotion(heroId,key);
        return {castResult:castSkill(r,p,key),motion};
      },hero,slot);
      // Capture shortly after the skill's authored release frame. Fixed slot
      // delays photographed some skills before release and ultimates after FX
      // had faded, so use each hero's actual motion profile.
      const steps=Math.max(1,Math.round((result.motion.release+.28)*60));
      const state=await page.evaluate(count=>{const g=window.__game,r=g.raid,p=r.player;for(let i=0;i<count;i++)r.update(1/60,g.input);const sprites=r.fx.effects.filter(e=>e.mesh?.material?.map).map(e=>({loaded:e.mesh.material.map.image?.complete,opacity:e.mesh.material.opacity,position:e.mesh.position.toArray()}));const targets=r.enemies.filter(e=>e.alive).map(e=>({name:e.name,hp:e.hp,maxHp:e.maxHp,pos:e.pos.toArray()}));return{effectCount:r.fx.effects.length,spriteCount:sprites.length,sprites,attackPose:p.model.attackPose,targets};},steps);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const file=`${out}/${hero}-${slot}.png`;
      await page.$('canvas').then(c=>c.screenshot({path:file}));
      results.push({hero,slot,file,castResult:result.castResult,motion:result.motion,...state});
      console.log(JSON.stringify(results.at(-1)));
    }
  }
  fs.writeFileSync(`${out}/matrix.json`,JSON.stringify(results,null,2));
}finally{await browser.close();}
