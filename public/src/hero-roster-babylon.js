// Babylon hero art sources. Body GLBs are existing approved project assets;
// each is paired with an animation rig archetype and a world-space silhouette height.
export const BABYLON_HERO_ROSTER = {
  garen: { label: '盖伦', body: 'garen-style-selected-v4-body-painted.glb', rig: 'Knight-web.glb', height: 2.18, idleAnimation: '2H_Melee_Idle', actions: { attack: '2H_Melee_Attack_Stab', spell: 'Spellcast_Long', dodge: 'Dodge_Left' } },
  teemo: { label: '提莫', identity: 'teemo', fullBodyAsset: 'teemo-short-natural-shooter-v21.glb', body: null, rig: 'Rogue-web.glb', height: 1.16, actions: { attack: 'Teemo_Basic_Attack', spell: 'Teemo_Blinding_Dart', spell2: 'Teemo_Mushroom_Plant', dodge: 'Teemo_Dodge' } },
  lux: { label: '拉克丝', fullBodyAsset: 'jinx-3dgen-continuous-candidate-v3-lite.glb', body: null, rig: 'Rogue-web.glb', height: 2.04, idleAnimation: 'Idle', actions: { attack: 'Lux_Basic_Attack', spell: 'Lux_Solar_Spell', dodge: 'Dodge_Backward' } },
  ezreal: { label: '伊泽瑞尔', body: 'ezreal-style-v2-painted.glb', rig: 'Rogue-web.glb', height: 2.04, actions: { attack: '1H_Ranged_Shoot', spell: 'Throw', dodge: 'Dodge_Forward' } },
  ashe: { label: '艾希', fullBodyAsset: 'jinx-3dgen-continuous-candidate-v3-lite.glb', body: null, rig: 'Rogue_Hooded-web.glb', height: 2.04, idleAnimation: 'Idle', actions: { attack: 'Ashe_Bow_Shot', spell: 'Ashe_Frost_Volley', dodge: 'Jump start' } },
  pyke: { label: '派克', body: 'pyke-style-v2-painted.glb', rig: 'Rogue_Hooded-web.glb', height: 2.10, actions: { attack: '1H_Melee_Attack_Slice_Diagonal', spell: 'Throw', dodge: 'Dodge_Backward' } },
  jinx: { label: '金克丝', fullBodyAsset: 'jinx-3dgen-continuous-candidate-v3-lite.glb', body: null, rig: 'Rogue-web.glb', height: 1.84, idleAnimation: 'Rifle idle (low ready)', actions: { attack: 'Rifle fire (single)', spell: 'Throw grenade', spell2: 'Rifle reload', dodge: 'Jump start' } },
  ahri: { label: '阿狸', body: 'ahri-style-v2-painted.glb', rig: 'Mage-web.glb', height: 1.96, actions: { attack: 'Throw', spell: 'Spellcasting', dodge: 'Dodge_Forward' } },
  annie: { label: '安妮', identity: 'annie', body: null, rig: 'Mage-web.glb', height: 1.48, actions: { attack: 'Spellcast_Shoot', spell: 'Spellcast_Raise', dodge: 'Dodge_Backward' } },
  leona: { label: '蕾欧娜', body: 'leona-style-v2-painted.glb', rig: 'Knight-web.glb', height: 2.12, actions: { attack: '2H_Melee_Attack_Chop', spell: 'Spellcast_Raise', dodge: 'Block' } },
};

export function resolveBabylonHero(id) {
  return BABYLON_HERO_ROSTER[id] ? id : 'garen';
}
