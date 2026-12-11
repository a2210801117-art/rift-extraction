import { AnimationGroup, Quaternion, Vector3 } from '@babylonjs/core';

const clipDefinitions = {
  Teemo_Basic_Attack: {
    frames: 16,
    bones: {
      spine_03: [Vector3.Up(), [[0, 0], [3, -0.04], [6, -0.10], [9, 0.04], [13, 0.02], [16, 0]]],
      clavicle_r: [Vector3.Right(), [[0, 0], [3, -0.08], [6, -0.16], [9, -0.08], [16, 0]]],
      upperarm_r: [Vector3.Forward(), [[0, 0], [2, -0.30], [5, -1.02], [7, -1.30], [9, -0.92], [12, -0.38], [16, 0]]],
      lowerarm_r: [Vector3.Forward(), [[0, 0], [3, 0.12], [6, 0.31], [8, 0.22], [11, 0.08], [16, 0]]],
      hand_r: [Vector3.Right(), [[0, 0], [5, 0.03], [7, -0.08], [10, 0.04], [16, 0]]],
      upperarm_l: [Vector3.Forward(), [[0, 0], [3, 0.12], [6, 0.28], [9, 0.18], [13, 0.04], [16, 0]]],
      lowerarm_l: [Vector3.Forward(), [[0, 0], [5, -0.04], [8, 0.10], [12, 0.03], [16, 0]]],
      head: [Vector3.Right(), [[0, 0], [4, -0.04], [7, -0.10], [10, -0.02], [16, 0]]],
    },
  },
  Teemo_Blinding_Dart: {
    frames: 14,
    bones: {
      spine_03: [Vector3.Right(), [[0, 0], [4, 0.10], [7, 0.13], [8, -0.10], [10, 0.05], [14, 0]]],
      upperarm_r: [Vector3.Forward(), [[0, 0], [3, -0.42], [6, -1.10], [7, -1.28], [8, -1.38], [10, -1.08], [14, 0]]],
      // Keep the elbow open so the blowgun reads as an aimed ranged cast rather
      // than folding down against the body.
      lowerarm_r: [Vector3.Forward(), [[0, 0], [3, -0.04], [6, 0.08], [8, 0.12], [10, 0.08], [14, 0]]],
      hand_r: [Vector3.Forward(), [[0, 0], [6, 0.04], [8, 0.10], [10, 0.04], [14, 0]]],
      upperarm_l: [Vector3.Forward(), [[0, 0], [4, 0.18], [7, 0.32], [8, 0.24], [11, 0.08], [14, 0]]],
      lowerarm_l: [Vector3.Forward(), [[0, 0], [5, 0.06], [8, -0.04], [14, 0]]],
      head: [Vector3.Right(), [[0, 0], [4, 0.05], [8, -0.06], [11, 0.025], [14, 0]]],
    },
  },
  Teemo_Mushroom_Plant: {
    frames: 20,
    bones: {
      pelvis: [Vector3.Right(), [[0, 0], [4, 0.10], [8, 0.22], [12, 0.22], [16, 0.05], [20, 0]]],
      spine_03: [Vector3.Right(), [[0, 0], [4, 0.12], [8, 0.34], [12, 0.32], [16, 0.08], [20, 0]]],
      head: [Vector3.Right(), [[0, 0], [5, 0.08], [10, 0.17], [14, 0.08], [20, 0]]],
      thigh_l: [Vector3.Right(), [[0, 0], [5, -0.28], [10, -0.52], [14, -0.25], [20, 0]]],
      thigh_r: [Vector3.Right(), [[0, 0], [5, -0.28], [10, -0.52], [14, -0.25], [20, 0]]],
      calf_l: [Vector3.Right(), [[0, 0], [5, 0.25], [10, 0.72], [14, 0.28], [20, 0]]],
      calf_r: [Vector3.Right(), [[0, 0], [5, 0.25], [10, 0.72], [14, 0.28], [20, 0]]],
      upperarm_r: [Vector3.Forward(), [[0, 0], [5, -0.22], [9, -0.72], [12, -0.62], [16, -0.16], [20, 0]]],
      lowerarm_r: [Vector3.Forward(), [[0, 0], [5, -0.20], [9, -0.78], [12, -0.70], [16, -0.12], [20, 0]]],
      upperarm_l: [Vector3.Forward(), [[0, 0], [6, 0.16], [10, 0.30], [14, 0.18], [20, 0]]],
    },
  },
  Teemo_Dodge: {
    frames: 12,
    bones: {
      pelvis: [Vector3.Up(), [[0, 0], [3, -0.20], [6, -0.32], [9, 0.12], [12, 0]]],
      spine_03: [Vector3.Up(), [[0, 0], [3, 0.22], [6, 0.36], [9, -0.10], [12, 0]]],
      thigh_l: [Vector3.Right(), [[0, 0], [3, -0.32], [6, -0.50], [9, 0.16], [12, 0]]],
      thigh_r: [Vector3.Right(), [[0, 0], [3, 0.18], [6, 0.30], [9, -0.12], [12, 0]]],
      calf_l: [Vector3.Right(), [[0, 0], [3, 0.40], [6, 0.62], [9, 0.08], [12, 0]]],
      upperarm_l: [Vector3.Forward(), [[0, 0], [3, 0.38], [6, 0.52], [9, -0.12], [12, 0]]],
      upperarm_r: [Vector3.Forward(), [[0, 0], [3, -0.34], [6, -0.46], [9, 0.12], [12, 0]]],
    },
  },
};

