// 每日远征委托：目标按本地日期轮换，进度跨局保留；未完成不会清零惩罚。
const CONTRACT_ROTATION = [
  [
    { id: 'salvage', name: '拆解补给线', desc: '开启补给容器', goal: 5, reward: 360, icon: '⌕', field: 'opened' },
    { id: 'bounty', name: '清剿悬赏', desc: '击败单位', goal: 12, reward: 420, icon: '⚔', field: 'kills' },
    { id: 'extraction', name: '高价值撤离', desc: '单次撤离带出物资估值', goal: 1200, reward: 650, icon: '⇧', field: 'haul' },
  ],
  [
    { id: 'salvage', name: '拆解补给线', desc: '开启补给容器', goal: 4, reward: 300, icon: '⌕', field: 'opened' },
    { id: 'bounty', name: '清剿悬赏', desc: '击败单位', goal: 15, reward: 500, icon: '⚔', field: 'kills' },
    { id: 'boss', name: '巨物猎手', desc: '击败首领', goal: 1, reward: 700, icon: '◈', field: 'bossKills' },
  ],
  [
    { id: 'salvage', name: '拆解补给线', desc: '开启补给容器', goal: 6, reward: 420, icon: '⌕', field: 'opened' },
    { id: 'bounty', name: '清剿悬赏', desc: '击败单位', goal: 10, reward: 360, icon: '⚔', field: 'kills' },
    { id: 'extraction', name: '高价值撤离', desc: '单次撤离带出物资估值', goal: 1600, reward: 800, icon: '⇧', field: 'haul' },
  ],
];

const dateKey = (date) => date.toISOString().slice(0, 10);

export function ensureDailyContracts(profile, date = new Date()) {
  const today = dateKey(date);
  if (profile.dailyContracts?.date === today && Array.isArray(profile.dailyContracts.entries)) return profile.dailyContracts;
  const day = Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86400000);
  const templates = CONTRACT_ROTATION[((day % CONTRACT_ROTATION.length) + CONTRACT_ROTATION.length) % CONTRACT_ROTATION.length];
  profile.dailyContracts = {
    date: today,
    perfectPaid: false,
    entries: templates.map((t) => ({ ...t, progress: 0, paid: false })),
  };
  return profile.dailyContracts;
}

// 在整局结算时调用，领取的金币直接进入账号余额；受困、撤离失败不会推进撤离类目标。
export function settleDailyContracts(profile, result, lootValue = 0, runBoard = null) {
  const board = runBoard || ensureDailyContracts(profile);
  profile.dailyContracts = board;
  const rewards = [];
  const extracted = result.result === 'extract';
  for (const c of board.entries) {
    if (c.paid) continue;
    const delta = c.field === 'haul'
      ? (extracted ? lootValue : 0)
      : c.field === 'bossKills'
        ? (result.bossKills || 0)
        : (result[c.field] || 0);
    c.progress = c.field === 'haul'
      ? Math.max(c.progress, Math.min(c.goal, delta))
      : Math.min(c.goal, c.progress + delta);
    if (c.progress >= c.goal) {
      c.paid = true;
      profile.gold += c.reward;
      rewards.push({ name: c.name, gold: c.reward });
    }
  }
  if (!board.perfectPaid && board.entries.every((c) => c.paid)) {
    board.perfectPaid = true;
    profile.gold += 500;
    rewards.push({ name: '委托全清 · 额外奖金', gold: 500 });
  }
  return rewards;
}
