import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT='./shots'; fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:{width:1800,height:1200}});
const page=await browser.newPage();
page.on('console',m=>{if(m.type()==='error')console.log('console.error: '+m.text())});
page.on('pageerror',e=>console.log('pageerror: '+e.message));
await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
await page.evaluate(async()=>{
  const THREE=await import('three');
  const {GLTFLoader}=await import('/vendor/three/addons/loaders/GLTFLoader.js');
  const host=document.createElement('div'); host.style.cssText='position:fixed;inset:0;z-index:99999;background:#20252d;color:#eef4ff;font:16px system-ui'; document.body.append(host);
  const canvas=document.createElement('canvas'); canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%'; host.append(canvas);
  const labels=document.createElement('div'); labels.style.cssText='position:absolute;left:0;right:0;bottom:8%;display:flex;justify-content:space-evenly;font-size:25px;font-weight:700;text-shadow:0 2px 7px #000'; host.append(labels);
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true}); renderer.setSize(innerWidth,innerHeight); renderer.setPixelRatio(1); renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.18; renderer.shadowMap.enabled=true;
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0x343a42); scene.add(new THREE.HemisphereLight(0xdbe5ff,0x25262e,1.7));
  const key=new THREE.DirectionalLight(0xffe8ce,3.2); key.position.set(-5,10,8); key.castShadow=true; scene.add(key);
  const rim=new THREE.DirectionalLight(0x7eaeea,1.9); rim.position.set(3,5,-7); scene.add(rim);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(60,60),new THREE.MeshStandardMaterial({color:0x242a31,roughness:.9})); ground.rotation.x=-Math.PI/2; ground.position.y=-.03; ground.receiveShadow=true; scene.add(ground);
  const camera=new THREE.OrthographicCamera(-4.9,4.9,3.27,-3.27,.1,80); camera.position.set(0,3.1,12); camera.lookAt(0,1.08,0);
  const loader=new GLTFLoader(), cache=new Map();
  for(const name of ['Warrior','Ranger','Wizard','Cleric','Monk','Rogue']) cache.set(name,await loader.loadAsync('/assets/hero-prototypes/quaternius-rpg-candidates/'+name+'.gltf'));
  const state={THREE,renderer,scene,camera,cache,models:[],labels}; window.__roster=state;
  window.__build=async function(selection){
    for(const m of state.models){scene.remove(m.root);m.mixer.stopAllAction()}; state.models=[];
    labels.innerHTML=selection.map(name=>'<span style="width:33%;text-align:center">'+name+'</span>').join('');
    for(let i=0;i<selection.length;i++){
      const name=selection[i],gltf=cache.get(name),root=gltf.scene; const bounds=new THREE.Box3().setFromObject(root); const height=bounds.max.y-bounds.min.y; const scale=2.18/height;
      const holder=new THREE.Group(); holder.position.x=(i-1)*2.85; holder.rotation.y=0; root.scale.setScalar(scale); root.position.set(0,-bounds.min.y*scale,0); holder.add(root);
      root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}}); scene.add(holder);
      const mixer=new THREE.AnimationMixer(root),idle=gltf.animations.find(c=>c.name==='Idle'); if(idle)mixer.clipAction(idle).play(); mixer.update(.4);
      state.models.push({name,root:holder,mixer,clips:gltf.animations,height});
    }
    renderer.render(scene,camera);
  };
  await window.__build(['Warrior','Ranger','Wizard']);
});
await new Promise(r=>setTimeout(r,300));
console.log(JSON.stringify(await page.evaluate(()=>window.__roster.models.map(m=>({name:m.name,height:m.height,animations:m.clips.length}))),null,2));
await page.screenshot({path:`${OUT}/quaternius-rpg-roster-a.png`});
await page.evaluate(()=>window.__build(['Cleric','Monk','Rogue'])); await new Promise(r=>setTimeout(r,250)); await page.screenshot({path:`${OUT}/quaternius-rpg-roster-b.png`});
for(const [name,clip,time] of [['Warrior','Sword_Attack',.32],['Ranger','Bow_Shoot',.32],['Wizard','Spell1',.4]]){
  await page.evaluate(({name,clip,time})=>{
    window.__build([name]).then(()=>{const r=window.__roster,m=r.models[0],c=m.clips.find(x=>x.name===clip);if(c){m.mixer.stopAllAction();const a=m.mixer.clipAction(c);a.reset();a.setLoop(r.THREE.LoopOnce,1);a.clampWhenFinished=true;a.play();m.mixer.update(c.duration*time);r.renderer.render(r.scene,r.camera);window.__active={name,clip,duration:c.duration,at:c.duration*time}}});
  },{name,clip,time});
  await new Promise(r=>setTimeout(r,400));
  console.log('pose '+JSON.stringify(await page.evaluate(()=>window.__active)));
  await page.screenshot({path:`${OUT}/quaternius-${name.toLowerCase()}-action.png`});
}
await browser.close();


