// 云服务接入（WorkBuddy Cloud Service）
// 环境：wbapp_kpT2GS8ROzwnLqAL8t29yH（峡谷撤离战 · 当前线上部署）
// 初始化参数取自云服务 activate 返回的 publicConfig —— 这里全部是"可公开"值，
// 权限由服务端按 Origin 校验，前端不持有任何密钥。
//
// 设计原则：
// 1) 云服务是**可选增强**，不是硬依赖。未登录 / 网络失败 / 未部署到正式域名时，
//    游戏必须照常可玩（本地 localStorage 存档）。
// 2) 一旦登录，云端存档成为权威：进入时以云端覆盖本地，退出/结算时回写云端。
// 3) 不做任何匿名登录或伪造会话 —— 没有身份就只走本地。

const PUBLIC_CONFIG = {
  resourceId: 'wbcs_kFPMCU5CdqZWdEJRWO7cCn',
  endpoint: 'https://rift-extract-arena.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_kpT2GS8ROzwnLqAL8t29yH_47hXU5DfPY6dE9bTUVGL5OeJ7LctOMOo',
};

const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('cloudDebug');
const log = (...a) => { if (DEBUG) console.log('[cloud]', ...a); };

// ---------- 状态 ----------
export const cloudState = {
  available: false, // SDK 是否加载成功
  session: null, // 当前会话（{ user }）
  userName: null,
  online: false, // 云端存档是否可用（已登录且读写成功）
  lastError: null,
  syncedAt: 0,
  dirty: false, // 本地有未上传的改动
};

let cloud = null;
let initPromise = null;
let saveTimer = null;

// ---------- 初始化 ----------
function sdk() {
  return typeof window !== 'undefined' ? window.WorkBuddyCloud : null;
}

export function initCloud() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const s = sdk();
    if (!s || typeof s.createWorkBuddyCloud !== 'function') {
      cloudState.available = false;
      cloudState.lastError = 'SDK 未加载';
      log('SDK missing');
      return null;
    }
    try {
      cloud = s.createWorkBuddyCloud({
        endpoint: PUBLIC_CONFIG.endpoint,
        oauthRelayBaseUrl: PUBLIC_CONFIG.oauthRelayBaseUrl,
        publishableKey: PUBLIC_CONFIG.publishableKey,
      });
      cloudState.available = true;
      log('client ready');
      // 恢复已有会话（刷新后保持登录）
      const { data: session } = await cloud.auth.getSession();
      if (session) {
        cloudState.session = session;
        cloudState.userName = (session.user && session.user.name) || null;
        log('session restored', !!session);
      }
      return cloud;
    } catch (e) {
      cloudState.available = false;
      cloudState.lastError = e && e.message ? e.message : String(e);
      log('init failed', cloudState.lastError);
      return null;
    }
  })();
  return initPromise;
}

// ---------- 登录 / 登出 ----------
// 支持三种进入方式：
//   1) 游客 —— 完全不登录，进度存本机（默认，一键开玩）
//   2) 账号密码登录 —— 邮箱 + 密码
//   3) 快速注册 —— 邮箱收验证码 → 设密码，两步完成
// 注意：云服务的注册接口强制要求先验证码（SDK 明确拒绝纯用户名+密码注册），
// 所以"快速创建账号"只能是"输邮箱 → 收码 → 设密码"，无法跳过验证。

function normEmail(v) {
  return String(v || '').trim().toLowerCase();
}

export function validEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normEmail(v));
}

// 登录（已有账号）
export async function passwordSignIn(email, password) {
  await initCloud();
  if (!cloud) return { error: { message: '云服务未就绪' } };
  const e = normEmail(email);
  if (!validEmail(e)) return { error: { message: '请输入正确的邮箱地址' } };
  if (!password || password.length < 6) return { error: { message: '密码至少 6 位' } };
  try {
    const { data, error } = await cloud.auth.signInWithPassword({ email: e, password });
    if (error) {
      // 服务端对"账号不存在"和"密码错误"返回同一句英文，出于安全不区分，这里统一译为中文
      const m = String(error.message || '');
      if (/incorrect|invalid.*credential|username or password/i.test(m)) {
        return { error: { message: '邮箱或密码不正确' } };
      }
      if (/not.?found|no user/i.test(m)) return { error: { message: '该邮箱还没有注册，请先创建账号' } };
      return { error: { message: m || '登录失败' } };
    }
    if (data && data.session) {
      cloudState.session = data.session;
      cloudState.userName = (data.session.user && data.session.user.name) || e;
    }
    return { data, error: null };
  } catch (err) {
    return { error: { message: err.message || '登录失败' } };
  }
}

// 注册第一步：发送邮箱验证码
export async function requestSignUpCode(email) {
  await initCloud();
  if (!cloud) return { error: { message: '云服务未就绪' } };
  const e = normEmail(email);
  if (!validEmail(e)) return { error: { message: '请输入正确的邮箱地址' } };
  try {
    const { data, error } = await cloud.auth.sendOtp({ email: e });
    if (error) return { error };
    return { data, error: null };
  } catch (err) {
    return { error: { message: err.message || '验证码发送失败' } };
  }
}

