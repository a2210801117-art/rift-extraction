// 程序化模型：英雄、野怪、虚空英雄、防御塔、容器等（无外部资源）
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {prepareHeroRig,resetHeroProportions,applyHeroProportions,visibleHeroBounds,groundHeroFeet} from './hero-rig.js';
import {applyChampionIdentity} from './champion-identity.js';
import {bindSculptToHero} from './hero-sculpt-binding.js';
import {skillMotion,skillGesture} from './skill-motion.js';

const lam = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });
const glowMat = (color, intensity = 1) => new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: intensity, flatShading: true });
const satin = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04, flatShading: true });
const forged = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.52, flatShading: true });

const shadowGeo = new THREE.CircleGeometry(1, 20);
shadowGeo.rotateX(-Math.PI / 2);
// 真实阴影已由 renderer.shadowMap + 主光开启；这里只留一个很淡的接触阴影（脚底 AO 感）
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false });

const heroAssetFiles = {
  ezreal: 'ezreal-style-v2-painted', teemo: 'teemo-style-v4-painted', lux: 'lux-style-v2-painted', garen: 'garen-style-selected-v4-painted',
  ashe: 'ashe-style-v2-painted', jinx: 'jinx-style-v2-painted', ahri: 'ahri-style-v2-painted', annie: 'annie-style-v2-painted',
  leona: 'leona-style-v2-painted', pyke: 'pyke-style-v2-painted',
};
const heroAssetPromises = new Map();
const heroAssetLoader = new GLTFLoader();
let heroWearTexture = null;
function wornSurfaceTexture() {
  if (heroWearTexture) return heroWearTexture;
  const size = 96, data = new Uint8Array(size * size * 4);
  let seed = 0x5a17;
  for (let i = 0; i < size * size; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const grain = 126 + (seed >>> 24) * 0.18;
    const p = i * 4;
    data[p] = data[p + 1] = data[p + 2] = grain;
    data[p + 3] = 255;
  }
  heroWearTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  heroWearTexture.wrapS = heroWearTexture.wrapT = THREE.RepeatWrapping;
  heroWearTexture.repeat.set(3, 3);
  heroWearTexture.needsUpdate = true;
  return heroWearTexture;
}
const heroLooks = {
  ezreal: { metal: 0x778a98, gilt: 0x7198a6, cloth: 0x345879, leather: 0x3d3832, hair: 0xb58b52, accent: 0x5fd8ff },
  teemo: { metal: 0x697248, gilt: 0x8a7442, cloth: 0x526543, leather: 0x493d32, hair: 0x755c3c, accent: 0x9ca653 },
  lux: { metal: 0xb1b6bb, gilt: 0xa98c54, cloth: 0x647c9a, leather: 0x625444, hair: 0xbaa774, accent: 0xe3cf93 },
  garen: { metal: 0x606d7b, gilt: 0xa08754, cloth: 0x394e6a, leather: 0x403b37, hair: 0x70523c, accent: 0x862f36 },
  ashe: { metal: 0x8297a2, gilt: 0x9d9f91, cloth: 0x586d7c, leather: 0x494746, hair: 0xaeb9bd, accent: 0x8fd4e8 },
  jinx: { metal: 0x65747c, gilt: 0x877052, cloth: 0x36465a, leather: 0x322e30, hair: 0x395d9e, accent: 0xbd557d },
  ahri: { metal: 0x788987, gilt: 0xa98758, cloth: 0x386a69, leather: 0x433438, hair: 0x302b30, accent: 0xc06e87 },
  annie: { metal: 0x554c57, gilt: 0x97704a, cloth: 0x573b54, leather: 0x3f3037, hair: 0x9c4836, accent: 0xbf6741 },
  leona: { metal: 0x9c8156, gilt: 0xc09b52, cloth: 0x69464b, leather: 0x463331, hair: 0x9e7650, accent: 0xd4a753 },
  pyke: { metal: 0x526667, gilt: 0x747352, cloth: 0x2d4145, leather: 0x292e2e, hair: 0x393b39, accent: 0x42a89e },
};

function cachedHeroAsset(name) {
  if (!heroAssetPromises.has(name)) {
    const suffix = name.includes('-style-') ? '.glb' : '-study.glb';
    heroAssetPromises.set(name, heroAssetLoader.loadAsync(`/assets/hero-prototypes/${name}${suffix}`));
  }
  return heroAssetPromises.get(name);
}

function smoothPaintedColorSeams(geometry, passes = 7, blend = 0.38) {
  if (geometry.userData.heroColorNoiseSmoothed) return;
  const attribute = geometry.getAttribute('color');
  const index = geometry.index;
  if (!attribute || !index || attribute.itemSize < 3) return;
  const count = attribute.count, channels = attribute.itemSize;
  // glTF may store normalized COLOR_0 values in Uint8/Uint16 buffers. Convert
  // those bytes to linear 0..1 floats before smoothing; copying the raw array
  // into a Float32BufferAttribute makes shaders read values up to 255 and
  // blows every lit surface out to white.
  const source = attribute.array;
  const maxValue = attribute.normalized
    ? source instanceof Uint8Array || source instanceof Uint8ClampedArray ? 255
      : source instanceof Uint16Array ? 65535
        : source instanceof Int8Array ? 127 : source instanceof Int16Array ? 32767 : 1
    : 1;
  const original = new Float32Array(source.length);
  for (let i = 0; i < source.length; i++) original[i] = source[i] / maxValue;
  const neighbors = Array.from({ length: count }, () => new Set());
  const colorsClose = (a, b) => {
    const i = a * channels, j = b * channels;
    const dr = original[i] - original[j], dg = original[i + 1] - original[j + 1], db = original[i + 2] - original[j + 2];
    return dr * dr + dg * dg + db * db < 0.075;
  };
  const indices = index.array;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (colorsClose(a, b)) { neighbors[a].add(b); neighbors[b].add(a); }
    if (colorsClose(b, c)) { neighbors[b].add(c); neighbors[c].add(b); }
    if (colorsClose(c, a)) { neighbors[c].add(a); neighbors[a].add(c); }
  }
  let colors = original;
  for (let pass = 0; pass < passes; pass++) {
    const next = new Float32Array(colors.length);
    for (let vertex = 0; vertex < count; vertex++) {
      const start = vertex * channels, adjacent = neighbors[vertex];
      if (!adjacent.size) { for (let channel = 0; channel < channels; channel++) next[start + channel] = colors[start + channel]; continue; }
      const sum = new Float32Array(channels);
      for (const other of adjacent) for (let channel = 0; channel < channels; channel++) sum[channel] += colors[other * channels + channel];
      for (let channel = 0; channel < channels; channel++) next[start + channel] = colors[start + channel] * (1 - blend) + (sum[channel] / adjacent.size) * blend;
    }
    colors = next;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, channels));
  geometry.userData.heroColorNoiseSmoothed = true;
}

function stylePaintedSculpt(root, heroId) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o.geometry?.getAttribute('color')) {
      // Keep the mesh's large painted regions while suppressing scan speckle
      // across the full sculpt roster, not just Garen's selected body.
      const passes = heroId === 'garen' ? 7 : 5;
      const blend = heroId === 'garen' ? 0.38 : 0.28;
      smoothPaintedColorSeams(o.geometry, passes, blend);
    }
    const soften = (source) => {
      const mat = source.clone();
      // Vertex paint is stored in glTF linear-light space, so don't tint it twice.
      mat.color?.setHex(0xffffff);
      mat.vertexColors = Boolean(o.geometry?.getAttribute('color'));
      mat.roughness = 0.86;
      mat.metalness = 0.08;
      mat.envMapIntensity = 0.22;
      mat.flatShading = false;
      mat.needsUpdate = true;
      return mat;
    };
    o.material = Array.isArray(o.material) ? o.material.map(soften) : soften(o.material);
  });
}

// Teemo's generated face loses eye definition at MOBA distance. These tiny
// sculpted inlays sit on the existing face as fixed details; the character
// remains one unrigged silhouette.
function addTeemoFaceDetails(group) {
  const sclera = new THREE.MeshStandardMaterial({ color: 0xd9ad72, roughness: 0.48, metalness: 0.02 });
  const iris = new THREE.MeshStandardMaterial({ color: 0x85452d, roughness: 0.4, metalness: 0.02 });
  const pupil = new THREE.MeshStandardMaterial({ color: 0x241c20, roughness: 0.24, metalness: 0.02 });
  const glint = new THREE.MeshBasicMaterial({ color: 0xfff1d3 });
  for (const x of [-0.078, 0.078]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.029, 16, 12), sclera);
    eye.scale.set(0.9, 0.92, 0.55);
    eye.position.set(x, 0.68, 0.232);
    const irisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.017, 14, 10), iris);
    irisMesh.scale.set(0.9, 1.02, 0.45);
    irisMesh.position.set(x + 0.004, 0.679, 0.24);
    const pupilMesh = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), pupil);
    pupilMesh.position.set(x + 0.005, 0.68, 0.247);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.0038, 8, 6), glint);
    shine.position.set(x + 0.009, 0.687, 0.254);
    for (const mesh of [eye, irisMesh, pupilMesh, shine]) { mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); }
  }
}

function styleHeroMaterials(root, heroId) {
  const look = heroLooks[heroId];
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (heroId === 'garen' && /shield/i.test(o.material.name || '')) { o.visible = false; return; }
    o.castShadow = true;
    o.receiveShadow = true;
    const edit = (mat) => {
      const name = (mat.name || '').toLowerCase();
      mat = mat.clone();
      if (/skin|face|eye|mouth|teeth|tongue|lash|brow/.test(name)) {
        mat.roughness = 0.82;
      } else if (/hair/.test(name)) {
        mat.color?.setHex(look.hair);
        mat.roughness = 0.78;
      } else if (/plate|iron|steel|mail|shield/.test(name)) {
        mat.color?.setHex(look.metal);
        mat.metalness = 0.58;
        mat.roughness = 0.48;
      } else if (/gilt|gold|brass/.test(name)) {
        mat.color?.setHex(look.gilt);
        mat.metalness = 0.5;
        mat.roughness = 0.5;
      } else if (/cloth|robe|shirt|tunic|skirt|cape|tabard|dress/.test(name)) {
        mat.color?.setHex(look.cloth);
        mat.roughness = 0.88;
      } else if (/leather|belt|boot|sole|strap|pouch/.test(name)) {
        mat.color?.setHex(look.leather);
        mat.roughness = 0.8;
      } else if (/wood|staff|bow|grip/.test(name)) {
        mat.roughness = 0.74;
      }
      if (/plate|iron|steel|mail|leather|gilt|gold|brass|cloth|robe|shirt|tunic|skirt|cape|tabard|dress/.test(name)) {
        mat.bumpMap = wornSurfaceTexture();
        mat.bumpScale = /plate|iron|steel|mail/.test(name) ? 0.005 : 0.002;
        mat.roughnessMap = wornSurfaceTexture();
      }
      mat.needsUpdate = true;
      return mat;
    };
    o.material = Array.isArray(o.material) ? o.material.map(edit) : edit(o.material);
  });
}

function addHeroSilhouette(root, heroId) {
  const look = heroLooks[heroId];
  const metal = new THREE.MeshStandardMaterial({ color: look.metal, metalness: 0.68, roughness: 0.42 });
  const accent = new THREE.MeshStandardMaterial({ color: look.accent, metalness: 0.28, roughness: 0.5, emissive: look.accent, emissiveIntensity: 0.16 });
  const cloth = new THREE.MeshStandardMaterial({ color: look.cloth, roughness: 0.9 });
  const add = (geo, mat, pos, scale = [1, 1, 1], rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos); m.scale.set(...scale); m.rotation.set(...rot);
    m.castShadow = true; m.receiveShadow = true; root.add(m); return m;
  };
  if (heroId === 'teemo') {
    add(new THREE.CylinderGeometry(0.38, 0.43, 0.1, 16), cloth, [0, 1.78, 0], [1, 1, 0.92]);
    add(new THREE.SphereGeometry(0.37, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), cloth, [0, 1.86, 0], [1, 0.78, 0.94]);
    add(new THREE.SphereGeometry(0.055, 8, 6), accent, [0.13, 2.06, 0.18], [1, 0.8, 0.7]);
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.82, 8), metal, [0.3, 1.23, 0.28], [1, 1, 1], [0, 0, -0.8]);
  } else if (heroId === 'annie') {
    const bear = new THREE.Group(); bear.position.set(-0.58, 0.94, 0.1); root.add(bear);
    const fur = new THREE.MeshStandardMaterial({ color: 0x633927, roughness: 0.94 });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffb34f, emissive: 0xff682e, emissiveIntensity: 1.2 });
    const ball = (r, pos, scl = [1, 1, 1], mat = fur) => { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat); b.position.set(...pos); b.scale.set(...scl); b.castShadow = true; bear.add(b); };
    ball(0.19, [0, 0, 0], [0.82, 1.15, 0.72]); ball(0.14, [0, 0.22, 0.02]);
    ball(0.07, [-0.12, 0.33, 0], [1, 1.1, 0.8]); ball(0.07, [0.12, 0.33, 0], [1, 1.1, 0.8]);
    ball(0.026, [-0.052, 0.24, 0.14], [1, 1, 0.6], eye); ball(0.026, [0.052, 0.24, 0.14], [1, 1, 0.6], eye);
    ball(0.045, [0, 0.16, 0.14], [1.1, 0.8, 0.7], accent);
  } else if (heroId === 'ahri') {
    for (let i = 0; i < 9; i++) {
      const a = (i / 8 - 0.5) * 1.5;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.82 + Math.abs(a) * 0.12, -0.23),
        new THREE.Vector3(Math.sin(a) * 0.52, 1.0 + (1 - Math.abs(a)) * 0.16, -0.58),
        new THREE.Vector3(Math.sin(a) * 0.92, 0.78 + (1 - Math.abs(a)) * 0.44, -1.03),
      ]);
      const tail = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.075, 7, false), i % 2 ? cloth : accent);
      tail.castShadow = true; root.add(tail);
    }
    for (const side of [-1, 1]) add(new THREE.ConeGeometry(0.105, 0.36, 5), cloth, [side * 0.19, 1.98, 0], [1, 1, 0.55], [0, 0, -side * 0.24]);
    add(new THREE.SphereGeometry(0.14, 12, 10), accent, [0.46, 1.15, 0.38]);
  } else if (heroId === 'jinx') {
    for (const side of [-1, 1]) {
      const braid = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 1.72, -0.05), new THREE.Vector3(side * 0.31, 1.48, -0.26),
        new THREE.Vector3(side * 0.52, 1.08, -0.58), new THREE.Vector3(side * 0.62, 0.6, -0.77),
      ]);
      const hair = new THREE.Mesh(new THREE.TubeGeometry(braid, 16, 0.075, 8, false), new THREE.MeshStandardMaterial({ color: side < 0 ? 0x338ad1 : 0xc44c9a, roughness: 0.75 }));
      hair.castShadow = true; root.add(hair);
    }
    add(new THREE.CylinderGeometry(0.19, 0.24, 0.95, 10), metal, [0.46, 1.45, -0.22], [1, 1, 1], [0.15, 0, -0.55]);
    add(new THREE.CylinderGeometry(0.25, 0.18, 0.18, 12), accent, [0.78, 1.9, -0.16], [1, 1, 1], [0.15, 0, -0.55]);
  } else if (heroId === 'ezreal') {
    add(new THREE.TorusGeometry(0.22, 0.095, 8, 16), accent, [-0.46, 1.18, 0.26], [1, 1.2, 0.78], [Math.PI / 2, 0, 0]);
    add(new THREE.SphereGeometry(0.17, 12, 10), accent, [-0.46, 1.18, 0.31], [0.8, 1.1, 0.7]);
  } else if (heroId === 'pyke') {
    add(new THREE.TorusGeometry(0.42, 0.075, 8, 18, Math.PI * 1.55), metal, [0.58, 1.02, 0.24], [1, 1.15, 0.55], [0, 0, -0.3]);
    add(new THREE.ConeGeometry(0.12, 0.42, 5), accent, [0.94, 0.85, 0.24], [1, 1, 0.7], [0, 0, -Math.PI / 2]);
  } else if (heroId === 'garen') {
    add(new THREE.SphereGeometry(0.105, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.66), metal, [0, 1.66, -0.025], [1.1, 0.78, 0.96]);
    add(new THREE.BoxGeometry(0.2, 0.085, 0.15), metal, [0, 1.53, 0.12]);
    add(new THREE.BoxGeometry(0.11, 0.018, 0.016), new THREE.MeshStandardMaterial({ color: 0x141a20, roughness: 0.4 }), [0, 1.59, 0.21]);
    for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.12, 0.085), metal, [side * 0.115, 1.52, 0.025], [1, 1, 1], [0, 0, side * 0.12]);
    const featherShape = new THREE.Shape();
    featherShape.moveTo(-0.035, 0); featherShape.bezierCurveTo(0.06, 0.07, 0.25, 0.12, 0.4, 0.28);
    featherShape.bezierCurveTo(0.21, 0.23, 0.2, 0.12, 0.055, 0.055); featherShape.bezierCurveTo(0.02, 0.09, -0.01, 0.045, -0.035, 0);
    const crest = new THREE.Mesh(new THREE.ExtrudeGeometry(featherShape, { depth: 0.035, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.012, bevelThickness: 0.01 }), new THREE.MeshStandardMaterial({ color: 0x842d33, roughness: 0.86 }));
    crest.position.set(-0.11, 1.77, -0.11);
    crest.castShadow = true; root.add(crest);
    const hand = root.getObjectByName('Hand_R');
    if (hand) {
      const sword = new THREE.Group(); hand.add(sword); sword.position.set(0, -0.03, 0.12);
      const bladeShape = new THREE.Shape(); bladeShape.moveTo(-0.055, 0); bladeShape.lineTo(0.055, 0); bladeShape.lineTo(0.072, -0.56); bladeShape.lineTo(0, -0.76); bladeShape.lineTo(-0.072, -0.56); bladeShape.closePath();
      const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.028, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.008, bevelThickness: 0.008 }), metal); blade.position.y = -0.06; blade.castShadow = true; sword.add(blade);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.055, 0.075), accent); guard.position.set(0, -0.04, 0.02); sword.add(guard);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x473329, roughness: 0.82 })); grip.position.y = 0.07; sword.add(grip);
    }
  } else if (heroId === 'leona') {
    add(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 12), accent, [-0.58, 1.1, -0.12], [1, 1.2, 0.45], [Math.PI / 2, 0, 0]);
    add(new THREE.ConeGeometry(0.13, 0.38, 6), accent, [0, 2.02, -0.03], [1, 1, 0.6], [0, 0, Math.PI]);
  } else if (heroId === 'ashe') {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.035, 7, 18, Math.PI), metal);
    bow.position.set(0.54, 1.12, -0.12); bow.rotation.set(0, Math.PI / 2, -0.35); bow.castShadow = true; root.add(bow);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), accent); gem.position.set(0.56, 1.12, 0.02); root.add(gem);
  }
}

