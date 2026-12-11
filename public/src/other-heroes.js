import * as THREE from 'three';
import {kit,recolorHead} from './demacia-heroes.js';

const tube=(points,radius,mat,segments=18)=>new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),segments,radius,7,false),mat);
function taperedTube(points,radius,mat,segments=32,radialSegments=9,profile='taper'){
 const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),frames=curve.computeFrenetFrames(segments,false),positions=[],indices=[];
 for(let i=0;i<=segments;i++){
  const t=i/segments,center=curve.getPointAt(t),r=profile==='fluffy'
   ?radius*(.38+.62*Math.pow(1-t,.52))*(1+.12*Math.sin(Math.PI*t))
   :radius*(1-.94*t);
  for(let j=0;j<=radialSegments;j++){
   const angle=j/radialSegments*Math.PI*2;
   const radial=frames.normals[i].clone().multiplyScalar(Math.cos(angle)).addScaledVector(frames.binormals[i],Math.sin(angle));
   const vertex=center.clone().addScaledVector(radial,r);positions.push(vertex.x,vertex.y,vertex.z);
  }
 }
 for(let i=0;i<segments;i++)for(let j=0;j<radialSegments;j++){
  const a=(radialSegments+1)*i+j,b=(radialSegments+1)*(i+1)+j,c=b+1,d=a+1;indices.push(a,b,d,b,c,d);
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();
 return new THREE.Mesh(geometry,mat);
}
function secondary(root,part,opts){
 if(!root.userData.secondaryParts)root.userData.secondaryParts=[];
 root.userData.secondaryParts.push({part,phase:opts.phase||0,speed:opts.speed||2,rx:opts.rx||0,ry:opts.ry||0,rz:opts.rz||0,y:part.position.y,dy:opts.dy||0});
}
function solidCostumeSurface(node,color){
 const recolor=source=>{const material=source.clone();material.map=null;material.color.setHex(color);material.vertexColors=false;material.roughness=.88;material.metalness=.02;material.needsUpdate=true;return material;};
 node.material=Array.isArray(node.material)?node.material.map(recolor):recolor(node.material);
}

export function makeJinxIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint}=kit(root),head=find('head'),chest=find('chest');
 const blue=mat(0x347fc4),blueLight=mat(0x58a1de),pink=mat(0xd85191),dark=mat(0x292c39),steel=mat(0x8a929a,.36),gold=mat(0xd29a48,.42);
 hide('Rogue_Cape');recolorHead(find('Rogue_Head'),'blueHair');
 root.traverse(n=>{if(n.isMesh&&n.parent?.name.startsWith('handslot'))n.visible=false;});
 root.traverse(n=>{if(n.isMesh&&/Rogue_(Body|Arm|Leg)/.test(n.name))solidCostumeSurface(n,/Leg/.test(n.name)?0x46576b:0x394a5a);});
 if(chest){
  // Pink harness panels and a small hextech clasp bring back Jinx's
  // unmistakable blue-and-magenta outfit after evening out the base cloth.
  panel(chest,pink,[[-.24,.19],[-.16,.24],[-.10,-.12],[-.19,-.17]],.028,[0,0,.36]);
  panel(chest,pink,[[.24,.19],[.16,.24],[.10,-.12],[.19,-.17]],.028,[0,0,.36]);
  mesh(chest,new THREE.OctahedronGeometry(.075,1),blue,[0,.13,.405],[.78,1.12,.48]);
 }
 // Twin woven blue braids hang outside the torso so they stay readable over
 // the dark outfit instead of disappearing behind the shoulders and chest.
 if(head)for(const side of [-1,1]){
  const braidRoot=new THREE.Group();braidRoot.position.set(side*.38,.05,.32);head.add(braidRoot);
  const weave=(phase)=>Array.from({length:17},(_,i)=>{const t=i/16,wave=Math.sin(t*Math.PI*8+phase)*.04;return [side*(.09+.43*t+wave),-1.34*t,.13+Math.cos(t*Math.PI*8+phase)*.035];});
  const core=taperedTube([[0,0,.03],[side*.14,-.34,.07],[side*.28,-.78,.10],[side*.40,-1.23,.13],[side*.44,-1.34,.13]],.12,dark,30,9);core.castShadow=true;braidRoot.add(core);
  for(const [strand,material] of [[0,blue],[Math.PI,blueLight]]){const lock=taperedTube(weave(strand),.067,material,32,7);lock.castShadow=true;braidRoot.add(lock);}
  const tie=mesh(braidRoot,new THREE.TorusGeometry(.074,.020,6,14),pink,[side*.44,-1.25,.13],[1,1,1],[Math.PI/2,0,0]);tie.castShadow=true;
  oval(braidRoot,blueLight,[side*.44,-1.36,.13],[.082,.095,.075]);
  secondary(root,braidRoot,{phase:side*.9,speed:2.4,rx:.07,rz:side*.07,dy:.035});
 }
 // Hextech rocket cannon mounted on the right palm, with three readable barrels.
 const hand=find('handslot.r');
 if(hand){
  const gun=new THREE.Group();gun.name='Jinx_Rocket_Cannon';hand.add(gun);gun.position.set(.02,.02,.12);gun.rotation.x=Math.PI/4;
  // Build the launcher along the hand's forward axis; the prior double X
  // rotation turned its muzzle sideways and made the front read as a shield.
  mesh(gun,new THREE.CylinderGeometry(.15,.20,.88,12),dark,[0,0,.12],[1,1,1],[Math.PI/2,0,0]);
  mesh(gun,new THREE.CylinderGeometry(.205,.175,.18,12),pink,[0,0,.57],[1,1,1],[Math.PI/2,0,0]);
  for(const x of [-.095,-.032,.032,.095])mesh(gun,new THREE.CylinderGeometry(.022,.022,.70,8),steel,[x,.035,.16],[1,1,1],[Math.PI/2,0,0]);
  mesh(gun,new THREE.TorusGeometry(.19,.026,7,16),gold,[0,0,.68]);
  mesh(gun,new THREE.BoxGeometry(.27,.14,.28),pink,[0,-.17,-.11]);
  mesh(gun,new THREE.OctahedronGeometry(.10,1),blue,[0,.17,-.06],[.85,1,.65]);
 }
}

