import {
  Color3,
  Matrix,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  TransformNode,
  Vector3,
} from '@babylonjs/core';

const PROPORTIONS = {
  head: [1, 1, 1], spine: [1.03, 0.92, 1.03], chest: [1.00, 0.94, 1.00],
  upperlegl: [1, 0.98, 1], upperlegr: [1, 0.98, 1], lowerlegl: [1, 1.02, 1], lowerlegr: [1, 1.02, 1],
  upperarml: [1, 0.90, 1], upperarmr: [1, 0.90, 1], lowerarml: [1, 0.96, 1], lowerarmr: [1, 0.96, 1],
  handl: [0.95, 0.95, 0.95], handr: [0.95, 0.95, 0.95],
};
const keyOf = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function material(scene, name, hex, roughness = 0.82, metallic = 0) {
  const value = new PBRMaterial(name, scene);
  value.albedoColor = Color3.FromHexString(hex);
  value.roughness = roughness;
  value.metallic = metallic;
  value.directIntensity = 0.34;
  value.environmentIntensity = 0.30;
  return value;
}

function stripBoneWeightedTriangles(mesh, boneIndex, weightThreshold = 0.95) {
  const indices = mesh.getIndices();
  const joints = mesh.getVerticesData('matricesIndices');
  const weights = mesh.getVerticesData('matricesWeights');
  if (!indices || !joints || !weights || indices.length % 3) return 0;
  const kept = [];
  let removed = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.slice(i, i + 3);
    const followsBone = tri.every((vertex) => {
      for (let channel = 0; channel < 4; channel++) {
        const offset = vertex * 4 + channel;
        if (joints[offset] === boneIndex && weights[offset] >= weightThreshold) return true;
      }
      return false;
    });
    if (followsBone) removed += 1;
    else kept.push(...tri);
  }
  if (!removed) return 0;
  mesh.setIndices(kept, null, true);
  for (const subMesh of mesh.subMeshes || []) {
    subMesh.indexCount = Math.max(0, Math.min(subMesh.indexCount, kept.length - subMesh.indexStart));
  }
  mesh.refreshBoundingInfo();
  return removed;
}

function primitive(scene, parent, name, geometry, mat, position, scaling = [1, 1, 1], rotation = [0, 0, 0]) {
  const mesh = geometry();
  mesh.name = name;
  mesh.parent = parent;
  mesh.position.set(...position);
  mesh.scaling.set(...scaling);
  mesh.rotation.set(...rotation);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.castShadow = true;
  return mesh;
}

function sphere(scene, parent, name, mat, position, scaling) {
  return primitive(scene, parent, name, () => MeshBuilder.CreateSphere(name, { diameter: 1, segments: 20 }, scene), mat, position, scaling);
}

export function applyTeemoIdentityBabylon({ scene, rigged, skeleton, root }) {
  const transform = (name) => rigged.transformNodes.find((node) => keyOf(node.name) === keyOf(name));
  const node = (name) => transform(name) || skeleton.bones.find((bone) => keyOf(bone.name) === keyOf(name))?.getTransformNode();
  for (const name of ['Rogue_Head', 'Rogue_Cape']) {
    const part = transform(name);
    if (part) part.setEnabled(false);
  }
  for (const bone of skeleton.bones) {
    const ratio = PROPORTIONS[keyOf(bone.name)];
    const target = bone.getTransformNode();
    if (ratio && target) target.scaling.multiplyInPlace(new Vector3(...ratio));
    else if (ratio) bone.scaling.multiplyInPlace(new Vector3(...ratio));
  }

  const fur = material(scene, 'Teemo_Fur', '#d3ad79', 0.88);
  fur.emissiveColor = Color3.FromHexString('#68411f');
  fur.emissiveIntensity = 0.22;
  const tunic = material(scene, 'Teemo_Scout_Tunic', '#526b32', 0.92);
  const cream = material(scene, 'Teemo_Muzzle', '#ead4aa');
  const green = material(scene, 'Teemo_Cap', '#3f652b', 0.9);
  const greenDark = material(scene, 'Teemo_Cap_Brim', '#2b4622', 0.94);
  const red = material(scene, 'Teemo_Goggle_Leather', '#a83b30', 0.72);
  const blue = material(scene, 'Teemo_Goggle_Glass', '#2d92b0', 0.34, 0.08);
  const leather = material(scene, 'Teemo_Leather', '#62462e', 0.94);
  const gold = material(scene, 'Teemo_Brass', '#b89a59', 0.44, 0.48);
  const ink = material(scene, 'Teemo_Eye_Ink', '#33271e', 0.7);

  for (const mesh of rigged.meshes) {
    if (/Rogue_Head|Rogue_Cape/.test(mesh.name)) mesh.isVisible = false;
    else if (/Rogue_Body/.test(mesh.name)) { mesh.material = tunic; mesh.material.useVertexColors = false; }
    else if (/Rogue_Arm/.test(mesh.name)) { mesh.material = tunic; mesh.material.useVertexColors = false; }
    else if (/Rogue_Leg/.test(mesh.name)) mesh.material = leather;
    else if (mesh.parent?.name.startsWith('handslot')) mesh.isVisible = false;
  }

  const headBone = node('head');
  const chestBone = node('chest');
  const handSlot = node('handslot.r') || node('handslotr');
  if (!headBone || !chestBone) throw new Error('Teemo rig is missing head or chest attachment nodes.');
  const head = new TransformNode('Teemo_Head_Identity', scene);
  // The Rogue head pivot sits too high for Teemo's short build. Parent the
  // identity shell to the chest and lower it slightly so its fur/face joins the
  // torso instead of hovering over the collar. The chest still follows casts.
  head.parent = chestBone;
  head.position.y = 0.05;
  head.position.z = 0.12;
  // Keep the yordle silhouette short without letting the oversized accessory
  // shell dominate the body; the scout cap/goggles should read at MOBA scale.
  head.scaling.setAll(0.74);
  primitive(scene, head, 'Teemo_Neck_Fur', () => MeshBuilder.CreateCapsule('Teemo_Neck_Fur', {
    height: 0.34, radius: 0.12, tessellation: 18, subdivisions: 6,
  }, scene), fur, [0, -0.03, 0.45], [0.78, 0.92, 0.58]);
  // The supplied Rogue torso has a deep chest volume; push the custom face
  // shell forward so it sits on the silhouette instead of being hidden inside it.
  sphere(scene, head, 'Teemo_Face', fur, [0, 0.20, 0.38], [0.56, 0.60, 0.43]);
  for (const side of [-1, 1]) {
    primitive(scene, head, `Teemo_Ear_${side}`, () => MeshBuilder.CreateCylinder(`Teemo_Ear_${side}`, {
      height: 0.38, diameterTop: 0, diameterBottom: 0.20, tessellation: 16,
    }, scene), fur, [side * 0.43, 0.45, 0.27], [1, 1, 0.62], [0, 0, -side * 0.78]);
    sphere(scene, head, `Teemo_Ear_Inset_${side}`, red, [side * 0.445, 0.43, 0.34], [0.045, 0.12, 0.018]).rotation.z = -side * 0.78;
    sphere(scene, head, `Teemo_Cheek_${side}`, cream, [side * 0.22, 0.13, 0.50], [0.13, 0.10, 0.055]);
    sphere(scene, head, `Teemo_Eye_${side}`, ink, [side * 0.14, 0.27, 0.56], [0.035, 0.048, 0.026]);
    primitive(scene, head, `Teemo_Goggle_Rim_${side}`,
      () => MeshBuilder.CreateTorus(`Teemo_Goggle_Rim_${side}`, { diameter: 0.24, thickness: 0.035, tessellation: 24 }, scene),
      red, [side * 0.16, 0.39, 0.57], [1, 0.68, 1], [Math.PI / 2, 0, 0]);
    primitive(scene, head, `Teemo_Goggle_Lens_${side}`,
      () => MeshBuilder.CreateSphere(`Teemo_Goggle_Lens_${side}`, { diameter: 0.18, segments: 16 }, scene),
      blue, [side * 0.16, 0.39, 0.56], [1, 0.70, 0.28]);
  }
  sphere(scene, head, 'Teemo_Muzzle_Center', cream, [0, 0.12, 0.52], [0.20, 0.16, 0.095]);
  sphere(scene, head, 'Teemo_Nose', leather, [0, 0.17, 0.60], [0.042, 0.030, 0.024]);
  primitive(scene, head, 'Teemo_Smile', () => MeshBuilder.CreateTube('Teemo_Smile', {
    path: [new Vector3(-0.075, 0.045, 0.58), new Vector3(0, 0.025, 0.61), new Vector3(0.075, 0.045, 0.58)],
    radius: 0.009, tessellation: 8,
  }, scene), ink, [0, 0, 0]);
  primitive(scene, head, 'Teemo_Cap_Crown', () => MeshBuilder.CreateLathe('Teemo_Cap_Crown', {
    shape: [new Vector3(0, 0, 0), new Vector3(0.46, 0, 0), new Vector3(0.43, 0.08, 0),
      new Vector3(0.36, 0.20, 0), new Vector3(0.22, 0.31, 0), new Vector3(0.05, 0.35, 0)],
    tessellation: 32,
  }, scene), green, [0, 0.54, -0.015], [0.78, 0.84, 0.72]);
  primitive(scene, head, 'Teemo_Cap_Brim', () => MeshBuilder.CreateCylinder('Teemo_Cap_Brim', { diameterTop: 0.72, diameterBottom: 0.84, height: 0.055, tessellation: 28 }, scene),
    greenDark, [0, 0.53, 0.07], [1, 1, 0.94]);
  primitive(scene, head, 'Teemo_Goggle_Bridge', () => MeshBuilder.CreateBox('Teemo_Goggle_Bridge', { width: 0.15, height: 0.038, depth: 0.045 }, scene),
    red, [0, 0.48, 0.39]);

  const scarfMat = material(scene, 'Teemo_Scarf_Red', '#c53235', 0.88);
  scarfMat.emissiveColor = Color3.FromHexString('#501012');
  scarfMat.emissiveIntensity = 0.22;
  const scarf = primitive(scene, chestBone, 'Teemo_Red_Scarf', () => MeshBuilder.CreateTorus('Teemo_Red_Scarf', { diameter: 0.24, thickness: 0.055, tessellation: 24 }, scene),
    scarfMat, [0, -0.03, 0.35], [1.04, 0.76, 0.92]);
  const vestLeather = material(scene, 'Teemo_Field_Straps', '#6a4e2d', 0.9);
  primitive(scene, chestBone, 'Teemo_Crossbody_Straps', () => MeshBuilder.CreateBox('Teemo_Crossbody_Straps', { width: 0.09, height: 0.60, depth: 0.045 }, scene),
    vestLeather, [0.12, 0.0, 0.335], [1, 1, 1], [0, 0, -0.35]);
  primitive(scene, chestBone, 'Teemo_Scarf_Tail', () => MeshBuilder.CreateBox('Teemo_Scarf_Tail', { width: 0.16, height: 0.30, depth: 0.055 }, scene),
    scarfMat, [0.14, -0.06, 0.42], [0.72, 0.82, 0.80], [0, 0, -0.25]);
  sphere(scene, chestBone, 'Teemo_Backpack', leather, [0, -0.07, -0.38], [0.31, 0.38, 0.17]);
  primitive(scene, chestBone, 'Teemo_Rolled_Mat', () => MeshBuilder.CreateCylinder('Teemo_Rolled_Mat', { diameter: 0.14, height: 0.48, tessellation: 14 }, scene),
    cream, [0, 0.12, -0.36], [1, 1, 1], [0, 0, Math.PI / 2]);
  if (handSlot) {
    const blowgun = new TransformNode('Teemo_Blowgun', scene);
    blowgun.parent = root;
    blowgun.rotationQuaternion = Quaternion.Identity();
    const inverseRoot = Matrix.Identity();
    const handWorldPosition = Vector3.Zero();
    const aim = () => {
      root?.computeWorldMatrix(true);
      handSlot.computeWorldMatrix(true);
      root?.getWorldMatrix().invertToRef(inverseRoot);
      const wrist = handSlot.getAbsolutePosition();
      handWorldPosition.set(wrist.x, wrist.y, wrist.z);
      // Follow the animated wrist position, while keeping the blowgun aligned
      // to Teemo's forward axis instead of letting a shared clip roll it upright.
      Vector3.TransformCoordinatesToRef(handWorldPosition, inverseRoot, blowgun.position);
    };
    aim();
    scene.onBeforeRenderObservable.add(aim);
    primitive(scene, blowgun, 'Teemo_Blowgun_Barrel', () => MeshBuilder.CreateCylinder('Teemo_Blowgun_Barrel', { diameter: 0.13, height: 0.76, tessellation: 14 }, scene),
      leather, [0, 0, 0.37], [1, 1, 1], [Math.PI / 2, 0, 0]);
    for (const z of [0, 0.74]) primitive(scene, blowgun, `Teemo_Blowgun_Ring_${z}`,
      () => MeshBuilder.CreateTorus(`Teemo_Blowgun_Ring_${z}`, { diameter: 0.12, thickness: 0.025, tessellation: 16 }, scene),
      gold, [0, 0, z], [1, 1, 1], [Math.PI / 2, 0, 0]);
  }
  return { meshes: [head, scarf], accessory: 'green scout cap + goggles + red scarf + field pack + blowgun' };
}

