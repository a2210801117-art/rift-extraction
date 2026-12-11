// pixelfx 精选特效集（MIT，来源 https://github.com/patch-gg/pixelfx）
// 由 scripts/build-pixelfx.mjs 用 rolldown 打包为 pixelfx.bundle.js 后在浏览器中加载。
import * as hitSpark from './fx/impacts/hit-spark.js';
import * as critHit from './fx/impacts/crit-hit.js';
import * as bluntHit from './fx/impacts/blunt-hit.js';
import * as groundSlam from './fx/impacts/ground-slam.js';
import * as impactFrame from './fx/impacts/impact-frame.js';
import * as parry from './fx/impacts/parry.js';
import * as ricochet from './fx/impacts/ricochet.js';
import * as bulletImpact from './fx/impacts/bullet-impact.js';

import * as smallExplosion from './fx/explosions/small-explosion.js';
import * as bigExplosion from './fx/explosions/big-explosion.js';
import * as plasmaExplosion from './fx/explosions/plasma-explosion.js';
import * as cartoonPow from './fx/explosions/cartoon-pow.js';
import * as dirtExplosion from './fx/explosions/dirt-explosion.js';
import * as implosion from './fx/explosions/implosion.js';
import * as grenade from './fx/explosions/grenade.js';
import * as fireworkBurst from './fx/explosions/firework-burst.js';
import * as smokeBomb from './fx/explosions/smoke-bomb.js';

import * as fireball from './fx/fire/fireball.js';
import * as flamePillar from './fx/fire/flame-pillar.js';
import * as meteor from './fx/fire/meteor.js';
import * as torch from './fx/fire/torch.js';
import * as campfire from './fx/fire/campfire.js';
import * as brazier from './fx/fire/brazier.js';
import * as fireTornado from './fx/fire/fire-tornado.js';
import * as spiritFlame from './fx/fire/spirit-flame.js';
import * as fireBreath from './fx/fire/fire-breath.js';

import * as iceSpikes from './fx/ice/ice-spikes.js';
import * as iceShatter from './fx/ice/ice-shatter.js';
import * as iceLance from './fx/ice/ice-lance.js';
import * as iceCrystal from './fx/ice/ice-crystal.js';
import * as snowflakeBurst from './fx/ice/snowflake-burst.js';
import * as blizzardVortex from './fx/ice/blizzard-vortex.js';
import * as icicleFall from './fx/ice/icicle-fall.js';
import * as frostBreath from './fx/ice/frost-breath.js';

import * as lightningStrike from './fx/lightning/lightning-strike.js';
import * as zapHit from './fx/lightning/zap-hit.js';
import * as ballLightning from './fx/lightning/ball-lightning.js';
import * as plasmaBall from './fx/lightning/plasma-ball.js';
import * as sparkArc from './fx/lightning/spark-arc.js';
import * as stormCloud from './fx/lightning/storm-cloud.js';
import * as teslaCoil from './fx/lightning/tesla-coil.js';

import * as arrow from './fx/projectiles/arrow.js';
import * as magicMissile from './fx/projectiles/magic-missile.js';
import * as laserBolt from './fx/projectiles/laser-bolt.js';
import * as plasmaShot from './fx/projectiles/plasma-shot.js';
import * as energyDisc from './fx/projectiles/energy-disc.js';
import * as rocket from './fx/projectiles/rocket.js';
import * as bulletTracer from './fx/projectiles/bullet-tracer.js';
import * as cannonball from './fx/projectiles/cannonball.js';
import * as flare from './fx/projectiles/flare.js';
import * as homingMissile from './fx/projectiles/homing-missile.js';
import * as muzzlePistol from './fx/projectiles/muzzle-pistol.js';
import * as muzzleShotgun from './fx/projectiles/muzzle-shotgun.js';

import * as arcaneOrb from './fx/arcane/arcane-orb.js';
import * as portal from './fx/arcane/portal.js';
import * as runeCircle from './fx/arcane/rune-circle.js';
import * as magicCircleCast from './fx/arcane/magic-circle-cast.js';
import * as manaBurst from './fx/arcane/mana-burst.js';
import * as starFall from './fx/arcane/star-fall.js';
import * as timeStop from './fx/arcane/time-stop.js';

