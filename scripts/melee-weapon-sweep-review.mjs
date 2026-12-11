// Measure current in-game weapon-tip sweeps in local character coordinates.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import crypto from 'node:crypto';

const OUT='shots/ux-review';fs.mkdirSync(OUT,{recursive:true});
const ALL_CASES=[
  {hero:'garen',clip:'2H_Melee_Attack_Chop',sequence:0,duration:.353},
  {hero:'garen',clip:'2H_Melee_Attack_Stab',sequence:1,duration:.353},
  ...['1H_Melee_Attack_Chop','1H_Melee_Attack_Slice_Horizontal','1H_Melee_Attack_Slice_Diagonal','1H_Melee_Attack_Slice','1H_Melee_Attack_Stab'].map(clip=>({hero:'leona',clip,duration:.60})),
];
const CASES=process.env.REVIEW_HERO?ALL_CASES.filter(c=>c.hero===process.env.REVIEW_HERO):ALL_CASES;
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],protocolTimeout:600000});
try{
 const page=await browser.newPage({viewport:{width:900,height:900}});await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
 const out=[];
 for(const c of CASES){
  const row=await page.evaluate(async c=>{
   const g=window.__game;g.debugResetRaid();g.profile.hero=c.hero;g.startRaid();
   const p=g.raid.player;if(p.modelReady)await p.modelReady;g.manual=true;p.pos.set(134,0,134);p.yaw=0;
   for(let i=0;i<4;i++)g.raid.update(1/60,g.input);
   const THREE=await import('three');const {playChampionAttackMotion}=await import('/src/models.js'),ext=p.model.external;
   const node=ext.root.getObjectByName(c.hero==='garen'?'Garen_Demacian_Greatsword':'1H_Sword')||ext.root.getObjectByName(c.hero==='garen'?'2H_Sword':'1H_Sword');
   if(c.sequence!=null)playChampionAttackMotion(p.model,c.hero,c.sequence,c.duration/.84);
   else {const a=ext.castActions[c.clip];if(!a)return {hero:c.hero,clip:c.clip,missing:true,available:Object.keys(ext.castActions).filter(n=>n.startsWith('1H_Melee_Attack_'))};ext.castAction?.stop();a.stop();a.reset();a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=true;a.setEffectiveTimeScale(a.getClip().duration/c.duration);a.setEffectiveWeight(1);a.play();ext.castAction=a;}
   const meshes=[];node?.traverse(o=>{if(o.isMesh&&o.geometry?.attributes?.position)meshes.push(o);});
   const samples=[];const weaponPosition=node?node.getWorldPosition(new THREE.Vector3()).toArray().map(v=>Number(v.toFixed(3))):null;
   for(let frame=0;frame<Math.ceil(c.duration*60);frame++){
    p.model.external.mixer.update(1/60);ext.root.updateMatrixWorld(true);let far=null;
    for(const mesh of meshes){const a=mesh.geometry.attributes.position;for(let i=0;i<a.count;i++){const v=mesh.localToWorld(new THREE.Vector3(a.getX(i),a.getY(i),a.getZ(i)));const dx=v.x-p.pos.x,dz=v.z-p.pos.z,r=Math.hypot(dx,dz);if(!far||r>far.r)far={dx,dz,r};}}
    if(far)samples.push({t:Number(((frame+1)/60).toFixed(3)),angle:Number((Math.atan2(far.dx,far.dz)*180/Math.PI).toFixed(1)),radius:Number(far.r.toFixed(3))});
   }
   const angles=samples.map(s=>s.angle),parentChain=[];for(let p=node;p&&parentChain.length<5;p=p.parent)parentChain.push(p.name||p.type);return {hero:c.hero,clip:c.clip,weaponNode:node?.name||null,parentChain,weaponPosition,meshCount:meshes.length,sampleCount:samples.length,minDeg:angles.length?Math.min(...angles):null,maxDeg:angles.length?Math.max(...angles):null,containsFront:angles.length?Math.min(...angles)<=0&&Math.max(...angles)>=0:null,samples};
  },c);out.push(row);console.log(JSON.stringify({hero:row.hero,clip:row.clip,weaponNode:row.weaponNode,meshCount:row.meshCount,range:[row.minDeg,row.maxDeg],containsFront:row.containsFront,missing:row.missing}));
 }
 const modelFiles=['public/src/models.js','public/src/demacia-heroes.js'];
 const modelVersions=Object.fromEntries(modelFiles.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
 const evidence={generatedAt:new Date().toISOString(),modelVersions,samples:out};
 fs.writeFileSync(`${OUT}/melee-weapon-sweeps.json`,JSON.stringify(evidence,null,2)+'\n');
}finally{await browser.close();}
