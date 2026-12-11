// AI-painted skill icon atlas; order follows CHAMPION_ORDER, Q/W/E/R.
const sheets=[
  ['ezreal','teemo','lux','garen'],
  ['ashe','jinx','ahri','annie'],
  ['leona','pyke'],
];
export const AI_SKILL_ICONS=Object.create(null);
sheets.forEach((heroes,sheet)=>heroes.forEach((hero,row)=>['q','w','e','r'].forEach((skill,col)=>{
  const slot=row*4+col;
  AI_SKILL_ICONS[`${hero}_${skill}`]={src:`/assets/ui-ai/skill-atlas-0${sheet+1}.png`,x:slot%4,y:Math.floor(slot/4)};
})));
AI_SKILL_ICONS.generic_d={src:'/assets/ui-ai/skill-atlas-03.png',x:2,y:3};
AI_SKILL_ICONS.generic_f={src:'/assets/ui-ai/skill-atlas-03.png',x:3,y:3};
for(const [index,key] of ['q','w','e','r'].entries())AI_SKILL_ICONS[`generic_${key}`]={src:'/assets/ui-ai/skill-atlas-03.png',x:index,y:2};
