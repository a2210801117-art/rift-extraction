// 从 GitHub 拉取已核实为 CC0 的开源音效 / BGM，并生成带 SHA-256 的资产清单。
// 个人非商用；CC0 不强制署名，但这里保留来源与作者信息以便追溯。
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public', 'assets', 'audio');
const CC0 = 'https://raw.githubusercontent.com/Silentnoob21/cc0-public-domain-sounds/main/';
const FIGHT = 'https://raw.githubusercontent.com/osdeving/borrow-fighters/main/assets/audio/';
const BOSS = 'https://raw.githubusercontent.com/jiajie96/demongate/main/assets/audio/music/';

// local name -> remote URL
const FILES = {
  // UI
  'sfx/ui-click.ogg': CC0 + 'kenney_interfacesounds/Audio/click_001.ogg',
  'sfx/ui-confirm.ogg': CC0 + 'kenney_interfacesounds/Audio/confirmation_001.ogg',
  'sfx/ui-error.ogg': CC0 + 'kenney_interfacesounds/Audio/error_001.ogg',
  'sfx/ui-bong.ogg': CC0 + 'kenney_interfacesounds/Audio/bong_001.ogg',
  'sfx/ui-pluck.ogg': CC0 + 'kenney_interfacesounds/Audio/pluck_001.ogg',

  // melee / casts
  'sfx/blade-1.ogg': CC0 + '80-CC0-RPG-SFX/blade_01.ogg',
  'sfx/blade-2.ogg': CC0 + '80-CC0-RPG-SFX/blade_02.ogg',
  'sfx/blade-3.ogg': CC0 + '80-CC0-RPG-SFX/blade_03.ogg',
  'sfx/cast-arcane-1.ogg': CC0 + '80-CC0-RPG-SFX/spell_01.ogg',
  'sfx/cast-arcane-2.ogg': CC0 + '80-CC0-RPG-SFX/spell_02.ogg',
  'sfx/cast-fire-1.ogg': CC0 + '80-CC0-RPG-SFX/spell_fire_01.ogg',
  'sfx/cast-fire-2.ogg': CC0 + '80-CC0-RPG-SFX/spell_fire_03.ogg',
  'sfx/cast-fire-3.ogg': CC0 + '80-CC0-RPG-SFX/spell_fire_05.ogg',
  'sfx/cast-fire-4.ogg': CC0 + '80-CC0-RPG-SFX/spell_fire_07.ogg',

  // impacts / crits / explosions
  'sfx/impact-light-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactGeneric_light_000.ogg',
  'sfx/impact-light-2.ogg': CC0 + 'kenney_impactsounds/Audio/impactGeneric_light_001.ogg',
  'sfx/impact-punch-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactPunch_medium_000.ogg',
  'sfx/impact-punch-2.ogg': CC0 + 'kenney_impactsounds/Audio/impactPunch_medium_001.ogg',
  'sfx/impact-heavy-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactMetal_heavy_000.ogg',
  'sfx/impact-heavy-2.ogg': CC0 + 'kenney_impactsounds/Audio/impactMetal_heavy_001.ogg',
  'sfx/impact-soft-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactSoft_medium_000.ogg',
  'sfx/impact-wood-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactWood_medium_000.ogg',
  'sfx/impact-glass-1.ogg': CC0 + 'kenney_impactsounds/Audio/impactGlass_light_000.ogg',
  'sfx/bang-1.ogg': CC0 + '25-CC0-bang-sfx/bang_01.ogg',
  'sfx/bang-2.ogg': CC0 + '25-CC0-bang-sfx/bang_03.ogg',
  'sfx/cannon-1.ogg': CC0 + '25-CC0-bang-sfx/cannon_01.ogg',

  // creatures / minions / boss
  'sfx/creature-hurt-1.ogg': CC0 + '80-CC0-RPG-SFX/creature_hurt_01.ogg',
  'sfx/creature-hurt-2.ogg': CC0 + '80-CC0-RPG-SFX/creature_hurt_02.ogg',
  'sfx/creature-die-1.ogg': CC0 + '80-CC0-RPG-SFX/creature_die_01.ogg',
  'sfx/creature-roar-1.ogg': CC0 + '80-CC0-RPG-SFX/creature_roar_01.ogg',
  'sfx/creature-roar-2.ogg': CC0 + '80-CC0-RPG-SFX/creature_roar_03.ogg',
  'sfx/creature-monster-1.ogg': CC0 + '80-CC0-RPG-SFX/creature_monster_01.ogg',
  'sfx/creature-monster-2.ogg': CC0 + '80-CC0-RPG-SFX/creature_monster_03.ogg',
  'sfx/creature-slime-1.ogg': CC0 + '80-CC0-RPG-SFX/creature_slime_01.ogg',
  'sfx/creature-slime-2.ogg': CC0 + '80-CC0-RPG-SFX/creature_slime_03.ogg',
  'sfx/minion-hurt-1.ogg': CC0 + '80-CC0-creature-SFX/hurt_01.ogg',
  'sfx/minion-hurt-2.ogg': CC0 + '80-CC0-creature-SFX/hurt_03.ogg',
  'sfx/minion-die-1.ogg': CC0 + '80-CC0-creature-sfx-2/die_01.ogg',
  'sfx/minion-die-2.ogg': CC0 + '80-CC0-creature-sfx-2/die_03.ogg',
  'sfx/grunt-1.ogg': CC0 + '80-CC0-creature-SFX/grunt_01.ogg',
  'sfx/grunt-2.ogg': CC0 + '80-CC0-creature-SFX/grunt_03.ogg',
  'sfx/player-hurt-1.ogg': CC0 + '80-CC0-creature-sfx-2/human_01.ogg',
  'sfx/player-hurt-2.ogg': CC0 + '80-CC0-creature-sfx-2/human_03.ogg',

  // footsteps / interaction
  'sfx/footstep-1.ogg': CC0 + 'kenney_impactsounds/Audio/footstep_grass_000.ogg',
  'sfx/footstep-2.ogg': CC0 + 'kenney_impactsounds/Audio/footstep_grass_001.ogg',
  'sfx/footstep-3.ogg': CC0 + 'kenney_impactsounds/Audio/footstep_grass_002.ogg',
  'sfx/footstep-hard-1.ogg': CC0 + 'kenney_impactsounds/Audio/footstep_concrete_000.ogg',
  'sfx/footstep-hard-2.ogg': CC0 + 'kenney_impactsounds/Audio/footstep_concrete_001.ogg',
  'sfx/pickup-gem.ogg': CC0 + '80-CC0-RPG-SFX/item_gem_01.ogg',
  'sfx/pickup-coin.ogg': CC0 + '80-CC0-RPG-SFX/item_coins_01.ogg',
  'sfx/search-cloth.ogg': CC0 + 'kenney_rpgaudio/Audio/cloth1.ogg',
  'sfx/search-creak.ogg': CC0 + 'kenney_rpgaudio/Audio/creak1.ogg',

  // stingers
  'sfx/jingle-win.ogg': CC0 + 'kenney_musicjingles/Audio/Pizzicato jingles/jingles_PIZZI10.ogg',
  'sfx/jingle-lose.ogg': CC0 + 'kenney_musicjingles/Audio/Pizzicato jingles/jingles_PIZZI07.ogg',
  'sfx/jingle-alert.ogg': CC0 + 'kenney_musicjingles/Audio/Hit jingles/jingles_HIT16.ogg',
  'sfx/jingle-level.ogg': CC0 + 'kenney_musicjingles/Audio/8-Bit jingles/jingles_NES16.ogg',

  // music
  'music/combat-fast.ogg': FIGHT + 'music/combat-loop.ogg',
  'music/combat-epic.ogg': FIGHT + 'music/combat-determined-pursuit.ogg',
  'music/boss-epic.ogg': BOSS + 'epic_boss.ogg',
  'music/menu.ogg': FIGHT + 'music/menu-loop.ogg',
};

