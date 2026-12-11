// 音频总线 + GitHub CC0 素材播放。
// 资源来源/许可证见 public/assets/audio/manifest.json；资源缺失时自动回退到原有 WebAudio 合成音。
// 每个 OGG 都有同名 MP3 副本（scripts/export-mp3.mjs 生成），按浏览器能力优选并在失败时互为回退。
const BASE = '/assets/audio/';
const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const ASSET_AUDIO = params.get('audio') !== '0';
const DEBUG = params.has('audioDebug');
const FORCE_FMT = ['ogg', 'mp3'].includes(params.get('audioFmt')) ? params.get('audioFmt') : null;
const CAN_OGG = (() => {
  try {
    return !!new Audio().canPlayType('audio/ogg; codecs="vorbis"');
  } catch {
    return false;
  }
})();
const PREFERRED_FMT = FORCE_FMT || (CAN_OGG ? 'ogg' : 'mp3');
const usedFormats = new Map(); // 逻辑路径 -> 实际加载成功的格式
let fmtFallbacks = 0;

function candidates(path) {
  const base = path.replace(/\.(ogg|mp3)$/i, '');
  const ogg = `${base}.ogg`;
  const mp3 = `${base}.mp3`;
  if (PREFERRED_FMT === 'mp3') return [mp3, ogg];
  return [ogg, mp3];
}

const CLIPS = {
  click: ['sfx/ui-click.ogg'],
  confirm: ['sfx/ui-confirm.ogg'],
  error: ['sfx/ui-error.ogg'],
  bong: ['sfx/ui-bong.ogg'],
  pluck: ['sfx/ui-pluck.ogg'],
  blade: ['sfx/blade-1.ogg', 'sfx/blade-2.ogg', 'sfx/blade-3.ogg'],
  arcane: ['sfx/cast-arcane-1.ogg', 'sfx/cast-arcane-2.ogg'],
  fire: ['sfx/cast-fire-1.ogg', 'sfx/cast-fire-2.ogg', 'sfx/cast-fire-3.ogg', 'sfx/cast-fire-4.ogg'],
  impactLight: ['sfx/impact-light-1.ogg', 'sfx/impact-light-2.ogg'],
  impactPunch: ['sfx/impact-punch-1.ogg', 'sfx/impact-punch-2.ogg'],
  impactHeavy: ['sfx/impact-heavy-1.ogg', 'sfx/impact-heavy-2.ogg'],
  impactSoft: ['sfx/impact-soft-1.ogg'],
  impactWood: ['sfx/impact-wood-1.ogg'],
  impactGlass: ['sfx/impact-glass-1.ogg'],
  bang: ['sfx/bang-1.ogg', 'sfx/bang-2.ogg'],
  cannon: ['sfx/cannon-1.ogg'],
  creatureHurt: ['sfx/creature-hurt-1.ogg', 'sfx/creature-hurt-2.ogg'],
  creatureDie: ['sfx/creature-die-1.ogg'],
  roar: ['sfx/creature-roar-1.ogg', 'sfx/creature-roar-2.ogg'],
  monster: ['sfx/creature-monster-1.ogg', 'sfx/creature-monster-2.ogg'],
  slime: ['sfx/creature-slime-1.ogg', 'sfx/creature-slime-2.ogg'],
  minionHurt: ['sfx/minion-hurt-1.ogg', 'sfx/minion-hurt-2.ogg'],
  minionDie: ['sfx/minion-die-1.ogg', 'sfx/minion-die-2.ogg'],
  grunt: ['sfx/grunt-1.ogg', 'sfx/grunt-2.ogg'],
  playerHurt: ['sfx/player-hurt-1.ogg', 'sfx/player-hurt-2.ogg'],
  footstep: ['sfx/footstep-1.ogg', 'sfx/footstep-2.ogg', 'sfx/footstep-3.ogg'],
  footstepHard: ['sfx/footstep-hard-1.ogg', 'sfx/footstep-hard-2.ogg'],
  pickupGem: ['sfx/pickup-gem.ogg'],
  pickupCoin: ['sfx/pickup-coin.ogg'],
  search: ['sfx/search-cloth.ogg', 'sfx/search-creak.ogg'],
  jingleWin: ['sfx/jingle-win.ogg'],
  jingleLose: ['sfx/jingle-lose.ogg'],
  jingleAlert: ['sfx/jingle-alert.ogg'],
  jingleLevel: ['sfx/jingle-level.ogg'],
};