// Teemo's full-body GLB already carries the recognizable cap, goggles, scarf,
// and blowgun. Add only a few integrated 2070 scout details so the silhouette
// stays soft and continuous instead of turning into segmented armor.
export function applyTeemoCyberpunkAccentsBabylon({ scene, skeleton, meshes, root, player }) {
  const findBone = (name) => skeleton.bones.find((bone) => keyOf(bone.name) === keyOf(name))?.getTransformNode();
  const head = findBone('head');
  const chest = findBone('spine_03') || findBone('spine_02');
  const pelvis = findBone('pelvis');
  const cyan = material(scene, 'Teemo_Neon_Cyan_Enamel', '#38e9df', 0.30, 0.42);
  cyan.emissiveColor = Color3.FromHexString('#18bdb6');
  cyan.emissiveIntensity = 0.42;
  const darkMetal = material(scene, 'Teemo_Scout_Dark_Metal', '#6c9385', 0.50, 0.38);
  darkMetal.emissiveColor = Color3.FromHexString('#173b3f');
  darkMetal.emissiveIntensity = 0.14;

  const rightHandBoneIndex = skeleton.bones.findIndex((bone) => keyOf(bone.name) === 'handr');
  let removedDetachedBrassTriangles = 0;
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!source || Array.isArray(source)) continue;
    const name = (source.name || '').toLowerCase();
    if (/goggle frame.*aged brass/.test(name) && rightHandBoneIndex >= 0) {
      // The source GLB places a 64-triangle brass blowgun detail in this
      // material primitive, but weights it 100% to hand_r. Remove only those
      // stray hand-weighted faces; keep the head-weighted goggle frame intact.
      removedDetachedBrassTriangles += stripBoneWeightedTriangles(mesh, rightHandBoneIndex);
    } else if (/goggle lens/.test(name)) {
      const lens = source.clone('Teemo_Goggle_Lens_Optic');
      lens.albedoColor = Color3.FromHexString('#42cbd1');
      lens.roughness = 0.14;
      lens.metallic = 0.28;
      lens.emissiveColor = Color3.FromHexString('#16c7cf');
      lens.emissiveIntensity = 0.36;
      mesh.material = lens;
    } else if (/blowgun \| dark walnut/.test(name)) {
      mesh.isVisible = false;
    } else if (/blowgun \| enamel/.test(name)) {
      mesh.isVisible = false;
    }
  }

  // A very thin cyan trace follows the outside of Teemo's green scout-cap brim.
  // It adds the 2070 treatment at match distance while leaving the silhouette
  // and green cap unmistakable.
  const brimTrace = MeshBuilder.CreateTorus('Teemo_Cap_Cyan_Brim_Trace', {
    diameter: 0.48, thickness: 0.009, tessellation: 40,
  }, scene);
  brimTrace.parent = head;
  brimTrace.position.set(0, 0.21, 0.018);
  brimTrace.material = cyan;
  brimTrace.isPickable = false;
  brimTrace.receiveShadows = true;

  const badge = MeshBuilder.CreateTorus('Teemo_Cap_Scout_Optic', { diameter: 0.055, thickness: 0.008, tessellation: 18 }, scene);
  badge.parent = head;
  badge.position.set(0.14, 0.25, 0.15);
  badge.rotation.x = Math.PI / 2;
  const badgeLens = MeshBuilder.CreateSphere('Teemo_Cap_Optic_Lens', { diameter: 0.028, segments: 12 }, scene);
  badgeLens.parent = badge;
  badgeLens.position.z = -0.003;
  badgeLens.material = cyan;
  badgeLens.isPickable = false;
  badge.material = cyan;
  badge.isPickable = false;
  badge.receiveShadows = true;

  const chestPlate = MeshBuilder.CreateCapsule('Teemo_Chest_Radio_Housing', { height: 0.105, radius: 0.038, tessellation: 12, subdivisions: 3 }, scene);
  chestPlate.parent = chest;
  chestPlate.position.set(0.075, 0.045, 0.115);
  chestPlate.rotation.z = -0.24;
  chestPlate.material = darkMetal;
  chestPlate.isPickable = false;
  chestPlate.receiveShadows = true;
  const chestLight = MeshBuilder.CreateSphere('Teemo_Chest_Radio_Light', { diameter: 0.032, segments: 12 }, scene);
  chestLight.parent = chestPlate;
  chestLight.position.set(0, 0, 0.048);
  chestLight.material = cyan;
  chestLight.isPickable = false;

  const hand = findBone('hand_r');
  let blowgun = null;
  let aiming = false;
  if (hand) {
    const gunmetal = material(scene, 'Teemo_Blowgun_Gunmetal', '#263845', 0.34, 0.72);
    const brass = material(scene, 'Teemo_Blowgun_Brass', '#c39a4d', 0.38, 0.62);
    blowgun = new TransformNode('Teemo_CyberScout_Blowgun', scene);
    blowgun.parent = hand;
    const part = (name, geometry, mat, position, scaling = [1, 1, 1], rotation = [0, 0, 0]) => {
      const mesh = geometry();
      mesh.name = name;
      mesh.parent = blowgun;
      mesh.position.set(...position);
      mesh.scaling.set(...scaling);
      mesh.rotation.set(...rotation);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.castShadow = true;
      return mesh;
    };
    part('Teemo_Blowgun_Body', () => MeshBuilder.CreateCylinder('Teemo_Blowgun_Body', {
      height: 0.44, diameterTop: 0.046, diameterBottom: 0.068, tessellation: 16,
    }, scene), gunmetal, [0, 0, 0.26], [1, 1, 1], [Math.PI / 2, 0, 0]);
    part('Teemo_Blowgun_Grip', () => MeshBuilder.CreateBox('Teemo_Blowgun_Grip', {
      width: 0.055, height: 0.14, depth: 0.075,
    }, scene), darkMetal, [0, -0.075, 0.045], [1, 1, 1], [-0.12, 0, -0.10]);
    part('Teemo_Blowgun_Receiver', () => MeshBuilder.CreateCapsule('Teemo_Blowgun_Receiver', {
      height: 0.14, radius: 0.043, tessellation: 14, subdivisions: 3,
    }, scene), darkMetal, [0, 0.012, 0.13], [0.92, 0.86, 0.9], [Math.PI / 2, 0, 0]);
    part('Teemo_Blowgun_OpticCell', () => MeshBuilder.CreateSphere('Teemo_Blowgun_OpticCell', {
      diameter: 0.055, segments: 14,
    }, scene), cyan, [0, 0.055, 0.15], [1, 0.82, 1]);
    part('Teemo_Blowgun_Muzzle', () => MeshBuilder.CreateTorus('Teemo_Blowgun_Muzzle', {
      diameter: 0.072, thickness: 0.012, tessellation: 18,
    }, scene), gunmetal, [0, 0, 0.49], [1, 1, 1], [Math.PI / 2, 0, 0]);
    part('Teemo_Blowgun_Muzzle_Glow', () => MeshBuilder.CreateTorus('Teemo_Blowgun_Muzzle_Glow', {
      diameter: 0.047, thickness: 0.008, tessellation: 18,
    }, scene), cyan, [0, 0, 0.492], [1, 1, 1], [Math.PI / 2, 0, 0]);
  }

  scene.onBeforeRenderObservable.add(() => {
    if (!blowgun) return;
    hand.computeWorldMatrix(true);
    const playerForward = new Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const playerRight = new Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    // Keep the idle blowgun visibly cradled beside the body. A straight-down
    // axis is parallel to the hand's up vector and makes the orientation basis
    // collapse, which can fling the muzzle rings away from the barrel.
    const forward = aiming
      ? playerForward
      : playerForward.scale(0.46).addInPlace(playerRight.scale(0.72)).addInPlace(new Vector3(0, -0.34, 0)).normalize();
    const inverseHand = hand.getWorldMatrix().clone();
    inverseHand.invert();
    const localForward = Vector3.TransformNormal(forward, inverseHand).normalize();
    const localUp = Vector3.TransformNormal(Vector3.Up(), inverseHand).normalize();
    let localRight = Vector3.Cross(localUp, localForward);
    if (localRight.lengthSquared() < 1e-5) localRight = Vector3.Cross(new Vector3(0, 0, 1), localForward);
    localRight.normalize();
    const correctedUp = Vector3.Cross(localForward, localRight).normalize();
    blowgun.rotationQuaternion = Quaternion.FromRotationMatrix(Matrix.FromValues(
      localRight.x, localRight.y, localRight.z, 0,
      correctedUp.x, correctedUp.y, correctedUp.z, 0,
      localForward.x, localForward.y, localForward.z, 0,
      0, 0, 0, 1,
    ));
  });

  return {
    accessory: 'cyan cap brim + optic goggles + cybernetic blowgun + compact chest radio',
    removedDetachedBrassTriangles,
    muzzleAnchor: blowgun,
    setCombatPose(active) { aiming = Boolean(active); },
  };
}

