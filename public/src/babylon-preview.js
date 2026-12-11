import {
  ArcRotateCamera,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  SceneLoader,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF/index.js';
import { bindSculptToBabylonRig } from './babylon-sculpt-binding.js';
import { bindWeaponToBabylonRig } from './babylon-weapon-binding.js';
import { cleanHeroVertexColors } from './hero-surface-babylon.js';
import { BABYLON_HERO_ROSTER, resolveBabylonHero } from './hero-roster-babylon.js';
import { applyAnnieIdentityBabylon, applyLuxIdentityBabylon, applyTeemoIdentityBabylon } from './hero-identity-babylon.js';

const canvas = document.getElementById('renderCanvas');
const errorPanel = document.getElementById('error');
const engineLabel = document.getElementById('engineLabel');
const heroId = resolveBabylonHero(new URLSearchParams(location.search).get('hero'));
const heroConfig = BABYLON_HERO_ROSTER[heroId];
// Let art review compare an approved local concept GLB against its roster rig
// without changing the production roster assignment.
const previewParams = new URLSearchParams(location.search);
const previewAsset = previewParams.get('asset');
const previewBody = previewParams.get('body') || heroConfig.body || (previewAsset ? 'external-asset' : null);

async function createEngine() {
  // WebGL 2 is the reliable baseline for the game's broad browser/mobile target.
  // WebGPU can be enabled as an optional path after device coverage is measured.
  const webgl = new Engine(canvas, true, { powerPreference: 'high-performance', stencil: true }, true);
  engineLabel.textContent = 'BABYLON · WEBGL 2';
  return webgl;
}

function makeMaterial(scene, name, color, metalness, roughness, emissive = null) {
  const material = new PBRMaterial(name, scene);
  material.albedoColor = Color3.FromHexString(color);
  material.metallic = metalness;
  material.roughness = roughness;
  if (emissive) material.emissiveColor = Color3.FromHexString(emissive);
  return material;
}

function fitStaticHeroArt({ scene, root, sourceRoot, sourceMeshes, targetHeight, upAxis = 'x' }) {
  const fit = new TransformNode('Static_Hero_Art_Fit', scene);
  fit.parent = root;
  fit.rotation.z = upAxis === 'y' ? 0 : -Math.PI / 2; // image-derived concepts use X-up; glTF assets usually use Y-up
  sourceRoot.parent = fit;
  root.computeWorldMatrix(true);
  const rootInverse = root.getWorldMatrix().clone().invert();
  const localBounds = () => {
    const worldBounds = sourceRoot.getHierarchyBoundingVectors(true);
    return {
      min: Vector3.TransformCoordinates(worldBounds.min, rootInverse),
      max: Vector3.TransformCoordinates(worldBounds.max, rootInverse),
    };
  };
  let bounds = localBounds();
  const height = Math.max(0.01, bounds.max.y - bounds.min.y);
  fit.scaling.setAll(targetHeight / height);
  fit.computeWorldMatrix(true);
  bounds = localBounds();
  fit.position.x -= (bounds.min.x + bounds.max.x) * 0.5;
  fit.position.y -= bounds.min.y;
  fit.position.z -= (bounds.min.z + bounds.max.z) * 0.5;
  for (const mesh of sourceMeshes) { mesh.receiveShadows = true; mesh.isPickable = false; }
  return { root: fit, meshes: sourceMeshes, vertices: sourceMeshes.reduce((sum, mesh) => sum + (mesh.getTotalVertices?.() || 0), 0), deformBones: 0, handAnchors: { left: null, right: null } };
}

function smoothImportedVertexColors(mesh, passes = 7, blend = 0.48, gamma = 1) {
  const source = mesh.getVerticesData(VertexBuffer.ColorKind);
  const indices = mesh.getIndices();
  if (!source || !indices?.length) return false;
  const components = source.length / mesh.getTotalVertices();
  if (components !== 3 && components !== 4) return false;
  const neighbors = Array.from({ length: mesh.getTotalVertices() }, () => new Set());
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    neighbors[a].add(b); neighbors[a].add(c);
    neighbors[b].add(a); neighbors[b].add(c);
    neighbors[c].add(a); neighbors[c].add(b);
  }
  let colors = new Float32Array(source);
  for (let pass = 0; pass < passes; pass++) {
    const next = new Float32Array(colors.length);
    for (let vertex = 0; vertex < neighbors.length; vertex++) {
      const begin = vertex * components;
      const adjacent = neighbors[vertex];
      if (!adjacent.size) { for (let c = 0; c < components; c++) next[begin + c] = colors[begin + c]; continue; }
      const sum = new Float32Array(components);
      for (const other of adjacent) for (let c = 0; c < components; c++) sum[c] += colors[other * components + c];
      for (let c = 0; c < components; c++) next[begin + c] = colors[begin + c] * (1 - blend) + (sum[c] / adjacent.size) * blend;
    }
    colors = next;
  }
  if (gamma !== 1) for (let i = 0; i < colors.length; i += components) {
    for (let c = 0; c < 3; c++) colors[i + c] = Math.pow(Math.max(0, colors[i + c]), gamma);
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, components);
  return true;
}