export async function upgradeChampionModel(model, heroId) {
  const lightweightHeroes=['garen','teemo','lux','ezreal','ashe','pyke','jinx','ahri','annie','leona'];
  const heroArtMode=new URLSearchParams(location.search).get('heroArt');
  // Garen's selected continuous sculpt now drives the playable body by default;
  // KayKit remains available with ?heroArt=kaykit for direct rollback comparison.
  const riggedSculptTest = heroId === 'garen'
    && !['kaykit', 'surface-test', 'sculpted'].includes(heroArtMode);
  const useKayKit = heroArtMode === 'kaykit' || heroArtMode === 'surface-test'
    || (heroId !== 'garen' && heroArtMode !== 'sculpted') || riggedSculptTest;
  if (lightweightHeroes.includes(heroId) && useKayKit) {
    const archetype=heroId==='garen'||heroId==='leona'?'Knight':heroId==='ahri'?'Mage':'Rogue';
    const surfacePrototype = heroId==='garen' && new URLSearchParams(location.search).get('heroArt')==='surface-test';
    const assetUrl = surfacePrototype
      ? '/assets/hero-prototypes/blender-smooth/Knight-smooth.glb'
      : `/assets/kaykit-adventurers/${archetype}-web.glb`;
    const gltf = await heroAssetLoader.loadAsync(assetUrl);
    const root = cloneSkinned(gltf.scene), rig=prepareHeroRig(root,archetype,heroId);
    if(!riggedSculptTest)applyChampionIdentity(root,heroId);
    const mixer=new THREE.AnimationMixer(root),actions={},castActions={},fullBodyActions={};
    const sourceClips=gltf.animations;
    for(const [key,clipName] of Object.entries({idle:'Idle',walk:'Walking_A',run:'Running_A',jumpStart:'Jump_Start',jump:'Jump_Idle',jumpLand:'Jump_Land',downed:'Death_A'})){
      const clip=gltf.animations.find(a=>a.name===clipName);if(clip)actions[key]=mixer.clipAction(clip);
    }
    // KayKit exports side suffixes directly in bone names (e.g. upperarml,
    // wristr, handslotr), so accept the l/r suffix before the track property.
    const upperTrack = /(^|[./])(?:spine|chest|neck|head|shoulder|upperarm[lr]?|lowerarm[lr]?|wrist[lr]?|handslot[lr]?|hand[lr]?|arm|weapon|tail|cape|elbowik[lr]?|handik[lr]?)(?:[._/]|$)/i;
    for(const clip of sourceClips){
      if(!/^(Spellcast_|Spellcasting|Throw$|PickUp$|Block$|Dodge_|[12]H_Melee_Attack_|[12]H_Ranged_)/.test(clip.name))continue;
      const garenFinisher=heroId==='garen'&&clip.name==='2H_Melee_Attack_Chop';
      const garenSpin = heroId==='garen'&&clip.name==='2H_Melee_Attack_Spin';
      if(/^Dodge_|^PickUp$/.test(clip.name)||garenFinisher||garenSpin){
        // Dodges need their authored hip and leg arcs as well as the arms.
        // PickUp is used by Teemo's mushroom plant and must include the squat,
        // rather than reducing the action to an arm-only gesture. Garen's spin
        // also needs its authored leg cycle so the rotation reads as footwork.
        // Keep root motion out so the character controller remains authoritative.
        const tracks=clip.tracks.filter(track=>!/^root\.(?:position|quaternion|rotation|scale)(?:\[|$)/i.test(track.name));
        if(tracks.length){
          const fullClip=new THREE.AnimationClip(`${clip.name}_fullbody`,clip.duration,tracks.map(t=>t.clone()));
          fullBodyActions[clip.name]=mixer.clipAction(fullClip);
        }
      }
      const tracks=clip.tracks.filter(track=>upperTrack.test(track.name));
      if(!tracks.length)continue;
      const upperClip=new THREE.AnimationClip(`${clip.name}_upper`,clip.duration,tracks.map(t=>t.clone()));
      castActions[clip.name]=mixer.clipAction(upperClip);
    }
    actions.idle?.play();
    // Measure the actual idle pose after animation has restored authored transforms.
    // Bind-pose bounds overestimate the short yordle rig and make it too tiny.
    resetHeroProportions(rig);mixer.update(0);applyHeroProportions(rig);
    const bounds = visibleHeroBounds(root);
    const targetHeight=heroId==='teemo'?1.16:heroId==='annie'?1.48:2.18;
    const scale = targetHeight / Math.max(.01, bounds.max.y - bounds.min.y);
    root.scale.setScalar(scale);
    root.position.set(-(bounds.min.x+bounds.max.x)*.5*scale,-bounds.min.y*scale,-(bounds.min.z+bounds.max.z)*.5*scale);
    rig.baseY=root.position.y;
    root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
    const ring=model.parts.ring;
    for(const child of [...model.group.children])if(child!==ring)model.group.remove(child);
    // The sculpt reference faces the opposite local axis from the KayKit skeleton.
    // Rotate a wrapper so animation tracks cannot overwrite this shared facing correction.
    let visualRoot=root;
    if(riggedSculptTest){visualRoot=new THREE.Group();visualRoot.name='Garen_Sculpt_Facing_Correction';visualRoot.rotation.y=Math.PI;visualRoot.add(root);}
    model.group.add(visualRoot);
    const muzzle=new THREE.Group();muzzle.position.set(0,targetHeight*.60,.45);model.group.add(muzzle);
    model.parts={ring,muzzle};model.sculpted=false;model.height=targetHeight;
    model.external={root,mixer,actions,castActions,fullBodyActions,current:actions.idle,currentName:'idle',lightweight:true,rig};
    if(riggedSculptTest){
      let skeleton=null;
      root.traverse(node=>{if(node.isSkinnedMesh&&!skeleton)skeleton=node.skeleton;});
      if(!skeleton)throw new Error('Garen rig is missing its skin skeleton.');
      root.traverse(node=>{if(node.isMesh)node.visible=false;});
      const sculpt=await heroAssetLoader.loadAsync('/assets/hero-prototypes/garen-style-selected-v4-body-painted.glb');
      sculpt.scene.traverse(node=>{if(node.isMesh&&node.geometry?.getAttribute('color'))smoothPaintedColorSeams(node.geometry,12,.34);});
      const binding=bindSculptToHero(root,skeleton,sculpt.scene);
      const weapon=await heroAssetLoader.loadAsync('/assets/hero-prototypes/garen-v4-heavy-warhammer.glb');
      const weaponRoot=weapon.scene;
      weaponRoot.quaternion.copy(binding.normalization.rotation);
      weaponRoot.scale.multiply(binding.normalization.scale);
      weaponRoot.position.copy(binding.normalization.position);
      root.add(weaponRoot);
      root.updateMatrixWorld(true);
      const handFits=[];
      for(const side of ['left','right']){
        const handSide=side==='left'?'l':'r';
        const wrist=root.getObjectByName(`wrist${handSide}`)||root.getObjectByName(side==='left'?'Hand_L':'Hand_R');
        const anchor=wrist?root.worldToLocal(wrist.getWorldPosition(new THREE.Vector3())):binding.handAnchors[side];
        if(!anchor)continue;
        let nearest=Infinity;
        let nearestPoint=null;
        weaponRoot.traverse(node=>{
          if(!node.isMesh)return;
          const position=node.geometry.getAttribute('position');
          for(let vertex=0;vertex<position.count;vertex++){
            const point=node.localToWorld(new THREE.Vector3(position.getX(vertex),position.getY(vertex),position.getZ(vertex)));
            root.worldToLocal(point);
            const distance=point.distanceTo(anchor);
            if(distance<nearest){nearest=distance;nearestPoint=point.clone();}
          }
        });
        handFits.push({side,distance:nearest,point:nearestPoint,anchor,slot:root.getObjectByName(side==='left'?'handslotl':'handslotr')});
      }
      const weaponHand=handFits.sort((a,b)=>a.distance-b.distance)[0];
      if(weaponHand?.slot){
        const contactOffset=weaponHand.anchor.clone().sub(weaponHand.point);
        weaponRoot.position.add(contactOffset);
        root.updateMatrixWorld(true);
        const handSide=weaponHand.side==='left'?'l':'r';
        const followBone=root.getObjectByName(`wrist${handSide}`)||weaponHand.slot;
        followBone.attach(weaponRoot);
        weaponRoot.traverse(node=>{
          if(!node.isMesh)return;
          node.castShadow=true;node.receiveShadow=true;
          const materials=Array.isArray(node.material)?node.material:[node.material];
          for(const material of materials){material.color?.setHex(0xffffff);material.vertexColors=Boolean(node.geometry.getAttribute('color'));material.roughness=.78;material.metalness=.16;material.needsUpdate=true;}
        });
        binding.weaponHand=weaponHand.side;
        binding.weaponHandDistance=weaponHand.distance;
        binding.weaponContactOffset=contactOffset;
        binding.weaponFollowBone=followBone.name;
      }
      model.external.sculptBinding=binding;
    }
    // Refit in the final parent hierarchy; skinned bounds depend on bind inverses.
    for(let pass=0;pass<2;pass++){
      resetHeroProportions(rig);mixer.update(0);applyHeroProportions(rig);
      model.group.updateMatrixWorld(true);
      const posed=visibleHeroBounds(root),actual=posed.max.y-posed.min.y;
      if(!Number.isFinite(actual)||actual<.01)break;
      const fit=targetHeight/actual;
      if(Math.abs(fit-1)<.001)break;
      root.scale.multiplyScalar(fit);root.position.multiplyScalar(fit);rig.baseY=root.position.y;
    }
    return true;
  }
  const asset = heroAssetFiles[heroId];
  if (!asset || !heroLooks[heroId]) return false;
  const gltf = await cachedHeroAsset(asset);
  const root = cloneSkinned(gltf.scene);
  stylePaintedSculpt(root, heroId);
  // TripoSR emits full-body concept meshes along local X; keep each painted sculpture as one solid, unrigged form.
  root.rotation.z = Math.PI / 2;
  root.updateMatrixWorld(true);
  const targetHeight = heroId === 'teemo' ? 1.25 : heroId === 'annie' ? 1.45 : 2.18;
  const bounds = new THREE.Box3().setFromObject(root);
  const sourceHeight = Math.max(0.01, bounds.max.y - bounds.min.y);
  root.scale.setScalar(targetHeight / sourceHeight);
  root.position.set(-(bounds.min.x + bounds.max.x) * 0.5 * root.scale.x, -bounds.min.y * root.scale.y, -(bounds.min.z + bounds.max.z) * 0.5 * root.scale.z);
  const ring = model.parts.ring;
  for (const child of [...model.group.children]) if (child !== ring) model.group.remove(child);
  if (ring && ring.parent !== model.group) model.group.add(ring);
  model.group.add(root);
  if (heroId === 'teemo') addTeemoFaceDetails(model.group);
  // The selected Garen concept already contains its helmet plume, armor and weapon.
  // Avoid overlaying prototype primitives that were authored in pre-scaled coordinates.
  model.sculpted = true;
  const muzzle = new THREE.Group(); muzzle.position.set(0, targetHeight * 0.63, 0.45); root.add(muzzle);
  const mixer = new THREE.AnimationMixer(root);
  const getClip = (word) => gltf.animations.find((a) => a.name.toLowerCase() === word.toLowerCase());
  const actions = {};
  for (const key of ['Idle', 'Walk', 'Run']) {
    const clip = getClip(key);
    if (clip) actions[key.toLowerCase()] = mixer.clipAction(clip);
  }
  const current = actions.idle || Object.values(actions)[0];
  if (current) current.play();
  model.parts = { ...model.parts, muzzle };
  model.height = targetHeight;
  model.external = { root, mixer, actions, current, currentName: current === actions.run ? 'run' : 'idle' };
  return true;
}

export function updateChampionAnimation(model, dt, moving, sprinting, attack) {
  if (model.sculpted) {
    model.animT = (model.animT || 0) + dt;
    const stride = moving ? Math.sin(model.animT * (sprinting ? 10 : 7)) : 0;
    // World height comes from the character controller, not visual bobbing.
    model.group.position.y = model.motion?.height || 0;
    const cast = model.castMotion;
    if(cast) { cast.t=Math.max(0,cast.t-dt); if(cast.t<=0){model.castMotion=null;if(model.activeSkillCastId===cast.castId)model.activeSkillCastId=null;} }
    const attackMotion=model.attackMotion;
    if(attackMotion){attackMotion.t=Math.max(0,attackMotion.t-dt);if(attackMotion.t<=0)model.attackMotion=null;}
    const castLean=cast?Math.sin(Math.min(1,cast.t/cast.duration)*Math.PI)*cast.strength:0;
    const attackProgress=attackMotion?Math.min(1,1-attackMotion.t/attackMotion.duration):0;
    const impactFraction=attackMotion?.impactFraction||.34;
    const attackLean=attackMotion
      ? (attackProgress<impactFraction
        ? -Math.sin(attackProgress/impactFraction*Math.PI*.5)*attackMotion.strength
        : Math.sin(Math.min(1,(attackProgress-impactFraction)/(1-impactFraction))*Math.PI)*attackMotion.strength)
      : 0;
    const hit=model.hitReact;
    if(hit){hit.t+=dt;if(hit.t>=hit.duration)model.hitReact=null;}
    const hitEnv=hit?Math.sin(Math.PI*Math.min(1,hit.t/hit.duration))*hit.strength:0;
    model.group.rotation.z = (moving ? stride * 0.018 : Math.sin(model.animT * 0.7) * 0.008) + castLean + attackLean + hitEnv*(hit?.side||1);
    model.group.rotation.x = cast ? -castLean*0.55 : attackLean*-.4;
    const attackWeight = Math.max(0, Math.min(1, attack || 0));
    if (model.sculpt?.sword) {
      if (attackMotion) {
        const swing = attackProgress >= impactFraction
          ? Math.sin(Math.min(1,(attackProgress-impactFraction)/(1-impactFraction))*Math.PI)
          : 0;
        const wind = attackProgress < impactFraction
          ? Math.sin(attackProgress/impactFraction*Math.PI*.5)
          : 0;
        model.sculpt.sword.rotation.z = -0.04 + wind * 0.12 - swing * 0.34;
        model.sculpt.sword.rotation.x = wind * 0.04 + swing * 0.16;
      } else {
        model.sculpt.sword.rotation.z = -0.04 - attackWeight * 0.34;
        model.sculpt.sword.rotation.x = attackWeight * 0.16;
      }
    }
    if (model.sculpt?.cape) model.sculpt.cape.rotation.x = Math.sin(model.animT * 2.2) * (moving ? 0.06 : 0.018);
    return;
  }
  if (!model.external) { animHumanoid(model, model.animT, moving, attack); return; }
  model.animT = (model.animT || 0) + dt;
  const ext = model.external;
  if(model.pendingAttackSequence!==undefined){const sequence=model.pendingAttackSequence,interval=model.pendingAttackInterval,hitDelay=model.pendingAttackHitDelay;delete model.pendingAttackSequence;delete model.pendingAttackInterval;delete model.pendingAttackHitDelay;playChampionAttackMotion(model,model.heroId,sequence,interval,hitDelay);}
  const airborne=model.motion && !model.motion.grounded;
  if(airborne){model.wasAirborne=true;model.jumpLandT=0;}
  else if(model.wasAirborne){model.wasAirborne=false;model.jumpLandT=.24;}
  else if(model.jumpLandT>0)model.jumpLandT=Math.max(0,model.jumpLandT-dt);
  const fastGait=!!sprinting;
  const jumpName=airborne ? ((model.motion?.vy||0)>1.4 && ext.actions.jumpStart ? 'jumpStart' : 'jump') : null;
  const name = model.downedPose && ext.actions.downed ? 'downed' : airborne && ext.actions[jumpName] ? jumpName : model.jumpLandT>0 && ext.actions.jumpLand ? 'jumpLand' : moving ? (fastGait && ext.actions.run ? 'run' : 'walk') : 'idle';
  const next = ext.actions[name] || ext.actions.idle;
  if (next && next !== ext.current) {
    ext.current?.fadeOut(0.16);
    next.reset();
    if(name==='downed'||name==='jumpStart'||name==='jumpLand'){
      next.setLoop(THREE.LoopOnce,1);next.clampWhenFinished=true;
      next.setEffectiveTimeScale(next.getClip().duration/(name==='jumpStart'?.18:name==='jumpLand'?.24:.62));
    }
    next.fadeIn(0.16).play();
    ext.current = next;
    ext.currentName = name;
  }
  if(ext.lightweight && (name==='walk'||name==='run') && next){
    const speed=model.motion?.speed ?? (moving?4:0);
    next.timeScale=speed*next.getClip().duration/(name==='run'?3.6:1.4);
  }
  if(ext.castRemaining>0){
    ext.castRemaining=Math.max(0,ext.castRemaining-dt);
    if(ext.castRemaining===0){
      // Blend the authored cast pose back into locomotion over a short recovery
      // tail. Restoring locomotion to full weight in one frame caused a visible
      // pose pop at the end of otherwise smooth skill animations.
      ext.castRecoveryDuration=.18;
      ext.castRecoveryRemaining=ext.castRecoveryDuration;
      model.activeSkillCastId=null;
    }
  }
  if(ext.castRecoveryRemaining>0){
    ext.castRecoveryRemaining=Math.max(0,ext.castRecoveryRemaining-dt);
    const recovery=1-ext.castRecoveryRemaining/(ext.castRecoveryDuration||.18);
    const castLocomotionWeight=ext.castLocomotionWeight ?? .38;
    ext.current?.setEffectiveWeight(castLocomotionWeight+(1-castLocomotionWeight)*recovery);
    ext.castAction?.setEffectiveWeight(1-recovery);
    if(ext.castRecoveryRemaining===0){
      ext.castAction?.stop();
      ext.castAction=null;
      ext.current?.setEffectiveWeight(1);
    }
  }
  if(ext.rig)resetHeroProportions(ext.rig);
  clearAnimationAdditives(ext.root);
  ext.mixer.update(dt);
  if(ext.rig)applyHeroProportions(ext.rig);
  if(ext.rig && !airborne)groundHeroFeet(ext.rig,model.group.position.y);
  applyCharacterPoseAdditives(model,dt,name==='idle'&&!model.downedPose);
  // Some props (Lux's staff) must follow the animated hand position while
  // keeping their authored world-up axis. Correct them after the hand clip.
  const uprightProps=[];
  ext.root.traverse(node=>{if(node.userData.keepUpright&&node.parent)uprightProps.push(node);});
  if(uprightProps.length){
    ext.root.updateMatrixWorld(true);
    const rootQ=ext.root.getWorldQuaternion(new THREE.Quaternion());
    for(const prop of uprightProps){
      const parentQ=prop.parent.getWorldQuaternion(new THREE.Quaternion());
      prop.quaternion.copy(parentQ.invert().multiply(rootQ));
    }
    ext.root.updateMatrixWorld(true);
  }
  // Soft secondary motion makes long hair, spirit tails and the familiar feel
  // attached to the hero instead of rigid costume pieces. Keep idle sway subtle.
  const sway = moving ? (sprinting ? 1.2 : 1) : 0.46;
  for (const item of ext.root.userData.secondaryParts || []) {
    const wave = model.animT * item.speed + item.phase;
    item.part.rotation.x = Math.sin(wave) * item.rx * sway;
    item.part.rotation.y = Math.cos(wave * 0.83) * item.ry * sway;
    item.part.rotation.z = Math.sin(wave * 1.13) * item.rz * sway;
    item.part.position.y = item.y + Math.sin(wave * 1.3) * item.dy * sway;
  }
}

export function triggerChampionHitReact(model, heavy=false, side=1){
  if(!model)return;
  const previous=model.hitReact;
  model.hitReact={t:0,duration:heavy ? .35 : .15,strength:heavy ? .58 : .34,side:side<0?-1:1};
  if(previous&&previous.t<previous.duration*.5)model.hitReact.strength=Math.max(model.hitReact.strength,previous.strength*.82);
}

export function setChampionDowned(model, downed=true){
  if(model)model.downedPose=!!downed;
}

function clearAnimationAdditives(root){
  if(!root)return;
  root.traverse(node=>{
    const offset=node.userData?.poseAdditive;if(!offset)return;
    node.quaternion.multiply(offset.q.clone().invert());
    node.position.y-=offset.y;
    delete node.userData.poseAdditive;
  });
}

function applyCharacterPoseAdditives(model,dt,idle){
  const root=model.external?.root;if(!root)return;
  const attack=model.attackPose;
  const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
  let attackValue=0;
  if(attack){
    attack.t+=dt;
    const p=Math.min(1,attack.t/attack.duration);
    if(attack.skill){
      const releaseP=Math.max(.05,Math.min(.92,(attack.release||0)/attack.duration));
      attackValue=p<releaseP?smooth(p/releaseP):1-smooth((p-releaseP)/(1-releaseP));
    }else attackValue=p<.26?smooth(p/.26):p<.62?1:1-smooth((p-.62)/.38);
    if(p>=1)model.attackPose=null;
  }
  const hit=model.hitReact;
  let hitValue=0,side=1;
  if(hit){
    hit.t+=dt;
    if(hit.t>=hit.duration)model.hitReact=null;
    else{hitValue=Math.sin(Math.PI*Math.min(1,hit.t/hit.duration))*hit.strength;side=hit.side;}
  }
  const phase=model.animT*2.42,breath=Math.sin(phase),shift=Math.sin(phase*.5);
  const pose=(name,rx=0,ry=0,rz=0,y=0)=>{
    const bone=root.getObjectByName(name);if(!bone?.isBone)return;
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz));
    bone.quaternion.multiply(q);bone.position.y+=y;
    const prior=bone.userData.poseAdditive;
    bone.userData.poseAdditive={q:prior?prior.q.clone().multiply(q):q,y:(prior?.y||0)+y};
  };
  if(idle){
    pose('chest',breath*.014,0,shift*.006,Math.max(0,breath)*.006);
    pose('spine',breath*-.006,0,shift*-.008);
    pose('head',breath*-.008,0,0);
    if(model.heroId==='teemo'){
      // Keep the tiny scout's blowgun in a visible ready hold between shots.
      pose('upperarmr',0,0,-.24);
      pose('lowerarmr',0,0,.16);
    }
  }
  if(attackValue){
    if(attack?.skill){
      const gesture=attack.gesture||'cast';
      const progress=Math.min(1,attack.t/attack.duration);
      const releaseP=Math.max(.05,Math.min(.92,(attack.release||0)/attack.duration));
      const releasePulse=smooth(1-Math.abs(progress-releaseP)/.12);
      const left=['gauntlet-shot','arc-shot','bow-shot','bow-volley','bow-charge','fireball','cone-fire'].includes(gesture);
      const hand=left?'l':'r';
      const v=attackValue,pulse=releasePulse;
      switch(gesture){
        case 'gauntlet-shot': case 'arc-shot': case 'blowgun-shot': case 'staff-shot':
        case 'weapon-shot': case 'sniper-shot': case 'bow-shot': case 'bow-volley':
        case 'bow-charge': case 'launcher': case 'hook': case 'fireball': case 'charm':
          pose('chest',.12*v,0,gesture==='hook'?.08*v:-.025*v);
          pose('spine',.075*v,0,gesture==='hook'?.05*v:-.02*v);
          pose(`upperarm${hand}`,gesture==='bow-charge'?-.18*v:.22*v,0,(left?-.48:.42)*v-(left?.12:-.12)*pulse);
          pose(`lowerarm${hand}`,.12*v,0,(left?.30:-.32)*v+(left?.14:-.16)*pulse);
          pose(`upperarm${left?'r':'l'}`,-.06*v,0,(left?.18:-.18)*v);
          break;
        case 'orb-throw': case 'trap-throw': case 'lob':
          pose('chest',.16*v,0,-.11*v);pose('spine',.10*v,0,-.08*v);
          pose('upperarmr',-.34*v,0,-.58*v+.24*pulse);
          pose('lowerarmr',-.12*v,0,.42*v-.16*pulse);
          pose('upperarml',.12*v,0,.18*v);break;
        case 'shield': case 'guard': case 'stealth':
          pose('chest',-.07*v,0,0);pose('spine',-.045*v,0,0);
          pose('upperarmr',-.24*v,0,-.48*v);pose('lowerarmr',-.10*v,0,.34*v);
          pose('upperarml',-.20*v,0,.46*v);pose('lowerarml',-.08*v,0,-.30*v);break;
        case 'dash': case 'sprint': case 'lunge':
          pose('hips',.24*v,0,0,-.045*v);pose('chest',.22*v,0,0);pose('spine',.15*v,0,0);
          pose('upperarmr',-.20*v,0,-.18*v);pose('upperarml',.12*v,0,.22*v);break;
        case 'plant':
          pose('hips',.28*v,0,0,-.10*v);pose('chest',.14*v,0,0);pose('spine',.13*v,0,0);
          pose('upperlegl',-.20*v,0,0);pose('upperlegr',-.20*v,0,0);
          pose('upperarmr',0,0,-.52*v);pose('lowerarmr',0,0,.40*v);pose('upperarml',0,0,.14*v);break;
        case 'heavy-strike': case 'shield-strike': case 'execute':
          pose('chest',-.12*v,0,-.08*v);pose('spine',-.08*v,0,-.06*v);
          pose('upperarmr',-.46*v,0,-.74*v+.30*pulse);pose('lowerarmr',-.18*v,0,1.02*v-.34*pulse);
          pose('upperarml',-.20*v,0,.32*v);pose('lowerarml',-.08*v,0,-.18*v);break;
        case 'beam': case 'solar':
          pose('chest',.17*v,0,0);pose('spine',.11*v,0,0);
          pose('upperarml',.38*v,0,-.38*v);pose('lowerarml',.14*v,0,.22*v);
          pose('upperarmr',.32*v,0,.38*v);pose('lowerarmr',.12*v,0,-.20*v);break;
        case 'summon':
          // A summon needs a clear, two-handed call and grounded weight shift;
          // keep the hands separated from the chest-mounted familiar silhouette.
          pose('hips',.13*v,0,0,-.035*v);pose('chest',.20*v,0,0);pose('spine',.14*v,0,0);
          pose('head',-.04*v,0,0);
          pose('upperarml',.46*v,0,-.62*v);pose('lowerarml',.20*v,0,.30*v);
          pose('upperarmr',.42*v,0,.62*v);pose('lowerarmr',.18*v,0,-.28*v);break;
        case 'cone-fire':
          // Cone spells lean into the cast and push both palms forward instead
          // of reading as a static two-arm beam channel.
          pose('chest',.24*v,0,0);pose('spine',.18*v,0,0);
          pose('upperarml',.30*v,0,-.50*v);pose('lowerarml',.18*v,0,.12*v);
          pose('upperarmr',.34*v,0,.50*v);pose('lowerarmr',.20*v,0,-.12*v);break;
        case 'scan':
          pose('chest',.05*v,0,0);pose('head',-.08*v,0,0);
          pose('upperarml',.42*v,0,-.58*v);pose('lowerarml',.16*v,0,.20*v);break;
        case 'foxfire':
          // Ahri presents the orbiting flames with an asymmetric, rising
          // flourish, distinct from her single-hand Q orb throw.
          pose('chest',.12*v,0,0);pose('spine',.08*v,0,0);pose('head',-.035*v,0,0);
          pose('upperarmr',.30*v,0,-.62*v);pose('upperarml',.40*v,0,.54*v);
          pose('lowerarmr',.14*v,0,.38*v);pose('lowerarml',.18*v,0,-.34*v);break;
        case 'spin':
          pose('chest',-.08*v,0,0);pose('spine',-.05*v,0,0);break;
        default:
          pose('chest',.08*v,0,0);pose('spine',.05*v,0,0);
          pose(`upperarm${hand}`,.12*v,0,left?-.18*v:.18*v);break;
      }
    }else if(attack?.heroId==='teemo'){
      // Teemo is intentionally tiny, so give his blowgun shot a readable
      // forward set and a compact arm extension on the same animated rig.
      if(attack.key==='e'){
        // Teemo visibly drops his center of gravity and reaches down to plant
        // the mushroom, so the trap does not appear from a neutral stance.
        pose('hips',.18*attackValue,0,0,-.08*attackValue);
        pose('spine',.13*attackValue,0,0);
        pose('head',.14*attackValue,0,0);
        pose('upperlegl',-.26*attackValue,0,0);
        pose('upperlegr',-.26*attackValue,0,0);
        pose('upperarmr',0,0,-.52*attackValue);
        pose('lowerarmr',0,0,.38*attackValue);
        pose('upperarml',0,0,.14*attackValue);
      }else{
        pose('chest',.28*attackValue,0,0);
        pose('spine',.18*attackValue,0,-.04*attackValue);
        pose('head',.06*attackValue,0,0);
        pose('upperarmr',0,0,-.55*attackValue);
        pose('lowerarmr',0,0,.35*attackValue);
        pose('upperarml',0,0,.10*attackValue);
      }
    }else if(attack?.heroId==='ezreal'&&attack.key==='q'){
      // Mystic Shot is a deliberate gauntlet aim and release. The source
      // generic clip barely changes Ezreal's silhouette, so add a compact
      // forward set and a clear casting-arm extension over the authored clip.
      pose('chest',.24*attackValue,0,0);
      pose('spine',.15*attackValue,0,-.035*attackValue);
      pose('head',.055*attackValue,0,0);
      pose('upperarml',.48*attackValue,0,-.62*attackValue);
      pose('lowerarml',.22*attackValue,0,.58*attackValue);
      pose('upperarmr',0,0,.12*attackValue);
    }else if(attack?.heroId==='ezreal'&&attack.key==='w'){
      // Essence Flux is a lifted gauntlet shot, distinct from Mystic Shot's
      // direct thrust. Raise the bracer into a readable mark-and-release cue.
      pose('chest',.08*attackValue,0,0);
      pose('head',.04*attackValue,0,0);
      pose('upperarml',.42*attackValue,0,-.74*attackValue);
      pose('lowerarml',.28*attackValue,0,.56*attackValue);
    }else if(attack?.heroId==='ahri'&&attack.key==='q'){
      // Ahri's orb throw needs a visible hand cue; the stock spellcast on this
      // short rig reads too much like idle from the top-down game camera.
      pose('chest',.12*attackValue,0,0);
      pose('spine',.08*attackValue,0,-.025*attackValue);
      pose('head',.06*attackValue,0,0);
      pose('upperarmr',0,0,-.52*attackValue);
      pose('lowerarmr',0,0,.34*attackValue);
    }else if(attack?.heroId==='annie'&&attack.key==='q'){
      // Keep Tibbers as her familiar and make the free hand deliver the Q
      // fireball, rather than letting the chest-mounted bear imply the cast.
      pose('chest',.13*attackValue,0,0);
      pose('spine',.08*attackValue,0,0);
      pose('upperarml',.42*attackValue,0,-.62*attackValue);
      pose('lowerarml',.20*attackValue,0,.48*attackValue);
    }else if(attack?.heroId==='lux'){
      // Lux's staff is attached to the right wrist. Lead the basic attack with
      // that hand instead of animating only the empty left arm.
      pose('chest',.12*attackValue,0,-.035*attackValue);
      pose('spine',.08*attackValue,0,0);
      pose('upperarmr',.48*attackValue,0,-.62*attackValue);
      pose('lowerarmr',.20*attackValue,0,.38*attackValue);
      pose('upperarml',.08*attackValue,0,.12*attackValue);
    }else if(attack?.heroId==='pyke'&&attack.key==='e'){
      // Phantom Undertow is a forward harpoon dash; give the translated body
      // a readable low lunge and lead the hook arm through the strike.
      pose('hips',.18*attackValue,0,0,-.035*attackValue);
      pose('spine',.20*attackValue,0,0);
      pose('head',.05*attackValue,0,0);
      pose('upperarmr',.26*attackValue,0,-.30*attackValue);
      pose('lowerarmr',.14*attackValue,0,.24*attackValue);
      pose('upperarml',0,0,.12*attackValue);
    }else if(attack?.heroId==='pyke'){
      // Keep basic harpoon strikes legible beneath the dark costume: a small
      // forward set and a stronger right-hand drive distinguish thrust from idle.
      pose('chest',.08*attackValue,0,0);
      pose('spine',.14*attackValue,0,0);
      pose('head',.035*attackValue,0,0);
      pose('upperarmr',0,0,-.34*attackValue);
      pose('lowerarmr',0,0,.22*attackValue);
    }else if(attack?.heroId==='jinx'){
      pose('chest',.045*attackValue,0,0);
      pose('upperarmr',0,0,-.10*attackValue);
    }
    // Make the ordinary attack's anticipation legible from the game's high
    // camera: first draw the weapon/hand back, then drive through the target,
    // then settle. The combat hit/release is scheduled to land at the start of
    // the drive phase; movement remains unlocked throughout the attack.
    if(attack?.heroId==='garen'||attack?.heroId==='leona'||attack?.heroId==='ashe'||attack?.heroId==='ahri'||attack?.heroId==='annie'||attack?.heroId==='ezreal'||attack?.heroId==='teemo'||attack?.heroId==='jinx'||attack?.heroId==='pyke'){
      const p=Math.min(1,attack.t/attack.duration);
      const impact=attack.impactFraction||.34;
      const driveEnd=Math.min(.9,impact+.32);
      const wind=p<impact?Math.sin((p/impact)*Math.PI*.5):0;
      const drive=p>=impact&&p<driveEnd?Math.sin(((p-impact)/(driveEnd-impact))*Math.PI):0;
      const recover=p>=driveEnd?Math.sin(((p-driveEnd)/(1-driveEnd))*Math.PI):0;
      const weaponHand=['garen','leona','pyke','teemo','jinx','lux'].includes(attack.heroId)?'r':'l';
      if(['garen','leona','pyke'].includes(attack.heroId)){
        pose('chest',-.10*wind+.20*drive-.04*recover,0,-.10*wind+.16*drive);
        pose('spine',-.08*wind+.16*drive,0,-.06*wind+.12*drive);
        pose(`upperarm${weaponHand}`,-.28*wind+.18*drive,0,-.68*wind+.52*drive);
        pose(`lowerarm${weaponHand}`,-.12*wind+.06*drive,0,.42*wind-.30*drive);
      }else{
        pose('chest',-.07*wind+.12*drive-.03*recover,0,-.05*wind+.10*drive);
        pose('spine',-.05*wind+.09*drive,0,-.035*wind+.07*drive);
        pose(`upperarm${weaponHand}`,-.25*wind+.14*drive,0,-.52*wind+.34*drive);
        pose(`lowerarm${weaponHand}`,-.08*wind+.04*drive,0,.32*wind-.20*drive);
      }
    }
    // Ultimate silhouettes are deliberately different per hero. These small
    // rig additives reinforce the authored clips at the normal game camera:
    // raise, brace, aim, throw, or execute instead of ten identical cast poses.
    if(attack?.key==='r'&&!attack?.skill){
      const v=attackValue;
      switch(attack.heroId){
        case 'ezreal':
          pose('chest',.16*v,0,0);pose('spine',.10*v,0,0);
          pose('upperarml',.32*v,0,-.38*v);pose('lowerarml',.18*v,0,.30*v);
          pose('upperarmr',.24*v,0,.28*v);break;
        case 'teemo':
          pose('hips',-.06*v,0,0,-.025*v);pose('spine',-.12*v,0,-.05*v);
          pose('upperarmr',-.46*v,0,-.68*v);pose('lowerarmr',-.20*v,0,.40*v);
          pose('upperarml',.18*v,0,.20*v);break;
        case 'lux':
          pose('chest',.20*v,0,0);pose('spine',.12*v,0,0);
          pose('upperarml',.54*v,0,-.38*v);pose('lowerarml',.18*v,0,.22*v);
          pose('upperarmr',.48*v,0,.38*v);pose('lowerarmr',.16*v,0,-.22*v);break;
        case 'garen':
          pose('chest',-.08*v,0,-.08*v);pose('spine',-.12*v,0,-.08*v);
          // Hold the greatsword high through the readable windup. The source
          // Chop clip starts dropping the elbow too early for the skill's
          // release frame, hiding the blade behind Garen's back-facing torso.
          pose('upperarmr',-.92*v,0,-1.18*v);pose('lowerarmr',-.36*v,0,1.35*v);
          pose('upperarml',.30*v,0,.42*v);pose('lowerarml',.12*v,0,-.20*v);break;
        case 'ashe':
          pose('chest',.08*v,0,0);pose('spine',.06*v,0,-.04*v);
          pose('upperarml',.46*v,0,-.62*v);pose('lowerarml',.12*v,0,.20*v);
          pose('upperarmr',-.30*v,0,.46*v);pose('lowerarmr',-.10*v,0,-.28*v);break;
        case 'jinx':
          pose('chest',.12*v,0,-.06*v);pose('spine',.08*v,0,-.04*v);
          pose('upperarmr',-.48*v,0,-.60*v);pose('lowerarmr',-.16*v,0,.36*v);
          pose('upperarml',.26*v,0,.34*v);break;
        case 'ahri':
          pose('chest',.12*v,0,0);pose('spine',.08*v,0,0);
          pose('upperarmr',.36*v,0,-.54*v);pose('lowerarmr',.20*v,0,.42*v);
          pose('upperarml',.30*v,0,.44*v);break;
        case 'annie':
          pose('chest',.10*v,0,0);pose('spine',.08*v,0,0);
          pose('upperarml',.50*v,0,-.46*v);pose('lowerarml',.18*v,0,.24*v);
          pose('upperarmr',.46*v,0,.46*v);pose('lowerarmr',.16*v,0,-.24*v);break;
        case 'leona':
          pose('chest',-.06*v,0,-.10*v);pose('spine',-.10*v,0,-.08*v);
          pose('upperarmr',-.56*v,0,-.78*v);pose('lowerarmr',-.22*v,0,.48*v);
          pose('upperarml',.14*v,0,.32*v);break;
        case 'pyke':
          pose('hips',.12*v,0,0,-.03*v);pose('chest',.16*v,0,-.08*v);
          pose('spine',.12*v,0,-.05*v);pose('upperarmr',-.54*v,0,-.42*v);
          pose('lowerarmr',-.30*v,0,.34*v);pose('upperarml',.12*v,0,.20*v);break;
      }
    }
  }
  if(hitValue){
    pose('chest',-hitValue*.62,0,side*hitValue*.42);
    pose('spine',-hitValue*.26,0,side*hitValue*.18);
    pose('head',hitValue*.22,0,-side*hitValue*.16);
  }
}