const MUSIC = {
  menu: 'music/menu.ogg',
  combat: 'music/combat-fast.ogg',
  epic: 'music/combat-epic.ogg',
  boss: 'music/boss-epic.ogg',
};

// 英雄音色：只使用通用奇幻/打击素材，不使用任何商业游戏原声。
const HERO_SFX = {
  ezreal: { cast: 'arcane', big: 'bang', shoot: 'arcane', hit: 'impactGlass' },
  teemo: { cast: 'fire', big: 'fire', shoot: 'fire', hit: 'impactSoft' },
  lux: { cast: 'bong', big: 'pluck', shoot: 'arcane', hit: 'impactLight' },
  garen: { cast: 'blade', big: 'cannon', shoot: 'blade', hit: 'impactHeavy' },
  ashe: { cast: 'impactWood', big: 'bang', shoot: 'impactWood', hit: 'impactLight' },
  jinx: { cast: 'cannon', big: 'bang', shoot: 'bang', hit: 'impactHeavy' },
  ahri: { cast: 'pluck', big: 'arcane', shoot: 'pluck', hit: 'impactLight' },
  annie: { cast: 'fire', big: 'fire', shoot: 'fire', hit: 'impactSoft' },
  leona: { cast: 'impactHeavy', big: 'cannon', shoot: 'impactHeavy', hit: 'impactHeavy' },
  pyke: { cast: 'blade', big: 'cannon', shoot: 'impactWood', hit: 'impactPunch' },
};

// Original Chinese battle callouts for this game's ten heroes. They are
// intentionally short so they read during combat and do not copy champion VO.
const HERO_LINES = {
  ezreal:{q:'秘术射击！',w:'奥术标记，锁定！',e:'奥术跃迁！',r:'精准弹幕，发射！'},
  teemo:{q:'吃我一发！',w:'迅捷出击！',e:'蘑菇布置好了。',r:'来踩蘑菇吧！'},
  lux:{q:'光之束缚！',w:'光芒守护你！',e:'光耀绽放！',r:'终极闪光！'},
  garen:{q:'正义冲锋！',w:'坚守阵线！',e:'旋风斩！',r:'德玛西亚正义！'},
  ashe:{q:'寒冰强化！',w:'万箭齐发！',e:'鹰灵，探路！',r:'魔法水晶箭！'},
  jinx:{q:'换枪，开火！',w:'瞄准，发射！',e:'夹子放好啦！',r:'超究极死神飞弹！'},
  ahri:{q:'宝珠，出击！',w:'灵魄齐射！',e:'魅惑吧！',r:'灵魄突袭！'},
  annie:{q:'火球来啦！',w:'烈焰风暴！',e:'火焰护盾！',r:'提伯斯，出来！'},
  leona:{q:'破晓之刃！',w:'日光庇护！',e:'冲向黎明！',r:'日炎耀斑！'},
  pyke:{q:'深海一钩！',w:'潜入暗影！',e:'幽潭潜行！',r:'深渊处决！'},
};
const HERO_VOICE_PITCH={ezreal:1.12,teemo:1.2,lux:1.08,garen:.88,ashe:1.02,jinx:1.18,ahri:1.06,annie:1.16,leona:.94,pyke:.9};
let lastHeroVoiceAt=0;

let ctx = null;
let master = null;
let sfxBus = null;
let uiBus = null;
let musicBus = null;
let duckBus = null;
let volume = 0.6;
let heroId = 'ezreal';
let preloadPromise = null;
let bgmTimer = null;
let bgmOn = false;
let peakTimer = null;
const buffers = new Map();
const loading = new Map();
const pickState = new Map();
const cooldowns = new Map();
const voices = new Map();
let music = { mode: null, source: null, gain: null };
let assetFailures = 0;

function bus(name) {
  if (name === 'ui') return uiBus;
  if (name === 'music') return musicBus;
  return sfxBus;
}

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    master = ctx.createGain();
    master.gain.value = volume * volume;
    master.connect(limiter);
    limiter.connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.95;
    sfxBus.connect(master);
    uiBus = ctx.createGain();
    uiBus.gain.value = 0.7;
    uiBus.connect(master);
    duckBus = ctx.createGain();
    duckBus.gain.value = 1;
    duckBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.72;
    musicBus.connect(duckBus);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

