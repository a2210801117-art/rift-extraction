// Compare elite enemy champions with their matching player hero model.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/heroes-game/closeup/enemy-champion-review';
const CASES = [
  ['void_archer','ashe'],['void_mage','lux'],['void_assassin','pyke'],['void_knight','garen'],
];
fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({
  executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  protocolTimeout:600000,
});

try{
  const page=await browser.newPage({viewport:{width:900,height:900}});
  await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
  const rows=[];
  for(const [enemyType,hero] of CASES){
    await page.evaluate(id=>{const g=window.__game;g.debugResetRaid();g.profile.hero=id;g.startRaid();},hero);
    await page.evaluate(async()=>{const ready=window.__game?.raid?.player?.modelReady;if(ready)await ready;});
    const stats=await page.evaluate(async(type,id)=>{
      const g=window.__game,raid=g.raid,p=raid.player;
      g.manual=true;g.input.keys.clear();g.input.pressed.clear();
      p.pos.set(134,0,134);p.yaw=0;
      for(const old of raid.enemies){old.alive=false;old.group.visible=false;}
      document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));
      const {Enemy}=await import('/src/enemies.js');
      const {ENEMIES}=await import('/src/data.js');
      const enemy=new Enemy(raid,type,137.2,134,{def:ENEMIES[type]});
      raid.enemies.push(enemy);
      if(enemy.modelReady)await enemy.modelReady;
      enemy.yaw=0;
      for(let i=0;i<4;i++)raid.update(1/60,g.input);
      const yaw=p.yaw;
      raid.camera.position.set(135.8,2.7,126.8);
      raid.camera.lookAt(135.8,1.2,134);
      return {enemyType:type,hero:id,enemyHeight:Number(enemy.height.toFixed(2)),playerHeight:Number(p.model.height.toFixed(2)),enemyScale:enemy.group.scale.toArray().map(v=>Number(v.toFixed(3))),playerScale:p.model.group.scale.toArray().map(v=>Number(v.toFixed(3)))};
    },enemyType,hero);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const file=`${OUT}/${enemyType}.png`;
    await page.screenshot({path:file,clip:{x:150,y:100,width:600,height:640}});
    rows.push({...stats,file});console.log(JSON.stringify(stats));
  }
  fs.writeFileSync(`${OUT}/review.json`,JSON.stringify(rows,null,2)+'\n');
}finally{await browser.close();}