export function playChampionSkillMotion(model, heroId, key, castId = null, options = {}) {
    const motion=skillMotion(heroId,key,options);
  model.activeSkillCastId = castId;
  if(model.sculpted || !model.external){
    model.castMotion={t:motion.duration,duration:motion.duration,strength:(heroId==='garen'||heroId==='leona') ? .13 : .09,castId};
    return motion;
  }
  const ext=model.external;
  const fullBody=/^Dodge_|^PickUp$/.test(motion.clip)||(heroId==='garen'&&(key==='r'||key==='e'));
  const action=(fullBody?ext.fullBodyActions:ext.castActions)?.[motion.clip];
  ext.castAction?.stop();
  ext.castRecoveryRemaining=0;
  ext.castRecoveryDuration=0;
  ext.castRemaining=motion.duration;
  ext.castLocomotionWeight=fullBody ? .24 : .38;
  ext.current?.setEffectiveWeight(ext.castLocomotionWeight);
  model.attackPose={t:0,duration:motion.duration,release:motion.release,heroId,key,gesture:skillGesture(heroId,key),castId,skill:true};
  if(action){
    action.stop();action.reset();
    action.setLoop(motion.loop?THREE.LoopRepeat:THREE.LoopOnce,motion.loop?Infinity:1);
    action.clampWhenFinished=!motion.loop;
    const loopRate = motion.loop && motion.loopCycles > 0
      ? action.getClip().duration * motion.loopCycles / motion.duration
      : 1.45;
    action.setEffectiveTimeScale(motion.loop?loopRate:action.getClip().duration/motion.duration);
    action.setEffectiveWeight(1);
    action.fadeIn(.07).play();ext.castAction=action;
    // Every hero/slot receives a readable body cue, including heroes whose
    // source clip is subtle at the game camera's distance.
  }
  return motion;
}

export function cancelChampionSkillMotion(model, castId = null) {
  if (!model || (castId != null && model.activeSkillCastId !== castId)) return false;
  model.castMotion = null;
  if (castId == null || model.attackPose?.castId === castId) model.attackPose = null;
  const ext = model.external;
  if (ext?.castAction) {
    ext.castAction.stop();
    ext.castAction = null;
    ext.castRemaining = 0;
    ext.castRecoveryRemaining=0;
    ext.current?.setEffectiveWeight(1);
  }
  model.activeSkillCastId = null;
  return true;
}

// Basic attacks use short upper-body clips so the player can keep moving and
// dodging. Pick clips by weapon fantasy instead of using the old tiny root yaw.
const basicAttackProfiles = {
  // Garen's heavy weapon reads better with the overhead chop as the first swing;
  // the stab keeps the second beat varied without sweeping the mace across his face.
  garen:  ['2H_Melee_Attack_Stab', '2H_Melee_Attack_Slice'],
  leona:  ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal'],
  pyke:   ['1H_Melee_Attack_Stab', '1H_Melee_Attack_Slice_Horizontal'],
  ashe:   ['2H_Ranged_Shooting', '2H_Ranged_Shoot'],
  jinx:   ['1H_Ranged_Shoot', '1H_Ranged_Shooting'],
  ezreal: ['1H_Ranged_Shooting', '1H_Ranged_Shoot'],
  teemo:  ['1H_Ranged_Shoot', '1H_Ranged_Shooting'],
  lux:    ['Spellcast_Shoot', 'Spellcasting'],
  ahri:   ['Spellcast_Shoot', 'Spellcasting'],
  annie:  ['Spellcast_Shoot', 'Spellcasting'],
};

export function playChampionAttackMotion(model, heroId, sequence = 0, attackInterval = .42, requestedHitDelay = null) {
  model.activeSkillCastId = null;
  const profile=basicAttackProfiles[heroId]||basicAttackProfiles.ezreal;
  const clip=profile[Math.abs(sequence|0)%profile.length];
  const interval=Math.max(.05,Number(attackInterval)||.42);
  const melee=['garen','leona','pyke'].includes(heroId);
  const hitDelay=Number.isFinite(requestedHitDelay)
    ? Math.max(.01,requestedHitDelay)
    : Math.min(melee ? .14 : .10,interval*.30);
  const duration=Math.max(.18,Math.min(.42,hitDelay/.34));
  const impactFraction=Math.max(.18,Math.min(.55,hitDelay/duration));
  if(model.sculpted){
    model.attackMotion={t:duration,duration,impactFraction,sequence,strength:(heroId==='garen'||heroId==='leona'||heroId==='pyke') ? .14 : .08};
    return {clip,duration,hitDelay,impactFraction};
  }
  if(!model.external){model.pendingAttackSequence=sequence;model.pendingAttackInterval=attackInterval;model.pendingAttackHitDelay=hitDelay;return {clip,duration,hitDelay,impactFraction,pending:true};}
  const ext=model.external,action=ext.castActions?.[clip];
  if(!action)return {clip,duration,hitDelay,impactFraction,missing:true};
  model.attackPose={t:0,duration,heroId,impactFraction,sequence,action};
  // Stop the previous upper-body move cleanly; never reduce the locomotion
  // track to zero, which would make an attack feel like a movement stun.
  ext.castAction?.fadeOut(.055);
  ext.castRemaining=duration;
  ext.current?.setEffectiveWeight(.42);
  action.stop();action.reset();action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;
  action.setEffectiveTimeScale(action.getClip().duration/duration);
  action.setEffectiveWeight(1);action.fadeIn(.045).play();ext.castAction=action;
  return {clip,duration,hitDelay,impactFraction};
}

export function cancelChampionAttackMotion(model, sequence) {
  if (!model) return;
  if (model.attackMotion?.sequence === sequence) model.attackMotion = null;
  const attack = model.attackPose;
  if (!attack || attack.sequence !== sequence) return;
  model.attackPose = null;
  const ext = model.external;
  if (attack.action && ext?.castAction === attack.action) {
    attack.action.fadeOut(.045);
    ext.castAction = null;
    ext.castRemaining = 0;
    ext.current?.setEffectiveWeight(1);
  }
}

export function addShadow(group, r) {
  enableShadows(group);
  const s = new THREE.Mesh(shadowGeo, shadowMat);
  s.userData.fake = true;
  s.scale.set(r, 1, r);
  s.position.y = 0.04;
  s.renderOrder = 2;
  group.add(s);
  return s;
}

// 只开投影/受影，不加接触阴影（装饰部件挂到模型上之后补调用）
export function enableShadows(group) {
  group.traverse((o) => {
    if (!o.isMesh || o.userData.fake) return;
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

// ---------------- 卡通描边（沿法线外扩的背面壳）----------------
// 低模角色加一层深色轮廓线，立刻从「一堆几何体」变成「有设计感的卡通角色」
const outlineMats = new Map();
function outlineMaterial(color = 0x0b0d16, thickness = 0.028) {
  const key = color + ':' + thickness;
  let m = outlineMats.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: thickness }, uC: { value: new THREE.Color(color) } },
      vertexShader: /* glsl */ `
        uniform float uT;
        void main() {
          vec3 p = position + normalize(normal) * uT;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uC;
        void main() { gl_FragColor = vec4(uC, 1.0); }`,
      side: THREE.BackSide,
    });
    outlineMats.set(key, m);
  }
  return m;
}

export function addOutline(root, color = 0x0b0d16, thickness = 0.028) {
  const list = [];
  root.traverse((o) => {
    if (o.isMesh && !o.userData.fake && !o.userData.noOutline && o.geometry && o.geometry.attributes.normal) list.push(o);
  });
  for (const o of list) {
    const s = new THREE.Mesh(o.geometry, outlineMaterial(color, thickness));
    s.userData.fake = true; // 不投影、不再被二次描边
    s.userData.noOutline = true;
    o.add(s);
  }
}

const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();

let heroSurfaceMap = null;
function getHeroSurfaceMap() {
  if (heroSurfaceMap) return heroSurfaceMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b8b6ae'; ctx.fillRect(0, 0, 128, 128);
  // Fine mottling, shallow scratches and brushed grain: enough to break the toy-like uniform sheen
  // at game distance without turning the material into noisy camouflage.
  for (let i = 0; i < 260; i++) {
    const light = Math.random() > 0.54;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.12)' : 'rgba(22,26,31,0.13)';
    const x = Math.random() * 128, y = Math.random() * 128;
    if (i < 70) {
      ctx.beginPath(); ctx.ellipse(x, y, 1 + Math.random() * 3, 0.5 + Math.random() * 1.4, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillRect(x, y, 0.5 + Math.random() * 1.2, 2 + Math.random() * 9);
    }
  }
  for (let i = 0; i < 28; i++) {
    ctx.strokeStyle = 'rgba(36,40,43,0.16)'; ctx.lineWidth = 0.45 + Math.random() * 0.6;
    ctx.beginPath(); const x = Math.random() * 128, y = Math.random() * 128;
    ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 9, y + 2 + Math.random() * 12); ctx.stroke();
  }
  heroSurfaceMap = new THREE.CanvasTexture(canvas);
  heroSurfaceMap.wrapS = heroSurfaceMap.wrapT = THREE.RepeatWrapping;
  heroSurfaceMap.repeat.set(1.4, 1.4);
  heroSurfaceMap.colorSpace = THREE.NoColorSpace;
  heroSurfaceMap.anisotropy = 4;
  return heroSurfaceMap;
}

function finishHeroMaterials(root) {
  const surface = getHeroSurfaceMap();
  root.traverse((o) => {
    if (!o.isMesh || o.userData.fake || !o.material) return;
    const convert = (source) => {
      if (!source?.isMeshLambertMaterial && !source?.isMeshStandardMaterial) return source;
      const metal = (source.metalness || 0) > 0.28;
      const material = new THREE.MeshStandardMaterial({
        color: source.color || 0xffffff,
        emissive: source.emissive || 0x000000,
        emissiveIntensity: source.emissiveIntensity ?? 1,
        map: source.map || (metal ? surface : null),
        roughnessMap: source.roughnessMap || (metal ? surface : null),
        bumpMap: source.bumpMap || (metal ? surface : null),
        bumpScale: source.bumpScale ?? (metal ? 0.018 : 0),
        roughness: metal ? Math.max(0.48, source.roughness || 0.5) : Math.max(0.72, source.roughness || 0.78),
        metalness: metal ? Math.min(0.62, source.metalness || 0.45) : Math.min(0.06, source.metalness || 0.02),
        transparent: source.transparent,
        opacity: source.opacity,
        side: source.side,
        depthWrite: source.depthWrite,
        blending: source.blending,
        flatShading: false,
      });
      material.name = metal ? 'Worn hero metal' : 'Hero leather and cloth';
      return material;
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
}

// ---------------- 人形 ----------------
export function makeHumanoid({ color = 0x4f7dff, accent = 0xffd34d, skin = 0xf0c8a0, weapon = 'bow', scale = 1, dark = false, cape = null, glow = null, trim = null, outline = false, heroStyle = false, eyeColor = accent }) {
  const g = new THREE.Group();
  const bodyMat = heroStyle ? satin(color) : lam(color);
  const darkMat = heroStyle ? satin(shade(color, 0.55)) : lam(shade(color, 0.55));
  const accMat = heroStyle ? satin(accent) : lam(accent);
  const skinMat = heroStyle ? satin(skin) : lam(skin);
  const trimColor = trim != null ? trim : accent;
  const trimMat = heroStyle ? satin(trimColor) : lam(trimColor);

  // 躯干：胸甲 + 收腰 + 腰带 + 髋 + 领口（body 是 Group，动画只改它的 y）
  const body = new THREE.Group();
  body.position.y = 1.2;
  const chest = mesh(new THREE.CapsuleGeometry(0.4, 0.42, 4, 10), bodyMat, 0, 0.42, 0);
  chest.scale.set(heroStyle ? 1.02 : 1.12, 1, heroStyle ? 0.78 : 0.82);
  const waist = mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.36, 10), darkMat, 0, 0.02, 0);
  waist.scale.set(1.05, 1, 0.8);
  const belt = mesh(new THREE.CylinderGeometry(0.385, 0.385, 0.1, 12), accMat, 0, -0.1, 0);
  belt.scale.set(1.05, 1, 0.82);
  const buckle = mesh(new THREE.OctahedronGeometry(heroStyle ? 0.06 : 0.1, 0), heroStyle ? forged(accent) : glowMat(accent, 0.6), 0, -0.1, 0.32);
  const hips = mesh(new THREE.SphereGeometry(0.36, 10, 8), darkMat, 0, -0.26, 0);
  hips.scale.set(1.05, 0.72, 0.82);
  const collar = mesh(new THREE.TorusGeometry(heroStyle ? 0.18 : 0.27, heroStyle ? 0.035 : 0.075, 7, 16), trimMat, 0, 0.78, 0);
  collar.rotation.x = Math.PI / 2;
  body.add(chest, waist, belt, buckle, hips, collar);
  if (heroStyle) {
    // Soft neck transition and understated seam work keep the common rig from reading as a stack of blocks.
    const neck = mesh(new THREE.CapsuleGeometry(0.13, 0.16, 3, 7), skinMat, 0, 0.83, 0);
    const frontSeam = mesh(new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.72, 0.286), new THREE.Vector3(0, 0.48, 0.325), new THREE.Vector3(0, 0.13, 0.29),
      ]), 12, 0.012, 5, false,
    ), satin(shade(color, 0.76)), 0, 0, 0);
    body.add(neck, frontSeam);
  }

  // 头：脸 + 头发 + 眼睛（head 是 Group，动画只改它的 y）
  const head = new THREE.Group();
  head.position.y = 2.15;
  const face = mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.34), new THREE.Vector2(0.16, 0.33), new THREE.Vector2(0.27, 0.22),
    new THREE.Vector2(0.31, 0.06), new THREE.Vector2(0.27, -0.1), new THREE.Vector2(0.2, -0.25),
    new THREE.Vector2(0.11, -0.33), new THREE.Vector2(0, -0.35),
  ], heroStyle ? 16 : 12), skinMat, 0, 0, 0);
  const hairMat = heroStyle ? satin(dark ? 0x2a1040 : shade(accent, 0.9)) : dark ? lam(0x2a1040) : lam(shade(accent, 0.9));
  const hair = mesh(new THREE.SphereGeometry(0.38, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat, 0, 0.04, -0.03);
  const fringe = mesh(new THREE.SphereGeometry(0.2, 8, 6), hairMat, 0.06, 0.2, 0.24);
  fringe.scale.set(1.5, 0.6, 0.8);
  const eyeMat = glow ? glowMat(glow, 1.8) : satin(eyeColor);
  const eyeWhite = satin(0xfff4e6);
  const eyes = [];
  for (const x of [-0.13, 0.13]) {
    const white = mesh(new THREE.SphereGeometry(heroStyle ? 0.047 : 0.073, 9, 7), eyeWhite, x, 0.015, 0.292);
    white.scale.set(1, 0.78, 0.55);
    const iris = mesh(new THREE.SphereGeometry(heroStyle ? 0.034 : 0.04, 8, 6), eyeMat, x, 0.01, 0.32);
    const pupil = mesh(new THREE.SphereGeometry(0.019, 7, 5), lam(0x241c26), x, 0.008, 0.34);
    pupil.scale.set(0.82, 1, 0.65);
    const catchlight = mesh(new THREE.SphereGeometry(0.009, 5, 4), satin(0xffffff), x - 0.01, 0.027, 0.351);
    eyes.push(white, iris, pupil, catchlight);
  }
  const nose = mesh(new THREE.SphereGeometry(heroStyle ? 0.035 : 0.045, 7, 5), skinMat, 0, -0.075, 0.27);
  nose.scale.set(0.8, 0.72, 0.68);
  const browMat = lam(shade(accent, 0.62));
  const browL = mesh(new THREE.BoxGeometry(0.15, 0.025, 0.025), browMat, -0.14, 0.115, heroStyle ? 0.263 : 0.29);
  const browR = mesh(new THREE.BoxGeometry(0.15, 0.025, 0.025), browMat, 0.14, 0.115, heroStyle ? 0.263 : 0.29);
  browL.rotation.z = -0.12; browR.rotation.z = 0.12;
  const ears = [];
  if (heroStyle) for (const s of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(0.085, 8, 6), skinMat, s * 0.315, -0.015, -0.01);
    ear.scale.set(0.62, 1.05, 0.7);
    ears.push(ear);
  }
  const smile = heroStyle ? mesh(new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, -0.16, 0.22), new THREE.Vector3(0, -0.18, 0.235), new THREE.Vector3(0.075, -0.16, 0.22),
    ]), 8, 0.012, 5, false,
  ), lam(shade(skin, 0.62))) : null;
  head.add(face, hair, fringe, ...eyes, nose, browL, browR, ...ears);
  if (smile) head.add(smile);

  // 腿：靴子 + 小腿 + 大腿（legL/legR 是 Group，动画改 rotation.x）
  const mkLeg = (x) => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.85, 0);
    const thigh = mesh(new THREE.CapsuleGeometry(0.15, 0.26, 3, 8), darkMat, 0, -0.2, 0);
    const shin = mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 8), bodyMat, 0, -0.55, 0);
    const boot = mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.22, 8), accMat, 0, -0.74, 0.02);
    const toe = mesh(new THREE.SphereGeometry(0.17, 8, 6), accMat, 0, -0.8, 0.1);
    toe.scale.set(1, 0.62, 1.25);
    leg.add(thigh, shin, boot, toe);
    return leg;
  };
  const legL = mkLeg(-0.2);
  const legR = mkLeg(0.2);

  // 手臂：肩甲 + 上臂 + 前臂 + 护腕 + 手（armL/armR 是 Group）
  const mkArm = (x, side) => {
    const arm = new THREE.Group();
    arm.position.set(x, 1.72, 0);
    const pauldron = mesh(new THREE.SphereGeometry(heroStyle ? 0.135 : 0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), trimMat, side * 0.04, 0.1, 0);
    pauldron.scale.set(1.1, 0.9, 1.05);
    const upper = mesh(new THREE.CapsuleGeometry(0.12, 0.26, 3, 8), bodyMat, 0, -0.26, 0);
    const fore = mesh(new THREE.CapsuleGeometry(0.11, 0.22, 3, 8), darkMat, 0, -0.58, 0);
    const bracer = mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.16, 8), accMat, 0, -0.6, 0);
    const hand = mesh(new THREE.SphereGeometry(0.13, 8, 6), skinMat, 0, -0.78, 0);
    arm.add(pauldron, upper, fore, bracer, hand);
    return arm;
  };
  const armL = mkArm(-0.6, -1);
  const armR = mkArm(0.6, 1);

  g.add(body, head, legL, legR, armL, armR);

  if (cape) {
    // 披风：分段的弧形面板，比一块方板更有飘动感
    const capeMat = lam(cape);
    const capeGroup = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const seg = mesh(new THREE.BoxGeometry(0.98 - i * 0.1, 0.5, 0.07), capeMat, 0, -0.22 - i * 0.46, -0.06 - i * 0.07);
      seg.rotation.x = 0.14 + i * 0.09;
      capeGroup.add(seg);
    }
    capeGroup.position.set(0, 1.72, -0.34);
    g.add(capeGroup);
  }

  const muzzle = new THREE.Object3D();
  let weaponMesh = null;
  if (weapon === 'bow' || weapon === 'gauntlet') {
    weaponMesh = mesh(new THREE.BoxGeometry(0.3, 0.3, 0.62), glowMat(accent, 0.9), 0, -0.72, 0.18);
    armR.add(weaponMesh);
    muzzle.position.set(0, -0.72, 0.6);
    armR.add(muzzle);
  } else if (weapon === 'blowgun') {
    weaponMesh = mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.1, 8), satin(0x765333), 0, -0.7, 0.35);
    weaponMesh.rotation.x = Math.PI / 2;
    armR.add(weaponMesh);
    // A flared brass muzzle and dark bore make the tiny Yordle weapon read
    // clearly from the front while preserving its compact blowgun silhouette.
    const muzzleSleeve=mesh(new THREE.CylinderGeometry(.082,.062,.22,10),forged(0xb79351),0,-.7,.84);muzzleSleeve.rotation.x=Math.PI/2;armR.add(muzzleSleeve);
    const muzzleRim=mesh(new THREE.TorusGeometry(.071,.022,6,12),satin(0xe0c17a),0,-.7,.96);armR.add(muzzleRim);
    const muzzleBore=mesh(new THREE.CircleGeometry(.052,12),lam(0x211b19),0,-.7,.958);armR.add(muzzleBore);
    const rearBand=mesh(new THREE.TorusGeometry(.059,.014,5,10),satin(0xc19a54),0,-.7,-.16);armR.add(rearBand);
    muzzle.position.set(0, -0.7, 0.95);
    armR.add(muzzle);
  } else if (weapon === 'staff') {
    weaponMesh = mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 6), lam(0x8a6a3c), 0, -0.45, 0.3);
    const tip = mesh(new THREE.OctahedronGeometry(0.24, 0), glowMat(0xfff2a8, 1.4), 0, 0.78, 0);
    weaponMesh.add(tip);
    armR.add(weaponMesh);
    muzzle.position.set(0, 0.3, 0.35);
    armR.add(muzzle);
  } else if (weapon === 'sword') {
    const blade = mesh(new THREE.BoxGeometry(0.14, 1.9, 0.34), glowMat(0xdfe9ff, 0.35), 0, -0.55, 0.75);
    blade.rotation.x = Math.PI / 2 - 0.25;
    const guard = mesh(new THREE.BoxGeometry(0.6, 0.12, 0.14), accMat, 0, -0.7, 0.12);
    armR.add(blade, guard);
    weaponMesh = blade;
    muzzle.position.set(0, -0.7, 1.2);
    armR.add(muzzle);
    // 左臂盾牌
    const shield = mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 8), accMat, -0.1, -0.5, 0.2);
    shield.rotation.z = Math.PI / 2;
    armL.add(shield);
  } else if (weapon === 'blade') {
    const blade = mesh(new THREE.BoxGeometry(0.08, 1.4, 0.26), glowMat(glow || 0xb44cff, 0.9), 0, -0.6, 0.6);
    blade.rotation.x = Math.PI / 2 - 0.2;
    armR.add(blade);
    weaponMesh = blade;
    muzzle.position.set(0, -0.6, 1.0);
    armR.add(muzzle);
  }
  if (weapon === 'scythe') {
    const pole = mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), lam(0x3a2a4a), 0, -0.4, 0.3);
    const hook = mesh(new THREE.BoxGeometry(0.1, 0.14, 1.0), glowMat(glow || 0xb44cff, 1.0), 0, 0.75, 0.6);
    pole.add(hook);
    armR.add(pole);
    weaponMesh = pole;
    muzzle.position.set(0, 0.3, 0.8);
    armR.add(muzzle);
  }

  if (dark) {
    // 虚空晶体
    const cm = glowMat(0xb44cff, 1.3);
    for (const [x, y, z, s] of [[-0.5, 1.95, -0.1, 0.26], [0.5, 1.95, -0.1, 0.26], [0, 1.5, -0.42, 0.34]]) {
      const c = mesh(new THREE.OctahedronGeometry(s, 0), cm, x, y, z);
      c.scale.y = 1.7;
      g.add(c);
    }
  }

  g.scale.setScalar(scale);
  if (outline) addOutline(g, 0x0b0d16, 0.03);
  addShadow(g, 0.75 * scale);
  const parts = {
    body, head, armL, armR, legL, legR, weapon: weaponMesh, muzzle,
    bodyHomeY: body.position.y, headHomeY: head.position.y,
  };
  return { group: g, parts, height: (heroStyle ? 2.62 : 2.6) * scale, heroStyle };
}

