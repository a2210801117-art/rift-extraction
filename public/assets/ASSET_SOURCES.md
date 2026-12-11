# Game art source manifest

| Files | Source | License | Use |
|---|---|---|---|
| `kaykit-adventurers/*` | [KayKit Character Pack: Adventures](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | CC0 1.0 (source `LICENSE.txt`) | Ten playable champions share five rigged silhouettes; clips and textures were curated/compressed locally. |
| `kaykit-skeletons/*` | [KayKit Character Pack: Skeletons](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0) | CC0 1.0 (source `LICENSE.txt`) | Animated 3D lane minion visual. |
| `vfx-kenney/*` | [Kenney Particle Pack mirror](https://github.com/Calinou/kenney-particle-pack) | CC0 (source `LICENSE.txt`) | Fire, magic, muzzle flash, slash, spark, smoke and rune sprites used by the skill cast layer. |
| `../vendor/three.quarks/*` | [three.quarks](https://github.com/Alchemist0823/three.quarks) | MIT (bundled `LICENSE`) | Batched particles for cast and impact bursts. |
| `hero-prototypes/garen-style-selected-v4-body-painted.glb`, `garen-v4-heavy-warhammer.glb` | Local derivatives of the existing selected Garen sculpt and weapon | No new third-party asset; source remains in this folder | Removed the embedded staff from the body mesh; expanded the hammer head to 2.25× width and 1.35× length for separate rig binding. Rebuild with `scripts/prepare-garen-body.py`. |

Models, sprites and animation files remain local so the game does not depend on remote asset hosts at runtime.
