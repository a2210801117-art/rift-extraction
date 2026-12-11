// Usage: node scripts/optimize-kaykit.mjs <directory containing node_modules>
// Tool dependencies stay outside the game's production dependencies.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(path.resolve(process.argv[2], 'package.json'));
const { NodeIO } = require('@gltf-transform/core');
const { prune, dedup, resample, textureCompress } = require('@gltf-transform/functions');
const sharp = require('sharp');
const root = 'public/assets/kaykit-adventurers';
// Keep the small authored clips the combat layer cross-fades on demand. This
// is still much cheaper than shipping the full 75-clip source pack per hero.
const keep = new Set([
  'Idle', '2H_Melee_Idle', 'Walking_A', 'Running_A', 'Jump_Start', 'Jump_Idle', 'Jump_Land',
  '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Stab',
  '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spin', '2H_Melee_Attack_Stab',
  '1H_Ranged_Aiming', '1H_Ranged_Shoot', '1H_Ranged_Shooting', '1H_Ranged_Reload',
  '2H_Ranged_Aiming', '2H_Ranged_Shoot', '2H_Ranged_Shooting', '2H_Ranged_Reload',
  'Spellcast_Raise', 'Spellcast_Shoot', 'Spellcast_Long', 'Spellcasting', 'Throw', 'PickUp', 'Block',
  'Dodge_Forward', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Death_A',
]);
const io = new NodeIO();
const report = [];
for (const name of ['Barbarian', 'Knight', 'Mage', 'Rogue', 'Rogue_Hooded']) {
  const input = `${root}/${name}.glb`, output = `${root}/${name}-web.glb`;
  const doc = await io.read(input);
  for (const animation of doc.getRoot().listAnimations()) if (!keep.has(animation.getName())) animation.dispose();
  await doc.transform(resample(), dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'png', resize: [128, 128] }));
  await io.write(output, doc);
  let triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() || p.getAttribute('POSITION').getCount()) / 3;
  report.push({ name, originalBytes: fs.statSync(input).size, webBytes: fs.statSync(output).size, triangles, clips: doc.getRoot().listAnimations().map(a => a.getName()) });
}
{
  const doc=await io.read(`${root}/../kaykit-skeletons/Skeleton_Minion.glb`);
  const needed=new Set(['Idle','Running_A','1H_Melee_Attack_Chop','Death_A']);
  for(const animation of doc.getRoot().listAnimations())if(!needed.has(animation.getName()))animation.dispose();
  await doc.transform(resample(),dedup(),prune(),textureCompress({encoder:sharp,targetFormat:'png',resize:[128,128]}));
  await io.write(`${root}/../kaykit-skeletons/Skeleton_Minion-web.glb`,doc);
  report.push({name:'Skeleton_Minion',webBytes:fs.statSync(`${root}/../kaykit-skeletons/Skeleton_Minion-web.glb`).size,clips:doc.getRoot().listAnimations().map(a=>a.getName())});
}
fs.writeFileSync(`${root}/web-report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