export function animHumanoid(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 11) : 0;
  p.legL.rotation.x = sw * 0.8;
  p.legR.rotation.x = -sw * 0.8;
  p.armL.rotation.x = -sw * 0.55;
  p.armR.rotation.x = moving ? sw * 0.35 : 0;
  if (atk > 0) p.armR.rotation.x = -1.5 * Math.sin(atk * Math.PI);
  p.body.position.y = (p.bodyHomeY ?? 1.2) + (moving ? Math.abs(Math.sin(t * 11)) * 0.055 : Math.sin(t * 2.2) * 0.018);
  p.head.position.y = (p.headHomeY ?? 2.15) + (moving ? Math.abs(Math.sin(t * 11)) * 0.035 : 0);
}

// ---------------- 四足野兽 ----------------
export function makeBeast({ color = 0x6a6a7a, accent = 0x9a9ab0, scale = 1, kind = 'wolf' }) {
  const g = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({color,roughness:.9,flatShading:true});
  const shadowCoat = lam(new THREE.Color(color).multiplyScalar(.62));
  const lightCoat = lam(accent);
  const leather = lam(0x342c2d);
  const body = mesh(new THREE.SphereGeometry(.72,10,7),coat,0,1.0,-.02);
  body.scale.set(.72,.82,1.55);
  const chest = mesh(new THREE.SphereGeometry(.55,9,7),lightCoat,0,.92,.62);chest.scale.set(.94,1.02,.94);
  const haunchL=mesh(new THREE.SphereGeometry(.44,8,6),shadowCoat,-.42,.76,-.55);haunchL.scale.set(1,.95,1.15);
  const haunchR=mesh(new THREE.SphereGeometry(.44,8,6),shadowCoat,.42,.76,-.55);haunchR.scale.set(1,.95,1.15);
  const head=new THREE.Group();head.position.set(0,1.3,1.15);
  const skull=mesh(new THREE.SphereGeometry(.42,9,7),coat,0,.04,0);skull.scale.set(1.02,.86,1.04);
  const muzzle=mesh(new THREE.CapsuleGeometry(.17,.38,3,7),lightCoat,0,-.14,.36);muzzle.rotation.x=Math.PI/2;
  const jaw=mesh(new THREE.CapsuleGeometry(.12,.31,3,6),shadowCoat,0,-.31,.36);jaw.rotation.x=Math.PI/2;
  const nose=mesh(new THREE.SphereGeometry(.105,7,5),leather,0,-.11,.62);nose.scale.set(1,.7,1.25);
  head.add(skull,muzzle,jaw,nose);
  const eyeMat=glowMat(kind==='alpha'?0xffa348:0xffd34d,1.15);
  for(const side of [-1,1]){
    const eye=mesh(new THREE.SphereGeometry(.07,7,6),eyeMat,side*.25,.10,.31);eye.scale.set(.72,1,.65);
    const brow=mesh(new THREE.CapsuleGeometry(.045,.19,2,5),shadowCoat,side*.24,.24,.28);brow.rotation.z=side*-.22;
    const ear=mesh(new THREE.ConeGeometry(.14,.40,5),coat,side*.25,.48,-.06);ear.rotation.z=side*-.16;
    const teeth=[-.12,.12].map(x=>mesh(new THREE.ConeGeometry(.035,.16,5),new THREE.MeshStandardMaterial({color:0xffead5,roughness:.55}),side*.13,-.28,.56+x));
    head.add(eye,brow,ear,...teeth);
  }
  const tail=new THREE.Group();tail.position.set(0,1.08,-1.0);
  const tailStem=mesh(new THREE.CapsuleGeometry(.11,.5,3,6),shadowCoat,0,0,-.27);tailStem.rotation.x=Math.PI/2;
  const tailTip=mesh(new THREE.ConeGeometry(.24,.56,6),lightCoat,0,0,-.68);tailTip.rotation.x=-Math.PI/2;
  tail.add(tailStem,tailTip);
  const mane=[];
  for(let i=0;i<7;i++){
    const z=.66-i*.26,spike=mesh(new THREE.ConeGeometry(i===0?.22:.17,.55-i*.025,5),i%2?lightCoat:shadowCoat,0,1.52-i*.055,z);
    spike.rotation.x=-.35;mane.push(spike);
  }
  const horns=[];
  if(kind==='alpha')for(const side of [-1,1]){const horn=mesh(new THREE.ConeGeometry(.14,.52,5),lightCoat,side*.31,1.57,.93);horn.rotation.z=side*.42;horns.push(horn);}
  // 只有 alpha（暗影狼首领）才有角；普通狼 horns 是空数组，
  // 直接 g.add(...[]) 等于 g.add(undefined)，会触发 THREE 的 console.error，
  // 冒烟测试因此报 4 条 "object not an instance of THREE.Object3D"。
  if(horns.length)g.add(...horns);
  g.add(body,chest,haunchL,haunchR,head,tail,...mane);
  const legs = [];
  for (const [x, z] of [[-0.28, 0.7], [0.28, 0.7], [-0.28, -0.7], [0.28, -0.7]]) {
    const l=new THREE.Group();l.position.set(x,.72,z);
    const upper=mesh(new THREE.CapsuleGeometry(.13,.28,3,6),coat,0,-.13,0);upper.rotation.x=z>0?-.14:.14;
    const lower=mesh(new THREE.CapsuleGeometry(.105,.28,3,6),shadowCoat,0,-.42,.03);
    const paw=mesh(new THREE.SphereGeometry(.17,7,5),leather,0,-.61,.11);paw.scale.set(1,.62,1.2);
    for(const toe of [-1,0,1])mesh(new THREE.ConeGeometry(.025,.11,4),lightCoat,toe*.07,-.66,.23);
    l.add(upper,lower,paw);legs.push(l);
    g.add(l);
  }
  g.scale.setScalar(scale);
  addShadow(g, 1.1 * scale);
  return { group: g, parts: { body, head, legs, tail }, height: 2.15 * scale };
}

export function animBeast(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 13) : 0;
  p.legs[0].rotation.x = sw * 0.7;
  p.legs[1].rotation.x = -sw * 0.7;
  p.legs[2].rotation.x = -sw * 0.7;
  p.legs[3].rotation.x = sw * 0.7;
  p.tail.rotation.z = Math.sin(t * 3) * 0.4;
  p.body.position.y = 1.0 + (moving ? Math.abs(Math.sin(t * 13)) * 0.06 : Math.sin(t * 2) * 0.02);
  if (atk > 0) {
    p.head.position.z = 1.15 + Math.sin(atk * Math.PI) * 0.5;
    p.head.position.y = 1.3 - Math.sin(atk * Math.PI) * 0.2;
  } else {
    p.head.position.z = 1.15;
    p.head.position.y = 1.3 + Math.sin(t * 2) * 0.03;
  }
}

// ---------------- 鸟 ----------------
export function makeBird({ color = 0xc9a04a, accent = 0xe86a3a, scale = 1 }) {
  const g = new THREE.Group();
  const mat = lam(color);
  const acc = lam(accent);
  const body = mesh(new THREE.SphereGeometry(0.62, 8, 6), mat, 0, 1.0, 0);
  body.scale.set(1, 0.9, 1.25);
  const head = mesh(new THREE.SphereGeometry(0.34, 8, 6), mat, 0, 1.55, 0.6);
  const beak = mesh(new THREE.ConeGeometry(0.14, 0.5, 5), acc, 0, 1.5, 1.0);
  beak.rotation.x = Math.PI / 2;
  const crest = mesh(new THREE.ConeGeometry(0.12, 0.5, 4), acc, 0, 1.95, 0.5);
  const wingL = mesh(new THREE.BoxGeometry(0.9, 0.08, 0.7), acc, -0.7, 1.05, 0);
  const wingR = mesh(new THREE.BoxGeometry(0.9, 0.08, 0.7), acc, 0.7, 1.05, 0);
  const legs = [];
  const legGeo = new THREE.BoxGeometry(0.1, 0.6, 0.1);
  legGeo.translate(0, -0.3, 0);
  for (const x of [-0.25, 0.25]) {
    const l = mesh(legGeo, acc, x, 0.6, 0);
    legs.push(l);
    g.add(l);
  }
  g.add(body, head, beak, crest, wingL, wingR);
  g.scale.setScalar(scale);
  addShadow(g, 0.8 * scale);
  return { group: g, parts: { body, head, legs, wingL, wingR }, height: 2.2 * scale };
}

export function animBird(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 15) : 0;
  p.legs[0].rotation.x = sw * 0.8;
  p.legs[1].rotation.x = -sw * 0.8;
  p.wingL.rotation.z = moving ? Math.sin(t * 15) * 0.5 : Math.sin(t * 2) * 0.1;
  p.wingR.rotation.z = moving ? -Math.sin(t * 15) * 0.5 : -Math.sin(t * 2) * 0.1;
  p.head.position.z = 0.6 + (atk > 0 ? Math.sin(atk * Math.PI) * 0.5 : 0);
}

// ---------------- 蛙 ----------------
export function makeFrog({ color = 0x4a8a5a, accent = 0xb6d86a, scale = 1 }) {
  const g = new THREE.Group();
  const mat = lam(color);
  const acc = lam(accent);
  const body = mesh(new THREE.SphereGeometry(0.95, 8, 6), mat, 0, 0.8, 0);
  body.scale.set(1.15, 0.8, 1.2);
  const head = mesh(new THREE.SphereGeometry(0.6, 8, 6), mat, 0, 1.2, 0.7);
  const e1 = mesh(new THREE.SphereGeometry(0.2, 6, 6), glowMat(0xffe066, 0.8), -0.35, 1.65, 0.75);
  const e2 = mesh(new THREE.SphereGeometry(0.2, 6, 6), glowMat(0xffe066, 0.8), 0.35, 1.65, 0.75);
  const tongue = mesh(new THREE.CapsuleGeometry(0.075, 0.78, 3, 6), glowMat(0xff638a, 0.35), 0, 1.0, 1.12);
  tongue.rotation.x = Math.PI / 2;
  tongue.visible = false;
  const legs = [];
  for (const [x, z] of [[-0.9, 0.5], [0.9, 0.5], [-0.9, -0.5], [0.9, -0.5]]) {
    const l = mesh(new THREE.BoxGeometry(0.4, 0.5, 0.5), acc, x, 0.3, z);
    legs.push(l);
    g.add(l);
  }
  g.add(body, head, e1, e2, tongue);
  g.scale.setScalar(scale);
  addShadow(g, 1.3 * scale);
  return { group: g, parts: { body, head, legs, tongue }, height: 2.1 * scale };
}

export function animFrog(m, t, moving, atk = 0) {
  const p = m.parts;
  const hop = moving ? Math.abs(Math.sin(t * 9)) * 0.5 : 0;
  p.body.position.y = 0.8 + hop;
  p.head.position.y = 1.2 + hop;
  p.head.position.z = 0.7 + (atk > 0 ? Math.sin(atk * Math.PI) * 0.7 : 0);
  p.tongue.visible = atk > 0.08;
  p.tongue.scale.y = atk > 0 ? 0.35 + Math.sin(atk * Math.PI) * 2.1 : 0.35;
  p.tongue.position.z = 1.04 + (atk > 0 ? Math.sin(atk * Math.PI) * 0.58 : 0);
}

// ---------------- 石甲虫 ----------------
export function makeStone({ color = 0x7a7f8a, accent = 0x5a8a6a, scale = 1 }) {
  const g = new THREE.Group();
  const mat = lam(color);
  const acc = glowMat(accent, 0.5);
  const body = mesh(new THREE.DodecahedronGeometry(1.0, 0), mat, 0, 0.95, 0);
  const shell = mesh(new THREE.DodecahedronGeometry(0.7, 0), lam(0x5c6068), 0, 1.55, -0.2);
  const head = mesh(new THREE.DodecahedronGeometry(0.42, 0), mat, 0, 0.85, 1.0);
  const e1 = mesh(new THREE.SphereGeometry(0.09, 6, 6), acc, -0.18, 1.0, 1.32);
  const e2 = mesh(new THREE.SphereGeometry(0.09, 6, 6), acc, 0.18, 1.0, 1.32);
  const arms = [mesh(new THREE.BoxGeometry(0.45, 0.45, 0.8), mat, -0.95, 0.6, 0.6), mesh(new THREE.BoxGeometry(0.45, 0.45, 0.8), mat, 0.95, 0.6, 0.6)];
  g.add(body, shell, head, e1, e2, ...arms);
  g.scale.setScalar(scale);
  addShadow(g, 1.3 * scale);
  return { group: g, parts: { body, head, legs: arms, shell }, height: 2.3 * scale };
}

export function animStone(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 8) : 0;
  p.legs[0].position.z = 0.6 + sw * 0.3;
  p.legs[1].position.z = 0.6 - sw * 0.3;
  p.body.rotation.y = Math.sin(t * 1.5) * 0.1;
  if (atk > 0) p.head.position.z = 1.0 + Math.sin(atk * Math.PI) * 0.5;
}

// ---------------- 巨人（红蓝 Buff） ----------------
export function makeGolem({ color = 0x5a6a8a, glow = 0x4aa8ff, scale = 1 }) {
  const g = new THREE.Group();
  const mat = lam(color);
  const gm = glowMat(glow, .8);
  const shadow = lam(new THREE.Color(color).multiplyScalar(.55));
  // Break up the old single-ball torso with a sloped chest, a visible neck,
  // layered stone plates and a more readable face silhouette.
  // Build a four-ring, eight-sided rock torso with changing radii.  It keeps
  // the low-poly facet language but gives the golem a shoulder-to-waist taper.
  const ringSpec=[[-.98,.56],[-.43,.66],[.30,.90],[.92,.74]];
  const verts=[],indices=[],sides=8;
  for(let r=0;r<ringSpec.length;r++){
    const [yy,rr]=ringSpec[r];
    for(let i=0;i<sides;i++){
      const a=(i/sides)*Math.PI*2+Math.PI/8;
      const jitter=1+.045*Math.sin(i*7.13+r*4.7);
      verts.push(Math.cos(a)*rr*jitter,yy,Math.sin(a)*rr*.72*jitter);
    }
  }
  for(let r=0;r<ringSpec.length-1;r++)for(let i=0;i<sides;i++){
    const a=r*sides+i,b=r*sides+(i+1)%sides,c=(r+1)*sides+i,d=(r+1)*sides+(i+1)%sides;
    // Reverse the side winding so the outward normals face away from the axis.
    indices.push(a,c,b,b,c,d);
  }
  const bottomCenter=verts.length/3;verts.push(0,ringSpec[0][0],0);
  const topCenter=verts.length/3;verts.push(0,ringSpec[ringSpec.length-1][0],0);
  for(let i=0;i<sides;i++){
    const next=(i+1)%sides;
    indices.push(bottomCenter,next,i);
    const top=(ringSpec.length-1)*sides;
    indices.push(topCenter,top+i,top+next);
  }
  const torsoGeometry=new THREE.BufferGeometry();
  torsoGeometry.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  torsoGeometry.setIndex(indices);torsoGeometry.computeVertexNormals();
  const body=mesh(torsoGeometry.toNonIndexed(),mat,0,2.05,0);
  const lowerRib = mesh(new THREE.DodecahedronGeometry(.61,0),shadow,0,1.42,.12);lowerRib.scale.set(1.08,.82,.88);
  const neck = mesh(new THREE.DodecahedronGeometry(.34,0),shadow,0,3.02,.02);neck.scale.set(1.02,.80,.90);
  const chestPlate = mesh(new THREE.DodecahedronGeometry(.56,0),mat,0,2.30,.60);chestPlate.scale.set(1.04,.98,.46);
  const core = mesh(new THREE.OctahedronGeometry(0.27, 1), gm, 0, 2.36, 0.99);core.scale.set(.92,1.05,.70);
  const head = mesh(new THREE.DodecahedronGeometry(.60, 1), mat, 0, 3.82, 0.12);head.scale.set(1.12,.96,.94);
  const jaw = mesh(new THREE.DodecahedronGeometry(.31,0),shadow,0,3.52,.42);jaw.scale.set(1.18,.58,.78);
  const browL = mesh(new THREE.DodecahedronGeometry(.16,0),shadow,-.22,3.94,.63);browL.scale.set(1.65,.48,.55);browL.rotation.z=-.18;
  const browR = mesh(new THREE.DodecahedronGeometry(.16,0),shadow,.22,3.94,.63);browR.scale.set(1.65,.48,.55);browR.rotation.z=.18;
  const socket1 = mesh(new THREE.SphereGeometry(0.13, 8, 6), shadow, -0.22, 3.79, 0.62);socket1.scale.set(1.15,.72,.48);
  const socket2 = mesh(new THREE.SphereGeometry(0.13, 8, 6), shadow, 0.22, 3.79, 0.62);socket2.scale.set(1.15,.72,.48);
  const e1 = mesh(new THREE.SphereGeometry(0.10, 10, 8), gm, -0.22, 3.79, 0.69);e1.scale.set(1.12,.76,.44);
  const e2 = mesh(new THREE.SphereGeometry(0.10, 10, 8), gm, 0.22, 3.79, 0.69);e2.scale.set(1.12,.76,.44);
  const arms=[],legs=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*1.12,2.92,.02);
    const shoulder=mesh(new THREE.IcosahedronGeometry(.52,1),mat,side*.08,-.04,0);shoulder.scale.set(1,.86,.95);
    const upper=mesh(new THREE.CapsuleGeometry(.34,.55,4,8),mat,side*.18,-.52,.02);upper.rotation.z=-side*.10;
    const forearm=mesh(new THREE.CapsuleGeometry(.40,.62,4,8),shadow,side*.28,-1.22,.12);forearm.rotation.z=-side*.09;
    const fist=mesh(new THREE.IcosahedronGeometry(.44,1),mat,side*.30,-1.78,.23);fist.scale.set(1,.84,1.04);
    arm.add(shoulder,upper,forearm,fist);arms.push(arm);g.add(arm);
    const leg=new THREE.Group();leg.position.set(side*.54,1.15,-.02);
    const thigh=mesh(new THREE.CapsuleGeometry(.36,.45,4,8),mat,side*.04,-.24,0);
    const shin=mesh(new THREE.CapsuleGeometry(.31,.48,4,8),shadow,side*.06,-.78,.03);
    const foot=mesh(new THREE.IcosahedronGeometry(.40,1),mat,side*.08,-1.16,.17);foot.scale.set(1,.62,1.24);
    leg.add(thigh,shin,foot);legs.push(leg);g.add(leg);
  }
  // Offset boulder pauldrons and dorsal crystal spines make the golem read
  // as a creature assembled from living rock rather than a smooth toy.
  for(const [x,y,z,s,sz] of [[-.98,3.12,-.20,-.34,.45],[.98,3.12,-.20,.34,.38]]){
    const plate=mesh(new THREE.IcosahedronGeometry(sz,0),shadow,x,y,z);plate.scale.set(1.22,.78,.80);plate.rotation.z=s;g.add(plate);
  }
  for(const [x,y,z,s] of [[-.53,3.37,-.62,-.24],[0,3.48,-.68,0],[.53,3.37,-.62,.24]]){
    const c=mesh(new THREE.OctahedronGeometry(.24,0),gm,x,y,z);c.scale.set(.68,1.55,.68);c.rotation.z=s;g.add(c);
  }
  g.add(body,lowerRib,neck,chestPlate,core,head,jaw,browL,browR,socket1,socket2,e1,e2);
  g.scale.setScalar(scale);
  addShadow(g, 1.9 * scale);
  return { group: g, parts: { body, head, arms, armL:arms[0],armR:arms[1],legs,legL:legs[0],legR:legs[1], core }, height: 4.4 * scale };
}

export function animGolem(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 7) : 0;
  p.legL.rotation.x = sw * 0.6;
  p.legR.rotation.x = -sw * 0.6;
  p.armL.rotation.x = -sw * 0.4;
  p.armR.rotation.x = sw * 0.4;
  p.body.position.y = 2.05 + (moving ? Math.abs(Math.sin(t * 7)) * 0.1 : Math.sin(t * 1.6) * 0.05);
  p.core.rotation.y = t * 1.2;
  if (atk > 0) {
    const a = Math.sin(atk * Math.PI);
    p.armL.rotation.x = -2.4 * a;
    p.armR.rotation.x = -2.4 * a;
  }
}