import * as healAoe from './fx/holy/heal-aoe.js';
import * as holyPillar from './fx/holy/holy-pillar.js';
import * as smite from './fx/holy/smite.js';
import * as sunburst from './fx/holy/sunburst.js';
import * as featherBurst from './fx/holy/feather-burst.js';

import * as blackHole from './fx/shadow/black-hole.js';
import * as darkExplosion from './fx/shadow/dark-explosion.js';
import * as voidOrb from './fx/shadow/void-orb.js';
import * as hexSigil from './fx/shadow/hex-sigil.js';
import * as shadowTendrils from './fx/shadow/shadow-tendrils.js';
import * as graspingHands from './fx/shadow/grasping-hands.js';
import * as soulDrain from './fx/shadow/soul-drain.js';
import * as necroSkulls from './fx/shadow/necro-skulls.js';
import * as shadowFlames from './fx/shadow/shadow-flames.js';
import * as eclipse from './fx/shadow/eclipse.js';

import * as poisonCloud from './fx/nature/poison-cloud.js';
import * as toxicPuddle from './fx/nature/toxic-puddle.js';
import * as quake from './fx/nature/quake.js';
import * as earthSpike from './fx/nature/earth-spike.js';
import * as sporeBurst from './fx/nature/spore-burst.js';
import * as thorns from './fx/nature/thorns.js';
import * as tornado from './fx/nature/tornado.js';
import * as acidSplash from './fx/nature/acid-splash.js';
import * as boulder from './fx/nature/boulder.js';
import * as healingBloom from './fx/nature/healing-bloom.js';
import * as vineWhip from './fx/nature/vine-whip.js';

import * as chestOpen from './fx/pickups/chest-open.js';
import * as coinSpin from './fx/pickups/coin-spin.js';
import * as collectBurst from './fx/pickups/collect-burst.js';
import * as lootBeam from './fx/pickups/loot-beam.js';
import * as potion from './fx/pickups/potion.js';
import * as gemSpin from './fx/pickups/gem-spin.js';
import * as crystalShard from './fx/pickups/crystal-shard.js';
import * as xpOrb from './fx/pickups/xp-orb.js';
import * as heartPickup from './fx/pickups/heart-pickup.js';
import * as powerStar from './fx/pickups/power-star.js';
import * as keyGlint from './fx/pickups/key-glint.js';

import * as poof from './fx/spawn/poof.js';
import * as spawnPortal from './fx/spawn/spawn-portal.js';
import * as summonRise from './fx/spawn/summon-rise.js';
import * as eggHatch from './fx/spawn/egg-hatch.js';
import * as coinDrop from './fx/spawn/coin-drop.js';

import * as achievement from './fx/ui/achievement.js';
import * as coinCollect from './fx/ui/coin-collect.js';
import * as comboCounter from './fx/ui/combo-counter.js';
import * as critNumber from './fx/ui/crit-number.js';
import * as damageNumber from './fx/ui/damage-number.js';
import * as questComplete from './fx/ui/quest-complete.js';
import * as countdown from './fx/ui/countdown.js';
import * as confetti from './fx/ui/confetti.js';
import * as healthBarHit from './fx/ui/health-bar-hit.js';
import * as heartLost from './fx/ui/heart-lost.js';

import * as splash from './fx/water/splash.js';
import * as ripples from './fx/water/ripples.js';
import * as waterfall from './fx/water/waterfall.js';
import * as geyser from './fx/water/geyser.js';
import * as waterOrb from './fx/water/water-orb.js';
import * as whirlpool from './fx/water/whirlpool.js';
import * as waveCrash from './fx/water/wave-crash.js';
import * as bubbles from './fx/water/bubbles.js';
import * as fountain from './fx/water/fountain.js';
import * as waterJet from './fx/water/water-jet.js';
import * as rainSplash from './fx/water/rain-splash.js';

