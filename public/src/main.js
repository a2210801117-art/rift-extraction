// 入口：状态机（大厅 ↔ 对局 ↔ 结算）、渲染循环、存档结算
import * as THREE from 'three';
import { loadProfile, saveProfile, resetProfile, addToList, listValue } from './save.js';
import { UI } from './ui.js';
import { Raid } from './raid.js';
import { preloadHeroSkillSequences } from './fx.js';
import { Net } from './net.js';
import { input } from './input.js';
import { buildMapData } from './map.js';
import { ITEMS, RARITY, EQUIP_SLOTS, QUICK_SLOTS, SAFEBOX_SIZE } from './data.js';
import { ensureDailyContracts, settleDailyContracts } from './contracts.js';
import { unlockAudio, startBgm, stopBgm, setVolume, setHeroAudio, sfx } from './audio.js';
import { VoiceChat } from './voice.js';
import { resolveBinds, DEFAULT_BINDS, BIND_LABELS, keyLabel, RESERVED, findConflicts } from './keybinds.js';
import {
  initCloud, handleAuthCallback, signIn, signOut, pullProfile, pushProfile,
  submitRecord, fetchRecentRecords, cloudState, cloudStatusText, schedulePush,
  passwordSignIn, requestSignUpCode, completeSignUp, validEmail,
} from './cloud.js';
import { applyCloudProfile } from './save.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });

// ---------- 画质档位 ----------
// 三档：high（默认，独显/桌面）/ medium（集显、笔记本）/ low（弱机、移动端）。
// 自动降档：连续帧时间过高时自动往下调，避免玩家面对卡顿却不知道能改。
const QUALITY_PRESETS = {
  high: { pixelRatio: 1.5, shadows: true, shadowSize: 2048, aa: true, label: '高' },
  medium: { pixelRatio: 1.0, shadows: true, shadowSize: 1024, aa: true, label: '中' },
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 512, aa: false, label: '低' },
};
const QUALITY_ORDER = ['low', 'medium', 'high'];
let quality = 'high';
let autoDowngraded = false;

function applyQuality(name, { quiet = false } = {}) {
  const q = QUALITY_PRESETS[name] || QUALITY_PRESETS.high;
  quality = name in QUALITY_PRESETS ? name : 'high';
  const pr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = q.shadows ? THREE.PCFShadowMap : THREE.BasicShadowMap;
  // 已存在的平行光阴影贴图尺寸跟着档位走。
  // 注意：初始化阶段 raid 还没声明（TDZ），必须用 window.__raidNow 或 try 兜底。
  let scene = null;
  try { scene = raid?.scene || null; } catch { scene = null; }
  if (scene) {
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.shadow) {
        const size = o.shadow.mapSize;
        if (size.x !== q.shadowSize) {
          size.set(q.shadowSize, q.shadowSize);
          if (o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; }
        }
        o.castShadow = q.shadows;
      }
    });
  }
  document.documentElement.dataset.quality = quality;
  if (!quiet) {
    const sel = document.getElementById('qualitySelect');
    if (sel) sel.value = quality;
  }
  return quality;
}

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

let profile = loadProfile();
// 画质档位依赖存档，必须在 profile 之后初始化
quality = QUALITY_PRESETS[profile.settings?.quality] ? profile.settings.quality : 'high';
applyQuality(quality, { quiet: true });
buildMapData();
let raid = null;
let raidDailyContracts = null;
let net = null;
let voice = null;
let last = performance.now();

// ---------- 云存档 UI ----------
// 云服务是可选增强：未登录照常玩（本地存档），登录后云端成为跨设备权威。
function refreshCloudBadge() {
  const btn = document.getElementById('cloudBtn');
  const label = document.getElementById('cloudLabel');
  if (!btn || !label) return;
  btn.classList.toggle('on', cloudState.online);
  btn.classList.toggle('err', !!cloudState.lastError && !cloudState.online);
  // 窄屏放不下长文案，徽标一律用短词；完整说明放 title
  if (!cloudState.available) label.textContent = '离线';
  else if (!cloudState.session) label.textContent = '游客登录';
  else if (cloudState.online) label.textContent = cloudState.userName ? cloudState.userName : '已同步';
  else label.textContent = '待同步';
  btn.title = cloudState.session
    ? '云端存档：点击查看同步状态'
    : '当前为游客模式，进度存在本机。点击可登录或注册';
}

