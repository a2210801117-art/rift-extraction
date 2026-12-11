// 特效层：pixelfx 像素特效（公告板/地面贴花/光束）+ 廉价粒子（弹道拖尾）+ DOM 飘字与血条
import * as THREE from 'three';
import { Pfx, ramp } from './pfx.js';
import { QuarksFx } from './quarks.js';

const tmpV = new THREE.Vector3();
const tmpC = new THREE.Color();
const vfxTextureLoader = new THREE.TextureLoader();
const vfxTextures = new Map();
const vfxSequenceTextures = typeof window!=='undefined'
  ? (window.__gameVfxSequenceTextures ||= new Map())
  : new Map();
function vfxTexture(name) {
  if(!vfxTextures.has(name)){
    const t=vfxTextureLoader.load(`/assets/vfx-kenney/${name}.png`);
    t.colorSpace=THREE.SRGBColorSpace;
    vfxTextures.set(name,t);
  }
  return vfxTextures.get(name);
}
function vfxSequenceTexture(path) {
  if (!vfxSequenceTextures.has(path)) {
    const entry={texture:null,error:null,promise:null};
    entry.promise = fetch(path).then(response=>{
      if(!response.ok)throw new Error(`VFX sequence HTTP ${response.status}: ${path}`);
      return response.blob();
    }).then(blob=>createImageBitmap(blob)).then(image=>{
      const t = new THREE.Texture(image);
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      entry.texture=t;
      return t;
    }).catch(error=>{
      entry.error=error;
      return null;
    });
    vfxSequenceTextures.set(path, entry);
  }
  return vfxSequenceTextures.get(path);
}
const ANNIE_R_SEQUENCE='/assets/ai-generated/vfx/annie-r-summon-4x4.png';
const AHRI_Q_SEQUENCE='/assets/ai-generated/vfx/ahri-q-spirit-orb-impact-4x4.png';
const TEEMO_R_SEQUENCE='/assets/ai-generated/vfx/teemo-r-poison-mushroom-impact-4x4.png';
const GAREN_R_SEQUENCE='/assets/ai-generated/vfx/garen-r-solar-execution-4x4.png';
const LEONA_R_SEQUENCE='/assets/ai-generated/vfx/leona-r-solar-flare-4x4.png';
const LUX_E_SEQUENCE='/assets/ai-generated/vfx/lux-e-prism-4x4.png';
const LUX_R_SEQUENCE='/assets/ai-generated/vfx/lux-r-beam-4x4.png';
const JINX_R_SEQUENCE='/assets/ai-generated/vfx/jinx-r-rocket-impact-4x4.png';
const HERO_SEQUENCE_ASSETS={teemo:[TEEMO_R_SEQUENCE],ahri:[AHRI_Q_SEQUENCE],annie:[ANNIE_R_SEQUENCE],lux:[LUX_E_SEQUENCE,LUX_R_SEQUENCE],jinx:[JINX_R_SEQUENCE],garen:[GAREN_R_SEQUENCE],leona:[LEONA_R_SEQUENCE]};
// Preload only heroes a player selected or will actually meet in their room.
export function preloadHeroSkillSequences(heroId){
  return Promise.all((HERO_SEQUENCE_ASSETS[heroId]||[]).map(path=>vfxSequenceTexture(path).promise));
}

// Each champion/slot gets a small authored sprite stack instead of the same
// generic point burst. Textures are the CC0 Kenney Particle Pack images in
// public/assets/vfx-kenney; offsets and timings are chosen to read as charge,
// release, and contact beats while retaining the game's WebGL renderer.
const HERO_SKILL_VFX = {
  ezreal:{q:['magic_01','spark_02','magic_03'],w:['magic_03','twirl_01','spark_02'],e:['twirl_01','magic_01','circle_01'],r:['magic_03','spark_02','smoke_03']},
  teemo:{q:['magic_03','magic_03','spark_02'],w:['twirl_01','slash_03','spark_02'],e:['circle_01','twirl_01','magic_03'],r:['circle_01','smoke_03','spark_02']},
  lux:{q:['magic_03','magic_01','spark_02'],w:['twirl_01','magic_03','circle_01'],e:['circle_01','twirl_01','magic_03'],r:['magic_03','spark_02','smoke_03']},
  garen:{q:['slash_03','slash_01','spark_02'],w:['circle_01','slash_03','spark_02'],e:['slash_03','twirl_01','slash_01'],r:['circle_01','slash_01','spark_02']},
  ashe:{q:['twirl_01','muzzle_02','spark_02'],w:['slash_03','twirl_01','spark_02'],e:['circle_01','twirl_01','smoke_03'],r:['twirl_01','slash_01','spark_02']},
  jinx:{q:['muzzle_02','spark_02','smoke_03'],w:['muzzle_02','slash_03','spark_02'],e:['circle_01','smoke_03','spark_02'],r:['muzzle_02','smoke_03','spark_02']},
  ahri:{q:['magic_01','twirl_01','magic_03'],w:['twirl_01','spark_02','magic_03'],e:['magic_03','twirl_01','circle_01'],r:['twirl_01','magic_03','spark_02']},
  annie:{q:['magic_01','spark_02','smoke_03'],w:['circle_01','magic_03','spark_02'],e:['circle_01','twirl_01','magic_03'],r:['magic_03','smoke_03','spark_02']},
  leona:{q:['slash_03','slash_01','spark_02'],w:['circle_01','magic_03','spark_02'],e:['muzzle_02','slash_03','spark_02'],r:['circle_01','magic_03','spark_02']},
  pyke:{q:['slash_03','muzzle_02','spark_02'],w:['twirl_01','smoke_03','slash_03'],e:['slash_03','twirl_01','spark_02'],r:['circle_01','magic_03','smoke_03']},
};
function heroSkillVfx(hero,key){return HERO_SKILL_VFX[hero]?.[key]||['magic_01','magic_03','spark_02'];}

