// 存档（localStorage）+ 云同步挂钩
import { CHAMPIONS, EQUIP_SLOTS, QUICK_SLOTS, SAFEBOX_SIZE, ITEMS, BACKPACK_COLS, BACKPACK_ROWS } from './data.js';
import { cloudState, schedulePush } from './cloud.js';

const KEY = 'rift_extract_save_v1';

export function defaultProfile() {
  return {
    v: 1,
    gold: 2000,
    hero: 'ezreal',
    runes: ['conqueror', 'triumph', 'alacrity', 'coup_de_grace', 'cosmic_insight'],
    equip: new Array(EQUIP_SLOTS).fill(null),
    quick: new Array(QUICK_SLOTS).fill(null),
    safe: new Array(SAFEBOX_SIZE).fill(null),
    stash: [
      { id: 'doran_blade', qty: 1 },
      { id: 'doran_ring', qty: 1 },
      { id: 'doran_shield', qty: 1 },
      { id: 'hp_potion', qty: 3 },
      { id: 'ward', qty: 1 },
    ],
    collection: [],
    dailyContracts: null,
    stats: { raids: 0, extracts: 0, deaths: 0, kills: 0, earned: 0, bestHaul: 0, bestKills: 0 },
    history: [],
    settings: { volume: 0.6, sens: 1.0, quality: 'high' },
    tutorial: false,
    tutorialLoot: false,
    tutorialExtract: false,
    // 一次性提示的"已看过"标记，必须在这里声明默认值，
    // 否则老存档没有该字段时会被当成 undefined，可能重复触发。
    tutorialTower: false,
    tutorialBaron: false,
  };
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    const p = JSON.parse(raw);
    const d = defaultProfile();
    const out = { ...d, ...p, stats: { ...d.stats, ...(p.stats || {}) }, settings: { ...d.settings, ...(p.settings || {}) } };
    // 校验
    if (!CHAMPIONS[out.hero]) out.hero = 'ezreal';
    out.equip = normalizeSlots(out.equip, EQUIP_SLOTS, 'equip');
    out.quick = normalizeSlots(out.quick, QUICK_SLOTS, 'cons');
    out.safe = normalizeSlots(out.safe, SAFEBOX_SIZE, 'any');
    out.stash = (out.stash || []).filter((s) => s && ITEMS[s.id] && s.qty > 0);
    out.collection = Array.isArray(out.collection) ? out.collection.filter((s) => s && ITEMS[s.id] && s.qty > 0) : [];
    out.runes = (out.runes || d.runes).filter((r) => r);
    return out;
  } catch (e) {
    console.warn('存档读取失败，使用默认存档', e);
    return defaultProfile();
  }
}

function normalizeSlots(arr, size, kind) {
  const out = new Array(size).fill(null);
  if (!Array.isArray(arr)) return out;
  for (let i = 0; i < size; i++) {
    const s = arr[i];
    if (!s || !ITEMS[s.id] || !(s.qty > 0)) continue;
    if (kind === 'equip' && ITEMS[s.id].type !== 'equip') continue;
    if (kind === 'cons' && ITEMS[s.id].type !== 'cons') continue;
    out[i] = { id: s.id, qty: Math.floor(s.qty) };
  }
  return out;
}

export function saveProfile(p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch (e) {
    console.warn('存档写入失败', e);
  }
  // 已登录云服务时顺带排队上传（延迟合并，避免每次金币变动都打接口）。
  // 云不可用 / 未登录时 schedulePush 内部直接返回，不影响本地存档。
  if (cloudState.session) schedulePush(p);
}