function paintLuxConceptSculpt(meshes) {
  const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const palette = {
    armor: rgb('253A59'), cloth: rgb('E5E0CF'), skin: rgb('D6A27D'), hair: rgb('DAB45E'),
    trim: rgb('C2A25D'), crystal: rgb('63DBF2'),
  };
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
  let painted = 0;
  for (const mesh of meshes) {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!positions) continue;
    mesh.computeWorldMatrix(true);
    const matrix = mesh.getWorldMatrix();
    const colors = new Float32Array(mesh.getTotalVertices() * 4);
    for (let i = 0; i < positions.length; i += 3) {
      const p = Vector3.TransformCoordinates(new Vector3(positions[i], positions[i + 1], positions[i + 2]), matrix);
      const face = smooth(1.38, 1.53, p.y) * (1 - smooth(1.73, 1.82, p.y))
        * (1 - smooth(0.16, 0.25, Math.abs(p.x))) * (1 - smooth(-0.10, 0.03, p.z));
      const hair = Math.max(smooth(1.68, 1.82, p.y), (1 - smooth(0.10, 0.28, Math.abs(p.x))) * smooth(0.08, 0.25, p.z) * smooth(1.28, 1.55, p.y));
      const whiteTabard = (1 - smooth(0.09, 0.19, Math.abs(p.x))) * (1 - smooth(-0.16, -0.02, p.z))
        * smooth(0.45, 0.61, p.y) * (1 - smooth(1.30, 1.44, p.y));
      const bareArms = (1 - smooth(0.22, 0.39, Math.abs(p.x))) * (1 - smooth(-0.13, 0.02, p.z))
        * smooth(0.98, 1.14, p.y) * (1 - smooth(1.46, 1.61, p.y));
      const staff = (1 - smooth(0.035, 0.075, Math.abs(p.x + 0.34))) * smooth(0.06, 0.18, p.y) * (1 - smooth(1.82, 1.96, p.y));
      let color = palette.armor;
      color = mix(color, palette.cloth, whiteTabard * 0.94);
      color = mix(color, palette.skin, Math.max(face, bareArms) * 0.96);
      color = mix(color, palette.hair, hair * (1 - face));
      const trim = Math.max(staff, (1 - smooth(0.018, 0.035, Math.abs(Math.abs(p.x) - 0.19))) * whiteTabard);
      color = mix(color, palette.trim, trim * 0.94);
      const crystal = staff * smooth(1.72, 1.88, p.y);
      color = mix(color, palette.crystal, crystal);
      const dst = (i / 3) * 4;
      colors[dst] = color[0]; colors[dst + 1] = color[1]; colors[dst + 2] = color[2]; colors[dst + 3] = 1;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
    painted++;
  }
  return painted;
}