import * as aurora from './fx/weather/aurora.js';
import * as blizzard from './fx/weather/blizzard.js';
import * as cherryBlossoms from './fx/weather/cherry-blossoms.js';
import * as clouds from './fx/weather/clouds.js';
import * as fallingLeaves from './fx/weather/falling-leaves.js';
import * as fireflies from './fx/weather/fireflies.js';
import * as fog from './fx/weather/fog.js';
import * as godRays from './fx/weather/god-rays.js';
import * as rain from './fx/weather/rain.js';
import * as shootingStars from './fx/weather/shooting-stars.js';
import * as snow from './fx/weather/snow.js';
import * as storm from './fx/weather/storm.js';

import * as bat from './fx/critters/bat.js';
import * as bird from './fx/critters/bird.js';
import * as frog from './fx/critters/frog.js';
import * as ghost from './fx/critters/ghost.js';
import * as slime from './fx/critters/slime.js';
import * as wisp from './fx/critters/wisp.js';
import * as flyingSkull from './fx/critters/flying-skull.js';
import * as eyeball from './fx/critters/eyeball.js';
import * as snake from './fx/critters/snake.js';
import * as jellyfish from './fx/critters/jellyfish.js';
import * as butterfly from './fx/critters/butterfly.js';
import * as fishSchool from './fx/critters/fish-school.js';

export { createFrame, clearFrame, createFx, composite, painterFor, resolveOptions } from './core/index.js';