// 用云端数据覆盖本地存档。仅在"云端比本地新"或本地为空时调用，避免覆盖玩家本地进度。
export function applyCloudProfile(remote) {
  if (!remote) return null;
  const cur = loadProfile();
  // 2026-12-07：原 gold: Math.max(local, remote) 可"消费后拉旧档回金"，
  // 是稳定的刷金漏洞。改为按同步时间取权威一侧；老档无时间戳时仍以云端为准。
  const remoteTs = Date.parse(remote._syncedAt || '') || 0;
  const localTs = Date.parse(cur._syncedAt || '') || 0;
  const useRemote = remoteTs >= localTs;
  const pick = (rv, lv) => (useRemote ? rv : lv);
  const merged = {
    ...cur,
    gold: useRemote && Number.isFinite(remote.gold)
      ? Math.max(0, Math.round(remote.gold))
      : (cur.gold || 0),
    _syncedAt: pick(remote._syncedAt || null, cur._syncedAt || null),
    hero: pick(remote.hero, cur.hero) || cur.hero,
    collection: Array.isArray(pick(remote.collection, cur.collection))
      ? pick(remote.collection, cur.collection).filter((s) => s && ITEMS[s.id] && s.qty > 0)
      : cur.collection,
    dailyContracts: pick(remote.dailyContracts, cur.dailyContracts) || cur.dailyContracts,
    stats: useRemote ? { ...cur.stats, ...(remote.stats || {}) } : cur.stats,
    settings: useRemote ? { ...cur.settings, ...(remote.settings || {}) } : cur.settings,
    // 装备/仓库跟随权威一侧，避免旧云端覆盖本地新进度
    equip: normalizeSlots(pick(remote.equip, cur.equip), EQUIP_SLOTS, 'equip'),
    stash: (pick(remote.stash, cur.stash) || []).filter((s) => s && ITEMS[s.id]),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch (e) {
    console.warn('云端存档落地失败', e);
  }
  return merged;
}

export function resetProfile() {
  localStorage.removeItem(KEY);
  return defaultProfile();
}

// ---------- 列表（背包 / 仓库）工具 ----------
export const itemMaxStack = (id) => (ITEMS[id].type === 'equip' ? 1 : ITEMS[id].stack || 1);

export const itemFootprint = (id) => ITEMS[id]?.size || { w: 1, h: 1 };

function findBagSpot(list, id) {
  const size = itemFootprint(id);
  const used = new Uint8Array(BACKPACK_COLS * BACKPACK_ROWS);
  for (const it of list) {
    if (!it || !Number.isInteger(it.x) || !Number.isInteger(it.y)) continue;
    const d = itemFootprint(it.id);
    for (let y = it.y; y < it.y + d.h; y++) for (let x = it.x; x < it.x + d.w; x++) {
      if (x >= 0 && x < BACKPACK_COLS && y >= 0 && y < BACKPACK_ROWS) used[y * BACKPACK_COLS + x] = 1;
    }
  }
  for (let y = 0; y <= BACKPACK_ROWS - size.h; y++) for (let x = 0; x <= BACKPACK_COLS - size.w; x++) {
    let free = true;
    for (let yy = y; yy < y + size.h && free; yy++) for (let xx = x; xx < x + size.w; xx++) if (used[yy * BACKPACK_COLS + xx]) { free = false; break; }
    if (free) return { x, y };
  }
  return null;
}

export function packBackpack(list) {
  const placed = [];
  const pending = [];
  for (const it of list) {
    if (!it || !ITEMS[it.id] || !(it.qty > 0)) continue;
    const d = itemFootprint(it.id);
    const x = it.x, y = it.y;
    const inBounds = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x + d.w <= BACKPACK_COLS && y + d.h <= BACKPACK_ROWS;
    if (inBounds && !placed.some((other) => {
      const od = itemFootprint(other.id);
      return x < other.x + od.w && x + d.w > other.x && y < other.y + od.h && y + d.h > other.y;
    })) placed.push(it);
    else pending.push(it);
  }
  for (const it of pending) {
    const spot = findBagSpot(placed, it.id);
    if (!spot) continue;
    it.x = spot.x; it.y = spot.y; placed.push(it);
  }
  list.splice(0, list.length, ...placed);
  return list;
}

export function backpackCellsUsed(list) {
  return list.reduce((sum, it) => sum + (it ? itemFootprint(it.id).w * itemFootprint(it.id).h : 0), 0);
}

export function addToBackpack(list, id, qty) {
  packBackpack(list);
  const max = itemMaxStack(id);
  let left = qty;
  if (max > 1) for (const it of list) {
    if (left <= 0) break;
    if (it.id === id && it.qty < max) {
      const n = Math.min(left, max - it.qty);
      it.qty += n; left -= n;
    }
  }
  while (left > 0) {
    const spot = findBagSpot(list, id);
    if (!spot) break;
    const n = Math.min(left, max);
    list.push({ id, qty: n, x: spot.x, y: spot.y });
    left -= n;
  }
  return left;
}

// 往列表里添加物品，返回放不下的数量
export function addToList(list, id, qty, capacity) {
  const max = itemMaxStack(id);
  let left = qty;
  if (max > 1) {
    for (const s of list) {
      if (left <= 0) break;
      if (s && s.id === id && s.qty < max) {
        const add = Math.min(left, max - s.qty);
        s.qty += add;
        left -= add;
      }
    }
  }
  while (left > 0) {
    if (capacity != null && list.filter(Boolean).length >= capacity) break;
    const add = Math.min(left, max);
    list.push({ id, qty: add });
    left -= add;
  }
  return left;
}

export function removeFromList(list, id, qty) {
  let left = qty;
  for (let i = list.length - 1; i >= 0 && left > 0; i--) {
    const s = list[i];
    if (s && s.id === id) {
      const rm = Math.min(left, s.qty);
      s.qty -= rm;
      left -= rm;
      if (s.qty <= 0) list.splice(i, 1);
    }
  }
  return qty - left;
}

export function listValue(list) {
  let v = 0;
  for (const s of list) if (s) v += ITEMS[s.id].price * s.qty;
  return v;
}

export function listCount(list) {
  let n = 0;
  for (const s of list) if (s) n += s.qty;
  return n;
}