async function fetchWithRetry(url, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(encodeURI(url));
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}

const SOURCES = {
  cc0: {
    repository: 'https://github.com/Silentnoob21/cc0-public-domain-sounds',
    licenseUrl: 'https://raw.githubusercontent.com/Silentnoob21/cc0-public-domain-sounds/main/LICENSE',
    license: 'CC0 1.0 Universal',
    credit: 'Kenney / rubberduck 等 CC0 音效合集（仓库汇总）',
  },
  fight: {
    repository: 'https://github.com/osdeving/borrow-fighters',
    attribution: 'https://github.com/osdeving/borrow-fighters/blob/main/assets/audio/ATTRIBUTION.md',
    license: 'CC0 1.0 Universal',
    credit: 'Fast Fight by Ville Nousiainen, loop edit by XCVG; Determined Pursuit by Emma_MA; Menu Loop by Akikazer',
  },
  boss: {
    repository: 'https://github.com/jiajie96/demongate',
    attribution: 'https://github.com/jiajie96/demongate/blob/main/assets/audio/CREDITS.md',
    license: 'CC0 1.0 Universal',
    credit: 'Epic Boss Battle by Juhani Junkala',
  },
};

await mkdir(path.join(OUT, 'sfx'), { recursive: true });
await mkdir(path.join(OUT, 'music'), { recursive: true });

const entries = [];
for (const [local, url] of Object.entries(FILES)) {
  const buf = await fetchWithRetry(url);
  if (buf.length < 100) throw new Error(`suspiciously small: ${local}`);
  const dest = path.join(OUT, local.replace(/\//g, path.sep));
  await writeFile(dest, buf);
  const source = url.startsWith(CC0) ? 'cc0' : url.startsWith(BOSS) ? 'boss' : 'fight';
  entries.push({
    file: local,
    bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
    source: SOURCES[source],
    upstream: url,
  });
  console.log(`${local} ${buf.length}B`);
}

const manifest = {
  generatedAt: new Date().toISOString(),
  use: '个人非商用网页游戏原型；CC0 允许使用与再分发，保留来源便于追溯。',
  note: '原始 OGG 字节未修改；运行时仅调整增益、播放速率、淡入淡出与随机取用。',
  files: entries,
};
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`done: ${entries.length} files, ${entries.reduce((a, b) => a + b.bytes, 0)} bytes`);
