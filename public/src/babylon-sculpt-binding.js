import {
  Color3,
  Mesh,
  Quaternion,
  TransformNode,
  Vector3,
  VertexData,
  VertexBuffer,
} from '@babylonjs/core';

const DEFORM_BONES = new Set([
  'hips', 'spine', 'chest', 'neck', 'head',
  'upperarml', 'upperarmr', 'lowerarml', 'lowerarmr', 'wristl', 'wristr', 'handl', 'handr', 'handslotl', 'handslotr',
  'upperlegl', 'upperlegr', 'lowerlegl', 'lowerlegr', 'footl', 'footr', 'toel', 'toer',
]);
const normalizedName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

function boneSegments(root, skeleton) {
  root.computeWorldMatrix(true);
  return skeleton.bones.map((bone, index) => ({ bone, index, name: normalizedName(bone.name) }))
    .filter(({ name }) => DEFORM_BONES.has(name))
    .map(({ bone, index, name }) => {
      // Babylon bone absolute positions are already in the skeleton's local frame,
      // matching the sculpt vertices after the outer character root is removed.
      const start = bone.getAbsolutePosition();
      const child = bone.children.find((node) => DEFORM_BONES.has(normalizedName(node.name)));
      const end = child ? child.getAbsolutePosition()
        : name === 'head' ? start.add(new Vector3(0, 0.48, 0)) : start.clone();
      return { index, start, end };
    });
}

function createWeights(positions, segments, sigma = 0.115) {
  const count = positions.length / 3;
  const indices = new Float32Array(count * 4);
  const weights = new Float32Array(count * 4);
  const candidates = Array.from({ length: 4 }, () => ({ distance: Infinity, index: 0 }));
  const sigmaSq = sigma * sigma;
  for (let vertex = 0; vertex < count; vertex++) {
    const x = positions[vertex * 3], y = positions[vertex * 3 + 1], z = positions[vertex * 3 + 2];
    for (let slot = 0; slot < 4; slot++) candidates[slot] = { distance: Infinity, index: 0 };
    for (const segment of segments) {
      const vx = x - segment.start.x, vy = y - segment.start.y, vz = z - segment.start.z;
      const t = segment.lengthSq > 1e-8
        ? Math.max(0, Math.min(1, (vx * segment.ax + vy * segment.ay + vz * segment.az) / segment.lengthSq)) : 0;
      const dx = vx - segment.ax * t, dy = vy - segment.ay * t, dz = vz - segment.az * t;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance >= candidates[3].distance) continue;
      let slot = 3;
      while (slot > 0 && distance < candidates[slot - 1].distance) {
        candidates[slot] = candidates[slot - 1]; slot--;
      }
      candidates[slot] = { distance, index: segment.index };
    }
    let sum = 0;
    for (let slot = 0; slot < 4; slot++) {
      const candidate = candidates[slot];
      const weight = Math.exp(-candidate.distance / (2 * sigmaSq));
      indices[vertex * 4 + slot] = candidate.index;
      weights[vertex * 4 + slot] = weight;
      sum += weight;
    }
    if (sum > 0) for (let slot = 0; slot < 4; slot++) weights[vertex * 4 + slot] /= sum;
    else weights[vertex * 4] = 1;
  }
  return { indices, weights };
}

function transformBounds(meshes) {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
    const vertices = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!vertices) continue;
    const matrix = mesh.getWorldMatrix();
    for (let i = 0; i < vertices.length; i += 3) {
      const p = Vector3.TransformCoordinates(new Vector3(vertices[i], vertices[i + 1], vertices[i + 2]), matrix);
      min.set(Math.min(min.x, p.x), Math.min(min.y, p.y), Math.min(min.z, p.z));
      max.set(Math.max(max.x, p.x), Math.max(max.y, p.y), Math.max(max.z, p.z));
    }
  }
  return { min, max };
}

function captureCurrentBindPose(skeleton) {
  // The sculpt bodies are authored in a relaxed game-ready pose, while KayKit's
  // source rigs bind in a different A/T pose. Keep each linked bone's current
  // local pose and recalculate its inverse bind matrix so the sculpt starts
  // undeformed in the selected idle pose, matching the Three.js binder path.
  for (const bone of skeleton.bones) {
    bone.updateMatrix(bone.getLocalMatrix().clone(), true, false);
  }
  skeleton.prepare(true);
}

