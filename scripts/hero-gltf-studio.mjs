import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT='./shots'; fs.mkdirSync(OUT,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],defaultViewport:{width:1200,height:900}});
const page=await browser.newPage();
page.on('console',m=>{if(m.type()==='error')console.log('console.error: '+m.text())});
page.on('pageerror',e=>console.log('pageerror: '+e.message));
await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
await page.evaluate(async()=>{
 const THREE=await import('three'); const {GLTFLoader}=await import('/vendor/three/addons/loaders/GLTFLoader.js');
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:99999;background:#101218';document.body.append(host);
 const canvas=document.createElement('canvas');canvas.style.cssText='width:100%;height:100%';host.append(canvas);
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;renderer.shadowMap.enabled=true;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x343638);scene.add(new THREE.HemisphereLight(0xd7e4ff,0x24232a,1.5));const key=new THREE.DirectionalLight(0xffe5c5,3);key.position.set(-4,8,7);key.castShadow=true;scene.add(key);const rim=new THREE.DirectionalLight(0x83a9d8,2);rim.position.set(5,4,-5);scene.add(rim);
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.MeshStandardMaterial({color:0x27282a,roughness:.95}));floor.rotation.x=-Math.PI/2;floor.position.y=-.04;floor.receiveShadow=true;scene.add(floor);
 const camera=new THREE.PerspectiveCamera(32,innerWidth/innerHeight,.1,100);camera.position.set(0,1.9,9);camera.lookAt(0,1.1,0);
 const loader=new GLTFLoader();const paths=['/assets/hero-prototypes/garen-soldier-study.glb','/assets/hero-prototypes/ezreal-adventurer-study.glb'];const loaded=[];
 for(let i=0;i<paths.length;i++) {const gltf=await loader.loadAsync(paths[i]);const root=gltf.scene;root.position.x=i===0?-1.5:1.5;root.rotation.y=.25;root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});scene.add(root);loaded.push({animations:gltf.animations.map(a=>a.name),meshes:[],root});root.traverse(o=>{if(o.isMesh)loaded[i].meshes.push({name:o.name,skinned:!!o.isSkinnedMesh,material:o.material?.name})});}
 window.__meta=loaded.map(m=>({animations:m.animations,meshes:m.meshes}));renderer.render(scene,camera);
});
await new Promise(r=>setTimeout(r,1500));
const meta=await page.evaluate(()=>window.__meta);
console.log(JSON.stringify(meta.map(m=>({animations:m.animations,meshes:m.meshes.slice(0,20)})),null,2));
await page.screenshot({path:`${OUT}/hero-gltf-study.png`});await browser.close();