// 注册第二步：校验验证码并设置密码，成功后直接登录
export async function completeSignUp(email, code, password) {
  await initCloud();
  if (!cloud) return { error: { message: '云服务未就绪' } };
  const e = normEmail(email);
  if (!validEmail(e)) return { error: { message: '请输入正确的邮箱地址' } };
  if (!/^\d{4,8}$/.test(String(code || '').trim())) return { error: { message: '请输入邮件里的验证码' } };
  if (!password || password.length < 6) return { error: { message: '密码至少 6 位' } };
  try {
    // 重新取一次 verificationId（页面刷新或超时后可能失效）
    const otp = await cloud.auth.sendOtp({ email: e });
    if (otp.error) return { error: otp.error };
    const verificationId = otp.data && otp.data.verificationId;
    const verified = await cloud.auth.verifyOtp({
      email: e,
      token: String(code).trim(),
      verificationId,
      isExistingUser: false,
    });
    if (verified.error) {
      const m = verified.error.message || '';
      if (/code|invalid|expired/i.test(m)) return { error: { message: '验证码不正确或已过期' } };
      return { error: verified.error };
    }
    // verifyOtp 已返回会话时无需再注册密码
    if (verified.data && verified.data.session) {
      cloudState.session = verified.data.session;
      cloudState.userName = (verified.data.session.user && verified.data.session.user.name) || e;
      return { data: verified.data, error: null };
    }
    const token = verified.data && verified.data.verificationToken;
    if (!token) return { error: { message: '验证失败，请重新获取验证码' } };
    const { data, error } = await cloud.auth.signUp({ email: e, password, verificationToken: token });
    if (error) {
      if (error.code === '23505' || /exist/i.test(error.message || '')) {
        return { error: { message: '该邮箱已注册，请直接登录' } };
      }
      return { error };
    }
    if (data && data.session) {
      cloudState.session = data.session;
      cloudState.userName = (data.session.user && data.session.user.name) || e;
    }
    return { data, error: null };
  } catch (err) {
    return { error: { message: err.message || '注册失败' } };
  }
}

export async function signIn() {
  await initCloud();
  if (!cloud) return { error: { message: '云服务未就绪' } };
  // redirectTo 必须是站点根路径（子路径会 404，回调参数丢失）。
  // 保留应用自身查询参数（如 ?sharecode=），只剔除 code/state/provider。
  const back = new URL(location.href);
  back.pathname = '/';
  for (const k of ['code', 'state', 'provider']) back.searchParams.delete(k);
  const { data, error } = await cloud.auth.signInWithOAuth({
    provider: 'workbuddy',
    redirectTo: back.toString(),
  });
  if (error) return { error };
  // 必须在同一标签页跳转：PKCE 校验值存在当前标签的 sessionStorage 里
  location.assign(data.url);
  return { data };
}

export async function signOut() {
  if (!cloud) return;
  try { await cloud.auth.signOut(); } catch { /* 忽略 */ }
  cloudState.session = null;
  cloudState.userName = null;
  cloudState.online = false;
  cloudState.syncedAt = 0;
}

