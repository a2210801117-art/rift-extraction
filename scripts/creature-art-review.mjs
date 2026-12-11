// Capture the current in-game silhouettes of the non-hero character models.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup/creature-art-review';
const ALL_CASES = [
  ['wolf','暗影狼'], ['wolf_alpha','暗影狼首领'], ['bird','锋喙鸟'], ['frog','魔沼蛙'],
  ['stone','石甲虫'], ['golem_blue','苍蓝雕纹魔像'], ['golem_red','熔渣巨像'],
  ['crab','河道蟹'], ['minion','虚空小兵'], ['dragon','元素亚龙'], ['baron','纳什男爵'],
];
const CASES=process.env.REVIEW_ONLY?ALL_CASES.filter(([id])=>id===process.env.REVIEW_ONLY):ALL_CASES;
const REVIEW_ANGLE=Number(process.env.REVIEW_ANGLE||0);
fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({
  executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  protocolTimeout:600000,
});

try {
  const page=await browser.newPage({viewport:{width:1100,height:800}});
  await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
  const rows=[];
  for(const [id,label] of CASES){
    const stats=await page.evaluate(async(id,angleDeg)=>{
      const g=window.__game;g.debugResetRaid();g.profile.hero='teemo';g.startRaid();
      const raid=g.raid;g.manual=true;g.input.keys.clear();g.input.pressed.clear();
      const p=raid.player;p.pos.set(40,0,40);p.yaw=0;
      for(const old of raid.enemies){old.alive=false;old.group.visible=false;}
      document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));
      const {Enemy}=await import('/src/enemies.js');const {ENEMIES}=await import('/src/data.js');
      const enemy=new Enemy(raid,id,137.2,134,{def:ENEMIES[id]});raid.enemies.push(enemy);
      if(enemy.modelReady)await enemy.modelReady;
      enemy.yaw=0;
      for(let i=0;i<72;i++)raid.update(1/60,g.input);
      // Keep the study subject visible after the real fog-of-war update pass.
      enemy.group.visible=true;
      const h=enemy.height||2;
      const distance=Math.max(3.4,h*1.15);
      const angle=angleDeg*Math.PI/180;
      raid.camera.position.set(137.2+Math.sin(angle)*distance,h*.58,134+Math.cos(angle)*distance);raid.camera.lookAt(137.2,h*.48,134);
      return {id,height:Number(h.toFixed(2)),distance:Number(distance.toFixed(2)),reviewAngle:angleDeg,enemyPos:enemy.group.position.toArray(),enemyVisible:enemy.group.visible,camera:{pos:raid.camera.position.toArray(),target:raid.camera.getWorldDirection(new (await import('three')).Vector3()).toArray()},hasRig:!!enemy.model.external?.root,animations:Object.keys(enemy.model.external?.actions||{})};
    },id,REVIEW_ANGLE);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const file=`${OUT}/${id}${REVIEW_ANGLE?`_angle_${REVIEW_ANGLE}`:''}.png`;
    await page.$('canvas').then(el=>el.screenshot({path:file}));
    rows.push({...stats,label,file});console.log(JSON.stringify(stats));
  }
  fs.writeFileSync(`${OUT}/review.json`,JSON.stringify(rows,null,2)+'\n');
} finally { await browser.close(); }