// Jinx uses the continuous, CC0 MakeHuman body export, then gets a strong
// champion silhouette from the twin blue braids, pink hextech harness, and her
// oversized rocket launcher. The accessories stay attached to the GLB rig so
// they follow the imported full-body animation rather than floating separately.
export function applyJinxCyberpunkIdentityBabylon({ scene, skeleton, meshes, root }) {
  const findBone = (name) => skeleton.bones.find((bone) => keyOf(bone.name) === keyOf(name))?.getTransformNode();
  const head = findBone('head');
  const chest = findBone('spine2') || findBone('spine1');
  const weaponHand = findBone('weaponr') || findBone('righthand');
  if (!head || !chest || !weaponHand) throw new Error('Jinx GLB is missing the head, chest, or right-hand socket.');

  const blue = material(scene, 'Jinx_Electric_Blue', '#208bd6', 0.48, 0.24);
  const blueLight = material(scene, 'Jinx_Braid_Highlight', '#63d9ff', 0.34, 0.3);
  const pink = material(scene, 'Jinx_Shock_Pink', '#ff3d9b', 0.31, 0.35);
  pink.emissiveColor = Color3.FromHexString('#c31865');
  pink.emissiveIntensity = 0.38;
  const dark = material(scene, 'Jinx_Launcher_Gunmetal', '#202333', 0.35, 0.72);
  const silver = material(scene, 'Jinx_Launcher_Silver', '#9cb6c9', 0.29, 0.78);
  const cyan = material(scene, 'Jinx_Hextech_Cyan', '#44f1ec', 0.28, 0.28);
  cyan.emissiveColor = Color3.FromHexString('#00d9d7');
  cyan.emissiveIntensity = 0.75;
  const gold = material(scene, 'Jinx_Brass', '#d7a44b', 0.36, 0.58);

  // Tune the generated base outfit as a connected surface: midnight plum
  // techwear, bright Jinx-blue hair, and restrained neon seams.
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!source || Array.isArray(source)) continue;
    const name = (source.name || '').toLowerCase();
    if (name.includes('techwear jacket')) {
      source.albedoColor = Color3.FromHexString('#382341');
      source.roughness = 0.72;
      source.emissiveColor = Color3.FromHexString('#200d2d');
      source.emissiveIntensity = 0.12;
    } else if (name.includes('techwear pants')) {
      source.albedoColor = Color3.FromHexString('#202b43');
      source.roughness = 0.78;
    } else if (name.includes('braid')) {
      source.albedoColor = Color3.FromHexString('#247fc7');
      source.roughness = 0.54;
    } else if (name.includes('neon a')) {
      source.albedoColor = Color3.FromHexString('#ff3d9b');
      source.emissiveColor = Color3.FromHexString('#dc176c');
      source.emissiveIntensity = 0.85;
    } else if (name.includes('neon b')) {
      source.albedoColor = Color3.FromHexString('#38e6df');
      source.emissiveColor = Color3.FromHexString('#10aaa7');
      source.emissiveIntensity = 0.58;
    } else if (name.includes('straps') || name.includes('arm wraps')) {
      source.albedoColor = Color3.FromHexString('#9f3d78');
      source.roughness = 0.62;
    }
  }

  const braidPairs = [];
  for (const side of [-1, 1]) {
    const braid = new TransformNode(`Jinx_TwinBraid_${side}`, scene);
    braid.parent = head;
    braid.position.set(side * 0.105, 0.055, -0.035);
    braid.rotation.z = -side * 0.18;
    const path = [
      new Vector3(side * 0.03, 0.01, -0.01),
      new Vector3(side * 0.15, -0.11, -0.06),
      new Vector3(side * 0.25, -0.31, -0.12),
      new Vector3(side * 0.30, -0.54, -0.07),
      new Vector3(side * 0.35, -0.70, 0.03),
    ];
    const tube = MeshBuilder.CreateTube(`Jinx_Braid_Core_${side}`, {
      path, radius: 0.066, tessellation: 12,
      radiusFunction: (t) => 0.069 * (1 - 0.38 * t) * (0.94 + 0.06 * Math.sin(t * 8 * Math.PI)),
    }, scene);
    tube.parent = braid;
    tube.material = blue;
    tube.isPickable = false;
    tube.castShadow = true;
    for (const phase of [0, Math.PI]) {
      const weavePath = Array.from({ length: 29 }, (_, index) => {
        const t = index / 28;
        const scaled = t * (path.length - 1);
        const segment = Math.min(path.length - 2, Math.floor(scaled));
        const localT = scaled - segment;
        const point = Vector3.Lerp(path[segment], path[segment + 1], localT);
        point.x += side * 0.019 * Math.sin(t * Math.PI * 8 + phase);
        point.z += 0.015 + 0.006 * Math.cos(t * Math.PI * 8 + phase);
        return point;
      });
      const lock = MeshBuilder.CreateTube(`Jinx_Braid_Weave_${side}_${phase}`, {
        path: weavePath, radius: 0.010, tessellation: 8,
      }, scene);
      lock.parent = braid;
      lock.material = phase === 0 ? blueLight : blue;
      lock.isPickable = false;
      lock.castShadow = true;
    }
    const tie = MeshBuilder.CreateTorus(`Jinx_Braid_Tie_${side}`, { diameter: 0.12, thickness: 0.018, tessellation: 16 }, scene);
    tie.parent = braid;
    tie.position.copyFrom(path[path.length - 2]);
    tie.rotation.x = Math.PI / 2;
    tie.material = pink;
    tie.isPickable = false;
    braidPairs.push({ node: braid, phase: side * 0.8 });
  }

  // A narrow chest harness and central hextech clasp give the torso a clear
  // pink/blue read without breaking the continuous body mesh into armor plates.
  const harness = new TransformNode('Jinx_Hextech_Harness', scene);
  harness.parent = chest;
  const strap = MeshBuilder.CreateBox('Jinx_Harness_Strap', { width: 0.048, height: 0.40, depth: 0.024 }, scene);
  strap.parent = harness;
  strap.position.set(0.08, 0.015, 0.19);
  strap.rotation.z = -0.28;
  strap.material = pink;
  strap.isPickable = false;
  const clasp = MeshBuilder.CreatePolyhedron('Jinx_Hextech_Clasp', { type: 1, size: 0.055 }, scene);
  clasp.parent = harness;
  clasp.position.set(0, -0.04, 0.225);
  clasp.material = cyan;
  clasp.isPickable = false;

  // Stylized launcher aligned to the hand's local forward (+Z) axis.
  const launcher = new TransformNode('Jinx_Hextech_Rocket_Launcher', scene);
  launcher.parent = weaponHand;
  launcher.position.set(0.18, 0.04, 0.015);
  // WeaponR's authored socket points its local +Y down the held weapon. The
  // launcher meshes are modeled along local +Z, so rotate that axis onto +Y.
  launcher.rotation.x = -Math.PI / 2;
  launcher.rotation.y = 0.2;
  const part = (name, geometry, mat, position, scaling, rotation = [0, 0, 0], parent = launcher) => {
    const mesh = geometry();
    mesh.name = name;
    mesh.parent = parent;
    mesh.position.set(...position);
    mesh.scaling.set(...scaling);
    mesh.rotation.set(...rotation);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.castShadow = true;
    return mesh;
  };
  part('Jinx_Launcher_Stock', () => MeshBuilder.CreateBox('Jinx_Launcher_Stock', { width: 0.28, height: 0.24, depth: 0.46 }, scene), dark, [0, -0.12, -0.10], [1, 1, 1], [-0.18, 0, 0]);
  part('Jinx_Launcher_Receiver', () => MeshBuilder.CreateCylinder('Jinx_Launcher_Receiver', {
    height: 0.46, diameterTop: 0.23, diameterBottom: 0.30, tessellation: 16,
  }, scene), pink, [0, 0, 0.15], [0.92, 0.9, 1], [Math.PI / 2, 0, 0]);
  part('Jinx_Launcher_Receiver_Ring', () => MeshBuilder.CreateTorus('Jinx_Launcher_Receiver_Ring', {
    diameter: 0.25, thickness: 0.018, tessellation: 16,
  }, scene), gold, [0, 0, 0.34], [1, 1, 1], [Math.PI / 2, 0, 0]);
  part('Jinx_Launcher_Barrel', () => MeshBuilder.CreateCylinder('Jinx_Launcher_Barrel', { height: 0.77, diameterTop: 0.16, diameterBottom: 0.22, tessellation: 16 }, scene), dark, [0, 0, 0.59], [1, 1, 1], [Math.PI / 2, 0, 0]);
  part('Jinx_Launcher_Muzzle', () => MeshBuilder.CreateTorus('Jinx_Launcher_Muzzle', { diameter: 0.25, thickness: 0.035, tessellation: 18 }, scene), silver, [0, 0, 0.98], [1, 1, 1], [Math.PI / 2, 0, 0]);
  part('Jinx_Launcher_Muzzle_Glow', () => MeshBuilder.CreateTorus('Jinx_Launcher_Muzzle_Glow', { diameter: 0.14, thickness: 0.016, tessellation: 18 }, scene), cyan, [0, 0, 0.985], [1, 1, 1], [Math.PI / 2, 0, 0]);
  part('Jinx_Launcher_Hextech_Cell', () => MeshBuilder.CreateSphere('Jinx_Launcher_Hextech_Cell', { diameter: 0.18, segments: 12 }, scene), cyan, [0, 0.16, 0.18], [1, 1, 0.8]);
  for (const side of [-1, 1]) {
    part(`Jinx_Launcher_Fin_${side}`, () => MeshBuilder.CreateBox(`Jinx_Launcher_Fin_${side}`, { width: 0.055, height: 0.17, depth: 0.22 }, scene), silver, [side * 0.17, 0, 0.76], [1, 1, 1], [0, 0, side * 0.20]);
    part(`Jinx_Launcher_AmmoCell_${side}`, () => MeshBuilder.CreateCylinder(`Jinx_Launcher_AmmoCell_${side}`, { height: 0.34, diameter: 0.10, tessellation: 10 }, scene), gold, [side * 0.13, -0.02, 0.30], [1, 1, 1], [Math.PI / 2, 0, 0]);
  }
  // In the normal rear-view camera, a weapon held low in front of the torso is
  // fully occluded. Stow a slim matching silhouette across the back, and swap
  // to the hand-held prop only for rifle fire/reload poses.
  const stowed = new TransformNode('Jinx_Rocket_Launcher_Stowed', scene);
  stowed.parent = chest;
  stowed.position.set(0, 0.12, -0.70);
  stowed.rotation.set(0.08, 0, 0.52);
  const stowedPart = (name, geometry, mat, position, scaling = [1, 1, 1], rotation = [0, 0, 0]) =>
    part(name, geometry, mat, position, scaling, rotation, stowed);
  stowedPart('Jinx_Stowed_Launcher_Barrel', () => MeshBuilder.CreateCylinder('Jinx_Stowed_Launcher_Barrel', {
    height: 0.72, diameterTop: 0.095, diameterBottom: 0.12, tessellation: 18,
  }, scene), dark, [0, 0.02, 0], [1, 1, 1]);
  stowedPart('Jinx_Stowed_Launcher_Receiver', () => MeshBuilder.CreateSphere('Jinx_Stowed_Launcher_Receiver', {
    diameter: 0.12, segments: 20,
  }, scene), pink, [0, -0.08, 0], [0.9, 1.0, 0.72]);
  stowedPart('Jinx_Stowed_Launcher_Core', () => MeshBuilder.CreateSphere('Jinx_Stowed_Launcher_Core', {
    diameter: 0.105, segments: 12,
  }, scene), cyan, [0, 0.1, -0.02], [1, 1, 0.6]);
  stowedPart('Jinx_Stowed_Launcher_Cyan_Rail', () => MeshBuilder.CreateBox('Jinx_Stowed_Launcher_Cyan_Rail', {
    width: 0.030, height: 0.58, depth: 0.026,
  }, scene), cyan, [0.075, 0.015, 0.035]);
  stowedPart('Jinx_Stowed_Launcher_Pink_Band', () => MeshBuilder.CreateTorus('Jinx_Stowed_Launcher_Pink_Band', {
    diameter: 0.14, thickness: 0.018, tessellation: 16,
  }, scene), pink, [0, -0.24, 0], [1, 1, 0.75], [Math.PI / 2, 0, 0]);
  stowedPart('Jinx_Stowed_Launcher_Sight', () => MeshBuilder.CreateTorus('Jinx_Stowed_Launcher_Sight', {
    diameter: 0.17, thickness: 0.02, tessellation: 14,
  }, scene), gold, [0, 0.30, 0], [1, 1, 1]);
  launcher.setEnabled(false);
  stowed.setEnabled(true);
  let combatPoseActive = false;
  scene.onBeforeRenderObservable.add(() => {
    const t = performance.now() * 0.001;
    for (const { node, phase } of braidPairs) {
      node.rotation.x = Math.sin(t * 2.1 + phase) * 0.045;
      node.rotation.z = -phase * 0.22 + Math.sin(t * 1.7 + phase) * 0.035;
    }
    if (!combatPoseActive && scene.activeCamera) {
      root.computeWorldMatrix(true);
      const rootWorld = root.getWorldMatrix().m;
      const forward = new Vector3(rootWorld[8], 0, rootWorld[10]).normalize();
      const toCamera = scene.activeCamera.position.subtract(root.getAbsolutePosition()).normalize();
      // Hide the back-stowed launcher from the front view and reveal it to the
      // over-the-shoulder rear camera.
      stowed.setEnabled(Vector3.Dot(forward, toCamera) < -0.12);
    }
    if (launcher.isEnabled()) {
      root.computeWorldMatrix(true);
      weaponHand.computeWorldMatrix(true);
      const rootWorld = root.getWorldMatrix().m;
      const forward = new Vector3(rootWorld[8], 0, rootWorld[10]).normalize();
      const inverseHand = weaponHand.getWorldMatrix().clone();
      inverseHand.invert();
      const localForward = Vector3.TransformNormal(forward, inverseHand).normalize();
      const localUp = Vector3.TransformNormal(Vector3.Up(), inverseHand).normalize();
      const localRight = Vector3.Cross(localUp, localForward).normalize();
      const correctedUp = Vector3.Cross(localForward, localRight).normalize();
      const localBasis = Matrix.FromValues(
        localRight.x, localRight.y, localRight.z, 0,
        correctedUp.x, correctedUp.y, correctedUp.z, 0,
        localForward.x, localForward.y, localForward.z, 0,
        0, 0, 0, 1,
      );
      launcher.rotationQuaternion = Quaternion.FromRotationMatrix(localBasis);
    }
  });
  return {
    accessory: 'twin electric-blue braids + pink hextech harness + rocket launcher',
    braids: braidPairs.length,
    setCombatPose(active) {
      combatPoseActive = Boolean(active);
      launcher.setEnabled(combatPoseActive);
      stowed.setEnabled(!combatPoseActive);
    },
  };
}

