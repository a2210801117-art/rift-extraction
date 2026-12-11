// Per-champion motion and release timing for authored KayKit combat clips.
// Times are intentionally short so movement skills keep the game's snappy feel.
const profiles = {
  ezreal: { q:['Spellcast_Shoot',.22,.64], w:['Spellcast_Raise',.28,.70], e:['Dodge_Forward',.03,.29], r:['Spellcast_Long',.42,1.46] },
  teemo:  { q:['1H_Ranged_Shoot',.19,.48], w:['Dodge_Forward',.03,.42], e:['PickUp',.20,.62], r:['Throw',.29,.70] },
  lux:    { q:['Spellcast_Shoot',.27,.72], w:['Block',.30,.78], e:['Throw',.27,.68], r:['Spellcast_Long',.42,1.46] },
  garen:  { q:['2H_Melee_Attack_Stab',.22,.58], w:['Block',.12,.62], e:['2H_Melee_Attack_Spin',.05,3.1], r:['2H_Melee_Attack_Chop',.42,.78] },
  ashe:   { q:['2H_Ranged_Shooting',.17,.48], w:['2H_Ranged_Shoot',.24,.64], e:['Spellcast_Raise',.30,.82], r:['2H_Ranged_Aiming',.52,.82] },
  // Q is the live weapon shot/rocket swap beat, not a reload; the old reload
  // clip showed Jinx reloading while a projectile was already leaving the gun.
  jinx:   { q:['1H_Ranged_Shoot',.24,.62], w:['2H_Ranged_Shooting',.22,.56], e:['Throw',.27,.68], r:['2H_Ranged_Shoot',.38,.80] },
  ahri:   { q:['Throw',.24,.64], w:['Spellcasting',.24,.62], e:['Spellcast_Shoot',.32,.84], r:['Dodge_Forward',.04,.29] },
  annie:  { q:['Throw',.24,.64], w:['Spellcast_Raise',.32,.84], e:['Block',.12,.62], r:['Spellcast_Long',.42,1.05] },
  leona:  { q:['2H_Melee_Attack_Chop',.22,.60], w:['Block',.12,.64], e:['1H_Melee_Attack_Stab',.26,.53], r:['Spellcast_Long',.42,1.18] },
  pyke:   { q:['Throw',.28,.70], w:['Dodge_Backward',.04,.48], e:['Dodge_Forward',.04,.29], r:['2H_Melee_Attack_Chop',.10,.82] },
};

// Body-language cue for the same gameplay release timeline. These don't
// replace the authored GLB clips: they make each ability read correctly from
// the game camera and provide a compact fallback if a source clip is absent.
const gestures = {
  ezreal:{q:'gauntlet-shot',w:'arc-shot',e:'dash',r:'beam'},
  teemo:{q:'blowgun-shot',w:'sprint',e:'plant',r:'lob'},
  lux:{q:'staff-shot',w:'shield',e:'orb-throw',r:'beam'},
  garen:{q:'heavy-strike',w:'guard',e:'spin',r:'execute'},
  ashe:{q:'bow-shot',w:'bow-volley',e:'scan',r:'bow-charge'},
  jinx:{q:'weapon-shot',w:'sniper-shot',e:'trap-throw',r:'launcher'},
  ahri:{q:'orb-throw',w:'foxfire',e:'charm',r:'dash'},
  annie:{q:'fireball',w:'cone-fire',e:'shield',r:'summon'},
  leona:{q:'shield-strike',w:'guard',e:'lunge',r:'solar'},
  pyke:{q:'hook',w:'stealth',e:'dash',r:'execute'},
};

export function skillMotion(heroId, key, options = {}) {
  const [clip, release, baseDuration] = (profiles[heroId] || profiles.ezreal)[key] || profiles.ezreal.q;
  const isGarenSpin = heroId === 'garen' && key === 'e';
  // End the spin on a complete animation cycle, exactly when its gameplay buff
  // expires. The .05s release windup happens before the 3s/4s spin buff begins.
  const loopCycles = isGarenSpin ? (options.extendedSpin ? 3 : 2) : 0;
  const duration = isGarenSpin ? release + (options.extendedSpin ? 4 : 3) : baseDuration;
  return { clip, release, duration, loop: isGarenSpin, loopCycles, gesture: skillGesture(heroId,key) };
}

export function skillMotionTable() { return profiles; }

export function skillGesture(heroId,key) {
  return gestures[heroId]?.[key] || 'cast';
}