// 处理登录回调。必须在任何初始化逻辑之前调用，否则守卫会拆掉页面导致 code 失效。
// 返回 true 表示刚刚完成了一次登录回调。
export async function handleAuthCallback() {
  await initCloud();
  if (!cloud) return false;
  const url = new URL(location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return false;
  const provider = url.searchParams.get('provider');
  if (provider !== 'workbuddy') return false;
  const fn = cloud.auth.handleWorkBuddyCallback;
  if (typeof fn !== 'function') {
    cloudState.lastError = 'SDK 缺少 WorkBuddy 回调能力';
    return false;
  }
  const { data: session, error } = await fn.call(cloud.auth);
  if (error) {
    cloudState.lastError = error.message;
    log('callback error', error.message);
    return false;
  }
  if (!session) return false;
  // 登录成功：清掉回调参数，保留 sharecode 等业务参数
  for (const k of ['code', 'state', 'provider']) url.searchParams.delete(k);
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  cloudState.session = session;
  cloudState.userName = (session.user && session.user.name) || null;
  log('callback ok');
  return true;
}

// ---------- 云端存档 ----------
// 存档表 game_profiles：owner_id 由数据库 DEFAULT auth.uid() 填充，前端绝不传 owner_id。
// 一并只存"跨设备需要延续"的字段；背包/装备等对局内临时状态不入库。

function packProfile(profile) {
  // Keep collection/reward claims in the existing JSONB stats column so we do
  // not require a database migration for the local profile schema.
  const stats = {
    ...(profile.stats || {}),
    _riftCollection: profile.collection || [],
    _riftDailyContracts: profile.dailyContracts || null,
  };
  return {
    owner_name: cloudState.userName || null,
    hero: profile.hero || 'ezreal',
    gold: Math.max(0, Math.round(profile.gold || 0)),
    level: 1,
    stats,
    equip: profile.equip || [],
    stash: profile.stash || [],
    settings: profile.settings || {},
    client_updated_at: new Date().toISOString(),
  };
}

function unpackRow(row) {
  if (!row) return null;
  const savedStats = { ...(row.stats || {}) };
  const collection = Array.isArray(savedStats._riftCollection) ? savedStats._riftCollection : undefined;
  const dailyContracts = savedStats._riftDailyContracts || undefined;
  delete savedStats._riftCollection;
  delete savedStats._riftDailyContracts;
  return {
    gold: row.gold,
    hero: row.hero,
    stats: savedStats,
    collection,
    dailyContracts,
    equip: row.equip || [],
    stash: row.stash || [],
    settings: row.settings || {},
    _syncedAt: row.client_updated_at || row.updated_at || null,
  };
}

// 拉取云端存档（登录后才可调用）
export async function pullProfile() {
  await initCloud();
  if (!cloud || !cloudState.session) return { data: null, error: { message: '未登录' } };
  try {
    const { data, error } = await cloud.database
      .from('game_profiles')
      .select('*')
      .maybeSingle();
    if (error) {
      cloudState.lastError = error.message;
      explainDbError(error.code);
      return { data: null, error };
    }
    cloudState.online = true;
    cloudState.syncedAt = Date.now();
    return { data: unpackRow(data), error: null };
  } catch (e) {
    cloudState.lastError = e.message;
    return { data: null, error: { message: e.message } };
  }
}

// 上传存档（upsert，按 owner_id 唯一键覆盖）
export async function pushProfile(profile) {
  await initCloud();
  if (!cloud || !cloudState.session) return { error: { message: '未登录' } };
  try {
    const row = packProfile(profile);
    // owner_id 有 UNIQUE 约束，用 onConflict 做 upsert；不传 owner_id 让 DB 填
    const { data, error } = await cloud.database
      .from('game_profiles')
      .upsert(row, { onConflict: 'owner_id' })
      .select();
    if (error) {
      cloudState.lastError = error.message;
      explainDbError(error.code);
      return { error };
    }
    cloudState.online = true;
    cloudState.syncedAt = Date.now();
    cloudState.dirty = false;
    log('pushed', Array.isArray(data) ? data.length : 0);
    return { data, error: null };
  } catch (e) {
    cloudState.lastError = e.message;
    return { error: { message: e.message } };
  }
}

// 延迟合并上传：避免每次金币变动都打一次接口
export function schedulePush(profile, delay = 2500) {
  cloudState.dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  // 2026-12-07：延迟 2500ms 期间 profile 可能已被 applyCloudProfile 整体替换。
  // 冻结一份快照，避免把旧金币/旧仓库回写成"最新"云端存档。
  const snap = JSON.parse(JSON.stringify(profile));
  saveTimer = setTimeout(() => {
    saveTimer = null;
    pushProfile(snap).catch(() => {});
  }, delay);
}

// ---------- 战报 ----------
// game_records：公开读（排行榜/最近战报），只能插入自己的记录。
export async function submitRecord(rec) {
  await initCloud();
  if (!cloud || !cloudState.session) return { error: { message: '未登录' } };
  try {
    const { data, error } = await cloud.database
      .from('game_records')
      .insert({
        owner_name: cloudState.userName || null,
        hero: rec.hero || 'ezreal',
        result: rec.result || 'unknown',
        kills: Math.max(0, Math.round(rec.kills || 0)),
        gold: Math.max(0, Math.round(rec.gold || 0)),
        level: Math.max(1, Math.round(rec.level || 1)),
        duration_sec: Math.max(0, Math.round(rec.duration || 0)),
      })
      .select();
    if (error) {
      cloudState.lastError = error.message;
      return { error };
    }
    return { data, error: null };
  } catch (e) {
    return { error: { message: e.message } };
  }
}

export async function fetchRecentRecords(limit = 10) {
  await initCloud();
  if (!cloud || !cloudState.session) return { data: [], error: { message: '未登录' } };
  try {
    const { data, error } = await cloud.database
      .from('game_records')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return { data: [], error };
    return { data: data || [], error: null };
  } catch (e) {
    return { data: [], error: { message: e.message } };
  }
}

// 错误归类：把常见数据库错误翻译成可读提示，绝不静默失败
function explainDbError(code) {
  if (code === '42P01') cloudState.lastError = '云端数据表尚未创建';
  else if (code === '42501') cloudState.lastError = '没有权限（请重新登录）';
  else if (code === '23505') cloudState.lastError = '存档冲突，已重试';
}

export function cloudStatusText() {
  if (!cloudState.available) return '云服务不可用';
  if (!cloudState.session) return '未登录';
  if (cloudState.online) return '云端已同步';
  return '已登录 · 未同步';
}