export function setVolume(v) {
  volume = Math.max(0, Math.min(1, Number(v) || 0));
  if (master) master.gain.value = volume * volume;
}

export function setHeroAudio(id) {
  heroId = HERO_SFX[id] ? id : 'ezreal';
}

async function loadClip(path) {
  if (!ensure()) return null;
  if (buffers.has(path)) return buffers.get(path);
  if (loading.has(path)) return loading.get(path);
  const p = (async () => {
    const list = candidates(path);
    let lastErr = null;
    for (let i = 0; i < list.length; i++) {
      const url = list[i];
      const fmt = url.endsWith('.mp3') ? 'mp3' : 'ogg';
      try {
        if (DEBUG) console.log('[audio] fetching ' + url);
        const res = await fetch(BASE + url);
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        buffers.set(path, buf);
        usedFormats.set(path, fmt);
        if (i > 0) fmtFallbacks++;
        return buf;
      } catch (e) {
        lastErr = e;
        if (DEBUG) console.warn('[audio] load failed', url, e.message);
      }
    }
    buffers.set(path, null);
    assetFailures++;
    if (DEBUG) console.warn('[audio] all formats failed', path, lastErr && lastErr.message);
    return null;
  })().finally(() => loading.delete(path));
  loading.set(path, p);
  return p;
}

export function preloadAudio() {
  if (DEBUG) console.log('[audio] preloadAudio called ' + JSON.stringify({ ASSET_AUDIO, hasCtx: !!ctx, preloaded: !!preloadPromise }));
  if (!ASSET_AUDIO || !ensure()) return Promise.resolve();
  if (!preloadPromise) {
    const paths = [...new Set(Object.values(CLIPS).flat())];
    preloadPromise = Promise.all(paths.map(loadClip)).then(() => undefined);
  }
  return preloadPromise;
}

export function unlockAudio() {
  ensure();
  preloadAudio();
}

function pick(paths, key) {
  const st = pickState.get(key) || { i: -1 };
  let i = Math.floor(Math.random() * paths.length);
  if (i === st.i && paths.length > 1) i = (i + 1) % paths.length;
  st.i = i;
  pickState.set(key, st);
  return paths[i];
}

function duck(amount = 0.55, hold = 0.12, release = 0.5) {
  if (!ctx || !duckBus) return;
  const t = ctx.currentTime;
  const g = duckBus.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(amount, t + 0.03);
  g.setValueAtTime(amount, t + 0.03 + hold);
  g.linearRampToValueAtTime(1, t + 0.03 + hold + release);
}

// 返回是否真的播放了素材；调用方据此决定是否叠加回退合成音。
function play(name, opts = {}) {
  if (!ASSET_AUDIO || !ensure()) return false;
  const list = CLIPS[name];
  if (!list) return false;
  const group = typeof opts.group === 'string' ? opts.group : name;
  const now = ctx.currentTime;
  const cd = opts.cooldown || 0;
  if (cd && now - (cooldowns.get(group) || -99) < cd) return false;
  cooldowns.set(group, now);

  const maxVoices = opts.voices || 4;
  const count = voices.get(group) || 0;
  if (count >= maxVoices) return false;

  const path = pick(list, group);
  const buf = buffers.get(path);
  if (!buf) return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = (opts.rate || 1) * (0.97 + Math.random() * 0.06);
  const g = ctx.createGain();
  const gain = (opts.gain == null ? 1 : opts.gain) * (0.92 + Math.random() * 0.16);
  const at = now + (opts.delay || 0);
  const dur = buf.duration / src.playbackRate.value;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.012, dur * 0.2));
  if (opts.fade !== false) g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.03, dur - 0.02));
  src.connect(g);
  g.connect(bus(opts.bus));
  voices.set(group, count + 1);
  src.onended = () => {
    voices.set(group, Math.max(0, (voices.get(group) || 1) - 1));
    try { src.disconnect(); g.disconnect(); } catch {}
  };
  src.start(at);
  if (opts.duck) duck(opts.duck, opts.hold || 0.1, opts.release || 0.45);
  return true;
}

// ---------- 回退合成器（资源加载失败时使用） ----------
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(sfxBus);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

