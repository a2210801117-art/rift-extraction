import * as THREE from 'three';

export function kit(root){
 const find=n=>root.getObjectByName(n.replaceAll('.',''))||root.getObjectByName(n);
 const alignLocalAxes=(child,parent)=>{root.updateMatrixWorld(true);const parentQ=new THREE.Quaternion(),rootQ=new THREE.Quaternion();parent.getWorldQuaternion(parentQ);root.getWorldQuaternion(rootQ);child.quaternion.copy(parentQ.invert().multiply(rootQ));};
 const mat=(color,metalness=.04)=>new THREE.MeshStandardMaterial({color,metalness,roughness:metalness>.1?.48:.8});
 const mesh=(p,g,m,pos=[0,0,0],scale=[1,1,1],rot=[0,0,0])=>{const o=new THREE.Mesh(g,m);o.position.set(...pos);o.scale.set(...scale);o.rotation.set(...rot);o.castShadow=true;p.add(o);return o;};
 const oval=(p,m,pos,scale)=>mesh(p,new THREE.SphereGeometry(1,16,10),m,pos,scale);
 const panel=(p,m,pts,depth,pos=[0,0,0])=>{const s=new THREE.Shape();pts.forEach(([x,y],i)=>i?s.lineTo(x,y):s.moveTo(x,y));s.closePath();return mesh(p,new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSize:.018,bevelThickness:.014,bevelSegments:1,steps:1}),m,pos);};
 const hide=n=>{const o=find(n);if(o)o.visible=false;};
 const paint=(n,m)=>{const o=find(n);if(o)o.material=m;};
 return {find,mat,mesh,oval,panel,hide,paint,alignLocalAxes};
}

// Preserve the source atlas's UV color regions; replace only selected pigments.
// This samples an existing complete texture, with no CG projection or background.
export function recolorHead(node,mode='blond'){
 const tex=node?.material?.map;if(!tex?.image)return;
 const img=tex.image,canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,img.width,img.height).data;
 const geo=node.geometry.clone(),uv=geo.getAttribute('uv'),positions=geo.getAttribute('position'),colors=new Float32Array(uv.count*3),c=new THREE.Color();
 let top=-Infinity;for(let i=0;i<positions.count;i++)top=Math.max(top,positions.getY(i));
 for(let i=0;i<uv.count;i++){
  const x=Math.min(img.width-1,Math.max(0,Math.floor(uv.getX(i)*img.width))),y=Math.min(img.height-1,Math.max(0,Math.floor(uv.getY(i)*img.height))),p=(y*img.width+x)*4;
  let r=data[p]/255,g=data[p+1]/255,b=data[p+2]/255;
  if(mode==='brown' && positions.getY(i)>top-.47){r=.24;g=.15;b=.11;}
  else if(mode==='auburn' && positions.getY(i)>top-.47){r=.50;g=.16;b=.085;}
  else if((mode==='blond'||mode==='blondShort')&&r>.18&&r>g*1.5&&b<g*.85){const v=Math.max(.25,(r+g+b)/3);r=Math.min(1,v*1.7+.22);g=Math.min(.88,v*1.30+.16);b=v*.52+.07;if(mode==='blondShort'&&positions.getY(i)<top-.67)positions.setY(i,top-.67);}
  else if(mode==='blueHair'&&r>.18&&r>g*1.35&&b<g*.9){r=.055;g=.23;b=.62;}
  else if(mode==='frost'&&g>r*1.13&&g>b*1.08){r=.13;g=.18;b=.30;}
  else if(mode==='frost'&&r>.18&&r>g*1.5&&b<g*.85){r=.86;g=.90;b=.93;}
  c.setRGB(r,g,b,THREE.SRGBColorSpace);c.toArray(colors,i*3);
 }
 geo.setAttribute('color',new THREE.BufferAttribute(colors,3));node.geometry=geo;
 node.material=node.material.clone();node.material.map=null;node.material.color.setHex(0xffffff);node.material.vertexColors=true;
 node.material.roughness=.84;node.material.metalness=0;
}

