import * as THREE from 'three';

// Proportion correction uses the existing skin, so clothing and armor follow the body.
// Restore these authored scales before every mixer update to prevent accumulation.
const proportions = {
  // Adult heroes need a smaller cranium, a longer torso and straighter legs;
  // this keeps the shared game rig expressive without the toy-like big-head look.
  head: [.54, .58, .56], spine: [1, 1.12, 1], chest: [1.035, 1.10, 1.035],
  'upperleg.l': [1, 1.43, 1], 'upperleg.r': [1, 1.43, 1],
  'lowerleg.l': [1, 1.30, 1], 'lowerleg.r': [1, 1.30, 1],
  'upperarm.l': [1.035, 1.07, 1.035], 'upperarm.r': [1.035, 1.07, 1.035],
  'hand.l': [.91, .91, .91], 'hand.r': [.91, .91, .91],
};
// Yordles need their own anatomy. Compensate the head's vertical scale for the
// shorter spine/chest so the face stays round while the body becomes compact.
const yordleProportions = {
  head:[.94,1.36,.94], spine:[1.07,.78,1.07], chest:[1.03,.88,1.03],
  'upperleg.l':[1,.86,1], 'upperleg.r':[1,.86,1],
  'lowerleg.l':[1,.90,1], 'lowerleg.r':[1,.90,1],
  'upperarm.l':[1,.82,1], 'upperarm.r':[1,.82,1],
  'lowerarm.l':[1,.90,1], 'lowerarm.r':[1,.90,1],
  'hand.l':[.95,.95,.95], 'hand.r':[.95,.95,.95],
};
const petiteProportions = {
  head:[1.06,1.18,1.06],spine:[1,.84,1],chest:[1,.9,1],
  'upperleg.l':[1,.88,1],'upperleg.r':[1,.88,1],
  'lowerleg.l':[1,.9,1],'lowerleg.r':[1,.9,1],
  'upperarm.l':[1,.88,1],'upperarm.r':[1,.88,1],
  'lowerarm.l':[1,.92,1],'lowerarm.r':[1,.92,1],
  'hand.l':[.98,.98,.98],'hand.r':[.98,.98,.98],
};
// Mobile casters and marksmen need a lighter silhouette than the shared
// adventurer body. Keep the same rig and animation weights, but narrow the
// shoulders/arms and reduce the oversized cranium slightly.
const agileProportions = {
  ...proportions,
  head:[.47,.52,.48],
  chest:[.91,1.08,.94],
  spine:[1,1.12,1],
  'upperarm.l':[.94,1.05,.96], 'upperarm.r':[.94,1.05,.96],
  'lowerarm.l':[.96,1,1], 'lowerarm.r':[.96,1,1],
};
// Garen's silhouette needs a wider, heavier frame than the shared Knight rig.
// Scale the existing skin weights so the broad chest and arms keep animating
// with the authored skeleton instead of adding rigid shoulder blocks.
const garenProportions = {
  ...proportions,
  // Garen should read as an adult frontline knight: reduce the chibi cranium
  // and give the cuirass/upper arms more mass without changing his height.
  head: [.58, .62, .60],
  chest: [1.25, 1.14, 1.12],
  spine: [1.10, 1.12, 1.08],
  'upperarm.l': [1.16, 1.08, 1.10], 'upperarm.r': [1.16, 1.08, 1.10],
};
const loadouts = {
  Knight: new Set(['2H_Sword']),
  leona: new Set(['1H_Sword']),
  Barbarian: new Set(['1H_Axe', 'Barbarian_Round_Shield']),
  Mage: new Set(['2H_Staff']),
  Rogue: new Set(['1H_Crossbow']),
  Rogue_Hooded: new Set(['Knife', 'Knife_Offhand']),
};

export function prepareHeroRig(root, archetype, heroId='') {
  const agileHeroes=new Set(['ezreal','lux','ashe','jinx','ahri','pyke']);
  const profile=heroId==='teemo'?yordleProportions:heroId==='annie'?petiteProportions:heroId==='garen'?garenProportions:agileHeroes.has(heroId)?agileProportions:proportions;
  const bones = [];
  root.traverse(node => {
    // GLTFLoader removes dots from bone names (upperleg.l -> upperlegl).
    const key=Object.keys(profile).find(k=>k.replaceAll('.','')===node.name.replaceAll('.',''));
    if (node.isBone && key) bones.push({node, base:node.scale.clone(), ratio:new THREE.Vector3(...profile[key])});
    // Source pack exports all alternate equipment together. Only keep the chosen loadout.
    if (node.parent?.name.startsWith('handslot') && node.isMesh) node.visible = (loadouts[heroId] || loadouts[archetype])?.has(node.name) || false;
    // The source pack is deliberately low-poly, but flat imported normals make
    // skin, hair and cloth read like hard plastic. Rebuild smoothed normals on
    // a per-character geometry copy; keep the original shared GLB untouched.
    if (node.isSkinnedMesh && node.geometry?.getIndex()) {
      node.geometry = node.geometry.clone();
      node.geometry.computeVertexNormals();
      node.geometry.normalizeNormals();
      node.material = Array.isArray(node.material)
        ? node.material.map(material => { const copy=material.clone(); copy.flatShading=false; copy.roughness=Math.max(copy.roughness||0,0.78); copy.needsUpdate=true; return copy; })
        : (() => { const copy=node.material.clone(); copy.flatShading=false; copy.roughness=Math.max(copy.roughness||0,0.78); copy.needsUpdate=true; return copy; })();
    }
  });
  const feet=[];
  root.traverse(node=>{if(node.isSkinnedMesh && /Leg(Left|Right)$/.test(node.name))feet.push(node);});
  const rig = {root, bones, feet, baseY:null};
  applyHeroProportions(rig);
  root.updateMatrixWorld(true);
  root.traverse(node => { if(node.isSkinnedMesh) node.computeBoundingBox(); });
  return rig;
}

export function resetHeroProportions(rig) {
  if(rig.baseY===null)rig.baseY=rig.root.position.y;
  rig.root.position.y=rig.baseY;
  for (const {node,base} of rig.bones) node.scale.copy(base);
}

// Keep the supporting boot on the physical floor after changing leg lengths.
// Use leg meshes only: swords and crossbows may extend below the boots.
export function groundHeroFeet(rig, floorY=0) {
  if(!rig.feet.length)return;
  // updateMatrixWorld also refreshes SkinnedMesh.bindMatrixInverse.
  // updateWorldMatrix bypasses that override and gives stale skin bounds.
  if(rig.root.parent)rig.root.parent.updateMatrixWorld(true);
  else rig.root.updateMatrixWorld(true);
  let sole=Infinity;
  const box=new THREE.Box3();
  for(const mesh of rig.feet){mesh.computeBoundingBox();box.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);sole=Math.min(sole,box.min.y);}
  const parentScale=rig.root.parent?.getWorldScale(new THREE.Vector3()).y || 1;
  if(Number.isFinite(sole))rig.root.position.y+=(floorY-sole)/parentScale;
}

export function applyHeroProportions(rig) {
  for (const {node,ratio} of rig.bones) node.scale.multiply(ratio);
}

export function visibleHeroBounds(root) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  root.traverse(node => {
    if (!node.isMesh) return;
    for(let p=node;p;p=p.parent) if(!p.visible || p.name.startsWith('handslot'))return;
    if(node.isSkinnedMesh)node.computeBoundingBox();
    bounds.union(new THREE.Box3().setFromObject(node));
  });
  return bounds;
}