let noiseBuf = null;
function noise(dur, vol = 0.2, filterFreq = 1200, filterType = 'lowpass', delay = 0) {
  if (!ensure()) return;
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.frequency.value = filterFreq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f);
  f.connect(g);
  g.connect(sfxBus);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

function hero(name) {
  return (HERO_SFX[heroId] || {})[name];
}

function fallbackSkill(kind) {
  if (kind === 'cast') tone(420, 0.2, 'sine', 0.16, 980);
  else if (kind === 'big') {
    tone(160, 0.7, 'sawtooth', 0.14, 60);
    noise(0.6, 0.2, 900);
    tone(700, 0.5, 'sine', 0.12, 1500, 0.05);
  } else if (kind === 'dash') {
    noise(0.18, 0.2, 3200, 'highpass');
    tone(700, 0.15, 'sine', 0.1, 1400);
  } else if (kind === 'shield') {
    tone(520, 0.25, 'triangle', 0.14, 780);
    tone(780, 0.3, 'sine', 0.1, 1040, 0.05);
  } else if (kind === 'spin') {
    noise(0.35, 0.2, 1500, 'bandpass');
    tone(240, 0.3, 'sawtooth', 0.08, 420);
  }
}

let peakResetTimer = null;
function enterPeak(duration = 18) {
  if (!bgmOn) return;
  setMusicMode('boss');
  if (peakResetTimer) clearTimeout(peakResetTimer);
  peakResetTimer = setTimeout(() => {
    peakResetTimer = null;
    if (bgmOn) setMusicMode('epic');
  }, duration * 1000);
}