// Repaint one atlas color family without flattening gloves, skin or seams.
// Used where a shared archetype leaves a green sleeve on a blue-costumed hero.
export function recolorAtlasRegion(node, targetHex, matches){
 const tex=node?.material?.map,uv=node?.geometry?.getAttribute('uv');
 if(!tex?.image||!uv)return false;
 const img=tex.image,canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);
 const data=ctx.getImageData(0,0,img.width,img.height).data;
 const geometry=node.geometry.clone(),colors=new Float32Array(uv.count*3),source=new THREE.Color(),target=new THREE.Color(targetHex);
 for(let i=0;i<uv.count;i++){
  const x=Math.min(img.width-1,Math.max(0,Math.floor(uv.getX(i)*img.width))),y=Math.min(img.height-1,Math.max(0,Math.floor(uv.getY(i)*img.height))),p=(y*img.width+x)*4;
  source.setRGB(data[p]/255,data[p+1]/255,data[p+2]/255,THREE.SRGBColorSpace);
  if(matches(source)){
   const lum=Math.max(.6,Math.min(1.25,source.getHSL({}).l*1.55));source.copy(target).multiplyScalar(lum);
  }
  source.toArray(colors,i*3);
 }
 geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));node.geometry=geometry;
 const recolor=material=>{const copy=material.clone();copy.map=null;copy.color.setHex(0xffffff);copy.vertexColors=true;copy.roughness=.86;copy.metalness=0;copy.needsUpdate=true;return copy;};
 node.material=Array.isArray(node.material)?node.material.map(recolor):recolor(node.material);
 return true;
}

// Remove separate badges, belt pouches and buckles before fitting a new tabard.
// Keep the connected torso surface and all its skin weights.
export function stripLooseDetails(node){
 if(!node)return;
 const geo=node.geometry.clone(),pos=geo.getAttribute('position'),idx=geo.getIndex();if(!idx)return;
 const parent=Array.from({length:pos.count},(_,i)=>i),points=new Map();
 const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
 const join=(a,b)=>{parent[find(a)]=find(b);};
 for(let i=0;i<pos.count;i++){const key=[pos.getX(i),pos.getY(i),pos.getZ(i)].map(v=>Math.round(v*10000)).join(',');if(points.has(key))join(i,points.get(key));else points.set(key,i);}
 for(let i=0;i<idx.count;i+=3){join(idx.getX(i),idx.getX(i+1));join(idx.getX(i),idx.getX(i+2));}
 const components=new Map();
 for(let i=0;i<idx.count;i+=3){const key=find(idx.getX(i));if(!components.has(key))components.set(key,[]);components.get(key).push(idx.getX(i),idx.getX(i+1),idx.getX(i+2));}
 const parts=[...components.values()].sort((a,b)=>b.length-a.length);
 node.userData.bodyComponents=parts.map(p=>p.length/3);
 if(parts.length>1){geo.setIndex(parts[0]);node.geometry=geo;}
}