async function start() {
  const engine = await createEngine();
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.012, 0.022, 0.045, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = new Color3(0.025, 0.065, 0.105);
  scene.fogDensity = 0.012;
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType = 1;
  scene.imageProcessingConfiguration.exposure = 1.15;
  scene.imageProcessingConfiguration.contrast = 1.18;

  const target = new Vector3(0, heroConfig.height * 0.43, 0);
  const camera = new ArcRotateCamera('hero-camera', -Math.PI / 2 - 0.16, 1.28, Math.max(2.65, heroConfig.height * 1.9), target, scene);
  camera.lowerRadiusLimit = Math.max(2.35, heroConfig.height * 1.25);
  camera.upperRadiusLimit = 10;
  camera.wheelPrecision = 45;
  camera.panningSensibility = 0;
  camera.attachControl(canvas, true);

  const hemi = new HemisphericLight('cool-sky-fill', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.92;
  hemi.diffuse = new Color3(0.55, 0.73, 0.93);
  hemi.groundColor = new Color3(0.045, 0.075, 0.12);

  const key = new DirectionalLight('cinematic-key', new Vector3(-0.45, -1, 0.35), scene);
  key.position = new Vector3(6, 10, -5);
  key.intensity = 1.45;
  key.diffuse = new Color3(0.72, 0.84, 1.0);
  key.shadowMinZ = 0.1;
  key.shadowMaxZ = 80;
  const shadows = new ShadowGenerator(1024, key);
  shadows.useBlurExponentialShadowMap = true;
  shadows.blurKernel = 24;

  const cyan = new PointLight('cyan-rim', new Vector3(-3, 2.8, 1.2), scene);
  cyan.diffuse = new Color3(0.06, 0.7, 1.0);
  cyan.intensity = 10;
  cyan.range = 13;
  const magenta = new PointLight('magenta-rim', new Vector3(3.5, 2.2, -2.5), scene);
  magenta.diffuse = new Color3(1.0, 0.08, 0.38);
  magenta.intensity = 4.5;
  magenta.range = 12;
  const portraitFill = new PointLight('portrait-fill', new Vector3(-3.2, 3.0, -3.8), scene);
  portraitFill.diffuse = new Color3(0.5, 0.78, 1.0);
  portraitFill.intensity = 9;
  portraitFill.range = 10;

  const floor = MeshBuilder.CreateGround('wet-metal-floor', { width: 32, height: 32, subdivisions: 1 }, scene);
  const floorMat = makeMaterial(scene, 'wet-metal', '#111a25', 0.18, 0.62);
  floorMat.environmentIntensity = 0.38;
  floor.material = floorMat;
  floor.receiveShadows = true;

  const stage = MeshBuilder.CreateCylinder('hero-stage', { diameter: 2.25, height: 0.12, tessellation: 12 }, scene);
  stage.position.y = 0.06;
  stage.material = makeMaterial(scene, 'stage-alloy', '#334858', 0.64, 0.31);
  stage.receiveShadows = true;
  const stageRing = MeshBuilder.CreateTorus('stage-cyan-ring', { diameter: 2.42, thickness: 0.035, tessellation: 72 }, scene);
  stageRing.position.y = 0.14;
  const ringMat = new StandardMaterial('stage-emissive', scene);
  ringMat.emissiveColor = new Color3(0.05, 0.72, 1.0);
  ringMat.disableLighting = true;
  stageRing.material = ringMat;

  const skylineMat = makeMaterial(scene, 'skyline-alloy', '#162b40', 0.58, 0.42);
  skylineMat.emissiveColor = new Color3(0.009, 0.025, 0.055);
  for (let i = 0; i < 18; i++) {
    const height = 6 + ((i * 17) % 10);
    const tower = MeshBuilder.CreateBox(`skyline-${i}`, { width: 1.5 + (i % 3) * 0.35, height, depth: 2.0 }, scene);
    tower.position.set(-12 + (i % 6) * 4.8, height / 2 - 0.1, 10 + Math.floor(i / 6) * 2.8);
    tower.material = skylineMat;
    const stripeMat = new StandardMaterial(`tower-neon-${i}`, scene);
    stripeMat.emissiveColor = i % 3 === 0 ? new Color3(0.95, 0.08, 0.36) : new Color3(0.03, 0.62, 0.98);
    stripeMat.disableLighting = true;
    const stripe = MeshBuilder.CreateBox(`tower-light-${i}`, { width: 0.045, height: height * 0.78, depth: 0.035 }, scene);
    stripe.position.set(tower.position.x, tower.position.y + 0.08, tower.position.z - 1.02);
    stripe.material = stripeMat;
  }

  const glow = new GlowLayer('neon-bloom', scene, { blurKernelSize: 48 });
  glow.intensity = 0.6;
  const post = new DefaultRenderingPipeline('cyber-cinema', true, scene, [camera]);
  post.bloomEnabled = true;
  post.bloomThreshold = 0.78;
  post.bloomWeight = 0.24;
  post.bloomKernel = 48;
  post.fxaaEnabled = true;

  const rigged = await SceneLoader.ImportMeshAsync(null, '/assets/kaykit-adventurers/', heroConfig.rig, scene);
  const rigSourceRoot = rigged.meshes.find((mesh) => !mesh.parent) || rigged.meshes[0];
  const root = new TransformNode(`${heroId}-character-root`, scene);
  root.rotation.y = Math.PI;
  rigSourceRoot.parent = root;
  root.computeWorldMatrix(true);
  const targetHeight = heroConfig.height;
  const coreRigMeshes = rigged.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0
    && /(?:^|_)(?:Body|ArmLeft|ArmRight|LegLeft|LegRight|Head)$/i.test(mesh.name));
  if (!coreRigMeshes.length) throw new Error(`No humanoid body meshes found for ${heroId}.`);
  const coreRigBounds = () => {
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const mesh of coreRigMeshes) {
      mesh.computeWorldMatrix(true);
      const bounds = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(bounds.minimumWorld);
      max.maximizeInPlace(bounds.maximumWorld);
    }
    return { min, max };
  };
  const rigBoundsAtUnitScale = coreRigBounds();
  const rigHeight = Math.max(0.01, rigBoundsAtUnitScale.max.y - rigBoundsAtUnitScale.min.y);
  root.scaling.setAll(targetHeight / rigHeight);
  root.computeWorldMatrix(true);
  const rigBounds = coreRigBounds();
  root.position.x -= (rigBounds.min.x + rigBounds.max.x) * 0.5;
  root.position.y -= rigBounds.min.y;
  root.position.z -= (rigBounds.min.z + rigBounds.max.z) * 0.5;

  const skeleton = rigged.skeletons[0];
  if (!skeleton) throw new Error('Knight animation asset has no skeleton.');
  const idlePoseClip = rigged.animationGroups.find((group) => group.name.toLowerCase() === 'idle');
  if (idlePoseClip && previewParams.get('bindPose') !== '1') {
    idlePoseClip.start(true);
    idlePoseClip.goToFrame(idlePoseClip.from);
    scene.render(); // skin weights must be fitted to the same idle pose used by the authored sculpt
  }
  let bound = { meshes: [], vertices: 0, deformBones: 0, handAnchors: { left: null, right: null } };
  if (previewBody) {
    const assetPath = previewAsset ? previewAsset.split('/') : [];
    const assetFile = assetPath.length ? assetPath.pop() : previewBody;
    const sculpt = await SceneLoader.ImportMeshAsync(null,
      previewAsset ? `/assets/${assetPath.join('/')}/` : '/assets/hero-prototypes/', assetFile, scene);
    const sculptRoot = sculpt.meshes.find((mesh) => !mesh.parent) || sculpt.meshes[0];
    const sculptMeshes = sculpt.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0);
    let surfaceFinish = null;
    const paintConcept = heroId === 'lux' && previewParams.get('paint') === '1';
    if (previewParams.get('clean') === '1') {
      surfaceFinish = cleanHeroVertexColors(scene, sculptMeshes, {
        passes: Number(previewParams.get('passes')) || 5,
        blend: Number(previewParams.get('blend')) || 0.28,
        gamma: Number(previewParams.get('gamma')) || 0.92,
      });
    } else if (previewParams.get('smooth') === '1') {
      for (const mesh of sculptMeshes) smoothImportedVertexColors(
        mesh,
        Number(previewParams.get('passes')) || 7,
        0.48,
        Number(previewParams.get('gamma')) || 1,
      );
      const painted = makeMaterial(scene, 'Art_Review_Smoothed_Vertex_Surface', '#ffffff', 0.1, 0.78);
      painted.useVertexColors = true;
      for (const mesh of sculptMeshes) mesh.material = painted;
    }
    if (previewParams.get('plain') === '1') {
      const plain = makeMaterial(scene, 'Art_Review_Plain_Surface', previewParams.get('color') || '#c6b48f', 0.12, 0.78);
      for (const mesh of sculptMeshes) {
        mesh.material = plain;
        plain.useVertexColors = false;
        const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
        if (colors) {
          const neutral = new Float32Array(colors.length);
          neutral.fill(1);
          mesh.setVerticesData(VertexBuffer.ColorKind, neutral, false, colors.length / (mesh.getTotalVertices() || 1));
        }
      }
    }
    if (previewParams.get('static') === '1') {
      bound = fitStaticHeroArt({ scene, root, sourceRoot: sculptRoot, sourceMeshes: sculptMeshes,
        targetHeight: rigHeight, upAxis: previewParams.get('upAxis') || 'x' });
    } else {
      bound = bindSculptToBabylonRig({ scene, root, skeleton, sourceRoot: sculptRoot, sourceMeshes: sculptMeshes, targetHeight: rigHeight });
    }
    if (paintConcept) {
      bound.paintVertexColors = paintLuxConceptSculpt(bound.meshes);
      const painted = makeMaterial(scene, 'Lux_Concept_Palette', '#ffffff', 0.12, 0.78);
      painted.useVertexColors = true;
      for (const mesh of bound.meshes) mesh.material = painted;
    }
    bound.surfaceFinish = surfaceFinish;
  } else if (heroConfig.identity === 'teemo') {
    applyTeemoIdentityBabylon({ scene, rigged, skeleton, root });
  } else if (heroConfig.identity === 'lux') {
    applyLuxIdentityBabylon({ scene, rigged, skeleton, root });
  } else if (heroConfig.identity === 'annie') {
    applyAnnieIdentityBabylon({ scene, rigged, skeleton });
  }
  let weaponMeshesBound = [];
  if (heroConfig.weapon) {
    const weapon = await SceneLoader.ImportMeshAsync(null, '/assets/hero-prototypes/', heroConfig.weapon, scene);
    const weaponRoot = weapon.meshes.find((mesh) => !mesh.parent) || weapon.meshes[0];
    weaponMeshesBound = bindWeaponToBabylonRig({
      scene, root, skeleton, sourceRoot: weaponRoot,
      sourceMeshes: weapon.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0), normalization: bound.root,
      anchors: bound.handAnchors,
    }) || [];
  }
  const rigMeshes = rigged.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0);
  const showBaseRig = new URLSearchParams(location.search).get('base') === '1';
  if (previewBody) for (const mesh of rigMeshes) mesh.isVisible = showBaseRig;
  for (const mesh of bound.meshes) mesh.isVisible = !showBaseRig;
  for (const mesh of bound.meshes) { mesh.receiveShadows = true; shadows.addShadowCaster(mesh, true); }
  for (const mesh of weaponMeshesBound) shadows.addShadowCaster(mesh, true);
  const groups = rigged.animationGroups;
  const findClip = (prefix) => groups.find((group) => group.name.toLowerCase().startsWith(prefix.toLowerCase()));
  const idleClip = findClip('Idle');
  const walkClip = findClip('Walking_A');
  const attackClip = findClip(heroConfig.actions?.attack || '2H_Melee_Attack_Chop') || findClip('1H_Melee_Attack_Chop');
  const spellClip = findClip(heroConfig.actions?.spell || 'Spellcast_Long');
  const dodgeClip = findClip(heroConfig.actions?.dodge || 'Dodge_Left');
  const requestedPose = previewParams.get('pose');
  groups.forEach((group) => group.stop());
  if (requestedPose === 'walk' && walkClip) walkClip.start(true);
  else if (requestedPose === 'attack' && attackClip) attackClip.start(false);
  else if (requestedPose === 'spell' && spellClip) spellClip.start(false);
  else if (requestedPose === 'dodge' && dodgeClip) dodgeClip.start(false);
  else if (requestedPose && findClip(requestedPose)) findClip(requestedPose).start(false);
  else idleClip?.start(true);
  let poseElapsed = 0, posePhase = 0;
  if (!requestedPose) scene.onBeforeRenderObservable.add(() => {
    poseElapsed += Math.min(engine.getDeltaTime() / 1000, 0.05);
    if (posePhase === 0 && poseElapsed > 2.6 && walkClip) { idleClip?.stop(); walkClip.start(true); poseElapsed = 0; posePhase = 1; }
    else if (posePhase === 1 && poseElapsed > 2.0 && attackClip) { walkClip?.stop(); attackClip.start(false); poseElapsed = 0; posePhase = 2; }
    else if (posePhase === 2 && poseElapsed > 1.2) { attackClip?.stop(); idleClip?.start(true); poseElapsed = 0; posePhase = 3; }
  });
  for (const mesh of bound.meshes) mesh.isPickable = false;
  window.__babylonPreview = {
    scene, camera, root, heroId,
    rigMeshes: rigged.meshes.filter((mesh) => mesh.getTotalVertices?.() > 0).map((mesh) => ({
      name: mesh.name, visible: mesh.isVisible, material: mesh.material?.name,
      albedo: mesh.material?.albedoColor?.toHexString?.() || null,
      vertexColors: mesh.material?.useVertexColors ?? null,
    })),
    identityMeshes: scene.meshes.filter((mesh) => mesh.name.startsWith('Teemo_')).map((mesh) => ({ name: mesh.name, visible: mesh.isVisible, color: mesh.material?.diffuseColor?.toHexString?.() || null })),
    sculptVertices: bound.vertices, weaponVertices: weaponMeshesBound.reduce((n, mesh) => n + mesh.getTotalVertices(), 0),
    paintVertexColors: bound.paintVertexColors || 0,
    surfaceFinish: bound.surfaceFinish || null,
    weaponFit: weaponMeshesBound.fit || null, deformBones: bound.deformBones,
    clipNames: groups.map((group) => group.name),
    bones: skeleton.bones.filter((bone) => ['hips','spine','chest','neck','head','upperarml','upperarmr','upperlegl','upperlegr'].includes(bone.name.toLowerCase().replace(/[^a-z0-9]/g,''))).map((bone) => ({
      name: bone.name,
      skeletonSpace: bone.getAbsolutePosition().asArray(),
      rootSpace: bone.getAbsolutePosition(root).asArray(),
    })),
    skyline: scene.meshes.filter((mesh) => mesh.name.startsWith('skyline-')),
  };

  let t = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    t += dt;
    // The prototype is a still sculpt; a restrained turntable shows its surface
    // without pretending it already has a rigged locomotion set.
    root.rotation.y = Math.PI + Math.sin(t * 0.3) * 0.12;
  });
  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());
}

start().catch((error) => {
  console.error('Babylon preview failed', error);
  errorPanel.style.display = 'block';
  errorPanel.textContent = `Babylon 迁移预览启动失败\n${error?.stack || error}`;
  engineLabel.textContent = 'BABYLON · ERROR';
});


