import * as THREE from 'three';
import {kit,recolorHead,recolorAtlasRegion,stripLooseDetails} from './demacia-heroes.js';

const tube=(mesh,p,points,r,m)=>mesh(p,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(v=>new THREE.Vector3(...v))),16,r,6,false),m);
function hideWeapons(root){root.traverse(n=>{if(n.isMesh&&n.parent?.name.startsWith('handslot'))n.visible=false;});}

export function makeEzrealIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint}=kit(root);
 hideWeapons(root);hide('Rogue_Cape');recolorHead(find('Rogue_Head'),'blondShort');
 for(const side of ['Left','Right'])recolorAtlasRegion(find(`Rogue_Arm${side}`),0x355b75,c=>c.g>c.r*1.12&&c.g>c.b*1.04);
 const leather=mat(0x694a33),strap=mat(0xc09a59),navy=mat(0x2b3b51),bronze=mat(0x927957,.35),light=mat(0x71e4ff,.15);
 light.emissive=new THREE.Color(0x168bc0);light.emissiveIntensity=.58;
 paint('Rogue_Body',leather);paint('Rogue_LegLeft',navy);paint('Rogue_LegRight',navy);
 const chest=find('chest'),head=find('head');
 panel(chest,navy,[[-.10,.22],[.12,.22],[.13,-.37],[-.13,-.37]],.025,[0,-.03,.34]);
 panel(chest,strap,[[-.30,.17],[-.23,.22],[.28,-.35],[.20,-.41]],.035,[0,-.03,.37]);
 // Goggles and a single powerful left gauntlet are the character's main silhouette cues.
 for(const side of [-1,1]){
  mesh(head,new THREE.TorusGeometry(.10,.026,6,14),bronze,[side*.17,.89,.38],[1,.76,1]);
  mesh(head,new THREE.CircleGeometry(.078,14),navy,[side*.17,.89,.389],[1,.76,1]);
 }
 mesh(head,new THREE.BoxGeometry(.13,.025,.05),leather,[0,.89,.36]);
 const arm=find('lowerarm.l');
 if(arm){
  const gauntlet=new THREE.Group();gauntlet.name='Ezreal_Arcane_Gauntlet';arm.add(gauntlet);
  mesh(gauntlet,new THREE.CylinderGeometry(.17,.19,.38,10),navy,[0,.16,0]);
  for(const y of [-.035,.15,.345])mesh(gauntlet,new THREE.TorusGeometry(y===.15?.19:.175,.024,6,16),strap,[0,y,0],[1,1,1],[Math.PI/2,0,0]);
  // A raised dorsal plate and bezel make the blue crystal read as the iconic
  // arcane focus instead of a small colored wrist bead at gameplay distance.
  const plate=mesh(gauntlet,new THREE.OctahedronGeometry(.205,0),bronze,[0,.16,.095],[.76,1.42,.52]);plate.name='Ezreal_Gauntlet_Dorsal_Plate';
  const bezel=mesh(gauntlet,new THREE.TorusGeometry(.128,.025,7,16),strap,[0,.16,.202],[1,1,.6]);bezel.rotation.x=Math.PI/2;
  const crystal=mesh(gauntlet,new THREE.OctahedronGeometry(.13,1),light,[0,.16,.22],[.74,1.42,.62]);crystal.name='Ezreal_Azure_Crystal';
  for(const side of [-1,1]){
   panel(gauntlet,bronze,[[side*.08,-.01],[side*.215,-.055],[side*.235,.31],[side*.11,.28]],.04,[0,0,.08]);
   mesh(gauntlet,new THREE.OctahedronGeometry(.045,0),light,[side*.11,.16,.205],[.72,1.5,.5]);
  }
 }
}