export const sfx = {
  click() {
    if (!play('click', { bus: 'ui', group: 'ui-click', cooldown: 0.04, voices: 2, gain: 0.55 })) tone(660, 0.06, 'triangle', 0.09);
  },
  // 操作被拒绝（冷却中 / 法力不足 / 受控）。两段快速下行的短音，刻意做得「钝」，
  // 和正常施法的亮音区分开，玩家不用看屏幕就知道「这一下没放出去」。
  deny() {
    if (!play('click', { bus: 'ui', group: 'ui-deny', cooldown: 0.06, voices: 2, gain: 0.34, rate: 0.62 })) {
      tone(300, 0.07, 'square', 0.06, 190);
      tone(190, 0.09, 'square', 0.05, 130, 0.055);
    }
  },
  hover() {
    if (!play('pluck', { bus: 'ui', group: 'ui-hover', cooldown: 0.08, voices: 2, gain: 0.25, rate: 1.6 })) tone(880, 0.03, 'sine', 0.04);
  },
  shoot(kind = 'ranged') {
    if (kind === 'melee') {
      if (!play(hero('shoot') || 'blade', { group: 'melee', cooldown: 0.05, voices: 3, gain: 0.7 })) {
        noise(0.14, 0.22, 2400, 'bandpass');
        tone(220, 0.1, 'sawtooth', 0.06, 110);
      }
    } else if (kind === 'mage' || kind === 'ranged') {
      const clip = hero('shoot') || 'arcane';
      if (!play(clip, { group: `shoot-${kind}`, cooldown: 0.06, voices: 4, gain: kind === 'mage' ? 0.7 : 0.5, rate: kind === 'mage' ? 1 : 1.15 })) {
        if (kind === 'mage') {
          tone(900, 0.14, 'sine', 0.14, 1500);
          tone(1350, 0.1, 'triangle', 0.07, 2000);
        } else {
          tone(520, 0.09, 'square', 0.08, 260);
          noise(0.06, 0.1, 3000, 'highpass');
        }
      }
    }
  },
  // as：当前攻速。攻速越高，命中音越短促、音高略抬、音量略降，
  // 听感上是一串密集轻击而不是同一个声音反复砸（用户要求"和攻击速度有关"）。
  hit(as = 1) {
    const fast = Math.max(0, Math.min(1, (as - 0.9) / 1.6));
    const rate = 1.02 + fast * 0.22;
    const gain = 0.55 - fast * 0.12;
    const clip = hero('hit') || 'impactLight';
    if (!play(clip, { group: 'hit', cooldown: 0.022, voices: 6, gain, rate })) {
      noise(0.055 - fast * 0.018, 0.16, 1800 + fast * 900, 'bandpass');
    }
  },
  crit() {
    // 暴击音：低沉的"重砸" + 金属高音"叮"，与普攻的短促轻击明显不同
    const ok = play('impactHeavy', { group: 'crit', cooldown: 0.04, voices: 3, gain: 0.9, rate: 0.92, duck: 0.7, hold: 0.05, release: 0.28 });
    if (!ok) noise(0.1, 0.25, 2600, 'bandpass');
    // 无论素材是否加载成功，都额外叠一层合成层，保证"重"的听感稳定
    noise(0.16, 0.3, 260, 'lowpass');          // 低频冲击体
    tone(70, 0.2, 'sine', 0.22, 42);           // 落地感下坠
    tone(1420, 0.16, 'triangle', 0.1, 980);    // 金属泛音
    tone(2100, 0.1, 'square', 0.045, 1800, 0.012); // 高频"叮"的锐度
  },
  hurt() {
    if (!play('playerHurt', { group: 'player-hurt', cooldown: 0.18, voices: 2, gain: 0.65 })) {
      tone(180, 0.14, 'sawtooth', 0.14, 80);
      noise(0.08, 0.14, 700);
    }
  },
  skill(kind = 'cast') {
    let clip = null;
    if (kind === 'cast') clip = hero('cast');
    else if (kind === 'big') clip = hero('big');
    else if (kind === 'dash') clip = 'footstepHard';
    else if (kind === 'shield') clip = 'impactHeavy';
    else if (kind === 'spin') clip = 'blade';
    const ok = clip && play(clip, {
      group: `skill-${kind}`,
      cooldown: kind === 'big' ? 0.3 : 0.06,
      voices: 3,
      gain: kind === 'big' ? 0.95 : 0.7,
      rate: kind === 'dash' ? 1.35 : kind === 'shield' ? 0.85 : 1,
      duck: kind === 'big' ? 0.6 : 0,
    });
    if (!ok) fallbackSkill(kind);
    if (kind === 'big') enterPeak(14);
  },
  ultimate(id = heroId) {
    const profile = HERO_SFX[id] || HERO_SFX.ezreal;
    const clip = profile.big || 'bang';
    const ok = play(clip, { group: `ultimate-${id}`, cooldown: .5, voices: 2, gain: 1, rate: .92, duck: .48, hold: .12, release: .55 });
    if (!ok) fallbackSkill('big');
    enterPeak(16);
  },
  ultimateKill(id = heroId) {
    const ok = play('jingleAlert', { group: `ultimate-kill-${id}`, cooldown: .75, voices: 2, gain: .92, duck: .42, hold: .18, release: .72 });
    if (!ok) {
      noise(.32, .22, 420, 'lowpass');
      tone(196, .38, 'sawtooth', .13, 72);
      [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, .38, 'triangle', .11, null, .035 + i * .045));
    }
    enterPeak(24);
  },
  airdrop() {
    if (!play('cannon', { group: 'airdrop-impact', cooldown: .5, voices: 2, gain: .86, duck: .62, hold: .16, release: .6 })) {
      noise(.34, .22, 380, 'lowpass');
      tone(98, .42, 'sine', .22, 42);
      tone(1320, .2, 'triangle', .08, 620, .06);
    }
    enterPeak(8);
  },
  voiceLine(id,key) {
    if(!ASSET_AUDIO)return null;
    const line=HERO_LINES[id]?.[key];
    if(!line)return null;
    const now=Date.now(),cooldown=key==='r'?1250:2350;
    if(now-lastHeroVoiceAt<cooldown)return null;
    lastHeroVoiceAt=now;
    try{
      if(typeof window.speechSynthesis==='undefined'||typeof window.SpeechSynthesisUtterance==='undefined')return line;
      window.speechSynthesis.cancel();
      const utterance=new SpeechSynthesisUtterance(line);
      utterance.lang='zh-CN';utterance.rate=(id==='garen'||id==='pyke')?0.94:1.08;
      utterance.pitch=HERO_VOICE_PITCH[id]||1;utterance.volume=Math.max(.25,Math.min(.82,volume*.9));
      const voices=window.speechSynthesis.getVoices();
      const zh=voices.find(v=>/^zh(-|_)?(CN)?$/i.test(v.lang)||/Chinese|中文|普通话/i.test(v.name));
      if(zh)utterance.voice=zh;
      window.speechSynthesis.speak(utterance);
    }catch{}
    return line;
  },
  explode() {
    if (!play('cannon', { group: 'explode', cooldown: 0.08, voices: 3, gain: 0.95, duck: 0.6, hold: 0.08, release: 0.5 })) {
      noise(0.4, 0.32, 500);
      tone(110, 0.35, 'sine', 0.2, 40);
    }
  },
  pickup() {
    if (!play('pickupGem', { group: 'pickup', cooldown: 0.08, voices: 3, gain: 0.65, rate: 1.1 })) {
      tone(880, 0.07, 'triangle', 0.12);
      tone(1320, 0.1, 'triangle', 0.12, null, 0.06);
    }
  },
  gold() {
    if (!play('pickupCoin', { bus: 'ui', group: 'gold', cooldown: 0.08, voices: 3, gain: 0.55, rate: 1.15 })) {
      tone(1560, 0.05, 'square', 0.06);
      tone(2080, 0.09, 'square', 0.06, null, 0.05);
    }
  },
  search() {
    if (!play('search', { group: 'search', cooldown: 0.12, voices: 2, gain: 0.4 })) noise(0.12, 0.08, 2000, 'bandpass');
  },
  levelup() {
    if (!play('jingleLevel', { group: 'levelup', cooldown: 0.4, voices: 2, gain: 0.55, duck: 0.7 })) {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, null, i * 0.08));
    }
  },
  announce(big = false) {
    if (!play(big ? 'jingleAlert' : 'jingleWin', { group: 'announce', cooldown: 0.5, voices: 2, gain: big ? 0.75 : 0.5, duck: 0.55, hold: 0.2, release: 0.6 })) {
      if (big) {
        [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'sawtooth', 0.09, null, i * 0.07));
        noise(0.9, 0.1, 400);
      } else {
        [440, 554, 659].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, null, i * 0.06));
      }
    }
    if (big) enterPeak(20);
  },
  extract() {
    if (!play('jingleWin', { group: 'extract', cooldown: 0.6, voices: 2, gain: 0.7, duck: 0.5, hold: 0.25, release: 0.7 })) {
      [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.4, 'sine', 0.14, null, i * 0.1));
    }
  },
  death() {
    if (!play('jingleLose', { group: 'death', cooldown: 0.8, voices: 2, gain: 0.7, duck: 0.5, hold: 0.3, release: 0.7 })) {
      [330, 262, 196, 131].forEach((f, i) => tone(f, 0.5, 'sawtooth', 0.12, null, i * 0.16));
    }
  },
  warn() {
    if (!play('bong', { group: 'warn', cooldown: 0.3, voices: 2, gain: 0.55 })) {
      tone(880, 0.12, 'square', 0.1);
      tone(880, 0.12, 'square', 0.1, null, 0.2);
    }
  },
  turret() {
    if (!play('cannon', { group: 'turret', cooldown: 0.25, voices: 2, gain: 0.5, rate: 1.35 })) {
      tone(1400, 0.2, 'square', 0.07, 500);
      noise(0.15, 0.1, 4000, 'highpass');
    }
  },
  roar() {
    if (!play('roar', { group: 'roar', cooldown: 0.7, voices: 2, gain: 0.9, duck: 0.6, hold: 0.15, release: 0.6 })) {
      tone(90, 0.9, 'sawtooth', 0.2, 45);
      noise(0.9, 0.2, 300);
    }
    enterPeak(22);
  },
  step() {
    const clip = heroId === 'leona' || heroId === 'garen' ? 'footstepHard' : 'footstep';
    play(clip, { group: 'step', cooldown: 0.09, voices: 2, gain: 0.32, rate: 0.95 + Math.random() * 0.12 });
  },

  // 按目标类型区分的打击/死亡音，供 raid.js 调用。
  monsterHit(type = 'phys') {
    const clip = type === 'magic' ? 'slime' : type === 'true' ? 'impactHeavy' : hero('hit') || 'impactPunch';
    play(clip, { group: 'monster-hit', cooldown: 0.035, voices: 5, gain: 0.6, rate: 0.95 + Math.random() * 0.12 });
  },
  minionHit(type = 'phys') {
    const clip = type === 'magic' ? 'impactGlass' : 'minionHurt';
    play(clip, { group: 'minion-hit', cooldown: 0.035, voices: 5, gain: 0.55, rate: 1.05 + Math.random() * 0.1 });
  },
  bossHit(type = 'phys') {
    const clip = type === 'magic' ? 'impactGlass' : 'impactHeavy';
    play(clip, { group: 'boss-hit', cooldown: 0.05, voices: 4, gain: 0.8, rate: 0.9, duck: 0.78, hold: 0.04, release: 0.2 });
  },
  structureHit() {
    play('impactWood', { group: 'structure-hit', cooldown: 0.1, voices: 3, gain: 0.7, rate: 0.9 });
  },
  enemyDown(e = {}) {
    if (e.isMinion) play('minionDie', { group: 'enemy-down', cooldown: 0.12, voices: 3, gain: 0.55 });
    else if (e.def && (e.def.boss || e.def.model === 'baron' || e.def.model === 'dragon')) play('roar', { group: 'enemy-down', cooldown: 0.5, voices: 2, gain: 0.8, duck: 0.6 });
    else if (e.def && e.def.structure) play('bang', { group: 'enemy-down', cooldown: 0.2, voices: 2, gain: 0.75 });
    else play('creatureDie', { group: 'enemy-down', cooldown: 0.12, voices: 3, gain: 0.6 });
  },
};