const luxClipDefinitions = {
  Lux_Basic_Attack: {
    frames: 16,
    bones: {
      spine: [Vector3.Forward(), [[0, 0], [3, 0.04], [7, 0.08], [9, -0.04], [16, 0]]],
      'upperarm.r': [Vector3.Right(), [[0, 0], [2, 0.28], [5, 1.12], [7, 1.42], [9, 1.02], [12, 0.34], [16, 0]]],
      'lowerarm.r': [Vector3.Right(), [[0, 0], [3, 0.12], [6, 0.50], [9, 0.30], [13, 0.06], [16, 0]]],
      'hand.r': [Vector3.Forward(), [[0, 0], [6, 0.08], [9, -0.06], [16, 0]]],
      'upperarm.l': [Vector3.Right(), [[0, 0], [4, -0.08], [7, -0.20], [11, -0.08], [16, 0]]],
      head: [Vector3.Right(), [[0, 0], [5, 0.025], [8, 0.06], [12, 0.02], [16, 0]]],
    },
  },
  Lux_Solar_Spell: {
    frames: 24,
    bones: {
      spine: [Vector3.Forward(), [[0, 0], [5, 0.10], [10, 0.16], [15, 0.08], [24, 0]]],
      chest: [Vector3.Forward(), [[0, 0], [6, 0.12], [12, 0.18], [17, 0.08], [24, 0]]],
      'upperarm.r': [Vector3.Right(), [[0, 0], [4, 0.36], [9, 1.36], [13, 1.56], [16, 1.10], [20, 0.38], [24, 0]]],
      'lowerarm.r': [Vector3.Right(), [[0, 0], [5, 0.18], [10, 0.58], [14, 0.76], [18, 0.38], [24, 0]]],
      'hand.r': [Vector3.Forward(), [[0, 0], [10, 0.10], [15, -0.12], [20, 0.04], [24, 0]]],
      'upperarm.l': [Vector3.Right(), [[0, 0], [6, -0.32], [12, -0.76], [16, -0.54], [21, -0.14], [24, 0]]],
      'lowerarm.l': [Vector3.Right(), [[0, 0], [8, -0.16], [14, -0.48], [19, -0.18], [24, 0]]],
      head: [Vector3.Right(), [[0, 0], [7, 0.06], [13, 0.13], [17, 0.08], [24, 0]]],
    },
  },
};

const asheClipDefinitions = {
  Ashe_Bow_Shot: {
    frames: 30,
    bones: {
      spine: [Vector3.Right(), [[0, 0], [5, 0.03], [11, 0.10], [17, 0.08], [20, -0.04], [25, 0.02], [30, 0]]],
      chest: [Vector3.Right(), [[0, 0], [5, 0.04], [11, 0.14], [17, 0.11], [20, -0.10], [25, 0.02], [30, 0]]],
      'upperarm.l': [Vector3.Forward(), [[0, 0], [5, 0.44], [11, 0.91], [16, 1.08], [19, 1.04], [21, 0.62], [26, 0.18], [30, 0]]],
      'lowerarm.l': [Vector3.Forward(), [[0, 0], [6, 0.02], [12, 0.18], [17, 0.24], [20, 0.22], [24, 0.10], [30, 0]]],
      'upperarm.r': [Vector3.Forward(), [[0, 0], [5, 0.44], [11, 1.05], [16, 1.22], [19, 1.18], [20, 0.84], [25, 0.25], [30, 0]]],
      'lowerarm.r': [Vector3.Forward(), [[0, 0], [6, 0.30], [12, 0.92], [16, 1.32], [19, 1.28], [21, 0.78], [26, 0.18], [30, 0]]],
      'hand.r': [Vector3.Right(), [[0, 0], [11, 0.08], [16, 0.16], [19, 0.10], [21, -0.12], [26, 0.02], [30, 0]]],
      head: [Vector3.Right(), [[0, 0], [6, -0.035], [13, -0.08], [19, -0.11], [21, 0.04], [26, 0.02], [30, 0]]],
    },
  },
  Ashe_Frost_Volley: {
    frames: 32,
    bones: {
      spine: [Vector3.Right(), [[0, 0], [6, 0.04], [13, 0.11], [19, 0.08], [22, -0.06], [27, 0.02], [32, 0]]],
      chest: [Vector3.Right(), [[0, 0], [6, 0.06], [13, 0.16], [19, 0.12], [22, -0.12], [27, 0.03], [32, 0]]],
      'upperarm.l': [Vector3.Forward(), [[0, 0], [6, 0.48], [13, 0.98], [19, 1.10], [22, 0.70], [27, 0.18], [32, 0]]],
      'lowerarm.l': [Vector3.Forward(), [[0, 0], [7, 0.02], [14, 0.18], [19, 0.26], [23, 0.18], [28, 0.06], [32, 0]]],
      'upperarm.r': [Vector3.Forward(), [[0, 0], [6, 0.48], [13, 1.10], [19, 1.24], [22, 0.84], [27, 0.20], [32, 0]]],
      'lowerarm.r': [Vector3.Forward(), [[0, 0], [7, 0.34], [14, 1.00], [19, 1.34], [22, 0.82], [28, 0.15], [32, 0]]],
      'hand.r': [Vector3.Right(), [[0, 0], [13, 0.08], [19, 0.16], [22, -0.14], [28, 0.02], [32, 0]]],
      head: [Vector3.Right(), [[0, 0], [7, -0.04], [14, -0.09], [20, -0.12], [23, 0.04], [28, 0.02], [32, 0]]],
    },
  },
};