export function applyLuxContinuousIdentityBabylon({ scene, skeleton, meshes, root }) {
  const findBone = (name) => skeleton.bones.find((bone) => keyOf(bone.name) === keyOf(name))?.getTransformNode();
  const chest = findBone('spine2') || findBone('spine1') || findBone('chest');
  const hand = findBone('weaponr') || findBone('hand_r') || findBone('righthand');
  if (!chest || !hand) throw new Error('Lux full-body GLB is missing a chest or hand socket.');

  const recolor = (mesh, hex, name, { clearTexture = false, metallic = 0.08, roughness = 0.78 } = {}) => {
    const source = mesh.material;
    if (!source?.clone) return;
    const finish = source.clone(`Lux_${name}`);
    if (clearTexture && 'albedoTexture' in finish) finish.albedoTexture = null;
    if ('albedoColor' in finish) finish.albedoColor = Color3.FromHexString(hex);
    if ('roughness' in finish) finish.roughness = roughness;
    if ('metallic' in finish) finish.metallic = metallic;
    finish.emissiveColor = Color3.Black();
    finish.emissiveIntensity = 0;
    mesh.material = finish;
  };
  for (const mesh of meshes) {
    const name = (mesh.material?.name || '').toLowerCase();
    if (name === 'braids') {
      recolor(mesh, '#e4bb62', 'Lux_Blonde_Braids', { clearTexture: true, roughness: 0.82 });
    } else if (name.includes('techwear jacket')) {
      recolor(mesh, '#d7dce0', 'Ivory_Mantle_Fabric', { clearTexture: true, roughness: 0.84 });
    } else if (name.includes('techwear pants')) {
      recolor(mesh, '#263d5d', 'Demacian_Navy_Fabric', { clearTexture: true, roughness: 0.82 });
    } else if (name.includes('shoes') || name.includes('boot shafts')) {
      recolor(mesh, '#263d5d', 'Demacian_Boots', { clearTexture: true, roughness: 0.72 });
    } else if (name.includes('straps') || name.includes('arm wraps') || name.includes('belt')) {
      recolor(mesh, '#9a7846', 'Antique_Gold_Leather', { clearTexture: true, metallic: 0.18, roughness: 0.72 });
    } else if (name === 'neon a') {
      recolor(mesh, '#e0bd68', 'Radiant_Gold_Trim', { metallic: 0.58, roughness: 0.35 });
    } else if (name === 'neon b') {
      recolor(mesh, '#35d8d1', 'Hextech_Cyan_Trim', { metallic: 0.36, roughness: 0.30 });
      mesh.material.emissiveColor = Color3.FromHexString('#159e9b');
      mesh.material.emissiveIntensity = 0.22;
    }
  }

  const gold = material(scene, 'Lux_Continuous_Antique_Gold', '#c5a35c', 0.42, 0.52);
  const cyan = material(scene, 'Lux_Continuous_Hextech_Cyan', '#64e6df', 0.28, 0.24);
  cyan.emissiveColor = Color3.FromHexString('#1cbab6');
  cyan.emissiveIntensity = 0.32;
  const ivory = material(scene, 'Lux_Continuous_Ivory', '#e3dfd0', 0.72, 0.08);

  primitive(scene, chest, 'Lux_Continuous_Sunburst_Gem', () => MeshBuilder.CreatePolyhedron('Lux_Continuous_Sunburst_Gem', { type: 1, size: 0.075 }, scene),
    cyan, [0, 0.02, 0.20], [0.38, 0.58, 0.18]);
  primitive(scene, chest, 'Lux_Continuous_Sunburst_Rim', () => MeshBuilder.CreateTorus('Lux_Continuous_Sunburst_Rim', { diameter: 0.13, thickness: 0.012, tessellation: 20 }, scene),
    gold, [0, 0.02, 0.185], [0.92, 1.12, 0.62], [Math.PI / 2, 0, 0]);
  for (const side of [-1, 1]) {
    primitive(scene, chest, `Lux_Continuous_Shoulder_${side}`, () => MeshBuilder.CreateSphere(`Lux_Continuous_Shoulder_${side}`, { diameter: 0.09, segments: 16 }, scene),
      ivory, [side * 0.18, 0.13, 0.015], [1.10, 0.82, 0.90]);
    primitive(scene, chest, `Lux_Continuous_Shoulder_Trim_${side}`, () => MeshBuilder.CreateTorus(`Lux_Continuous_Shoulder_Trim_${side}`, { diameter: 0.085, thickness: 0.009, tessellation: 18 }, scene),
      gold, [side * 0.18, 0.13, 0.06], [1, 0.8, 0.65], [Math.PI / 2, 0, 0]);
  }

  const staff = new TransformNode('Lux_Continuous_Radiant_Staff', scene);
  staff.parent = root;
  staff.rotationQuaternion = Quaternion.Identity();
  const rootInverse = Matrix.Identity();
  const staffWorldAnchor = Vector3.Zero();
  scene.onBeforeRenderObservable.add(() => {
    root.computeWorldMatrix(true);
    hand.computeWorldMatrix(true);
    root.getWorldMatrix().invertToRef(rootInverse);
    staffWorldAnchor.copyFrom(hand.getAbsolutePosition());
    Vector3.TransformCoordinatesToRef(staffWorldAnchor, rootInverse, staff.position);
    staff.rotationQuaternion ||= Quaternion.Identity();
    staff.rotationQuaternion.copyFrom(Quaternion.Identity());
    staff.computeWorldMatrix(true);
  });
  primitive(scene, staff, 'Lux_Continuous_Staff_Shaft', () => MeshBuilder.CreateCylinder('Lux_Continuous_Staff_Shaft', {
    diameterTop: 0.022, diameterBottom: 0.036, height: 0.90, tessellation: 12,
  }, scene), gold, [0, 0.30, 0], [1, 1, 1]);
  primitive(scene, staff, 'Lux_Continuous_Staff_Grip', () => MeshBuilder.CreateCylinder('Lux_Continuous_Staff_Grip', {
    diameter: 0.065, height: 0.18, tessellation: 12,
  }, scene), ivory, [0, 0.15, 0]);
  primitive(scene, staff, 'Lux_Continuous_Staff_Crystal', () => MeshBuilder.CreatePolyhedron('Lux_Continuous_Staff_Crystal', { type: 1, size: 0.10 }, scene),
    cyan, [0, 0.76, 0], [0.52, 1.0, 0.52]);
  primitive(scene, staff, 'Lux_Continuous_Staff_Halo', () => MeshBuilder.CreateTorus('Lux_Continuous_Staff_Halo', { diameter: 0.24, thickness: 0.016, tessellation: 24 }, scene),
    gold, [0, 0.76, 0], [1, 1, 0.72], [Math.PI / 2, 0, 0]);
  return { accessory: 'long blonde braids + ivory-and-navy Demacian suit + radiant staff' };
}

