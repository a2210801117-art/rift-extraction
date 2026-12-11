// Read-only renderer adapter over the authoritative Raid state.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export class Flat2DView {
  constructor(canvas, gameFrame){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.frame=gameFrame;this.assets=new Map();this.lastState=null;
    this.load('backdrop','./assets/ai-generated/tiles/sideview-cybercity-backdrop-v1.png');
    this.load('minion','./assets/ai-generated/concepts/red-cyber-minion-concept-v2.png');
    this.load('wolf','./assets/ai-generated/wildlife/shadowhound-run-4x2-1792-v1.png');
    this.load('jinxRun','./assets/ai-generated/heroes/jinx-cyberpunk-run-4x2-1792-v2.png');
    this.resize();addEventListener('resize',()=>this.resize());
  }
  load(key,url){const im=new Image();im.onload=()=>this.assets.set(key,im);im.src=url;}
  resize(){const d=Math.min(devicePixelRatio||1,1.5);this.canvas.width=Math.round(innerWidth*d);this.canvas.height=Math.round(innerHeight*d);this.canvas.style.width=innerWidth+'px';this.canvas.style.height=innerHeight+'px';this.dpr=d;}
  draw(){
    const g=this.frame.contentWindow.__game,r=g?.raid;if(!r?.player)return;
    const c=this.ctx,w=this.canvas.width,h=this.canvas.height,d=this.dpr||1,p=r.player,scale=Math.min(h/9.2,w/15.5),floor=h*.72,camX=p.pos.x;
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,h);
    const bg=this.assets.get('backdrop');if(bg?.complete)c.drawImage(bg,0,0,w,h);
    // Perspective-free side-stage: all Raid ground coordinates share a single baseline.
    const horizon=floor;
    const grad=c.createLinearGradient(0,horizon,w,h);grad.addColorStop(0,'#10233a');grad.addColorStop(1,'#040912');c.fillStyle=grad;c.fillRect(0,horizon,w,h-horizon);
    c.fillStyle='#233b56';c.fillRect(0,floor,w,5*d);
    for(let x=0;x<w;x+=120*d){c.fillStyle='#27dfff22';c.fillRect(x,floor+7*d,2*d,h-floor);}
    const sx=x=>w*.46+(x-camX)*scale;
    const sy=(y)=>floor-y*scale;
    // Side-view buildings become low-contrast silhouette blocks, not isometric obstacles.
    for(let i=0;i<9;i++){const bx=((i*173*d-(camX*scale*.16)%(w+173*d))%(w+173*d)+w+173*d)%(w+173*d)-80*d;const bh=(80+(i*47%150))*d;c.fillStyle=i%2?'#10223a':'#0b192b';c.fillRect(bx,floor-bh,90*d,bh);c.fillStyle='#28d8ff55';c.fillRect(bx+13*d,floor-bh+19*d,35*d,3*d);}
    // Containers: genuine Raid container positions and opened state.
    for(const box of (r.containers||[])){if(!box||box.opened||box.removed)continue;const x=sx(box.pos?.x??box.x),y=floor; c.fillStyle='#8b572d';c.fillRect(x-18*d,y-34*d,36*d,30*d);c.strokeStyle='#f6c86b';c.lineWidth=2*d;c.strokeRect(x-18*d,y-34*d,36*d,30*d);}
    // Visible Raid enemies only. Raid remains authoritative for fog, health and death.
    for(const e of (r.enemies||[])){if(!e?.alive||e.removed||e.def?.structure||!r.isCombatVisible(e))continue;const x=sx(e.pos.x);if(x < -90*d || x > w+90*d)continue;const tall=clamp(e.height||1.8,.8,3.2),y=sy((e.pos.y||0)+tall*1.15),ww=clamp((e.radius||.7)*1.2*scale,16*d,54*d),hh=clamp(tall*scale*1.15,28*d,120*d);
      const isHero=!!(e.def?.hero||e.isRemotePlayer||e.isBot),fill=e.isMinion?(e.side==='red'?'#fa627f':'#56d9ff'):isHero?(e.side==='red'?'#ff5877':'#56d9ff'):e.def?.boss?'#b17bff':'#d18857';c.fillStyle=fill;c.beginPath();c.roundRect(x-ww*.4,y+hh*.28,ww*.8,hh*.72,5*d);c.fill();c.fillStyle=fill;c.beginPath();c.arc(x,y+hh*.23,ww*.28,0,Math.PI*2);c.fill();c.fillStyle=isHero?'#f4f8ff':e.side==='red'?'#ffb8c7':'#b9f5ff';c.fillRect(x-ww*.33,y+hh*.55,ww*.66,3*d);
      c.fillStyle='#080d16';c.fillRect(x-24*d,y-12*d,48*d,5*d);c.fillStyle='#ff506d';c.fillRect(x-24*d,y-12*d,48*d*clamp(e.hp/Math.max(1,e.maxHp),0,1),5*d);
      c.fillStyle='#e8f5ff';c.font=`${10*d}px sans-serif`;c.textAlign='center';c.fillText(e.name||e.def?.name||'敌人',x,y-17*d);
    }
    // Actual Raid projectiles, drawn from their authoritative world positions.
    for(const q of (r.projectiles||[])){if(q.dead)continue;c.beginPath();c.arc(sx(q.x),sy(q.y||.8),Math.max(3*d,(q.size||.25)*scale*.22),0,Math.PI*2);c.fillStyle='#7deaff';c.shadowColor='#57dfff';c.shadowBlur=12*d;c.fill();c.shadowBlur=0;}
    // Hero art remains a 2D illustration; motion/position still comes from Raid.
    const heroId=g.profile?.hero||'garen';let im=this.assets.get('hero:'+heroId);if(!im){im=new Image();im.src=`./assets/hero-lobby/${heroId}.png`;this.assets.set('hero:'+heroId,im);}
    const ph=p.model?.height||2,x=sx(p.pos.x),heroH=ph*scale*1.5,y=floor-heroH,dx=this.lastState? p.pos.x-this.lastState.x:0,walking=Math.abs(dx)>.001;
    if(heroId==='jinx'&&walking){const run=this.assets.get('jinxRun');if(run?.complete&&run.naturalWidth){const fw=run.naturalWidth/4,fh=run.naturalHeight/2,frame=Math.floor(performance.now()/115)%8,sw=fw,sh=fh,sx0=(frame%4)*fw,sy0=Math.floor(frame/4)*fh,w=heroH*(fw/fh);c.save();if(dx<0){c.translate(x+w/2,0);c.scale(-1,1);c.drawImage(run,sx0,sy0,sw,sh,-w/2,y,w,heroH);}else c.drawImage(run,sx0,sy0,sw,sh,x-w/2,y,w,heroH);c.restore();}else if(im.complete&&im.naturalWidth)c.drawImage(im,x-72*d,y,144*d,heroH);}
    else if(im.complete&&im.naturalWidth)c.drawImage(im,x-72*d,y,144*d,heroH);
    c.fillStyle='#0b1220';c.beginPath();c.ellipse(x,floor+4*d,32*d,8*d,0,0,Math.PI*2);c.fill();
    c.strokeStyle='#74e9ff';c.lineWidth=2.5*d;c.beginPath();c.ellipse(x,floor+2*d,38*d,9*d,0,0,Math.PI*2);c.stroke();
    // Existing exit markers become a readable horizontal gate.
    for(const ex of (r.extractions||[])){const exx=ex?.pos?.x??ex?.x;if(!Number.isFinite(exx))continue;const x=sx(exx);if(x < -40*d || x > w+40*d)continue;c.fillStyle=ex.id==='enemyFountain'?'#ff5a5a':'#4ce1ff';c.fillRect(x-4*d,floor-92*d,8*d,92*d);c.fillStyle='#fff';c.font=`${10*d}px sans-serif`;c.textAlign='center';c.fillText(ex.name||'撤离',x,floor-100*d);}
    this.lastState={x:p.pos.x,y:p.pos.y,z:p.pos.z,hp:p.hp,enemies:r.enemies.length,projectiles:r.projectiles.length};
  }
}