export function makeAsheIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint,alignLocalAxes}=kit(root);hideWeapons(root);hide('Rogue_Cape');
 for(const side of ['Left','Right'])recolorAtlasRegion(find(`Rogue_Arm${side}`),0x27364e,c=>(c.g>c.r*1.12&&c.g>c.b*1.04)||(c.r>c.g*1.2&&c.g>c.b*1.1));
 const navy=mat(0x344b68),gold=mat(0xa48d55,.25),ice=mat(0x83d6f4,.12),white=mat(0xd9e5e9),armor=mat(0x8eb5c9,.28),fur=mat(0xe8ece6);
 ice.emissive=new THREE.Color(0x226c94);ice.emissiveIntensity=.15;
 recolorHead(find('Rogue_Head_Hooded')||find('Rogue_Head'),'frost');
 paint('Rogue_Cape',navy);paint('Rogue_Body',navy);paint('Rogue_LegLeft',navy);paint('Rogue_LegRight',navy);
 stripLooseDetails(find('Rogue_Body'));
 const head=find('head'),chest=find('chest');
 for(const side of [-1,1]){
  panel(head,white,[[side*.31,.62],[side*.43,.53],[side*.44,-.17],[side*.30,-.31],[side*.25,.26]],.09,[0,0,.02]);
 }
 panel(head,gold,[[-.24,.79],[0,.66],[.24,.79],[.19,.84],[0,.75],[-.19,.84]],.026,[0,0,.41]);
 // Keep the chest uncluttered: the old long pointed panel read as a second
 // shield. A small faceted frost clasp gives the cape a clear center detail.
 const clasp=mesh(chest,new THREE.OctahedronGeometry(.11,0),ice,[0,.08,.39],[.72,1.15,.55]);
 clasp.rotation.z=Math.PI/4;
 // Give Ashe a bright frost-plate silhouette over the shared dark archer tunic.
 // These light layered pieces stay attached to the chest rig, so aim and draw
 // animations carry the armor naturally instead of leaving floating ornaments.
 const breast=[[-.22,.25],[-.14,.29],[0,.25],[.14,.29],[.22,.25],[.18,-.035],[.10,-.19],[0,-.24],[-.10,-.19],[-.18,-.035]];
 panel(chest,gold,breast,.024,[0,-.015,.30]);
 panel(chest,armor,breast.map(([x,y])=>[x*.94,y*.94]),.032,[0,-.015,.33]);
 panel(chest,white,[[-.08,.19],[0,.23],[.08,.19],[.065,-.09],[0,-.17],[-.065,-.09]],.018,[0,-.025,.365]);
 // Fur collar and compact shoulder guards make the frost ranger read as an
 // arctic huntress at gameplay distance while keeping both arms unobstructed.
 const collar=mesh(chest,new THREE.TorusGeometry(.225,.052,8,20),fur,[0,.31,.015],[1,.9,.84],[Math.PI/2,0,0]);
 collar.name='Ashe_Frost_Fur_Collar';
 for(const side of [-1,1]){
  const shoulder=new THREE.Group();shoulder.name=`Ashe_Frost_Pauldron_${side}`;shoulder.position.set(side*.39,.20,.02);chest.add(shoulder);
  panel(shoulder,white,[[-.12,.05],[-.08,.15],[.01,.17],[.14,.06],[.11,-.06],[0,-.11],[-.10,-.06]],.035,[0,0,.015]);
  panel(shoulder,ice,[[-.075,.045],[-.05,.105],[.01,.12],[.085,.05],[.07,-.035],[0,-.07],[-.06,-.03]],.043,[0,0,.036]);
 }
 panel(chest,gold,[[-.23,-.26],[.23,-.26],[.26,-.35],[.19,-.39],[-.19,-.39],[-.26,-.35]],.02,[0,0,.29]);
 panel(chest,navy,[[-.19,-.29],[.19,-.29],[.21,-.34],[.16,-.36],[-.16,-.36],[-.21,-.34]],.027,[0,0,.32]);
 const hand=find('handslot.l');
 if(hand){
  const bow=new THREE.Group();bow.name='Ashe_Crystalline_Bow';hand.add(bow);
  // Align the bow's face with the hero instead of inheriting the hand socket's
  // edge-on bind rotation. Later arm animation still carries the whole bow.
  alignLocalAxes(bow,hand);
  tube(mesh,bow,[[-.68,.32,0],[-.44,.12,0],[0,0,0],[.44,.12,0],[.68,.32,0]],.033,ice);
  tube(mesh,bow,[[-.68,.32,0],[0,.25,.015],[.68,.32,0]],.005,white);
  for(const side of [-1,1]){
   panel(bow,ice,[[side*.16,.03],[side*.47,.05],[side*.73,.38],[side*.50,.21],[side*.37,.16]],.035,[0,0,-.018]);
   mesh(bow,new THREE.OctahedronGeometry(.065),ice,[side*.54,.22,.015],[.7,1.7,.5]);
  }
  mesh(bow,new THREE.CylinderGeometry(.035,.035,.18,8),gold,[0,0,0],[1,1,1],[0,0,Math.PI/2]);
 }
}

