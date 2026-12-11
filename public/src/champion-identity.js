import * as THREE from 'three';
import {makeGarenIdentity,makeLuxIdentity} from './demacia-heroes.js';
import {makeEzrealIdentity,makeAsheIdentity,makePykeIdentity} from './ranged-heroes.js';
import {makeJinxIdentity,makeAhriIdentity,makeAnnieIdentity,makeLeonaIdentity} from './other-heroes.js';

// Authored lightweight geometry from the official hero's visual reference.
// Additions attach to the existing character skeleton, never to world space.
export function applyChampionIdentity(root, heroId) {
  if(heroId==='garen')return makeGarenIdentity(root);
  if(heroId==='lux')return makeLuxIdentity(root);
  if(heroId==='ezreal')return makeEzrealIdentity(root);
  if(heroId==='ashe')return makeAsheIdentity(root);
  if(heroId==='pyke')return makePykeIdentity(root);
  if(heroId==='jinx')return makeJinxIdentity(root);
  if(heroId==='ahri')return makeAhriIdentity(root);
  if(heroId==='annie')return makeAnnieIdentity(root);
  if(heroId==='leona')return makeLeonaIdentity(root);
  if(heroId!=='teemo')return;
  const find=name=>root.getObjectByName(name.replaceAll('.','')) || root.getObjectByName(name);
  for(const name of ['Rogue_Head','Rogue_Cape']){const node=find(name);if(node)node.visible=false;}
  root.traverse(node=>{
    if(!node.isMesh)return;
    if(/Rogue_Body/.test(node.name))node.material=new THREE.MeshStandardMaterial({color:0xa08a59,roughness:.9});
    if(/Rogue_Arm/.test(node.name))node.material=new THREE.MeshStandardMaterial({color:0x957149,roughness:.9});
    if(/Rogue_Leg/.test(node.name))node.material=new THREE.MeshStandardMaterial({color:0x68523a,roughness:.9});
    if(node.parent?.name.startsWith('handslot'))node.visible=false;
  });
  const mat=color=>new THREE.MeshStandardMaterial({color,roughness:.82,metalness:.02});
  const fur=mat(0xc5a16b),cream=mat(0xf4dfb0),green=mat(0x526b32),darkGreen=mat(0x344923),red=mat(0xa73529),leather=mat(0x65482d),gold=mat(0xb59a53),ink=mat(0x35271e),blue=mat(0x245d70);
  const mesh=(parent,geo,material,pos,scale=[1,1,1],rot=[0,0,0])=>{const o=new THREE.Mesh(geo,material);o.position.set(...pos);o.scale.set(...scale);o.rotation.set(...rot);o.castShadow=true;parent.add(o);return o;};
  const oval=(p,m,pos,scale)=>mesh(p,new THREE.SphereGeometry(1,16,10),m,pos,scale);
  const head=new THREE.Group();head.name='Teemo_Scout_Head';find('head').add(head);
  oval(head,fur,[0,.38,.02],[.49,.43,.39]);
  // Long yordle ears, with inset warm inner fur.
  for(const side of [-1,1]){
    const ear=oval(head,fur,[side*.42,.71,-.02],[.16,.31,.12]);ear.rotation.z=-side*.35;
    const inset=oval(head,leather,[side*.44,.73,.075],[.085,.21,.035]);inset.rotation.z=-side*.35;
    oval(head,cream,[side*.23,.24,.31],[.23,.20,.115]);
    for(let k=0;k<3;k++)mesh(head,new THREE.ConeGeometry(.075,.19,5),cream,[side*(.39+k*.025),.18+k*.065,.25],[1,1,.65],[0,0,-side*(1.5+k*.25)]);
  }
  oval(head,cream,[0,.29,.34],[.25,.22,.115]);
  mesh(head,new THREE.SphereGeometry(1,8,6),leather,[0,.35,.462],[.048,.034,.028]);
  const line=(parent,points,radius,material)=>mesh(parent,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),12,radius,5,false),material,[0,0,0]);
  // Closed smiling eyes echo the official splash without projecting its lighting.
  for(const side of [-1,1])line(head,[[side*.09,.43,.397],[side*.17,.47,.405],[side*.26,.44,.373]],.018,ink);
  line(head,[[-.14,.205,.438],[0,.16,.475],[.16,.22,.433]],.012,ink);
  // Cap crown and broad soft brim.
  mesh(head,new THREE.SphereGeometry(1,20,10,0,Math.PI*2,0,Math.PI/2),green,[0,.69,-.015],[.49,.25,.40]);
  mesh(head,new THREE.CylinderGeometry(.49,.52,.055,24),darkGreen,[0,.68,.07],[1,1,.94]);
  // Red leather goggles with blue glass, resting above the forehead.
  for(const side of [-1,1]){
    mesh(head,new THREE.TorusGeometry(.12,.031,6,16),red,[side*.17,.82,.43],[1,.79,1]);
    mesh(head,new THREE.CircleGeometry(.10,16),blue,[side*.17,.82,.432],[1,.8,1]);
    mesh(head,new THREE.BoxGeometry(.055,.022,.02),gold,[side*.17+.025,.85,.448]);
  }
  mesh(head,new THREE.BoxGeometry(.12,.045,.07),red,[0,.82,.41]);
  // A curved blue tuft, rather than disconnected ornament balls.
  const feather=new THREE.Shape();
  feather.moveTo(0,0);feather.bezierCurveTo(.17,.16,.16,.37,-.02,.48);
  feather.lineTo(-.28,.53);feather.lineTo(-.19,.43);feather.lineTo(-.31,.42);
  feather.bezierCurveTo(-.08,.31,.02,.17,0,0);
  mesh(head,new THREE.ExtrudeGeometry(feather,{depth:.035,bevelEnabled:true,bevelSize:.015,bevelThickness:.01,bevelSegments:1,steps:1}),blue,[.04,.89,-.04]);
  // Scarf wraps the neck, with its tail following the chest.
  const chest=find('chest');
  mesh(chest,new THREE.TorusGeometry(.235,.075,8,18),red,[0,.18,.015],[1,1,.9],[Math.PI/2,0,0]);
  mesh(chest,new THREE.BoxGeometry(.16,.30,.055),red,[.12,.015,.28],[1,1,1],[0,0,-.25]);
  // Rounded hiking pack and rolled sleeping mat.
  oval(chest,leather,[0,-.07,-.38],[.31,.38,.17]);
  mesh(chest,new THREE.CylinderGeometry(.10,.10,.66,12),cream,[0,.22,-.41],[1,1,1],[0,0,Math.PI/2]);
  for(const x of [-.22,.22])mesh(chest,new THREE.BoxGeometry(.045,.53,.06),green,[x,-.06,-.50]);
  // Hollow blowgun attached to the right hand socket.
  const hand=find('handslot.r');
  if(hand){
    const tube=new THREE.Group();tube.name='Teemo_Blowgun';hand.add(tube);
    // Keep the barrel attached to the wrist so its tilt follows the shot pose.
    mesh(tube,new THREE.CylinderGeometry(.056,.048,.76,12,1,true),leather,[0,0,.37],[1,1,1],[Math.PI/2,0,0]);
    mesh(tube,new THREE.TorusGeometry(.055,.014,6,14),gold,[0,0,.75]);
    mesh(tube,new THREE.TorusGeometry(.048,.012,6,14),gold,[0,0,.01]);
    mesh(tube,new THREE.CylinderGeometry(.062,.056,.055,12),gold,[0,0,.73],[1,1,1],[Math.PI/2,0,0]);
  }
}