// Keep clips on Babylon AnimationGroups for roster/UI lookup, then drive their
// linked GLTF nodes explicitly. Babylon's standard keyframe evaluator updates
// the quaternion values but this asset's linked-node skinning cache can stay
// stale, so the runtime below refreshes each node matrix after every pose write.
function createActionGroups(scene, skeleton, definitions) {
  const normalizeBoneName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const boneAliases = {
    chest: ['chest', 'spine2', 'spine1'],
    upperarmr: ['upperarmr', 'rightarm'],
    lowerarmr: ['lowerarmr', 'rightforearm'],
    handr: ['handr', 'righthand'],
    upperarml: ['upperarml', 'leftarm'],
    lowerarml: ['lowerarml', 'leftforearm'],
    handl: ['handl', 'lefthand'],
  };
  const findBone = (name) => {
    const key = normalizeBoneName(name);
    const names = boneAliases[key] || [key];
    return skeleton.bones.find((item) => names.includes(normalizeBoneName(item.name)));
  };
  const result = [];
  for (const [name, definition] of Object.entries(definitions)) {
    const group = new AnimationGroup(name, scene);
    const tracks = [];
    for (const [boneName, [axis, samples]] of Object.entries(definition.bones)) {
      const bone = findBone(boneName);
      if (!bone) continue;
      const target = bone.getTransformNode();
      if (!target) continue;
      target.rotationQuaternion ||= Quaternion.FromEulerVector(target.rotation);
      const base = target.rotationQuaternion.clone();
      tracks.push({ target, axis, samples, base });
    }
    group.metadata = { proceduralAction: true, frames: definition.frames, elapsed: 0, tracks, skeleton };
    result.push(group);
  }
  return result;
}

export const createTeemoActionGroups = (scene, skeleton) => createActionGroups(scene, skeleton, clipDefinitions);
export const createLuxActionGroups = (scene, skeleton) => createActionGroups(scene, skeleton, luxClipDefinitions);
export const createAsheActionGroups = (scene, skeleton) => createActionGroups(scene, skeleton, asheClipDefinitions);

export function updateProceduralActionGroup(group, dt) {
  const action = group?.metadata;
  if (!action?.proceduralAction) return false;
  // Cap long frame gaps (tab switch, browser stall) so one delayed frame does
  // not skip an entire readable cast/attack pose and snap straight to idle.
  const duration = action.frames / 30;
  action.elapsed = Math.min(duration, action.elapsed + Math.max(0, Math.min(0.05, dt)));
  const frame = action.elapsed * 30;
  for (const { target, axis, samples, base } of action.tracks) {
    let a = samples[0], b = samples.at(-1);
    for (let i = 1; i < samples.length; i++) {
      if (frame <= samples[i][0]) { a = samples[i - 1]; b = samples[i]; break; }
    }
    const t = Math.max(0, Math.min(1, (frame - a[0]) / Math.max(1e-5, b[0] - a[0])));
    const angle = a[1] + (b[1] - a[1]) * t;
    target.rotationQuaternion.copyFrom(base.multiply(Quaternion.RotationAxis(axis, angle)));
    target.computeWorldMatrix(true);
  }
  // GLTF linked TransformNodes do not always invalidate Babylon's cached bone
  // palette when their quaternion is assigned directly. Mark and prepare the
  // skeleton so the mesh receives this pose in the same rendered frame.
  action.skeleton?._markAsDirty();
  action.skeleton?.prepare(true);
  return action.elapsed >= duration;
}