export function makeAhriIdentity(root){
 const {find,mat,mesh,oval,paint,hide}=kit(root),chest=find('chest'),head=find('head');
 const ivory=mat(0xe1d6cb),teal=mat(0x2b6f79),gold=mat(0xc7a35f,.42),pink=mat(0xe79caf),navy=mat(0x314253),hair=mat(0x38271f),hairLight=mat(0x785044),earInner=mat(0xd98f91);
 hide('2H_Staff');hide('Mage_Hat');if(head)recolorHead(find('Mage_Head'),'brown');
 paint('Mage_Body',teal);paint('Mage_Cape',navy);
 if(head){
  // Ahri's long espresso hair frames the fox face; the shared mage head was
  // only a short bob, so add two swept locks that reach her shoulders.
  const hairRoot=new THREE.Group();hairRoot.name='Ahri_Long_Hair';head.add(hairRoot);
  for(const side of [-1,1]){
   const points=[[side*.24,.43,.07],[side*.36,.18,.12],[side*.40,-.12,.14],[side*.34,-.48,.12],[side*.26,-.73,.10]];
   const lock=tube(points,.078,hair,28);lock.castShadow=true;hairRoot.add(lock);
   const shine=tube(points.map(([x,y,z])=>[x-side*.026,y,z+.064]),.016,hairLight,24);hairRoot.add(shine);
  }
  secondary(root,hairRoot,{phase:.6,speed:1.4,rx:.025,rz:.035,dy:.008});
 }
 // Nine spirit tails make a compact raised fan behind the hips. The previous
 // long, nearly horizontal spread read as wings and swallowed the chibi body
 // at the MOBA camera distance, so the ends now curve upward and overlap softly.
 const anchor=find('hips')||chest||root;
 for(let i=0;i<9;i++){
  const u=i/8,side=(u-.5)*.72,fan=Math.sin(u*Math.PI),tipY=.12+fan*1.08,midY=.08+fan*.66,base=new THREE.Group();
  base.position.set(side*.08,-.04,-.22);anchor.add(base);
  const tailColor=i%3===0?pink:ivory;
  const tail=taperedTube([[0,0,-.02],[side*.38,.16,-.30],[side*.82,midY,-.54],[side*1.86,tipY,-.78]],.15+fan*.014,tailColor,52,14,'fluffy');
  tail.castShadow=true;base.add(tail);
  secondary(root,base,{phase:i*.67,speed:1.55+i*.03,rx:.065,ry:side*.065,rz:side*.09,dy:.034});
 }
 if(chest){mesh(chest,new THREE.TorusGeometry(.22,.048,7,18),gold,[0,.12,.02],[1,1,.8],[Math.PI/2,0,0]);oval(chest,teal,[.02,-.09,.29],[.12,.15,.08]);}
 if(head){
  // Curved ear shells with a broad root look like fox ears, not the straight
  // cone spikes used in the first pass. The warm inset stays on the front face.
  for(const side of [-1,1]){
   const outer=new THREE.Shape();
   outer.moveTo(-.16,0);
   outer.bezierCurveTo(-.22,.28,-.14,.68,0,.94);
   outer.bezierCurveTo(.15,.70,.23,.28,.16,0);
   outer.bezierCurveTo(.07,-.06,-.07,-.06,-.16,0);
   const ear=mesh(head,new THREE.ExtrudeGeometry(outer,{depth:.085,bevelEnabled:true,bevelSize:.025,bevelThickness:.018,bevelSegments:2,steps:1}),hairLight,[side*.36,.54,.16]);
   ear.name=`Ahri_Fox_Ear_${side}`;
   ear.rotation.z=-side*.12;
   const innerShape=new THREE.Shape();
   innerShape.moveTo(-.075,.10);innerShape.bezierCurveTo(-.12,.33,-.055,.59,0,.76);
   innerShape.bezierCurveTo(.07,.56,.13,.30,.075,.10);innerShape.quadraticCurveTo(0,.04,-.075,.10);
   const inner=mesh(head,new THREE.ShapeGeometry(innerShape,12),earInner,[side*.36,.54,.266]);
   inner.name=`Ahri_Fox_Ear_Inset_${side}`;
   inner.rotation.z=-side*.12;
   inner.material.side=THREE.DoubleSide;
  }
 }
}