export function applyAsheContinuousIdentityBabylon({ scene, skeleton, meshes, root }) {
  const findBone = (names) => names.map((name) => skeleton.bones.find((bone) => keyOf(bone.name) === keyOf(name))?.getTransformNode()).find(Boolean);
  const chest = findBone(['spine2', 'spine1', 'chest']);
  const headBone = findBone(['head']);
  const bowHand = findBone(['hand_l', 'lefthand']);
  const forearmL = findBone(['leftforearm', 'lowerarml']);
  const forearmR = findBone(['rightforearm', 'lowerarmr']);
  if (!chest || !headBone || !bowHand) throw new Error('Ashe full-body GLB is missing a head, chest, or left-hand socket.');

  const frost = material(scene, 'Ashe_Frostglass_Cyan', '#76c8e8', 0.30, 0.30);
  frost.emissiveColor = Color3.FromHexString('#2aa4cc');
  frost.emissiveIntensity = 0.24;
  const fur = material(scene, 'Ashe_Ice_Mantle', '#e0e9e9', 0.90, 0.02);
  const silver = material(scene, 'Ashe_Silver_Trim', '#aebdc8', 0.40, 0.48);
  const deepBlue = material(scene, 'Ashe_Glacier_Blue', '#557fa8', 0.58, 0.18);
  deepBlue.emissiveColor = Color3.FromHexString('#12263a');
  deepBlue.emissiveIntensity = 0.30;
  const gold = material(scene, 'Ashe_Cold_Silver', '#d4e1e8', 0.48, 0.24);
  gold.emissiveColor = Color3.FromHexString('#263a48');
  gold.emissiveIntensity = 0.18;
  const recolor = (mesh, hex, materialName, { clearTexture = false, metallic = 0.08, roughness = 0.78 } = {}) => {
    const source = mesh.material;
    if (!source?.clone) return;
    const finish = source.clone(`Ashe_${materialName}`);
    if (clearTexture && 'albedoTexture' in finish) finish.albedoTexture = null;
    if ('albedoColor' in finish) finish.albedoColor = Color3.FromHexString(hex);
    if ('roughness' in finish) finish.roughness = roughness;
    if ('metallic' in finish) finish.metallic = metallic;
    finish.emissiveColor = Color3.Black();
    finish.emissiveIntensity = 0;
    mesh.material = finish;
  };
  for (const mesh of meshes) {
    const name = (mesh.material?.name || '').toLowerCase();
    if (name === 'braids') {
      // Ashe's pale-gold braid is a strong read at gameplay distance; keep the
      // blue on the hood/armor instead of tinting all of her hair cyan.
      recolor(mesh, '#d9c384', 'Pale_Gold_Braids', { clearTexture: true, roughness: 0.80 });
    } else if (name.includes('techwear jacket')) {
      recolor(mesh, '#cbdde5', 'Glacier_Coat', { clearTexture: true, roughness: 0.82 });
    } else if (name.includes('techwear pants')) {
      recolor(mesh, '#36556f', 'Glacier_Leggings', { clearTexture: true, roughness: 0.82 });
    } else if (name.includes('shoes') || name.includes('boot shafts')) {
      recolor(mesh, '#344f68', 'Ice_Boots', { clearTexture: true, roughness: 0.72 });
    } else if (name.includes('straps') || name.includes('arm wraps') || name.includes('belt')) {
      recolor(mesh, '#a4b8c5', 'Silver_Leather', { clearTexture: true, metallic: 0.06, roughness: 0.82 });
    } else if (name === 'neon a') {
      recolor(mesh, '#d3e7ef', 'Frost_Silver_Piping', { metallic: 0.34, roughness: 0.38 });
    } else if (name === 'neon b') {
      recolor(mesh, '#62d6f5', 'Frost_Cyan_Piping', { metallic: 0.36, roughness: 0.30 });
      mesh.material.emissiveColor = Color3.FromHexString('#20a8d5');
      mesh.material.emissiveIntensity = 0.30;
    }
  }

  primitive(scene, chest, 'Ashe_Fur_Collar', () => MeshBuilder.CreateTorus('Ashe_Fur_Collar', {
    diameter: 0.27, thickness: 0.046, tessellation: 28,
  }, scene), fur, [0, 0.16, -0.015], [1.08, 0.72, 0.78], [Math.PI / 2, 0, 0]);

  // Distinct champion read: a compact circlet, fitted breastplate,
  // fur mantle, tapered back cape, and paired forearm guards.
  primitive(scene, headBone, 'Ashe_Forehead_Circlet', () => MeshBuilder.CreateTube('Ashe_Forehead_Circlet', {
    path: [new Vector3(-0.14, 0.015, 0.19), new Vector3(-0.09, 0.045, 0.22), new Vector3(0, 0.055, 0.24),
      new Vector3(0.09, 0.045, 0.22), new Vector3(0.14, 0.015, 0.19)], radius: 0.008, tessellation: 8,
  }, scene), gold, [0, 0, 0]);
  primitive(scene, headBone, 'Ashe_Circlet_Frost_Rune', () => MeshBuilder.CreatePolyhedron('Ashe_Circlet_Frost_Rune', { type: 1, size: 0.038 }, scene),
    frost, [0, 0.055, 0.255], [0.30, 0.60, 0.28]);
  primitive(scene, chest, 'Ashe_Fitted_Breastplate', () => MeshBuilder.CreatePolyhedron('Ashe_Fitted_Breastplate', {
    type: 1, size: 0.035,
  }, scene), frost, [0, 0.10, 0.19], [0.52, 0.72, 0.22], [0, 0, Math.PI / 4]);
  primitive(scene, chest, 'Ashe_Hunter_Mantle_Back', () => MeshBuilder.CreateCylinder('Ashe_Hunter_Mantle_Back', {
    height: 0.64, diameterTop: 0.30, diameterBottom: 0.53, tessellation: 4,
  }, scene), deepBlue, [0, -0.25, -0.14], [1.16, 1, 0.34], [0, Math.PI / 4, 0]);
  primitive(scene, chest, 'Ashe_Mantle_Silver_Edge', () => MeshBuilder.CreateTube('Ashe_Mantle_Silver_Edge', {
    path: [new Vector3(-0.24, 0.05, -0.205), new Vector3(-0.19, -0.38, -0.205), new Vector3(0, -0.53, -0.205),
      new Vector3(0.19, -0.38, -0.205), new Vector3(0.24, 0.05, -0.205)], radius: 0.012, tessellation: 7,
  }, scene), silver, [0, 0, 0]);
  if (forearmL) primitive(scene, forearmL, 'Ashe_Left_Forearm_Guard', () => MeshBuilder.CreateCapsule('Ashe_Left_Forearm_Guard', {
    height: 0.34, radius: 0.085, tessellation: 14, subdivisions: 4,
  }, scene), silver, [0, 0, 0.025], [1.13, 1.04, 0.70]);
  if (forearmR) primitive(scene, forearmR, 'Ashe_Right_Forearm_Guard', () => MeshBuilder.CreateCapsule('Ashe_Right_Forearm_Guard', {
    height: 0.34, radius: 0.085, tessellation: 14, subdivisions: 4,
  }, scene), silver, [0, 0, 0.025], [1.13, 1.04, 0.70]);

  const bow = new TransformNode('Ashe_Frost_Bow', scene);
  bow.parent = root;
  const bowFrame = material(scene, 'Ashe_Frost_Bow_Frame', '#b5d9e6', 0.30, 0.42);
  bowFrame.emissiveColor = Color3.FromHexString('#3aa8ca');
  bowFrame.emissiveIntensity = 0.24;
  const bowString = material(scene, 'Ashe_Frost_Bow_String', '#e8f4f7', 0.38, 0.28);
  const limbPath = [new Vector3(-0.04, -0.58, 0), new Vector3(-0.16, -0.46, 0),
    new Vector3(-0.23, -0.26, 0), new Vector3(-0.24, 0, 0), new Vector3(-0.20, 0.26, 0),
    new Vector3(-0.12, 0.47, 0), new Vector3(-0.02, 0.60, 0)];
  primitive(scene, bow, 'Ashe_Bow_Limb', () => MeshBuilder.CreateTube('Ashe_Bow_Limb', { path: limbPath, radius: 0.028, tessellation: 14 }, scene),
    bowFrame, [0, 0, 0]);
  primitive(scene, bow, 'Ashe_Bow_Reinforcement', () => MeshBuilder.CreateTube('Ashe_Bow_Reinforcement', {
    path: [new Vector3(-0.06, -0.50, -0.045), new Vector3(-0.18, -0.26, -0.045), new Vector3(-0.19, 0, -0.045),
      new Vector3(-0.15, 0.26, -0.045), new Vector3(-0.04, 0.51, -0.045)], radius: 0.012, tessellation: 8,
  }, scene), silver, [0, 0, 0]);
  for (const y of [-0.39, 0.39]) {
    primitive(scene, bow, `Ashe_Bow_Cold_Ferrule_${y}`, () => MeshBuilder.CreateTorus(`Ashe_Bow_Cold_Ferrule_${y}`, {
      diameter: 0.102, thickness: 0.018, tessellation: 14,
    }, scene), silver, [-0.145, y, 0], [1, 1, 0.65], [Math.PI / 2, 0, 0]);
  }
  primitive(scene, bow, 'Ashe_Bow_String', () => MeshBuilder.CreateTube('Ashe_Bow_String', {
    path: [new Vector3(-0.04, -0.58, 0.01), new Vector3(0.015, -0.30, 0.01),
      new Vector3(0.025, 0, 0.01), new Vector3(0.015, 0.30, 0.01), new Vector3(-0.02, 0.60, 0.01)],
    radius: 0.007, tessellation: 6,
  }, scene), bowString, [0, 0, 0]);
  primitive(scene, bow, 'Ashe_Bow_Grip', () => MeshBuilder.CreateCylinder('Ashe_Bow_Grip', { height: 0.16, diameter: 0.075, tessellation: 10 }, scene),
    silver, [-0.20, 0, 0]);
  primitive(scene, bow, 'Ashe_Bow_Frost_Core', () => MeshBuilder.CreatePolyhedron('Ashe_Bow_Frost_Core', { type: 1, size: 0.09 }, scene),
    frost, [-0.20, 0.06, 0.01], [0.44, 0.86, 0.44]);
  const rootInverse = Matrix.Identity();
  const bowWorldAnchor = Vector3.Zero();
  scene.onBeforeRenderObservable.add(() => {
    root.computeWorldMatrix(true);
    bowHand.computeWorldMatrix(true);
    root.getWorldMatrix().invertToRef(rootInverse);
    bowWorldAnchor.copyFrom(bowHand.getAbsolutePosition());
    Vector3.TransformCoordinatesToRef(bowWorldAnchor, rootInverse, bow.position);
    // The grip is authored 0.20 m left of the bow's local origin; offset the
    // root so the animated palm actually wraps around that grip.
    bow.position.x += 0.20;
    bow.rotationQuaternion ||= Quaternion.Identity();
    bow.rotationQuaternion.copyFrom(Quaternion.Identity());
    bow.computeWorldMatrix(true);
  });
  return { accessory: 'pale-gold braid + ice circlet + blue-silver archer outfit + hand-anchored frost recurve bow' };
}