// ---------------- 河道蟹 ----------------
export function makeCrab({ color = 0x4a9ab0, accent = 0x9fe0e8, scale = 1 }) {
  const g = new THREE.Group();
  const mat = lam(color);
  const acc = lam(accent);
  const body = mesh(new THREE.SphereGeometry(0.8, 8, 6), mat, 0, 0.7, 0);
  body.scale.set(1.4, 0.55, 1.0);
  const e1 = mesh(new THREE.SphereGeometry(0.1, 6, 6), glowMat(0xffffff, 0.6), -0.25, 1.05, 0.6);
  const e2 = mesh(new THREE.SphereGeometry(0.1, 6, 6), glowMat(0xffffff, 0.6), 0.25, 1.05, 0.6);
  const claws = [];
  for (const s of [-1, 1]) {
    const claw = mesh(new THREE.BoxGeometry(0.5, 0.3, 0.75), acc, s * 1.15, 0.7, 0.75);
    claws.push(claw);
    g.add(claw);
  }
  const legs = [];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const l = mesh(new THREE.BoxGeometry(0.7, 0.12, 0.14), acc, s * 1.15, 0.35, -0.5 + k * 0.45);
    l.rotation.z = s * -0.5;
    legs.push(l);
    g.add(l);
  }
  g.add(body, e1, e2);
  g.scale.setScalar(scale);
  addShadow(g, 1.2 * scale);
  return { group: g, parts: { body, head: body, legs, claws }, height: 1.6 * scale };
}

export function animCrab(m, t, moving, atk = 0) {
  const p = m.parts;
  const sw = moving ? Math.sin(t * 16) : 0;
  p.legs.forEach((l, i) => {
    l.rotation.y = (i % 2 === 0 ? 1 : -1) * sw * 0.5;
  });
  p.claws.forEach((c, i) => {
    const strike = atk > 0 ? Math.sin(atk * Math.PI) : 0;
    c.position.y = 0.7 + Math.sin(t * 3 + i) * 0.08 + strike * 0.22;
    c.position.z = 0.75 + strike * 0.55;
    c.rotation.x = -strike * 0.48;
  });
  p.body.position.y = 0.7 + (moving ? Math.abs(Math.sin(t * 16)) * 0.05 : 0);
}

// ---------------- 纳什男爵 ----------------
export function makeBaron() {
  const g = new THREE.Group();
  const hide = lam(0x39204f), carapace = lam(0x542c70), plates = lam(0x8150a0);
  const belly = lam(0x9871a9), spikeMat = satin(0x392347), gm = glowMat(0xc066ff, 1.2);
  // A grounded, horizontal serpent body replaces the old vertical stack of
  // disconnected boulders. Overlapping soft forms keep the silhouette organic.
  const trunk = mesh(new THREE.CapsuleGeometry(1.22, 4.2, 5, 12), carapace, 0, 2.12, -0.55);
  trunk.rotation.x = Math.PI / 2; trunk.scale.set(1.05,.86,1);
  const underside = mesh(new THREE.CapsuleGeometry(.72, 3.6, 4, 10), belly, 0, 1.55, -.45);
  underside.rotation.x = Math.PI / 2; underside.scale.set(1,.58,1);
  const segs = [trunk, underside];
  const tailParts=[];
  for(let i=0;i<5;i++){
    const r=.94-i*.145, z=-2.45-i*.88, y=1.95-i*.12;
    const segment=mesh(new THREE.SphereGeometry(r,10,8),i%2?plates:carapace,0,y,z);
    segment.scale.set(1,.72,1.28);tailParts.push(segment);g.add(segment);
  }
  const tailTip=mesh(new THREE.ConeGeometry(.42,1.75,7),spikeMat,0,1.32,-7.2);
  tailTip.rotation.x=-Math.PI/2;g.add(tailTip);
  // Overlapping dorsal armor plates and curved hooked spines.
  const dorsal=[];
  for(let i=0;i<8;i++){
    const z=1.55-i*.82, y=2.83-(i>3?(i-3)*.08:0), s=1-i*.055;
    const plate=mesh(new THREE.DodecahedronGeometry(.63*s,0),i%2?plates:carapace,0,y,z);
    plate.scale.set(.88,.42,1.18);dorsal.push(plate);g.add(plate);
    const spike=mesh(new THREE.ConeGeometry(.24*s,.92*(1-i*.045),6),spikeMat,0,y+.48,z-.08);
    spike.rotation.x=-.22;g.add(spike);
  }
  const makeHead=(x,y,z,sz)=>{
    const h=new THREE.Group();h.position.set(x,y,z);h.scale.setScalar(sz);
    const skull=mesh(new THREE.DodecahedronGeometry(.92,1),carapace,0,0,0);
    skull.scale.set(1.02,.82,1.05);
    const muzzle=mesh(new THREE.CapsuleGeometry(.43,.92,4,9),plates,0,-.24,.68);muzzle.rotation.x=Math.PI/2;
    const jaw=mesh(new THREE.CapsuleGeometry(.34,.86,3,8),hide,0,-.70,.70);jaw.rotation.x=Math.PI/2;
    const jawGlow=mesh(new THREE.CapsuleGeometry(.08,.56,2,6),gm,0,-.79,1.12);jawGlow.rotation.x=Math.PI/2;
    const eyes=[];
    for(const side of [-1,1]){
      const brow=mesh(new THREE.DodecahedronGeometry(.25,0),hide,side*.48,.34,.55);brow.scale.set(1.3,.55,.6);brow.rotation.z=-side*.20;
      const eye=mesh(new THREE.SphereGeometry(.13,9,7),glowMat(0x7dff6a,1.6),side*.46,.18,.73);eye.scale.set(1,.72,.65);eyes.push(eye);
      const horn=mesh(new THREE.ConeGeometry(.23,.98,6),gm,side*.62,.78,-.12);horn.rotation.z=-side*.32;horn.rotation.x=-.18;
      h.add(brow,eye,horn);
    }
    h.add(skull,muzzle,jaw,jawGlow);g.add(h);return {group:h,jaw,eyes};
  };
  const main=makeHead(0,3.12,3.05,1.08);
  const extra=[makeHead(-2.2,2.58,1.85,.69),makeHead(2.2,2.58,1.85,.69)];
  // Forelimbs anchor the low, heavy body to the ground.
  const legs=[];
  for(const side of [-1,1]){
    const leg=new THREE.Group();leg.position.set(side*1.48,1.55,1.28);
    const upper=mesh(new THREE.CapsuleGeometry(.38,.72,4,8),carapace,side*.12,-.22,0);upper.rotation.z=-side*.22;
    const lower=mesh(new THREE.CapsuleGeometry(.28,.66,4,8),hide,side*.30,-.86,.10);
    const claw=mesh(new THREE.DodecahedronGeometry(.38,0),plates,side*.32,-1.25,.40);claw.scale.set(1,.48,1.28);
    leg.add(upper,lower,claw);legs.push(leg);g.add(leg);
  }
  g.add(trunk,underside);
  addShadow(g,4.6);
  return { group:g, parts:{segs,head:main.group,jaw:main.jaw,extra:extra.map(x=>x.group),heads:[main,...extra],tailParts,dorsal,legs}, height:6.2 };
}

export function animBaron(m, t, atk = 0) {
  const p = m.parts;
  p.segs.forEach((s, i) => {
    s.rotation.y = Math.sin(t * 0.9 + i * 0.5) * 0.08;
    s.rotation.x = (i===0?Math.PI/2:Math.PI/2) + Math.sin(t * 0.7 + i * 0.4) * 0.025;
  });
  p.jaw.rotation.x = Math.PI / 2 + 0.15 + Math.sin(t * 1.5) * 0.08 + (atk > 0 ? Math.sin(atk * Math.PI) * 0.5 : 0);
  p.extra.forEach((h, i) => {
    h.position.y = 2.58 + Math.sin(t * 1.3 + i * 2) * 0.12;
    h.rotation.y = (i === 0 ? 1 : -1) * Math.sin(t * 0.8) * 0.4;
  });
}

// ---------------- 元素亚龙 ----------------
export function makeDragon() {
  const g = new THREE.Group();
  const mat = lam(0x87432f), shadow = lam(0x4a2928), belly = lam(0xd49a57);
  const gm = glowMat(0xff713c, 1.15), eyeMat = glowMat(0xffe48a, 1.7);
  // Continuous loft from tail root through chest and up the neck avoids the
  // old stacked-orb silhouette. Radii widen at the ribs and taper into throat.
  const bodyRings=[[-2.85,-.16,.30,.32],[-2.22,-.12,.68,.60],[-1.42,-.04,1.02,.90],[-.48,.10,1.22,1.02],[.38,.26,1.08,.92],[1.12,.58,.72,.78],[1.82,1.03,.52,.65],[2.42,1.52,.42,.52],[2.76,1.72,.36,.43]];
  const bodyVerts=[],bodyIndices=[],bodySides=12;
  for(let r=0;r<bodyRings.length;r++){
    const [z,cy,rx,ry]=bodyRings[r];
    for(let i=0;i<bodySides;i++){
      const a=(i/bodySides)*Math.PI*2;
      const jitter=1+.025*Math.sin(i*5.1+r*3.7);
      bodyVerts.push(Math.cos(a)*rx*jitter,cy+Math.sin(a)*ry*jitter,z);
    }
  }
  for(let r=0;r<bodyRings.length-1;r++)for(let i=0;i<bodySides;i++){
    const a=r*bodySides+i,b=r*bodySides+(i+1)%bodySides,c=(r+1)*bodySides+i,d=(r+1)*bodySides+(i+1)%bodySides;
    bodyIndices.push(a,b,c,b,d,c);
  }
  const tailRoot=bodyVerts.length/3;bodyVerts.push(0,bodyRings[0][1],bodyRings[0][0]);
  const neckEnd=bodyVerts.length/3;bodyVerts.push(0,bodyRings.at(-1)[1],bodyRings.at(-1)[0]);
  for(let i=0;i<bodySides;i++){
    const next=(i+1)%bodySides, last=(bodyRings.length-1)*bodySides;
    bodyIndices.push(tailRoot,next,i,neckEnd,last+i,last+next);
  }
  const bodyGeo=new THREE.BufferGeometry();
  bodyGeo.setAttribute('position',new THREE.Float32BufferAttribute(bodyVerts,3));
  bodyGeo.setIndex(bodyIndices);bodyGeo.computeVertexNormals();
  const body=mesh(bodyGeo.toNonIndexed(),mat,0,2.55,0);
  // Low overlapping belly scutes follow the new continuous body volume.
  const plates=[];
  const bellyScutes=[[1.02,2.50],[.34,2.04],[-.38,1.83],[-1.10,1.80],[-1.82,1.91],[-2.42,2.02]];
  for(let i=0;i<bellyScutes.length;i++){
    const [z,y]=bellyScutes[i];
    const plate=mesh(new THREE.DodecahedronGeometry(.56-i*.035,0),belly,0,y,z);
    plate.scale.set(.92,.28,.53);plates.push(plate);g.add(plate);
  }
  const head = new THREE.Group();head.position.set(0,4.72,3.48);
  const skull=mesh(new THREE.SphereGeometry(.68,12,9),mat,0,.08,.12);skull.scale.set(1.02,.78,1.18);
  const muzzle=mesh(new THREE.CapsuleGeometry(.30,.76,3,8),mat,0,-.17,.78);muzzle.rotation.x=Math.PI/2;
  const jaw=mesh(new THREE.CapsuleGeometry(.23,.68,3,8),belly,0,-.43,.72);jaw.rotation.x=Math.PI/2;
  const nostrils=[];
  for(const s of [-1,1]){
    const eyeSocket=mesh(new THREE.SphereGeometry(.19,9,7),shadow,s*.40,.30,.54);
    const eye=mesh(new THREE.SphereGeometry(.105,10,8),eyeMat,s*.42,.31,.68);eye.scale.set(1,.72,.8);
    const brow=mesh(new THREE.CapsuleGeometry(.10,.34,2,6),shadow,s*.40,.52,.54);brow.rotation.z=s*-.3;
    const horn=mesh(new THREE.ConeGeometry(.16,.72,7),gm,s*.45,.86,-.03);horn.rotation.z=-s*.25;horn.rotation.x=-.18;
    const nose=mesh(new THREE.SphereGeometry(.095,7,5),shadow,s*.18,-.04,1.14);nose.scale.set(1,.6,.7);nostrils.push(nose);
    head.add(eyeSocket,eye,brow,horn,nose);
  }
  head.add(skull,muzzle,jaw);
  head.scale.setScalar(.86);
  const wingMat=new THREE.MeshStandardMaterial({color:0xc77948,roughness:.84,side:THREE.DoubleSide,flatShading:true});
  const wingDark=new THREE.MeshStandardMaterial({color:0x593333,roughness:.9,side:THREE.DoubleSide});
  const wingShape=new THREE.Shape();
  wingShape.moveTo(0,0);wingShape.quadraticCurveTo(.52,.86,1.02,1.02);
  wingShape.quadraticCurveTo(2.08,1.72,4.0,1.35);wingShape.quadraticCurveTo(4.40,1.28,4.12,.72);
  wingShape.quadraticCurveTo(3.88,.38,3.53,.12);wingShape.quadraticCurveTo(3.35,-.05,3.42,-.42);
  wingShape.lineTo(3.48,-.78);wingShape.quadraticCurveTo(3.15,-.52,2.86,-.24);
  wingShape.quadraticCurveTo(2.58,-.02,2.50,-.42);wingShape.lineTo(2.25,-1.28);
  wingShape.quadraticCurveTo(2.06,-.84,1.88,-.51);wingShape.quadraticCurveTo(1.70,-.20,1.42,-.53);
  wingShape.lineTo(.98,-.92);wingShape.quadraticCurveTo(.94,-.40,.65,-.34);
  wingShape.quadraticCurveTo(.35,-.28,.15,-.72);wingShape.quadraticCurveTo(.22,-.20,0,0);
  const wingGeo=new THREE.ShapeGeometry(wingShape,8);
  const wings=[];
  for(const s of [-1,1]){
    const w=new THREE.Group();w.position.set(s*.78,3.36,-.12);w.rotation.z=s<0?Math.PI-.42:.42;
    const membrane=new THREE.Mesh(wingGeo,wingMat);membrane.material=wingMat.clone();membrane.material.color.setHex(s<0?0xb96943:0xc77948);membrane.castShadow=false;membrane.receiveShadow=false;w.add(membrane);
    const rib=(a,b,r=.055)=>{const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),d=vb.clone().sub(va),bone=new THREE.Mesh(new THREE.CylinderGeometry(r*.65,r,d.length(),7),satin(0x9b5a42));bone.position.copy(va).add(vb).multiplyScalar(.5);bone.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());bone.castShadow=false;w.add(bone);};
    rib([0,0,0],[4.0,1.35,0],.075);rib([.1,-.05,.015],[3.42,-.72,.015]);rib([.06,-.02,.02],[2.08,-1.45,.02]);rib([.02,0,.025],[1.48,-.43,.025],.05);
    const shoulder=mesh(new THREE.SphereGeometry(.25,9,7),shadow,0,0,0);w.add(shoulder);wings.push(w);g.add(w);
  }
  // Swept tail with overlapping armor rings and a recognizable ember blade.
  const tail=new THREE.Group();tail.position.set(0,2.5,-1.45);
  const tailPieces=[];
  for(let i=0;i<5;i++){
    const r=.57-i*.085,seg=mesh(new THREE.CapsuleGeometry(r,.60,3,8),i%2?shadow:mat,0,-i*.05,-.5-i*.72);
    seg.rotation.x=Math.PI/2;seg.scale.y=1.2;tail.add(seg);tailPieces.push(seg);
    const ridge=mesh(new THREE.ConeGeometry(.17-i*.018,.52-i*.045,6),gm,0,r*.68,-.46-i*.72);ridge.rotation.x=-.28;tail.add(ridge);
  }
  const tailTip=mesh(new THREE.OctahedronGeometry(.43,0),gm,0,0,-4.25);tailTip.scale.set(.72,.8,1.55);tail.add(tailTip);
  const legs=[];
  for(const [x,z] of [[-.82,1.15],[.82,1.15],[-.78,-1.18],[.78,-1.18]]){
    const leg=new THREE.Group();leg.position.set(x,1.48,z);
    const thigh=mesh(new THREE.CapsuleGeometry(.3,.72,4,8),mat,0,-.22,0);thigh.rotation.x=z>0?-.12:.12;
    const shin=mesh(new THREE.CapsuleGeometry(.19,.62,3,7),shadow,0,-.80,.09);shin.rotation.x=-.1;
    const foot=mesh(new THREE.SphereGeometry(.32,8,6),mat,0,-1.18,.34);foot.scale.set(1,.55,1.35);
    const claws=[];for(const s of [-1,0,1]){const claw=mesh(new THREE.ConeGeometry(.07,.31,5),belly,s*.18,-1.23,.62);claw.rotation.x=-Math.PI/2;claws.push(claw);}
    leg.add(thigh,shin,foot,...claws);legs.push(leg);g.add(leg);
  }
  const spine=[];
  for(let i=0;i<8;i++){
    const z=1.3-i*.48,h=.65+(i<3?.22:0);
    const s=mesh(new THREE.ConeGeometry(.18,h,6),i%2?gm:shadow,0,3.45-i*.075,z);s.rotation.x=-.12;spine.push(s);g.add(s);
  }
  g.add(body,head,tail);
  addShadow(g,3.4);
  return { group:g,parts:{body,head,jaw,wingL:wings[0],wingR:wings[1],wings,tail,legs,plates,spine},height:8 };
}

export function animDragon(m, t, moving, atk = 0) {
  const p = m.parts;
  const flap = Math.sin(t * 3.2);
  p.wingL.rotation.z = Math.PI - 0.35 + flap * 0.35;
  p.wingR.rotation.z = 0.35 - flap * 0.35;
  p.tail.rotation.y = Math.sin(t * 1.4) * 0.3;
  p.head.position.y = 4.72 + Math.sin(t * 1.7) * 0.12;
  p.jaw.rotation.x = Math.PI/2 + 0.1 + (atk > 0 ? Math.sin(atk * Math.PI) * 0.6 : 0);
  p.body.position.y = 2.55 + Math.sin(t * 3.2) * 0.12;
  p.legs.forEach((leg,i)=>{leg.rotation.x=moving?Math.sin(t*5+(i%2)*Math.PI)*0.22:Math.sin(t*1.4+i)*0.025;});
}

// ---------------- 防御塔 ----------------
export function makeTurret() {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({color:0x172b42,roughness:.24,metalness:.82,flatShading:true});
  const dark = new THREE.MeshStandardMaterial({color:0x081421,roughness:.3,metalness:.9,flatShading:true});
  const alloy = forged(0x607d9b), cyan=glowMat(0x55eaff,1.8), faction=glowMat(0x49ddff,2.1), prismMat=new THREE.MeshPhysicalMaterial({color:0xb8f7ff,emissive:0x247dba,emissiveIntensity:1.3,metalness:.12,roughness:.08,transmission:.5,thickness:.7,ior:1.45,transparent:true,opacity:.86,flatShading:true});
  const base=mesh(new THREE.CylinderGeometry(2.45,2.9,.7,8),dark,0,.35,0);
  const foot=mesh(new THREE.CylinderGeometry(1.9,2.25,.48,8),shell,0,.86,0);
  const foundationRing=mesh(new THREE.TorusGeometry(2.25,.11,8,48),cyan,0,1.05,0);foundationRing.rotation.x=Math.PI/2;
  const pylons=[];
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3,rad=1.58;
    const pylon=mesh(new THREE.BoxGeometry(.42,5.5,.52),i%2?alloy:shell,Math.cos(a)*rad,3.9,Math.sin(a)*rad);pylon.rotation.y=-a;
    const strip=mesh(new THREE.BoxGeometry(.055,4.3,.035),faction,Math.cos(a)*1.88,3.95,Math.sin(a)*1.88);strip.rotation.y=-a;
    const cap=mesh(new THREE.OctahedronGeometry(.3,0),cyan,Math.cos(a)*rad,6.78,Math.sin(a)*rad);cap.scale.y=1.8;
    pylons.push({pylon,strip,cap});g.add(pylon,strip,cap);
  }
  const beamShell=mesh(new THREE.CylinderGeometry(.88,.98,5.5,6),shell,0,4.35,0);
  const innerLens=mesh(new THREE.CylinderGeometry(.24,.46,4.2,8),faction,0,4.5,0);
  const beltA=mesh(new THREE.TorusGeometry(1.52,.105,8,40),alloy,0,2.05,0);beltA.rotation.x=Math.PI/2;
  const beltB=mesh(new THREE.TorusGeometry(1.5,.075,8,40),cyan,0,5.95,0);beltB.rotation.x=Math.PI/2;
  const emitter= new THREE.Group(); emitter.position.y=7.35;
  const emitterBase=mesh(new THREE.CylinderGeometry(1.15,.74,.55,8),dark,0,0,0);
  const aperture=mesh(new THREE.TorusGeometry(.8,.11,8,36),cyan,0,.35,0);aperture.rotation.x=Math.PI/2;
  const core=mesh(new THREE.OctahedronGeometry(.82,0),prismMat,0,1.22,0);core.scale.set(.78,1.75,.78);
  const prism=mesh(new THREE.OctahedronGeometry(.4,0),faction,0,2.58,0);prism.scale.y=1.8;
  const ring=new THREE.Group();ring.position.y=1.22;
  const ringH=mesh(new THREE.TorusGeometry(1.28,.055,8,48),cyan);ringH.rotation.x=Math.PI/2;
  const ringV=mesh(new THREE.TorusGeometry(.94,.045,8,40),faction);ringV.rotation.y=Math.PI/2;
  ring.add(ringH,ringV);emitter.add(emitterBase,aperture,core,prism,ring);g.add(base,foot,foundationRing,beamShell,innerLens,beltA,beltB,emitter);
  const lightColumn=mesh(new THREE.CylinderGeometry(.18,.42,8,8,1,true),glowMat(0x67f1ff,.62),0,4.15,0);lightColumn.material.transparent=true;lightColumn.material.opacity=.36;lightColumn.material.depthWrite=false;g.add(lightColumn);
  addShadow(g, 3.2);
  return { group:g,parts:{crystal:core,ring,emitter,prism,aperture,lightColumn,pylons,factionGlow:[cyan,faction,prismMat],turretTime:0},height:11.5 };
}

// Tibbers is a single readable cyber-bear silhouette: broad shoulders, plated
// forearms, hot seams and a floating ember crown, rather than a generic mob.
export function makeTibbers(scale=1){
  const g=new THREE.Group(),fur=lam(0x4a2828),armor=forged(0x202b39),brass=forged(0xb76635),fire=glowMat(0xff762e,2.2),eye=glowMat(0xffd36b,2.8);
  const body=mesh(new THREE.CapsuleGeometry(.9,.95,5,10),fur,0,1.6,0);body.scale.set(1.06,1,.78);
  const chest=mesh(new THREE.SphereGeometry(.78,10,8),lam(0x9a4730),0,1.62,.48);chest.scale.set(1,.85,.54);
  const head=new THREE.Group();head.position.set(0,2.85,.14);
  const skull=mesh(new THREE.SphereGeometry(.68,10,8),fur,0,0,0);skull.scale.set(1,.92,.88);
  const muzzle=mesh(new THREE.SphereGeometry(.38,9,7),brass,0,-.19,.48);muzzle.scale.set(1,.65,.8);
  const eyes=[];
  for(const side of [-1,1]){const e=mesh(new THREE.SphereGeometry(.105,8,6),eye,side*.28,.08,.58);eyes.push(e);const ear=mesh(new THREE.ConeGeometry(.25,.56,5),armor,side*.52,.52,-.02);ear.rotation.z=-side*.42;head.add(ear);}
  head.add(skull,muzzle);g.add(body,chest,head);
  const arms=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*.92,2.05,.02);arm.rotation.z=-side*.16;
    const shoulder=mesh(new THREE.SphereGeometry(.58,9,7),armor,0,0,0);shoulder.scale.set(1,.82,.82);
    const plate=mesh(new THREE.BoxGeometry(.72,.2,.78),brass,side*.05,.32,.02);plate.rotation.z=-side*.16;
    const fore=mesh(new THREE.CapsuleGeometry(.36,.72,4,8),fur,side*.12,-.52,.1);fore.rotation.z=side*.2;
    const fist=mesh(new THREE.SphereGeometry(.4,9,7),armor,side*.18,-.98,.34);fist.scale.set(1,.78,1.12);
    const claws=[];for(let i=0;i<3;i++){const c=mesh(new THREE.ConeGeometry(.09,.38,5),fire,side*.18+(i-1)*.18,-1.27,.58);c.rotation.x=Math.PI/2;claws.push(c);}
    arm.add(shoulder,plate,fore,fist,...claws);g.add(arm);arms.push(arm);
  }
  const crown=new THREE.Group();crown.position.set(0,3.74,0);
  const core=mesh(new THREE.OctahedronGeometry(.32,0),fire,0,0,0);core.scale.y=1.6;
  const halo=mesh(new THREE.TorusGeometry(.52,.055,7,24),eye,0,-.12,0);halo.rotation.x=Math.PI/2;
  crown.add(core,halo);g.add(crown);
  for(let i=0;i<5;i++){const spike=mesh(new THREE.ConeGeometry(.12,.55,5),fire,Math.cos(i*1.25)*.58,2.55,Math.sin(i*1.25)*.38);spike.rotation.z=Math.cos(i*1.25)*.35;g.add(spike);}
  g.scale.setScalar(scale);addShadow(g,1.8*scale);
  return {group:g,parts:{body,head,arms,crown,core,halo,eyes},height:4.2*scale};
}
export function animTibbers(m,t,moving,atk=0){
  const p=m.parts,step=moving?Math.sin(t*7):Math.sin(t*1.5)*.03,strike=atk>0?Math.sin(atk*Math.PI):0;
  p.body.position.y=1.6+Math.abs(step)*.07;p.head.rotation.x=Math.sin(t*1.8)*.035-strike*.12;
  p.arms[0].rotation.x=step*.18-strike*.7;p.arms[1].rotation.x=-step*.18+strike*.7;
  p.crown.rotation.y=t*1.3;p.core.rotation.y=-t*2;p.halo.rotation.z=t*1.5;
  p.eyes.forEach(e=>e.material.emissiveIntensity=2.3+Math.sin(t*5)*.6);
}