// ---------- 自适应 BGM ----------
function fallbackBgmTick() {
  const scale = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23];
  let step = 0;
  const tick = () => {
    if (!bgmOn) return;
    tone(scale[0] / 2, 1.9, 'sine', 0.05);
    tone(scale[0], 1.9, 'triangle', 0.018);
    if (Math.random() < 0.75) {
      const f = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.3 ? 2 : 1);
      tone(f, 0.9, 'sine', 0.03, null, Math.random() * 0.6);
    }
    if (step % 4 === 2) noise(0.5, 0.02, 400);
    step++;
  };
  tick();
  bgmTimer = setInterval(tick, 2000);
}

async function setMusicMode(mode, force = false) {
  if (DEBUG) console.log('[audio] setMusicMode ' + JSON.stringify({ mode, bgmOn, current: music.mode }));
  if (!ensure()) return;
  const key = MUSIC[mode] ? mode : 'epic';
  if (music.mode === key && !force) return;
  const buf = ASSET_AUDIO ? await loadClip(MUSIC[key]) : null;
  if (!buf) {
    if (!bgmTimer) fallbackBgmTick();
    music.mode = key;
    return;
  }
  if (bgmTimer) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
  const now = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(1, now + (music.source ? 0.7 : 1.1));
  g.connect(musicBus);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(g);
  src.start(now);
  if (music.source) {
    const old = music;
    try {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0.0001, now + 0.7);
      old.source.stop(now + 0.8);
    } catch {}
  }
  music = { mode: key, source: src, gain: g };
  if (DEBUG) console.log('[audio] music', key);
}

