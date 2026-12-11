import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const trio=process.env.HERO_SCALE_TRIO==='1';
const output=trio?'hero-lightweight-trio-v1':'hero-teemo-adult-scale-v2';
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:{width:1400,height:900}});
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5173/?heroArt=lightweight',{waitUntil:'domcontentloaded'});
 const report=await page.evaluate(async(trio)=>{
  const T=await import('three');const {makeChampionModel,upgradeChampionModel,updateChampionAnimation}=await import('/src/models.js');const {visibleHeroBounds}=await import('/src/hero-rig.js');
  document.body.innerHTML='<div style="position:absolute;top:30px;left:4%;color:#f7e7bd;font:24px system-ui">提莫体型修正 · 同一相机、同一世界尺度</div><div style="position:absolute;bottom:40px;left:0;width:100%;display:flex;justify-content:space-evenly;color:#d8e9ef;text-align:center;font:20px system-ui"><div>提莫<br><small>独立约德尔比例 · 1.16</small></div><div>成人英雄体型参考<br><small>骑士骨架 · 2.18</small></div></div>';
  if(trio)document.body.innerHTML='<div style="position:absolute;top:30px;left:4%;color:#f7e7bd;font:24px system-ui">官方原画参考 · 轻量英雄样板</div><div style="position:absolute;bottom:40px;left:0;width:100%;display:flex;justify-content:space-around;color:#d8e9ef;text-align:center;font:20px system-ui"><div>提莫<br><small>矮小侦察兵 · 绿色侦察帽</small></div><div>盖伦<br><small>蓝金重甲 · 双手大剑</small></div><div>拉克丝<br><small>金发 · 白金衣片 · 光辉法杖</small></div></div>';
  const renderer=new T.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;document.body.prepend(renderer.domElement);document.body.style.margin='0';
  const scene=new T.Scene();scene.background=new T.Color('#223248');scene.add(new T.HemisphereLight(0xd4eaff,0x5b6577,2));const sun=new T.DirectionalLight(0xffeedb,3);sun.position.set(-4,8,7);scene.add(sun);
  const floor=new T.Mesh(new T.PlaneGeometry(50,50),new T.MeshStandardMaterial({color:0x30485e}));floor.rotation.x=-Math.PI/2;floor.position.y=-.04;scene.add(floor);
  const cam=new T.OrthographicCamera(-3.5,3.5,2.25,-2.25,.1,40);cam.position.set(0,3,12);cam.lookAt(0,1.15,0);
  const report=[];
  for(const [hero,x]of (trio?[['teemo',-2.25],['garen',0],['lux',2.25]]:[['teemo',-1.45],['garen',1.45]])){
   const m=makeChampionModel(hero);await upgradeChampionModel(m,hero);scene.add(m.group);m.group.position.x=x;m.motion={height:0,grounded:true,speed:0};updateChampionAnimation(m,0,false,false,0);
   const box=visibleHeroBounds(m.external.root);let scalesStable=true;
   const first=m.external.rig.bones.map(b=>b.node.scale.clone());
   for(let f=0;f<120;f++){updateChampionAnimation(m,1/60,false,false,0);m.external.rig.bones.forEach((b,i)=>{if(b.node.scale.distanceTo(first[i])>.0001)scalesStable=false;});}
   report.push({hero,targetHeight:m.height,renderedHeight:box.max.y-box.min.y,scalesStable,bones:m.external.rig.bones.map(b=>({name:b.node.name,ratio:b.ratio.toArray()}))});
  }
  renderer.render(scene,cam);return report;
 },trio);
 await page.screenshot({path:`shots/${output}.png`});
 fs.writeFileSync(`shots/${output}.json`,JSON.stringify({report,errors},null,2));
 console.log(JSON.stringify({report:report.map(r=>({hero:r.hero,targetHeight:r.targetHeight,renderedHeight:r.renderedHeight,scalesStable:r.scalesStable})),errors}));
}finally{await browser.close();}
