// 界面：大厅（英雄/符文/仓库/商店/战绩/帮助）、局内 HUD、背包、结算
import { ITEMS, RARITY, RARITY_KEYS, CHAMPIONS, CHAMPION_ORDER, RUNES, RUNE_ORDER, RUNE_SLOTS, STAT_NAMES, STAT_SUFFIX, BACKPACK_SIZE, SAFEBOX_SIZE, EQUIP_SLOTS, QUICK_SLOTS, RAID_TIME, AUGMENTS } from './data.js';
import { computeStats } from './stats.js';
import { addToBackpack, addToList, removeFromList, listValue, listCount, itemMaxStack, packBackpack, backpackCellsUsed, itemFootprint } from './save.js';
import { paintMinimapBase } from './world.js';
import { HALF, N } from './map.js';
import { fmtTime, fmtGold, dist2 } from './util.js';
import { sfx, setVolume } from './audio.js';
import { resolveBinds, keyLabel } from './keybinds.js';
import { itemArtMarkup } from './item-art.js';
import { ensureDailyContracts } from './contracts.js';
import { AI_SKILL_ICONS } from './skill-icon-atlas.js';
const AUGMENT_ART_SLOTS = {
  arsenal_overdrive:0, hunter_protocol:12, singularity_cannon:2, redline_overclock:3,
  flux_mantle:4, chrono_lattice:5, apex_plating:6, annie_r_tibbers:7,
  ability_resonance:8, armor_piercer:9, long_reach:10, volatile_rounds:11,
  loot_radar:13, double_jump_pulse:14, colossus_form:15,
  heart_of_titan:6, bloodline_circuit:6, overclock_array:11, last_stand:3,
  second_wind:4, swift_hands:3, kinetic_rhythm:5, oracle_eye:13,
};
const augmentArtMarkup = (augment) => {
  if(augment?.hero&&augment.skill)return skillGlyphMarkup(augment.skill,hex(augment.color),augment.name,augment.hero);
  const id=augment?.id||'augment';
  let slot=AUGMENT_ART_SLOTS[id];
  if(slot==null){
    if(/loot|cargo|bounty|extract|treasure|insurance/i.test(id))slot=13;
    else if(/jump|airborne|vector|dash|mobility/i.test(id))slot=14;
    else if(/blood|heart|colossus|apex|last_stand|second_wind|hp|tank/i.test(id))slot=6;
    else if(/shield|flux|armor|defen|phase/i.test(id))slot=4;
    else if(/hunter|jungle|monster|kill_feed/i.test(id))slot=1;
    else if(/spell|echo|chrono|mana|cooldown|oracle|range|singularity|skill/i.test(id))slot=2;
    else if(/attack|arsenal|swift|redline|overclock|rocket|volatile|piercer|crit/i.test(id))slot=0;
    else slot=15;
  }
  const x = slot % 4, y = Math.floor(slot / 4);
  return `<span class="augment-ai-illustration" role="img" aria-label="${augment?.name || '强化插画'}" style="--augment-art-x:${(x * 100 / 3).toFixed(3)}%;--augment-art-y:${(y * 100 / 3).toFixed(3)}%"></span>`;
};

const $ = (id) => document.getElementById(id);
// 安全箱 anti-arbitrage：材料堆上限 5、总价值上限 3000（2026-12-07 平衡修正）
const SAFEBOX_STACK_CAP = 5;
const SAFEBOX_VALUE_CAP = 3000;
// 播报优先级：数字越大越重要。重要的可以抢占普通播报，
// 反过来普通播报不能打断"你已阵亡 / 男爵已被击杀"这类结论性信息。
const ANNOUNCE_PRIORITY = {
  death: 100, baron: 90, dragon: 85, warn: 80, multi: 78, streak: 70,
  level: 60, buff: 50, turret: 45,
};
const TYPE_NAME = { equip: '装备', cons: '消耗品', mat: '材料', trophy: '收藏品' };