export function makePykeIdentity(root){
 const {find,mat,mesh,oval,panel,hide,paint}=kit(root);hideWeapons(root);hide('Rogue_Head');
 const skin=mat(0x7b9186),dark=mat(0x3b6468),hoodMat=mat(0x4a7476),bone=mat(0xd2ceb0),iron=mat(0x638983,.4),glow=mat(0x7ce4d5),leather=mat(0x5d5549);
 glow.emissive=new THREE.Color(0x39c5b5);glow.emissiveIntensity=.5;
 paint('Rogue_Body',dark);paint('Rogue_Cape',dark);paint('Rogue_ArmLeft',leather);paint('Rogue_ArmRight',leather);paint('Rogue_LegLeft',dark);paint('Rogue_LegRight',dark);
 const head=new THREE.Group();head.name='Pyke_Masked_Head';find('head').add(head);
 // A raised, open face cowl frames the glowing mask and gives the otherwise
 // bare round head a more recognizable drowned-assassin silhouette.
 const hood=mesh(head,new THREE.SphereGeometry(.50,16,12,0,Math.PI*2,0,Math.PI*.72),hoodMat,[0,.40,-.18],[1.16,1.18,.64]);
 hood.name='Pyke_SeaHood';
 oval(head,skin,[0,.42,0],[.47,.54,.38]);
 panel(head,dark,[[-.40,.32],[.40,.32],[.34,.04],[.16,-.10],[-.20,-.10],[-.36,.05]],.075,[0,0,.30]);
 for(const side of [-1,1]){
  oval(head,glow,[side*.18,.45,.36],[.083,.028,.023]);
  panel(head,dark,[[side*.06,.51],[side*.30,.55],[side*.29,.59],[side*.08,.55]],.025,[0,0,.33]);
 }
 for(let i=0;i<6;i++)panel(head,bone,[[-.025,.04],[.025,.04],[0,-.035]],.018,[-.21+i*.085,.14,.387]);
 const chest=find('chest');
 mesh(chest,new THREE.TorusGeometry(.29,.095,8,18),hoodMat,[0,.16,0],[1,1,.95],[Math.PI/2,0,0]);
 for(const side of [-1,1]){
  for(let i=0;i<3;i++){
   const x=side*(.27+i*.11);
   panel(chest,bone,[[x-.09,.15-i*.04],[x+.09,.15-i*.04],[x+side*.12,.43-i*.06]],.09,[0,0,-.06]);
  }
 }
 const hand=find('handslot.r');
 if(hand){
  const hook=new THREE.Group();hook.name='Pyke_Bone_Harpoon';hand.add(hook);
  panel(hook,iron,[[-.05,-.10],[.08,-.10],[.09,.39],[.31,.55],[.37,.85],[.20,.65],[-.07,.55],[-.16,.30],[-.03,.37]],.055,[0,0,0]);
  mesh(hook,new THREE.CylinderGeometry(.045,.045,.24,10),leather,[0,-.17,.025]);
  tube(mesh,hook,[[0,-.30,0],[-.12,-.48,-.02],[-.25,-.44,-.04],[-.22,-.27,-.05]],.013,leather);
 }
}
