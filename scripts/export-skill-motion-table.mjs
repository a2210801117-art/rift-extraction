// Export the release timing table from the runtime skillMotionTable() source.
import puppeteer from 'puppeteer-core';

const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:'new',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:5173/?audio=0',{waitUntil:'domcontentloaded',timeout:30000});
  const table=await page.evaluate(async()=>{
    const {skillMotionTable}=await import('/src/skill-motion.js');
    const profiles=skillMotionTable();
    const labels={ezreal:'伊泽瑞尔',teemo:'提莫',lux:'拉克丝',garen:'盖伦',ashe:'艾希',jinx:'金克丝',ahri:'阿狸',annie:'安妮',leona:'蕾欧娜',pyke:'派克'};
    const keys=['q','w','e','r'];
    return Object.entries(labels).map(([id,label])=>`| ${label} | ${keys.map(k=>profiles[id][k][1].toFixed(3)).join(' | ')} |`).join('\n');
  });
  console.log(table);
}finally{await browser.close();}