export function makeGarenIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint}=kit(root);
 const gold=mat(0xc3a861,.46),steel=mat(0xc1c9d0,.42),armSteel=mat(0x78899b,.38),navy=mat(0x294b8b),dark=mat(0x172b4c),gem=mat(0x3978c8,.2),edge=mat(0x7e8b98,.48);
 const helm=find('Knight_Helmet');if(helm){helm.visible=true;helm.material=armSteel;}
 paint('Knight_Cape',navy);paint('Knight_Body',steel);
 // Keep the armored limbs on the same cool steel palette as the breastplate;
 // the source atlas left pale skin-colored bands at the elbows and knees.
 paint('Knight_ArmLeft',armSteel);paint('Knight_ArmRight',armSteel);
 paint('Knight_LegLeft',armSteel);paint('Knight_LegRight',armSteel);
 stripLooseDetails(find('Knight_Body'));recolorHead(find('Knight_Head'),'brown');
 const head=find('head'),chest=find('chest');
 // Broad curved pauldrons: one connected shell per shoulder, with metal rim.
 for(const side of [-1,1]){
  const shoulder=new THREE.Group();shoulder.position.set(side*.42,.09,-.02);chest.add(shoulder);
  const outline=[[-.24,-.12],[-.28,.06],[-.16,.27],[.15,.29],[.30,.12],[.27,-.16],[.04,-.24]];
  panel(shoulder,gold,outline,.27,[0,0,-.12]);
  const inner=panel(shoulder,steel,outline.map(([x,y])=>[x*.86,y*.84]),.28,[0,0,-.105]);
  inner.rotation.z=-side*.09;
  const trimPoints=outline.map(([x,y])=>new THREE.Vector3(x*.93,y*.91,.183));trimPoints.push(trimPoints[0].clone());
  const trim=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trimPoints),48,.012,6,false),gold);shoulder.add(trim);
  // A restrained sapphire badge keeps the armored shoulder readable without
  // turning its heraldic detail into a cartoon face at the normal camera size.
  oval(shoulder,gold,[0,.08,.20],[.105,.105,.03]);
  oval(shoulder,gem,[0,.08,.226],[.069,.075,.025]);
  for(const crestSide of [-1,1]){
   const ray=mesh(shoulder,new THREE.ConeGeometry(.025,.085,5),gold,[crestSide*.09,.17,.19],[1,1,.45],[0,0,-crestSide*.55]);
   ray.castShadow=false;
  }
 }
 // Blue hood/collar and a gold Demacian chest chevron.
 mesh(chest,new THREE.TorusGeometry(.23,.085,8,18),navy,[0,.18,.015],[1,1,.9],[Math.PI/2,0,0]);
 const breast=[[-.27,.18],[-.18,.27],[.18,.27],[.27,.18],[.22,-.10],[.13,-.27],[0,-.33],[-.13,-.27],[-.22,-.10]];
 panel(chest,dark,breast,.065,[0,-.02,.305]);
 panel(chest,steel,breast.map(([x,y])=>[x*.91,y*.91]),.075,[0,-.02,.335]);
 panel(chest,gold,[[-.22,.16],[0,-.06],[.22,.16],[.15,.21],[0,.045],[-.15,.21]],.035,[0,-.045,.42]);
 panel(chest,navy,[[-.15,-.16],[.15,-.16],[.16,-.48],[0,-.61],[-.16,-.48]],.04,[0,-.12,.37]);
 // Layer the waist skirt over the hip seam and give each plate a bright edge.
 for(const side of [-1,1]){
  panel(chest,dark,[[0,.12],[side*.22,.17],[side*.30,-.38],[side*.20,-.56],[side*.06,-.42]],.055,[side*.06,-.34,.22]);
  panel(chest,steel,[[0,.10],[side*.18,.14],[side*.245,-.34],[side*.17,-.46],[side*.055,-.36]],.062,[side*.06,-.34,.25]);
 }
 // A raised blue crest and small edge lights make the breastplate read at game distance.
 const crest=mesh(chest,new THREE.OctahedronGeometry(.12,1),gem,[0,.035,.445],[.78,1.1,.55]);
 crest.rotation.z=Math.PI/4;
 if(head){
  mesh(head,new THREE.TorusGeometry(.20,.027,6,18),gold,[0,.57,-.015],[1,.55,.8],[Math.PI/2,0,0]);
  mesh(head,new THREE.OctahedronGeometry(.055),gem,[0,.59,.13],[.75,1.2,.55]);
 }
 // Keep the authored weapon socket and grip, which are aligned with its animations.
 const sword=find('2H_Sword');if(sword){sword.name='Garen_Demacian_Greatsword';sword.material=steel;sword.scale.multiplyScalar(1.25);sword.position.x+=.22;sword.rotation.z-=.42;}
}

