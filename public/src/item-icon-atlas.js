// AI generated game-art atlas manifest. Each 4x4 PNG contains a consistent family
// of item renders; slot coordinates map each catalog ID to its own artwork.
const atlases = [
  ['doran_blade','doran_ring','doran_shield','jungle_knife','boots_berserker','boots_sorcerer','boots_steel','boots_mercury','long_sword','amp_tome','cloth_armor','null_mantle','ruby_crystal','infinity_edge','trinity_force','botrk'],
  ['bloodthirster','phantom_dancer','black_cleaver','collector','serylda','lord_dominik','maw','death_dance','frost_hammer','ghostblade','eclipse','divine_sunderer','guinsoo','nashor_tooth','guardian_angel','worldbreaker_edge'],
  ['night_edge','stormrazor','rapid_fire','rabadon','heart_of_the_rift','ludens','void_staff','zhonya','morello','rylais','rod_of_ages','lich_bane','infinity_orb','banshee','liandry','archangel'],
  ['cosmic_drive','randuin','thornmail','sunfire','spirit_visage','steraks','warmog','deadman','frozen_heart','abyssal','locket','force_nature','mercurial','hp_potion','mp_potion','elixir_iron'],
  ['elixir_sorcery','elixir_wrath','ward','recall_scroll','hextech_luck_chip','essence_shard','blue_essence','rune_dust','magic_dust','wolf_fang','bird_feather','frog_leg','stone_core','crab_shell','red_ember','blue_essence_core'],
  ['void_crystal','hextech_crystal','turret_plate','summoner_badge','ancient_coin','void_eye','hero_shard','skin_shard','emote_trophy','portal_key','dragon_scale','champion_cup','baron_fang','baron_ichor'],
];

export const AI_ITEM_ICONS = Object.create(null);
atlases.forEach((ids, atlasIndex) => ids.forEach((id, slot) => {
  AI_ITEM_ICONS[id] = {
    src: `/assets/item-icons-ai/atlas-${String(atlasIndex + 1).padStart(2, '0')}.png`,
    x: slot % 4,
    y: Math.floor(slot / 4),
  };
}));