export const FX = {
  'impacts/hit-spark': hitSpark,
  'impacts/crit-hit': critHit,
  'impacts/blunt-hit': bluntHit,
  'impacts/ground-slam': groundSlam,
  'impacts/impact-frame': impactFrame,
  'impacts/parry': parry,
  'impacts/ricochet': ricochet,
  'impacts/bullet-impact': bulletImpact,
  'explosions/small-explosion': smallExplosion,
  'explosions/big-explosion': bigExplosion,
  'explosions/plasma-explosion': plasmaExplosion,
  'explosions/cartoon-pow': cartoonPow,
  'explosions/dirt-explosion': dirtExplosion,
  'explosions/implosion': implosion,
  'explosions/grenade': grenade,
  'explosions/firework-burst': fireworkBurst,
  'explosions/smoke-bomb': smokeBomb,
  'fire/fireball': fireball,
  'fire/flame-pillar': flamePillar,
  'fire/meteor': meteor,
  'fire/torch': torch,
  'fire/campfire': campfire,
  'fire/brazier': brazier,
  'fire/fire-tornado': fireTornado,
  'fire/spirit-flame': spiritFlame,
  'fire/fire-breath': fireBreath,
  'ice/ice-spikes': iceSpikes,
  'ice/ice-shatter': iceShatter,
  'ice/ice-lance': iceLance,
  'ice/ice-crystal': iceCrystal,
  'ice/snowflake-burst': snowflakeBurst,
  'ice/blizzard-vortex': blizzardVortex,
  'ice/icicle-fall': icicleFall,
  'ice/frost-breath': frostBreath,
  'lightning/lightning-strike': lightningStrike,
  'lightning/zap-hit': zapHit,
  'lightning/ball-lightning': ballLightning,
  'lightning/plasma-ball': plasmaBall,
  'lightning/spark-arc': sparkArc,
  'lightning/storm-cloud': stormCloud,
  'lightning/tesla-coil': teslaCoil,
  'projectiles/arrow': arrow,
  'projectiles/magic-missile': magicMissile,
  'projectiles/laser-bolt': laserBolt,
  'projectiles/plasma-shot': plasmaShot,
  'projectiles/energy-disc': energyDisc,
  'projectiles/rocket': rocket,
  'projectiles/bullet-tracer': bulletTracer,
  'projectiles/cannonball': cannonball,
  'projectiles/flare': flare,
  'projectiles/homing-missile': homingMissile,
  'projectiles/muzzle-pistol': muzzlePistol,
  'projectiles/muzzle-shotgun': muzzleShotgun,
  'arcane/arcane-orb': arcaneOrb,
  'arcane/portal': portal,
  'arcane/rune-circle': runeCircle,
  'arcane/magic-circle-cast': magicCircleCast,
  'arcane/mana-burst': manaBurst,
  'arcane/star-fall': starFall,
  'arcane/time-stop': timeStop,
  'holy/heal-aoe': healAoe,
  'holy/holy-pillar': holyPillar,
  'holy/smite': smite,
  'holy/sunburst': sunburst,
  'holy/feather-burst': featherBurst,
  'shadow/black-hole': blackHole,
  'shadow/dark-explosion': darkExplosion,
  'shadow/void-orb': voidOrb,
  'shadow/hex-sigil': hexSigil,
  'shadow/shadow-tendrils': shadowTendrils,
  'shadow/grasping-hands': graspingHands,
  'shadow/soul-drain': soulDrain,
  'shadow/necro-skulls': necroSkulls,
  'shadow/shadow-flames': shadowFlames,
  'shadow/eclipse': eclipse,
  'nature/poison-cloud': poisonCloud,
  'nature/toxic-puddle': toxicPuddle,
  'nature/quake': quake,
  'nature/earth-spike': earthSpike,
  'nature/spore-burst': sporeBurst,
  'nature/thorns': thorns,
  'nature/tornado': tornado,
  'nature/acid-splash': acidSplash,
  'nature/boulder': boulder,
  'nature/healing-bloom': healingBloom,
  'nature/vine-whip': vineWhip,
  'pickups/chest-open': chestOpen,
  'pickups/coin-spin': coinSpin,
  'pickups/collect-burst': collectBurst,
  'pickups/loot-beam': lootBeam,
  'pickups/potion': potion,
  'pickups/gem-spin': gemSpin,
  'pickups/crystal-shard': crystalShard,
  'pickups/xp-orb': xpOrb,
  'pickups/heart-pickup': heartPickup,
  'pickups/power-star': powerStar,
  'pickups/key-glint': keyGlint,
  'spawn/poof': poof,
  'spawn/spawn-portal': spawnPortal,
  'spawn/summon-rise': summonRise,
  'spawn/egg-hatch': eggHatch,
  'spawn/coin-drop': coinDrop,
  'ui/achievement': achievement,
  'ui/coin-collect': coinCollect,
  'ui/combo-counter': comboCounter,
  'ui/crit-number': critNumber,
  'ui/damage-number': damageNumber,
  'ui/quest-complete': questComplete,
  'ui/countdown': countdown,
  'ui/confetti': confetti,
  'ui/health-bar-hit': healthBarHit,
  'ui/heart-lost': heartLost,
  'water/splash': splash,
  'water/ripples': ripples,
  'water/waterfall': waterfall,
  'water/geyser': geyser,
  'water/water-orb': waterOrb,
  'water/whirlpool': whirlpool,
  'water/wave-crash': waveCrash,
  'water/bubbles': bubbles,
  'water/fountain': fountain,
  'water/water-jet': waterJet,
  'water/rain-splash': rainSplash,
  'weather/aurora': aurora,
  'weather/blizzard': blizzard,
  'weather/cherry-blossoms': cherryBlossoms,
  'weather/clouds': clouds,
  'weather/falling-leaves': fallingLeaves,
  'weather/fireflies': fireflies,
  'weather/fog': fog,
  'weather/god-rays': godRays,
  'weather/rain': rain,
  'weather/shooting-stars': shootingStars,
  'weather/snow': snow,
  'weather/storm': storm,
  'critters/bat': bat,
  'critters/bird': bird,
  'critters/frog': frog,
  'critters/ghost': ghost,
  'critters/slime': slime,
  'critters/wisp': wisp,
  'critters/flying-skull': flyingSkull,
  'critters/eyeball': eyeball,
  'critters/snake': snake,
  'critters/jellyfish': jellyfish,
  'critters/butterfly': butterfly,
  'critters/fish-school': fishSchool,
};