export function setTurretFaction(model, team = 'red') {
  const color = team === 'blue' ? 0x55d7ff : 0xff6176;
  for (const material of model?.parts?.factionGlow || []) {
    material.color.setHex(color);
    material.emissive.setHex(color);
    material.emissiveIntensity = team === 'blue' ? 1.25 : 1.45;
  }
}

export function animTurret(m, t, active) {
  const p=m.parts;p.turretTime=t;
  p.crystal.rotation.y=t*(active?1.8:.55);p.crystal.position.y=8.57+Math.sin(t*2.1)*.14;
  p.prism.rotation.y=-t*(active?1.2:.3);p.ring.rotation.y=t*(active?1.1:.28);p.ring.rotation.x=Math.sin(t*.8)*.12;
  p.aperture.material.emissiveIntensity=active?2.7:1.65;
  p.lightColumn.material.opacity=active?.56:.3;
  for(const {cap} of p.pylons){cap.rotation.y+=active?.06:.018;cap.material.emissiveIntensity=active?2.8:1.3;}
}

// ---------------- 容器 ----------------
export function makeContainer({ color = 0x8a6a3c, glow = 0x9aa4b2, size = 1 }) {
  const g = new THREE.Group();
  const body = mesh(new THREE.BoxGeometry(1.7, 0.9, 1.1), lam(color), 0, 0.45, 0);
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.9, -0.55);
  const lid = mesh(new THREE.BoxGeometry(1.76, 0.22, 1.16), lam(new THREE.Color(color).multiplyScalar(0.8)), 0, 0.11, 0.55);
  lidPivot.add(lid);
  const gm = glowMat(glow, 1.2);
  const strip = mesh(new THREE.BoxGeometry(1.72, 0.12, 0.05), gm, 0, 0.6, 0.56);
  const lock = mesh(new THREE.BoxGeometry(0.26, 0.3, 0.1), gm, 0, 0.72, 0.6);
  const beacon = mesh(new THREE.OctahedronGeometry(0.28, 0), gm, 0, 1.9, 0);
  const band1 = mesh(new THREE.BoxGeometry(0.14, 0.94, 1.14), lam(0x2a2a2a), -0.55, 0.45, 0);
  const band2 = mesh(new THREE.BoxGeometry(0.14, 0.94, 1.14), lam(0x2a2a2a), 0.55, 0.45, 0);
  g.add(body, lidPivot, strip, lock, beacon, band1, band2);
  g.scale.setScalar(size);
  addShadow(g, 1.2 * size);
  return { group: g, parts: { lidPivot, strip, lock, beacon, glowMat: gm } };
}

export function makeAirdropPod({ color = 0x704722, glow = 0xffbd54, size = 1 }) {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color, metalness: .72, roughness: .3 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x242d3d, metalness: .82, roughness: .25 });
  const gm = glowMat(glow, 1.7);
  const body = mesh(new THREE.CylinderGeometry(.92, 1.08, 1.38, 8), shell, 0, .72, 0);
  const foot = mesh(new THREE.CylinderGeometry(1.12, 1.02, .2, 8), trim, 0, .12, 0);
  const lidPivot = new THREE.Group(); lidPivot.position.set(0, 1.35, -.68);
  const lid = mesh(new THREE.BoxGeometry(1.9, .22, 1.38), shell, 0, .1, .68); lidPivot.add(lid);
  const strip = mesh(new THREE.BoxGeometry(1.5, .11, .06), gm, 0, .82, .83);
  const lock = mesh(new THREE.OctahedronGeometry(.19, 1), gm, 0, .68, .9);
  const beacon = mesh(new THREE.OctahedronGeometry(.27, 1), gm, 0, 2.12, 0);
  const fins = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const fin = mesh(new THREE.BoxGeometry(.24, 1.15, .76), trim, Math.cos(a) * 1.02, .52, Math.sin(a) * 1.02);
    fin.rotation.y = -a; fins.push(fin);
    const band = mesh(new THREE.BoxGeometry(.27, .09, .79), gm, Math.cos(a) * 1.02, .62, Math.sin(a) * 1.02);
    band.rotation.y = -a; g.add(band);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, .07, 8, 32), gm);
  ring.rotation.x = Math.PI / 2; ring.position.y = .28;
  g.add(body, foot, lidPivot, strip, lock, beacon, ring, ...fins);
  g.scale.setScalar(size);
  addShadow(g, 1.55 * size);
  return { group: g, parts: { lidPivot, strip, lock, beacon, glowMat: gm, ring } };
}

// ---------------- 蘑菇 / 侦查守卫 ----------------
export function makeMushroom() {
  const g = new THREE.Group();
  const stem = mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.45, 6), lam(0xf0e6d0), 0, 0.22, 0);
  const cap = mesh(new THREE.SphereGeometry(0.5, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), lam(0xd94a4a), 0, 0.42, 0);
  const dotMat = lam(0xffffff);
  for (const [x, y, z] of [[0.2, 0.72, 0.15], [-0.22, 0.7, -0.1], [0.02, 0.86, -0.2], [-0.05, 0.8, 0.28]]) {
    g.add(mesh(new THREE.SphereGeometry(0.07, 5, 5), dotMat, x, y, z));
  }
  g.add(stem, cap);
  return { group: g };
}

export function makeWard() {
  const g = new THREE.Group();
  const pole = mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.5, 6), lam(0x8a6a3c), 0, 0.75, 0);
  const eye = mesh(new THREE.OctahedronGeometry(0.35, 0), glowMat(0xffe27a, 1.4), 0, 1.8, 0);
  const ring = mesh(new THREE.RingGeometry(0.9, 1.05, 24), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  g.add(pole, eye, ring);
  return { group: g, parts: { eye, ring } };
}

// ---------------- 通用选择 ----------------
export function makeEnemyModel(model, scale = 1, variant = '') {
  switch (model) {
    case 'wolf':
      return makeBeast({ color: variant==='wolf_alpha'?0x34343f:0x5a5a6e, accent: variant==='wolf_alpha'?0xb44c42:0x8a8aa0, scale, kind:variant==='wolf_alpha'?'alpha':'wolf' });
    case 'bird':
      return makeBird({ scale });
    case 'frog':
      return makeFrog({ scale });
    case 'stone':
      return makeStone({ scale });
    case 'golemBlue':
      return makeGolem({ color: 0x4a5a7a, glow: 0x4aa8ff, scale });
    case 'golemRed':
      return makeGolem({ color: 0x7a4a3a, glow: 0xff5a2a, scale });
    case 'crab':
      return makeCrab({ scale });
    case 'baron':
      return makeBaron();
    case 'dragon':
      return makeDragon();
    case 'turret':
      return makeTurret();
    case 'tibbers':
      return makeTibbers(scale);
    case 'voidArcher':
      return makeHumanoid({ color: 0x3a1a5a, accent: 0x7a3ac0, skin: 0x8a6ab0, weapon: 'bow', scale, dark: true, glow: 0xff4c8a });
    case 'voidMage':
      return makeHumanoid({ color: 0x2a1a4a, accent: 0x9a3a8a, skin: 0x9a7ab8, weapon: 'staff', scale, dark: true, glow: 0xff4c8a, cape: 0x1a0a2a });
    case 'voidAssassin':
      return makeHumanoid({ color: 0x1a1a2a, accent: 0x6a2aa0, skin: 0x7a6a9a, weapon: 'blade', scale, dark: true, glow: 0xb44cff });
    case 'voidKnight':
      return makeHumanoid({ color: 0x3a2a4a, accent: 0x8a6a3a, skin: 0x6a5a7a, weapon: 'scythe', scale, dark: true, glow: 0x7dff6a, cape: 0x2a1a3a });
    case 'minion':
      return makeHumanoid({ color: 0x4a2a6a, accent: 0x8a5ac0, skin: 0x7a5a9a, weapon: 'blade', scale, glow: 0xb44cff });
    default:
      return makeBeast({ color: 0x6a6a6a, scale });
  }
}

let skeletonMinionPromise=null;
export async function upgradeEnemyVisual(enemy){
  if(!enemy||enemy.removed||enemy.def.model!=='minion'||enemy.model?.external)return false;
  skeletonMinionPromise ||= heroAssetLoader.loadAsync('/assets/kaykit-skeletons/Skeleton_Minion-web.glb');
  const gltf=await skeletonMinionPromise;
  if(enemy.removed)return false;
  const teamCloak=enemy.side==='blue'?0x235f9d:enemy.side==='red'?0x8e3449:0x6a4f91;
  const teamGlow=enemy.side==='blue'?0x91eaff:enemy.side==='red'?0xff9a72:0x91eaff;
  const root=cloneSkinned(gltf.scene),box=new THREE.Box3();
  root.traverse(o=>{if(!o.isMesh)return;o.castShadow=true;o.receiveShadow=true;if(o.material){const recolor=m=>{const mat=m.clone();if(o.name.includes('Cloak'))mat.color.setHex(teamCloak);else if(o.name.includes('Eyes')){mat.color.setHex(teamGlow);mat.emissive?.setHex(teamGlow);if(mat.emissiveIntensity!==undefined)mat.emissiveIntensity=.75;}else mat.color.multiply(new THREE.Color(0xe2ddff));return mat;};o.material=Array.isArray(o.material)?o.material.map(recolor):recolor(o.material);}});
  root.updateMatrixWorld(true);box.setFromObject(root);
  const height=Math.max(.01,box.max.y-box.min.y),target=enemy.height||1.85,scale=target/height;
  root.scale.setScalar(scale);root.position.y=-box.min.y*scale;
  const group=enemy.group;
  for(const child of [...group.children])if(!child.userData.fake){group.remove(child);child.traverse(o=>{o.geometry?.dispose();for(const m of(Array.isArray(o.material)?o.material:o.material?[o.material]:[]))m.dispose?.();});}
  group.add(root);
  const mixer=new THREE.AnimationMixer(root),actions={};
  for(const [key,name] of Object.entries({idle:'Idle',walk:'Running_A',attack:'1H_Melee_Attack_Chop',death:'Death_A'})){const clip=gltf.animations.find(a=>a.name===name);if(clip)actions[key]=mixer.clipAction(clip);}
  actions.idle?.play();
  enemy.model={group,parts:{},height:target,external:{root,mixer,actions,current:actions.idle,currentName:'idle',lastAttack:0}};
  enemy.height=target;
  return true;
}

// ---------------- 虚空电脑英雄 / 野怪：接入带攻击动画的骨骼模型 ----------------
// 用户反馈"野怪和电脑玩家的建模没有生成、普攻没有任何动作"。
// 根因：虚空英雄原本是程序化拼装人形（armR 整条旋转），且 animEnemy 走的是
// animHumanoid，攻击峰值只持续一两帧，加上没有武器动画，看起来像站着不动。
// 这里用 KayKit 骨骼角色替换外观，攻击/施法用真实片段。
const VOID_ASSET_BY_MODEL = {
  voidArcher: { file: 'Rogue_Hooded', tint: 0x8a6ad0, glow: 0xb44cff },
  voidMage: { file: 'Mage', tint: 0x9a5ad0, glow: 0xff4c8a },
  voidAssassin: { file: 'Rogue', tint: 0x7a5ad0, glow: 0xb44cff },
  voidKnight: { file: 'Barbarian', tint: 0x8a6ad0, glow: 0x7dff6a },
  minion: { file: 'Skeleton_Minion', dir: 'kaykit-skeletons', tint: 0x92a6ff, glow: 0x6ae0ff },
};
const _voidAssets = new Map();
function loadVoidAsset(key) {
  const spec = VOID_ASSET_BY_MODEL[key];
  if (!spec) return null;
  if (!_voidAssets.has(key)) {
    const path = spec.dir === 'kaykit-skeletons'
      ? `/assets/kaykit-skeletons/${spec.file}-web.glb`
      : `/assets/kaykit-adventurers/${spec.file}-web.glb`;
    _voidAssets.set(key, heroAssetLoader.loadAsync(path).catch((err) => {
      console.warn(`[enemy] 骨骼模型加载失败，保留程序化模型：${key}`, err);
      return null;
    }));
  }
  return _voidAssets.get(key);
}

export async function upgradeEnemyCharacter(enemy) {
  if (!enemy || enemy.removed || enemy.model?.external) return false;
  // Computer-controlled champions use the exact same authored champion model
  // and identity attachments as a human player. Keep the enemy's live position
  // while swapping out its generic fallback mesh.
  const championId=enemy.def?.champion;
  if(championId){
    const championModel=makeChampionModel(championId);
    const loaded=await upgradeChampionModel(championModel,championId);
    if(!loaded||enemy.removed||!enemy.group)return false;
    if(championModel.parts.ring?.material){
      championModel.parts.ring.material.color.setHex(0xff4c8a);
      championModel.parts.ring.material.opacity=.82;
    }
    const oldGroup=enemy.group,oldPosition=oldGroup.position.clone(),oldYaw=oldGroup.rotation.y,oldScale=oldGroup.scale.clone();
    enemy.raid.scene.remove(oldGroup);
    oldGroup.traverse(o=>{o.geometry?.dispose?.();for(const m of(Array.isArray(o.material)?o.material:o.material?[o.material]:[]))m.dispose?.();});
    championModel.group.position.copy(oldPosition);championModel.group.rotation.y=oldYaw;championModel.group.scale.multiply(oldScale);
    enemy.raid.scene.add(championModel.group);
    const ext=championModel.external;
    const profile=basicAttackProfiles[championId]||basicAttackProfiles.ezreal;
    ext.swingActions=Object.fromEntries(profile.map(name=>[name,ext.castActions?.[name]]).filter(([,action])=>action));
    ext.enemy=true;ext.champion=true;ext.lastAttack=0;ext.seq=0;
    enemy.model=championModel;enemy.group=championModel.group;enemy.height=championModel.height*Math.max(Math.abs(oldScale.x),Math.abs(oldScale.y),Math.abs(oldScale.z));
    return true;
  }
  const key = enemy.def?.model;
  const spec = VOID_ASSET_BY_MODEL[key];
  if (!spec) return false;
  const gltf = await loadVoidAsset(key);
  if (!gltf || enemy.removed || !enemy.group) return false;
  const root = cloneSkinned(gltf.scene);
  const group = enemy.group;
  const laneTeamColor=enemy.side==='red'?0xff477f:0x28cfff;
  const laneArmorColor=enemy.side==='red'?0x783448:0x245d89;
  const laneEdgeColor=enemy.side==='red'?0xff6a79:0x5ee8ff;
  const tint = new THREE.Color(key==='minion'?0x4b6275:spec.tint);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if(key==='minion'&&/Skeleton_Minion_(Head|Eyes|Jaw|Body)$/.test(o.name)){o.visible=false;return;}
    if (!o.material) return;
    const paint = (m) => {
      const mat = m.clone();
      if (mat.color) key==='minion'
        ? mat.color.setHex(o.name.includes('Cloak')?laneArmorColor:0x788c98)
        : mat.color.lerp(tint,0.55);
      if(key==='minion'){mat.metalness=.38;mat.roughness=.48;}
      if (mat.emissive) { mat.emissive.setHex(key==='minion'?laneTeamColor:spec.glow); mat.emissiveIntensity = key==='minion'?.085:0.18; }
      return mat;
    };
    o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(); box.setFromObject(root);
  const target = enemy.height || 2.2;
  const srcH = Math.max(0.01, box.max.y - box.min.y);
  const sc = target / srcH;
  root.scale.setScalar(sc);
  root.position.set(-(box.min.x + box.max.x) * 0.5 * sc, -box.min.y * sc, -(box.min.z + box.max.z) * 0.5 * sc);
  if(key==='minion'){
    // Lane skeletons become compact cyber infantry. Armor is attached to the
    // existing rig bones so plates follow the same walk and attack clips.
    const teamColor=laneTeamColor;
    const shell=new THREE.MeshStandardMaterial({color:laneArmorColor,metalness:.28,roughness:.44,emissive:laneArmorColor,emissiveIntensity:.22,side:THREE.DoubleSide});
    const edge=new THREE.MeshStandardMaterial({color:laneEdgeColor,metalness:.32,roughness:.34,emissive:laneEdgeColor,emissiveIntensity:.4,side:THREE.DoubleSide});
    const chestArmor=new THREE.MeshBasicMaterial({color:enemy.side==='red'?0x96384d:0x286e9c,toneMapped:false});
    const glow=new THREE.MeshBasicMaterial({color:teamColor,toneMapped:false});
    const plate=(parent,geo,material,pos,rot=[0,0,0],scale=1)=>{if(!parent)return null;const mesh=new THREE.Mesh(geo,material);mesh.position.set(...pos);mesh.rotation.set(...rot);Array.isArray(scale)?mesh.scale.set(...scale):mesh.scale.setScalar(scale);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;};
    const head=root.getObjectByName('head'),chest=root.getObjectByName('chest');
    const helmet=new THREE.Group();helmet.name='Cybernetic_Minion_Helmet';head?.add(helmet);
    plate(helmet,new THREE.SphereGeometry(.37,12,9),shell,[0,.02,0],[0,0,0],[1.08,1.12,.94]);
    plate(helmet,new THREE.BoxGeometry(.52,.15,.13),edge,[0,.08,.29]);
    plate(helmet,new THREE.BoxGeometry(.46,.075,.045),glow,[0,.08,.37]);
    plate(helmet,new THREE.BoxGeometry(.44,.16,.14),shell,[0,-.21,.23]);
    plate(helmet,new THREE.ConeGeometry(.06,.24,5),edge,[0,.39,-.03]);
    plate(chest,new THREE.CylinderGeometry(.36,.40,.12,6),chestArmor,[0,0,.37],[Math.PI/2,0,0]);
    plate(chest,new THREE.BoxGeometry(.40,.055,.045),edge,[0,.21,.44]);
    plate(chest,new THREE.OctahedronGeometry(.12,1),glow,[0,0,.46]);
    for(const side of [-1,1]){
      const shoulder=root.getObjectByName(side<0?'upperarm.l':'upperarm.r');
      plate(shoulder,new THREE.OctahedronGeometry(.29,0),shell,[0,0,0],[0,0,side*-.12]);
      plate(shoulder,new THREE.BoxGeometry(.25,.065,.07),edge,[0,-.01,.23],[0,0,side*-.12]);
      plate(shoulder,new THREE.BoxGeometry(.19,.035,.045),glow,[0,-.015,.275],[0,0,side*-.12]);
      const forearm=root.getObjectByName(side<0?'lowerarm.l':'lowerarm.r');
      plate(forearm,new THREE.CylinderGeometry(.16,.20,.42,6),shell,[0,-.08,0],[0,0,side*-.08]);
      plate(forearm,new THREE.BoxGeometry(.16,.25,.08),edge,[0,-.09,.12],[0,0,side*-.08]);
      const thigh=root.getObjectByName(side<0?'upperleg.l':'upperleg.r');
      plate(thigh,new THREE.BoxGeometry(.27,.34,.16),shell,[0,-.05,.075]);
      plate(thigh,new THREE.BoxGeometry(.18,.045,.055),edge,[0,-.05,.165]);
      const shin=root.getObjectByName(side<0?'lowerleg.l':'lowerleg.r');
      plate(shin,new THREE.BoxGeometry(.27,.36,.19),shell,[0,-.12,.09]);
      plate(shin,new THREE.BoxGeometry(.19,.055,.055),edge,[0,-.12,.19]);
      plate(shin,new THREE.BoxGeometry(.14,.035,.035),glow,[0,-.12,.225]);
    }
    // Wide, saturated chest panel and a visible ground chevron survive the
    // top-down camera better than the old eye-only blue/red pin lights.
    plate(chest,new THREE.BoxGeometry(.42,.19,.045),glow,[0,.02,.49]);
  }
  for (const child of [...group.children]) {
    if (child.userData.shadow) continue; // 保留影子
    group.remove(child);
    child.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) m.dispose?.();
    });
  }
  group.add(root);
  if(key==='minion'){
    const teamColor=enemy.side==='red'?0xff477f:0x28cfff;
    const teamRing=new THREE.Mesh(new THREE.RingGeometry(.62,.84,24),new THREE.MeshBasicMaterial({color:teamColor,toneMapped:false,transparent:true,opacity:.88,side:THREE.DoubleSide,depthWrite:false}));
    teamRing.name='Minion_Team_Ring';teamRing.rotation.x=-Math.PI/2;teamRing.position.y=.055;group.add(teamRing);
  }
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const [k, n] of Object.entries({ idle: 'Idle', walk: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Chop', cast: 'Spellcast_Shoot', death: 'Death_A' })) {
    const clip = gltf.animations.find((a) => a.name === n);
    if (clip) actions[k] = mixer.clipAction(clip);
  }
  actions.idle?.play();
  // 敌人的挥砍用整段全身攻击动作（这是野怪/电脑英雄自己的表现，不属于玩家角色动作）
  const swingActions = {};
  for (const [k, n] of Object.entries({ swing1: '1H_Melee_Attack_Chop', swing2: '1H_Melee_Attack_Slice_Diagonal', swing3: '2H_Melee_Attack_Chop', shoot: '1H_Ranged_Shoot', cast: 'Spellcast_Shoot' })) {
    const clip = gltf.animations.find((a) => a.name === n);
    if (clip) swingActions[k] = mixer.clipAction(clip);
  }
  enemy.model = {
    group, parts: {}, height: target,
    external: { root, mixer, actions, swingActions, current: actions.idle, currentName: 'idle', lastAttack: 0, enemy: true, tint: spec.glow },
  };
  enemy.height = target;
  return true;
}

export function updateEnemyCharacter(model,dt,moving,attack){
  const ext=model?.external;if(!ext)return;
  clearAnimationAdditives(ext.root);
  if (ext.enemy) {
    // 敌人：走跑切换 + 真正的挥砍动作（受击时不再只是整体前倾）
    const next=(moving?(ext.actions.run||ext.actions.walk):ext.actions.idle)||ext.actions.idle;
    if(next&&next!==ext.current){ext.current?.fadeOut(.16);next.reset().fadeIn(.16).play();ext.current=next;}
    const rising = attack > 0 && ext.lastAttack <= 0;
    if (rising && ext.swingActions) {
      const names = Object.keys(ext.swingActions);
      if (names.length) {
        const pickName = names[(ext.seq = ((ext.seq || 0) + 1)) % names.length];
        const a = ext.swingActions[pickName];
        if(ext.champion)ext.current?.setEffectiveWeight(.44);
        a.stop(); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
        a.setEffectiveWeight(1);
        a.setEffectiveTimeScale(1.55); a.fadeIn(.05).play();
        ext.swingAction = a;
      }
    }
    if (!(attack > 0) && ext.swingAction) { ext.swingAction.fadeOut(.1); ext.swingAction = null;if(ext.champion)ext.current?.setEffectiveWeight(1); }
    ext.lastAttack=attack;
    ext.mixer.update(dt);
    applyCharacterPoseAdditives(model,dt,false);
    return;
  }
  const next=ext.actions[moving?'walk':'idle']||ext.actions.idle;
  if(next&&next!==ext.current){ext.current?.fadeOut(.18);next.reset().fadeIn(.18).play();ext.current=next;}
  if(attack>0&&ext.lastAttack<=0&&ext.actions.attack){const a=ext.actions.attack;a.stop().reset();a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=true;a.fadeIn(.06).play();ext.attack=a;}
  ext.lastAttack=attack;
  ext.mixer.update(dt);
  applyCharacterPoseAdditives(model,dt,false);
}

export function animEnemy(m, model, t, moving, atk = 0) {
  switch (model) {
    case 'wolf':
      return animBeast(m, t, moving, atk);
    case 'bird':
      return animBird(m, t, moving, atk);
    case 'frog':
      return animFrog(m, t, moving, atk);
    case 'stone':
      return animStone(m, t, moving, atk);
    case 'golemBlue':
    case 'golemRed':
      return animGolem(m, t, moving, atk);
    case 'crab':
      return animCrab(m, t, moving, atk);
    case 'baron':
      return animBaron(m, t, atk);
    case 'dragon':
      return animDragon(m, t, moving, atk);
    case 'turret':
      return animTurret(m, t, moving);
    case 'tibbers':
      return animTibbers(m, t, moving, atk);
    default:
      return animHumanoid(m, t, moving, atk);
  }
}

// ---------------- 英雄 ----------------
// 每个英雄有自己的轮廓与标志物，而不是同一个人形换配色。
// 做法：先造基础人形，再往 parts 上挂专属部件，最后统一描边。
function addTo(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = mesh(geo, mat, x, y, z);
  parent.add(m);
  return m;
}

function heroBladeGeometry(width, length, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.34, -length * 0.5);
  shape.lineTo(-width * 0.48, length * 0.23);
  shape.lineTo(0, length * 0.5);
  shape.lineTo(width * 0.48, length * 0.23);
  shape.lineTo(width * 0.34, -length * 0.5);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, bevelEnabled: true, bevelSegments: 1,
    bevelThickness: Math.min(0.025, depth * 0.22), bevelSize: Math.min(0.025, width * 0.06),
  });
}