export async function startBgm(mode = 'epic') {
  if (bgmOn) {
    await setMusicMode(mode);
    return;
  }
  bgmOn = true;
  await setMusicMode(mode, true);
}

export function setBgmMode(mode) {
  if (!bgmOn) return;
  setMusicMode(mode);
}

export function stopBgm() {
  bgmOn = false;
  if (bgmTimer) clearInterval(bgmTimer);
  bgmTimer = null;
  if (peakTimer) clearTimeout(peakTimer);
  peakTimer = null;
  if (music.source) {
    try {
      const now = ctx.currentTime;
      music.gain.gain.cancelScheduledValues(now);
      music.gain.gain.setValueAtTime(music.gain.gain.value, now);
      music.gain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
      music.source.stop(now + 0.4);
    } catch {}
  }
  music = { mode: null, source: null, gain: null };
}

export function audioProbe() {
  const counts = { ogg: 0, mp3: 0 };
  for (const f of usedFormats.values()) counts[f] = (counts[f] || 0) + 1;
  return {
    enabled: ASSET_AUDIO,
    context: ctx ? ctx.state : 'none',
    loaded: [...buffers.entries()].filter(([, b]) => b).map(([p]) => p),
    failures: assetFailures,
    music: music.mode,
    activeVoices: [...voices.values()].reduce((a, b) => a + b, 0),
    hero: heroId,
    preferredFormat: PREFERRED_FMT,
    canOgg: CAN_OGG,
    loadedFormats: counts,
    formatFallbacks: fmtFallbacks,
  };
}