export function makeAnnieIdentity(root){
 const {find,mat,mesh,oval,hide,paint}=kit(root),head=find('head'),chest=find('chest');
 hide('Rogue_Cape');if(head)recolorHead(find('Rogue_Head'),'auburn');
 const red=mat(0xb73932),hair=mat(0x87402f),gold=mat(0xd6a24f,.38),violet=mat(0x674060),fur=mat(0x744331),ember=mat(0xff833c,.18);
 root.traverse(n=>{if(n.isMesh&&n.parent?.name.startsWith('handslot'))n.visible=false;if(n.isMesh&&/Rogue_(Body|Arm|Leg)/.test(n.name))solidCostumeSurface(n,/Leg/.test(n.name)?0x4f4050:0x725268);});
 if(head){
  // Warm auburn side locks and a visible ribbon band make Annie's child-mage
  // silhouette distinct from the shared short-haired rogue head.
  for(const side of [-1,1]){
   oval(head,hair,[side*.34,.13,-.01],[.12,.13,.11]);
   const lock=tube([[side*.33,.10,-.04],[side*.43,-.04,-.07],[side*.45,-.24,-.08],[side*.36,-.48,-.02]],.064,hair,20);lock.castShadow=true;head.add(lock);
   const tie=mesh(head,new THREE.OctahedronGeometry(.075,0),red,[side*.34,.13,.055],[.92,.72,.64]);tie.name=`Annie_Hair_Tie_${side}`;
  }
  const band=new THREE.Shape();band.moveTo(-.30,.43);band.quadraticCurveTo(0,.48,.30,.43);band.lineTo(.27,.34);band.quadraticCurveTo(0,.39,-.27,.34);band.closePath();
  mesh(head,new THREE.ExtrudeGeometry(band,{depth:.035,bevelEnabled:true,bevelSize:.012,bevelThickness:.008,bevelSegments:1}),red,[0,0,.335]);
  mesh(head,new THREE.OctahedronGeometry(.075,1),gold,[0,.405,.38],[.9,1.2,.48]);
 }
 if(chest){
  paint('Rogue_Body',violet);
  mesh(chest,new THREE.TorusGeometry(.23,.06,7,16),gold,[0,.12,.01],[1,1,.8],[Math.PI/2,0,0]);
  const dress=new THREE.Shape();dress.moveTo(-.19,.17);dress.lineTo(.19,.17);dress.lineTo(.25,-.30);dress.lineTo(.38,-.68);dress.lineTo(.18,-.60);dress.lineTo(0,-.74);dress.lineTo(-.18,-.60);dress.lineTo(-.38,-.68);dress.lineTo(-.25,-.30);dress.closePath();
  mesh(chest,new THREE.ExtrudeGeometry(dress,{depth:.035,bevelEnabled:true,bevelSegments:2,bevelSize:.025,bevelThickness:.018}),red,[0,-.04,.33]);
  mesh(chest,new THREE.OctahedronGeometry(.10,1),gold,[0,.04,.385],[.85,1.1,.5]);
 }
 // Little ember familiar, sized as a shoulder companion rather than a second rig.
 ember.emissive=new THREE.Color(0xff5428);ember.emissiveIntensity=.9;
 const bear=new THREE.Group();bear.name='Tibbers_Familiar';bear.position.set(-.50,.03,.54);bear.scale.setScalar(1.25);(chest||root).add(bear);
 const ball=(r,p,s=[1,1,1],m=fur)=>{const o=mesh(bear,new THREE.SphereGeometry(r,14,10),m,p,s);o.castShadow=true;return o;};
 // Push the familiar clear of Annie's chest and give it a teddy silhouette
 // that stays legible at the normal third-person camera distance.
 ball(.19,[0,0,0],[.88,1.08,.78]);ball(.145,[0,.22,.025],[1,1,.9]);
 for(const x of [-1,1]){ball(.073,[x*.115,.32,.01],[1,.9,.8]);ball(.022,[x*.058,.245,.15],[1,1,.55],ember);}
 ball(.055,[0,.18,.15],[1.15,.82,.72],gold);
 ball(.075,[-.18,-.055,.01],[.9,1,.8]);ball(.075,[.18,-.055,.01],[.9,1,.8]);
 ball(.075,[-.09,-.19,.02],[1,.85,.85]);ball(.075,[.09,-.19,.02],[1,.85,.85]);
 ball(.065,[0,.17,.165],[1.1,.75,.62],ember);
 bear.traverse(n=>{if(n.isMesh){n.castShadow=false;n.receiveShadow=false;}});
 secondary(root,bear,{phase:1.2,speed:2.8,rx:.025,rz:.045,dy:.014});
}