function heroChestPlateGeometry(width = 0.82, height = 0.72, depth = 0.14) {
  const s = new THREE.Shape();
  s.moveTo(-width * 0.34, height * 0.48);
  s.lineTo(-width * 0.5, height * 0.24);
  s.lineTo(-width * 0.43, -height * 0.22);
  s.lineTo(-width * 0.23, -height * 0.46);
  s.lineTo(0, -height * 0.5);
  s.lineTo(width * 0.23, -height * 0.46);
  s.lineTo(width * 0.43, -height * 0.22);
  s.lineTo(width * 0.5, height * 0.24);
  s.lineTo(width * 0.34, height * 0.48);
  s.lineTo(0, height * 0.34);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth, steps: 1, bevelEnabled: true, bevelSegments: 2,
    bevelThickness: 0.035, bevelSize: 0.035,
  });
}

// 伊泽瑞尔：蓝色短外套、金色能量护手、额头护目镜
function dressEzreal(m) {
  const { group: g, parts: p } = m;
  const gold = forged(0xffd34d);
  const hair = addTo(p.head, new THREE.SphereGeometry(0.23, 9, 7), satin(0xd99b4d), -0.12, 0.22, 0.12); hair.scale.set(1.3, 0.6, 0.85);
  const sideLock = addTo(p.head, new THREE.CapsuleGeometry(0.08, 0.36, 3, 6), satin(0xd99b4d), -0.29, -0.12, 0.07); sideLock.rotation.z = -0.22;
  // 额头护目镜
  const band = addTo(p.head, new THREE.TorusGeometry(0.33, 0.045, 6, 16), lam(0x6a4a2a), 0, 0.14, 0);
  band.rotation.x = Math.PI / 2;
  for (const x of [-0.14, 0.14]) {
    const lens = addTo(p.head, new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), glowMat(0x6ae0ff, 1.2), x, 0.16, 0.3);
    lens.rotation.x = Math.PI / 2;
    addTo(p.head, new THREE.TorusGeometry(0.11, 0.03, 6, 12), gold, x, 0.16, 0.33);
  }
  // 能量护手：右手加粗并发光
  const gaunt = addTo(p.armR, new THREE.BoxGeometry(0.34, 0.36, 0.4), glowMat(0xffd34d, 1.1), 0, -0.7, 0.06);
  const core = addTo(p.armR, new THREE.OctahedronGeometry(0.13, 0), glowMat(0x8ae8ff, 1.8), 0, -0.7, 0.3);
  // 护臂外壳与肩带扣，强化远距离可读的“探险家装备”轮廓。
  const cuff = addTo(p.armR, new THREE.CylinderGeometry(0.19, 0.16, 0.24, 8), lam(0x3977a8), 0, -0.55, 0.02);
  cuff.rotation.z = 0.08;
  const shoulderBadge = addTo(p.armL, new THREE.OctahedronGeometry(0.13, 0), gold, -0.02, 0.15, 0.17);
  shoulderBadge.scale.set(1, 1.25, 0.55);
  const satchel = addTo(p.body, new THREE.BoxGeometry(0.25, 0.3, 0.2), lam(0x805a35), -0.3, -0.03, 0.28);
  const satchelFlap = addTo(p.body, new THREE.BoxGeometry(0.27, 0.1, 0.22), lam(0xc69a52), -0.3, 0.12, 0.28);
  const scarf = addTo(p.body, new THREE.ConeGeometry(0.28, 0.54, 5), satin(0xffd34d), 0.18, 0.38, -0.32); scarf.rotation.x = Math.PI / 2.8; scarf.rotation.z = -0.3;
  // 斜挎皮带与领巾
  const strap = addTo(p.body, new THREE.TorusGeometry(0.42, 0.045, 6, 16), lam(0x6a4a2a), 0, 0.38, 0);
  strap.rotation.set(Math.PI / 2, 0, 0.6);
  strap.scale.set(1.05, 0.82, 1);
  addTo(p.body, new THREE.OctahedronGeometry(0.12, 0), gold, 0.2, 0.55, 0.3);
  return { hair, sideLock, gaunt, core, cuff, shoulderBadge, satchel, satchelFlap, scarf };
}

// 提莫：矮圆毛绒身形、大尖耳、红围巾、绒球帽
function dressTeemo(m) {
  const { group: g, parts: p } = m;
  // 提莫是约德尔斥候：整体明显矮小、头脸更大、四肢更短，避免套用成人英雄比例。
  g.scale.setScalar(0.68);
  p.head.position.y = 1.88;
  p.head.scale.set(1.22, 1.18, 1.08);
  p.body.position.y = 1.05;
  p.body.scale.set(1.04, 0.9, 0.96);
  p.legL.position.y = 0.68;
  p.legR.position.y = 0.68;
  p.armL.position.y = 1.48;
  p.armR.position.y = 1.48;
  // 身体加圆，强化毛绒约德尔轮廓。
  const fluff = addTo(p.body, new THREE.SphereGeometry(0.44, 12, 10), lam(0x6ab84a), 0, 0.2, 0);
  fluff.scale.set(1.15, 1.05, 1.0);
  // 大尖耳
  for (const s of [-1, 1]) {
    const ear = addTo(p.head, new THREE.ConeGeometry(0.16, 0.5, 6), lam(0x6ab84a), s * 0.3, 0.36, 0);
    ear.rotation.z = -s * 0.5;
    const inner = addTo(p.head, new THREE.ConeGeometry(0.09, 0.32, 6), lam(0xf2c9a0), s * 0.31, 0.34, 0.06);
    inner.rotation.z = -s * 0.5;
  }
  // 绒球帽
  const hat = addTo(p.head, new THREE.SphereGeometry(0.44, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52), lam(0x3f8c36), 0, 0.22, -0.04);
  hat.scale.set(1.1, 0.95, 1.08);
  const capBand = addTo(p.head, new THREE.TorusGeometry(0.31, 0.045, 6, 12), lam(0x315f2a), 0, 0.11, -0.015);
  capBand.rotation.x = Math.PI / 2;
  const plume = addTo(p.head, new THREE.ConeGeometry(0.07, 0.3, 5), lam(0x8acb4a), 0.12, 0.55, -0.02);
  plume.rotation.z = -0.42;
  // 红围巾
  const scarf = addTo(p.body, new THREE.TorusGeometry(0.3, 0.11, 8, 16), lam(0xd94a4a), 0, 0.72, 0);
  scarf.rotation.x = Math.PI / 2;
  const tail = addTo(p.body, new THREE.BoxGeometry(0.18, 0.5, 0.08), lam(0xd94a4a), 0.22, 0.46, 0.28);
  tail.rotation.set(0.2, 0, -0.25);
  // 宽帽檐、耳罩和旅行包让提莫读成侦察兵，而不是普通绿色人形。
  const brim = addTo(p.head, new THREE.CylinderGeometry(0.4, 0.38, 0.09, 12), satin(0x4b9639), 0, 0.12, -0.02);
  brim.scale.set(1.42, 1, 1.2);
  brim.userData.noOutline = true;
  const capBadge = addTo(p.head, new THREE.OctahedronGeometry(0.105, 0), forged(0xd8bd68), 0, 0.29, 0.365);
  capBadge.scale.set(0.8, 1.1, 0.35);
  const earPads = [];
  for (const s of [-1, 1]) {
    const pad = addTo(p.head, new THREE.SphereGeometry(0.13, 8, 6), lam(0x8b6a3d), s * 0.37, 0.04, -0.03);
    earPads.push(pad);
  }
  const pack = addTo(p.body, new THREE.BoxGeometry(0.38, 0.5, 0.22), lam(0x805a35), 0, 0.08, -0.31);
  const packFlap = addTo(p.body, new THREE.BoxGeometry(0.3, 0.16, 0.06), lam(0xc69a52), 0, 0.32, -0.43);
  const badge = addTo(p.body, new THREE.OctahedronGeometry(0.09, 0), lam(0xffd34d), 0, 0.12, 0.46);
  badge.userData.noOutline = true;
  // 背包上的三枚蘑菇让提莫从背面也有专属剪影，并呼应他的陷阱技能。
  const mushrooms = [];
  for (const [x, y, s] of [[-0.16, 0.32, 0.72], [0.02, 0.43, 0.9], [0.18, 0.3, 0.68]]) {
    const shroom = new THREE.Group();
    addTo(shroom, new THREE.CylinderGeometry(0.045, 0.06, 0.2, 6), satin(0xf0d6a0), 0, 0.08, 0);
    const cap = addTo(shroom, new THREE.SphereGeometry(0.13, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.56), satin(0xe55b50), 0, 0.2, 0);
    cap.scale.set(1.15, 0.72, 1.05);
    for (const [dx, dz] of [[-0.05, 0.05], [0.04, 0.07], [0, -0.04]]) addTo(shroom, new THREE.SphereGeometry(0.025, 5, 4), lam(0xffe7bb), dx, 0.23, dz);
    shroom.scale.setScalar(s);
    shroom.position.set(x, y, -0.49);
    p.body.add(shroom); mushrooms.push(shroom);
  }
  return { fluff, hat, capBand, plume, scarf, brim, capBadge, earPads, pack, packFlap, badge, mushrooms };
}

// 拉克丝：白金长袍、长金发、发光法杖
function dressLux(m) {
  const { group: g, parts: p } = m;
  // 裙摆
  const skirt = addTo(p.body, new THREE.CylinderGeometry(0.34, 0.62, 0.95, 12, 1, true), lam(0xf2e6b8), 0, -0.75, 0);
  skirt.material.side = THREE.DoubleSide;
  addTo(p.body, new THREE.CylinderGeometry(0.36, 0.4, 0.16, 12), glowMat(0xffd34d, 0.5), 0, -0.28, 0);
  // 长发
  const hairMat = satin(0xf2d06a);
  const hairBack = addTo(p.head, new THREE.CapsuleGeometry(0.26, 0.7, 4, 10), hairMat, 0, -0.42, -0.2);
  hairBack.scale.set(1.15, 1, 0.6);
  const locks = [];
  for (const s of [-1, 1]) { const lock = addTo(p.head, new THREE.CapsuleGeometry(0.1, 0.52, 3, 7), hairMat, s * 0.27, -0.25, 0.06); lock.rotation.z = -s * 0.14; locks.push(lock); }
  // 头环
  const tiara = addTo(p.head, new THREE.TorusGeometry(0.3, 0.035, 6, 16), glowMat(0xfff2a8, 1.2), 0, 0.2, 0.04);
  tiara.rotation.x = Math.PI / 2 - 0.2;
  addTo(p.head, new THREE.OctahedronGeometry(0.08, 0), glowMat(0x8ae8ff, 1.8), 0, 0.28, 0.3);
  // 法杖：换成更华丽的版本
  if (p.weapon) p.weapon.visible = false;
  const staff = addTo(p.armR, new THREE.CylinderGeometry(0.045, 0.055, 2.3, 8), lam(0xe8d8a0), 0, -0.4, 0.32);
  const gem = addTo(staff, new THREE.OctahedronGeometry(0.22, 0), glowMat(0xfff2a8, 2.0), 0, 1.22, 0);
  gem.scale.set(1, 1.5, 1);
  const halo = addTo(staff, new THREE.TorusGeometry(0.32, 0.035, 6, 18), glowMat(0xffd34d, 1.4), 0, 1.22, 0);
  const wing1 = addTo(staff, new THREE.BoxGeometry(0.5, 0.08, 0.06), glowMat(0xffffff, 0.8), 0, 1.05, 0);
  wing1.rotation.z = 0.5;
  const wing2 = addTo(staff, new THREE.BoxGeometry(0.5, 0.08, 0.06), glowMat(0xffffff, 0.8), 0, 1.05, 0);
  wing2.rotation.z = -0.5;
  // 分层肩披与胸前日辉徽记，避免白袍大面积成为无层次的浅色块。
  const mantle = addTo(p.body, new THREE.SphereGeometry(0.4, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48), satin(0x6d8fc2), 0, 0.45, -0.02);
  mantle.scale.set(1.25, 0.5, 0.86);
  for (const [arm, s] of [[p.armL, -1], [p.armR, 1]]) {
    const pauldron = addTo(arm, new THREE.SphereGeometry(0.28, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.52), forged(0xffd34d), s * 0.04, 0.15, 0);
    pauldron.scale.set(1.2, 0.65, 1.15);
  }
  const crest = addTo(p.body, new THREE.OctahedronGeometry(0.095, 0), glowMat(0xffd34d, 0.9), 0, 0.4, 0.35);
  crest.scale.set(0.8, 1.2, 0.5);
  crest.userData.noOutline = true;
  const sash = addTo(p.body, new THREE.TorusGeometry(0.4, 0.035, 6, 16), lam(0x7c91b5), 0, -0.35, 0);
  sash.rotation.set(Math.PI / 2, 0, -0.3);
  m.parts.weapon = staff;
  m.parts.muzzle.position.set(0, 0.85, 0.36);
  return { staff, gem, halo, mantle, crest, sash, locks };
}

// 盖伦：厚重银蓝铠甲、加大肩甲、红披风、巨剑、头盔
function dressGaren(m) {
  const { group: g, parts: p } = m;
  const steel = forged(0x9da9b5), edgeSteel = forged(0x596775), gold = forged(0xb18b4c), leather = satin(0x332a27);
  // Sculpted breastplate with a raised center ridge and dark under-armor.
  const plate = addTo(p.body, heroChestPlateGeometry(0.82, 0.76, 0.14), steel, 0, 0.44, 0.21);
  const underPlate = addTo(p.body, heroChestPlateGeometry(0.9, 0.84, 0.08), edgeSteel, 0, 0.42, 0.12);
  underPlate.userData.noOutline = true;
  underPlate.renderOrder = 1;
  const emblem = addTo(p.body, new THREE.ShapeGeometry((() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.18); s.lineTo(0.09, 0.05); s.lineTo(0.21, 0.12); s.lineTo(0.15, -0.03);
    s.lineTo(0, -0.14); s.lineTo(-0.15, -0.03); s.lineTo(-0.21, 0.12); s.lineTo(-0.09, 0.05); s.closePath();
    return s;
  })()), gold, 0, 0.52, 0.375);
  emblem.scale.set(1.15, 1.35, 1);
  // Layered shoulder shells, rolled rims and rivets make the silhouette read as fitted plate armor.
  for (const [arm, s] of [[p.armL, -1], [p.armR, 1]]) {
    const big = addTo(arm, new THREE.SphereGeometry(0.34, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), steel, s * 0.06, 0.14, 0);
    big.scale.set(1.18, 0.95, 1.1);
    const inset = addTo(arm, new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), edgeSteel, s * 0.06, 0.21, 0.015);
    inset.scale.set(1.08, 0.8, 1.12);
    addTo(arm, new THREE.TorusGeometry(0.33, 0.028, 7, 24), gold, s * 0.06, 0.04, 0).rotation.x = Math.PI / 2;
    for (const [x, y] of [[-0.16, 0.06], [0.16, 0.06], [0, 0.24]]) {
      const rivet = addTo(arm, new THREE.SphereGeometry(0.035, 8, 6), gold, s * 0.06 + x, y, 0.27);
      rivet.userData.noOutline = true;
    }
  }
  // Segmented faulds, knee cops and shin plates.
  const faulds = [];
  const kneeGuards = [];
  for (let i = 0; i < 3; i++) {
    const panel = addTo(p.body, new THREE.BoxGeometry(0.23, 0.33, 0.1), i === 1 ? steel : edgeSteel, (i - 1) * 0.22, -0.39, 0.23);
    panel.rotation.z = (i - 1) * -0.08; faulds.push(panel);
  }
  for (const [i, leg] of [p.legL, p.legR].entries()) {
    const shin = addTo(leg, new THREE.CylinderGeometry(0.18, 0.14, 0.42, 10), steel, 0, -0.52, 0.04);
    const knee = addTo(leg, new THREE.SphereGeometry(0.17, 10, 8), edgeSteel, 0, -0.34, 0.12);
    const rivet = addTo(leg, new THREE.SphereGeometry(0.045, 7, 5), gold, i ? 0.06 : -0.06, -0.34, 0.25);
    shin.userData.noOutline = true; kneeGuards.push(shin, knee, rivet);
  }
  // Closed war helm, cheek plates, temple bosses and swept red plume.
  const helm = addTo(p.head, new THREE.SphereGeometry(0.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.66), steel, 0, 0.04, -0.02);
  const nose = addTo(p.head, new THREE.BoxGeometry(0.075, 0.28, 0.11), edgeSteel, 0, -0.03, 0.34);
  const visor = addTo(p.head, new THREE.BoxGeometry(0.52, 0.085, 0.16), edgeSteel, 0, -0.02, 0.29);
  const cheekPlates = [];
  for (const s of [-1, 1]) {
    const cheek = addTo(p.head, heroChestPlateGeometry(0.22, 0.34, 0.08), steel, s * 0.25, -0.12, 0.17);
    cheek.scale.x = 0.82; cheekPlates.push(cheek);
    const boss = addTo(p.head, new THREE.CylinderGeometry(0.09, 0.09, 0.07, 12), gold, s * 0.35, 0.02, 0.15);
    boss.rotation.z = Math.PI / 2;
  }
  const plumeShape = new THREE.Shape();
  plumeShape.moveTo(-0.08, 0.18); plumeShape.quadraticCurveTo(-0.15, 0.53, 0.18, 0.77);
  plumeShape.quadraticCurveTo(0.38, 0.91, 0.66, 0.83); plumeShape.quadraticCurveTo(0.39, 0.69, 0.3, 0.55);
  plumeShape.quadraticCurveTo(0.18, 0.37, 0.2, 0.16); plumeShape.closePath();
  const crest = addTo(p.head, new THREE.ExtrudeGeometry(plumeShape, { depth: 0.055, bevelEnabled: true, bevelSegments: 2, bevelThickness: 0.025, bevelSize: 0.02 }), satin(0x6a2728), -0.12, 0.12, -0.13);
  crest.rotation.y = -0.1;
  const helmRidge = addTo(p.head, new THREE.BoxGeometry(0.42, 0.07, 0.15), gold, 0, 0.24, 0.23);
  const visorSlits = [];
  for (const s of [-1, 1]) {
    const slit = addTo(p.head, new THREE.BoxGeometry(0.12, 0.025, 0.018), glowMat(0x4a6e82, 0.35), s * 0.095, -0.03, 0.378);
    slit.rotation.z = -s * 0.08; visorSlits.push(slit);
  }
  // Oversized pointed greatsword with a dark fuller, bright bevel and wrapped grip.
  if (p.weapon) p.weapon.visible = false;
  const blade = addTo(p.armR, heroBladeGeometry(0.56, 2.1, 0.14), forged(0xbac4cc), 0, -0.5, 0.85);
  blade.rotation.x = Math.PI / 2 - 0.25;
  const fuller = addTo(blade, new THREE.BoxGeometry(0.035, 1.45, 0.016), edgeSteel, 0, 0.0, 0.08);
  const guard = addTo(p.armR, new THREE.BoxGeometry(0.78, 0.13, 0.19), gold, 0, -0.7, 0.16);
  guard.rotation.z = -0.08;
  const grip = addTo(p.armR, new THREE.CylinderGeometry(0.065, 0.065, 0.42, 10), leather, 0, -0.72, -0.04);
  grip.rotation.x = Math.PI / 2 - 0.25;
  const pommel = addTo(p.armR, new THREE.SphereGeometry(0.105, 8, 6), gold, 0, -0.72, -0.25);
  const leatherStrap = addTo(p.body, new THREE.TorusGeometry(0.42, 0.038, 6, 20), leather, 0, 0.2, 0.02);
  leatherStrap.rotation.set(Math.PI / 2, 0, 0.42);
  m.group.scale.setScalar(1.06);
  m.parts.weapon = blade;
  m.parts.muzzle.position.set(0, -0.7, 1.35);
  return { blade, fuller, guard, grip, pommel, helm, visor, helmRidge, crest, cheekPlates, visorSlits, plate, underPlate, emblem, faulds, leatherStrap, kneeGuards };
}

// 新增英雄采用同一低模比例与描边规范，每位有独立的大形、主材质和武器轮廓。
function dressAshe(m) {
  const { parts: p } = m;
  const ice = glowMat(0x9cecff, 1.1), silver = forged(0xd6efff), navy = satin(0x345b88);
  const hood = addTo(p.head, new THREE.SphereGeometry(0.42, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.58), navy, 0, 0.1, -0.08);
  const circlet = addTo(p.head, new THREE.TorusGeometry(0.27, 0.035, 6, 12), ice, 0, 0.18, 0.18); circlet.rotation.x = Math.PI / 2;
  const bow = addTo(p.armR, new THREE.TorusGeometry(0.55, 0.055, 6, 14, Math.PI), silver, 0, -0.25, 0.3); bow.rotation.z = Math.PI / 2;
  addTo(p.armR, new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), ice, 0, -0.3, 0.32).rotation.x = Math.PI / 2;
  const arrow = addTo(p.armR, new THREE.ConeGeometry(0.1, 0.42, 5), ice, 0, -0.29, 0.94); arrow.rotation.x = -Math.PI / 2;
  const ponytail = addTo(p.head, new THREE.CapsuleGeometry(0.13, 0.82, 3, 6), lam(0xf0cf83), 0.28, -0.45, -0.24); ponytail.rotation.z = -0.36;
  const fur = addTo(p.body, new THREE.SphereGeometry(0.39, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), satin(0xe7f3fa), 0, 0.42, -0.03); fur.scale.set(1.38, 0.55, 0.9);
  addTo(p.body, new THREE.ConeGeometry(0.46, 0.72, 8), navy, 0, -0.78, -0.08).rotation.x = Math.PI;
  const brooch = addTo(p.body, new THREE.OctahedronGeometry(0.12, 0), ice, 0, 0.46, 0.33); brooch.userData.noOutline = true;
  return { hood, circlet, bow, arrow, ponytail, fur, brooch };
}

function dressJinx(m) {
  const { parts: p } = m;
  const pink = satin(0xe95d9a), metal = forged(0x374353), cyan = glowMat(0x67eaff, 0.9);
  const pony = addTo(p.head, new THREE.CapsuleGeometry(0.14, 1.5, 3, 7), pink, 0.25, -0.64, -0.18); pony.rotation.z = -0.2;
  const braid = addTo(p.head, new THREE.CapsuleGeometry(0.12, 1.38, 3, 7), lam(0x4779a3), -0.27, -0.62, -0.2); braid.rotation.z = 0.2;
  const ponyTip = addTo(p.head, new THREE.ConeGeometry(0.17, 0.36, 6), pink, 0.39, -1.48, -0.15); ponyTip.rotation.z = -0.2;
  const braidTip = addTo(p.head, new THREE.ConeGeometry(0.15, 0.34, 6), lam(0x4779a3), -0.38, -1.43, -0.17); braidTip.rotation.z = 0.2;
  const tie = addTo(p.head, new THREE.SphereGeometry(0.12, 7, 5), cyan, -0.27, -0.04, -0.18);
  const hairBand = addTo(p.head, new THREE.TorusGeometry(0.15, 0.035, 5, 10), pink, 0.25, -0.02, -0.18); hairBand.rotation.x = Math.PI / 2;
  const belt = addTo(p.body, new THREE.TorusGeometry(0.38, 0.045, 6, 14), metal, 0, -0.1, 0); belt.rotation.x = Math.PI / 2;
  const cannon = addTo(p.armR, new THREE.CylinderGeometry(0.2, 0.28, 1.15, 8), metal, 0, -0.52, 0.48); cannon.rotation.x = Math.PI / 2;
  const muzzle = addTo(p.armR, new THREE.TorusGeometry(0.22, 0.05, 6, 12), cyan, 0, -0.52, 1.04); muzzle.rotation.x = Math.PI / 2;
  const rocketFinL = addTo(p.armR, new THREE.ConeGeometry(0.12, 0.38, 4), pink, -0.2, -0.52, 0.62); rocketFinL.rotation.z = Math.PI / 2;
  const rocketFinR = addTo(p.armR, new THREE.ConeGeometry(0.12, 0.38, 4), pink, 0.2, -0.52, 0.62); rocketFinR.rotation.z = -Math.PI / 2;
  const strap = addTo(p.body, new THREE.TorusGeometry(0.43, 0.04, 6, 14), pink, 0, 0.3, 0); strap.rotation.set(Math.PI / 2, 0, -0.5);
  const tankTop = addTo(p.body, new THREE.BoxGeometry(0.58, 0.46, 0.12), satin(0x435a6a), 0, 0.42, 0.3);
  const chestMark = addTo(p.body, new THREE.ConeGeometry(0.12, 0.32, 3), pink, 0.2, 0.42, 0.38); chestMark.rotation.z = Math.PI;
  m.group.scale.setScalar(1.03);
  return { pony, braid, ponyTip, braidTip, tie, hairBand, cannon, muzzle, rocketFinL, rocketFinR, strap, tankTop, chestMark };
}

