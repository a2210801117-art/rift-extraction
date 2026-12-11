# Pure 2D Side-Scroller Contract

Status: implementation contract and acceptance checklist, 2026-12-11.

## Coordinate and rendering contract

- World `X` is the only ground-plane movement axis. Positive X moves right; negative X moves left.
- World `Y` is jump height. The player has two jump charges; landing restores them.
- `Z` is a render-order/layer value only. It must not affect movement, collision, targeting, hit tests, or enemy navigation.
- Use an orthographic camera looking directly at the XY gameplay plane. Characters, enemies, structures, loot, and gameplay effects are flat sprites or planes facing the camera. A distant backdrop may be a single painted image; no parallax layers or 3D scenery in the 2D mode.
- Sprite depth order is explicit: backdrop < stage < ground markers < actors/loot < foreground effects. The actor's feet are aligned to the stage baseline.
- Keep Three.js and the current gameplay rules. The existing 3D presentation stays available at `?view=3d`; a 2D conversion must not remove or silently change that fallback.

## Controls and gameplay ownership

- Preserve the current user key bindings. Movement stays A/D, jump stays V (double jump), Space stays pickup, mouse-left stays basic attack, and the four skill bindings remain those configured by `keybinds.js`.
- The authoritative `Raid`, inventory, fog-of-war, team/network, extraction, wave, and reward systems remain the source of gameplay truth. A 2D renderer must adapt their visuals and hit areas; it must not introduce a second authoritative rules implementation.
- In the lane presentation, the enemy fountain is the extraction endpoint. A player's vertical jump changes hit eligibility; it does not change their X target or extraction progress unless a rule explicitly says otherwise.

## Character animation interface

Each actor animation controller exposes `setLocomotion(speed, grounded)`, `playAction(kind, skillId, duration)`, `setFacing(sign)`, and `update(dt)`. Required states are `idle`, `walk`, `run`, `attack`, `cast-start`, `cast-release`, `cast-recover`, `hurt`, and `death`.

- State transitions cross-fade or use a shared anchor so feet do not teleport.
- Action state has anticipation, release, and recovery phases. A hit or interruption cancels into a short recovery rather than leaving a frozen pose.
- Each champion owns distinct timings and motion accents. Hero-specific sprite atlases and VFX flipbooks are visual-only; damage, cooldown, target, and networking remain owned by gameplay systems.
- Repeating walk/run frames must form a visually continuous loop. Facing left mirrors a right-facing sheet without changing skill direction.

## Action acceptance criteria

| Area | Passing evidence | Failure signal |
|---|---|---|
| Movement | X follows input; acceleration and braking settle smoothly; jump arcs are stable | Sprite slides while limbs pose as standing, snaps on start/stop, or reverses facing late |
| Jump | Two launches before landing; grounded state restores charges; enemy ground attacks can miss a visibly airborne actor | Second jump is unavailable, feet sink through stage, or ground attack still hits at the same height |
| Locomotion loop | Idle and run are distinct; the last frame returns to the first without a visible hitch | Frame pop, changing silhouette/identity, foot jitter, or sudden cape/hair reset |
| Cast action | Body anticipation begins before release VFX; release aligns with hit; recovery returns to locomotion | VFX fires before the body moves, action pose sticks, or all heroes share a generic pose |
| Hit feedback | Damage number, hit flash, brief hit stop, knockback, and sound start at the hit event | Feedback waits until animation ends or disappears during hit stop |
| 2D hit space | Enemy/skill matching uses X distance plus explicit jump/height rules | A Z coordinate or 3D body volume changes hit outcome |
| Screen composition | 1280×720 and 844×390 landscape retain a clear horizontal combat lane | HUD overlaps actor/target, mobile joystick is missing, or view implies a depth lane |

## Fallback boundary

`?view=3d` remains a regression path for the current Three.js 3D models and MOBA-style world. New 2D presentation work should be gated behind the 2D mode until visual and loop acceptance passes. Do not change network schema, map seed, numeric tuning, skill keys, or the server URL prefix as part of renderer conversion.