export function applyLuxIdentityBabylon({ scene, rigged, skeleton, root }) {
  if (root) {
    root.scaling.x *= 0.82;
    root.scaling.z *= 0.88;
    root.computeWorldMatrix(true);
  }
  const transform = (name) => rigged.transformNodes.find((node) => keyOf(node.name) === keyOf(name));
  const headBone = transform('head');
  const chestBone = transform('chest');
  const handSlot = transform('handslot.r');
  if (!headBone || !chestBone) throw new Error('Lux rig is missing head or chest attachment nodes.');
  const proportions = {
    head: [0.74, 0.78, 0.76], spine: [0.74, 1.08, 0.78], chest: [0.70, 1.04, 0.74],
    upperlegl: [0.84, 1.34, 0.86], upperlegr: [0.84, 1.34, 0.86], lowerlegl: [0.88, 1.20, 0.88], lowerlegr: [0.88, 1.20, 0.88],
    upperarml: [0.72, 1.00, 0.76], upperarmr: [0.72, 1.00, 0.76], lowerarml: [0.78, 1.04, 0.80], lowerarmr: [0.78, 1.04, 0.80],
    handl: [0.92, 0.92, 0.92], handr: [0.92, 0.92, 0.92],
  };
  for (const bone of skeleton.bones) {
    const ratio = proportions[keyOf(bone.name)];
    if (!ratio) continue;
    const target = bone.getTransformNode();
    if (target) target.scaling.multiplyInPlace(new Vector3(...ratio));
    else bone.scaling.multiplyInPlace(new Vector3(...ratio));
  }

  const skin = material(scene, 'Lux_Skin', '#d9aa89', 0.9);
  skin.emissiveColor = Color3.FromHexString('#512d20');
  skin.emissiveIntensity = 0.18;
  const navy = material(scene, 'Lux_Demacian_Navy', '#283d59', 0.84);
  const white = material(scene, 'Lux_Enamel', '#ded9c8', 0.44, 0.06);
  const gold = material(scene, 'Lux_Gold', '#b69755', 0.36, 0.54);
  const blonde = material(scene, 'Lux_Golden_Hair', '#d9b66a', 0.86);
  blonde.emissiveColor = Color3.FromHexString('#5e4826');
  blonde.emissiveIntensity = 0.10;
  const light = material(scene, 'Lux_Radiant_Crystal', '#ffe29a', 0.24, 0.08);
  light.emissiveColor = Color3.FromHexString('#d19d34');
  light.emissiveIntensity = 0.28;
  const ink = material(scene, 'Lux_Face_Detail', '#493331', 0.82);
  const eyeWhite = material(scene, 'Lux_Eye_White', '#f2eadb', 0.55);
  const iris = material(scene, 'Lux_Eye_Blue', '#4b9cb6', 0.35, 0.04);
  for (const mesh of rigged.meshes) {
    if (/Rogue_Head|Rogue_Cape|1H_Wand|2H_Staff|Spellbook/.test(mesh.name)) mesh.isVisible = false;
    else if (/Rogue_Body|Rogue_Arm/.test(mesh.name)) mesh.material = navy;
    else if (/Rogue_Leg/.test(mesh.name)) mesh.material = navy;
    else if (mesh.parent?.name.startsWith('handslot')) mesh.isVisible = false;
  }
  for (const node of rigged.transformNodes) if (/Rogue_Cape/.test(node.name)) node.setEnabled(false);

  const head = new TransformNode('Lux_Head_Identity', scene);
  head.parent = headBone;
  primitive(scene, chestBone, 'Lux_Neck', () => MeshBuilder.CreateCapsule('Lux_Neck', {
    height: 0.25, radius: 0.105, tessellation: 20, subdivisions: 6,
  }, scene), skin, [0, 0.23, 0.04], [0.92, 1, 0.92]);
  sphere(scene, head, 'Lux_Face', skin, [0, 0.39, 0.015], [0.39, 0.44, 0.31]);
  for (const side of [-1, 1]) {
    sphere(scene, head, `Lux_Eye_White_${side}`, eyeWhite, [side * 0.115, 0.445, 0.311], [0.066, 0.075, 0.024]);
    sphere(scene, head, `Lux_Eye_Iris_${side}`, iris, [side * 0.115, 0.443, 0.332], [0.039, 0.051, 0.015]);
    sphere(scene, head, `Lux_Eye_Pupil_${side}`, ink, [side * 0.115, 0.443, 0.343], [0.020, 0.032, 0.010]);
    primitive(scene, head, `Lux_Hair_Lock_${side}`, () => MeshBuilder.CreateTube(`Lux_Hair_Lock_${side}`, {
      path: [new Vector3(side * 0.27, 0.34, 0.05), new Vector3(side * 0.35, 0.18, 0.14),
        new Vector3(side * 0.35, 0.02, 0.15), new Vector3(side * 0.30, -0.12, 0.08),
        new Vector3(side * 0.25, -0.20, -0.02)],
      tessellation: 16, radiusFunction: (_i, distance) => 0.009 + 0.048 * Math.sin(Math.PI * Math.min(distance / 0.62, 1)) ** 0.72,
    }, scene), blonde, [0, 0, 0]);
    primitive(scene, head, `Lux_Brow_${side}`, () => MeshBuilder.CreateBox(`Lux_Brow_${side}`, { width: 0.105, height: 0.025, depth: 0.025 }, scene),
      blonde, [side * 0.115, 0.535, 0.34], [1, 1, 1], [0, 0, side * -0.08]);
    primitive(scene, head, `Lux_Hair_Tie_${side}`, () => MeshBuilder.CreateTorus(`Lux_Hair_Tie_${side}`, { diameter: 0.085, thickness: 0.016, tessellation: 18 }, scene),
      gold, [side * 0.29, 0.01, 0.10], [1, 1, 0.8], [Math.PI / 2, 0, 0]);
  }
  sphere(scene, head, 'Lux_Nose', skin, [0, 0.35, 0.365], [0.050, 0.052, 0.045]);
  primitive(scene, head, 'Lux_Smile', () => MeshBuilder.CreateBox('Lux_Smile', { width: 0.082, height: 0.012, depth: 0.012 }, scene),
    ink, [0, 0.275, 0.304]);
  sphere(scene, head, 'Lux_Hair_Crown', blonde, [0, 0.53, 0.035], [0.32, 0.23, 0.29]);
  sphere(scene, head, 'Lux_Hair_Back_Mass', blonde, [0, 0.16, -0.20], [0.26, 0.32, 0.13]);
  sphere(scene, head, 'Lux_Swept_Front_Bang', blonde, [0.035, 0.585, 0.29], [0.285, 0.095, 0.105]).rotation.z = -0.12;
  primitive(scene, head, 'Lux_Sun_Circlet', () => MeshBuilder.CreateTorus('Lux_Sun_Circlet', { diameter: 0.44, thickness: 0.020, tessellation: 32 }, scene),
    gold, [0, 0.58, 0.17], [0.94, 0.68, 0.74], [Math.PI / 2, 0, -0.03]);
  primitive(scene, head, 'Lux_Circlet_Gem', () => MeshBuilder.CreatePolyhedron('Lux_Circlet_Gem', { type: 1, size: 0.10 }, scene),
    light, [0, 0.65, 0.30], [0.26, 0.42, 0.18]);

  // Layered chest pieces keep the Demacian white/navy/gold read at gameplay scale.
  sphere(scene, chestBone, 'Lux_White_Tabard', white, [0, -0.12, 0.315], [0.27, 0.48, 0.085]);
  primitive(scene, chestBone, 'Lux_Gold_Edge_Left', () => MeshBuilder.CreateBox('Lux_Gold_Edge_Left', { width: 0.035, height: 0.70, depth: 0.025 }, scene),
    gold, [-0.20, -0.12, 0.385], [1, 1, 1], [0, 0, -0.10]);
  primitive(scene, chestBone, 'Lux_Gold_Edge_Right', () => MeshBuilder.CreateBox('Lux_Gold_Edge_Right', { width: 0.035, height: 0.70, depth: 0.025 }, scene),
    gold, [0.20, -0.12, 0.385], [1, 1, 1], [0, 0, 0.10]);
  for (const side of [-1, 1]) {
    sphere(scene, chestBone, `Lux_Shoulder_Pauldron_${side}`, white, [side * 0.31, 0.14, 0.02], [0.105, 0.085, 0.105]);
    sphere(scene, chestBone, `Lux_Shoulder_Gold_${side}`, gold, [side * 0.31, 0.14, 0.105], [0.060, 0.052, 0.030]);
  }
  primitive(scene, chestBone, 'Lux_Sunburst_Core', () => MeshBuilder.CreatePolyhedron('Lux_Sunburst_Core', { type: 1, size: 0.09 }, scene),
    light, [0, 0.05, 0.43], [0.7, 1.15, 0.48]);

  if (handSlot) {
    const staff = new TransformNode('Lux_Radiant_Staff', scene);
    staff.parent = handSlot;
    handSlot.computeWorldMatrix(true);
    const bindRotation = Quaternion.Identity();
    handSlot.getWorldMatrix().decompose(Vector3.One(), bindRotation, Vector3.Zero());
    staff.rotationQuaternion = bindRotation.conjugateInPlace();
    primitive(scene, staff, 'Lux_Staff_Shaft', () => MeshBuilder.CreateCylinder('Lux_Staff_Shaft', { diameter: 0.055, height: 1.55, tessellation: 14 }, scene),
      gold, [0, 0.38, 0], [1, 1, 1]);
    primitive(scene, staff, 'Lux_Staff_Halo', () => MeshBuilder.CreateTorus('Lux_Staff_Halo', { diameter: 0.25, thickness: 0.018, tessellation: 28 }, scene),
      gold, [0, 1.13, 0], [1, 0.78, 1], [Math.PI / 2, 0, 0]);
    primitive(scene, staff, 'Lux_Staff_Crystal', () => MeshBuilder.CreatePolyhedron('Lux_Staff_Crystal', { type: 1, size: 0.095 }, scene),
      light, [0, 1.15, 0], [0.72, 1.22, 0.68]);
  }
  return { accessory: 'golden hair + Demacian tabard + sunburst + radiant staff' };
}