function dressAhri(m) {
  const { parts: p } = m;
  const fox = lam(0xf1e4d3), coral = lam(0xd86a73), teal = glowMat(0x70e8df, 1.1);
  for (const s of [-1, 1]) {
    const ear = addTo(p.head, new THREE.ConeGeometry(0.14, 0.42, 7), fox, s * 0.24, 0.38, -0.02); ear.rotation.z = -s * 0.2;
    const inner = addTo(p.head, new THREE.ConeGeometry(0.07, 0.26, 6), coral, s * 0.24, 0.39, 0.035); inner.rotation.z = -s * 0.2;
  }
  const tails = [];
  for (let i = 0; i < 9; i++) {
    // Keep the nine-tail silhouette readable at MOBA camera distance without
    // letting the fan dwarf Ahri's body. Shorter overlapping tails read as a
    // single flowing mantle instead of nine detached paddle shapes.
    const a = (i - 4) * 0.22;
    const tail = addTo(p.body, new THREE.CapsuleGeometry(0.082, 0.68, 3, 7), i % 2 ? fox : coral, Math.sin(a) * 0.43, -0.04 + Math.abs(i - 4) * 0.028, -0.42 - Math.cos(a) * 0.12);
    tail.scale.set(0.84, 0.86, 0.72); tail.rotation.x = -0.72; tail.rotation.z = a;
    const tip = addTo(tail, new THREE.SphereGeometry(0.082, 7, 5), satin(0xfff4e8), 0, 0.41, 0);
    tip.scale.set(0.8, 1.1, 0.85);
    tails.push(tail);
  }
  const orb = addTo(p.armR, new THREE.SphereGeometry(0.23, 8, 6), teal, 0, -0.58, 0.24);
  const orbHalo = addTo(p.armR, new THREE.TorusGeometry(0.3, 0.035, 6, 14), satin(0xffd5e1), 0, -0.58, 0.24); orbHalo.rotation.x = Math.PI / 2;
  return { tails, orb, orbHalo };
}

function dressAnnie(m) {
  const { parts: p } = m;
  const violet = lam(0x704399), ember = glowMat(0xff873c, 1.2);
  // 安妮是小女孩法师：缩短身形并放大头部，避免成人英雄体态。
  p.head.position.y = 1.92; p.head.scale.set(1.16, 1.14, 1.08);
  p.body.position.y = 1.08; p.body.scale.set(0.92, 0.9, 0.9);
  p.legL.position.y = 0.7; p.legR.position.y = 0.7;
  p.armL.position.y = 1.48; p.armR.position.y = 1.48;
  m.group.scale.setScalar(0.8);
  const hair = lam(0x3a2732);
  const bangs = addTo(p.head, new THREE.SphereGeometry(0.2, 8, 6), hair, 0, 0.16, 0.25); bangs.scale.set(1.4, 0.55, 0.8);
  const buns = [];
  for (const s of [-1, 1]) {
    const bun = addTo(p.head, new THREE.SphereGeometry(0.17, 8, 6), hair, s * 0.31, 0.22, -0.08);
    const ribbon = addTo(p.head, new THREE.ConeGeometry(0.1, 0.25, 5), lam(0xc65350), s * 0.31, 0.1, -0.08); ribbon.rotation.z = s * 0.6;
    buns.push(bun, ribbon);
  }
  const pinafore = addTo(p.body, new THREE.CylinderGeometry(0.3, 0.55, 0.72, 8, 1, true), violet, 0, -0.52, 0); pinafore.material.side = THREE.DoubleSide;
  const bib = addTo(p.body, new THREE.BoxGeometry(0.38, 0.36, 0.08), lam(0xf4d8bc), 0, 0.28, 0.34);
  const bear = new THREE.Group();
  const bearFur = lam(0x8a5c36), bearMuzzle = lam(0xe4b57e);
  const bearTorso = addTo(bear, new THREE.SphereGeometry(0.25, 8, 6), bearFur, 0, 0, 0); bearTorso.scale.set(0.9, 1.2, 0.8);
  addTo(bear, new THREE.SphereGeometry(0.18, 8, 6), bearFur, 0, 0.24, 0.02);
  for (const s of [-1, 1]) {
    addTo(bear, new THREE.SphereGeometry(0.075, 7, 5), bearFur, s * 0.14, 0.34, 0.02);
    addTo(bear, new THREE.SphereGeometry(0.035, 5, 4), lam(0x211a1a), s * 0.07, 0.26, 0.14);
    const arm = addTo(bear, new THREE.CapsuleGeometry(0.07, 0.2, 3, 6), bearFur, s * 0.24, 0.01, 0.02); arm.rotation.z = -s * 0.5;
    const leg = addTo(bear, new THREE.CapsuleGeometry(0.08, 0.16, 3, 6), bearFur, s * 0.12, -0.23, 0.02); leg.rotation.z = s * 0.08;
  }
  addTo(bear, new THREE.SphereGeometry(0.085, 6, 5), bearMuzzle, 0, 0.19, 0.14);
  addTo(bear, new THREE.SphereGeometry(0.035, 5, 4), lam(0x39221d), 0, 0.22, 0.21);
  const bearBow = addTo(bear, new THREE.TorusGeometry(0.11, 0.028, 5, 10), lam(0xb9414d), 0, 0.07, 0.19); bearBow.rotation.x = Math.PI / 2;
  bear.scale.setScalar(1.8);
  bear.position.set(-0.62, 0.78, 0.33); p.body.add(bear);
  const flame = addTo(p.armR, new THREE.OctahedronGeometry(0.22, 0), ember, 0, -0.6, 0.2); flame.scale.y = 1.4;
  return { bangs, buns, pinafore, bib, bear, flame };
}

function dressLeona(m) {
  const { parts: p } = m;
  const gold = glowMat(0xffc64f, 0.8), steel = forged(0xd5dfeb), red = satin(0x963f43);
  const crest = addTo(p.head, new THREE.ConeGeometry(0.14, 0.56, 5), gold, 0, 0.44, 0.02);
  const visor = addTo(p.head, new THREE.BoxGeometry(0.52, 0.1, 0.11), steel, 0, 0.0, 0.31);
  const shield = addTo(p.armL, new THREE.CylinderGeometry(0.53, 0.53, 0.15, 10), steel, 0, -0.45, 0.2); shield.rotation.z = Math.PI / 2;
  const shieldBoss = addTo(shield, new THREE.OctahedronGeometry(0.19, 0), gold, 0, 0, 0.11); shieldBoss.scale.set(1, 1, 0.7);
  const sunRays = [];
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const ray = addTo(shield, new THREE.ConeGeometry(0.055, 0.22, 4), gold, Math.sin(a) * 0.38, Math.cos(a) * 0.38, 0.04); ray.rotation.z = -a; sunRays.push(ray); }
  const cuirass = addTo(p.body, new THREE.BoxGeometry(0.72, 0.42, 0.18), steel, 0, 0.4, 0.3);
  const sunEmblem = addTo(p.body, new THREE.OctahedronGeometry(0.14, 0), gold, 0, 0.42, 0.42);
  const cape = addTo(p.body, new THREE.ConeGeometry(0.58, 1.25, 8), red, 0, -0.74, -0.2); cape.rotation.x = Math.PI;
  const shortSword = addTo(p.armR, heroBladeGeometry(0.23, 0.95, 0.07), steel, 0, -0.48, 0.36); shortSword.rotation.x = Math.PI / 2 - 0.25;
  const guard = addTo(p.armR, new THREE.BoxGeometry(0.45, 0.09, 0.12), gold, 0, -0.57, 0.2);
  m.group.scale.setScalar(1.04);
  return { crest, visor, shield, shieldBoss, sunRays, cuirass, sunEmblem, cape, shortSword, guard };
}

function dressPyke(m) {
  const { parts: p } = m;
  p.body.scale.set(0.86, 1.05, 0.9);
  const dark = satin(0x303a4d), sea = glowMat(0x43d8c6, 1.1), bone = forged(0xd8d2c2);
  const hood = addTo(p.head, new THREE.SphereGeometry(0.42, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.6), dark, 0, 0.08, -0.06);
  const mask = addTo(p.head, new THREE.BoxGeometry(0.48, 0.2, 0.14), bone, 0, -0.02, 0.29);
  for (const s of [-1, 1]) addTo(p.head, new THREE.SphereGeometry(0.045, 6, 5), sea, s * 0.13, 0.015, 0.38);
  const hook = addTo(p.armR, new THREE.TorusGeometry(0.4, 0.065, 7, 14, Math.PI * 1.55), bone, 0, -0.48, 0.28); hook.rotation.z = -Math.PI / 2;
  const hookPoint = addTo(p.armR, new THREE.ConeGeometry(0.1, 0.34, 5), bone, -0.37, -0.48, 0.28); hookPoint.rotation.z = Math.PI / 2;
  const sash = addTo(p.body, new THREE.TorusGeometry(0.4, 0.045, 6, 14), sea, 0, -0.25, 0); sash.rotation.set(Math.PI / 2, 0, 0.55);
  const coat = addTo(p.body, new THREE.ConeGeometry(0.48, 1.1, 8), dark, 0, -0.78, -0.06); coat.rotation.x = Math.PI;
  const hoodSpines = [];
  for (const s of [-1, 1]) { const spine = addTo(p.head, new THREE.ConeGeometry(0.08, 0.4, 5), sea, s * 0.31, 0.22, -0.22); spine.rotation.z = s * 0.5; hoodSpines.push(spine); }
  const shoulderWrap = addTo(p.body, new THREE.BoxGeometry(0.84, 0.22, 0.28), dark, 0, 0.62, -0.06);
  return { hood, mask, hook, hookPoint, sash, coat, hoodSpines, shoulderWrap };
}

// First pass of the chosen hand-painted MOBA direction: a continuous sculptural
// silhouette with armor overlapping the hidden limb transitions. It deliberately
// avoids visible ball-joint / disconnected GLB anatomy.
function makeSculptedGaren() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const steel = new THREE.MeshStandardMaterial({ color: 0x667582, metalness: 0.48, roughness: 0.58, flatShading: true });
  const edge = new THREE.MeshStandardMaterial({ color: 0xb1a17c, metalness: 0.55, roughness: 0.5, flatShading: true });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x35414e, metalness: 0.48, roughness: 0.62, flatShading: true });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x183d40, roughness: 0.94, flatShading: true, side: THREE.DoubleSide });
  const clothLight = new THREE.MeshStandardMaterial({ color: 0x285458, roughness: 0.92, flatShading: true, side: THREE.DoubleSide });
  const leather = new THREE.MeshStandardMaterial({ color: 0x392b25, roughness: 0.93, flatShading: true });
  const red = new THREE.MeshStandardMaterial({ color: 0x762d34, roughness: 0.88, flatShading: true, side: THREE.DoubleSide });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb98769, roughness: 0.88, flatShading: true });
  const shadow = new THREE.MeshStandardMaterial({ color: 0x25272c, roughness: 1, flatShading: true });
  const add = (parent, geo, mat, pos, scl = [1, 1, 1], rot = [0, 0, 0]) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(...pos); o.scale.set(...scl); o.rotation.set(...rot);
    o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
  };
  const armorShape = (w, h, points = null) => {
    const sh = new THREE.Shape();
    if (points) {
      sh.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) sh.lineTo(points[i][0], points[i][1]);
      sh.closePath();
    } else {
      sh.moveTo(-w * .42, h * .5); sh.quadraticCurveTo(-w * .52, h * .36, -w * .43, h * .08);
      sh.lineTo(-w * .33, -h * .36); sh.quadraticCurveTo(0, -h * .56, w * .33, -h * .36);
      sh.lineTo(w * .43, h * .08); sh.quadraticCurveTo(w * .52, h * .36, w * .42, h * .5); sh.closePath();
    }
    return new THREE.ExtrudeGeometry(sh, { depth: .075, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .035, bevelThickness: .035, curveSegments: 5 });
  };
  const torso = new THREE.LatheGeometry([
    new THREE.Vector2(.17, 0), new THREE.Vector2(.24, .08), new THREE.Vector2(.29, .27),
    new THREE.Vector2(.35, .49), new THREE.Vector2(.38, .66), new THREE.Vector2(.28, .79), new THREE.Vector2(.16, .82),
  ], 16);
  add(body, torso, leather, [0, 1.16, 0]);
  // One broad chest cuirass with raised bevels; the undersuit hides the shoulder seam.
  const breast = add(body, armorShape(.77, .72), steel, [0, 1.57, .205]);
  const breastRidge = add(body, armorShape(.2, .55, [[-.09,.26],[.09,.26],[.06,-.18],[0,-.28],[-.06,-.18]]), edge, [0, 1.65, .29]);
  breastRidge.scale.set(.78, .85, .46);
  // Cape and front tabard are single flowing cloth silhouettes rather than small segmented blocks.
  const capeShape = new THREE.Shape();
  capeShape.moveTo(-.26, 1.86); capeShape.quadraticCurveTo(-.46, 1.63, -.42, 1.22);
  capeShape.lineTo(-.54, .44); capeShape.quadraticCurveTo(0, .22, .52, .48);
  capeShape.lineTo(.41, 1.4); capeShape.quadraticCurveTo(.42, 1.72, .25, 1.86); capeShape.closePath();
  const cape = add(body, new THREE.ShapeGeometry(capeShape, 8), cloth, [0, 0, -.29]);
  cape.rotation.y = Math.PI;
  const capeFoldL = add(body, new THREE.ShapeGeometry(new THREE.Shape().setFromPoints([new THREE.Vector2(-.2,1.72),new THREE.Vector2(-.35,.46),new THREE.Vector2(-.08,.4)])), clothLight, [0,0,-.275]);
  capeFoldL.rotation.y = Math.PI;
  const apronShape = new THREE.Shape();
  apronShape.moveTo(-.26, 1.34); apronShape.lineTo(.26, 1.34); apronShape.lineTo(.32, .46); apronShape.quadraticCurveTo(0, .36, -.32, .46); apronShape.closePath();
  add(body, new THREE.ShapeGeometry(apronShape, 8), clothLight, [0,0,.265]);
  const sashShape = new THREE.Shape();
  sashShape.moveTo(.20,1.32); sashShape.lineTo(.30,1.31); sashShape.lineTo(.16,.52); sashShape.lineTo(.02,.42); sashShape.lineTo(.12,.88); sashShape.closePath();
  add(body, new THREE.ShapeGeometry(sashShape, 6), red, [0,0,.28]);
  // Helmetless face and tied red crest match the selected concept while leaving the face readable.
  add(body, new THREE.CylinderGeometry(.12,.14,.18,12), leather, [0,1.99,0]);
  add(body, new THREE.SphereGeometry(.19,16,12), skin, [0,2.16,.015], [.84,1.12,.82]);
  add(body, new THREE.SphereGeometry(.16,14,10,0,Math.PI*2,0,Math.PI*.55), shadow, [0,2.28,-.035], [1.1,.68,.98]);
  for (const side of [-1,1]) {
    add(body, new THREE.SphereGeometry(.025,8,6), shadow, [side*.073,2.18,.166], [1,.55,.45]);
    add(body, new THREE.SphereGeometry(.026,9,6), leather, [side*.12,2.09,.108], [1,.7,.7]);
  }
  add(body, new THREE.ConeGeometry(.045,.16,7), skin, [0,2.12,.17], [1,1,.75], [Math.PI,0,0]);
  add(body, new THREE.CapsuleGeometry(.11,.23,4,8), leather, [0,2.02,.09], [1,.55,.8]);
  const crestShape = new THREE.Shape();
  crestShape.moveTo(-.05,0); crestShape.quadraticCurveTo(.02,.24,.28,.40); crestShape.quadraticCurveTo(.62,.62,.98,.48);
  crestShape.quadraticCurveTo(.72,.38,.50,.34); crestShape.quadraticCurveTo(.20,.24,.13,-.02); crestShape.closePath();
  const crest = add(body, new THREE.ExtrudeGeometry(crestShape,{depth:.08,bevelEnabled:true,bevelSegments:2,bevelSize:.025,bevelThickness:.02}),red,[.02,2.25,-.10]);
  crest.rotation.y = -.12;
  // Rounded shoulders, full gauntlets, long skirt plates and greaves mask every limb transition.
  for (const side of [-1,1]) {
    const shoulder = add(body, new THREE.SphereGeometry(.28,12,9), steel, [side*.43,1.78,0], [1.2,.8,1.05], [0,0,side*.12]);
    add(body, new THREE.SphereGeometry(.24,12,8), edge, [side*.49,1.8,.06], [1.12,.26,1.05]);
    const upper = add(body, new THREE.CapsuleGeometry(.145,.40,5,10), cloth, [side*.49,1.46,.015], [1,1,1], [0,0,side*.15]);
    add(body, new THREE.CapsuleGeometry(.18,.36,5,10), steel, [side*.55,1.13,.035], [1,.92,1]);
    add(body, new THREE.TorusGeometry(.155,.045,7,14), edge, [side*.55,.96,.03], [1,1,1], [Math.PI/2,0,0]);
    add(body, new THREE.CapsuleGeometry(.155,.40,5,10), leather, [side*.21,.79,0]);
    add(body, new THREE.SphereGeometry(.19,10,8), steel, [side*.21,.50,.025], [1.04,.66,1.1]);
    add(body, new THREE.CapsuleGeometry(.17,.43,5,10), steel, [side*.21,.28,.02], [1,.94,1]);
    add(body, new THREE.BoxGeometry(.36,.14,.51), darkSteel, [side*.21,.075,.09], [1,1,1], [-.05,0,0]);
    // layered fauld plates overlap the hip and knee so the silhouette reads as one armored sculpture
    const skirt = add(body, armorShape(.32,.66), darkSteel, [side*.22,1.13,.18]);
    add(body, new THREE.SphereGeometry(.08,8,6), edge, [side*.21,1.13,.27], [1,.82,.5]);
  }
  add(body, new THREE.TorusGeometry(.31,.055,8,20), leather, [0,1.34,.03], [1,1,1], [Math.PI/2,0,0]);
  add(body, new THREE.BoxGeometry(.18,.17,.10), edge, [0,1.34,.30]);
  // Broad-backed greatsword, mounted directly in the gauntlet so it cannot float away.
  const sword = new THREE.Group();
  sword.position.set(.68,1.18,.10); sword.rotation.z = -.14; body.add(sword);
  add(sword,new THREE.CylinderGeometry(.042,.05,.35,9),leather,[0,.11,0]);
  add(sword,new THREE.BoxGeometry(.43,.075,.10),edge,[0,-.08,0]);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-.10,-.08); bladeShape.lineTo(.10,-.08); bladeShape.lineTo(.15,-.85); bladeShape.lineTo(.04,-1.12); bladeShape.lineTo(-.04,-1.12); bladeShape.lineTo(-.15,-.85); bladeShape.closePath();
  const blade = add(sword,new THREE.ExtrudeGeometry(bladeShape,{depth:.07,bevelEnabled:true,bevelSegments:2,bevelSize:.025,bevelThickness:.018}),steel,[0,0,.02]);
  const fuller = add(sword,new THREE.BoxGeometry(.035,.72,.012),edge,[0,-.50,.095]); fuller.userData.noOutline = true;
  add(sword,new THREE.SphereGeometry(.09,8,6),edge,[0,.30,0]);
  const ring = new THREE.Mesh(new THREE.RingGeometry(.72,.84,32),new THREE.MeshBasicMaterial({color:0x6ea9ff,transparent:true,opacity:.58,side:THREE.DoubleSide,depthWrite:false}));
  ring.rotation.x=-Math.PI/2; ring.position.y=.035; group.add(ring);
  return { group, parts: { ring }, height: 2.55, sculpted: true, sculpt: { sword, cape } };
}

export function attachApexArmor(model) {
  if(!model?.group)return null;
  if(model.apexArmor){model.apexArmor.visible=true;return model.apexArmor;}
  const armor=new THREE.Group();
  const shell=new THREE.MeshStandardMaterial({color:0x334b68,metalness:.82,roughness:.28,emissive:0x245b83,emissiveIntensity:.35});
  const edge=new THREE.MeshStandardMaterial({color:0x8beaff,metalness:.62,roughness:.22,emissive:0x38cfff,emissiveIntensity:1.15});
  const plate=(geometry,material,x,y,z,rx=0,ry=0,rz=0)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);mesh.castShadow=true;mesh.receiveShadow=true;armor.add(mesh);};
  plate(new THREE.OctahedronGeometry(.34,0),shell,-.46,1.42,.02,0,0,-.28);
  plate(new THREE.OctahedronGeometry(.34,0),shell,.46,1.42,.02,0,0,.28);
  plate(new THREE.BoxGeometry(.44,.38,.18),shell,0,1.18,.22,-.12,0,0);
  plate(new THREE.BoxGeometry(.5,.055,.22),edge,0,1.38,.32,0,0,0);
  plate(new THREE.ConeGeometry(.13,.9,4),shell,-.25,1.43,-.22,0,0,-.72);
  plate(new THREE.ConeGeometry(.13,.9,4),shell,.25,1.43,-.22,0,0,.72);
  plate(new THREE.BoxGeometry(.06,.72,.06),edge,-.38,1.42,-.16,0,0,-.65);
  plate(new THREE.BoxGeometry(.06,.72,.06),edge,.38,1.42,-.16,0,0,.65);
  model.group.add(armor);
  model.apexArmor=armor;
  return armor;
}

export function makeChampionModel(heroId) {
  let m;
  let deco = null;
  switch (heroId) {
    case 'ezreal':
      m = makeHumanoid({ color: 0x315a73, accent: 0xb18a48, skin: 0xc6a180, weapon: 'gauntlet', cape: 0x20394b, trim: 0xa98a52, heroStyle: true, eyeColor: 0x4d91bd });
      deco = dressEzreal(m);
      break;
    case 'teemo':
      m = makeHumanoid({ color: 0x435d39, accent: 0x9f4a43, skin: 0xc6a888, weapon: 'blowgun', trim: 0x87413a, heroStyle: true, eyeColor: 0x6a9b42 });
      deco = dressTeemo(m);
      break;
    case 'lux':
      m = makeHumanoid({ color: 0xb8b39f, accent: 0xd5c9a6, skin: 0xd0ad8f, weapon: 'staff', cape: 0x526579, trim: 0xb8a06c, heroStyle: true, eyeColor: 0x6e8fb1 });
      deco = dressLux(m);
      break;
    case 'garen':
      m = makeSculptedGaren();
      break;
    case 'ashe':
      m = makeHumanoid({ color: 0x667e8e, accent: 0xaec6cc, skin: 0xc9ac95, weapon: 'bow', cape: 0x344a61, trim: 0x89adb8, heroStyle: true, eyeColor: 0x6b9fc1 });
      deco = dressAshe(m); break;
    case 'jinx':
      m = makeHumanoid({ color: 0x46636a, accent: 0xa34f68, skin: 0xcaa994, weapon: 'gauntlet', cape: 0x253643, trim: 0x944b61, heroStyle: true, eyeColor: 0x8a518a });
      deco = dressJinx(m); break;
    case 'ahri':
      m = makeHumanoid({ color: 0xc4b9a8, accent: 0xa35261, skin: 0xd0b29b, weapon: 'staff', cape: 0x613948, trim: 0xb18c5e, heroStyle: true, eyeColor: 0x6a9ca8 });
      deco = dressAhri(m); break;
    case 'annie':
      m = makeHumanoid({ color: 0xb0907d, accent: 0x5b4665, skin: 0xd0ac91, weapon: 'staff', cape: 0x51405b, trim: 0xb6643c, heroStyle: true, eyeColor: 0x6b514a });
      deco = dressAnnie(m); break;
    case 'leona':
      m = makeHumanoid({ color: 0x795149, accent: 0xb08d4c, skin: 0xc8a68e, weapon: 'sword', cape: 0x632f31, trim: 0xaeb5b2, heroStyle: true, eyeColor: 0x8a562e });
      deco = dressLeona(m); break;
    case 'pyke':
      m = makeHumanoid({ color: 0x29343b, accent: 0x3d938b, skin: 0x788b86, weapon: 'blade', cape: 0x202d33, trim: 0x3d938b, dark: true, glow: 0x43d8c6, heroStyle: true, eyeColor: 0x43d8c6 });
      deco = dressPyke(m); break;
    default:
      m = makeHumanoid({});
  }
  finishHeroMaterials(m.group);
  // Adult heroes use longer limb proportions and smaller heads; retain the readable child scale for Teemo/Annie.
  if (!m.sculpted && heroId !== 'teemo' && heroId !== 'annie') {
    m.group.scale.multiplyScalar(1.08);
    m.parts.body.position.y = 1.28;
    m.parts.head.position.y = 2.28;
    m.parts.head.scale.multiplyScalar(0.82);
    for (const leg of [m.parts.legL, m.parts.legR]) {
      leg.scale.y = 1.12;
      leg.position.y = 0.95;
    }
    m.parts.armL.position.y = 1.8;
    m.parts.armR.position.y = 1.8;
    m.parts.bodyHomeY = m.parts.body.position.y;
    m.parts.headHomeY = m.parts.head.position.y;
    m.height *= 1.1;
  }
  // Remove ink outlines from the hero roster; shaped armor, material and light now define the silhouette.
  // 英雄脚下的光圈（LOL 式的选中/身份标识）
  const ringColor = { ezreal: 0x55c9ff, teemo: 0x8cdb55, lux: 0xffe99a, garen: 0x6ea9ff, ashe: 0x9cecff, jinx: 0xff69bc, ahri: 0xf69ac0, annie: 0xff873c, leona: 0xffc64f, pyke: 0x43d8c6 }[heroId] || 0x0ac8b9;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.72, 0.86, 32),
    new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  ring.userData.fake = true;
  ring.renderOrder = 2;
  m.group.add(ring);
  m.parts.ring = ring;
  m.deco = deco;
  m.heroId = heroId;
  enableShadows(m.group); // 装饰部件也要投影
  return m;
}
