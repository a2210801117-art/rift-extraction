// Visual smoke review for one authored hero/slot VFX pair in the live game.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const hero=process.argv[2]||'teemo',key=(process.argv[3]||'r').toLowerCase();
const phase=process.argv[4]||'release';
const mobile=process.argv[5]==='mobile';
const turnDuringWindup=process.argv[5]==='turn'||process.argv[6]==='turn';
const reviewUrl=process.env.REVIEW_URL||'http://127.0.0.1:5173';
const generatedSequencePath=hero==='leona'&&key==='r'?'/assets/ai-generated/vfx/leona-r-solar-flare-4x4.png':hero==='garen'&&key==='r'?'/assets/ai-generated/vfx/garen-r-solar-execution-4x4.png':hero==='teemo'&&key==='r'?'/assets/ai-generated/vfx/teemo-r-poison-mushroom-impact-4x4.png':hero==='ahri'&&key==='q'?'/assets/ai-generated/vfx/ahri-q-spirit-orb-impact-4x4.png':hero==='annie'&&key==='r'?'/assets/ai-generated/vfx/annie-r-summon-4x4.png':hero==='lux'&&key==='e'?'/assets/ai-generated/vfx/lux-e-prism-4x4.png':hero==='lux'&&key==='r'?'/assets/ai-generated/vfx/lux-r-beam-4x4.png':hero==='jinx'&&key==='r'?'/assets/ai-generated/vfx/jinx-r-rocket-impact-4x4.png':null;
if(!['q','w','e','r','attack'].includes(key))throw new Error('slot must be q/w/e/r/attack');
if(!['anticipation','windup','cast-release','release','impact','impact-middle','loop-before','loop-after','motion-end-before','motion-end-after','sequence-sweep'].includes(phase))throw new Error('unknown review phase');
const out=process.env.REVIEW_OUT||'shots/heroes-game/closeup/skill-vfx-review';fs.mkdirSync(out,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage();
  await page.setViewport({width:mobile?844:960,height:mobile?390:720,deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  const assetRequests=[];page.on('response',r=>{if(r.url().includes('leona-r-solar-flare-4x4')||r.url().includes('garen-r-solar-execution-4x4')||r.url().includes('teemo-r-poison-mushroom-impact-4x4')||r.url().includes('ahri-q-spirit-orb-impact-4x4')||r.url().includes('annie-r-summon-4x4')||r.url().includes('lux-e-prism-4x4')||r.url().includes('lux-r-beam-4x4')||r.url().includes('jinx-r-rocket-impact-4x4'))assetRequests.push({url:r.url(),status:r.status()});});page.on('requestfailed',r=>{if(r.url().includes('leona-r-solar-flare-4x4')||r.url().includes('garen-r-solar-execution-4x4')||r.url().includes('teemo-r-poison-mushroom-impact-4x4')||r.url().includes('ahri-q-spirit-orb-impact-4x4')||r.url().includes('annie-r-summon-4x4')||r.url().includes('lux-e-prism-4x4')||r.url().includes('lux-r-beam-4x4')||r.url().includes('jinx-r-rocket-impact-4x4'))assetRequests.push({url:r.url(),failed:r.failure()?.errorText});});
  await page.goto(`${reviewUrl}/?audio=0`,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForSelector('#lobby:not(.hidden)',{timeout:30000});
  if(generatedSequencePath)await page.evaluate(async id=>{const {preloadHeroSkillSequences}=await import('/src/fx.js');await preloadHeroSkillSequences(id);},hero);
  if(generatedSequencePath)await page.waitForFunction(path=>!!window.__gameVfxSequenceTextures?.get(path)?.texture,{timeout:10000},generatedSequencePath);
  await page.evaluate(id=>{const g=window.__game;g.debugResetRaid();g.profile.hero=id;g.startRaid();},hero);
  const castResult=await page.evaluate(async(heroId,slot,turnAim)=>{
    const {castSkill}=await import('/src/skills.js');
    const {skillMotion}=await import('/src/skill-motion.js');
    const {playChampionAttackMotion}=await import('/src/models.js');
    const g=window.__game,r=g.raid,p=r.player;
    if(p.modelReady)await p.modelReady;
    const reviewAssets=['circle_01','magic_01','magic_03','muzzle_02','slash_01','slash_03','smoke_03','spark_02','twirl_01'].map(name=>`/assets/vfx-kenney/${name}.png`);
    if(heroId==='annie'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/annie-r-summon-4x4.png');
    if(heroId==='ahri'&&slot==='q')reviewAssets.push('/assets/ai-generated/vfx/ahri-q-spirit-orb-impact-4x4.png');
    if(heroId==='teemo'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/teemo-r-poison-mushroom-impact-4x4.png');
    if(heroId==='garen'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/garen-r-solar-execution-4x4.png');
    if(heroId==='leona'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/leona-r-solar-flare-4x4.png');
    if(heroId==='lux'&&slot==='e')reviewAssets.push('/assets/ai-generated/vfx/lux-e-prism-4x4.png');
    if(heroId==='lux'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/lux-r-beam-4x4.png');
    if(heroId==='jinx'&&slot==='r')reviewAssets.push('/assets/ai-generated/vfx/jinx-r-rocket-impact-4x4.png');
    await Promise.all(reviewAssets.map(src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=resolve;im.onerror=reject;im.src=src;})));
    g.manual=true;g.input.keys.clear();g.input.pressed.clear();p.pos.set(40,0,40);p.yaw=0;p.level=10;p.mp=p.maxMp;
    const castY=Math.max(.6,(p.model.height||2)*.66);p.muzzleWorld.set(p.pos.x,castY,p.pos.z+.62);
    p.cd.q=p.cd.w=p.cd.e=p.cd.r=0;
    for(const e of r.enemies){e.alive=false;e.group.visible=false;}
    const target=r.enemies.find(e=>!e.def?.structure);
    if(target){
      const x=p.pos.x+Math.sin(p.yaw)*10,z=p.pos.z+Math.cos(p.yaw)*10;
      target.alive=true;target.hp=target.maxHp;target.dying=0;target.stun=4;
      target.pos.set(x,0,z);target.group.position.set(x,0,z);target.group.visible=true;target.update=()=>{};
    }
    document.querySelectorAll('#bottom,#top,#minimap,#pauseMenu,#modal,#raidTutorial,#tutorial,#tutorialToast,#promptText,.toast,.tutorial-toast').forEach(el=>el.style.setProperty('display','none','important'));
    r.fx.clear();
    let motion,castResult;
    const fxCalls=[];const previousFxCall=r.fx.onCall;r.fx.onCall=(name,args)=>{fxCalls.push({name,args});previousFxCall?.(name,args);};
    window.__skillFxCalls=fxCalls;
    if(slot==='attack'){
      const attack=playChampionAttackMotion(p.model,heroId,0,.42);
      motion={clip:attack.clip,release:Math.min(.22,attack.duration-.08),duration:attack.duration};
      castResult=!!attack.clip;
    }else{
      motion=skillMotion(heroId,slot);
      castResult=castSkill(r,p,slot);
    }
    if(turnAim)p.yaw+=Math.PI/2;
    // Preserve the live target for impact verification without letting the
    // basic-attack loop replace the cast pose during the capture window.
    p.tryAttack=()=>{};
    return {castResult,motion};
  },hero,key,turnDuringWindup);
  if(hero==='annie'&&key==='r')await page.waitForFunction(()=>window.__game?.raid?.fx?.effects?.some(e=>e.mesh?.userData?.vfxAsset&&!e.mesh.userData.vfxAssetError&&e.mesh.material?.map?.image?.width),{timeout:8000}).catch(()=>{});
  // Capture relative to the actual hero/slot release frame. The old fixed
  // delays photographed some skills before their cast and ultimates after FX
  // had faded, producing misleading review images.
  const fxStats=await page.evaluate((steps,sequencePath)=>{
    const g=window.__game,r=g.raid,p=r.player;
    for(let i=0;i<steps;i++)r.update(1/60,g.input);
    const sprites=r.fx.effects.map(e=>{const m=e.mesh?.isGroup?e.mesh.children[0]:e.mesh;return m?.material?.map?({loaded:m.material.map.image?.complete,width:m.material.map.image?.width,opacity:m.material.opacity,visible:m.visible,position:e.mesh.position.toArray()}):null;}).filter(Boolean);
    const generatedVfx=r.fx.effects.filter(e=>e.mesh?.userData?.vfxAsset).map(e=>{const m=e.mesh.isGroup?e.mesh.children[0]:e.mesh;return{asset:e.mesh.userData.vfxAsset,preloaded:e.mesh.userData.vfxTextureWasPreloaded,loadState:e.mesh.userData.vfxLoadState,frame:e.mesh.userData.vfxFrame,textureLoaded:!!m?.material?.map?.image?.width,error:e.mesh.userData.vfxAssetError||null,opacity:m?.material?.opacity,alphaTest:m?.material?.alphaTest,geometry:m?.geometry?.parameters,position:e.mesh.position.toArray(),rotation:e.mesh.rotation.toArray()};});
    const bones=Object.fromEntries(['upperarmr','lowerarmr','upperarml','lowerarml','chest','spine'].map(name=>{const b=p.model.external?.root?.getObjectByName(name);return[name,b?{x:+b.rotation.x.toFixed(2),y:+b.rotation.y.toFixed(2),z:+b.rotation.z.toFixed(2)}:null];}));
    const heldProps=[];p.model.external?.root?.traverse(node=>{if(/sword|weapon|bow|staff|gun|blowgun/i.test(node.name)){const world=node.position.clone();node.getWorldPosition(world);const path=[];for(let part=node;part&&part!==p.model.external.root;part=part.parent)path.push(part.name);const parts=[];node.traverse(part=>{if(part.isMesh){part.geometry.computeBoundingBox();parts.push({name:part.name,size:part.geometry.boundingBox.getSize(part.position.clone()).toArray().map(v=>+v.toFixed(2))});}});heldProps.push({name:node.name,visible:node.visible,position:node.position.toArray().map(v=>+v.toFixed(2)),world:world.toArray().map(v=>+v.toFixed(2)),scale:node.scale.toArray().map(v=>+v.toFixed(2)),parts,path});}});
    const mushrooms=r.mushrooms.map(m=>({id:m.id,meshPosition:m.mesh.position.toArray(),visible:m.mesh.visible,scale:m.mesh.scale.toArray(),childCount:m.mesh.children.length}));
    const targets=r.enemies.filter(e=>e.alive).map(e=>({name:e.name,hp:e.hp,maxHp:e.maxHp,pos:e.pos.toArray()}));
    const sequenceTextureReady=sequencePath?!!window.__gameVfxSequenceTextures?.get(sequencePath)?.texture:false;
    const action=p.model.external?.castAction;
    const heroMeshes=[];p.model.external?.root?.traverse(node=>{if(node.isMesh){node.geometry?.computeBoundingBox?.();const box=node.geometry?.boundingBox;const world=node.getWorldPosition(new node.position.constructor());let skinnedWorld=null;if(node.isSkinnedMesh&&node.getVertexPosition){node.skeleton.update();const count=node.geometry.getAttribute('position').count,stride=Math.max(1,Math.floor(count/1200)),v=new node.position.constructor(),min=v.clone().set(Infinity,Infinity,Infinity),max=v.clone().set(-Infinity,-Infinity,-Infinity);for(let i=0;i<count;i+=stride){node.getVertexPosition(i,v).applyMatrix4(node.matrixWorld);min.min(v);max.max(v);}skinnedWorld={min:min.toArray().map(v=>+v.toFixed(2)),max:max.toArray().map(v=>+v.toFixed(2))};}heroMeshes.push({name:node.name,visible:node.visible,skinned:node.isSkinnedMesh,vertices:node.geometry?.getAttribute('position')?.count||0,box:box?{min:box.min.toArray().map(v=>+v.toFixed(2)),max:box.max.toArray().map(v=>+v.toFixed(2))}:null,world:world.toArray().map(v=>+v.toFixed(2)),skinnedWorld,material:Array.isArray(node.material)?node.material.map(m=>({type:m.type,color:m.color?.getHexString(),transparent:m.transparent,opacity:m.opacity})):node.material?{type:node.material.type,color:node.material.color?.getHexString(),transparent:node.material.transparent,opacity:node.material.opacity}:null});}});
    return {manual:g.manual,attackPose:p.model.attackPose,castRemaining:p.model.external?.castRemaining,castRecoveryRemaining:p.model.external?.castRecoveryRemaining,locomotionWeight:p.model.external?.current?.getEffectiveWeight(),castAction:action?{clip:action.getClip().name,time:+action.time.toFixed(3),duration:+action.getClip().duration.toFixed(3),timeScale:+action.getEffectiveTimeScale().toFixed(3),weight:+action.getEffectiveWeight().toFixed(3),loop:action.loop,phase:+(action.time%action.getClip().duration).toFixed(3)}:null,heroRoot:{position:p.model.external?.root?.position.toArray(),scale:p.model.external?.root?.scale.toArray(),sculptBinding:p.model.external?.sculptBinding?{vertices:p.model.external.sculptBinding.vertices,bones:p.model.external.sculptBinding.bones,weaponHand:p.model.external.sculptBinding.weaponHand,normalization:{position:p.model.external.sculptBinding.normalization.position.toArray(),scale:p.model.external.sculptBinding.normalization.scale.toArray()}}:null},heroMeshes,effectCount:r.fx.effects.length,sprites,generatedVfx,sequenceTextureReady,bones,heldProps,mushrooms,targets,skillFacing:{yaw:p.skillFacingYaw,time:p.skillFacingT,castId:p.skillFacingCastId,playerYaw:p.yaw,visualYaw:p.visualYaw,groupYaw:p.model.group.rotation.y},ultimateFlashOn:document.getElementById('ultFlash')?.classList.contains('on')||false,cameraTrauma:+(r.trauma||0).toFixed(3),hitStop:+(r.stopT||0).toFixed(3),castFx:window.__skillFxCalls?.filter(call=>call.name==='castStart'||call.name==='castRelease')||[]};
  },Math.max(1,Math.round((phase==='sequence-sweep'?Math.max(0,castResult.motion.release-.12):phase==='anticipation'?castResult.motion.release*.45:phase==='windup'?Math.max(0,castResult.motion.release-.04):phase==='cast-release'?castResult.motion.release:phase==='loop-before'?castResult.motion.release+castResult.motion.duration/(castResult.motion.loopCycles||2)-.04:phase==='loop-after'?castResult.motion.release+castResult.motion.duration/(castResult.motion.loopCycles||2)+.04:phase==='motion-end-before'?castResult.motion.duration-.04:phase==='motion-end-after'?castResult.motion.duration+.16:phase==='impact'?castResult.motion.release+.82:phase==='impact-middle'?castResult.motion.release+1.1:castResult.motion.release+(hero==='lux'&&key==='e' ? 1.1 : hero==='lux'&&key==='r' ? 1.5 : hero==='jinx'&&key==='r' ? .28 : .28))*60)),generatedSequencePath);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const file=`${out}/${hero}-${key}-${phase}${mobile?'-mobile':''}.png`;await page.screenshot({path:file});
  let sequenceSweep=null;
  if(phase==='sequence-sweep'&&generatedSequencePath){
    const frames=new Map();
    for(let i=0;i<150&&frames.size<16;i++){
      const frame=await page.evaluate((path)=>{const g=window.__game,r=g.raid;r.update(1/60,g.input);const effect=r.fx.effects.find(e=>e.mesh?.userData?.vfxAsset===path);return effect?{frame:effect.mesh.userData.vfxFrame,opacity:(effect.mesh.isGroup?effect.mesh.children[0]:effect.mesh)?.material?.opacity??null}:null;},generatedSequencePath);
      if(frame&&Number.isInteger(frame.frame)&&!frames.has(frame.frame)){
        const image=`${out}/${hero}-${key}-frame-${String(frame.frame).padStart(2,'0')}${mobile?'-mobile':''}.png`;
        await page.screenshot({path:image});frames.set(frame.frame,{...frame,image});
      }
    }
    sequenceSweep={asset:generatedSequencePath,frames:[...frames.keys()].sort((a,b)=>a-b),frameCaptures:[...frames.values()].sort((a,b)=>a.frame-b.frame),complete:frames.size===16};
    fs.writeFileSync(`${out}/${hero}-${key}-sequence-sweep${mobile?'-mobile':''}.json`,JSON.stringify(sequenceSweep,null,2));
  }
  console.log(JSON.stringify({hero,key,phase,...castResult,file,fxStats,assetRequests,sequenceSweep}));
}finally{await browser.close();}