export function applyAnnieIdentityBabylon({ scene, rigged, skeleton }) {
  const transform = (name) => rigged.transformNodes.find((node) => keyOf(node.name) === keyOf(name));
  const headBone = transform('head');
  const chestBone = transform('chest');
  const handSlot = transform('handslot.r');
  if (!headBone || !chestBone) throw new Error('Annie rig is missing head or chest attachment nodes.');
  const proportions = {
    // Annie is short, but keep a readable child hero silhouette instead of
    // shrinking her face into the oversized mage torso.
    head: [1.30, 1.32, 1.26], spine: [0.84, 0.94, 0.88], chest: [0.82, 0.94, 0.86],
    upperlegl: [1, 0.94, 1], upperlegr: [1, 0.94, 1], lowerlegl: [1, 0.96, 1], lowerlegr: [1, 0.96, 1],
    upperarml: [0.84, 0.96, 0.86], upperarmr: [0.84, 0.96, 0.86], lowerarml: [0.90, 1, 0.90], lowerarmr: [0.90, 1, 0.90], handl: [0.96, 0.96, 0.96], handr: [0.96, 0.96, 0.96],
  };
  for (const bone of skeleton.bones) {
    const ratio = proportions[keyOf(bone.name)];
    if (!ratio) continue;
    const target = bone.getTransformNode();
    if (target) target.scaling.multiplyInPlace(new Vector3(...ratio));
    else bone.scaling.multiplyInPlace(new Vector3(...ratio));
  }

  const skin = material(scene, 'Annie_Skin', '#e7b590', 0.92);
  skin.emissiveColor = Color3.FromHexString('#5b2d20');
  skin.emissiveIntensity = 0.24;
  const hair = material(scene, 'Annie_Copper_Hair', '#c64d32', 0.82);
  hair.emissiveColor = Color3.FromHexString('#732118');
  hair.emissiveIntensity = 0.24;
  const hairLight = material(scene, 'Annie_Hair_Light', '#e27648', 0.78);
    const dress = material(scene, 'Annie_Oxblood_Dress', '#61313b', 0.84);
    const red = material(scene, 'Annie_Red_Coat', '#a74544', 0.78);
    const bib = material(scene, 'Annie_Cream_Bib', '#d9c8a8', 0.78);
  const gold = material(scene, 'Annie_Antique_Gold', '#bd9850', 0.48, 0.38);
  const cream = material(scene, 'Annie_Tibbers_Fur', '#bd8050', 0.9);
  cream.emissiveColor = Color3.FromHexString('#63351b');
  cream.emissiveIntensity = 0.24;
  const muzzle = material(scene, 'Annie_Tibbers_Muzzle', '#e1bd92', 0.9);
  const ember = material(scene, 'Annie_Pyromancy', '#ff7935', 0.3, 0.02);
  ember.emissiveColor = Color3.FromHexString('#ff5122');
  ember.emissiveIntensity = 0.8;
  const eyeWhite = material(scene, 'Annie_Eye_White', '#f4eadb', 0.52);
  const iris = material(scene, 'Annie_Eye_Amber', '#b97642', 0.4, 0.02);
  const ink = material(scene, 'Annie_Face_Detail', '#372823', 0.8);

    for (const mesh of rigged.meshes) {
    if (/Mage_Hat|Mage_Cape|Mage_Head|1H_Wand|2H_Staff|Spellbook/.test(mesh.name)) mesh.isVisible = false;
      else if (/Mage_Body|Mage_Arm/.test(mesh.name)) mesh.material = dress;
      else if (/Mage_Leg/.test(mesh.name)) mesh.material = skin;
    else if (mesh.parent?.name.startsWith('handslot')) mesh.isVisible = false;
  }
  for (const node of rigged.transformNodes) if (/Mage_Hat|Mage_Cape/.test(node.name)) node.setEnabled(false);

  const head = new TransformNode('Annie_Head_Identity', scene);
  head.parent = headBone;
    sphere(scene, head, 'Annie_Face', skin, [0, 0.32, 0.055], [0.50, 0.50, 0.38]);
  for (const side of [-1, 1]) {
    sphere(scene, head, `Annie_Ear_${side}`, skin, [side * 0.34, 0.31, -0.015], [0.105, 0.15, 0.10]);
      sphere(scene, head, `Annie_Eye_White_${side}`, eyeWhite, [side * 0.135, 0.37, 0.368], [0.068, 0.078, 0.024]);
      sphere(scene, head, `Annie_Eye_Iris_${side}`, iris, [side * 0.135, 0.368, 0.391], [0.040, 0.053, 0.015]);
      sphere(scene, head, `Annie_Eye_Pupil_${side}`, ink, [side * 0.135, 0.368, 0.402], [0.020, 0.031, 0.009]);
      sphere(scene, head, `Annie_Pigtail_Bun_${side}`, hair, [side * 0.30, 0.48, 0.015], [0.14, 0.13, 0.14]);
    primitive(scene, head, `Annie_Pigtail_Tail_${side}`, () => MeshBuilder.CreateTube(`Annie_Pigtail_Tail_${side}`, {
        path: [new Vector3(side * 0.30, 0.46, 0.005), new Vector3(side * 0.38, 0.35, 0.015),
          new Vector3(side * 0.39, 0.23, 0.025)],
        radius: 0.055, tessellation: 12,
    }, scene), hair, [0, 0, 0]);
  }
  sphere(scene, head, 'Annie_Nose', skin, [0, 0.285, 0.33], [0.045, 0.045, 0.035]);
  primitive(scene, head, 'Annie_Smile', () => MeshBuilder.CreateBox('Annie_Smile', { width: 0.074, height: 0.012, depth: 0.012 }, scene),
    ink, [0, 0.22, 0.30]);
    sphere(scene, head, 'Annie_Hair_Crown', hair, [0, 0.61, 0.0], [0.46, 0.28, 0.39]);
    primitive(scene, head, 'Annie_Front_Hairline', () => MeshBuilder.CreateSphere('Annie_Front_Hairline', { diameter: 1, segments: 24 }, scene),
      hairLight, [0, 0.52, 0.25], [0.38, 0.14, 0.13]);
    primitive(scene, head, 'Annie_Headband', () => MeshBuilder.CreateTube('Annie_Headband', {
      path: [new Vector3(-0.32, 0.50, 0.25), new Vector3(-0.18, 0.54, 0.33), new Vector3(0, 0.55, 0.35),
        new Vector3(0.18, 0.54, 0.33), new Vector3(0.32, 0.50, 0.25)], radius: 0.018, tessellation: 8,
    }, scene), red, [0, 0, 0]);

  // A fitted coat front and flared skirt avoid covering her whole torso like a rigid cone.
    sphere(scene, chestBone, 'Annie_Pinafore', red, [0, -0.03, 0.30], [0.25, 0.32, 0.065]);
    primitive(scene, chestBone, 'Annie_Skirt', () => MeshBuilder.CreateCylinder('Annie_Skirt', { height: 0.20, diameterTop: 0.39, diameterBottom: 0.49, tessellation: 28 }, scene),
      red, [0, -0.30, 0.10]);
    sphere(scene, chestBone, 'Annie_Bib', bib, [0, 0.06, 0.36], [0.16, 0.18, 0.025]);
    for (let button = 0; button < 2; button++) sphere(scene, chestBone, `Annie_Coat_Button_${button}`, gold, [0, -0.04 - button * 0.10, 0.385], [0.018, 0.018, 0.012]);
  primitive(scene, chestBone, 'Annie_Collar', () => MeshBuilder.CreateTorus('Annie_Collar', { diameter: 0.42, thickness: 0.05, tessellation: 24 }, scene),
    gold, [0, 0.18, 0.08], [1, 1, 0.9], [Math.PI / 2, 0, 0]);
  primitive(scene, chestBone, 'Annie_Ember_Brooch', () => MeshBuilder.CreatePolyhedron('Annie_Ember_Brooch', { type: 1, size: 0.085 }, scene),
    ember, [0, 0.02, 0.34], [0.65, 0.85, 0.55]);

  // Tibbers rides at her shoulder as a recognizable plush companion.
    const tibbers = new TransformNode('Annie_Tibbers_Pack', scene);
    tibbers.parent = chestBone;
    sphere(scene, tibbers, 'Annie_Tibbers_Body', cream, [-0.08, -0.04, 0.56], [0.19, 0.21, 0.15]);
    sphere(scene, tibbers, 'Annie_Tibbers_Head', cream, [-0.08, 0.13, 0.58], [0.20, 0.18, 0.16]);
  for (const side of [-1, 1]) {
      sphere(scene, tibbers, `Annie_Tibbers_Ear_${side}`, cream, [-0.08 + side * 0.14, 0.27, 0.55], [0.065, 0.07, 0.055]);
      sphere(scene, tibbers, `Annie_Tibbers_Eye_${side}`, ink, [-0.08 + side * 0.065, 0.14, 0.735], [0.026, 0.028, 0.016]);
  }
    sphere(scene, tibbers, 'Annie_Tibbers_Muzzle', muzzle, [-0.08, 0.07, 0.75], [0.085, 0.060, 0.035]);
    sphere(scene, tibbers, 'Annie_Tibbers_Nose', ink, [-0.08, 0.085, 0.786], [0.022, 0.018, 0.014]);
  if (handSlot) {
    const flame = new TransformNode('Annie_Palm_Flame', scene);
    flame.parent = handSlot;
      primitive(scene, flame, 'Annie_Fire_Core', () => MeshBuilder.CreatePolyhedron('Annie_Fire_Core', { type: 1, size: 0.085 }, scene),
        ember, [0, 0.05, 0.12], [0.8, 1.3, 0.8]);
    primitive(scene, flame, 'Annie_Fire_Tongue_Left', () => MeshBuilder.CreateCylinder('Annie_Fire_Tongue_Left', { diameterTop: 0, diameterBottom: 0.09, height: 0.20, tessellation: 6 }, scene),
      ember, [-0.055, 0.16, 0.12], [1, 1, 1], [0, 0, -0.26]);
    primitive(scene, flame, 'Annie_Fire_Tongue_Right', () => MeshBuilder.CreateCylinder('Annie_Fire_Tongue_Right', { diameterTop: 0, diameterBottom: 0.075, height: 0.17, tessellation: 6 }, scene),
      ember, [0.055, 0.15, 0.12], [1, 1, 1], [0, 0, 0.28]);
  }
  return { accessory: 'copper twin tails + red pinafore + Tibbers shoulder plush + palm ember' };
}
