import { AI_ITEM_ICONS } from './item-icon-atlas.js';
// Explicit item identities keep same-slot gear from collapsing into one generic icon.
const ITEM_MOTIFS = {
  doran_blade:'sword', doran_ring:'ring', doran_shield:'shield', jungle_knife:'trident',
  boots_berserker:'berserkerBoot', boots_sorcerer:'sorcererBoot', boots_steel:'steelBoot', boots_mercury:'mercuryBoot',
  long_sword:'sword', amp_tome:'book', cloth_armor:'armor', null_mantle:'cloak', ruby_crystal:'gem',
  infinity_edge:'sword', trinity_force:'trident', botrk:'fang', bloodthirster:'bloodSword', phantom_dancer:'dual',
  black_cleaver:'axe', collector:'crossbow', serylda:'dagger', lord_dominik:'bow', maw:'dragon',
  death_dance:'dual', frost_hammer:'hammer', ghostblade:'dagger', eclipse:'crescent', divine_sunderer:'sword',
  guinsoo:'sword', nashor_tooth:'fang', guardian_angel:'wing', worldbreaker_edge:'sword', night_edge:'crescent',
  stormrazor:'bolt', rapid_fire:'crossbow', rabadon:'crown', heart_of_the_rift:'heart', ludens:'orb',
  void_staff:'staff', zhonya:'hourglass', morello:'book', rylais:'staff', rod_of_ages:'hourglass',
  lich_bane:'sword', infinity_orb:'orb', banshee:'cloak', liandry:'flame', archangel:'staff', cosmic_drive:'orb',
  randuin:'shield', thornmail:'armor', sunfire:'flame', spirit_visage:'mask', steraks:'gauntlet', warmog:'armor',
  deadman:'armor', frozen_heart:'gem', abyssal:'mask', locket:'shield', force_nature:'leaf', mercurial:'potion',
  hp_potion:'potion', mp_potion:'orb', elixir_iron:'potion', elixir_sorcery:'orb', elixir_wrath:'flame',
  ward:'eye', recall_scroll:'scroll', essence_shard:'shard', blue_essence:'gem', rune_dust:'shard', magic_dust:'orb',
  wolf_fang:'fang', bird_feather:'feather', frog_leg:'frog', stone_core:'stone', crab_shell:'shell', red_ember:'flame',
  blue_essence_core:'orb', void_crystal:'shard', hextech_crystal:'gem', turret_plate:'plate', summoner_badge:'badge',
  ancient_coin:'coin', void_eye:'eye', hero_shard:'portrait', skin_shard:'shard', emote_trophy:'trophy',
  portal_key:'key', dragon_scale:'scale', champion_cup:'trophy', baron_fang:'fang', baron_ichor:'gem',
};
export function itemMotifFor(item) {
  if (ITEM_MOTIFS[item.id]) return ITEM_MOTIFS[item.id];
  const text = `${item.id} ${item.name}`.toLowerCase();
  if (/doran_ring|ring|戒/.test(text)) return 'ring';
  if (/jungle_knife|trident|猎手短刃/.test(text)) return 'trident';
  if (/amp_tome|morello|book|典籍|秘典/.test(text)) return 'book';
  if (/hourglass|zhonya|沙漏|时光/.test(text)) return 'hourglass';
  if (/crown|rabadon|帽|王冠/.test(text)) return 'crown';
  if (/cloak|mantle|veil|斗篷|面纱/.test(text)) return 'cloak';
  if (/gauntlet|glove|护手|手套/.test(text)) return 'gauntlet';
  if (/mask|面具/.test(text)) return 'mask';
  if (/orb|sphere|法球|宝珠/.test(text)) return 'orb';
  if (/火|sunfire|liandry/.test(text)) return 'flame';
  if (/storm|bolt|雷|电/.test(text)) return 'bolt';
  if (/dagger|knife|短刃|匕首/.test(text)) return 'dagger';
  if (/potion|药|药剂|回复|治疗|药水/.test(text)) return 'potion';
  if (/bow|弓/.test(text)) return 'bow';
  if (/shield|盾/.test(text)) return 'shield';
  if (/armor|甲|护胸|胸甲|铠/.test(text)) return 'armor';
  if (/helm|头盔|帽|头冠/.test(text)) return 'helm';
  if (/boot|靴/.test(text)) return 'boots';
  if (/ring|戒/.test(text)) return 'ring';
  if (/staff|法杖|杖/.test(text)) return 'staff';
  if (/book|书|典籍/.test(text)) return 'book';
  if (/axe|斧/.test(text)) return 'axe';
  if (/sword|blade|剑|刀|刃/.test(text)) return 'sword';
  if (/gem|crystal|晶|宝石|水晶/.test(text)) return 'gem';
  if (/trophy|relic|奖|遗物|符文|核心|徽记/.test(text)) return 'relic';
  if (item.type === 'cons') return 'potion';
  if (item.type === 'mat') return 'gem';
  if (item.type === 'trophy') return 'relic';
  return 'armor';
}

export function itemArtMarkup(item) {
  const ai=AI_ITEM_ICONS[item.id] || AI_ITEM_ICONS.blue_essence;
  const x=(ai.x*100/3).toFixed(3),y=(ai.y*100/3).toFixed(3);
  const label=String(item.name||item.id).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  return `<span class="item-art item-art-ai" data-item="${item.id}" role="img" aria-label="${label}" style="--ai-item-atlas:url('${ai.src}');--ai-item-x:${x}%;--ai-item-y:${y}%"></span>`;
}