// Give the selected continuous sculpt mesh weights against the existing game rig.
// This preserves one cohesive surface while KayKit's skeleton supplies locomotion and attacks.
export function bindSculptToBabylonRig({ scene, root, skeleton, sourceRoot, sourceMeshes, targetHeight = 2.18 }) {
  if (!sourceMeshes?.length) throw new Error('Sculpt GLB contains no source mesh.');
  const deformRoot = new TransformNode('Garen_Sculpt_Transform', scene);
  deformRoot.parent = root;
  deformRoot.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), -Math.PI / 2);
  if (sourceRoot) sourceRoot.parent = deformRoot;
  else for (const source of sourceMeshes) source.parent = deformRoot;
  root.computeWorldMatrix(true);
  let bounds = transformBounds(sourceMeshes);
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height < 0.01) throw new Error('Sculpt GLB has invalid height.');
  deformRoot.scaling.setAll(targetHeight / height);
  deformRoot.computeWorldMatrix(true);
  bounds = transformBounds(sourceMeshes);
  const rootInverse = root.getWorldMatrix().clone().invert();
  const localMin = Vector3.TransformCoordinates(bounds.min, rootInverse);
  const localMax = Vector3.TransformCoordinates(bounds.max, rootInverse);
  deformRoot.position.x -= (localMin.x + localMax.x) * 0.5;
  deformRoot.position.y -= localMin.y;
  deformRoot.position.z -= (localMin.z + localMax.z) * 0.5;
  deformRoot.computeWorldMatrix(true);
  root.computeWorldMatrix(true);

  captureCurrentBindPose(skeleton);
  const segments = boneSegments(root, skeleton);
  if (segments.length < 10) throw new Error(`Expected a humanoid rig; found ${segments.length} deform bones.`);
  for (const segment of segments) {
    segment.ax = segment.end.x - segment.start.x;
    segment.ay = segment.end.y - segment.start.y;
    segment.az = segment.end.z - segment.start.z;
    segment.lengthSq = segment.ax ** 2 + segment.ay ** 2 + segment.az ** 2;
  }

  const rigInverse = root.getWorldMatrix().clone().invert();
  const boundMeshes = [];
  for (const source of sourceMeshes) {
    const sourcePositions = source.getVerticesData(VertexBuffer.PositionKind);
    if (!sourcePositions || sourcePositions.length < 24) continue;
    source.computeWorldMatrix(true);
    const sourceWorld = source.getWorldMatrix();
    const positions = new Float32Array(sourcePositions.length);
    const sourceNormals = source.getVerticesData(VertexBuffer.NormalKind);
    const normals = sourceNormals ? new Float32Array(sourceNormals.length) : new Float32Array(sourcePositions.length);
    for (let i = 0; i < sourcePositions.length; i += 3) {
      const p = Vector3.TransformCoordinates(new Vector3(sourcePositions[i], sourcePositions[i + 1], sourcePositions[i + 2]), sourceWorld);
      Vector3.TransformCoordinatesToRef(p, rigInverse, p);
      positions[i] = p.x; positions[i + 1] = p.y; positions[i + 2] = p.z;
      if (sourceNormals) {
        const n = Vector3.TransformNormal(new Vector3(sourceNormals[i], sourceNormals[i + 1], sourceNormals[i + 2]), sourceWorld);
        Vector3.TransformNormalToRef(n, rigInverse, n);
        n.normalize();
        normals[i] = n.x; normals[i + 1] = n.y; normals[i + 2] = n.z;
      }
    }
    const sourceIndices = Array.from(source.getIndices() || []);
    if (!sourceNormals) VertexData.ComputeNormals(positions, sourceIndices, normals);
    const { indices, weights } = createWeights(positions, segments);
    const mesh = new Mesh(`Garen_Sculpted_${source.name}`, scene);
    mesh.parent = root;
    mesh.setVerticesData(VertexBuffer.PositionKind, positions, false, 3);
    if (normals) mesh.setVerticesData(VertexBuffer.NormalKind, normals, false, 3);
    const uvs = source.getVerticesData(VertexBuffer.UVKind);
    if (uvs) mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(uvs), false, 2);
    const colors = source.getVerticesData(VertexBuffer.ColorKind);
    if (colors) mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(colors), false, colors.length / (positions.length / 3));
    mesh.setIndices(sourceIndices);
    mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, indices, false, 4);
    mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, weights, false, 4);
    mesh.skeleton = skeleton;
    mesh.computeBonesUsingShaders = true;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    const sourceMaterial = source.material;
    const material = sourceMaterial?.clone?.(`${mesh.name}_surface`);
    if (material) {
      if ('albedoColor' in material) {
        material.albedoColor = Color3.White();
        material.roughness = 0.78;
        material.metallic = 0.1;
      }
      if ('useVertexColors' in material) material.useVertexColors = Boolean(colors);
      material.backFaceCulling = false;
      mesh.material = material;
    } else mesh.material = sourceMaterial;
    boundMeshes.push(mesh);
  }
  if (!boundMeshes.length) throw new Error('No sculpt geometry was suitable for skin binding.');
  for (const source of sourceMeshes) source.dispose(false, false);
  const handAnchor = (side) => {
    const names = new Set([`wrist${side}`, `hand${side}`, `handslot${side}`]);
    const boneIndices = new Set(skeleton.bones.map((bone, index) => ({ name: normalizedName(bone.name), index }))
      .filter(({ name }) => names.has(name)).map(({ index }) => index));
    const anchor = Vector3.Zero(); let total = 0;
    for (const mesh of boundMeshes) {
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
      const indices = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
      const weights = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
      if (!positions || !indices || !weights) continue;
      for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        let influence = 0;
        for (let slot = 0; slot < 4; slot++) if (boneIndices.has(indices[vertex * 4 + slot])) influence += weights[vertex * 4 + slot];
        if (influence < 0.18) continue;
        anchor.x += positions[vertex * 3] * influence;
        anchor.y += positions[vertex * 3 + 1] * influence;
        anchor.z += positions[vertex * 3 + 2] * influence;
        total += influence;
      }
    }
    return total > 0 ? anchor.scale(1 / total) : null;
  };
  return {
    root: deformRoot,
    meshes: boundMeshes,
    vertices: boundMeshes.reduce((sum, mesh) => sum + (mesh.getTotalVertices() || 0), 0),
    deformBones: segments.length,
    handAnchors: { left: handAnchor('l'), right: handAnchor('r') },
  };
}