export function makeLuxIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint,alignLocalAxes}=kit(root);
 const white=mat(0xf1ebd9),gold=mat(0xc5a65e,.38),navy=mat(0x24354e),steel=mat(0x9fadc0,.35),light=mat(0xffe9a3,.18);
 light.emissive=new THREE.Color(0xffcf56);light.emissiveIntensity=.42;
 for(const n of ['Rogue_Cape','1H_Crossbow'])hide(n);
 recolorHead(find('Rogue_Head'));
 stripLooseDetails(find('Rogue_Body'));
 paint('Rogue_Body',navy);paint('Rogue_ArmLeft',navy);paint('Rogue_ArmRight',navy);paint('Rogue_LegLeft',navy);paint('Rogue_LegRight',navy);
 const chest=find('chest'),head=find('head');
 // A fitted white center panel replaces the old blanket-wide apron silhouette.
 const tabard=[[-.16,.17],[.16,.17],[.14,-.25],[.19,-.59],[.11,-.76],[0,-.68],[-.11,-.76],[-.19,-.59],[-.14,-.25]];
 panel(chest,gold,tabard,.028,[0,-.03,.36]);panel(chest,white,tabard.map(([x,y])=>[x*.88,y*.96]),.04,[0,-.03,.38]);
 // Split blue-silver coat tails and gold piping restore the uniform's layers.
 for(const side of [-1,1]){
  panel(chest,steel,[[side*.15,.08],[side*.23,.01],[side*.30,-.53],[side*.23,-.63],[side*.16,-.56],[side*.12,-.20]],.026,[0,-.03,.365]);
  panel(chest,gold,[[side*.145,.05],[side*.16,.06],[side*.23,-.58],[side*.21,-.62],[side*.19,-.57]],.012,[0,-.03,.405]);
 }
 // Embroidered sunburst and a faceted focus stone break up the chest panel.
 const sun=mesh(chest,new THREE.OctahedronGeometry(.13,1),light,[0,.04,.435],[.75,1.12,.45]);sun.rotation.z=Math.PI/4;
 for(const side of [-1,1]){
  panel(chest,gold,[[side*.15,-.24],[side*.18,-.27],[side*.23,-.56],[side*.20,-.59]],.025,[0,-.03,.43]);
  panel(chest,navy,[[side*.06,-.39],[side*.09,-.42],[side*.12,-.69],[side*.09,-.72]],.022,[0,-.03,.445]);
 }
 for(const side of [-1,1]){
  const shell=[[-.16,-.09],[-.18,.08],[-.08,.19],[.14,.16],[.22,-.04],[.07,-.16]];
  panel(chest,gold,shell,.21,[side*.36,.03,-.05]);panel(chest,steel,shell.map(([x,y])=>[x*.88,y*.86]),.22,[side*.36,.03,-.035]);
 }
 mesh(head,new THREE.TorusGeometry(.43,.018,5,24),gold,[0,.68,-.02],[1,1,.94],[Math.PI/2,0,0]);
 mesh(head,new THREE.OctahedronGeometry(.075,1),light,[0,.70,.40],[.8,1.1,.5]);
 // Long gold locks continue behind the existing short hair silhouette.
 const blond=mat(0xd7b25c);
 for(const side of [-1,1])panel(head,blond,[[side*.35,.68],[side*.49,.53],[side*.47,-.07],[side*.31,-.23],[side*.29,.33]],.10,[0,0,-.12]);
 const hand=find('handslot.r');
 if(hand){
  const staff=new THREE.Group();staff.name='Lux_Radiant_Staff';hand.add(staff);
  alignLocalAxes(staff,hand);
  staff.userData.keepUpright=true;
  // Keep the prop aligned to the character's upright frame. An extra local Z
  // rotation moved the crystal across Lux's body and broke the staff silhouette.
  mesh(staff,new THREE.CylinderGeometry(.025,.025,1.25,10),gold,[0,-.08,.02]);
  for(const z of [-.86,.42]){
   mesh(staff,new THREE.TorusGeometry(.11,.018,6,16),gold,[0,-.08+z,.02],[1,1,1],[Math.PI/2,0,0]);
   oval(staff,light,[0,-.08+z,.02],[.045,.075,.045]);
  }
  const star=mesh(staff,new THREE.OctahedronGeometry(.17,1),light,[0,.70,.02],[.72,1.25,.72]);
  star.rotation.z=Math.PI/4;
  const halo=mesh(staff,new THREE.TorusGeometry(.245,.024,7,24),gold,[0,.70,.025],[1,.72,1]);
  halo.name='Lux_Sunwheel_Staff_Halo';
  oval(staff,light,[0,.70,.145],[.07,.08,.035]);
  for(let i=0;i<6;i++){
   const a=i*Math.PI/3;
   const ray=mesh(staff,new THREE.ConeGeometry(.038,.17,5),gold,[Math.cos(a)*.205,.70+Math.sin(a)*.15,.025],[1,1,1],[0,0,-a]);
   ray.name=`Lux_Sunwheel_Ray_${i}`;
  }
 }
}
