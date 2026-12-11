// Capture the actual release pose of every supported hero skill in the live
// Three.js roster. This is a visual review utility, not a gameplay test.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const heroes=['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
const slots=['q','w','e','r'];
const reviewUrl=process.env.REVIEW_URL||'http://127.0.0.1:5187';
const out=process.env.REVIEW_OUT||'shots/heroes-game/closeup/skill-motion-audit';
fs.mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
try{
  const page=await browser.newPage();
  await page.setViewport({width:960,height:720,deviceScaleFactor:1});
  for(const hero of heroes){
    await page.goto(`${reviewUrl}/?audio=0`,{waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
    await page.evaluate(id=>{const g=window.__game;g.debugResetRaid();g.profile.hero=id;g.startRaid();},hero);
    await page.waitForFunction(()=>!!window.__game?.raid?.player?.modelReady,{timeout:30000});
    await page.evaluate(async()=>{const p=window.__game.raid.player;if(p.modelReady)await p.modelReady;});
    for(const key of slots){
      const info=await page.evaluate(async(heroId,slot)=>{
        const g=window.__game,r=g.raid,p=r.player;
        const {skillMotion}=await import('/src/skill-motion.js');
        const {playChampionSkillMotion}=await import('/src/models.js');
        const motion=skillMotion(heroId,slot);
        const ext=p.model.external;
        const fullBody=/^Dodge_|^PickUp$/.test(motion.clip)||(heroId==='garen'&&(slot==='r'||slot==='e'));
        const collection=fullBody?ext?.fullBodyActions:ext?.castActions;
        const available=!!collection?.[motion.clip];
        playChampionSkillMotion(p.model,heroId,slot,`${heroId}-${slot}`,motion);
        g.manual=true;
        g.input.keys.clear();g.input.pressed.clear();
        for(let i=0;i<Math.max(1,Math.round(motion.release*60));i++)r.update(1/60,g.input);
        const action=p.model.external?.castAction;
        const bones=Object.fromEntries(['upperarmr','lowerarmr','upperarml','lowerarml','chest','spine','hips'].map(name=>{const b=ext?.root?.getObjectByName(name);return[name,b?{x:+b.rotation.x.toFixed(2),y:+b.rotation.y.toFixed(2),z:+b.rotation.z.toFixed(2)}:null];}));
        document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,#promptText,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));
        for(const enemy of r.enemies)if(enemy.group)enemy.group.visible=false;
        const target=p.model.group.position;
        r.camera.fov=38;r.camera.aspect=960/720;r.camera.updateProjectionMatrix();
        r.camera.position.set(target.x+2.8,target.y+2.25,target.z+3.8);
        r.camera.lookAt(target.x,target.y+1.05,target.z);
        g.renderer.render(r.scene,r.camera);
        return {hero:heroId,key:slot,clip:motion.clip,gesture:motion.gesture,release:motion.release,duration:motion.duration,actionAvailable:available,action:action?{name:action.getClip().name,time:+action.time.toFixed(3),weight:+action.getEffectiveWeight().toFixed(3)}:null,bones,bodyVisible:[...ext.root.children].some(n=>n.visible&&n.isMesh)||[...ext.root.children].some(n=>n.visible&&n.children?.some(c=>c.isMesh))};
      },hero,key);
      const file=`${out}/${hero}-${key}-release.png`;
      await page.screenshot({path:file});
      results.push({...info,file});
      await page.evaluate(()=>{const ext=window.__game.raid.player.model.external;if(ext?.castAction){ext.castAction.stop();ext.castAction=null;}ext.castRemaining=0;ext.castRecoveryRemaining=0;ext.current?.setEffectiveWeight(1);});
    }
  }
}finally{await browser.close();}
const report={reviewUrl,createdAt:new Date().toISOString(),total:results.length,missingSourceClips:results.filter(x=>!x.actionAvailable),results};
fs.writeFileSync(`${out}/report.json`,JSON.stringify(report,null,2));
console.log(JSON.stringify({reviewUrl,out,total:report.total,missingSourceClips:report.missingSourceClips.map(({hero,key,clip})=>({hero,key,clip}))}));