export function makeLeonaIdentity(root){
 const {find,mat,mesh,hide,paint,alignLocalAxes}=kit(root),gold=mat(0xd3a441,.52),ivory=mat(0xe2d6ad,.22),steel=mat(0x738291,.42),red=mat(0x823f42),hairMat=mat(0xc38c3f);
 hairMat.roughness=.96;
 paint('Knight_Cape',red);paint('Knight_Body',gold);hide('2H_Sword');hide('Knight_Helmet');
 recolorHead(find('Knight_Head'),'blond');
 root.traverse(n=>{if(!n.isMesh||!n.material)return;const name=(n.material.name||'').toLowerCase();if(/plate|iron|steel|mail|gilt|gold|brass/.test(name)){n.material=n.material.clone();n.material.color.setHex(0xb8995e);n.material.metalness=.52;n.material.roughness=.47;}});
 const blade=find('1H_Sword');if(blade)blade.material=ivory;
 const shield=find('handslot.l');if(shield){
  const disc=new THREE.Group();disc.name='Leona_Solar_Shield';shield.add(disc);alignLocalAxes(disc,shield);disc.position.set(0,.02,.16);disc.rotation.z=-.12;
  mesh(disc,new THREE.CylinderGeometry(.39,.39,.10,12),gold,[0,0,0],[1,.46,1],[Math.PI/2,0,0]);
  mesh(disc,new THREE.CylinderGeometry(.29,.29,.115,12),ivory,[0,0,.012],[1,.46,1],[Math.PI/2,0,0]);
  // The edge-only shield read like a hollow ring at the front camera angle.
  // Add a forward-facing enamel face and a raised solar crest to make its
  // round shield silhouette unmistakable while preserving the hand attachment.
  const faceMat=ivory.clone();faceMat.side=THREE.DoubleSide;
  mesh(disc,new THREE.CircleGeometry(.275,16),faceMat,[0,0,.085]);
  const sun=new THREE.Shape();
  for(let i=0;i<16;i++){
   const a=-Math.PI/2+i*Math.PI/8,r=i%2===0?.19:.12,x=Math.cos(a)*r,y=Math.sin(a)*r;
   if(i===0)sun.moveTo(x,y);else sun.lineTo(x,y);
  }
  sun.closePath();
  mesh(disc,new THREE.ExtrudeGeometry(sun,{depth:.025,bevelEnabled:true,bevelSize:.008,bevelThickness:.008,bevelSegments:1,steps:1}),gold,[0,0,.09]);
  mesh(disc,new THREE.OctahedronGeometry(.07,1),ivory,[0,0,.14],[.8,1.2,.5]);
  for(const side of [-1,1])mesh(disc,new THREE.ConeGeometry(.12,.36,6),gold,[0,side*.32,.01],[1,1,1],[0,0,side===1?0:Math.PI]);
 }
 const head=find('head');if(head){
  // Cover the crown with a true hair cap and a defined hairline. The previous
  // shallow dome read as a smooth helmet shell in the selection portrait.
  mesh(head,new THREE.SphereGeometry(1,24,16,0,Math.PI*2,0,1.12),hairMat,[0,.44,-.08],[.43,.285,.40]);
  const fringe=new THREE.Shape();fringe.moveTo(-.33,.48);fringe.quadraticCurveTo(-.20,.60,-.02,.54);fringe.quadraticCurveTo(.19,.53,.34,.42);fringe.lineTo(.25,.28);fringe.quadraticCurveTo(.12,.36,.04,.30);fringe.quadraticCurveTo(-.12,.36,-.23,.27);fringe.closePath();
  mesh(head,new THREE.ExtrudeGeometry(fringe,{depth:.045,bevelEnabled:true,bevelSegments:2,bevelSize:.018,bevelThickness:.012}),hairMat,[0,0,.34]);
  // Three fine swept locks break up the helmet-like top edge and tie the
  // crown into the front fringe at the game's camera scale.
  const highlight=mat(0xe1ad58);highlight.roughness=.98;
  for(const side of [-1,0,1]){
   const strand=tube([[side*.20,.53,.365],[side*.13,.47,.388],[side*.04,.39,.397],[-side*.02,.31,.39]],.018,highlight,14);
   head.add(strand);
  }
  for(const side of [-1,1]){
   const lock=new THREE.Shape();lock.moveTo(side*.24,.55);lock.quadraticCurveTo(side*.47,.32,side*.38,-.18);lock.lineTo(side*.28,-.30);lock.quadraticCurveTo(side*.31,.12,side*.18,.39);lock.closePath();
   const strand=mesh(head,new THREE.ExtrudeGeometry(lock,{depth:.075,bevelEnabled:true,bevelSegments:2,bevelSize:.018,bevelThickness:.014}),hairMat,[0,0,-.12]);strand.rotation.y=side*.17;
   const curl=tube([[side*.29,.40,.16],[side*.40,.19,.20],[side*.43,-.04,.17],[side*.38,-.30,.10],[side*.29,-.43,.00]],.032,hairMat,24);curl.castShadow=true;head.add(curl);
  }
  // A pair of layered back locks gives Leona long warrior hair without the
  // moustache-like front curls seen in the earlier front-view silhouette.
  const backHair=new THREE.Group();backHair.name='Leona_Swept_Back_Hair';backHair.position.set(0,.12,-.38);head.add(backHair);
  const ponytailPoints=[[0,.42,-.08],[.02,.20,-.14],[.08,-.03,-.19],[.02,-.31,-.18],[-.07,-.52,-.12]];
  const ponytail=taperedTube(ponytailPoints,.17,hairMat,36,11,'fluffy');
  ponytail.name='Leona_Back_Ponytail';ponytail.castShadow=true;backHair.add(ponytail);
  const ponytailShine=tube(ponytailPoints.map(([x,y,z])=>[x-.055,y,z-.035]),.018,highlight,24);
  backHair.add(ponytailShine);
  mesh(backHair,new THREE.TorusGeometry(.17,.025,6,16),gold,[0,.19,-.14],[1,.72,.7],[Math.PI/2,0,0]);
  for(const side of [-1,1]){
   // Keep the lower locks outside the cape silhouette so long hair remains
   // readable from the normal rear camera instead of disappearing behind it.
   const points=[[side*.18,.42,-.10],[side*.30,.22,-.13],[side*.42,.02,-.17],[side*.48,-.20,-.18],[side*.44,-.39,-.14]];
   const lock=taperedTube(points,.13,hairMat,30,10,'fluffy');lock.castShadow=true;backHair.add(lock);
   const shine=tube(points.map(([x,y,z])=>[x-side*.032,y,z+.055]),.014,highlight,22);backHair.add(shine);
  }
  mesh(backHair,new THREE.TorusGeometry(.16,.035,6,16),gold,[0,.04,.02],[1,.7,.75],[Math.PI/2,0,0]);
  secondary(root,backHair,{phase:.35,speed:1.35,rx:.035,rz:.04,dy:.012});
  mesh(head,new THREE.TorusGeometry(.25,.042,7,18),gold,[0,.62,.03],[1,.54,.92],[Math.PI/2,0,0]);
  mesh(head,new THREE.OctahedronGeometry(.085,1),ivory,[0,.63,.29],[.72,1.25,.48]);
  for(const side of [-1,1]){const ray=mesh(head,new THREE.ConeGeometry(.045,.20,5),gold,[side*.20,.65,.24]);ray.rotation.z=-side*.42;}
 }
}