const SKILL_TINTS = { q: '#58dfff', w: '#b78aff', e: '#52e5c9', r: '#ffd06d', d: '#69caff', f: '#72efa1' };
const skillTint = (key, hero) => `color-mix(in srgb, ${hero} 42%, ${SKILL_TINTS[key] || '#8de6ff'} 58%)`;
const skillGlyphMarkup = (key, color, name = '', heroId = '') => {
  const art = AI_SKILL_ICONS[`${heroId || 'generic'}_${key}`] || AI_SKILL_ICONS[`generic_${key}`] || AI_SKILL_ICONS.generic_q;
  const x=(art.x*100/3).toFixed(3),y=(art.y*100/3).toFixed(3);
  return `<span class="ai-skill-illustration" role="img" aria-label="${name || key}" style="--ai-skill-atlas:url('${art.src}');--ai-skill-x:${x}%;--ai-skill-y:${y}%"></span>`;
};
const augmentTags = (a) => {
  if (a.hero) return ['技能改造', '英雄专属'];
  if (['adrenal_drive', 'field_triage'].includes(a.id)) return ['搜刮联动', '资源回报'];
  if (a.id === 'mana_cell') return ['技能循环', '法力回复'];
  if (a.id === 'targeting_array') return ['连续命中', '控场'];
  if (a.id === 'annie_r_tibbers') return ['召唤物进化', '战场协同'];
  if (a.id === 'bloodline_circuit') return ['英雄成长', '体型变化'];
  if (a.id === 'colossus_form' || a.id === 'apex_plating') return ['形态变化', '前排构筑'];
  if (['arsenal_overdrive','armor_piercer','overclock_array','redline_overclock'].includes(a.id)) return ['普攻改造', '可视连击'];
  if (['ability_resonance','chrono_lattice','singularity_cannon'].includes(a.id)) return ['施法改造', '范围控制'];
  if (a.id === 'flux_mantle' || a.id === 'second_wind') return ['防御形态', '受击反馈'];
  if (a.id === 'hunter_protocol') return ['野区构筑', '连击触发'];
  if (a.id === 'vector_thrusters') return ['普攻连携', '机动'];
  if (a.id === 'airborne_assault') return ['滞空作战', '机动'];
  if (a.id === 'double_jump_pulse') return ['二段跳', '范围控制'];
  if (a.id === 'loot_radar') return ['搜撤路线', '情报'];
  if (a.id === 'oracle_eye') return ['战斗情报', '视野'];
  if (['bounty_hunter', 'extraction_insurance'].includes(a.id)) return ['搜撤收益', '经济'];
  if (a.effect?.proc) return ['战斗连携'];
  const d = a.desc || '';
  const tags = [];
  if (/生命|治疗|护盾|减伤|回复|偷取/.test(d)) tags.push('生存');
  if (/射程|移动|位移|跳跃/.test(d)) tags.push('机动');
  if (/冷却|攻速|普攻|技能伤害|攻击力|穿透|伤害/.test(d)) tags.push('战斗');
  if (!tags.length) tags.push('属性成长');
  return tags.slice(0, 2);
};
const BUFF_NAMES = {
  red: '红 Buff', blue: '蓝 Buff', baron: '男爵之力', iron: '钢铁合剂', sorcery: '巫术合剂', wrath: '愤怒合剂',
  teemoW: '小莫快跑', garenQ: '致命打击', garenW: '勇气', tempo: '致命节奏', phase: '相位猛冲', healMs: '治疗加速',
  aftershock: '余震', ezPassive: '咒能高涨', conqueror: '征服者', spin: '审判', bonePlating: '骸骨镀层', ezE: '奥术跃迁',
};
const RUNE_TREES = ['精密', '主宰', '巫术', '坚决', '启迪'];
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class UI {
  constructor(profile, handlers) {
    this.profile = profile;
    this.h = handlers;
    // 默认落在「主视觉」首页（大立绘 + 开始按钮），而不是三栏配置页
    this.tab = 'home';
    this.selStash = null;
    this.shopFilter = 'all';
    this.panelOpen = false;
    this.paused = false;
    this.hudT = 0;
    this.mapT = 0;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.raid = null;
    this.augmentDrafts = [];
    this.augmentDraftActive = false;
    this.augmentInputLockUntil = 0;
    this.el = {
      lobby: $('lobby'), lobbyMain: $('lobbyMain'), tabs: $('tabs'), lobbyGold: $('lobbyGold'),
      hud: $('hud'), overlay: $('overlay'), results: $('results'), modal: $('modal'), tooltip: $('tooltip'),
      voice: $('voiceWidget'), voiceButton: $('voiceToggle'), voiceState: $('voiceState'), touchVoice: $('touchVoice'),
    };
    this.buildTabs();
    this.el.lobbyGold.textContent = fmtGold(profile.gold);
    $('raidTutorialClose')?.addEventListener('click', () => this.dismissTutorial());
    this.tpTarget = null;
    this.tpHideAt = 0;
    this.el.voiceButton.addEventListener('click', () => this.h.onVoiceToggle?.());
    $('btnReset').addEventListener('click', () => {
      if (confirm('确定要重置存档吗？所有进度将被清空。')) this.h.onReset();
    });
    document.addEventListener('mousemove', (e) => {
      if (this.el.tooltip.classList.contains('hidden')) return;
      const t = this.el.tooltip;
      const w = t.offsetWidth, hgt = t.offsetHeight;
      let x = e.clientX + 16, y = e.clientY + 16;
      if (x + w > window.innerWidth - 8) x = e.clientX - w - 12;
      if (y + hgt > window.innerHeight - 8) y = e.clientY - hgt - 12;
      t.style.left = x + 'px';
      t.style.top = y + 'px';
    });
    window.addEventListener('resize', () => {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
    });
  }

  // ================= 通用 =================
  itemEl(id, qty = 1, extra = '') {
    const it = ITEMS[id];
    const el = document.createElement('div');
    el.className = `item item-${it.type} r-${it.rarity} ${extra}`;
    el.style.setProperty('--rarity-color', RARITY[it.rarity].color);
    el.title = `${it.name} · ${RARITY[it.rarity].name} · ${it.size.w}×${it.size.h} 格 · ${fmtGold(it.price)} 金币`;
    el.innerHTML = itemArtMarkup(it) + (qty > 1 ? `<span class="qty">${qty}</span>` : '');
    el.addEventListener('mouseenter', (e) => this.showTip(e, id));
    el.addEventListener('mouseleave', () => this.hideTip());
    return el;
  }

  tipHtml(id) {
    const it = ITEMS[id];
    const col = RARITY[it.rarity].color;
    let h = `<h4 class="item-tip-title" style="color:${col}">${itemArtMarkup(it)} ${it.name}</h4><div class="type">${RARITY[it.rarity].name} · ${TYPE_NAME[it.type]}</div>`;
    if (it.stats) for (const k in it.stats) h += `<div class="stat">+${it.stats[k]}${STAT_SUFFIX[k] || ''} ${STAT_NAMES[k]}</div>`;
    h += `<div class="desc">${it.desc}</div><div class="price">背包占位 ${it.size.w}×${it.size.h} · 售价 ${it.price} 金币</div>`;
    return h;
  }

  showTip(e, id) {
    const t = this.el.tooltip;
    t.innerHTML = this.tipHtml(id);
    t.classList.remove('hidden');
    t.style.left = e.clientX + 16 + 'px';
    t.style.top = e.clientY + 16 + 'px';
  }

  hideTip() {
    this.el.tooltip.classList.add('hidden');
  }

  btn(text, cls, onClick) {
    const b = document.createElement('button');
    b.className = 'btn ' + (cls || '');
    b.textContent = text;
    b.addEventListener('click', () => {
      sfx.click();
      // 允许不传回调（由调用方自行 addEventListener），不要在这里抛异常
      if (typeof onClick === 'function') onClick(b);
    });
    return b;
  }

  setVoiceAvailable(available) {
    this.el.voice.classList.toggle('hidden', !available);
    this.el.touchVoice?.classList.toggle('hidden', !available);
    if (available) this.bindVoiceCollapse();
    if (!available) this.setVoiceState({ micOn: false, busy: false, connected: 0, total: 0, error: '' });
  }

  setVoiceState({ micOn = false, busy = false, connected = 0, total = 0, error = '' }) {
    const button = this.el.voiceButton;
    const compactVoiceViewport = matchMedia('(pointer: coarse), (max-width: 700px), (max-height: 520px) and (max-width: 950px)').matches;
    button.classList.toggle('on', micOn);
    button.classList.toggle('busy', busy);
    button.setAttribute('aria-pressed', micOn ? 'true' : 'false');
    button.textContent = error ? '⚠ 语音异常'
      : busy ? (compactVoiceViewport ? '⌛ 开启中' : '⌛ 正在开启…')
        : micOn ? (compactVoiceViewport ? '🎙 语音中' : '🎙 正在开麦')
          : (compactVoiceViewport ? '🎙 开麦' : '🎙 开启语音');
    button.title = error || (total === 0 ? '等待队友加入' : `队友语音 ${connected}/${total}`);
    const touchVoice = this.el.touchVoice;
    if (touchVoice) {
      touchVoice.textContent = error ? '⚠语音' : busy ? '开启中' : micOn ? '语音中' : '开麦';
      touchVoice.title = button.title;
      touchVoice.classList.toggle('on', micOn);
      touchVoice.classList.toggle('busy', busy);
      touchVoice.setAttribute('aria-pressed', micOn ? 'true' : 'false');
    }
    this.el.voiceState.textContent = error || (total === 0 ? '等待队友加入' : `队友语音 ${connected}/${total}`);
    this.el.voice.classList.toggle('live', micOn);
    this.el.voice.classList.toggle('error', !!error);
    // 出错时展开完整面板；语音控件在右侧，不遮挡左侧目标信息
    if (compactVoiceViewport) this.el.voice.classList.add('collapsed');
    else if (error) this.el.voice.classList.remove('collapsed');
  }

  // 语音面板默认折叠，战斗中的目标面板保持左侧优先级。
  bindVoiceCollapse() {
    const w = this.el.voice;
    if (!w || w.dataset.collapseBound === '1') return;
    w.dataset.collapseBound = '1';
    w.classList.add('collapsed');
    // Touch layouts use the dedicated action-row mic control; the floating
    // desktop card must not expand over the compact top HUD or combat buttons.
    const btn = this.el.voiceButton;
    // 点击麦克风按钮只负责「展开」，真正开关麦克风交给外部的 onVoiceToggle
    if (btn) btn.addEventListener('click', (e) => {
      if (matchMedia('(pointer: coarse), (max-width: 700px), (max-height: 520px) and (max-width: 950px)').matches) return;
      // 折叠态下第一次点击只展开，避免「想展开却把麦克风关了」
      if (w.classList.contains('collapsed')) {
        e.stopPropagation();
        e.preventDefault();
        w.classList.remove('collapsed');
      }
    }, true); // 捕获阶段：抢在外部 onVoiceToggle 之前判断
    w.addEventListener('mouseleave', () => { if (!w.classList.contains('error')) w.classList.add('collapsed'); });
  }

  queueAugmentDraft(draft) {
    draft.queuedAt = performance.now();
    this.augmentDrafts.push(draft);
    this.syncAugmentPendingButton();
  }

  syncAugmentPendingButton() {
    if (!this.augmentPendingButton) return;
    const count = this.augmentDrafts.length;
    this.augmentPendingButton.classList.toggle('hidden', count === 0 || this.augmentDraftActive);
    this.augmentPendingButton.textContent = count > 1 ? `✦ 待选强化 ×${count}` : '✦ 选择强化';
  }

  presentAugmentDraft() {
    if (this.augmentDraftActive || !this.augmentDrafts.length) return;
    this.augmentDraftActive = true;
    this.panelOpen = true;
    this.h.onAugmentOpen?.();
    this.syncAugmentPendingButton();
    this.renderAugmentDraft();
  }

  deferAugmentDraft(expectedDraft = null) {
    const draft = this.augmentDrafts[0];
    if (!draft || !this.augmentDraftActive || (expectedDraft && draft !== expectedDraft)) return;
    draft.deferred = true;
    draft.reopenAt = performance.now() + 4000;
    this.augmentDraftActive = false;
    this.panelOpen = false;
    this.el.modal.classList.add('hidden');
    this.h.onAugmentDone?.();
    this.syncAugmentPendingButton();
  }

  renderAugmentDraft() {
    const draft = this.augmentDrafts[0];
    if (!draft) {
      this.augmentDraftActive = false;
      this.panelOpen = false;
      this.el.modal.classList.add('hidden');
      this.h.onAugmentDone?.();
      this.syncAugmentPendingButton();
      return;
    }
    const box = document.createElement('div');
    box.className = 'box augment-box';
    box.innerHTML = `<div class="augment-kicker"><span>HEXTECH AUGMENT</span><i>等级 ${draft.level}</i></div><h2>构筑你的战斗流派</h2><p class="augment-subtitle">本局所有玩家该等级品质相同 <b class="tier-${draft.rarity}">${draft.rarity}阶</b><span> · 三选一 · 每卡位刷新一次 · 已见卡本局不再出现</span></p>`;
    const grid = document.createElement('div');
    grid.className = 'augment-choices';
    for (let index = 0; index < draft.picks.length; index++) {
      const a = draft.picks[index];
      const card = document.createElement('article');
      card.className = `augment-card tier-${a.rarity}`;
      card.style.setProperty('--augment-color', '#' + a.color.toString(16).padStart(6, '0'));
      const tags = augmentTags(a).map((tag) => `<i class="augment-tag">${tag}</i>`).join('');
      card.innerHTML = `<span class="augment-rarity"><i>${a.rarity === '白' ? 'COMMON' : a.rarity === '金' ? 'GOLD' : 'PRISMATIC'}</i><b>${a.rarity}阶强化</b></span><span class="augment-icon">${augmentArtMarkup(a)}</span><strong>${a.name}</strong><span class="augment-desc">${a.desc}</span><span class="augment-tags">${tags}</span><div class="augment-actions"><button class="augment-refresh" type="button" aria-label="刷新${a.name}" ${draft.canRefresh?.(index) ? '' : 'disabled'}>⟳ 刷新此卡位</button><button class="augment-pick" type="button">选择强化</button></div>`;
      card.querySelector('.augment-refresh').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!this.augmentDraftActive || this.augmentDrafts[0] !== draft || draft.resolved || performance.now() < this.augmentInputLockUntil) return;
        const next = draft.refresh?.(index);
        if (!next) return;
        this.augmentInputLockUntil = performance.now() + 360;
        sfx.click();
        this.renderAugmentDraft();
      });
      card.querySelector('.augment-pick').addEventListener('click', () => {
        if (!this.augmentDraftActive || this.augmentDrafts[0] !== draft || draft.resolved || performance.now() < this.augmentInputLockUntil) return;
        const chosen = draft.choose(a.id);
        if (chosen === false) return;
        draft.resolved = true;
        this.augmentInputLockUntil = performance.now() + 600;
        this.augmentDrafts.shift();
        this.renderAugmentDraft();
      });
      grid.appendChild(card);
    }
    box.appendChild(grid);
    const footer = document.createElement('div');
    footer.className = 'augment-footer';
    footer.innerHTML = '<span>选择期间对局仍会继续</span><button class="augment-defer" type="button">稍后再选</button>';
    footer.querySelector('.augment-defer').addEventListener('click', () => {
      if (this.augmentDrafts[0] !== draft) return;
      this.deferAugmentDraft(draft);
    });
    box.appendChild(footer);
    this.el.modal.innerHTML = '';
    this.el.modal.appendChild(box);
    this.el.modal.classList.remove('hidden');
  }

  save() {
    this.h.onSave();
    this.el.lobbyGold.textContent = fmtGold(this.profile.gold);
  }

  // ================= 大厅 =================
  // 导航分组：出击/联机是"打一局"，仓库/商店/展览馆是"资产"，战绩/帮助是"记录"。
  // 分组之间留视觉间距，7 个入口才不至于糊成一排后台标签。
  buildTabs() {
    const groups = [
      [['deploy', '出击', '⚔'], ['online', '联机', '⇄']],
      [['stash', '仓库', '▤'], ['shop', '商店', '◈'], ['collection', '展览馆', '❖']],
      [['records', '战绩', '✦'], ['help', '帮助', '?']],
    ];
    const all = groups.flat().map(([id, name]) => [id, name]);
    this.el.tabs.innerHTML = '';
    groups.forEach((group, gi) => {
      if (gi) {
        const sep = document.createElement('span');
        sep.className = 'tab-sep';
        this.el.tabs.appendChild(sep);
      }
      for (const [id, name, glyph] of group) {
        const b = document.createElement('button');
        b.dataset.tab = id;
        b.innerHTML = `<i class="tab-ic" aria-hidden="true">${glyph}</i><span>${name}</span>`;
        b.addEventListener('click', () => {
          sfx.click();
          this.tab = id;
          this.renderLobby();
        });
        this.el.tabs.appendChild(b);
      }
    });
    this.tabOrder = all.map(([id]) => id);

    // 点 logo 回「主视觉首页」——这是唯一回到首页的入口，必须给反馈
    const logo = this.el.lobby.querySelector('.logo');
    if (logo) {
      logo.classList.add('is-clickable');
      logo.addEventListener('click', () => {
        if (this.tab === 'home') return;
        sfx.click();
        this.tab = 'home';
        this.renderLobby();
      });
    }
  }

  showLobby() {
    this.el.lobby.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.results.classList.add('hidden');
    this.raid = null;
    this.panelOpen = false;
    this.paused = false;
    this.renderLobby();
  }

  renderLobby() {
    // 默认进大厅走「主视觉」首页，而不是直接跳进三栏配置页
    if (!this.tab) this.tab = 'home';
    for (const b of this.el.tabs.children) {
      // 首页不在导航里（它由 logo 点击进入），所以首页时所有标签都不高亮，
      // 但要让 logo 呈现"可点回首页"的状态。
      if (b.dataset.tab) b.classList.toggle('on', b.dataset.tab === this.tab);
    }
    const logo = this.el.lobby.querySelector('.logo');
    if (logo) logo.classList.toggle('is-home', this.tab === 'home');
    this.el.lobbyGold.textContent = fmtGold(this.profile.gold);
    const m = this.el.lobbyMain;
    m.innerHTML = '';
    m.className = 'tab-' + this.tab;
    this.hideTip();
    if (this.tab === 'home') this.renderHome(m);
    else if (this.tab === 'deploy') this.renderDeploy(m);
    else if (this.tab === 'online') this.renderOnline(m);
    else if (this.tab === 'stash') this.renderStash(m);
    else if (this.tab === 'shop') this.renderShop(m);
    else if (this.tab === 'collection') this.renderCollection(m);
    else if (this.tab === 'records') this.renderRecords(m);
    else this.renderHelp(m);
  }

  // ---------- 主视觉首页 ----------
  renderHome(m) {
    const p = this.profile;
    const hero = CHAMPIONS[p.hero];
    const wrap = document.createElement('div');
    wrap.className = 'home';

    // 英雄立绘（左下角水印用 overflow:hidden 容器裁掉）
    const art = document.createElement('div');
    art.className = 'home-art';
    const img = document.createElement('img');
    img.className = 'home-art-img';
    img.src = `/assets/hero-lobby/${hero.id}.png`;
    img.alt = `${hero.name} 立绘`;
    img.draggable = false;
    art.appendChild(img);
    wrap.appendChild(art);

    // 左侧信息 + 主按钮
    const panel = document.createElement('div');
    panel.className = 'home-panel';
    panel.innerHTML = `<div class="home-eyebrow">当前出战</div>
      <h2 class="home-hero">${hero.name}</h2>
      <div class="home-title">${hero.title} · ${hero.role} · ${hero.attackType === 'melee' ? '近战' : '远程'}</div>
      <p class="home-desc">${hero.desc}</p>`;

    // 携带概要
    const eqN = p.equip.filter(Boolean).length;
    const safeN = p.safe.filter(Boolean).length;
    const quickN = p.quick.filter(Boolean).length;
    const meta = document.createElement('div');
    meta.className = 'home-meta';
    meta.innerHTML = `<span class="hm"><i>装备</i><b>${eqN}/6</b></span>
      <span class="hm"><i>消耗品</i><b>${quickN}/6</b></span>
      <span class="hm"><i>安全箱</i><b>${safeN}/${SAFEBOX_SIZE}</b></span>`;
    panel.appendChild(meta);

    const board = ensureDailyContracts(p);
    const contracts = document.createElement('section');
    contracts.className = 'home-contracts';
    const heading = document.createElement('div');
    heading.className = 'hc-heading';
    heading.innerHTML = `<b>今日远征委托</b><span>${board.entries.filter((c) => c.paid).length}/${board.entries.length} 完成 · 全清再奖 500</span>`;
    contracts.appendChild(heading);
    let contractIndex=0;
    for (const c of board.entries) {
      const row = document.createElement('div');
      row.className = 'hc-row' + (c.paid ? ' done' : '');
      const pct = Math.round((c.progress / c.goal) * 100);
      row.innerHTML = `<i>${c.paid ? '✓' : skillGlyphMarkup(['q','w','e','r'][contractIndex++%4],'#8fdfff',c.name,'generic')}</i><div class="hc-copy"><b>${c.name}</b><small>${c.desc} · ${c.progress}/${c.goal}</small><span><em style="width:${pct}%"></em></span></div><strong>+${fmtGold(c.reward)}</strong>`;
      contracts.appendChild(row);
    }
    panel.appendChild(contracts);

    const start = this.btn('开始搜打撤', 'primary home-start');
    start.addEventListener('click', () => this.h.onDeploy());
    panel.appendChild(start);

    const sw = document.createElement('button');
    sw.className = 'btn ghost home-switch';
    sw.innerHTML = '更换英雄 <span class="arr">›</span>';
    sw.addEventListener('click', () => { sfx.click(); this.tab = 'deploy'; this.renderLobby(); });
    panel.appendChild(sw);
    wrap.appendChild(panel);

    // 英雄快速切换条（底部）
    const strip = document.createElement('div');
    strip.className = 'home-strip';
    for (const id of CHAMPION_ORDER) {
      const c = CHAMPIONS[id];
      const b = document.createElement('button');
      b.className = 'hs-item' + (id === p.hero ? ' on' : '');
      b.title = `${c.name} · ${c.title}`;
      // 首页主视觉使用写实立绘，英雄栏也复用同一套 AI 立绘，避免像素缩略图与主角画风断层。
      b.innerHTML = `<img src="/assets/hero-lobby/${id}.png" alt="${c.name}" loading="lazy"><span>${c.name}</span>`;
      b.addEventListener('click', () => {
        if (id === p.hero) return;
        sfx.click();
        p.hero = id;
        this.h.preloadHeroVfx?.(id);
        this.save();
        this.renderLobby();
      });
      strip.appendChild(b);
    }
    wrap.appendChild(strip);

    // 右侧功能入口卡
    const rail = document.createElement('div');
    rail.className = 'home-rail';
    const brief = document.createElement('button');
    brief.className = 'home-brief';
    brief.type = 'button';
    brief.innerHTML = `<span class="hb-kicker"><i></i> 裂谷行动简报 <b>15 MIN</b></span>
      <strong>搜索物资 · 建立优势 · 争夺撤离</strong>
      <span class="hb-airdrop"><i>空投窗口</i><b>05:00</b><b>08:00</b><b>10:00</b><em>提前 30 秒全员预警</em></span>`;
    brief.addEventListener('click', () => { sfx.click(); this.tab = 'deploy'; this.renderLobby(); });
    rail.appendChild(brief);
    const entries = [
      ['stash', '仓库', '查看与管理全部物资', 'q'],
      ['shop', '商店', '买战前装备与寻宝芯片', 'w'],
      ['online', '联机', '组队或与玩家对战', 'e'],
      ['collection', '展览馆', '已收集的战利品图鉴', 'r'],
    ];
    for (const [id, name, sub, g] of entries) {
      const c = document.createElement('button');
      c.className = 'home-card';
      c.dataset.go = id;
      c.innerHTML = `<i class="hc-ic">${skillGlyphMarkup(g,'#8fdfff',name,'generic')}</i><b>${name}</b><span>${sub}</span>`;
      c.addEventListener('click', () => { sfx.click(); this.tab = id; this.renderLobby(); });
      rail.appendChild(c);
    }
    wrap.appendChild(rail);

    m.appendChild(wrap);
  }

  renderDeploy(m) {
    const p = this.profile;
    const hero = CHAMPIONS[p.hero];
    const wrap = document.createElement('div');
    wrap.className = 'deploy';

    // 左：英雄列表
    const left = document.createElement('div');
    left.className = 'card';
    left.innerHTML = '<h3>选择英雄</h3>';
    const list = document.createElement('div');
    list.className = 'hero-list';
    for (const id of CHAMPION_ORDER) {
      const c = CHAMPIONS[id];
      const card = document.createElement('div');
      card.className = 'hero-card' + (id === p.hero ? ' on' : '');
      card.innerHTML = `<img class="hero-thumb" src="/assets/hero-select/${id}.png" alt="${c.name} 外形" loading="lazy">
        <div><div class="nm">${c.name} · ${c.title}</div><div class="tt">${c.role}</div></div>`;
      card.addEventListener('click', () => {
        sfx.click();
        p.hero = id;
        this.h.preloadHeroVfx?.(id);
        this.save();
        this.renderLobby();
      });
      list.appendChild(card);
    }
    left.appendChild(list);
    const tip = document.createElement('p');
    tip.style.cssText = 'margin:12px 0 0;font-size:12px;color:#8493ad;line-height:1.7';
    tip.innerHTML = '对局内可按 <b style="color:#f0e6d2">Tab</b> 打开背包，把搜到的装备直接换上。<br>阵亡会丢失装备与背包，安全箱内的物品会保留。';
    left.appendChild(tip);

    // 中：英雄详情
    const mid = document.createElement('div');
    mid.className = 'card hero-detail';
    const b = hero.base;
    let html = `<div class="hd"><img class="hero-preview" src="/assets/hero-select/${hero.id}.png" alt="${hero.name} 角色全身预览">
      <div><h2>${hero.name}</h2><div class="role">${hero.title} · ${hero.role} · ${hero.attackType === 'melee' ? '近战' : '远程'}</div></div></div>
      <div class="desc">${hero.desc}</div>`;
    // 键位标签读玩家实际绑定（默认 Q/E/R/T）。之前硬编码 k.toUpperCase() 会显示成 W，
    // 而 W 是移动键 —— 玩家照着按会一边走位一边以为在放技能。
    const lobbyBinds = resolveBinds(p.settings && p.settings.binds);
    for (const k of ['q', 'w', 'e', 'r']) {
      const s = hero.skills[k];
      html += `<div class="skill-row"><div class="ic">${skillGlyphMarkup(k, hex(hero.color), s.name, hero.id)}</div><div><div class="nm"><kbd>${keyLabel(lobbyBinds[k])}</kbd>${s.name}<span class="meta">冷却 ${s.cd}s${s.cost ? ' · 法力 ' + s.cost : ''}${k === 'r' ? ' · 6 级解锁' : ''}</span></div><div class="ds">${s.desc}</div></div></div>`;
    }
    html += `<div class="sub">基础属性（1 级）</div><div class="statlist">
      <span>生命 <b>${b.hp}</b></span><span>法力 <b>${b.mp}</b></span><span>攻击力 <b>${b.ad}</b></span><span>护甲 <b>${b.armor}</b></span>
      <span>魔抗 <b>${b.mr}</b></span><span>攻速 <b>${b.as}</b></span><span>射程 <b>${b.range}</b></span><span>移速 <b>${b.ms}</b></span></div>`;
    mid.innerHTML = html;

    // 右：出战配置
    const right = document.createElement('div');
    right.className = 'card loadout';
    right.innerHTML = '<h3>出战配置</h3>';
    const mkSection = (title, slots, onClick, cls = '') => {
      const sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = title;
      const row = document.createElement('div');
      row.className = 'slot-grid ' + cls;
      slots.forEach((s, i) => {
        let el;
        if (s) {
          el = this.itemEl(s.id, s.qty || 1);
          el.title = '';
        } else {
          el = document.createElement('div');
          el.className = 'item empty';
          el.innerHTML = '<span class="tag" style="font-size:16px;color:#3a4763">＋</span>';
        }
        el.addEventListener('click', () => onClick(i));
        row.appendChild(el);
      });
      right.appendChild(sub);
      right.appendChild(row);
    };
    mkSection('装备（点击卸下）', p.equip.map((id) => (id ? { id } : null)), (i) => {
      const id = p.equip[i];
      if (!id) return;
      p.equip[i] = null;
      addToList(p.stash, id, 1);
      this.save();
      this.renderLobby();
    }, 'g6');
    mkSection('消耗品快捷栏（点击取出）', p.quick, (i) => {
      const s = p.quick[i];
      if (!s) return;
      const left = addToList(p.stash, s.id, s.qty);
      if (left > 0) addToList(p.stash, s.id, 0);
      p.quick[i] = null;
      this.save();
      this.renderLobby();
    });
    mkSection('安全箱（阵亡不掉落，点击取出）', p.safe, (i) => {
      const s = p.safe[i];
      if (!s) return;
      addToList(p.stash, s.id, s.qty);
      p.safe[i] = null;
      this.save();
      this.renderLobby();
    });

    // 符文
    const rs = document.createElement('div');
    rs.className = 'sub';
    rs.textContent = '符文（点击更换）';
    right.appendChild(rs);
    const rrow = document.createElement('div');
    rrow.className = 'rune-slots';
    RUNE_SLOTS.forEach((kind, i) => {
      const rid = p.runes[i];
      const r = rid ? RUNES[rid] : null;
      const d = document.createElement('div');
      d.className = `rune-slot ${kind === 'key' ? 'key' : ''} ${r ? '' : 'empty'}`;
      d.innerHTML = r ? `<div class="ic">${r.icon}</div><div class="nm">${r.name}</div>` : `<div class="ic">＋</div><div class="nm">${kind === 'key' ? '基石' : '小符文'}</div>`;
      d.title = r ? r.desc : '';
      d.addEventListener('click', () => this.openRuneModal(i));
      rrow.appendChild(d);
    });
    right.appendChild(rrow);

    // 属性汇总
    const cs = computeStats({ hero, level: 1, equip: p.equip, runes: new Set(p.runes.filter(Boolean)) }).stats;
    const st = document.createElement('div');
    st.className = 'statlist';
    st.innerHTML = `<span>生命 <b>${Math.round(cs.hp)}</b></span><span>法力 <b>${Math.round(cs.mp)}</b></span>
      <span>攻击力 <b>${Math.round(cs.ad)}</b></span><span>法强 <b>${Math.round(cs.ap)}</b></span>
      <span>护甲 <b>${Math.round(cs.armor)}</b></span><span>魔抗 <b>${Math.round(cs.mr)}</b></span>
      <span>攻速 <b>${cs.as.toFixed(2)}</b></span><span>暴击 <b>${Math.round(cs.crit)}%</b></span>
      <span>移速 <b>${cs.ms.toFixed(1)}</b></span><span>技能急速 <b>${Math.round(cs.cdr)}</b></span>`;
    right.appendChild(st);

    const dep = this.btn('开始搜打撤', 'primary big deploy-btn', () => this.h.onDeploy());
    right.appendChild(dep);

    wrap.append(left, mid, right);
    m.appendChild(wrap);
  }

  // ================= 联机大厅 =================
  #netModeLabel(mode) {
    return ({ coop: '合作 3 人', pvp: '旧对战 6 人', versus: '开房对立 3v3', duo: '2v2 匹配', team5: '5v5 匹配', solo_ffa: '单人混战' })[mode] || mode;
  }

  renderOnline(m) {
    const net = this.net;
    const wrap = document.createElement('div');
    wrap.className = 'online';
    const card = document.createElement('div');
    card.className = 'card';
    wrap.appendChild(card);

    if (!net || !net.connected) {
      card.innerHTML = `<h3>联机大厅</h3>
        <p class="hint">开房对立：同一房间分蓝红两队对抗；组队匹配：2v2 / 5v5 匹配其他队伍；也可单人混战。合作模式共享战场组队搜刮。</p>`;
      // 第一行：昵称 + 模式
      const row = document.createElement('div');
      row.className = 'form-row';
      const name = document.createElement('input');
      name.className = 'inp';
      name.maxLength = 12;
      name.placeholder = '你的昵称';
      name.value = this.netName || this.profile.name || '召唤师';
      name.addEventListener('input', () => { this.netName = name.value.trim() || '召唤师'; });
      const mode = document.createElement('select');
      mode.className = 'inp';
      mode.innerHTML = '<option value="versus">开房对立 3v3</option><option value="coop">合作（2-3 人）</option><option value="pvp">旧对战（6 人）</option><option value="duo">2v2 匹配</option><option value="team5">5v5 匹配</option><option value="solo_ffa">单人混战</option>';
      mode.value = this.netMode || 'versus';
      mode.addEventListener('change', () => { this.netMode = mode.value; this.renderOnline(m); });
      row.append(name, mode);
      card.appendChild(row);

      const sel = mode.value;
      const isMatch = ['duo', 'team5', 'solo_ffa'].includes(sel);
      if (isMatch) {
        // 匹配分支：可用小队码组队，或直接单人排队
        const row2 = document.createElement('div');
        row2.className = 'form-row';
        const party = document.createElement('input');
        party.className = 'inp';
        party.placeholder = '小队码（可选，组队友用）';
        party.value = this.netPartyId || '';
        party.addEventListener('input', () => { this.netPartyId = party.value.trim().toUpperCase(); });
        row2.appendChild(party);
        card.appendChild(row2);
        const row3 = document.createElement('div');
        row3.className = 'form-row';
        row3.appendChild(this.btn('开始匹配', 'primary big', () => {
          this.h.onNetMatch(sel, this.netName || '召唤师', this.netPartyId || null);
        }));
        card.appendChild(row3);
        const tip = document.createElement('p');
        tip.className = 'hint';
        tip.textContent = sel === 'duo' ? '需 4 人（2v2）成局；60 秒未凑齐可 Bot 补位。' : sel === 'team5' ? '需 10 人（5v5）成局；可和好友用小队码一起排。' : '单人排队进 6 人混战。';
        card.appendChild(tip);
      } else {
        // 开房分支
        const row2 = document.createElement('div');
        row2.className = 'form-row';
        row2.appendChild(this.btn('创建房间', 'primary', () => this.h.onNetCreate(sel, this.netName || '召唤师')));
        const code = document.createElement('input');
        code.className = 'inp code';
        code.maxLength = 4;
        code.placeholder = '房间码';
        code.addEventListener('input', () => { code.value = code.value.toUpperCase(); });
        row2.appendChild(code);
        if (sel === 'versus') {
          row2.appendChild(this.btn('加入蓝方', '', () => this.h.onNetJoin(code.value.trim().toUpperCase(), this.netName || '召唤师', 'blue')));
          row2.appendChild(this.btn('加入红方', '', () => this.h.onNetJoin(code.value.trim().toUpperCase(), this.netName || '召唤师', 'red')));
        } else {
          row2.appendChild(this.btn('加入房间', '', () => this.h.onNetJoin(code.value.trim().toUpperCase(), this.netName || '召唤师')));
        }
        row2.appendChild(this.btn('刷新列表', 'ghost', () => this.refreshRooms()));
        card.appendChild(row2);
      }

      const list = document.createElement('div');
      list.className = 'room-list';
      list.id = 'roomList';
      card.appendChild(list);
      this.refreshRooms();
    } else {
      const modeName = this.#netModeLabel(net.mode);
      const symmetric = ['versus', 'duo', 'team5'].includes(net.mode);
      card.innerHTML = `<h3>房间 <b class="room-code">${net.room}</b> · ${modeName}</h3>
        <p class="hint">把房间码发给好友加入。${net.transport === 'poll' ? '（当前为轮询连接）' : ''}</p>`;
      if (symmetric && net.teams && net.teams.length === 2) {
        // 双队列表面板
        const cols = document.createElement('div');
        cols.className = 'team-cols';
        for (let ti = 0; ti < 2; ti++) {
          const col = document.createElement('div');
          col.className = 'team-col ' + (ti === 0 ? 'blue' : 'red');
          const faction = ti === 0 ? '蓝方' : '红方';
          col.innerHTML = `<h4>${faction}</h4>`;
          const members = (net.players || []).filter((p) => (p.teamId ?? 0) === ti);
          for (const p of members) {
            const d = document.createElement('div');
            d.className = 'pl' + (p.id === net.id ? ' me' : '');
            const hero = CHAMPIONS[p.hero];
            d.innerHTML = `<span class="ava" style="background:radial-gradient(circle at 30% 30%, ${hero ? hex(hero.color) : '#3a4763'}, #131d31)">${hero ? hero.icon : '?'}</span>
              <span class="nm">${p.name}${p.id === net.id ? '（你）' : ''}${p.isBot ? ' · Bot' : ''}</span>${p.id === net.host ? '<span class="tag-host">房主</span>' : ''}`;
            if (net.isHost && !p.isBot && p.id !== net.id && net.mode === 'versus') {
              const move = this.btn('⇄', 'small', () => this.h.onNetTeam(p.id, ti === 0 ? 'red' : 'blue'));
              d.appendChild(move);
            }
            col.appendChild(d);
          }
          cols.appendChild(col);
        }
        card.appendChild(cols);
      } else {
        const pl = document.createElement('div');
        pl.className = 'player-list';
        for (const p of net.players) {
          const d = document.createElement('div');
          d.className = 'pl' + (p.id === net.id ? ' me' : '');
          const hero = CHAMPIONS[p.hero];
          d.innerHTML = `<span class="ava" style="background:radial-gradient(circle at 30% 30%, ${hero ? hex(hero.color) : '#3a4763'}, #131d31)">${hero ? hero.icon : '?'}</span>
            <span class="nm">${p.name}${p.id === net.id ? '（你）' : ''}${p.isBot ? ' · Bot' : ''}</span>${p.id === net.host ? '<span class="tag-host">房主</span>' : ''}`;
          pl.appendChild(d);
        }
        card.appendChild(pl);
      }
      const row = document.createElement('div');
      row.className = 'form-row';
      if (net.isHost) {
        row.appendChild(this.btn('开始对局', 'primary big', () => this.h.onNetStart(false)));
        row.appendChild(this.btn('Bot 补位', 'ghost', () => this.h.onNetBots(true)));
        row.appendChild(this.btn('空位不补开局', 'ghost', () => this.h.onNetStart(true)));
      } else {
        const wait = document.createElement('span');
        wait.className = 'hint';
        wait.textContent = '等待房主开始…';
        row.appendChild(wait);
      }
      row.appendChild(this.btn('离开房间', 'ghost', () => this.h.onNetLeave()));
      card.appendChild(row);
    }
    m.appendChild(wrap);
  }

  // 匹配浮层：显示排队进度，可取消
  showMatchmaking({ mode, partyId, need, queueSize, hintBots }) {
    this.hideMatchmaking();
    const box = document.createElement('div');
    box.className = 'box matchmaking';
    box.id = 'matchmakingBox';
    box.innerHTML = `<h2>正在匹配 · ${this.#netModeLabel(mode)}</h2>
      <p class="hint">已排队 <b id="mmSize">${queueSize || 0}</b> / ${need} 人<span id="mmHint">${hintBots ? ' · 时间较长，可 Bot 补位' : ''}</span></p>
      ${partyId ? `<p class="hint">小队码：<b>${partyId}</b>（发给好友一起排）</p>` : ''}`;
    box.appendChild(this.btn('取消匹配', 'ghost', () => this.h.onNetCancelMatch()));
    document.body.appendChild(box);
  }

  updateMatchmaking({ queueSize, hintBots }) {
    const size = document.getElementById('mmSize');
    if (size) size.textContent = String(queueSize || 0);
    const hint = document.getElementById('mmHint');
    if (hint && hintBots) hint.textContent = ' · 时间较长，可 Bot 补位';
  }

  hideMatchmaking() {
    const box = document.getElementById('matchmakingBox');
    if (box) box.remove();
  }

  async refreshRooms() {
    const list = document.getElementById('roomList');
    if (!list) return;
    try {
      const r = await fetch('/api/rooms');
      const j = await r.json();
      if (!document.getElementById('roomList')) return;
      if (!j.rooms || !j.rooms.length) {
        list.innerHTML = '<div class="hint">暂无公开房间，自己创建一个吧。</div>';
        return;
      }
      list.innerHTML = '';
      for (const rm of j.rooms) {
        const d = document.createElement('div');
        d.className = 'room';
        const sizes = rm.teamSizes && rm.teamSizes.length === 2 ? ` · ${rm.teamSizes[0]}:${rm.teamSizes[1]}` : '';
        d.innerHTML = `<span class="code">${rm.code}</span><span>${this.#netModeLabel(rm.mode)}</span><span>${rm.players}/${rm.max}${sizes}</span>`;
        if (rm.mode === 'versus') {
          d.appendChild(this.btn('蓝', 'small', () => this.h.onNetJoin(rm.code, this.netName || '召唤师', 'blue')));
          d.appendChild(this.btn('红', 'small', () => this.h.onNetJoin(rm.code, this.netName || '召唤师', 'red')));
        } else {
          d.appendChild(this.btn('加入', 'small', () => this.h.onNetJoin(rm.code, this.netName || '召唤师')));
        }
        list.appendChild(d);
      }
    } catch (e) {
      list.innerHTML = '<div class="hint">无法连接联机服务（请确认通过 node server/index.js 启动）。</div>';
    }
  }

  openRuneModal(slotIndex) {
    const p = this.profile;
    const kind = RUNE_SLOTS[slotIndex];
    const box = document.createElement('div');
    box.className = 'box';
    box.innerHTML = `<h2>选择${kind === 'key' ? '基石符文' : '小符文'}</h2>`;
    for (const tree of RUNE_TREES) {
      const div = document.createElement('div');
      div.className = 'rune-tree';
      div.innerHTML = `<h4>${tree}</h4>`;
      const opts = document.createElement('div');
      opts.className = 'rune-opts';
      for (const id of RUNE_ORDER) {
        const r = RUNES[id];
        if (r.tree !== tree || r.slot !== kind) continue;
        const o = document.createElement('div');
        o.className = 'rune-opt' + (p.runes[slotIndex] === id ? ' on' : '');
        o.innerHTML = `<div class="ic">${r.icon}</div><div><div class="nm">${r.name}</div><div class="ds">${r.desc}</div></div>`;
        o.addEventListener('click', () => {
          sfx.click();
          const other = p.runes.indexOf(id);
          if (other >= 0 && other !== slotIndex) p.runes[other] = p.runes[slotIndex];
          p.runes[slotIndex] = id;
          this.save();
          this.el.modal.classList.add('hidden');
          this.renderLobby();
        });
        opts.appendChild(o);
      }
      div.appendChild(opts);
      box.appendChild(div);
    }
    const close = this.btn('关闭', 'ghost', () => this.el.modal.classList.add('hidden'));
    close.style.marginTop = '10px';
    box.appendChild(close);
    this.el.modal.innerHTML = '';
    this.el.modal.appendChild(box);
    this.el.modal.classList.remove('hidden');
  }

  renderStash(m) {
    const p = this.profile;
    const wrap = document.createElement('div');
    wrap.className = 'two-col';
    const left = document.createElement('div');
    left.className = 'card';
    const order = { equip: 0, cons: 1, mat: 2, trophy: 3 };
    const items = p.stash.slice().sort((a, b) => {
      const A = ITEMS[a.id], B = ITEMS[b.id];
      return order[A.type] - order[B.type] || RARITY[B.rarity].order - RARITY[A.rarity].order || A.name.localeCompare(B.name);
    });
    left.innerHTML = `<h3>仓库 · ${listCount(p.stash)} 件 · 总价值 ${fmtGold(listValue(p.stash))} 金币</h3>`;
    const grid = document.createElement('div');
    grid.className = 'stash-grid';
    if (!items.length) {
      const e = document.createElement('div');
      e.style.cssText = 'grid-column:1/-1;color:#8493ad;padding:30px 0;text-align:center';
      e.textContent = '仓库是空的。去商店买点装备，或者进峡谷搜刮一番。';
      grid.appendChild(e);
    }
    for (const s of items) {
      const el = this.itemEl(s.id, s.qty, this.selStash === s.id ? 'sel' : '');
      el.addEventListener('click', () => {
        sfx.click();
        this.selStash = s.id;
        this.renderLobby();
      });
      grid.appendChild(el);
    }
    left.appendChild(grid);

    const right = document.createElement('div');
    right.className = 'card';
    right.innerHTML = '<h3>物品详情</h3>';
    const det = document.createElement('div');
    det.className = 'detail';
    const id = this.selStash;
    const it = id ? ITEMS[id] : null;
    const entry = it ? p.stash.find((s) => s.id === id) : null;
    if (!it || !entry) {
      det.innerHTML = '<div class="type">点击左侧物品查看详情</div>';
    } else {
      det.innerHTML = this.tipHtml(id);
      const act = document.createElement('div');
      act.className = 'actions';
      if (it.type === 'equip') {
        act.appendChild(this.btn('装备', 'primary small', () => {
          const i = p.equip.indexOf(null);
          if (i < 0) return alert('装备栏已满，请先在「出击」页卸下一件装备。');
          p.equip[i] = id;
          removeFromList(p.stash, id, 1);
          this.save();
          this.renderLobby();
        }));
      }
      if (it.type === 'cons') {
        act.appendChild(this.btn('放入快捷栏', 'small', () => {
          let qty = entry.qty;
          const max = it.stack || 5;
          for (const q of p.quick) {
            if (qty <= 0) break;
            if (q && q.id === id && q.qty < max) {
              const a = Math.min(qty, max - q.qty);
              q.qty += a;
              qty -= a;
            }
          }
          for (let i = 0; i < p.quick.length && qty > 0; i++) {
            if (!p.quick[i]) {
              const a = Math.min(qty, max);
              p.quick[i] = { id, qty: a };
              qty -= a;
            }
          }
          const moved = entry.qty - qty;
          if (moved <= 0) return alert('快捷栏已满。');
          removeFromList(p.stash, id, moved);
          this.save();
          this.renderLobby();
        }));
      }
      const safeBtn = this.btn('放入安全箱', 'small', () => {
        const max = Math.min(itemMaxStack(id), SAFEBOX_STACK_CAP);
        const room = SAFEBOX_VALUE_CAP - p.safe.reduce(
          (s, x) => s + (x ? (ITEMS[x.id]?.price || 0) * (x.qty || 0) : 0), 0,
        );
        if (room <= 0) return alert(`安全箱价值已达上限 ${SAFEBOX_VALUE_CAP} 金币。`);
        let qty = Math.min(entry.qty, Math.floor(room / Math.max(1, it.price)));
        if (qty <= 0) return alert('安全箱剩余价值额度不足。');
        const wanted = qty;
        for (const s of p.safe) {
          if (qty <= 0) break;
          if (s && s.id === id && s.qty < max) {
            const a = Math.min(qty, max - s.qty);
            s.qty += a;
            qty -= a;
          }
        }
        for (let i = 0; i < p.safe.length && qty > 0; i++) {
          if (!p.safe[i]) {
            const a = Math.min(qty, max);
            p.safe[i] = { id, qty: a };
            qty -= a;
          }
        }
        const moved = wanted - qty;
        if (moved <= 0) return alert('安全箱已满。');
        removeFromList(p.stash, id, moved);
        this.save();
        this.renderLobby();
      });
      safeBtn.title = `安全箱：材料每种最多 ${SAFEBOX_STACK_CAP} 个，总价值上限 ${SAFEBOX_VALUE_CAP} 金币`;
      act.appendChild(safeBtn);
      act.appendChild(this.btn('出售 1 个', 'small', () => {
        p.gold += it.price;
        removeFromList(p.stash, id, 1);
        sfx.gold();
        this.save();
        this.renderLobby();
      }));
      if (entry.qty > 1) {
        act.appendChild(this.btn(`全部出售（+${fmtGold(it.price * entry.qty)}）`, 'small', () => {
          p.gold += it.price * entry.qty;
          removeFromList(p.stash, id, entry.qty);
          sfx.gold();
          this.save();
          this.renderLobby();
        }));
      }
      det.appendChild(act);
    }
    right.appendChild(det);
    wrap.append(left, right);
    m.appendChild(wrap);
  }

  renderShop(m) {
    const p = this.profile;
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<h3>商店 · 购买后进入仓库</h3>';
    const fr = document.createElement('div');
    fr.className = 'filter-row';
    for (const [id, name] of [['all', '全部'], ['equip', '装备'], ['cons', '消耗品']]) {
      const c = document.createElement('div');
      c.className = 'chip' + (this.shopFilter === id ? ' on' : '');
      c.textContent = name;
      c.addEventListener('click', () => {
        this.shopFilter = id;
        this.renderLobby();
      });
      fr.appendChild(c);
    }
    card.appendChild(fr);
    const list = document.createElement('div');
    list.className = 'shop-list';
    const ids = Object.keys(ITEMS).filter((id) => {
      const it = ITEMS[id];
      const available = it.type === 'equip' || (it.type === 'cons' && it.shop);
      return available && (this.shopFilter === 'all' || it.type === this.shopFilter);
    });
    ids.sort((a, b) => ITEMS[a].buy - ITEMS[b].buy);
    for (const id of ids) {
      const it = ITEMS[id];
      const row = document.createElement('div');
      row.className = 'shop-item';
      const ic = document.createElement('div');
      ic.className = 'ic';
      ic.innerHTML = itemArtMarkup(it);
      ic.style.setProperty('--rarity-color', RARITY[it.rarity].color);
      const info = document.createElement('div');
      info.className = 'info';
      const size = itemFootprint(id);
      info.innerHTML = `<div class="nm" style="color:${RARITY[it.rarity].color}">${it.name} <small>${RARITY[it.rarity].name}</small></div><div class="ds">${it.desc} · ${size.w}×${size.h}格 · 撤离价值 ${fmtGold(it.price)}</div>`;
      row.append(ic, info);
      const b = this.btn(`${fmtGold(it.buy)} 金币`, 'small' + (p.gold >= it.buy ? ' primary' : ''), () => {
        if (p.gold < it.buy) return alert('金币不足。');
        p.gold -= it.buy;
        addToList(p.stash, id, 1);
        sfx.gold();
        this.save();
        this.renderLobby();
      });
      b.disabled = p.gold < it.buy;
      row.appendChild(b);
      row.addEventListener('mouseenter', (e) => this.showTip(e, id));
      row.addEventListener('mouseleave', () => this.hideTip());
      list.appendChild(row);
    }
    card.appendChild(list);
    m.appendChild(card);
  }

  renderCollection(m) {
    const owned = new Map((this.profile.collection || []).map((x) => [x.id, x.qty]));
    const catalog = Object.keys(ITEMS).filter((id) => ['equip', 'mat', 'trophy'].includes(ITEMS[id].type) && RARITY[ITEMS[id].rarity].order >= 2);
    const card = document.createElement('div');
    card.className = 'card collection';
    const found = catalog.filter((id) => owned.has(id)).length;
    card.innerHTML = `<h3>峡谷珍藏展览馆 · ${found}/${catalog.length} 种已发现</h3><p class="collection-note">成功撤离带出的稀有装备、材料与收藏品会永久登记；首次发现蓝/紫/金/大红珍藏，分别奖励 80/160/320/700 金币。重复带出会累计收藏数量。</p>`;
    const grid = document.createElement('div');
    grid.className = 'stash-grid collection-grid';
    for (const id of catalog.sort((a, b) => RARITY[ITEMS[b].rarity].order - RARITY[ITEMS[a].rarity].order || ITEMS[a].name.localeCompare(ITEMS[b].name))) {
      const it = ITEMS[id], qty = owned.get(id) || 0;
      const el = this.itemEl(id, qty || 0, qty ? '' : 'undiscovered');
      el.classList.add('collection-item');
      el.title = qty ? `${it.name} · 已带出 ${qty} 件 · 价值 ${fmtGold(it.price)}` : `${it.name} · 尚未发现`;
      if (!qty) el.querySelector('.item-art').textContent = '？';
      const name = document.createElement('span');
      name.className = 'collection-name';
      name.textContent = qty ? it.name : '未发现珍藏';
      el.appendChild(name);
      const count = document.createElement('span');
      count.className = 'collection-count';
      count.textContent = qty ? `收藏 ×${qty}` : '未发现';
      el.appendChild(count);
      grid.appendChild(el);
    }
    card.appendChild(grid);
    m.appendChild(card);
  }

  renderRecords(m) {
    const p = this.profile, s = p.stats;
    const card = document.createElement('div');
    card.className = 'card records';
    const rate = s.raids ? Math.round((s.extracts / s.raids) * 100) : 0;
    card.innerHTML = `<h3>战绩</h3>
      <div class="big-stats">
        <div class="bs"><b>${s.raids}</b><span>出击次数</span></div>
        <div class="bs"><b>${s.extracts}</b><span>成功撤离</span></div>
        <div class="bs"><b>${rate}%</b><span>撤离率</span></div>
        <div class="bs"><b>${s.kills}</b><span>总击杀</span></div>
        <div class="bs"><b>${fmtGold(s.earned)}</b><span>累计带出价值</span></div>
        <div class="bs"><b>${fmtGold(s.bestHaul)}</b><span>单局最高带出</span></div>
        <div class="bs"><b>${s.bestKills}</b><span>单局最高击杀</span></div>
        <div class="bs"><b>${s.deaths}</b><span>阵亡次数</span></div>
      </div>`;
    const h = document.createElement('table');
    h.className = 'hist';
    h.innerHTML = '<tr><th>时间</th><th>英雄</th><th>结果</th><th>击杀</th><th>搜刮</th><th>带出价值</th></tr>';
    for (const r of p.history.slice().reverse()) {
      const tr = document.createElement('tr');
      const res = r.result === 'extract' ? '<span style="color:#3ddc84">成功撤离</span>' : r.result === 'timeout' ? '<span style="color:#ff9a5a">超时</span>' : '<span style="color:#ff5a4a">阵亡</span>';
      tr.innerHTML = `<td>${r.time}</td><td>${CHAMPIONS[r.hero].name}</td><td>${res}</td><td>${r.kills}</td><td>${r.opened}</td><td>${fmtGold(r.value)}</td>`;
      h.appendChild(tr);
    }
    if (!p.history.length) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="6" style="color:#8493ad;text-align:center;padding:20px">还没有对局记录</td>';
      h.appendChild(tr);
    }
    card.appendChild(h);
    m.appendChild(card);
  }

  renderHelp(m) {
    const card = document.createElement('div');
    card.className = 'card help';
    card.innerHTML = `
      <h3>玩法：搜 · 打 · 撤</h3>
      <ul>
        <li><b>搜</b>：峡谷各处散落着补给箱、装备箱、虚空秘匣。靠近后按 <kbd>X</kbd> 读条搜刮，物品进入背包。</li>
        <li><b>打</b>：击败野怪、红蓝 Buff、虚空英雄、防御塔甚至纳什男爵，能获得更好的战利品与强力增益。</li>
        <li><b>撤</b>：在 15 分钟内突破到敌方泉水，并在泉水区域内完成 6 秒撤离引导。成功后才能带回装备和金币。</li>
        <li>阵亡或超时会丢失本局携带的装备、背包物品与金币；<b>安全箱</b>内的物品永远保留。</li>
      </ul>
      <h3>操作</h3>
      <ul>
        <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动，<kbd>Shift</kbd> 冲刺，鼠标控制视角</li>
        <li><kbd>鼠标左键</kbd> 普攻（按住连续攻击）</li>
        <li><kbd>Q</kbd><kbd>E</kbd><kbd>R</kbd><kbd>T</kbd> 英雄技能（<kbd>T</kbd> 终极技能需要 6 级）；<kbd>W</kbd> 只用于移动，不会放技能</li>
        <li><kbd>G</kbd> 闪现，<kbd>F</kbd> 治疗（召唤师技能）</li>
        <li><kbd>V</kbd> 跳跃（空中可再跳一次），<kbd>空格</kbd> 搜刮 / 取出物品，<kbd>B</kbd> 回城（引导 6 秒回到泉水）</li>
        <li><kbd>1</kbd>~<kbd>6</kbd> 使用快捷栏消耗品，<kbd>Tab</kbd> 背包与装备，<kbd>M</kbd> 大地图，<kbd>Y</kbd> 先知之眼（揭示全图 3 秒，冷却 75 秒，需要本局获得该强化）</li>
        <li>合作小队可点左上角语音按钮或按 <kbd>C</kbd> 开麦/静音；首次开启时浏览器会请求麦克风权限。</li>
      </ul>
      <h3>撤离目标</h3>
      <ul>
        <li>唯一撤离点：敌方泉水。须进入范围并连续守住 6 秒，离开范围会重置读条。</li>
      </ul>
      <h3>视野规则</h3>
      <ul>
        <li>普通敌方单位在 32 单位视野内且无遮挡时才会显示；未探索区域在小地图上压黑，已探索但当前无视野的区域压暗。</li>
        <li>草丛中的静止英雄会隐身，近距离或侦查守卫可反隐。</li>
        <li>侦查守卫持续揭示周边敌人；「先知之眼」强化可用 <kbd>Y</kbd> 揭示全图敌方英雄与野怪 <b>3 秒</b>，冷却 75 秒。</li>
        <li>防御塔会越打越痛，但拆掉后掉落镀层与装备。</li>
        <li>对局中按 <kbd>Tab</kbd> 可以把搜到的装备直接换上。</li>
      </ul>
      <h3>性能与画质</h3>
      <ul>
        <li>暂停菜单里可切换画质：<b>高</b>（阴影 + 高分辨率）/ <b>中</b>（阴影 + 标准分辨率）/ <b>低</b>（关闭阴影，最流畅）。</li>
        <li>若局内帧率持续低于 40，游戏会<b>自动降一档</b>并提示；手动选过画质后不再自动调整。</li>
      </ul>`;
    m.appendChild(card);
  }

  // ================= 局内 HUD =================
  startHud(raid) {
    this.raid = raid;
    this.el.hud.classList.toggle('sideview', !!raid?.sideView);
    this.el.lobby.classList.add('hidden');
    this.el.results.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.panelOpen = false;
    this.paused = false;
    this.augmentPendingButton?.remove();
    this.augmentPendingButton = document.createElement('button');
    this.augmentPendingButton.type = 'button';
    this.augmentPendingButton.className = 'augment-pending hidden';
    this.augmentPendingButton.addEventListener('click', () => this.presentAugmentDraft());
    this.el.hud.appendChild(this.augmentPendingButton);
    this.syncAugmentPendingButton();
    this.hudT = 0;
    this.tutorialRemaining = this.profile.tutorial ? 0 : 30;
    $('raidTutorial')?.classList.toggle('hidden', this.tutorialRemaining <= 0);
    const p = raid.player;
    const heroAccent = { ezreal: '#55c9ff', teemo: '#8cdb55', lux: '#ffe99a', garen: '#6ea9ff', ashe: '#9cecff', jinx: '#ff69bc', ahri: '#f69ac0', annie: '#ff873c', leona: '#ffc64f', pyke: '#43d8c6' }[p.heroId] || '#0ac8b9';
    $('bottom').style.setProperty('--hero-accent', heroAccent);
    // 键位标签跟着玩家自定义走（默认 Q/E/R/T，W 留给移动）。
    // 直接读 player.binds，避免依赖 this.profile 的初始化时机。
    const pb = (p && p.binds) || resolveBinds(null);
    this.bindLabels = { q: keyLabel(pb.q), w: keyLabel(pb.w), e: keyLabel(pb.e), r: keyLabel(pb.r) };
    $('portraitIcon').innerHTML = `<img src="/assets/hero-lobby/${p.heroId}.png" alt="${p.hero.name}">`;
    // 技能栏
    const sk = $('skills');
    sk.innerHTML = '';
    this.skillEls = {};
    for (const k of ['q', 'w', 'e', 'r']) {
      const s = p.hero.skills[k];
      const el = document.createElement('div');
      el.className = 'skill' + (k === 'r' ? ' ult' : '');
      el.style.setProperty('--skill-tone', skillTint(k, heroAccent));
      const kl = (this.bindLabels && this.bindLabels[k]) || k.toUpperCase();
      el.setAttribute('aria-label', `${kl} ${s.name}，冷却 ${s.cd} 秒`);
      el.innerHTML = `<span class="key">${kl}</span><span class="skill-icon">${skillGlyphMarkup(k, heroAccent, s.name, p.hero.id)}</span><span class="skill-name">${s.name}</span><div class="cdmask"></div><div class="cdtext"></div>${s.cost ? `<span class="cost">${s.cost}</span>` : ''}`;
      el.addEventListener('mouseenter', (e) => {
        const t = this.el.tooltip;
        t.innerHTML = `<h4 style="color:#f0e6d2">${skillGlyphMarkup(k, heroAccent, s.name, p.hero.id)} ${s.name}</h4><div class="type">${kl} · 冷却 ${s.cd} 秒${s.cost ? ' · 法力 ' + s.cost : ''}</div><div class="desc">${s.desc}</div>`;
        t.classList.remove('hidden');
        t.style.left = e.clientX + 'px';
        t.style.top = e.clientY - 150 + 'px';
      });
      el.addEventListener('mouseleave', () => this.hideTip());
      sk.appendChild(el);
      this.skillEls[k] = { el, mask: el.querySelector('.cdmask'), text: el.querySelector('.cdtext') };
    }
    for (const [k, name, desc, bindSlot] of [['d', '闪现', '向准星方向瞬间位移一段距离。', 'summoner1'], ['f', '治疗', '回复生命值并短暂加速。', 'summoner2']]) {
      const el = document.createElement('div');
      el.className = 'skill summ';
      el.style.setProperty('--skill-tone', skillTint(k, '#8fd0ff'));
      const bindLabel = keyLabel(pb[bindSlot]);
      el.setAttribute('aria-label', `${bindLabel} ${name}`);
      el.innerHTML = `<span class="key">${bindLabel}</span><span class="skill-icon">${skillGlyphMarkup(k, '#8fd0ff')}</span><span class="skill-name">${name}</span><div class="cdmask"></div><div class="cdtext"></div>`;
      el.addEventListener('mouseenter', (e) => {
        const t = this.el.tooltip;
        t.innerHTML = `<h4 style="color:#f0e6d2">${skillGlyphMarkup(k, '#8fd0ff')} ${name}</h4><div class="type">召唤师技能</div><div class="desc">${desc}</div>`;
        t.classList.remove('hidden');
        t.style.left = e.clientX + 'px';
        t.style.top = e.clientY - 120 + 'px';
      });
      el.addEventListener('mouseleave', () => this.hideTip());
      sk.appendChild(el);
      this.skillEls[k] = { el, mask: el.querySelector('.cdmask'), text: el.querySelector('.cdtext') };
    }
    const flashBtn = document.querySelector('[data-summoner-slot="summoner1"]');
    const healBtn = document.querySelector('[data-summoner-slot="summoner2"]');
    if (flashBtn) flashBtn.textContent = `闪现 ${keyLabel(pb.summoner1)}`;
    if (healBtn) healBtn.textContent = `治疗 ${keyLabel(pb.summoner2)}`;
    // Mobile action buttons reuse each hero's actual skill illustration and cooldown state.
    for (const k of ['q', 'w', 'e', 'r']) {
      const touch = document.querySelector(`.skill-touch[data-skill-slot="${k}"]`);
      const skill = p.hero.skills[k];
      if (!touch || !skill) continue;
      const label = (this.bindLabels && this.bindLabels[k]) || k.toUpperCase();
      touch.style.setProperty('--touch-tone', skillTint(k, heroAccent));
      touch.setAttribute('aria-label', `${label} ${skill.name}`);
      touch.innerHTML = `<span class="touch-skill-art">${skillGlyphMarkup(k, heroAccent, skill.name, p.hero.id)}</span><small>${label}</small><i class="touch-cd"></i>`;
    }
    $('quick').innerHTML = '';
    this.quickEls = [];
    for (let i = 0; i < QUICK_SLOTS; i++) {
      const el = document.createElement('div');
      el.className = 'slot';
      $('quick').appendChild(el);
      this.quickEls.push(el);
    }
    $('equip').innerHTML = '';
    this.equipEls = [];
    for (let i = 0; i < EQUIP_SLOTS; i++) {
      const el = document.createElement('div');
      el.className = 'slot';
      $('equip').appendChild(el);
      this.equipEls.push(el);
    }
    // 小地图底图
    this.mapBase = document.createElement('canvas');
    this.mapBase.width = this.mapBase.height = 440;
    paintMinimapBase(this.mapBase);
    $('killfeed').innerHTML = '';
    $('announce').innerHTML = '';
    $('warn').textContent = '';
    $('toast').textContent = '';
    $('lootpopup').innerHTML = '';
    this.updateTutorial(raid, 0);
    this.toastT = 0;
    this.warnT = 0;
    this.annT = 0;
    this.vig = 0;
    this.vigPulse = 0;
    this.vigPulseT = 0;
    this.vigWhite = 0;
    this.vigDecay = 1.6;
    this.vigPeak = 0;
  }

  dismissTutorial() {
    this.tutorialRemaining = 0;
    this.tutorialHintT = 0;
    $('raidTutorial')?.classList.add('hidden');
    if (!this.profile.tutorial) {
      this.profile.tutorial = true;
      this.h.onSave?.();
    }
  }

  updateTutorial(raid, dt = 0) {
    if (raid.stats.opened > 0 && !this.profile.tutorialLoot) {
      this.profile.tutorialLoot = true;
      this.h.onSave?.();
      this.tutorialHintT = 7;
      $('raidTutorial').classList.remove('hidden');
    }
    if (raid.insideExtraction && !this.profile.tutorialExtract) {
      this.profile.tutorialExtract = true;
      this.h.onSave?.();
      this.tutorialHintT = 7;
      $('raidTutorial').classList.remove('hidden');
    }
    // 首次看到纳什男爵：说明它是什么、值不值得打。
    // 击杀播报已经有了，但玩家第一次撞见它会不知道该打还是该跑。
    if (!this.profile.tutorialBaron) {
      const p1 = raid.player;
      for (const e of raid.enemies || []) {
        if (!e.alive || !e.def || e.def.model !== 'baron') continue;
        if (Math.hypot(p1.pos.x - e.pos.x, p1.pos.z - e.pos.z) > 34) continue;
        if (!raid.isCombatVisible(e)) continue;
        this.profile.tutorialBaron = true;
        this.h.onSave?.();
        this.warn('纳什男爵：击杀可打开敌方泉水撤离路线并给全队男爵之力，但它的伤害很高，建议先升到 5 级以上');
        break;
      }
    }
    // 首次接近防御塔：一次性说明"塔会越打越痛、第 5 下压到 1 血"。
    // 这条规则很反直觉（越打越痛），不解释的话玩家会以为塔伤害出了 bug。
    if (!this.profile.tutorialTower) {
      const p0 = raid.player;
      for (const e of raid.enemies || []) {
        if (!e.alive || raid.friendlyToMe(e) || !e.def?.structure) continue;
        if (Math.hypot(p0.pos.x - e.pos.x, p0.pos.z - e.pos.z) > 22) continue;
        this.profile.tutorialTower = true;
        this.h.onSave?.();
        this.warn('防御塔会越打越痛：连续命中第 5 下后它会把你压到 1 血，打完就撤出射程');
        break;
      }
    }
    if (this.tutorialHintT > 0) {
      this.tutorialHintT = Math.max(0, this.tutorialHintT - dt);
      if (!this.tutorialHintT && !(this.tutorialRemaining > 0)) $('raidTutorial').classList.add('hidden');
    } else if (!(this.tutorialRemaining > 0)) return;
    if (this.tutorialRemaining > 0) {
      this.tutorialRemaining = Math.max(0, this.tutorialRemaining - dt);
      if (!this.tutorialRemaining) {
        $('raidTutorial').classList.add('hidden');
        if (!this.profile.tutorial) { this.profile.tutorial = true; this.h.onSave?.(); }
        return;
      }
    }
    const binds = raid.player.binds || resolveBinds(this.profile.settings?.binds);
    let text = `① 靠近容器按${keyLabel(binds.interact)}搜刮　② 瞄准敌人自动攻击；${keyLabel(binds.q)}/${keyLabel(binds.w)}/${keyLabel(binds.e)}/${keyLabel(binds.r)}施放技能，${keyLabel(binds.jump)}跳跃躲招　③ 到敌方泉水守住 6 秒撤离`;
    if (this.tutorialHintT > 0 && raid.insideExtraction) text = raid.extract
      ? `留在撤离圈内，再守住 ${Math.max(0, Math.ceil(raid.extract.dur - raid.extract.t))} 秒即可带出物资`
      : '你已进入敌方泉水撤离范围；留在圈内连续守住 6 秒';
    else if (this.tutorialHintT > 0 && raid.stats.opened > 0) text = '战利品已自动收入背包；空装备位会自动穿戴，装不下的物品仍留在容器里';
    else {
      const p = raid.player;
      let nearby = false;
      for (const c of raid.containers || []) {
        if (c.opened) continue;
        if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) <= 10) { nearby = true; break; }
      }
      if (nearby) text = '附近有可搜刮容器：靠近后按空格开始搜索';
    }
    $('raidTutorialText').textContent = text;
  }

  endHud() {
    this.el.hud.classList.remove('sideview');
    this.el.hud.classList.add('hidden');
    this.el.overlay.innerHTML = '';
    this.hideTip();
    this.augmentDrafts.length = 0;
    this.augmentDraftActive = false;
    this.augmentInputLockUntil = 0;
    this.panelOpen = false;
    this.augmentPendingButton?.remove();
    this.augmentPendingButton = null;
    this.el.modal.classList.add('hidden');
    this.raid = null;
  }

  toast(msg) {
    $('toast').textContent = msg;
    this.toastT = 2.2;
  }

  warn(msg) {
    $('warn').textContent = '⚠ ' + msg;
    this.warnT = 2.6;
  }

  // 读条被中断：进度条闪红并在 220ms 内缩回 0。
  // 只做「静默消失」的话，玩家分不清是读完了还是被打断了。
  readCancel() {
    const bar = $('prompt');
    const fill = $('promptBar') && $('promptBar').querySelector('i');
    if (!bar) return;
    bar.classList.remove('cancelled');
    void bar.offsetWidth;
    bar.classList.add('cancelled');
    clearTimeout(this.readCancelTimer);
    this.readCancelTimer = setTimeout(() => {
      bar.classList.remove('cancelled');
      if (fill) fill.style.width = '0%';
    }, 260);
  }

  // 播报排队：同一时刻只允许一条 announce 占据屏幕中央。
  // 之前「升级 / 兵线出发 / 塔伤害递增 / 引导提示」会同时叠成 5 行中外文字，
  // 把准星和敌人血条全压住。这里后来的短播报降级为 toast，重要的排队。
  // 播报严格队列：同一时刻只有一条占据屏幕中央。
  // 之前只做了「400ms 内降级 toast」，连续升级 + 兵线 + 塔警告仍会连闪；
  // 现在按优先级入队，低优先级进队时长也会缩短（避免积压成一条长广告）。
  announce(title, sub, cls = '', opts = {}) {
    const a = $('announce');
    const pri = opts.priority != null ? opts.priority : (ANNOUNCE_PRIORITY[cls] || 40);
    this.annQueue = this.annQueue || [];

    // 正在播放且新消息更重要 → 让位给新的
    const playing = this.annT > 0 && a.innerHTML;
    if (playing && pri < (this.annPlayingPri || 0)) {
      // 优先级更低：进队等候，不抢中央
      if (this.annQueue.length < 3) this.annQueue.push({ title, sub, cls, pri, duration: opts.duration });
      return;
    }
    if (playing && pri >= (this.annPlayingPri || 0)) {
      // 同级或更高：丢弃当前这条（它已经被看到至少一帧），直接播新的
      a.innerHTML = '';
    }
    this.playAnnounce({ title, sub, cls, pri, duration: opts.duration });
  }

  playAnnounce({ title, sub, cls, pri, duration }) {
    const a = $('announce');
    a.innerHTML = `<div class="an ${cls}"><h2>${title}</h2><p>${sub || ''}</p></div>`;
    this.annPlayingPri = pri;
    // 队列里还有东西时缩短单条时长，避免玩家等一串广告
    const base = duration || 1.6;
    this.annT = (this.annQueue && this.annQueue.length) ? Math.min(base, 1.15) : base;
    // 新条目从头计时：不重置的话 updateHud 会接着上一帧的剩余时间继续减，新消息可能只闪一帧
    this.annFresh = true;
  }

  // 播报播完时由 updateHud 调用，取出队列里的下一条
  pumpAnnounce() {
    if (this.annT > 0) return;
    if (!this.annQueue || !this.annQueue.length) { this.annPlayingPri = 0; return; }
    // 队列按优先级降序取，同级保持先来先播
    this.annQueue.sort((x, y) => y.pri - x.pri);
    const next = this.annQueue.shift();
    this.playAnnounce(next);
  }

  // 技能被拒绝的统一反馈：格子抖动 + 拒绝音 + 可选的一句原因。
  // key: 'q'|'w'|'e'|'r'|'d'|'f'，reason: 'cd'|'mana'|'level'|'silence'|'stun'|'channel'|'target'
  denySkill(key, reason = 'cd', extra = '') {
    const itemIdx = typeof key === 'string' && key.startsWith('item') ? Number(key.slice(4)) : -1;
    if (itemIdx >= 0) {
      // 道具槽：抖动对应格子，并把格子编号写进提示
      const slot = this.quickEls && this.quickEls[itemIdx];
      if (slot) {
        slot.classList.remove('denied');
        void slot.offsetWidth;
        slot.classList.add('denied');
        setTimeout(() => slot.classList.remove('denied'), 260);
      }
      sfx.deny();
      $('toast').textContent = extra || `快捷栏 ${itemIdx + 1} 为空`;
      this.toastT = 1.2;
      return false;
    }
    const el = this.skillEls && this.skillEls[key];
    if (el && el.el) {
      el.el.classList.remove('denied');
      // 强制回流，保证连续按下也能重放动画
      void el.el.offsetWidth;
      el.el.classList.add('denied');
      clearTimeout(el.denyTimer);
      el.denyTimer = setTimeout(() => el.el.classList.remove('denied'), 260);
    }
    if (key === 'd' || key === 'f') {
      const btn = document.querySelector(`[data-summoner-slot="${key === 'd' ? 'summoner1' : 'summoner2'}"]`);
      if (btn) { btn.classList.remove('denied'); void btn.offsetWidth; btn.classList.add('denied'); setTimeout(() => btn.classList.remove('denied'), 260); }
    }
    if (reason === 'mana') {
      const mp = document.querySelector('.bar.mp');
      if (mp) { mp.classList.remove('denied'); void mp.offsetWidth; mp.classList.add('denied'); setTimeout(() => mp.classList.remove('denied'), 500); }
    }
    sfx.deny();
    const TEXT = {
      cd: extra ? `冷却中（${extra}）` : '冷却中',
      mana: '法力不足',
      level: '终极技能需要 6 级',
      silence: '被沉默，无法施放技能',
      stun: '受控中，无法施放技能',
      channel: '正在引导，无法施放技能',
      target: extra || '没有合法目标',
    };
    const msg = TEXT[reason] || '';
    if (msg) {
      // 冷却中的提示更短，避免高攻速连按时刷屏
      $('toast').textContent = msg;
      this.toastT = reason === 'cd' ? 0.9 : 1.6;
    }
    return false;
  }

  ultimateFlash(heroId) {
    const layer = $('ultFlash');
    if (!layer) return;
    const hero = CHAMPIONS[heroId] || CHAMPIONS.ezreal;
    layer.style.setProperty('--ult-color', `#${(hero.accent || hero.color || 0x9deaff).toString(16).padStart(6, '0')}`);
    $('ultHeroName').textContent = hero.name;
    layer.classList.remove('on');
    void layer.offsetWidth;
    layer.classList.add('on');
    clearTimeout(this._ultFlashT);
    this._ultFlashT = setTimeout(() => layer.classList.remove('on'), 1050);
  }

  killFeed(msg, cls = '') {
    const k = $('killfeed');
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = msg;
    k.appendChild(d);
    // 5 → 3 条：右侧同时堆 5 条战报会挤到小地图上方，3 条足够看清最近发生了什么
    while (k.children.length > 3) k.removeChild(k.firstChild);
    // 4 秒淡出（原 6 秒太久，团战后半屏还挂着旧战报）
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 320); }, 4000);
  }

  // 受击红屏：强度按"本次伤害占最大生命的比例"分档，比例越大越红越厚，
  // 并额外播一次冲击脉冲（边缘快速扩张 + 轻微闪白），让挨打有明确的触感。
  hurtFlash(dmg, maxHp) {
    const ratio = Math.max(0, dmg) / Math.max(1, maxHp);
    // 基础 0.08（任何伤害都看得见），比例越高越强，上限 1
    const intensity = Math.min(1, 0.08 + ratio * 3.2);
    this.vig = Math.min(1, Math.max(this.vig, intensity));
    this.vigPeak = Math.max(this.vigPeak || 0, intensity);
    // 冲击脉冲：0.28 秒内从 1 衰减到 0，驱动边框扩张
    this.vigPulse = 1;
    this.vigPulseT = 0;
    // 大伤害额外一次屏幕闪白（很轻，避免刺眼）
    if (ratio >= 0.15) this.vigWhite = Math.min(0.34, ratio * 1.1);
    // 伤害越重，红屏停留越久
    this.vigDecay = 0.9 + ratio * 4.5;
    this.lastHurtAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  }

  // 受击红屏渲染：每帧调用（不受 HUD 50ms 节流限制），保证打击感即时。
  // 三个叠加层：① 冲击脉冲（边缘快速扩张）② 持续伤害红晕 ③ 大伤害闪白
  updateHurtOverlay() {
    const el = $('hurtOverlay');
    if (!el) return;
    const pulse = this.vigPulse || 0;
    const vig = this.vig || 0;
    const white = this.vigWhite || 0;
    if (pulse <= 0.001 && vig <= 0.005 && white <= 0.005) {
      if (el.dataset.on === '1') {
        el.dataset.on = '0';
        el.style.opacity = '0';
      }
      return;
    }
    el.dataset.on = '1';
    // 脉冲让边缘更薄更亮地往外扩，持续伤害则是厚实红晕
    const spread = 40 + pulse * 70;
    const blur = 90 + pulse * 90;
    const a1 = Math.min(0.92, vig * 0.78);
    const a2 = Math.min(0.55, pulse * 0.5 + vig * 0.22);
    const wA = Math.min(0.4, white * 0.42);
    el.style.opacity = '1';
    el.style.boxShadow = `inset 0 0 ${blur.toFixed(0)}px ${spread.toFixed(0)}px rgba(255,26,36,${a1.toFixed(3)}), inset 0 0 ${(blur * 2.2).toFixed(0)}px ${(spread * 0.35).toFixed(0)}px rgba(160,0,12,${a2.toFixed(3)})`;
    el.style.background = wA > 0.004 ? `rgba(255,214,214,${wA.toFixed(3)})` : 'transparent';
  }

  // 暴击屏幕反馈：准星处一圈金色爆闪 + 短促放大，和普通命中的小刻痕区分
  critFlash() {
    const el = $('critFlash');
    if (!el) return;
    el.classList.remove('on');
    // 强制重排以重启动画
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(this._critT);
    this._critT = setTimeout(() => el.classList.remove('on'), 380);
  }

  hitMarker() {
    const h = document.querySelector('#crosshair .hit');
    if (!h) return;
    h.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => h.classList.remove('on')));
  }

  // 开箱弹窗：逐个揭晓。每件道具先显示"?"占位骨架，按 revealDelay 依次点亮，
  // 品质越高等得越久（白 0.5s → 大红 3s+），把最好的留到最后制造期待感。
  lootPopup(name, items, gold, opts = {}) {
    const box = $('lootpopup');
    const d = document.createElement('div');
    d.className = 'lp';
    const revealDelay = opts.revealDelay || (() => 0.5);
    const onReveal = opts.onReveal || (() => {});
    const onDone = opts.onDone || (() => {});
    const headNote = opts.headNote || `+${gold} 金币`;
    let head = `<h4>${name} · ${headNote}<small class="lp-count">0/${items.length}</small></h4>`;
    // 先全部渲染成未揭晓状态：真实内容放进 .loot-reveal 且初始隐藏，
    // 行内先显示"?"与占位条，揭晓时才把真实内容放出（不能只靠 visibility，否则文字仍可读）。
    const rowsHtml = items.map((it, i) => {
      const def = ITEMS[it.id];
      const delay = revealDelay(it.id);
      return `<div class="row reveal r-${def.rarity}" data-i="${i}" data-delay="${delay}">
        <span class="loot-art loot-unknown">?</span>
        <span class="loot-name loot-unknown">??? · 待揭晓</span>
        <span class="loot-reveal">
          <span class="loot-art-real" style="--rarity-color:${RARITY[def.rarity].color}">${itemArtMarkup(def)}</span>
          <span class="loot-name-real" style="color:${RARITY[def.rarity].color}">${def.name}${it.qty > 1 ? ' ×' + it.qty : ''}</span>
          <small>${RARITY[def.rarity].name} · ${it.qty > 1 ? `单价 ${fmtGold(def.price)} · 合计 ${fmtGold(def.price * it.qty)}` : `${fmtGold(def.price)} 金币`} · ${def.size.w}×${def.size.h} 格</small>
        </span>
        <span class="loot-bar"><i style="width:0%"></i></span>
      </div>`;
    }).join('');
    d.innerHTML = head + rowsHtml;
    box.appendChild(d);
    while (box.children.length > 3) box.removeChild(box.firstChild);

    const rows = [...d.querySelectorAll('.row.reveal')];
    const counter = d.querySelector('.lp-count');
    let shown = 0;
    let totalWait = 0;
    const timers = [];
    rows.forEach((row, i) => {
      const delay = Number(row.dataset.delay) * 1000;
      const bar = row.querySelector('.loot-bar i');
      // 进度条：从上一件揭晓后开始走，直观体现"还要等多久"
      timers.push(setTimeout(() => {
        row.classList.add('pending');
        bar.style.transitionDuration = `${delay}ms`;
        requestAnimationFrame(() => { bar.style.width = '100%'; });
      }, Math.max(0, totalWait - 60)));
      totalWait += delay;
      timers.push(setTimeout(() => {
        row.classList.remove('pending');
        row.classList.add('revealed');
        // 揭晓：移除占位、放出真实内容
        row.querySelectorAll('.loot-unknown').forEach((el) => el.remove());
        const real = row.querySelector('.loot-reveal');
        if (real) real.classList.add('shown');
        bar.style.width = '100%';
        shown++;
        if (counter) counter.textContent = `${shown}/${rows.length}`;
        onReveal(items[i], i);
        if (shown === rows.length) {
          row.classList.add('last');
          onDone();
        }
      }, totalWait));
    });
    // 全部揭晓后再停留 2.6 秒（大红多留 1 秒），然后淡出
    const holdMs = 2600 + (rows.length ? Number(rows[rows.length - 1].dataset.delay) * 300 : 0);
    const removeAt = setTimeout(() => {
      d.classList.add('fade-out');
      setTimeout(() => d.remove(), 320);
    }, totalWait + holdMs);
    timers.push(removeAt);
    d._timers = timers;
  }

  // 倒地 / 救援面板
  updateDownHud(raid) {
    const bar = $('downedBar');
    const rescue = $('rescueBar');
    if (!bar || !rescue) return;
    const st = raid.down ? raid.down.status() : null;
    if (st) {
      bar.classList.remove('hidden');
      bar.classList.toggle('self', !!st.self);
      $('downedTimer').textContent = st.timer.toFixed(1);
      $('downedProgress').style.width = `${Math.round(st.progress * 100)}%`;
      const titleEl = $('downedTitle');
      if (titleEl) titleEl.textContent = st.self ? '你已倒地 · 可自我急救' : '你已倒地';
      const noteEl = $('downedSubNote');
      if (noteEl) noteEl.textContent = st.self ? '自我急救中' : '等待队友救援';
      if (st.self) {
        const kb = (raid.player && raid.player.binds) || null;
        const key = kb && kb.interact ? kb.interact : 'Space';
        const kname = key === 'Space' ? '空格' : key.replace(/^Key/, '');
        $('downedHint').textContent = st.pressing
          ? '正在自我急救… 坚持住'
          : `按住 ${kname} 键自我急救（${st.progress > 0 ? '已中断，需重新按住' : '5 秒'}）`;
      } else {
        $('downedHint').textContent = st.inRange
          ? (st.rescuerName ? `${st.rescuerName} 正在救你…` : '队友已靠近，按住交互键救起你')
          : '队友靠近并按住交互键即可救起你';
      }
    } else {
      bar.classList.add('hidden');
      bar.classList.remove('self');
    }
    // 作为救援方
    const target = raid.rescueTarget;
    if (target && !raid.player.downed && !raid.player.dead) {
      rescue.classList.remove('hidden');
      $('rescueName').textContent = target.name || '队友';
      const prog = Math.min(1, (raid.rescueProgress || 0) / 3);
      $('rescueProgress').style.width = `${Math.round(prog * 100)}%`;
    } else {
      rescue.classList.add('hidden');
    }
  }

  // ---------- 左上角目标信息面板 ----------
  // 用户要求：攻击别人时，对方血量显示在左上角，并告知当前 debuff/buff；
  // 对方是玩家时还要给出面板数值和装备。这里在每次 HUD 刷新时同步一次。
  updateTargetPanel(raid, dt) {
    const panel = $('targetPanel');
    if (!panel) return;
    const src = raid.aggroTarget;
    const tgt = src && src.alive !== false && !src.dead && !src.removed ? src : null;
    if (!tgt) {
      this.tpHideAt -= dt;
      if (this.tpHideAt <= 0) panel.classList.add('hidden');
      this.tpTarget = null;
      return;
    }
    this.tpHideAt = 4; // 停手后保留 4 秒，方便回看
    panel.classList.remove('hidden');
    const isPlayer = tgt === raid.player || tgt.isRemotePlayer;
    const isBoss = !!(tgt.def?.boss || tgt.def?.elite);
    const isMob = !isPlayer && !isBoss;
    // 自己 / 队友 = ally（绿），其他玩家 = foe（红），野怪 mob，精英 boss
    // 阵营判定必须结合模式：pvp 里远端玩家是「敌人」，不是「队友」。
    // 之前只看 tgt.team === 'remote' → 2v2 打对手时左上角显示「队友 / 绿血条」，
    // 而同一屏右下队伍面板却是红色，两套颜色互相打脸。
    const remoteIsFoe = tgt.isRemotePlayer && raid.isEnemyPlayer ? raid.isEnemyPlayer(tgt) : (raid.mode === 'pvp' && tgt.isRemotePlayer);
    const isAlly = tgt === raid.player || (tgt.isRemotePlayer && !remoteIsFoe);
    panel.className = !isPlayer ? (isBoss ? 'boss' : 'mob') : (isAlly ? 'ally' : 'foe');
    const maxHp = Math.max(1, tgt.maxHp || 1);
    const hpPct = Math.max(0, Math.min(100, ((tgt.hp || 0) / maxHp) * 100));
    $('tpName').textContent = tgt.name || tgt.def?.name || '目标';
    $('tpLevel').textContent = isPlayer && tgt.level ? `Lv.${tgt.level}` : '';
    $('tpType').textContent = isPlayer ? (tgt === raid.player ? '自己' : remoteIsFoe ? '敌人' : '队友') : isBoss ? '精英' : tgt.def?.structure ? '建筑' : '野怪';
    $('tpFill').style.width = hpPct + '%';
    const shieldPct = tgt.shield > 0 ? Math.min(100, (tgt.shield / maxHp) * 100) : 0;
    $('tpShield').style.width = shieldPct + '%';
    $('tpHpText').textContent = `${Math.max(0, Math.ceil(tgt.hp || 0))} / ${Math.round(maxHp)}`;
    // buff / debuff
    const buffs = [];
    const push = (label, cls) => { if (label) buffs.push(`<span class="${cls || ''}">${label}</span>`); };
    if (tgt.downed) push('倒地', 'cc');
    if (tgt.stun > 0) push(`眩晕 ${tgt.stun.toFixed(1)}s`, 'cc');
    if (tgt.root > 0) push(`禁锢 ${tgt.root.toFixed(1)}s`, 'cc');
    if (tgt.silence > 0) push(`沉默 ${tgt.silence.toFixed(1)}s`, 'cc');
    if (tgt.blind > 0) push(`致盲 ${tgt.blind.toFixed(1)}s`, 'cc');
    const slows = Array.isArray(tgt.slows) ? tgt.slows : [];
    if (slows.length) push(`减速 ${Math.round((tgt.slowAmount || slows[0].amt || 0) * 100)}%`, 'debuff');
    const dots = Array.isArray(tgt.dots) ? tgt.dots : [];
    if (dots.length) push(`持续伤害 ×${dots.length}`, 'debuff');
    if (tgt.mark) push('标记', 'debuff');
    const tBuffs = Array.isArray(tgt.buffs) ? tgt.buffs : [];
    for (const b of tBuffs.slice(0, 4)) push(`${BUFF_NAMES[b.id] || b.id}${b.t > 0 ? ' ' + Math.ceil(b.t) + 's' : ''}`, '');
    if (tgt.hasBuff && tgt.hasBuff('garenQ')) push('致命打击', '');
    $('tpBuffs').innerHTML = buffs.join('');
    // 玩家：面板数值 + 装备
    const statsBox = $('tpStats'), gearBox = $('tpGear');
    if (isPlayer) {
      const st = tgt.stats || {};
      const rows = [
        ['攻击', Math.round(st.ad || 0)], ['法术', Math.round(st.ap || 0)],
        ['护甲', Math.round(st.armor || 0)], ['魔抗', Math.round(st.mr || 0)],
        ['攻速', (st.as || 0).toFixed(2)], ['暴击', Math.round(st.crit || 0) + '%'],
      ];
      statsBox.innerHTML = rows.map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('');
      const eq = (tgt.equip || []).filter(Boolean);
      gearBox.innerHTML = eq.length
        ? eq.map((id) => {
            const it = ITEMS[id];
            if (!it) return '';
            const q = RARITY[it.rarity] ? RARITY[it.rarity].order : 0;
            return `<i class="q${Math.min(4, q)}" title="${it.name}">${itemArtMarkup(it)}</i>`;
          }).join('')
        : '<i class="q0" title="未装备">—</i>';
    } else {
      statsBox.innerHTML = '';
      gearBox.innerHTML = '';
    }
  }

  updateHud(raid, dt) {    // 定时消失的元素
    this.updateTutorial(raid, dt);
    const queuedAugment = this.augmentDrafts[0];
    if (queuedAugment && !this.augmentDraftActive && raid.state === 'playing') {
      const now = performance.now();
      const safe = (raid.player.combatT ?? 99) > 3.5 && (!queuedAugment.deferred || now >= queuedAugment.reopenAt);
      const waited = (now - queuedAugment.queuedAt) / 1000 >= 8;
      if (safe || (!queuedAugment.deferred && waited)) this.presentAugmentDraft();
    }
    this.syncAugmentPendingButton();
    // 底部 HUD（约 624×105，占屏宽 58%）在非战斗时淡出到 0.42，
    // 把下半屏让给地形与搜刮视野；一交战立刻恢复。用 CSS 过渡而不是逐帧改透明度，
    // 避免每帧写样式。
    const bottom = $('bottom');
    if (bottom && !this.bottomIdle) {
      const idle = (raid.player.combatT ?? 99) > 3.5;
      if (idle !== bottom.classList.contains('idle')) bottom.classList.toggle('idle', idle);
    }
    // Keep the desktop minimap readable while exploring, then make room for
    // the fight view shortly after the player enters combat.
    const minimapWrap = $('minimapWrap');
    if (minimapWrap) {
      const compact = (raid.player.combatT ?? 99) < 2.2;
      if (compact !== minimapWrap.classList.contains('combat')) minimapWrap.classList.toggle('combat', compact);
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) $('toast').textContent = '';
    }
    if (this.warnT > 0) {
      this.warnT -= dt;
      if (this.warnT <= 0) $('warn').textContent = '';
    }
    if (this.annT > 0) {
      if (this.annFresh) {
        // 本帧刚从队列取出新条目：只标记为已开始，不再额外扣时间
        this.annFresh = false;
      } else {
        this.annT -= dt;
      }
      if (this.annT <= 0) {
        $('announce').innerHTML = '';
        // 当前这条播完，立刻取队列里的下一条（严格队列：永不重叠）
        this.pumpAnnounce();
      }
    }
    if (this.vig > 0) {
      this.vig = Math.max(0, this.vig - dt * (this.vigDecay || 1.6));
    }
    if (this.vigPulse > 0) {
      this.vigPulseT = (this.vigPulseT || 0) + dt;
      this.vigPulse = Math.max(0, 1 - this.vigPulseT / 0.3);
    }
    if (this.vigWhite > 0) this.vigWhite = Math.max(0, this.vigWhite - dt * 1.5);
    this.hudT -= dt;
    this.mapT -= dt;
    if (this.hudT > 0) return;
    this.hudT = 0.05;
    const p = raid.player;
    this.updateDownHud(raid);
    this.updateTargetPanel(raid, dt);
    // 顶部
    const tl = raid.timeLeft;
    const tm = $('timer');
    tm.textContent = fmtTime(tl);
    tm.classList.toggle('urgent', tl < 120);
    const earlyPvpLock = raid.mode === 'duo' ? 90 : 120;
    let obj = tl > RAID_TIME - earlyPvpLock
      ? '前期发育 · 搜集装备与补给，清理野怪并选择安全路线'
      : tl > 120
        ? '中期搜撤 · 继续发育，按装备和视野选择交战或绕行'
        : '最后两分钟 · 前往敌方泉水完成撤离';
    if (raid.extract) {
      const left = Math.max(0, Math.ceil(raid.extract.dur - raid.extract.t));
      obj = `正在从「${raid.extract.ex.name}」撤离 · 守住 ${left} 秒`;
    } else if (raid.state === 'dead') obj = '你已阵亡';
    else if (tl < 120) obj = '时间不多了，立即前往敌方泉水！';
    $('objective').textContent = obj;
    $('raidGold').textContent = fmtGold(p.raidGold);
    $('bagCount').textContent = `${backpackCellsUsed(p.backpack)}/${BACKPACK_SIZE}`;
    $('killCount').textContent = raid.stats.kills;
    // 血条
    const hp = Math.max(0, p.hp);
    $('hpFill').style.width = (hp / p.maxHp) * 100 + '%';
    $('shieldFill').style.width = Math.min(100, (p.shield / p.maxHp) * 100) + '%';
    $('hpText').textContent = `${Math.ceil(hp)} / ${p.maxHp}` + (p.shield > 0 ? ` (+${Math.round(p.shield)})` : '');
    if (p.maxMp > 0) {
      $('mpFill').style.width = (p.mp / p.maxMp) * 100 + '%';
      $('mpText').textContent = `${Math.floor(p.mp)} / ${p.maxMp}`;
    } else {
      $('mpFill').style.width = '100%';
      $('mpFill').style.background = '#3a4763';
      $('mpText').textContent = '无消耗';
    }
    $('xpFill').style.width = p.level >= 18 ? '100%' : (p.xp / (180 + p.level * 90)) * 100 + '%';
    $('levelBadge').textContent = p.level;
    const low = hp / p.maxHp < 0.3 && !p.dead;
    $('vignette').classList.toggle('low', low);
    // 技能
    for (const k of ['q', 'w', 'e', 'r', 'd', 'f']) {
      const s = this.skillEls[k];
      const cd = p.cd[k], max = p.cdMax[k] || 1;
      const locked = k === 'r' && p.level < 6;
      s.el.classList.toggle('locked', locked);
      const sk = p.hero.skills[k];
      s.el.classList.toggle('nomana', !!sk && p.mp < sk.cost);
      if (cd > 0) {
        s.mask.style.height = Math.min(100, (cd / max) * 100) + '%';
        s.text.textContent = cd >= 10 ? Math.ceil(cd) : cd.toFixed(1);
      } else {
        s.mask.style.height = '0%';
        s.text.textContent = locked ? '6' : '';
      }
      const touch = document.querySelector(`.skill-touch[data-skill-slot="${k}"]`);
      if (touch) {
        touch.classList.toggle('cooldown', cd > 0);
        touch.classList.toggle('locked', locked);
        touch.classList.toggle('nomana', !!sk && p.mp < sk.cost);
        const text = touch.querySelector('.touch-cd');
        if (text) text.textContent = cd > 0 ? (cd >= 10 ? Math.ceil(cd) : cd.toFixed(1)) : locked ? '6' : '';
      }
    }
    // 快捷栏 / 装备
    for (let i = 0; i < QUICK_SLOTS; i++) {
      const q = p.quick[i];
      const el = this.quickEls[i];
      const sig = q ? q.id + ':' + q.qty : '';
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.innerHTML = q ? `<span class="key">${i + 1}</span>${itemArtMarkup(ITEMS[q.id])}${q.qty > 1 ? `<span class="qty">${q.qty}</span>` : ''}` : `<span class="key">${i + 1}</span>`;
      }
    }
    for (let i = 0; i < EQUIP_SLOTS; i++) {
      const id = p.equip[i];
      const el = this.equipEls[i];
      if (el.dataset.sig !== (id || '')) {
        el.dataset.sig = id || '';
        el.innerHTML = id ? itemArtMarkup(ITEMS[id]) : '';
        el.style.borderColor = id ? RARITY[ITEMS[id].rarity].color : '';
      }
    }
    // Buff
    const bf = $('buffs');
    let bh = '';
    for (const b of p.buffs) {
      const nm = BUFF_NAMES[b.id] || b.id;
      const extra = b.id === 'conqueror' || b.id === 'ezPassive' ? ` ×${b.data || 0}` : '';
      bh += `<div class="bf">${nm}${extra}<i>${Math.ceil(b.t)}s</i></div>`;
    }
    if (p.lootLuckContainers > 0) bh += `<div class="bf">海克斯寻宝祈运<i>${p.lootLuckContainers} 个容器</i></div>`;
    if (p.augments.includes('hotzone_contract')) bh += `<div class="bf">高危补给契约<i>${3 - (p.augmentHotzoneContainers % 3)} 箱触发</i></div>`;
    if (p.augments.includes('hybrid_catalyst')) {
      const next = p.augmentHybridSkillUntil > raid.time ? '下一技能强化' : p.augmentHybridBasicUntil > raid.time ? '下一普攻强化' : '等待交替命中';
      bh += `<div class="bf">相位连携<i>${next}</i></div>`;
    }
    if (p.augments.includes('oracle_eye')) bh += `<div class="bf">先知之眼 · Y<i>${p.oracleEyeCd > 0 ? `${Math.ceil(p.oracleEyeCd)}s` : '就绪'}</i></div>`;
    if (p.augments.includes('double_jump_pulse')) bh += `<div class="bf">跃迁震荡 · V<i>${p.augmentDoubleJumpCd > 0 ? `${Math.ceil(p.augmentDoubleJumpCd)}s` : '就绪'}</i></div>`;
    if (p.augments.includes('adrenal_drive')) bh += `<div class="bf">开箱过载<i>${p.augmentCrateStrikeT > 0 ? `${Math.ceil(p.augmentCrateStrikeT)}s 待触发` : '待搜刮'}</i></div>`;
    if (p.augments.includes('field_triage')) bh += `<div class="bf">战地纳米医疗<i>${p.augmentFieldTriageCd > 0 ? `${Math.ceil(p.augmentFieldTriageCd)}s` : '可触发'}</i></div>`;
    if (p.augments.includes('mana_cell')) bh += `<div class="bf">法力回响<i>${p.augmentManaCellCd > 0 ? `${Math.ceil(p.augmentManaCellCd)}s` : '可触发'}</i></div>`;
    if (p.augments.includes('targeting_array')) {
      const stacks = Math.max(0, ...[...(p.augmentTargetHitsByEnemy?.values?.() || [])].map((entry) => entry.hits || 0));
      bh += `<div class="bf">标记寻机<i>${stacks}/3</i></div>`;
    }
    if (p.augments.includes('vector_thrusters')) {
      const status = p.augmentVectorThrustersT > 0 ? `加速 ${p.augmentVectorThrustersT.toFixed(1)}s` : p.augmentVectorThrustersCd > 0 ? `${Math.ceil(p.augmentVectorThrustersCd)}s` : '可触发';
      bh += `<div class="bf">矢量推进<i>${status}</i></div>`;
    }
    if (p.augments.includes('arsenal_overdrive')) bh += `<div class="bf">浮游军械<i>${(p.augmentArsenalStacks||0)%4}/4</i></div>`;
    if (p.augments.includes('overclock_array')) bh += `<div class="bf">折跃弹幕<i>${(p.augmentOverclockStacks||0)%5}/5</i></div>`;
    if (p.augments.includes('armor_piercer')) bh += `<div class="bf">穿甲钻头<i>${(p.augmentPiercerStacks||0)%3}/3</i></div>`;
    if (p.augments.includes('hunter_protocol')) bh += `<div class="bf">猎场猎爪<i>${(p.augmentHunterStacks||0)%3}/3</i></div>`;
    if (p.augments.includes('redline_overclock')) bh += `<div class="bf">红线蓄能<i>${(p.augmentRedlineStacks||0)%5}/5</i></div>`;
    if (p.augments.includes('chrono_lattice')) bh += `<div class="bf">时序晶格<i>${(p.augmentChronoStacks||0)%3}/3</i></div>`;
    if (p.augments.includes('ability_resonance')) bh += `<div class="bf">施法残响<i>${(p.augmentSpellEchoStacks||0)%3}/3</i></div>`;
    if (p.augments.includes('singularity_cannon')) bh += `<div class="bf">奇点炮芯<i>${(p.augmentSingularityReadyAt||0)>raid.time?`${Math.ceil(p.augmentSingularityReadyAt-raid.time)}s`:'就绪'}</i></div>`;
    if (p.augments.includes('bloodline_circuit')) bh += `<div class="bf">噬生甲壳<i>${p.augmentBloodlineStacks||0}/8</i></div>`;
    if (p.stun > 0) bh += `<div class="bf debuff">眩晕<i>${p.stun.toFixed(1)}s</i></div>`;
    if (p.root > 0) bh += `<div class="bf debuff">禁锢<i>${p.root.toFixed(1)}s</i></div>`;
    if (p.silence > 0) bh += `<div class="bf debuff">沉默<i>${p.silence.toFixed(1)}s</i></div>`;
    if (p.blind > 0) bh += `<div class="bf debuff">致盲<i>${p.blind.toFixed(1)}s</i></div>`;
    if (p.slowAmount > 0) bh += `<div class="bf debuff">减速<i>-${Math.round(p.slowAmount * 100)}%</i></div>`;
    if (p.dots.length) bh += `<div class="bf debuff">持续伤害<i>${p.dots[0].t.toFixed(1)}s</i></div>`;
    if (p.invuln > 0) bh += `<div class="bf">无敌<i>${p.invuln.toFixed(1)}s</i></div>`;
    if (p.rs.dragon > 0) bh += `<div class="bf">龙魂 ×${p.rs.dragon}</div>`;
    if (bh !== this.lastBh) {
      this.lastBh = bh;
      bf.innerHTML = bh;
    }
    // 交互提示
    let text = '', prog = null;
    if (raid.state === 'playing') {
      if (raid.search) {
        text = `正在搜刮 ${raid.search.c.name}…`;
        prog = raid.search.t / raid.search.dur;
      } else if (raid.extract) {
        const left = Math.max(0, Math.ceil(raid.extract.dur - raid.extract.t));
        text = `撤离争夺：守住 ${left} 秒`;
        prog = raid.extract.t / raid.extract.dur;
      } else {
        const c = raid.nearestContainer();
        if (c) {
          if (c.locked === 'baron' && !raid.flags.baron) text = `${c.name}（需要先击杀纳什男爵）`;
          else if (c.opened) text = `<kbd>空格</kbd> 取出 ${c.name} 中剩余的物品`;
          else text = `<kbd>空格</kbd> 搜刮 ${c.name}`;
        } else if (raid.insideExtraction) {
          const st = raid.extractionStatus(raid.insideExtraction);
          text = `${raid.insideExtraction.name}：${st.ok ? '撤离点就绪，停留即可撤离' : st.reason}`;
        } else if (p.channel) {
          text = p.channel.recall ? '正在回城…' : '正在引导技能…';
          prog = p.channel.t / p.channel.dur;
        }
      }
    }
    const pt = $('promptText');
    if (this.lastPrompt !== text) {
      this.lastPrompt = text;
      pt.innerHTML = text;
      pt.style.display = text ? '' : 'none';
    }
    const pb = $('promptBar');
    if (prog != null) {
      pb.style.display = 'block';
      pb.firstElementChild.style.width = Math.min(100, prog * 100) + '%';
    } else pb.style.display = 'none';
    $('stealthTip').style.display = p.stealthed ? 'block' : 'none';
    // 撤离点列表
    let eh = '';
    for (const ex of raid.extractions) {
      const st = raid.extractionStatus(ex);
      const d = Math.round(dist2(p.pos.x, p.pos.z, ex.x, ex.z));
      eh += `<div class="ex ${st.ok ? 'ok' : 'no'}"><span>${st.ok ? '✔' : '✘'} ${ex.name}</span><i>${d}m</i></div>`;
    }
    if (eh !== this.lastEh) {
      this.lastEh = eh;
      $('extractList').innerHTML = eh;
    }
    // 队友 / 对手
    const tb = $('teamBox');
    if (tb) {
      if (raid.net && raid.remotes.size) {
        let th = '';
        for (const r of raid.remotes.values()) {
          const pct = Math.max(0, Math.round((r.hp / r.maxHp) * 100));
          const foe = raid.isEnemyPlayer ? raid.isEnemyPlayer(r) : raid.mode === 'pvp';
          th += `<div class="tm ${r.dead ? 'dead' : ''} ${foe ? 'foe' : ''}"><span>${r.name}${r.extracted ? ' ✔' : ''}</span><i><b style="width:${pct}%"></b></i></div>`;
        }
        if (th !== this.lastTh) {
          this.lastTh = th;
          tb.innerHTML = th;
        }
        tb.style.display = '';
      } else tb.style.display = 'none';
    }
    if (this.mapT <= 0) {
      this.mapT = 0.1;
      this.drawMap($('minimap'), raid, 220, false);
      if (!$('bigmap').classList.contains('hidden')) this.drawMap($('bigmapCanvas'), raid, 720, true);
    }
  }

  drawMap(cv, raid, size, big) {
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mapBase, 0, 0, size, size);
    const s = size / (HALF * 2);
    const X = (x) => (x + HALF) * s;
    const p = raid.player;
    const r = (v) => Math.max(1.5, v * (size / 220));
    // MOBA战争迷雾：未探索区域近乎全黑，探索过但当前无视野的区域压暗。
    if (raid.globalRevealT <= 0) {
      const cell = size / N;
      for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
        const i = z * N + x;
        if (raid.visionVisible[i]) continue;
        // 大地图只把未探索区域"压暗"而不是全黑：保留地形轮廓供玩家规划路线，
        // 但不显示敌人/容器（那部分由各自的可见性判断控制）。
        // 已探索但当前无视野：压得更暗（0.58 -> 0.78），否则水面/基地这类很亮的地块
        // 透过迷雾仍然清晰可见，看上去像"这片没被遮住"。
        ctx.fillStyle = raid.visionExplored[i] ? 'rgba(3,7,13,.78)' : (big ? 'rgba(2,4,8,.80)' : 'rgba(2,4,8,.95)');
        ctx.fillRect(x * cell, z * cell, cell + 0.25, cell + 0.25);
      }
      // 迷雾层画完必须复位：上一帧残留的 globalAlpha（比如 0.45）会让后续
      // 所有绘制都半透明，看起来像"那一片没被遮住"。
      ctx.globalAlpha = 1;
    }
    ctx.globalAlpha = 1;
    // 撤离点
    for (const ex of raid.extractions) {
      const st = raid.extractionStatus(ex);
      ctx.globalAlpha = st.ok ? 1 : 0.45;
      ctx.strokeStyle = '#' + ex.color.toString(16).padStart(6, '0');
      ctx.lineWidth = r(2);
      ctx.beginPath();
      ctx.arc(X(ex.x), X(ex.z), r(7), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(X(ex.x), X(ex.z), r(2.5), 0, Math.PI * 2);
      ctx.fill();
      if (big) {
        ctx.font = '14px Microsoft YaHei';
        ctx.fillStyle = '#fff';
        ctx.fillText(ex.name, X(ex.x) + 12, X(ex.z) + 5);
      }
    }
    ctx.globalAlpha = 1;
    // 全员空投情报：预警后精确显示落点，即使该地仍处战争迷雾中也能规划争夺路线。
    for(const event of raid.airdropEvents||[]){
      if(!event.notified)continue;
      const crate=event.containerId!=null?raid.containerById?.get(event.containerId):null;
      if(event.landed&&crate?.opened)continue;
      const ex=X(event.x),ez=X(event.z),pulse=.72+.28*Math.sin((raid.time||0)*7+event.id);
      const radius=r(big?10:7);
      ctx.save();
      ctx.globalAlpha=pulse;
      ctx.strokeStyle=event.landed?'#ffd36e':'#ff4f9b';
      ctx.fillStyle=event.landed?'rgba(255,211,110,.28)':'rgba(255,79,155,.24)';
      ctx.lineWidth=r(2);
      ctx.setLineDash(event.landed?[]:[r(3),r(2)]);
      ctx.beginPath();ctx.arc(ex,ez,r(big?18:12),0,Math.PI*2);ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();ctx.moveTo(ex,ez-radius);ctx.lineTo(ex+radius,ez);ctx.lineTo(ex,ez+radius);ctx.lineTo(ex-radius,ez);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.fillStyle='#fff';ctx.font=big?'bold 13px Microsoft YaHei':'bold 9px sans-serif';
      if(big){
        const remain=Math.max(0,Math.ceil(event.at-(raid.time||0)));
        ctx.fillText(`${event.landed?'空投已落地':`空投 ${remain}s`} · ${event.site}`,ex+radius+5,ez+4);
      }
      ctx.restore();
    }
    // ---------- 引导标记：野区营地 + 防御塔 ----------
    // 玩家反馈"不知道怎么进野区、怎么打塔"，所以大地图上直接标出可打的目标。
    // 只在大地图显示：小地图太挤会看不清，且这些信息属于"规划"而非"临场反应"。
    if (big) {
      const camps = raid.enemies.filter((e) => e.alive && !e.minionKind && !e.def.structure && !e.isRemotePlayer && (e.camp || e.def.elite || e.def.boss));
      for (const e of camps) {
        if (!e.camp && !e.def.boss) continue;
        // 引导标记不能穿透战争迷雾：只有当前有视野才画，
        // 否则玩家能从大地图"看到"迷雾里看不见的营地，等于白送情报。
        if (!raid.isPositionVisible(e.pos.x, e.pos.z) && !e.revealedT) { e.mapKnown = !!e.mapKnown; continue; }
        e.mapKnown = true;
        const boss = !!e.def.boss;
        const elite = !!e.def.elite;
        const col = boss ? '#ff5a4a' : elite ? '#c066ff' : '#ffb43c';
        // 营地未清空时用实心圆 + 名字，清空后变暗
        const cleared = !e.alive;
        ctx.globalAlpha = cleared ? 0.28 : 0.9;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(X(e.pos.x), X(e.pos.z), boss ? r(6) : r(4), 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '12px Microsoft YaHei';
        ctx.fillStyle = cleared ? '#7a8492' : col;
        ctx.fillText(`${cleared ? '✓ ' : ''}${e.name}`, X(e.pos.x) + 9, X(e.pos.z) + 4);
      }
      ctx.globalAlpha = 1;
      // 防御塔：标出"可打/已拆"
      const turrets = raid.enemies.filter((e) => e.def && e.def.structure);
      for (const t of turrets) {
        // 塔也一样：没见过就不显示；见过一次后即使脱离视野也保留"记忆"（灰掉）
        const inSight = raid.isPositionVisible(t.pos.x, t.pos.z) || t.revealedT > 0;
        if (inSight) t.mapKnown = true;
        if (!t.mapKnown) continue;
        const alive = t.alive;
        ctx.globalAlpha = alive ? 0.95 : 0.3;
        ctx.strokeStyle = alive ? '#ff9a4a' : '#5a6472';
        ctx.lineWidth = r(1.5);
        // 用方块区分建筑，和圆形野怪区分开
        const bx = X(t.pos.x), bz = X(t.pos.z), h = r(5);
        ctx.strokeRect(bx - h, bz - h, h * 2, h * 2);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.font = '11px Microsoft YaHei';
        ctx.fillText(`${alive ? '' : '✓ '}${alive ? '防御塔' : '已拆'}`, bx + h + 4, bz + 4);
      }
      ctx.globalAlpha = 1;
      // 兵线方向提示：从己方基地指向敌方基地的一条淡色虚线
      const bases = (raid.waves && raid.waves.laneEndpoints) ? raid.waves.laneEndpoints() : null;
      if (bases) {
        ctx.strokeStyle = 'rgba(140,220,255,.30)';
        ctx.lineWidth = r(2);
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(X(bases.blue.x), X(bases.blue.z));
        ctx.lineTo(X(bases.red.x), X(bases.red.z));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '11px Microsoft YaHei';
        ctx.fillStyle = 'rgba(140,220,255,.7)';
        ctx.fillText('兵线', (X(bases.blue.x) + X(bases.red.x)) / 2 + 6, (X(bases.blue.z) + X(bases.red.z)) / 2);
      }
    }
    // 容器
    for (const c of raid.containers) {
      if (raid.isPositionVisible(c.x, c.z)) c.seen = true;
      const signaled = !c.opened && (c.lootSignalT || 0) > 0;
      if ((!c.seen && !signaled) || c.opened) continue;
      const col = signaled ? '#72f4ff' : '#' + c.model.parts.glowMat.color.getHexString();
      if (signaled) {
        ctx.globalAlpha = .65 + .25 * Math.sin((raid.time || 0) * 7);
        ctx.strokeStyle = col;
        ctx.lineWidth = r(1.5);
        ctx.beginPath();
        ctx.arc(X(c.x), X(c.z), r(big ? 9 : 6), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = col;
      if (signaled) {
        const mx = X(c.x), mz = X(c.z), d = r(big ? 4 : 3);
        ctx.beginPath();
        ctx.moveTo(mx, mz - d); ctx.lineTo(mx + d, mz); ctx.lineTo(mx, mz + d); ctx.lineTo(mx - d, mz); ctx.closePath();
        ctx.fill();
      } else ctx.fillRect(X(c.x) - r(2), X(c.z) - r(2), r(4), r(4));
      if (big && c.type !== 'corpse') {
        ctx.font = '11px Microsoft YaHei';
        ctx.fillStyle = col;
        ctx.fillText(`${signaled ? '◉ ' : ''}${c.name}`, X(c.x) + 7, X(c.z) + 4);
      }
    }
    // 侦查守卫：画出视野半径，直接体现"拨开战争迷雾"的范围
    for (const w of raid.wards) {
      const wr = (w.radius || 45) * s;
      const remain = Math.max(0, Math.min(1, w.t / 90));
      ctx.strokeStyle = `rgba(255,226,122,${(0.22 + remain * 0.3).toFixed(2)})`;
      ctx.lineWidth = r(1.2);
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(X(w.x), X(w.z), wr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath();
      ctx.arc(X(w.x), X(w.z), r(2.5), 0, Math.PI * 2);
      ctx.fill();
      // 剩余时间环
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = r(1.4);
      ctx.beginPath();
      ctx.arc(X(w.x), X(w.z), r(4.6), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
      ctx.stroke();
    }
    // ---------- 敌人 ----------
    // 判定与小地图一致：3D 里有视野才算"看见"，守卫/先知之眼会把这块视野撑开。
    // 玩家（isRemotePlayer）单独画成带描边的菱形+名字，和野怪的红点明确区分。
    const seenPlayers = [];
    for (const e of raid.enemies) {
      if (!e.alive) continue;
      const vis = e.revealedT > 0 || raid.isPositionVisible(e.pos.x, e.pos.z);
      if (!vis) continue;
      if (e.isRemotePlayer) { seenPlayers.push(e); continue; }
      if (e.def.structure) {
        ctx.fillStyle = raid.friendlyToMe(e) ? '#4aa8ff' : '#ff5a4a';
        ctx.beginPath();
        ctx.moveTo(X(e.pos.x), X(e.pos.z) - r(5));
        ctx.lineTo(X(e.pos.x) + r(4.5), X(e.pos.z) + r(3.5));
        ctx.lineTo(X(e.pos.x) - r(4.5), X(e.pos.z) + r(3.5));
        ctx.closePath();
        ctx.fill();
        continue;
      }
      if (e.isMinion) {
        // 小兵画小方块，避免和野怪的圆点混在一起
        ctx.fillStyle = e.side === 'blue' ? '#6ae0ff' : '#ff8a6a';
        ctx.fillRect(X(e.pos.x) - r(1.6), X(e.pos.z) - r(1.6), r(3.2), r(3.2));
        continue;
      }
      ctx.fillStyle = e.def.boss ? '#ff8aff' : e.def.hero ? '#d07aff' : '#ff5a4a';
      ctx.beginPath();
      ctx.arc(X(e.pos.x), X(e.pos.z), r(e.def.boss ? 6 : e.def.hero ? 4 : 2.6), 0, Math.PI * 2);
      ctx.fill();
    }
    // 敌方玩家：外圈脉冲 + 实心菱形，小地图上一眼能认出来
    for (const e of seenPlayers) {
      const px = X(e.pos.x), pz = X(e.pos.z);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      // 外圈光晕
      ctx.strokeStyle = 'rgba(255,70,70,' + (0.35 + pulse * 0.4).toFixed(2) + ')';
      ctx.lineWidth = r(1.6);
      ctx.beginPath();
      ctx.arc(px, pz, r(7.5 + pulse * 2.5), 0, Math.PI * 2);
      ctx.stroke();
      // 菱形本体
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ff3b30';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = r(1.2);
      const q = r(big ? 5.5 : 4.6);
      ctx.fillRect(-q, -q * 0.72, q * 2, q * 1.44);
      ctx.strokeRect(-q, -q * 0.72, q * 2, q * 1.44);
      ctx.restore();
      // 交战中加一个感叹号，提示"这个人在打你"
      if (e.combatWithPlayer) {
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.round(size / 26)}px Microsoft YaHei`;
        ctx.fillText('!', px + r(7), pz - r(6));
      }
      if (big) {
        ctx.font = '12px Microsoft YaHei';
        ctx.fillStyle = '#ffb0a8';
        ctx.fillText(e.name || '敌人', px + r(10), pz + 4);
      }
    }
    // 玩家
    ctx.save();
    ctx.translate(X(p.pos.x), X(p.pos.z));
    ctx.rotate(Math.atan2(Math.sin(p.yaw), -Math.cos(p.yaw)));
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -r(7));
    ctx.lineTo(r(5), r(5));
    ctx.lineTo(0, r(2.5));
    ctx.lineTo(-r(5), r(5));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ---------- 背包面板 ----------
  openBackpack() {
    if (!this.raid) return;
    this.panelOpen = true;
    this.bpSel = null;
    $('backpackPanel').classList.remove('hidden');
    this.renderBackpack();
  }

  closeBackpack() {
    this.panelOpen = false;
    $('backpackPanel').classList.add('hidden');
    this.hideTip();
  }

  renderBackpack() {
    const raid = this.raid, p = raid.player;
    const panel = $('backpackPanel');
    panel.classList.add('bp-panel');
    packBackpack(p.backpack);
    const carried = p.backpack.reduce((sum, item) => sum + item.qty, 0);
    const usedCells = backpackCellsUsed(p.backpack);
    const cargoValue = listValue(p.backpack.filter((item) => ITEMS[item.id]?.type !== 'equip'));
    const cargoForecast = p.augments.includes('cargo_broker')
      ? `<span>托运预估 <b>${fmtGold(Math.min(300, Math.round(cargoValue * 0.10)))}</b></span>`
      : '';
    panel.innerHTML = `<div class="bp-header"><div><div class="bp-eyebrow">RIFT RAID · LOADOUT</div><h2>战地背包 <small>Tab 关闭 · 整理期间暂停</small></h2></div><button class="btn primary small bp-close" type="button">返回战斗</button></div>
      <div class="bp-summary"><span>本局携带 <b>${carried}</b> 件</span><span>已占格 <b>${usedCells}/${BACKPACK_SIZE}</b></span><span>已装备 <b>${p.equip.filter(Boolean).length}/${EQUIP_SLOTS}</b></span><span>物资估值 <b>${fmtGold(cargoValue)}</b></span>${cargoForecast}<span>撤离金币 <b>${fmtGold(p.raidGold)}</b></span></div>`;
    panel.querySelector('.bp-close').addEventListener('click', () => this.h.onBackpackClose?.());
    const grid = document.createElement('div');
    grid.className = 'bp-grid';
    const col1 = document.createElement('div');
    col1.className = 'bp-loadout';
    const col2 = document.createElement('div');
    col2.className = 'bp-main';
    const col3 = document.createElement('div');
    col3.className = 'bp-inspect';
    const mkSlots = (title, arr, zone, cols, extra = '') => {
      const section = document.createElement('section');
      section.className = 'bp-section';
      const h = document.createElement('h3');
      h.textContent = title;
      const g = document.createElement('div');
      g.className = 'slot-grid ' + extra;
      // 6 格走 3 列两行，避免背包面板被撑宽；4 格一行排开
      g.style.gridTemplateColumns = `repeat(${cols >= 6 ? 3 : cols}, ${cols === 4 ? 48 : 56}px)`;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        let el;
        if (s) {
          el = this.itemEl(s.id, s.qty, this.bpSel && this.bpSel.zone === zone && this.bpSel.i === i ? 'sel' : '');
        } else {
          el = document.createElement('div');
          el.className = 'item empty';
        }
        el.addEventListener('click', () => {
          if (!s) return;
          sfx.click();
          this.bpSel = { zone, i };
          this.renderBackpack();
        });
        g.appendChild(el);
      }
      section.append(h, g);
      col1.appendChild(section);
    };
    mkSlots('装备', p.equip.map((id) => (id ? { id, qty: 1 } : null)), 'equip', 3, 'g6');
    mkSlots('消耗品快捷栏（数字键 1-6）', p.quick, 'quick', 6);
    mkSlots('安全箱（阵亡不掉落）', p.safe, 'safe', 4);

    const h2 = document.createElement('h3');
    h2.textContent = `战利品背包 · ${usedCells}/${BACKPACK_SIZE} 格`;
    col2.appendChild(h2);
    const bg = document.createElement('div');
    bg.className = 'bag-board';
    const cells = document.createElement('div'); cells.className = 'bag-cells';
    const layer = document.createElement('div'); layer.className = 'bag-item-layer';
    for (let i = 0; i < BACKPACK_SIZE; i++) { const cell = document.createElement('div'); cell.className = 'bag-cell'; cells.appendChild(cell); }
    p.backpack.forEach((s, i) => {
      const footprint = itemFootprint(s.id);
      const el = this.itemEl(s.id, s.qty, `${this.bpSel && this.bpSel.zone === 'bag' && this.bpSel.i === i ? 'sel' : ''} bag-card`);
      el.style.gridColumn = `${s.x + 1} / span ${footprint.w}`;
      el.style.gridRow = `${s.y + 1} / span ${footprint.h}`;
      el.style.setProperty('--item-w', footprint.w);
      el.style.setProperty('--item-h', footprint.h);
      el.dataset.footprint = `${footprint.w}x${footprint.h}`;
      if (footprint.w > 1 || footprint.h > 1) {
        const label = document.createElement('span'); label.className = 'bag-item-label'; label.innerHTML = `<b>${ITEMS[s.id].name}</b><small>${fmtGold(ITEMS[s.id].price)} 金币 · ${footprint.w}×${footprint.h}</small>`;
        el.appendChild(label);
      }
      el.addEventListener('click', () => { sfx.click(); this.bpSel = { zone: 'bag', i }; this.renderBackpack(); });
      layer.appendChild(el);
    });
    bg.append(cells, layer);
    col2.appendChild(bg);
    const st = document.createElement('div');
    st.className = 'statlist';
    st.style.marginTop = '14px';
    const s = p.stats;
    st.innerHTML = `<span>生命 <b>${Math.ceil(p.hp)}/${p.maxHp}</b></span><span>法力 <b>${Math.floor(p.mp)}/${p.maxMp}</b></span>
      <span>攻击力 <b>${Math.round(s.ad)}</b></span><span>法强 <b>${Math.round(s.ap)}</b></span>
      <span>护甲 <b>${Math.round(s.armor)}</b></span><span>魔抗 <b>${Math.round(s.mr)}</b></span>
      <span>攻速 <b>${s.as.toFixed(2)}</b></span><span>暴击 <b>${Math.round(s.crit)}%</b></span>
      <span>移速 <b>${s.ms.toFixed(1)}</b></span><span>技能急速 <b>${Math.round(s.cdr)}</b></span>`;
    col2.appendChild(st);

    const h3 = document.createElement('h3');
    h3.textContent = '详情';
    col3.appendChild(h3);
    const det = document.createElement('div');
    det.className = 'detail';
    const sel = this.bpSel;
    const entry = sel ? (sel.zone === 'bag' ? p.backpack[sel.i] : sel.zone === 'equip' ? (p.equip[sel.i] ? { id: p.equip[sel.i], qty: 1 } : null) : sel.zone === 'quick' ? p.quick[sel.i] : p.safe[sel.i]) : null;
    if (!entry) {
      det.innerHTML = '<div class="bp-empty-detail"><span>✦</span><b>物资详情</b><p>选择装备或物资查看属性、估值与可执行操作。</p><small>整理好负重，再决定是否冒险深入。</small></div>';
    } else {
      const it = ITEMS[entry.id];
      det.innerHTML = this.tipHtml(entry.id);
      const act = document.createElement('div');
      act.className = 'actions';
      const rerender = () => {
        p.dirty = true;
        this.renderBackpack();
      };
      const toBag = (id, qty) => {
        const left = addToBackpack(p.backpack, id, qty);
        if (left > 0) {
          const size = itemFootprint(id);
          raid.ui.toast(`空间不足：需要空出 ${size.w}×${size.h} 格`);
          return false;
        }
        return true;
      };
      if (sel.zone === 'bag') {
        if (it.type === 'equip') {
          act.appendChild(this.btn('装备', 'primary small', () => {
            const k = p.equip.indexOf(null);
            if (k < 0) return raid.ui.toast('装备栏已满，先卸下一件');
            p.equip[k] = entry.id;
            p.backpack.splice(sel.i, 1);
            this.bpSel = null;
            sfx.pickup();
            rerender();
          }));
        }
        if (it.type === 'cons') {
          act.appendChild(this.btn('使用', 'primary small', () => {
            if (!p.useConsumable(entry.id)) return;
            entry.qty -= 1;
            if (entry.qty <= 0) {
              p.backpack.splice(sel.i, 1);
              this.bpSel = null;
            }
            sfx.pickup();
            rerender();
          }));
          act.appendChild(this.btn('放入快捷栏', 'small', () => {
            const left = p.addQuick(entry.id, entry.qty);
            if (left === entry.qty) return raid.ui.toast('快捷栏已满');
            entry.qty = left;
            if (left <= 0) {
              p.backpack.splice(sel.i, 1);
              this.bpSel = null;
            }
            rerender();
          }));
        }
        act.appendChild(this.btn('放入安全箱', 'small', () => {
          let qty = entry.qty;
          const max = itemMaxStack(entry.id);
          for (const sl of p.safe) {
            if (qty <= 0) break;
            if (sl && sl.id === entry.id && sl.qty < max) {
              const a = Math.min(qty, max - sl.qty);
              sl.qty += a;
              qty -= a;
            }
          }
          for (let k = 0; k < p.safe.length && qty > 0; k++) {
            if (!p.safe[k]) {
              const a = Math.min(qty, max);
              p.safe[k] = { id: entry.id, qty: a };
              qty -= a;
            }
          }
          if (qty === entry.qty) return raid.ui.toast('安全箱已满');
          entry.qty = qty;
          if (qty <= 0) {
            p.backpack.splice(sel.i, 1);
            this.bpSel = null;
          }
          rerender();
        }));
        act.appendChild(this.btn('丢弃', 'danger small', () => {
          if (!raid.dropInventoryItem(entry.id, entry.qty)) return raid.ui.toast('这件物品已不在背包中');
          this.bpSel = null;
          rerender();
        }));
      } else if (sel.zone === 'equip') {
        act.appendChild(this.btn('卸下', 'small', () => {
          if (!toBag(entry.id, 1)) return;
          p.equip[sel.i] = null;
          this.bpSel = null;
          rerender();
        }));
      } else if (sel.zone === 'quick') {
        act.appendChild(this.btn('使用', 'primary small', () => {
          if (!p.useConsumable(entry.id)) return;
          entry.qty -= 1;
          if (entry.qty <= 0) {
            p.quick[sel.i] = null;
            this.bpSel = null;
          }
          sfx.pickup();
          rerender();
        }));
        act.appendChild(this.btn('取出到背包', 'small', () => {
          if (!toBag(entry.id, entry.qty)) return;
          p.quick[sel.i] = null;
          this.bpSel = null;
          rerender();
        }));
      } else if (sel.zone === 'safe') {
        act.appendChild(this.btn('取出到背包', 'small', () => {
          if (!toBag(entry.id, entry.qty)) return;
          p.safe[sel.i] = null;
          this.bpSel = null;
          rerender();
        }));
      }
      det.appendChild(act);
    }
    col3.appendChild(det);
    grid.append(col1, col2, col3);
    panel.appendChild(grid);
  }

  // ---------- 结算 ----------
  showResults(r) {
    const win = r.result === 'extract';
    const box = document.createElement('div');
    box.className = 'res-box ' + (win ? 'win' : 'lose');
    const title = win ? '成功撤离' : r.result === 'timeout' ? '撤离失败' : '阵亡';
    const sub = win
      ? `你在 ${fmtTime(r.duration)} 内带着战利品离开了峡谷${r.cost ? `（支付 ${r.cost} 金币渡资）` : ''}`
      : r.result === 'timeout'
        ? '虚空吞没了峡谷，你没能及时撤离，携带的物资全部遗失'
        : `被 ${r.cause || '虚空'} 击杀，携带的物资全部遗失`;
    let html = `<h1>${title}</h1><div class="sub">${sub}</div>
      <div class="res-stats">
        <div><b>${r.kills}</b><span>击杀</span></div>
        <div><b>${r.heroKills}</b><span>虚空英雄</span></div>
        <div><b>${r.bossKills}</b><span>首领</span></div>
        <div><b>${r.opened}</b><span>搜刮容器</span></div>
        <div><b>Lv.${r.level}</b><span>英雄等级</span></div>
      </div>`;
    box.innerHTML = html;
    if (r.augments && r.augments.length) {
      const chosen = document.createElement('div');
      chosen.className = 'res-augments';
      chosen.innerHTML = '<h3>本局强化</h3>' + r.augments.map((id) => {
        const a = AUGMENTS.find((x) => x.id === id);
        return a ? `<span title="${a.desc}">${a.icon} ${a.name}</span>` : '';
      }).join('');
      box.appendChild(chosen);
    }
    const list = (arr, cls) => {
      const g = document.createElement('div');
      g.className = 'res-loot';
      let sum = 0;
      for (const s of arr) {
        const def = ITEMS[s.id];
        const v = (def.price || 0) * s.qty;
        sum += v;
        const card = document.createElement('div');
        card.className = 'res-loot-card';
        card.appendChild(this.itemEl(s.id, s.qty, cls));
        const meta = document.createElement('small');
        // 显示「名称 · 品质」+ 估值：玩家要给"这趟赚没赚、该带哪件"一个数字依据，
        // 原来只有图标和名字，得靠背价格才知道值不值。
        meta.innerHTML = `<span>${def.name} · ${RARITY[def.rarity].name}</span><i class="res-loot-val">${fmtGold(v)}</i>`;
        meta.style.color = RARITY[def.rarity].color;
        card.appendChild(meta);
        g.appendChild(card);
      }
      if (arr.length > 1) {
        const totalEl = document.createElement('div');
        totalEl.className = 'res-loot-sum';
        totalEl.innerHTML = `共 ${arr.length} 件 · 合计 <b>${fmtGold(sum)}</b>`;
        g.appendChild(totalEl);
      }
      return g;
    };
    const sec = (t) => {
      const h = document.createElement('h3');
      h.textContent = t;
      h.style.cssText = 'margin:10px 0 6px;font-size:14px;color:#c8aa6e';
      box.appendChild(h);
    };
    let total = 0;
    if (win) {
      const got = r.backpack.slice();
      const val = (arr) => arr.reduce((a, s) => a + ITEMS[s.id].price * s.qty, 0);
      if (r.backpack.length) {
        sec('带出的战利品（已存入仓库）');
        box.appendChild(list(r.backpack, ''));
      }
      sec('保留的装备与消耗品');
      box.appendChild(list([...r.equip, ...r.quick], ''));
      total = val(r.backpack) + r.gold - r.cost + (r.collectionBonus || 0) + (r.contractBonus || 0);
      const t = document.createElement('div');
      t.className = 'res-total';
      const earnedGold = r.gold - (r.cargoBonus || 0);
      const cargoLine = r.augments?.includes('cargo_broker') ? ` + 高价值托运 ${fmtGold(r.cargoBonus || 0)}` : '';
      const discoveryLine = r.collectionBonus ? ` + 首次珍藏 ${fmtGold(r.collectionBonus)}` : '';
      const contractLine = r.contractBonus ? ` + 委托奖金 ${fmtGold(r.contractBonus)}` : '';
      t.innerHTML = `本局收益：<b>${fmtGold(total)}</b> 金币（战利品 ${fmtGold(val(r.backpack))} + 局内金币 ${fmtGold(earnedGold)}${cargoLine}${discoveryLine}${contractLine}${r.cost ? ' - 渡资 ' + fmtGold(r.cost) : ''}）`;
      box.appendChild(t);
      if (r.contractRewards?.length) {
        const payout = document.createElement('div');
        payout.className = 'res-contract-payout';
        payout.textContent = `委托结算：${r.contractRewards.map((x) => `${x.name} +${fmtGold(x.gold)}`).join('  ·  ')}`;
        box.appendChild(payout);
      }
    } else {
      const lost = [...r.equip, ...r.backpack, ...r.quick];
      const val = lost.reduce((a, s) => a + ITEMS[s.id].price * s.qty, 0);
      if (lost.length) {
        sec('遗失的物品');
        box.appendChild(list(lost, 'lost'));
      }
      if (r.safe.length) {
        sec('安全箱保留');
        box.appendChild(list(r.safe, ''));
      }
      const t = document.createElement('div');
      t.className = 'res-total';
      t.innerHTML = `损失：<b style="color:#ff8a7a">${fmtGold(val + r.gold)}</b> 金币（物品 ${fmtGold(val)} + 局内金币 ${fmtGold(r.gold)}）`;
      box.appendChild(t);
      if (r.contractRewards?.length) {
        const payout = document.createElement('div');
        payout.className = 'res-contract-payout';
        payout.textContent = `委托仍有进展：${r.contractRewards.map((x) => `${x.name} +${fmtGold(x.gold)}`).join('  ·  ')}`;
        box.appendChild(payout);
      }
    }
    const foot = document.createElement('div');
    foot.className = 'foot';
    if (r.mode === 'solo') foot.appendChild(this.btn('再来一局', 'primary big', () => this.h.onPlayAgain?.()));
    foot.appendChild(this.btn('返回大厅', 'primary big', () => this.h.onBackToLobby()));
    box.appendChild(foot);
    this.el.results.innerHTML = '';
    this.el.results.appendChild(box);
    this.el.results.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.overlay.innerHTML = '';
  }
}
