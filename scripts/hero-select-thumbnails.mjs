import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';

const HERO_IDS=['ezreal','teemo','lux','garen','ashe','jinx','ahri','annie','leona','pyke'];
const requested=process.argv.slice(2).filter(arg=>!arg.startsWith('--'));
const ids=requested.length?requested:HERO_IDS;
if(ids.some(id=>!HERO_IDS.includes(id)))throw new Error(`Unknown hero id: ${ids.find(id=>!HERO_IDS.includes(id))}`);
const artMode=process.argv.includes('--sculpted')?'sculpted':'lightweight';
const outDir=new URL(`../public/assets/hero-select${artMode==='sculpted'?'-sculpted':''}/`,import.meta.url);
await fs.mkdir(outDir,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:256,height:320},deviceScaleFactor:1});
await page.goto(`http://127.0.0.1:5173/${artMode==='sculpted'?'?heroArt=sculpted':''}`,{waitUntil:'domcontentloaded'});
for(const id of ids){
  const dataUrl=await page.evaluate(async(heroId)=>{
    const THREE=await import('three');
    const {makeChampionModel,upgradeChampionModel,updateChampionAnimation}=await import('/src/models.js');
    const canvas=document.createElement('canvas');canvas.width=256;canvas.height=320;
    const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true});
    renderer.setPixelRatio(1);renderer.setSize(256,320);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
    const scene=new THREE.Scene();scene.add(new THREE.HemisphereLight(0xd6e7ff,0x30394c,2));
    const key=new THREE.DirectionalLight(0xffedcf,3);key.position.set(-3,6,5);scene.add(key);
    const rim=new THREE.DirectionalLight(0x62b7ff,1.3);rim.position.set(4,3,-4);scene.add(rim);
    const camera=new THREE.OrthographicCamera(-1,1,1.25,-1.25,.1,40);
    const model=makeChampionModel(heroId);await upgradeChampionModel(model,heroId);model.group.rotation.y=.22;scene.add(model.group);
    // Keep signature silhouettes (Jinx's launcher, Garen's sword) inside the
    // frame while leaving enough vertical room for Teemo's hat and feet.
    const height=model.height||2.18;
    const widthFit={ezreal:.94,garen:1.02,ashe:.92,jinx:1.02,ahri:.90,pyke:.92,leona:.90}[heroId]||.78;
    const xOffset=heroId==='ezreal'?.34:0;
    camera.left=-height*widthFit;camera.right=height*widthFit;camera.top=height*.62;camera.bottom=-height*.62;camera.updateProjectionMatrix();camera.position.set(xOffset,height*.5,6);camera.lookAt(xOffset,height*.5,0);
    updateChampionAnimation(model,.18,false,false,0);renderer.render(scene,camera);
    return canvas.toDataURL('image/png');
  },id);
  await fs.writeFile(new URL(`${id}.png`,outDir),Buffer.from(dataUrl.split(',')[1],'base64'));
  console.log(`rendered ${id}`);
}
await browser.close();