// 软圆点粒子贴图：避免 PointsMaterial 默认的方块粒子（评审指出的「孤立亮点/方块残影」）
let sparkTex = null;
function getSparkTexture() {
  if (sparkTex) return sparkTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  sparkTex = new THREE.CanvasTexture(cv);
  sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
}

export class Particles {
  constructor(scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.34,
      map: getSparkTexture(),
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      alphaTest: 0.02,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
  }

  spawn(x, y, z, vx, vy, vz, life, color, gravity = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = gravity;
    tmpC.set(color);
    this.base[i * 3] = tmpC.r;
    this.base[i * 3 + 1] = tmpC.g;
    this.base[i * 3 + 2] = tmpC.b;
  }

  burst(x, y, z, color, n = 12, speed = 6, life = 0.5, gravity = 6) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const s = speed * (0.4 + Math.random() * 0.8);
      const r = Math.sqrt(1 - u * u);
      this.spawn(x, y, z, Math.cos(a) * r * s, u * s + speed * 0.3, Math.sin(a) * r * s, life * (0.6 + Math.random() * 0.7), color, gravity);
    }
    if (this.onBurst) this.onBurst([x, y, z, color, n, speed, life, gravity]);
  }

  update(dt) {
    const { pos, vel, life, maxLife, col, base, grav } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const j = i * 3;
      if (life[i] <= 0) {
        pos[j + 1] = -999;
        col[j] = col[j + 1] = col[j + 2] = 0;
        continue;
      }
      vel[j + 1] -= grav[i] * dt;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < 0.05) {
        pos[j + 1] = 0.05;
        vel[j + 1] *= -0.3;
      }
      const f = life[i] / maxLife[i];
      col[j] = base[j] * f;
      col[j + 1] = base[j + 1] * f;
      col[j + 2] = base[j + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

export class Fx {
  constructor(scene, overlayEl) {
    this.scene = scene;
    this.overlay = overlayEl;
    this.particles = new Particles(scene);
    this.particles.onBurst = (a) => this.call('burst', a);
    this.pfx = new Pfx(scene);
    // A/B 回退：URL 加 ?quarks=0 或运行时 fx.setQuarks(false) 即恢复旧粒子层
    this.quarks = new QuarksFx(scene);
    this.quarks.enabled = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('quarks') === '0');
    this.effects = [];
    this.labels = [];
    this.labelPool = [];
    this.onCall = null; // 联机：广播特效 (name, args)
    this.budget = 0; // 每秒可广播的特效条数
  }

  // ---------- 联机广播 ----------
  call(name, args) {
    if (this.onCall) this.onCall(name, args);
  }

  // 回放远端特效（不再广播，避免回环）
  replay(name, args) {
    const fn = this[name];
    if (typeof fn !== 'function') return;
    const saved = this.onCall;
    this.onCall = null;
    try {
      fn.apply(this, args);
    } finally {
      this.onCall = saved;
    }
  }

  // ---------- three.quarks A/B 命中粒子 ----------
  // 只给低风险命中（目前：Ezreal Q）叠加一层细放射粒子；旧 particles.burst 始终保留可回退
  quarksHit(x, y, z, color = 0xffd36b, opts = {}) {
    this.call('quarksHit', [x, y, z, color, opts]);
    if (!this.quarks.enabled) return null;
    // 小尺寸柔光核只保证命中可见；放射状主体仍由 three.quarks 粒子完成
    const saved = this.onCall;
    this.onCall = null;
    this.pulseOrb(x, y, z, 0.55 * (opts.scale || 1), color, Math.min(0.2, opts.life || 0.6));
    this.onCall = saved;
    return this.quarks.hit({ x, y, z }, color, opts);
  }

  setQuarks(enabled) {
    this.quarks.enabled = !!enabled;
    if (!enabled) this.quarks.clear();
    return this.quarks.enabled;
  }

  castSprite(x,y,z,yaw,color,name,scale,dur,tilt=0){
    const baseOpacity = name === 'muzzle_02' ? 1.15 : 1.35;
    // Kenney's PNGs already contain soft alpha and glow. Additive blending
    // washed their low-alpha edges into near invisibility on the dark arena;
    // normal alpha blending preserves the authored silhouette and tint.
    const material=new THREE.SpriteMaterial({map:vfxTexture(name),color,transparent:true,opacity:baseOpacity,depthWrite:false,blending:THREE.NormalBlending,toneMapped:false});
    // The game camera can be steeply angled or orbit during combat. A fixed
    // world-space plane can turn edge-on and disappear, so use a billboard
    // while retaining its world position and screen-space spin.
    const mesh=new THREE.Sprite(material);
    mesh.position.set(x,y,z);mesh.rotation.z=tilt+yaw;mesh.scale.set(scale,scale,1);mesh.renderOrder=7;
    this.addEffect(mesh,dur,e=>{
      const k=Math.min(1,e.t/e.dur);
      mesh.scale.set(scale*(.58+.62*k),scale*(.58+.62*k),1);
      material.opacity=baseOpacity*(1-k*.82)*(1-k*.82);
      mesh.rotation.z=tilt+yaw+k*.35;
    });
  }

  // AI-authored 4x4 transparent flipbook for ground-plane impacts/summons.
  // Gameplay timing and damage stay in the skill handler; this only animates the baked art.
  castGroundSequence(x,z,path,size,dur,columns=4,rows=4,alphaTest=0,additive=false){
    this.call('castGroundSequence',[x,z,path,size,dur,columns,rows,alphaTest,additive]);
    const material=new THREE.MeshBasicMaterial({
      transparent:true,opacity:0,alphaTest,depthWrite:false,side:THREE.DoubleSide,
      blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,toneMapped:false,
    });
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(size*1.039,size),material);
    mesh.rotation.x=-Math.PI/2;
    mesh.position.set(x,.135,z);
    mesh.renderOrder=3;
    mesh.userData.vfxAsset=path;
    mesh.userData.vfxLoadState='loading';
    const previousSequence=vfxSequenceTextures.get(path);
    mesh.userData.vfxTextureWasPreloaded=!!previousSequence?.texture;
    const sequence=previousSequence||vfxSequenceTexture(path);
    let map=null;
    const attachTexture=()=>{
      if(map||mesh.userData.disposed)return;
      if(sequence.error){mesh.userData.vfxLoadState='error';mesh.userData.vfxAssetError=String(sequence.error?.message||sequence.error);return;}
      if(!sequence.texture)return;
      map=sequence.texture.clone();
      map.repeat.set(1/columns,1/rows);
      material.map=map; material.needsUpdate=true;
      mesh.userData.ownedVfxTexture=map;
      mesh.userData.vfxLoadState='loaded';
    };
    const setFrame=progress=>{
      attachTexture();
      if(!map)return;
      const frame=Math.min(columns*rows-1,Math.floor(progress*columns*rows));
      const col=frame%columns,row=Math.floor(frame/columns);
      map.offset.set(col/columns,1-(row+1)/rows);
      mesh.userData.vfxFrame=frame;
    };
    this.addEffect(mesh,dur,e=>{
      const progress=Math.min(1,e.t/e.dur);
      setFrame(progress);
      const fadeIn=Math.min(1,progress/.055);
      const fadeOut=progress>.91?Math.max(0,(1-progress)/.09):1;
      material.opacity=fadeIn*fadeOut;
      const pulse=1+.035*Math.sin(progress*Math.PI);
      mesh.scale.set(pulse,pulse,1);
    });
    attachTexture();
  }

  // AI-authored horizontal beam strip, projected onto the ground so a long
  // ultimate stays readable from the overhead camera and does not replace hit logic.
  castBeamSequence(x0,z0,x1,z1,path,width,dur,columns=4,rows=4,alphaTest=.5){
    this.call('castBeamSequence',[x0,z0,x1,z1,path,width,dur,columns,rows,alphaTest]);
    const dx=x1-x0,dz=z1-z0,length=Math.hypot(dx,dz);
    if(length<.05)return;
    const material=new THREE.MeshBasicMaterial({
      transparent:true,opacity:0,alphaTest,depthWrite:false,side:THREE.DoubleSide,
      blending:THREE.AdditiveBlending,toneMapped:false,
    });
    const root=new THREE.Group();
    root.position.set((x0+x1)*.5,.155,(z0+z1)*.5);
    const yaw=Math.atan2(-dz,dx);
    root.rotation.y=yaw;
    root.renderOrder=5;
    root.userData.vfxAsset=path;
    root.userData.vfxLoadState='loading';
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(length,width),material);
    mesh.rotation.x=-Math.PI/2;
    root.add(mesh);
    const previousSequence=vfxSequenceTextures.get(path);
    root.userData.vfxTextureWasPreloaded=!!previousSequence?.texture;
    const sequence=previousSequence||vfxSequenceTexture(path);
    let map=null;
    const attachTexture=()=>{
      if(map||root.userData.disposed)return;
      if(sequence.error){root.userData.vfxLoadState='error';root.userData.vfxAssetError=String(sequence.error?.message||sequence.error);return;}
      if(!sequence.texture)return;
      map=sequence.texture.clone();
      map.repeat.set(1/columns,1/rows);
      material.map=map;material.needsUpdate=true;
      mesh.userData.ownedVfxTexture=map;
      root.userData.vfxLoadState='loaded';
    };
    const setFrame=progress=>{
      attachTexture();
      if(!map)return;
      const frame=Math.min(columns*rows-1,Math.floor(progress*columns*rows));
      const col=frame%columns,row=Math.floor(frame/columns);
      map.offset.set(col/columns,1-(row+1)/rows);
      root.userData.vfxFrame=frame;
    };
    this.addEffect(root,dur,e=>{
      const progress=Math.min(1,e.t/e.dur);
      setFrame(progress);
      const fadeIn=Math.min(1,progress/.08);
      const fadeOut=progress>.82?Math.max(0,(1-progress)/.18):1;
      material.opacity=fadeIn*fadeOut;
      mesh.scale.y=1+.025*Math.sin(progress*Math.PI);
    });
    attachTexture();
  }

  castSigil(x,z,color,radius=1,dur=.58){
    const root=new THREE.Group(); root.position.set(x,.105,z); root.renderOrder=6;
    const mat=()=>new THREE.MeshBasicMaterial({color,transparent:true,opacity:.9,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,toneMapped:false});
    const outer=new THREE.Mesh(new THREE.TorusGeometry(.94,.025,5,64),mat()); outer.rotation.x=Math.PI/2; root.add(outer);
    const inner=new THREE.Mesh(new THREE.TorusGeometry(.66,.014,4,48),mat()); inner.rotation.x=Math.PI/2; root.add(inner);
    const hexGeo=new THREE.BufferGeometry(); const pts=[];
    for(let i=0;i<6;i++){const a=i*Math.PI/3;pts.push(new THREE.Vector3(Math.cos(a)*.69,.018,Math.sin(a)*.69));const b=(i+1)*Math.PI/3;pts.push(new THREE.Vector3(Math.cos(b)*.69,.018,Math.sin(b)*.69));pts.push(new THREE.Vector3(Math.cos(a)*.53,.018,Math.sin(a)*.53));pts.push(new THREE.Vector3(Math.cos(a)*.69,.018,Math.sin(a)*.69));}
    hexGeo.setFromPoints(pts); const lines=new THREE.LineSegments(hexGeo,mat()); root.add(lines);
    const shards=[];
    for(let i=0;i<3;i++){const shard=new THREE.Mesh(new THREE.OctahedronGeometry(.12,0),mat());shard.position.set(Math.cos(i*Math.PI*2/3)*.87,.22,Math.sin(i*Math.PI*2/3)*.87);root.add(shard);shards.push(shard);}
    root.scale.setScalar(.74*radius); this.scene.add(root);
    this.effects.push({mesh:root,t:0,dur,onUpdate:e=>{const k=Math.min(1,e.t/dur);root.scale.setScalar(radius*(.74+.26*k));root.rotation.y=e.t*(.8);outer.rotation.z=e.t*.8;inner.rotation.z=-e.t*1.4;for(let i=0;i<shards.length;i++){const a=e.t*(1.3+i*.12)+i*Math.PI*2/3;shards[i].position.set(Math.cos(a)*.87,.2+Math.sin(e.t*8+i)*.045,Math.sin(a)*.87);}root.traverse(o=>{if(o.material)o.material.opacity=.9*(1-k)*(1-k);});}});
  }

  castStart(x,y,z,yaw,color,style='arcane',hero='generic',key='q'){
    this.call('castStart',[x,y,z,yaw,color,style,hero,key]);
    const ult=key==='r',radius=ult?1.36:1;
    const [charge,release]=heroSkillVfx(hero,key);
    if(style==='arcane'||key==='r'||key==='w')this.castSigil(x,z,color,radius,ult?.86:.58);
    this.castSprite(x,y+.35,z,yaw,color,charge,style === 'melee' ? 1.45 : style === 'ranged' ? 2.1 : 1.1, ult ? 0.48 : 0.38, -0.14);
    this.shockRing(x,z,ult?1.32:.94,color,ult?.58:.40);
    const leadX=x+Math.sin(yaw)*(style==='melee'?1.1:.55),leadZ=z+Math.cos(yaw)*(style==='melee'?1.1:.55);
    this.castSprite(leadX,y+.42,leadZ,yaw,color,release,ult?1.75:style==='ranged'?2.25:1.02,.42,.08);
    if(ult){this.castSprite(x,y+.48,z,yaw,color,'twirl_01',1.75,.56,.1);this.shockRing(x,z,2.05,color,.72);}
  }

  castRelease(x,y,z,yaw,color,style='arcane',hero='generic',key='q'){
    this.call('castRelease',[x,y,z,yaw,color,style,hero,key]);
    const ult=key==='r',scale=ult?1.4:1;
    const [,release,impact]=heroSkillVfx(hero,key);
    this.castSprite(x,y+.38,z,yaw,color,release,(style==='melee'?2.0:style==='ranged'?2.0:1.02)*scale,ult?0.56:0.42,style==='melee'?-.35:.10);
    // Author the contact as two layered CC0 sprite sheets; no generic code-dot
    // burst is used for the primary player skill release.
    this.castSprite(x,y+.28,z,yaw,color,impact,(style==='melee'?1.22:.92)*scale,ult?.48:.34,0);
    if(style==='melee'){
      this.arc(x,z,yaw,ult?4:3.25,Math.PI*.5,.42,color);
      const fx=Math.sin(yaw),fz=Math.cos(yaw);this.castSprite(x+fx*1.15,y+.28,z+fz*1.15,yaw,color,impact,ult?2.15:1.45,.38,-.3);
    } else if(style==='ranged') {
      this.castSprite(x+Math.sin(yaw)*.95,y+.42,z+Math.cos(yaw)*.95,yaw,color,impact,ult?1.15:.98,.30,.08);
    } else {
      this.castSigil(x,z,color,ult?1.22:.78,ult?.62:.38);
      this.castSprite(x,y+.12,z,yaw,color,impact,ult?1.85:1.24,.48,.12);
    }
    if(ult){this.flash(x,y,z,1.85,.22,color,.58);this.shockRing(x,z,1.85,color,.5);}
  }

  skillImpact(x,y,z,color,scale=1){
    this.call('skillImpact',[x,y,z,color,scale]);
    const spin=Math.random()*Math.PI*2;
    this.castSprite(x,y,z,spin,color,'slash_03',1.08*scale,.38,-.12);
    this.castSprite(x,y+.08,z,spin,color,'spark_02',.78*scale,.32,.08);
    this.shockRing(x,z,.82*scale,color,.38);
    this.shockRing(x,z,1.35*scale,color,.24);
    this.flash(x,y,z,1.05*scale,.16,color,.24);
  }

  // 大招/爆炸类特效补一层几何发光核（pixelfx 原始贴花偏稀疏）
  static ORB_IDS = ['holy/smite', 'explosions/plasma-explosion', 'shadow/void-orb', 'explosions/magic-burst', 'arcane/arcane-blast'];

  // ---------- pixelfx 具名特效 ----------
  named(id, x, y, z, o = {}) {
    this.call('named', [id, x, y, z, o]);
    // 无调色板时用柔和主色而非纯白，避免过曝白块；有 color 则按它生成 7 级色阶
    const spawnOpts = { x, y, z, ...o };
    if (!spawnOpts.palette && o.color != null) spawnOpts.palette = ramp(o.color, 0.9);
    const it = this.pfx.spawn(id, spawnOpts);
    if (it && Fx.ORB_IDS.includes(id)) {
      const saved = this.onCall; this.onCall = null;
      const r = (o.fit || 3) * 0.32;
      const col = o.color || (it.tint ? (it.tint[0] << 16) | (it.tint[1] << 8) | it.tint[2] : 0xdfe8ff);
      this.pulseOrb(x, y, z, r, col, Math.min(0.45, it.dur));
      this.onCall = saved;
    }
    return it;
  }

  // ---------- 几何骨架：pixelfx 贴花是稀疏线条画，配一层程序化发光体才够醒目 ----------
  // 膨胀淡出的发光球（爆炸/闪光的核心体积）
  pulseOrb(x, y, z, r, color, dur) {
    // 收敛纯白核心：用 Normal 混合 + 柔和透明度，保留球体形状层次，不再 Additive 过曝成白块
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.NormalBlending, depthWrite: false });
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), mat);
    m.position.set(x, y, z);
    m.renderOrder = 5;
    this.addEffect(m, dur, (e) => {
      const k = Math.min(1, e.t / e.dur);
      m.scale.setScalar(r * (0.35 + 0.85 * k));
      mat.opacity = 0.55 * (1 - k) * (1 - k);
    });
  }

  // 普攻命中火花：一小片向外的碎片 + 快速衰减的亮点，攻速越高触发越密
  spark(x, y, z, color = 0xffd9a0, n = 9) {
    this.particles.burst(x, y, z, color, n, 7, 0.28, 9);
    this.pulseOrb(x, y, z, 0.42, color, 0.14);
  }

  // 地面扩散冲击环（范围提示优先用清楚的环/地面标记）
  shockRing(x, z, r, color, dur) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.11, z);
    m.renderOrder = 4;
    this.addEffect(m, dur, (e) => {
      const k = Math.min(1, e.t / e.dur);
      m.scale.setScalar(Math.max(0.1, r * (0.3 + 0.7 * k)));
      mat.opacity = 0.55 * (1 - k);
    });
  }

  // ---------- 基础特效（pixelfx 贴花 + 几何骨架） ----------
  burst(x, y, z, color, n = 12, speed = 6, life = 0.5, gravity = 6) {
    this.particles.burst(x, y, z, color, n, speed, life, gravity);
    const s = Math.min(1.7, Math.max(0.6, n / 14));
    this.pfx.spawn('impacts/hit-spark', { x, y, z, scale: 0.9 * s, palette: ramp(color) });
    // 命中闪光核：短促、不做联机广播（粒子已广播，几何体是本地即时反馈）
    const saved = this.onCall;
    this.onCall = null;
    this.pulseOrb(x, y, z, 0.5 * s, color, Math.min(0.22, life));
    this.onCall = saved;
  }

  ring(x, z, r0, r1, dur, color, opacity = 0.8) {
    this.call('ring', [x, z, r0, r1, dur, color, opacity]);
    const saved = this.onCall; this.onCall = null;
    this.shockRing(x, z, r1, color, Math.max(0.4, dur));
    this.onCall = saved;
  }

  disc(x, z, r, dur, color, opacity = 0.6) {
    this.call('disc', [x, z, r, dur, color, opacity]);
    this.pfx.spawn('arcane/rune-circle', {
      x, y: 0.09, z, mode: 'ground', fit: r * 2.2, life: Math.max(0.5, dur), palette: ramp(color), fade: 0.2,
    });
  }

  flash(x, y, z, r, dur, color, opacity = 0.9) {
    this.call('flash', [x, y, z, r, dur, color, opacity]);
    // 大范围闪光用聚拢的 small-explosion：plasma-explosion 的 color 层含大片纯白实心区，
    // 放大后会变成评审指出的「方形过曝白块」。体积感交给下面的几何发光球。
    const id = r > 3 ? 'explosions/small-explosion' : 'impacts/blunt-hit';
    this.pfx.spawn(id, { x, y, z, fit: Math.max(1.4, r * 1.5), life: Math.max(0.25, dur * 1.2), palette: ramp(color) });
    const saved = this.onCall; this.onCall = null;
    this.pulseOrb(x, y, z, Math.max(0.6, r * 0.55), color, Math.max(0.3, dur));
    if (r > 2.5) this.shockRing(x, z, r * 1.1, color, Math.max(0.35, dur * 1.2));
    this.onCall = saved;
  }

  beam(x0, y0, z0, x1, y1, z1, width, dur, color) {
    this.call('beam', [x0, y0, z0, x1, y1, z1, width, dur, color]);
    this.pfx.spawn('projectiles/laser-bolt', {
      mode: 'beam', x: x0, y: y0, z: z0, to: { x: x1, y: y1, z: z1 },
      width: Math.max(0.5, width * 1.6), life: Math.max(0.25, dur * 1.2), palette: ramp(color), additive: true,
    });
  }

  // 近战扇形：地面方向性火花
  arc(x, z, yaw, radius, halfAngle, dur, color) {
    this.call('arc', [x, z, yaw, radius, halfAngle, dur, color]);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.pfx.spawn('impacts/hit-spark', {
      x: x + fx * radius * 0.45, y: 0.1, z: z + fz * radius * 0.45, mode: 'ground', yaw,
      fit: Math.max(2, radius * 1.9), life: Math.max(0.3, dur * 1.6), palette: ramp(color),
    });
  }

  // A clean, non-particle celestial strike for Garen's ultimate. Layered
  // tapered meshes keep the impact readable at the game's steep camera angle.
  divineStrike(x, z, color = 0xffe27a, dur = 1.05) {
    this.call('divineStrike', [x, z, color, dur]);
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    root.renderOrder = 6;
    const makeMat = (tint, opacity) => new THREE.MeshBasicMaterial({
      color: tint, transparent: true, opacity, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    const shellMat = makeMat(color, .42), coreMat = makeMat(0xffdc75, .52), shardMat = makeMat(color, .78);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(.16, .82, 9.2, 9, 1, true), shellMat);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(.06, .34, 8.6, 8, 1, true), coreMat);
    shell.position.y = core.position.y = 4.6;
    root.add(shell, core);
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(.62, 0), coreMat);
    crown.position.y = 8.85;
    root.add(crown);
    const shards = [];
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      const shard = new THREE.Mesh(new THREE.ConeGeometry(.17, .86, 4), shardMat);
      shard.position.set(Math.cos(angle) * .42, 1.1 + (i % 3) * 1.9, Math.sin(angle) * .42);
      shard.rotation.z = Math.PI;
      root.add(shard); shards.push(shard);
    }
    const ground = new THREE.Mesh(new THREE.TorusGeometry(.86, .045, 5, 48), makeMat(0xfff0a4, .82));
    ground.rotation.x = Math.PI / 2;
    ground.position.y = .14;
    root.add(ground);
    this.addEffect(root, dur, e => {
      const p = Math.min(1, e.t / e.dur), rise = Math.min(1, e.t / .16);
      const fade = (1 - p) * (1 - p);
      shell.scale.y = core.scale.y = rise;
      shell.position.y = core.position.y = 4.6 * rise;
      crown.scale.setScalar(.25 + .75 * rise);
      crown.position.y = 8.85 * rise;
      shellMat.opacity = .42 * fade; coreMat.opacity = .52 * fade; shardMat.opacity = .78 * fade;
      ground.scale.setScalar(.9 + p * 4.8);
      ground.material.opacity = .82 * fade;
      for (let i = 0; i < shards.length; i++) {
        const a = i * Math.PI / 3 + e.t * .55, r = .42 + rise * .45;
        shards[i].position.set(Math.cos(a) * r, (1.1 + (i % 3) * 1.9) * rise, Math.sin(a) * r);
        shards[i].rotation.y = a;
      }
    });
  }

  // ---------- 敌方技能预警（几何进度圈 + pixelfx 法阵） ----------
  telegraphCircle(x, z, r, dur, color = 0xff3b30) {
    const g = new THREE.Group();
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
    const edge = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    const prog = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }));
    for (const m of [fill, edge, prog]) {
      m.rotation.x = -Math.PI / 2;
      g.add(m);
    }
    fill.scale.setScalar(r);
    edge.scale.setScalar(r);
    g.position.set(x, 0.09, z);
    g.renderOrder = 2;
    this.call('telegraphCircle', [x, z, r, dur, color]);
    this.addEffect(g, dur, (e) => {
      const k = Math.min(1, e.t / e.dur);
      prog.scale.setScalar(Math.max(0.01, r * k));
      g.userData.progress = k;
    });
    this.pfx.spawn('arcane/rune-circle', { x, y: 0.1, z, mode: 'ground', fit: r * 2.1, life: dur, palette: ramp(color), fade: 0.12 });
    return g;
  }

  telegraphRect(x, z, yaw, width, length, dur, color = 0xff3b30) {
    const g = new THREE.Group();
    const mk = (op) => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide }));
    const base = mk(0.12);
    const prog = mk(0.26);
    for (const m of [base, prog]) {
      m.rotation.x = -Math.PI / 2;
      g.add(m);
    }
    base.scale.set(width, length, 1);
    base.position.z = length / 2;
    // 描边
    const hw = width / 2;
    const pts = [new THREE.Vector3(-hw, 0, 0), new THREE.Vector3(hw, 0, 0), new THREE.Vector3(hw, 0, length), new THREE.Vector3(-hw, 0, length)];
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    g.add(edge);
    g.position.set(x, 0.09, z);
    g.rotation.y = yaw;
    g.renderOrder = 2;
    this.call('telegraphRect', [x, z, yaw, width, length, dur, color]);
    this.addEffect(g, dur, (e) => {
      const k = Math.min(1, e.t / e.dur);
      prog.scale.set(width, Math.max(0.01, length * k), 1);
      prog.position.z = (length * k) / 2;
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.pfx.spawn('shadow/hex-sigil', {
      x: x + fx * length * 0.5, y: 0.1, z: z + fz * length * 0.5, mode: 'ground', yaw,
      fit: Math.max(width, Math.min(length, width * 2.4)) * 1.5, life: dur, palette: ramp(color), fade: 0.12,
    });
    return g;
  }

  addEffect(mesh, dur, onUpdate) {
    const e = { mesh, t: 0, dur, onUpdate };
    this.effects.push(e);
    this.scene.add(mesh);
    return e;
  }

  // ---------- DOM 标签 ----------
  getLabel() {
    let el = this.labelPool.pop();
    if (!el) el = document.createElement('div');
    // 池里的元素在 releaseLabel 时被移出了 DOM，复用时必须重新挂回，
    // 否则 clear() 之后所有飘字都会"创建成功但屏幕上不显示"。
    if (el.parentNode !== this.overlay) this.overlay.appendChild(el);
    el.style.display = '';
    return el;
  }

  releaseLabel(l) {
    if (l.el.parentNode) l.el.parentNode.removeChild(l.el);
    l.el.className = '';
    l.el.textContent = '';
    this.labelPool.push(l.el);
  }

  // 伤害/治疗飘字
  // 伤害/状态飘字。
  // tag=true 时是"次级标记"（连击/电刑/黑暗收割等），虽然也用 crit 配色但不放大，保持克制。
  text(x, y, z, str, cls = 'dmg', dur = 0.9, tag = false) {
    if (this.labels.length > 60) return;
    const el = this.getLabel();
    const isCrit = cls === 'crit';
    el.className = 'float-text ' + cls + (isCrit && tag ? ' tag' : '');
    el.textContent = str;
    const l = {
      el,
      pos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8),
      t: 0,
      dur: isCrit && !tag ? Math.max(dur, 1.15) : dur,
      vy: isCrit && !tag ? 2.9 : 2.2,
      kind: 'text',
      // 暴击的弹出缩放：0.34s 内 0.42 → 1.22 → 1.0，由内联 transform 驱动
      pop: isCrit && !tag,
    };
    this.labels.push(l);
    return l;
  }

  // 头顶血条（由实体持有，实体移除时调用 removeLabel）
  bar(x, y, z) {
    const el = this.getLabel();
    el.className = 'hp-bar';
    el.innerHTML = '<div class="name"></div><div class="track"><div class="fill"></div><div class="shield"></div></div>';
    const l = {
      el,
      pos: new THREE.Vector3(x, y, z),
      kind: 'bar',
      fill: el.querySelector('.fill'),
      shield: el.querySelector('.shield'),
      name: el.querySelector('.name'),
      t: 0,
      dur: Infinity,
    };
    this.labels.push(l);
    return l;
  }

  removeLabel(l) {
    if (!l || l.dead) return;
    l.dead = true;
    const i = this.labels.indexOf(l);
    if (i >= 0) this.labels.splice(i, 1);
    this.releaseLabel(l);
  }

  update(dt, camera, w, h) {
    this.particles.update(dt);
    this.quarks.update(dt);
    this.pfx.update(dt, camera);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      if (e.onUpdate) e.onUpdate(e);
      if (e.t >= e.dur) {
        e.mesh.userData.disposed=true;
        this.scene.remove(e.mesh);
        e.mesh.traverse((o) => {
          if (o.userData?.ownedVfxTexture) o.userData.ownedVfxTexture.dispose();
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        this.effects.splice(i, 1);
      }
    }
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.t += dt;
      if (l.kind === 'text') {
        l.pos.y += l.vy * dt;
        l.vy *= 0.94;
        if (l.t >= l.dur) {
          this.labels.splice(i, 1);
          this.releaseLabel(l);
          continue;
        }
      }
      if (l.hidden) {
        l.el.style.display = 'none';
        continue;
      }
      tmpV.copy(l.pos).project(camera);
      if (tmpV.z > 1 || tmpV.z < -1) {
        l.el.style.display = 'none';
        continue;
      }
      const rawX = (tmpV.x * 0.5 + 0.5) * w;
      const rawY = (-tmpV.y * 0.5 + 0.5) * h;
      // 用户要求"攻击数字必须在屏幕内，不能超出屏幕"：
      // 目标在画面边缘或镜头外时，之前会直接隐藏（看不到伤害）或飞出边界。
      // 这里改为把飘字位置钳制在安全边距内，并用向内的小箭头提示方向。
      const marginX = 46, marginTop = 34, marginBottom = Math.max(60, h * 0.12);
      const clamped = rawX < marginX || rawX > w - marginX || rawY < marginTop || rawY > h - marginBottom;
      const x = Math.min(w - marginX, Math.max(marginX, rawX));
      const y = Math.min(h - marginBottom, Math.max(marginTop, rawY));
      l.el.style.display = '';
      if (l.kind === 'text') {
        // 暴击弹出：0.34s 回弹缩放。
        // 顺序很重要：先 translate 到屏幕点，再 translate(-50%,-100%) 让元素自身居中，
        // 最后才 scale/rotate —— 这样缩放围绕元素中心，不会把飘字甩到屏幕角落。
        let sc = '';
        if (l.pop) {
          const p = Math.min(1, l.t / 0.34);
          const s = p < 0.55 ? 0.42 + (1.22 - 0.42) * (p / 0.55) : 1.22 - 0.22 * ((p - 0.55) / 0.45);
          sc = ` scale(${s.toFixed(3)}) rotate(${((1 - Math.min(1, l.t / 0.25)) * -7).toFixed(2)}deg)`;
        }
        // 被钳制时字号略微收小，保证在边缘也不溢出容器
        if (clamped && !l._edge) {
          l._edge = true;
          l.el.classList.add('edge');
        } else if (!clamped && l._edge) {
          l._edge = false;
          l.el.classList.remove('edge');
        }
        l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)${sc}`;
        l.el.style.opacity = String(Math.min(1, (l.dur - l.t) * 3));
      } else {
        l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    }
  }

  clear() {
    for (const e of this.effects) {
      e.mesh.userData.disposed=true;
      this.scene.remove(e.mesh);
      e.mesh.traverse((o) => {
        if (o.userData?.ownedVfxTexture) o.userData.ownedVfxTexture.dispose();
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    this.effects.length = 0;
    this.quarks.clear();
    this.pfx.clear();
    for (const l of this.labels.slice()) this.removeLabel(l);
    this.labels.length = 0;
  }

  dispose() {
    this.clear();
    this.quarks.dispose();
    if (this.particles && typeof this.particles.dispose === 'function') this.particles.dispose();
  }
}
