import {
  Color3,
  Matrix,
  Mesh,
  Space,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core';

// Fit a separate weapon GLB to the closest weighted hand anchor, then follow
// that wrist in root-local space while preserving the weapon's vertex paint.
export function bindWeaponToBabylonRig({ scene, root, skeleton, sourceRoot, sourceMeshes, normalization, anchors }) {
  if (!sourceMeshes.length || (!anchors.left && !anchors.right)) return null;
  const weaponFit = new TransformNode('Garen_Warhammer_Normalization', scene);
  weaponFit.parent = root;
  weaponFit.rotationQuaternion = normalization.rotationQuaternion?.clone() || null;
  if (!weaponFit.rotationQuaternion) weaponFit.rotation.copyFrom(normalization.rotation);
  weaponFit.scaling.copyFrom(normalization.scaling);
  weaponFit.position.copyFrom(normalization.position);
  sourceRoot.parent = weaponFit;
  root.computeWorldMatrix(true);
  const rootInverse = root.getWorldMatrix().clone().invert();
  const chunks = [];
  const wristBySide = {
    left: skeleton.bones.find((bone) => bone.name.toLowerCase().replace(/[^a-z0-9]/g, '') === 'wristl'),
    right: skeleton.bones.find((bone) => bone.name.toLowerCase().replace(/[^a-z0-9]/g, '') === 'wristr'),
  };
  const nearestBySide = { left: { distance: Infinity, point: null }, right: { distance: Infinity, point: null } };
  for (const source of sourceMeshes) {
    source.computeWorldMatrix(true);
    const world = source.getWorldMatrix();
    const raw = source.getVerticesData(VertexBuffer.PositionKind);
    if (!raw) continue;
    const positions = new Float32Array(raw.length);
    const normalsRaw = source.getVerticesData(VertexBuffer.NormalKind);
    const normals = normalsRaw ? new Float32Array(normalsRaw.length) : null;
    for (let i = 0; i < raw.length; i += 3) {
      const p = Vector3.TransformCoordinates(new Vector3(raw[i], raw[i + 1], raw[i + 2]), world);
      Vector3.TransformCoordinatesToRef(p, rootInverse, p);
      positions.set([p.x, p.y, p.z], i);
      if (normals && normalsRaw) {
        const n = Vector3.TransformNormal(new Vector3(normalsRaw[i], normalsRaw[i + 1], normalsRaw[i + 2]), world);
        Vector3.TransformNormalToRef(n, rootInverse, n); n.normalize();
        normals.set([n.x, n.y, n.z], i);
      }
      for (const side of ['left', 'right']) {
        // Use the animated wrist pivot itself as the grip target. The sculpt's
        // weighted hand centroid can sit well away from the rig wrist when the
        // source pose and KayKit's bind pose differ.
        const anchor = wristBySide[side]?.getAbsolutePosition() || anchors?.[side];
        if (!anchor) continue;
        const distance = Vector3.DistanceSquared(p, anchor);
        if (distance < nearestBySide[side].distance) nearestBySide[side] = { distance, point: p.clone() };
      }
    }
    chunks.push({ source, positions, normals });
  }
  const side = ['left', 'right'].filter((name) => nearestBySide[name].point)
    .sort((a, b) => nearestBySide[a].distance - nearestBySide[b].distance)[0];
  if (!side) return null;
  const wristName = `wrist${side === 'left' ? 'l' : 'r'}`;
  const wrist = wristBySide[side];
  const anchor = wrist?.getAbsolutePosition() || anchors?.[side];
  const nearest = nearestBySide[side];
  if (!wrist) return null;
  const offset = anchor.subtract(nearest.point);
  const bindRotation = wrist.getRotationQuaternion(Space.WORLD, root).clone();
  const inverseBindMatrix = Matrix.Identity();
  bindRotation.conjugate().toRotationMatrix(inverseBindMatrix);
  const pivot = new TransformNode('Garen_Warhammer_Hand_Pivot', scene);
  pivot.parent = root;
  pivot.position.copyFrom(wrist.getAbsolutePosition());
  pivot.rotationQuaternion = bindRotation.clone();
  const output = [];
  for (const { source, positions, normals } of chunks) {
    for (let i = 0; i < positions.length; i += 3) {
      const p = new Vector3(positions[i] + offset.x - anchor.x, positions[i + 1] + offset.y - anchor.y, positions[i + 2] + offset.z - anchor.z);
      Vector3.TransformCoordinatesToRef(p, inverseBindMatrix, p);
      positions.set([p.x, p.y, p.z], i);
      if (normals) {
        const n = new Vector3(normals[i], normals[i + 1], normals[i + 2]);
        Vector3.TransformNormalToRef(n, inverseBindMatrix, n); n.normalize();
        normals.set([n.x, n.y, n.z], i);
      }
    }
    const mesh = new Mesh(`Garen_Warhammer_${source.name}`, scene);
    mesh.parent = pivot;
    mesh.setVerticesData(VertexBuffer.PositionKind, positions, false, 3);
    if (normals) mesh.setVerticesData(VertexBuffer.NormalKind, normals, false, 3);
    const uvs = source.getVerticesData(VertexBuffer.UVKind);
    if (uvs) mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(uvs), false, 2);
    const colors = source.getVerticesData(VertexBuffer.ColorKind);
    if (colors) mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(colors), false, colors.length / (positions.length / 3));
    mesh.setIndices(Array.from(source.getIndices() || []));
    mesh.material = source.material?.clone?.(`${mesh.name}_vertex_color`) || source.material;
    if (mesh.material && 'useVertexColors' in mesh.material) mesh.material.useVertexColors = Boolean(colors);
    if (mesh.material && 'albedoColor' in mesh.material) mesh.material.albedoColor = Color3.White();
    mesh.receiveShadows = true; mesh.isPickable = false;
    output.push(mesh);
    source.dispose(false, false);
  }
  const updatePose = () => {
    pivot.position.copyFrom(wrist.getAbsolutePosition());
    pivot.rotationQuaternion.copyFrom(wrist.getRotationQuaternion(Space.WORLD, root));
  };
  scene.onBeforeRenderObservable.add(updatePose);
  updatePose();
  output.fit = { hand: side, distance: Math.sqrt(nearest.distance) };
  return output;
}
