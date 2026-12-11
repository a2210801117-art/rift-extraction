import * as THREE from 'three';

const DEFORM_BONES = new Set([
  'hips', 'spine', 'chest', 'neck', 'head',
  'upperarml', 'upperarmr', 'lowerarml', 'lowerarmr', 'wristl', 'wristr', 'handl', 'handr', 'handslotl', 'handslotr',
  'upperlegl', 'upperlegr', 'lowerlegl', 'lowerlegr', 'footl', 'footr', 'toel', 'toer',
]);

const normalizedName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

function boneSegments(root, skeleton) {
  root.updateMatrixWorld(true);
  const active = skeleton.bones
    .map((bone, index) => ({ bone, index, name: normalizedName(bone.name) }))
    .filter(({ name }) => DEFORM_BONES.has(name));
  return active.map(({ bone, index, name }) => {
    const start = root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const child = bone.children.find((node) => node.isBone && DEFORM_BONES.has(normalizedName(node.name)));
    const end = child
      ? root.worldToLocal(child.getWorldPosition(new THREE.Vector3()))
      : name === 'head' ? start.clone().add(new THREE.Vector3(0, 0.48, 0))
        : start.clone();
    return { index, start, end };
  });
}

function addSkinWeights(geometry, segments, sigma = 0.115) {
  const position = geometry.getAttribute('position');
  const indices = new Uint16Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const candidates = new Array(4);
  const sigmaSq = sigma * sigma;

  for (let vertex = 0; vertex < position.count; vertex++) {
    const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
    for (let slot = 0; slot < 4; slot++) candidates[slot] = { distance: Infinity, index: 0 };
    for (const segment of segments) {
      const ax = segment.ax, ay = segment.ay, az = segment.az;
      const lengthSq = segment.lengthSq;
      const vx = x - segment.start.x, vy = y - segment.start.y, vz = z - segment.start.z;
      const t = lengthSq > 1e-8 ? THREE.MathUtils.clamp((vx * ax + vy * ay + vz * az) / lengthSq, 0, 1) : 0;
      const dx = vx - ax * t, dy = vy - ay * t, dz = vz - az * t;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (distanceSq >= candidates[3].distance) continue;
      let slot = 3;
      while (slot > 0 && distanceSq < candidates[slot - 1].distance) {
        candidates[slot] = candidates[slot - 1];
        slot--;
      }
      candidates[slot] = { distance: distanceSq, index: segment.index };
    }

    let total = 0;
    for (let slot = 0; slot < 4; slot++) {
      const c = candidates[slot];
      const weight = Math.exp(-c.distance / (2 * sigmaSq));
      indices[vertex * 4 + slot] = c.index;
      weights[vertex * 4 + slot] = weight;
      total += weight;
    }
    if (total > 0) {
      for (let slot = 0; slot < 4; slot++) weights[vertex * 4 + slot] /= total;
    } else {
      weights[vertex * 4] = 1;
    }
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
}

// Bind an authored single-surface concept mesh to the game's existing idle-pose skeleton.
// This keeps the detailed surface while letting the regular locomotion and combat clips move it.
export function bindSculptToHero(root, skeleton, sculptScene) {
  const sourceMeshes = [];
  sculptScene.traverse((node) => { if (node.isMesh && node.geometry?.getAttribute('position')) sourceMeshes.push(node); });
  if (!sourceMeshes.length) throw new Error('Sculpt GLB contains no mesh.');

  root.add(sculptScene);
  root.updateMatrixWorld(true);
  // Convert each source mesh from its own world matrix through the sculpture's
  // local frame. Inverting the rig root world matrix here amplified root scale
  // (the KayKit GLB is authored in centimeters) and left the bound body tens of
  // meters away from the hero after the final runtime fit.
  const sourceToRig = (source) => sculptScene.matrix.clone().multiply(
    sculptScene.matrixWorld.clone().invert().multiply(source.matrixWorld),
  );
  const stand = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  const facingDegrees = Number(new URLSearchParams(location.search).get('sculptYaw') || 0);
  const faceForward = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    THREE.MathUtils.degToRad(Number.isFinite(facingDegrees) ? facingDegrees : 0),
  );
  sculptScene.quaternion.copy(faceForward).multiply(stand);
  sculptScene.updateMatrixWorld(true);
  const initialBounds = new THREE.Box3();
  for (const source of sourceMeshes) {
    source.geometry.computeBoundingBox();
    initialBounds.union(source.geometry.boundingBox.clone().applyMatrix4(sourceToRig(source)));
  }
  const height = initialBounds.max.y - initialBounds.min.y;
  if (!Number.isFinite(height) || height < 0.01) throw new Error('Sculpt GLB has invalid height.');
  const rootScaleY = root.getWorldScale(new THREE.Vector3()).y;
  const scale = 2.18 / (height * rootScaleY);
  sculptScene.scale.multiplyScalar(scale);
  sculptScene.position.set(
    -(initialBounds.min.x + initialBounds.max.x) * 0.5 * scale,
    -initialBounds.min.y * scale,
    -(initialBounds.min.z + initialBounds.max.z) * 0.5 * scale,
  );
  sculptScene.updateMatrixWorld(true);

  const segments = boneSegments(root, skeleton);
  if (segments.length < 10) throw new Error(`Expected a humanoid rig; found ${segments.length} deform bones.`);
  for (const segment of segments) {
    segment.ax = segment.end.x - segment.start.x;
    segment.ay = segment.end.y - segment.start.y;
    segment.az = segment.end.z - segment.start.z;
    segment.lengthSq = segment.ax * segment.ax + segment.ay * segment.ay + segment.az * segment.az;
  }
  // The sculpture is authored in the idle stance, so create matching inverse bind
  // matrices from this exact pose while still sharing the animated bone objects.
  const sculptSkeleton = new THREE.Skeleton(
    skeleton.bones,
    skeleton.bones.map((bone) => bone.matrixWorld.clone().invert()),
  );
  const result = [];
  for (const source of sourceMeshes) {
    const vertexCount = source.geometry.getAttribute('position').count;
    if (vertexCount < 8) continue;
    const geometry = source.geometry.clone();
    geometry.applyMatrix4(sourceToRig(source));
    geometry.computeVertexNormals();
    addSkinWeights(geometry, segments);
    const materials = (Array.isArray(source.material) ? source.material : [source.material]).map((material) => {
      const copy = material.clone();
      copy.color?.setHex(0xffffff);
      copy.vertexColors = Boolean(geometry.getAttribute('color'));
      // The painted scan already carries its silver/gold highlights in COLOR_0.
      // Keep runtime reflections restrained so each engine does not add a second
      // layer of white hotspots over the authored color field.
      copy.roughness = 0.9;
      copy.metalness = 0.035;
      copy.flatShading = false;
      copy.needsUpdate = true;
      return copy;
    });
    const mesh = new THREE.SkinnedMesh(geometry, materials.length === 1 ? materials[0] : materials);
    mesh.name = `Garen_Sculpted_${source.name}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(sculptSkeleton, mesh.matrixWorld);
    result.push({ mesh, vertices: vertexCount });
  }
  root.remove(sculptScene);
  const handAnchor = (side) => {
    const names = new Set([`wrist${side}`, `hand${side}`, `handslot${side}`]);
    const indices = new Set(skeleton.bones
      .map((bone, index) => ({ name: normalizedName(bone.name), index }))
      .filter(({ name }) => names.has(name))
      .map(({ index }) => index));
    const sum = new THREE.Vector3();
    let total = 0;
    for (const { mesh } of result) {
      const position = mesh.geometry.getAttribute('position');
      const skinIndex = mesh.geometry.getAttribute('skinIndex');
      const skinWeight = mesh.geometry.getAttribute('skinWeight');
      for (let vertex = 0; vertex < position.count; vertex++) {
        let weight = 0;
        for (let slot = 0; slot < 4; slot++) {
          if (indices.has(skinIndex.getComponent(vertex, slot))) weight += skinWeight.getComponent(vertex, slot);
        }
        if (weight < 0.18) continue;
        sum.x += position.getX(vertex) * weight;
        sum.y += position.getY(vertex) * weight;
        sum.z += position.getZ(vertex) * weight;
        total += weight;
      }
    }
    return total > 0 ? sum.multiplyScalar(1 / total) : null;
  };
  const normalization = {
    rotation: sculptScene.quaternion.clone(),
    position: sculptScene.position.clone(),
    scale: sculptScene.scale.clone(),
  };
  return {
    meshes: result,
    vertices: result.reduce((sum, item) => sum + item.vertices, 0),
    bones: segments.length,
    handAnchors: { left: handAnchor('l'), right: handAnchor('r') },
    normalization,
  };
}
