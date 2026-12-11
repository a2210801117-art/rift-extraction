// 键位配置：默认技能 = Q / E / R / T（W 让给移动），道具 1-6，支持自定义并持久化。
// 设计原则：移动键（WASD / 方向键）永远不允许被技能占用，避免"走路误放技能"。

export const DEFAULT_BINDS = {
  q: 'KeyQ',
  w: 'KeyE', // 第二个技能（原 W 技能）落到 E
  e: 'KeyR', // 第三个技能落到 R
  r: 'KeyT', // 大招落到 T
  summoner1: 'KeyG',
  summoner2: 'KeyF',
  recall: 'KeyB',
  backpack: 'Tab',
  bigmap: 'KeyM',
  voice: 'KeyC',
  jump: 'KeyV',
  oracle: 'KeyY',
  interact: 'Space',
  sprint: 'ShiftLeft',
};

// 绝对保留：移动、UI、系统键不能被绑定占用
export const RESERVED = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Escape', 'Enter', 'F5', 'F11', 'F12',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6',
]);

export const BIND_LABELS = {
  q: '技能 1',
  w: '技能 2',
  e: '技能 3',
  r: '终极技能',
  summoner1: '召唤师技能 1（闪现）',
  summoner2: '召唤师技能 2（治疗）',
  recall: '回城',
  backpack: '背包',
  bigmap: '大地图',
  voice: '队伍语音',
  jump: '跳跃',
  oracle: '先知之眼',
  interact: '搜刮 / 交互',
  sprint: '冲刺',
};

// 键码 → 展示名
export function keyLabel(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] || code;
  return {
    Tab: 'Tab', Space: '空格', ShiftLeft: '左 Shift', ShiftRight: '右 Shift',
    Escape: 'Esc', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl',
    AltLeft: '左 Alt', AltRight: '右 Alt', CapsLock: 'Caps',
    MouseLeft: '鼠标左键', MouseRight: '鼠标右键',
  }[code] || code.replace(/^(Key|Digit)/, '');
}

// 合并用户自定义（非法项与保留键会被丢弃）
export function resolveBinds(saved) {
  const out = { ...DEFAULT_BINDS };
  if (!saved || typeof saved !== 'object') return out;
  const savedSlots = new Set(Object.keys(saved).filter((slot) => slot in DEFAULT_BINDS));
  // Preserve defaults for every untouched slot, so an old saved voice=V
  // cannot silently steal the newly assigned V jump binding.
  const used = new Set(Object.entries(DEFAULT_BINDS).filter(([slot]) => !savedSlots.has(slot)).map(([, code]) => code));
  for (const [slot, code] of Object.entries(saved)) {
    if (!(slot in DEFAULT_BINDS)) continue;
    if (typeof code !== 'string' || !code) continue;
    if (RESERVED.has(code)) continue; // 保留键不可占用
    if (used.has(code)) continue; // 同一键不能绑两个功能
    out[slot] = code;
    used.add(code);
  }
  return out;
}

// 检查两个功能是否撞键；返回冲突的槽位名数组
export function findConflicts(binds) {
  const seen = new Map();
  const dup = [];
  for (const [slot, code] of Object.entries(binds)) {
    if (!code) continue;
    if (seen.has(code)) dup.push([seen.get(code), slot, code]);
    else seen.set(code, slot);
  }
  return dup;
}