function ensureCloudPanel() {
  let el = document.getElementById('cloudPanel');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'cloudPanel';
  el.className = 'hidden';
  el.innerHTML = `
    <div class="cp-card">
      <h3>云存档</h3>
      <p class="cp-sub">登录后金币、装备、仓库与战绩保存到云端，换设备也能继续。<br>不登录也能直接玩，进度只存在本机浏览器。</p>
      <div class="cp-status" id="cpStatus">正在检查…</div>
      <div id="cpForms"></div>
      <div class="cp-err" id="cpErr"></div>
      <div class="cp-records" id="cpRecords"></div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    if (e.target === el) closeCloudPanel();
  });
  return el;
}

// 未登录时的三选一：游客 / 登录 / 注册
let cpTab = 'guest';
let cpSignupStage = 'email'; // email → code
let cpSignupEmail = '';

function field(id, label, type = 'text', placeholder = '') {
  return `<label class="cp-field"><span>${label}</span><input id="${id}" type="${type}" placeholder="${placeholder}" autocomplete="off" spellcheck="false" /></label>`;
}

function renderLoggedOut() {
  const forms = document.getElementById('cpForms');
  forms.innerHTML = `
    <div class="cp-tabs">
      <button class="cp-tab ${cpTab === 'guest' ? 'on' : ''}" data-tab="guest">游客直接玩</button>
      <button class="cp-tab ${cpTab === 'login' ? 'on' : ''}" data-tab="login">登录</button>
      <button class="cp-tab ${cpTab === 'signup' ? 'on' : ''}" data-tab="signup">快速注册</button>
    </div>
    <div class="cp-body" id="cpBody"></div>`;

  forms.querySelectorAll('.cp-tab').forEach((b) => {
    b.onclick = () => {
      cpTab = b.dataset.tab;
      document.getElementById('cpErr').textContent = '';
      renderCloudPanel();
    };
  });

  const body = document.getElementById('cpBody');

  if (cpTab === 'guest') {
    body.innerHTML = `
      <p class="cp-note">不登录即可开玩。想换设备接着玩、或想在排行榜露面时再注册，进度不会丢（注册后会自动把本机进度合并上去）。</p>
      <div class="cp-actions">
        <button class="btn primary" id="cpStartGuest">直接开玩</button>
        <button class="btn ghost" id="cpGoSignup">创建账号</button>
      </div>`;
    document.getElementById('cpStartGuest').onclick = closeCloudPanel;
    document.getElementById('cpGoSignup').onclick = () => { cpTab = 'signup'; renderCloudPanel(); };
    return;
  }

  if (cpTab === 'login') {
    body.innerHTML = `
      ${field('cpEmail', '邮箱', 'email', 'you@example.com')}
      ${field('cpPass', '密码', 'password', '至少 6 位')}
      <div class="cp-actions">
        <button class="btn primary" id="cpDoLogin">登录</button>
        <button class="btn ghost" id="cpCancel">取消</button>
      </div>`;
    const go = async () => {
      const errEl = document.getElementById('cpErr');
      const email = document.getElementById('cpEmail').value;
      const pass = document.getElementById('cpPass').value;
      const btn = document.getElementById('cpDoLogin');
      btn.disabled = true;
      btn.textContent = '登录中…';
      const r = await passwordSignIn(email, pass);
      btn.disabled = false;
      btn.textContent = '登录';
      if (r.error) {
        errEl.textContent = r.error.message || '登录失败';
        return;
      }
      await afterLogin();
    };
    document.getElementById('cpDoLogin').onclick = go;
    document.getElementById('cpPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    document.getElementById('cpCancel').onclick = closeCloudPanel;
    return;
  }

  // 注册：两步（邮箱 → 验证码 + 密码）
  if (cpSignupStage === 'email') {
    body.innerHTML = `
      ${field('cpSignEmail', '邮箱', 'email', 'you@example.com')}
      <p class="cp-note small">我们会往这个邮箱发一个验证码，用来确认邮箱是你的。</p>
      <div class="cp-actions">
        <button class="btn primary" id="cpSendCode">获取验证码</button>
        <button class="btn ghost" id="cpCancel2">取消</button>
      </div>`;
    document.getElementById('cpSendCode').onclick = async () => {
      const errEl = document.getElementById('cpErr');
      const email = document.getElementById('cpSignEmail').value;
      if (!validEmail(email)) { errEl.textContent = '请输入正确的邮箱地址'; return; }
      const btn = document.getElementById('cpSendCode');
      btn.disabled = true;
      btn.textContent = '发送中…';
      const r = await requestSignUpCode(email);
      btn.disabled = false;
      btn.textContent = '获取验证码';
      if (r.error) { errEl.textContent = r.error.message || '验证码发送失败'; return; }
      cpSignupEmail = email;
      cpSignupStage = 'code';
      errEl.textContent = '';
      renderCloudPanel();
    };
    document.getElementById('cpCancel2').onclick = closeCloudPanel;
    return;
  }

  body.innerHTML = `
    <p class="cp-note">验证码已发送到 <b>${escapeHtml(cpSignupEmail)}</b>，请查收邮件（含垃圾箱）。</p>
    ${field('cpCode', '验证码', 'text', '邮件里的数字')}
    ${field('cpNewPass', '设置密码', 'password', '至少 6 位')}
    <div class="cp-actions">
      <button class="btn primary" id="cpDoSignup">完成注册</button>
      <button class="btn ghost" id="cpBackEmail">换个邮箱</button>
    </div>`;
  document.getElementById('cpDoSignup').onclick = async () => {
    const errEl = document.getElementById('cpErr');
    const code = document.getElementById('cpCode').value;
    const pass = document.getElementById('cpNewPass').value;
    const btn = document.getElementById('cpDoSignup');
    btn.disabled = true;
    btn.textContent = '创建中…';
    const r = await completeSignUp(cpSignupEmail, code, pass);
    btn.disabled = false;
    btn.textContent = '完成注册';
    if (r.error) { errEl.textContent = r.error.message || '注册失败'; return; }
    cpSignupStage = 'email';
    await afterLogin();
  };
  document.getElementById('cpBackEmail').onclick = () => {
    cpSignupStage = 'email';
    document.getElementById('cpErr').textContent = '';
    renderCloudPanel();
  };
}

// 登录/注册成功后的统一善后：拉云端存档并合并
async function afterLogin() {
  refreshCloudBadge();
  const { data } = await pullProfile();
  if (data) {
    const merged = applyCloudProfile(data);
    if (merged) { profile = merged; ui.renderLobby(); }
  } else {
    // 云端还没有存档（新账号）：把本机进度推上去
    await pushProfile(profile);
  }
  refreshCloudBadge();
  renderCloudPanel();
  ui.toast('已登录，云端存档已同步');
}

function renderCloudPanel() {
  const status = document.getElementById('cpStatus');
  const forms = document.getElementById('cpForms');
  const errEl = document.getElementById('cpErr');
  if (!status || !forms) return;
  errEl.textContent = cloudState.lastError || '';
  status.className = 'cp-status';

  if (!cloudState.available) {
    status.textContent = '云服务暂不可用（SDK 未加载，可能被浏览器拦截）';
    status.classList.add('err');
    forms.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'btn ghost';
    b.textContent = '关闭';
    b.onclick = closeCloudPanel;
    forms.appendChild(b);
    return;
  }

  if (!cloudState.session) {
    status.textContent = '未登录 · 进度仅保存在本机（可直接玩）';
    renderLoggedOut();
    return;
  }

  // 已登录
  status.classList.add('ok');
  status.textContent = `已登录：${cloudState.userName || '玩家'} · ${cloudState.online ? '云端已同步' : '尚未同步'}`;
  forms.innerHTML = `
    <div class="cp-actions">
      <button class="btn primary" id="cpSync">立即同步</button>
      <button class="btn ghost" id="cpSignOut">退出登录</button>
    </div>`;
  document.getElementById('cpSync').onclick = async () => {
    const btn = document.getElementById('cpSync');
    btn.disabled = true;
    btn.textContent = '同步中…';
    const up = await pushProfile(profile);
    if (!up.error) {
      const down = await pullProfile();
      if (down.data) {
        const merged = applyCloudProfile(down.data);
        if (merged) { profile = merged; ui.renderLobby(); }
      }
      errEl.textContent = '同步完成';
    } else {
      errEl.textContent = up.error.message || '同步失败';
    }
    refreshCloudBadge();
    renderCloudPanel();
  };
  document.getElementById('cpSignOut').onclick = async () => {
    await signOut();
    cpTab = 'guest';
    refreshCloudBadge();
    renderCloudPanel();
  };
}

async function openCloudPanel() {
  ensureCloudPanel().classList.remove('hidden');
  renderCloudPanel();
  await initCloud();
  refreshCloudBadge();
  renderCloudPanel();
  if (cloudState.session) {
    // 已登录：拉取最近战报
    const { data } = await fetchRecentRecords(8);
    const box = document.getElementById('cpRecords');
    if (box && data && data.length) {
      const rows = data.map((r) => `<tr><td>${escapeHtml(r.owner_name || '匿名')}</td><td>${escapeHtml(r.hero || '-')}</td><td>${r.kills ?? 0}</td><td>${r.result === 'extract' ? '撤离' : r.result === 'dead' ? '阵亡' : r.result === 'timeout' ? '超时' : '-'}</td></tr>`).join('');
      box.innerHTML = `<table><thead><tr><th>玩家</th><th>英雄</th><th>击杀</th><th>结果</th></tr></thead><tbody>${rows}</tbody></table>`;
    } else if (box) {
      box.innerHTML = '';
    }
  }
}

function closeCloudPanel() {
  const el = document.getElementById('cloudPanel');
  if (el) el.classList.add('hidden');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 启动时：处理登录回调 → 恢复会话 → 拉云端存档
async function bootCloud() {
  try {
    const justLoggedIn = await handleAuthCallback();
    await initCloud();
    refreshCloudBadge();
    if (cloudState.session) {
      const { data } = await pullProfile();
      if (data) {
        const merged = applyCloudProfile(data);
        if (merged) { profile = merged; ui.renderLobby(); }
      }
      // 首次登录（云端还没有存档）时把本地推上去
      if (!data) await pushProfile(profile);
      refreshCloudBadge();
    }
    if (justLoggedIn) {
      ui.toast('已登录，云端存档已同步');
    }
  } catch (e) {
    cloudState.lastError = e && e.message ? e.message : String(e);
    refreshCloudBadge();
  }
}


// 首次进入：自动穿上出门装
function autoStarter(p) {
  if (p.stats.raids > 0 || p.equip.some(Boolean)) return;
  const starter = { ezreal: 'doran_blade', teemo: 'doran_blade', lux: 'doran_ring', garen: 'doran_shield' }[p.hero];
  const take = (id) => {
    const i = p.stash.findIndex((s) => s.id === id);
    if (i < 0) return 0;
    const q = p.stash[i].qty;
    p.stash.splice(i, 1);
    return q;
  };
  if (starter && take(starter)) p.equip[0] = starter;
  const pot = take('hp_potion');
  if (pot) p.quick[0] = { id: 'hp_potion', qty: pot };
  const ward = take('ward');
  if (ward) p.quick[1] = { id: 'ward', qty: ward };
  saveProfile(p);
}
autoStarter(profile);

const ui = new UI(profile, {
  onSave: () => saveProfile(profile),
  preloadHeroVfx: (heroId) => { void preloadHeroSkillSequences(heroId); },
  onReset: () => {
    profile = resetProfile();
    ui.profile = profile;
    autoStarter(profile);
    void preloadHeroSkillSequences(profile.hero);
    ui.tab = 'deploy';
    ui.showLobby();
  },
  onDeploy: () => startRaid(),
  onBackToLobby: () => ui.showLobby(),
  onPlayAgain: () => startRaid(),
  onNetCreate: (mode, name) => netCreate(mode, name),
  onNetJoin: (code, name, wantTeam) => netJoin(code, name, wantTeam),
  onNetLeave: () => netLeave(),
  onNetStart: () => netStart(),
  onNetMatch: (mode, name, partyId) => netMatchmake(mode, name, partyId),
  onNetCancelMatch: () => netCancelMatch(),
  onNetTeam: (id, team) => net && net.sendTeam(id, team),
  onNetBots: (allow) => net && net.sendBots(allow),
  onAugmentOpen: () => input.unlock(),
  onAugmentDone: () => input.lock(),
  onVoiceToggle: () => voice?.toggle(),
  onLootOverlay: (open) => {
    // 开箱弹窗是"界面态"而不是"暂停态"：标记 lootOverlay 让暂停菜单不要抢屏，
    // 否则一开箱就会被暂停菜单整个盖住，玩家看不到东西。
    ui.lootOverlay = open;
    if (open) {
      ui.panelOpen = true;
      input.unlock();
      document.getElementById('pauseMenu').classList.add('hidden');
      ui.paused = false;
    } else {
      ui.panelOpen = false;
      if (!document.getElementById('pauseMenu').classList.contains('hidden')) return;
      input.lock();
    }
  },
  onBackpackClose: () => {
    ui.closeBackpack();
    input.lock();
  },
});
void preloadHeroSkillSequences(profile.hero);

// ---------- 联机 ----------
function setNet(n) {
  net = n;
  ui.net = n;
}

function bindNet(n) {
  setNet(n);
  n.on('sys', (m) => {
    if (m.ev === 'start') {
      startRaid({
        net: n, mode: n.mode, seed: m.seed,
        teams: m.teams || n.teams, team: n.team, teamId: n.teamId, allyIndex: n.allyIndex,
      });
    } else if (m.ev === 'start_rejected') {
      ui.warn(`人数不足，至少需要 ${m.need || 2} 人才能开始（可点 Bot 补位或空位不补开局）`);
    } else if (!raid && ui.tab === 'online') {
      ui.renderLobby();
    }
  });
  n.on('closed', () => {
    voice?.dispose();
    voice = null;
    setNet(null);
    if (!raid && ui.tab === 'online') ui.renderLobby();
  });
}

async function netCreate(mode, name) {
  try {
    const n = new Net();
    await n.connect({ create: true, mode, name, hero: profile.hero });
    bindNet(n);
    ui.tab = 'online';
    ui.renderLobby();
  } catch (e) {
    alert('创建房间失败：' + e.message);
  }
}

async function netJoin(code, name, wantTeam) {
  if (!code) {
    alert('请输入 4 位房间码');
    return;
  }
  try {
    const n = new Net();
    await n.connect({ room: code, name, hero: profile.hero, wantTeam });
    bindNet(n);
    ui.tab = 'online';
    ui.renderLobby();
  } catch (e) {
    alert('加入房间失败：' + e.message);
  }
}

// 匹配：加入队列后轮询，成局自动进房
let matchTimer = null;
async function netMatchmake(mode, name, partyId, strictParty) {
  try {
    const n = new Net();
    const res = await n.matchmake({ mode, name, hero: profile.hero, partyId, strictParty });
    bindNet(n);
    ui.tab = 'online';
    ui.showMatchmaking({ mode, partyId: res.partyId, need: res.needed, queueSize: res.queueSize });
    clearInterval(matchTimer);
    matchTimer = setInterval(async () => {
      try {
        const s = await n.matchStatus();
        if (!s) return;
        if (s.state === 'matched' && s.match) {
          clearInterval(matchTimer);
          ui.hideMatchmaking();
          const r = await fetch('/api/join', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room: s.match.code, name, hero: profile.hero, preTeamId: s.match.teamId }),
          });
          const j = await r.json();
          if (j.error) { alert('进入匹配房间失败：' + j.error); return; }
          n.id = j.id; n.room = j.code; n.mode = j.mode; n.host = j.host; n.players = j.players;
          n.seed = j.seed; n.team = j.team; n.teamId = j.teamId; n.teams = j.teams || [];
          n.started = j.started; n.connected = true; n.closed = false;
          n.openSocket(); n.pollLoop();
          ui.renderLobby();
        } else if (s.state === 'bot_fill') {
          ui.showMatchmaking({ mode, partyId: res.partyId, need: res.needed, queueSize: s.queueSize, hintBots: true });
        } else {
          ui.updateMatchmaking?.({ queueSize: s.queueSize, hintBots: (s.waitMs || 0) < 15000 });
        }
      } catch (e) { /* 网络抖动，下次轮询重试 */ }
    }, 500);
  } catch (e) {
    alert('匹配失败：' + e.message);
  }
}

function netCancelMatch() {
  clearInterval(matchTimer);
  if (net) net.cancelMatch().catch(() => {});
  ui.hideMatchmaking();
  netLeave();
}

function netLeave() {
  if (net) net.close();
  setNet(null);
  ui.renderLobby();
}

function netStart(force = false) {
  if (net && net.isHost) net.send({ t: 'start', force: !!force });
}


const pad = (arr, n) => {
  const out = new Array(n).fill(null);
  for (let i = 0; i < Math.min(n, arr.length); i++) out[i] = arr[i] || null;
  return out;
};

function startRaid(opts = {}) {
  if (raid) return;
  const oldContractDate = profile.dailyContracts?.date;
  raidDailyContracts = JSON.parse(JSON.stringify(ensureDailyContracts(profile)));
  if (oldContractDate !== raidDailyContracts.date) saveProfile(profile);
  unlockAudio();
  const useNet = opts.net || null;
  const sequenceHeroes=new Set([profile.hero,...(useNet?.players||[]).map(p=>p.hero).filter(Boolean)]);
  for(const heroId of sequenceHeroes)void preloadHeroSkillSequences(heroId);
  if (voice) voice.dispose();
  voice = useNet && (opts.mode || useNet.mode) === 'coop' ? new VoiceChat(useNet, ui) : null;
  let slot = 0;
  if (useNet) slot = Math.max(0, useNet.players.findIndex((p) => p.id === useNet.id));
  try {
    raid = new Raid({
      profile, ui, overlayEl: document.getElementById('overlay'), onEnd: handleEnd,
      net: useNet, mode: opts.mode || 'solo', seed: opts.seed, slot,
    });
  } catch (e) {
    voice?.dispose();
    voice = null;
    console.error(e);
    alert('对局初始化失败：' + e.message);
    return;
  }
  // Bot：房间内由 /api/bots/fill 补入的 isBot 席位，或 ?bots=N 的单机人机。
  // 只有房主创建与驱动，非房主靠 bs 快照显示。?bots=0 是性能对比开关。
  try {
    const param = new URLSearchParams(location.search).get('bots');
    const filled = useNet ? (useNet.players || []).filter((p) => p.isBot).length : 0;
    const want = filled || (param && param !== '0' ? Number(param) : 0);
    if (want > 0 && raid.isHost) raid.spawnBots(Math.min(10, want));
  } catch (e) { console.warn('Bot 初始化失败，按无 Bot 继续', e); }
  input.enabled = true;
  input.reset();
  input.sens = profile.settings.sens;
  ui.startHud(raid);
  raid.resize(window.innerWidth, window.innerHeight);
  input.lock();
  setHeroAudio(profile.hero);
  startBgm('epic');
}

function applyResults(r, runContracts = null) {
  const p = profile;
  const dailyBoard = runContracts || ensureDailyContracts(p);
  let collectionBonus = 0;
  p.stats.raids++;
  p.stats.kills += r.kills;
  p.stats.bestKills = Math.max(p.stats.bestKills, r.kills);
  let haul = 0;
  if (r.result === 'extract') {
    p.stats.extracts++;
    const extractedItems = r.backpack.slice();
    const bagQty = new Map();
    for (const item of r.backpack) bagQty.set(item.id, (bagQty.get(item.id) || 0) + item.qty);
    const equippedQty = new Map();
    for (const id of r.equip) if (id) equippedQty.set(id, (equippedQty.get(id) || 0) + 1);
    for (const acquired of r.lootLog || []) {
      const item = ITEMS[acquired.id];
      if (item?.type !== 'equip') continue;
      const stillEquipped = Math.max(0, (equippedQty.get(acquired.id) || 0) - (bagQty.get(acquired.id) || 0));
      const count = Math.min(acquired.qty || 0, stillEquipped);
      if (count > 0) {
        extractedItems.push({ id: acquired.id, qty: count });
        bagQty.set(acquired.id, (bagQty.get(acquired.id) || 0) + count);
      }
    }
    for (const s of extractedItems) {
      addToList(p.stash, s.id, s.qty);
      const owned = p.collection.find((c) => c.id === s.id);
      if (owned) owned.qty += s.qty;
      else {
        p.collection.push({ id: s.id, qty: s.qty });
        const item = ITEMS[s.id];
        const order = RARITY[item.rarity]?.order || 0;
        if (['equip', 'mat', 'trophy'].includes(item.type) && order >= 2) {
          collectionBonus += [0, 0, 80, 160, 320, 700][order] || 0;
        }
      }
    }
    p.equip = pad(r.equip.map((s) => ({ id: s.id, qty: 1 })), EQUIP_SLOTS).map((s) => (s ? s.id : null));
    p.quick = pad(r.quick, QUICK_SLOTS);
    p.gold = Math.max(0, p.gold + r.gold - r.cost + collectionBonus);
    haul = listValue(r.backpack) + r.gold - r.cost + collectionBonus;
    p.stats.earned += haul;
    p.stats.bestHaul = Math.max(p.stats.bestHaul, haul);
  } else {
    p.stats.deaths++;
    p.equip = new Array(EQUIP_SLOTS).fill(null);
    p.quick = new Array(QUICK_SLOTS).fill(null);
  }
  r.collectionBonus = collectionBonus;
  r.contractRewards = settleDailyContracts(p, r, listValue(r.backpack), dailyBoard);
  r.contractBonus = r.contractRewards.reduce((sum, entry) => sum + entry.gold, 0);
  r.dailyContracts = dailyBoard;
  p.stats.earned += r.contractBonus;
  p.safe = pad(r.safe, SAFEBOX_SIZE);
  const now = new Date();
  const time = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  p.history.push({ time, hero: r.hero, result: r.result, kills: r.kills, opened: r.opened, value: haul });
  if (p.history.length > 20) p.history.shift();
  saveProfile(p);
}

function handleEnd(results) {
  voice?.dispose();
  voice = null;
  input.enabled = false;
  input.unlock();
  stopBgm();
  applyResults(results, raidDailyContracts);
  raidDailyContracts = null;
  // 已登录云服务：上报本局战报 + 立即回写存档（不等延迟队列）
  if (cloudState.session) {
    submitRecord({
      hero: results.hero || profile.hero,
      result: results.result || 'unknown',
      kills: (results.stats && results.stats.kills) || 0,
      gold: (results.gold || 0) + (results.contractBonus || 0) + (results.collectionBonus || 0),
      level: results.level || 1,
      duration: results.duration || 0,
    }).catch(() => {});
    pushProfile(profile).catch(() => {});
  }
  ui.endHud();
  if (raid) {
    raid.dispose();
    raid = null;
  }
  ui.showResults(results);
}

// 调试/取证专用：清掉当前对局，便于脚本逐英雄重开（不影响正常流程）
function debugResetRaid() {
  if (!raid) return false;
  try { raid.dispose(); } catch {}
  raid = null;
  input.enabled = false;
  input.unlock();
  stopBgm();
  ui.endHud?.();
  ui.showLobby();
  return true;
}

function toggleBackpack() {
  if (ui.augmentDraftActive) return;
  if (!raid || raid.state !== 'playing') return;
  if (ui.panelOpen) {
    ui.closeBackpack();
    input.lock();
  } else {
    ui.openBackpack();
    input.unlock();
  }
}

function toggleBigMap() {
  const el = document.getElementById('bigmap');
  el.classList.toggle('hidden');
  ui.mapT = 0;
  ui.hudT = 0;
}

input.attach(canvas);
// Touch HUD uses the same action bindings as keyboard play.
const touchTap = (el, code) => {
  if (!el || !code) return;
  el.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;
    ev.preventDefault();
    input.press(code);
    setTimeout(() => input.release(code), 110);
  });
};
document.querySelectorAll('[data-skill-slot]').forEach((el) => {
  const slot = el.dataset.skillSlot;
  const bindSlot = ({ q: 'q', w: 'w', e: 'e', r: 'r' })[slot];
  touchTap(el, resolveBinds(profile.settings?.binds)[bindSlot]);
});
document.querySelectorAll('[data-summoner-slot]').forEach((el) => touchTap(el, resolveBinds(profile.settings?.binds)[el.dataset.summonerSlot]));
document.querySelectorAll('[data-item-slot]').forEach((el) => touchTap(el, `Digit${el.dataset.itemSlot}`));
touchTap(document.getElementById('touchBag'), resolveBinds(profile.settings?.binds).backpack);
// 手机端补齐：大地图 M / 先知之眼 Y / 回城 B（与键盘同一个输入管线，不另写一套逻辑）
const touchBinds = resolveBinds(profile.settings?.binds);
touchTap(document.getElementById('touchBigmap'), touchBinds.bigmap);
touchTap(document.getElementById('touchOracle'), touchBinds.oracle);
touchTap(document.getElementById('touchRecall'), touchBinds.recall);
document.getElementById('touchVoice')?.addEventListener('click', () => voice?.toggle());
const attackTouch = document.getElementById('touchAttack');
if (attackTouch) {
  attackTouch.addEventListener('pointerdown', (ev) => { if (ev.pointerType === 'touch' || ev.pointerType === 'pen') { ev.preventDefault(); input.mouseDown = true; if (ev.isTrusted) attackTouch.setPointerCapture?.(ev.pointerId); } });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) attackTouch.addEventListener(eventName, () => { input.mouseDown = false; });
}

// 消耗品 1–6 抽屉：横屏时收起省高度，避免 17 个按钮压住底部血条。
// 展开后点任意一格自动收起，不用二次点击关闭，避免战斗中手忙脚乱。
const itemToggle = document.getElementById('touchItemToggle');
const itemRow = document.getElementById('touchItemRow');
if (itemToggle && itemRow) {
  const setOpen = (open) => {
    itemRow.classList.toggle('open', open);
    itemToggle.classList.toggle('on', open);
    itemToggle.setAttribute('aria-expanded', String(open));
  };
  itemToggle.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && !ev.isTrusted) return;
    ev.preventDefault();
    setOpen(!itemRow.classList.contains('open'));
  });
  itemRow.querySelectorAll('[data-item-slot]').forEach((el) => {
    el.addEventListener('pointerdown', () => setOpen(false), true);
  });
}
const joystick = document.getElementById('moveJoystick');
if (joystick) {
  let joyPointer = null;
  const moveJoy = (ev) => {
    const rect = joystick.getBoundingClientRect();
    const radius = rect.width * .37;
    const dx = ev.clientX - (rect.left + rect.width / 2);
    const dy = ev.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy) || 1;
    const amount = Math.min(1, length / radius);
    const x = dx / length * amount, y = dy / length * amount;
    joystick.style.setProperty('--joy-x', `${x * 35}px`);
    joystick.style.setProperty('--joy-y', `${y * 35}px`);
    for (const [code, active] of [['KeyW', y < -.24], ['KeyS', y > .24], ['KeyA', x < -.24], ['KeyD', x > .24]]) active ? input.press(code) : input.release(code);
  };
  joystick.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;
    ev.preventDefault(); joyPointer = ev.pointerId; if (ev.isTrusted) joystick.setPointerCapture?.(joyPointer); moveJoy(ev);
  });
  joystick.addEventListener('pointermove', (ev) => { if (ev.pointerId === joyPointer) moveJoy(ev); });
  const resetJoy = (ev) => {
    if (ev.pointerId !== joyPointer) return;
    joyPointer = null; joystick.style.setProperty('--joy-x', '0px'); joystick.style.setProperty('--joy-y', '0px');
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) input.release(code);
  };
  joystick.addEventListener('pointerup', resetJoy); joystick.addEventListener('pointercancel', resetJoy); joystick.addEventListener('lostpointercapture', resetJoy);
}
input.onLockChange = (locked) => {
  if (!raid) return;
  const menu = document.getElementById('pauseMenu');
  if (locked) {
    ui.paused = false;
    menu.classList.add('hidden');
  } else if (!ui.panelOpen && !ui.lootOverlay) {
    // lootOverlay：开箱选择时我们主动解锁了鼠标，这不是"玩家想暂停"。
    // 之前没排除它，一开箱暂停菜单就整个盖在开箱弹窗上面（强化卡也曾被这样盖住）。
    ui.paused = true;
    menu.classList.remove('hidden');
  }
};

document.getElementById('btnResume').addEventListener('click', () => {
  sfx.click();
  input.lock();
  // 若浏览器拒绝锁定，也允许直接继续
  setTimeout(() => {
    if (raid && !input.locked) {
      ui.paused = false;
      document.getElementById('pauseMenu').classList.add('hidden');
    }
  }, 400);
});
document.getElementById('btnAbandon').addEventListener('click', () => {
  if (!raid) return;
  if (raid.state === 'settling') {
    ui.toast('正在确认最后一箱战利品，暂时不能放弃');
    return;
  }
  if (!confirm('放弃对局将视为阵亡，携带的装备与背包物品都会丢失。确定吗？')) return;
  raid.deathCause = '放弃对局';
  document.getElementById('pauseMenu').classList.add('hidden');
  ui.paused = false;
  raid.player.dead = true;
  raid.finish('dead');
});
const sensRange = document.getElementById('sensRange');
const volRange = document.getElementById('volRange');
sensRange.value = profile.settings.sens;
volRange.value = profile.settings.volume;
setVolume(profile.settings.volume);
sensRange.addEventListener('input', () => {
  profile.settings.sens = parseFloat(sensRange.value);
  input.sens = profile.settings.sens;
  saveProfile(profile);
});
let volPreviewT = 0;
volRange.addEventListener('input', () => {
  profile.settings.volume = parseFloat(volRange.value);
  setVolume(profile.settings.volume);
  saveProfile(profile);
  // 拖动时给一次听觉反馈，否则玩家不知道音量到底调没调
  const now = performance.now();
  if (now - volPreviewT > 220) {
    volPreviewT = now;
    sfx.click();
  }
});

// 画质切换：手动选择后不再自动降档（尊重玩家决定）
const qualitySelect = document.getElementById('qualitySelect');
if (qualitySelect) {
  qualitySelect.value = quality;
  qualitySelect.addEventListener('change', () => {
    autoDowngraded = true; // 手动选过就不再自动改
    applyQuality(qualitySelect.value);
    profile.settings.quality = qualitySelect.value;
    saveProfile(profile);
    if (raid) ui.toast(`画质已切换为「${QUALITY_PRESETS[qualitySelect.value].label}」`);
  });
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (raid) raid.resize(window.innerWidth, window.innerHeight);
});

// ---------- 云存档入口 ----------
const cloudBtn = document.getElementById('cloudBtn');
if (cloudBtn) cloudBtn.addEventListener('click', openCloudPanel);
refreshCloudBadge();
// 登录回调必须在任何 UI 守卫之前处理，否则页面被拆掉会导致一次性 code 失效
bootCloud();

// ---------- 自动降档 ----------
// 局内连续 90 帧平均帧时间超过阈值就降一档，并明确告知玩家（可手动改回）。
// 只降不升，避免在两档之间反复横跳；手动选过画质后完全停用。
const perfWindow = [];
let perfCooldown = 6; // 开局前几秒不判，避开加载与首帧尖峰

function trackPerformance(realDt) {
  if (autoDowngraded || !raid || raid.state !== 'playing') return;
  if (perfCooldown > 0) { perfCooldown -= realDt; return; }
  perfWindow.push(realDt);
  if (perfWindow.length > 90) perfWindow.shift();
  if (perfWindow.length < 90) return;
  const avg = perfWindow.reduce((a, b) => a + b, 0) / perfWindow.length;
  const fps = 1 / Math.max(1e-4, avg);
  // 低于 40fps 才算需要降档；软件渲染（SwiftShader）下会一路降到 low
  if (fps < 40) {
    const idx = QUALITY_ORDER.indexOf(quality);
    if (idx > 0) {
      const next = QUALITY_ORDER[idx - 1];
      applyQuality(next);
      profile.settings.quality = next;
      saveProfile(profile);
      perfWindow.length = 0;
      autoDowngraded = false; // 允许继续往下探一档
      ui.toast(`帧率偏低（${Math.round(fps)} fps），已自动切换到「${QUALITY_PRESETS[next].label}」画质`);
    } else {
      autoDowngraded = true; // 已经最低档，停止检测
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (raid) {
    const kb = resolveBinds(profile.settings && profile.settings.binds);
    if (input.wasPressed(kb.backpack)) toggleBackpack();
    if (input.wasPressed(kb.bigmap)) toggleBigMap();
    if (input.wasPressed('Escape') && ui.panelOpen && !ui.augmentDraftActive) toggleBackpack();
    const bigOpen = !document.getElementById('bigmap').classList.contains('hidden');
    const frozen = (ui.panelOpen && !ui.augmentDraftActive) || ui.paused || bigOpen || raid.state === 'ended' || window.__game.manual;
    // 顿帧：用真实时间倒计时，期间把逻辑时间压到接近 0（画面顿一下，渲染照常）
    let dt = real;
    if (raid.stopT > 0) {
      raid.stopT -= real;
      dt = real * 0.06;
    }
    if (!frozen) {
      raid.update(dt, input, real);
      trackPerformance(real);
    }
    ui.updateHud(raid, real);
    ui.updateHurtOverlay();
    renderer.render(raid.scene, raid.camera);
  } else {
    renderer.clear();
    perfWindow.length = 0;
    perfCooldown = 6;
  }
  input.endFrame();
}

ui.showLobby();
requestAnimationFrame(frame);

// 调试入口
window.__game = {
  get raid() {
    return raid;
  },
  get profile() {
    return profile;
  },
  get net() {
    return net;
  },
  renderer,
  startRaid,
  debugResetRaid,
  get quality() {
    return quality;
  },
  setQuality: (name) => {
    autoDowngraded = true;
    return applyQuality(name);
  },
  netCreate,
  netJoin,
  netStart,
  netLeave,
  ui,
  input,
};
