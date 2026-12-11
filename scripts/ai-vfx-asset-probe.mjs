// Probe browser image decoding for the generated transparent VFX sheet.
import puppeteer from 'puppeteer-core';

const url=process.argv[2]||'/assets/ai-generated/vfx/annie-r-summon-4x4.png';
const browser=await puppeteer.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage();
  const failures=[];
  page.on('requestfailed',r=>failures.push({url:r.url(),error:r.failure()?.errorText}));
  await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});
  await new Promise(resolve=>setTimeout(resolve,2000));
  const result=await page.evaluate(async asset=>{
    const THREE=await import('/vendor/three/three.module.js');
    const started=performance.now();
    try{
      const response=await fetch(asset);
      const blob=await response.blob();
      const image=await createImageBitmap(blob);
      const texture=new THREE.Texture(image);
      texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
      return {loaded:true,status:response.status,bytes:blob.size,width:texture.image?.width,height:texture.image?.height,ms:Math.round(performance.now()-started),appWarmState:window.__vfxSequenceLoadDebug||null};
    }catch(error){return {loaded:false,reason:String(error),ms:Math.round(performance.now()-started)};}
  },url);
  console.log(JSON.stringify({url,result,failures},null,2));
}finally{await browser.close();}
