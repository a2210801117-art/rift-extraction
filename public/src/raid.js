// 对局：场景、实体管理、伤害结算、弹道、搜刮、撤离、结算
import * as THREE from 'three';
import { ENEMIES, ITEMS, RARITY, RARITY_KEYS, EQUIP_RARITY_DROP_CHANCES, LUCKY_EQUIP_RARITY_DROP_CHANCES, LOOT_TABLES, CONTAINERS, EXTRACTIONS, MULTI_KILL, MULTI_KILL_EN, STREAKS, RAID_TIME, BACKPACK_SIZE, SAFEBOX_SIZE } from './data.js';
import { mapInfo, buildMapData, typeAt, T, grid, idx, w2c, rayDist, losClear, resolveCircle, isWallAt, cx2w, nearestWalkable, N, CS, HALF } from './map.js';
import { buildWorld, setWorldSideLane, disposeWorldSideLane, updateWorld } from './world.js';
import { Fx } from './fx.js';
import { Player } from './player.js';
import { Enemy, spawnMinions, makeRemotePlayerEnemy, THREAT } from './enemies.js';
import { MinionWaves, reassignMinionGoal } from './minions.js';
import { DownState, DOWN, reviveTimeFor } from './down.js';
import { RemotePlayer } from './remote.js';
import { Bot } from './bot.js';
import { updatePlayerEffects } from './skills.js';
import { addToBackpack, addToList, removeFromList, listValue, itemMaxStack, backpackCellsUsed } from './save.js';
import { makeContainer, makeAirdropPod, makeMushroom, makeWard, setTurretFaction, triggerChampionHitReact, setChampionDowned } from './models.js';
import { rand, randInt, pick, weightedPick, dist2, clamp, shuffle } from './util.js';
import { sfx } from './audio.js';
import { itemMotifFor } from './item-art.js';

const tmpColor = new THREE.Color();
const projectileAxis = new THREE.Vector3(1, 0, 0);
const projectileDirection = new THREE.Vector3();
const ENEMY_TYPES = Object.keys(ENEMIES);
const TYPE_INDEX = Object.fromEntries(ENEMY_TYPES.map((k, i) => [k, i]));
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const toSideLaneX = (x, z) => (x - z) * 0.5;
const rarityTier = (id) => RARITY[ITEMS[id]?.rarity]?.order || 0;
const attackTier = (equip) => equip.reduce((tier, id) => {
  const itemId = typeof id === 'string' ? id : id?.id;
  const stats = ITEMS[itemId]?.stats || {};
  return stats.ad || stats.ap || stats.crit || stats.pen || stats.mpen || stats.as ? Math.max(tier, rarityTier(itemId)) : tier;
}, 0);
const defenseTier = (equip) => equip.reduce((tier, id) => {
  const itemId = typeof id === 'string' ? id : id?.id;
  const stats = ITEMS[itemId]?.stats || {};
  const hybrid = stats.ad || stats.ap || stats.crit || stats.pen || stats.mpen || stats.as;
  return stats.armor || stats.mr || (stats.hp && !hybrid) || ITEMS[itemId]?.revive ? Math.max(tier, rarityTier(itemId)) : tier;
}, 0);
const gearDamageScale = (weapon, armor) => clamp(1 + (weapon - armor) * 0.34, 0.38, 2.55);
// 容器本体的中性微光色（不透露掉落品质，品质只在开箱后逐个揭晓）
const NEUTRAL_GLOW = 0x9aa4b2;
// 视野道具半径：与 data.js 里道具描述"揭示周围 45 米"保持一致
const WARD_VISION_RADIUS = 45;

// 防御塔连续命中倍率（第 1 下起）。数值刻意做陡：塔是"别硬顶"的压力来源，
// 第 5 下会额外强制把目标压到 1 点血（见 damagePlayer）。
const TOWER_RAMP = [1, 1.85, 3.1, 5.0, 7.6];

// 伤害来源 → 仇恨值（塔 60 / 玩家技能 35 / 普攻 25 / 炮兵 18 / 小兵 8 / 其他 12）
function threatFromSource(src, localPlayer, opts = {}) {
  if (!src) return 0;
  if (src.def?.structure) return THREAT.TURRET;
  if (src === localPlayer || src.isPlayer || src.isBot || src.isRemotePlayer) {
    return opts.skill ? THREAT.PLAYER_SKILL : THREAT.PLAYER_BASIC;
  }
  if (src.isMinion) return src.minionKind === 'cannon' ? THREAT.CANNON : THREAT.MINION;
  return THREAT.MOB;
}

function makeVisionFog(sideView = false, laneZ = 0) {
  const bytes=new Uint8Array(N*N*4);
  for(let i=0;i<N*N;i++){bytes[i*4+1]=0;bytes[i*4+3]=255;}
  const fogMap=new THREE.DataTexture(bytes,N,N,THREE.RGBAFormat);
  fogMap.magFilter=THREE.LinearFilter;
  fogMap.minFilter=THREE.LinearFilter;
  fogMap.wrapS=THREE.ClampToEdgeWrapping;
  fogMap.wrapT=THREE.ClampToEdgeWrapping;
  fogMap.generateMipmaps=false;
  fogMap.needsUpdate=true;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: false,
    uniforms: { fogMap: { value: fogMap }, reveal: { value: 0 } },
    vertexShader: `varying vec2 worldXZ; void main(){ vec4 w=modelMatrix*vec4(position,1.0); worldXZ=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    // 视野外的雾改成深蓝半透明而不是近黑：纯黑在夜城里会变成"黑洞"，
    // 留一点亮度让远处楼群以剪影形式存在，城市才有纵深。
    fragmentShader: `uniform sampler2D fogMap; uniform float reveal; varying vec2 worldXZ; void main(){ vec2 uv=clamp((worldXZ+vec2(${HALF.toFixed(1)}))/vec2(${(HALF*2).toFixed(1)}),0.0,1.0); vec2 v=texture2D(fogMap,uv).rg; float visible=smoothstep(0.32,0.72,v.r); float explored=smoothstep(0.32,0.72,v.g); float a=mix(0.82,0.48,explored)*(1.0-visible)*(1.0-reveal); gl_FragColor=vec4(0.016,0.028,0.048,a); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, sideView ? 14 : HALF * 2), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.095, sideView ? laneZ : 0);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.name = 'MOBA_Vision_Fog';
  return mesh;
}

// 天空穹顶：竖直渐变 + 地平线暖辉 + 一点星尘。不吃雾、不写深度，跟着相机走。
function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x040810) },
      mid: { value: new THREE.Color(0x102540) },
      hor: { value: new THREE.Color(0x25476b) },
      // 城市光污染：地平线上那团暖橙被换成品红辉光，是夜城天空的第一识别
      glow: { value: new THREE.Color(0xff2d8f) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 glow;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.28, h));
        c = mix(c, top, smoothstep(0.22, 0.85, h));
        // 地平线一侧的暖光（太阳方位）
        vec3 sunDir = normalize(vec3(0.42, 0.16, 0.28));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        c += glow * (pow(s, 6.0) * 0.55 + pow(s, 48.0) * 0.9);
        // 高空星尘
        vec2 g = floor(vDir.xz / max(0.15, vDir.y + 0.35) * 46.0);
        float st = step(0.992, hash(g)) * smoothstep(0.3, 0.8, h);
        c += vec3(0.75, 0.85, 1.0) * st * 0.7;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 20), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

export class Raid {
  constructor({ profile, ui, overlayEl, onEnd, net = null, mode = 'solo', seed = null, slot = 0, team = 'blue', teamId = 0, teams = [] }) {
    // Seed 0 is valid: all clients in a room must derive identical map and augment tiers.
    this.matchSeed = (seed == null ? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) : seed) >>> 0;
    this.profile = profile;
    this.ui = ui;
    this.onEnd = onEnd;
    this.state = 'playing';
    this.time = 0;
    this.timeLeft = RAID_TIME;
    this.enemies = [];
    // 野怪营地重生队列：整营被清空后按类型计时重生，避免 15 分钟局后半段野区空场
    this.campRespawns = [];
    // 兵线波次：仅在主机侧推进，客户端通过快照看到敌人
    this.waves = new MinionWaves(this);
    this.eliteHeroesSpawned = false;
    // 倒地/救援状态（coop 才有意义，单人时 enter() 会直接返回 false）
    this.down = new DownState(this);
    this.projectiles = [];
    this.lobs = [];
    this.containers = [];
    // Container IDs must never be derived from the current array length: removed drops/corpses
    // would make a later dynamic container reuse an ID still held by a live container.
    this.containerSeq = 0;
    this.groundLootSeq = 0;
    this.botHitConfirmSeq = 0;
    this.pvpHitAckSeq = 0;
    this.pendingPvPHitAcks = new Map();
    this.mushrooms = [];
    this.wards = [];
    this.timers = [];
    this.pathBudget = 8; // 穿模修复 F4：提高寻路预算，避免多单位竞争时归位野怪拿不到预算而穿墙
    this.trauma = 0;
    this.shakeT = 0;
    this.stopT = 0;
    this.reduceShake = false;
    this.search = null;
    this.extract = null;
    this.flags = { baron: false, firstBlood: false };
    this.stats = { kills: 0, heroKills: 0, bossKills: 0, opened: 0, damageDealt: 0, damageTaken: 0, healed: 0 };
    this.mk = { count: 0, last: -99 };
    this.streak = 0;
    this.lootLog = [];
    this.warned = {};
    this.minionGoal = { x: cx2w(20), z: cx2w(62) };
    this.mapWaypoints = mapInfo.waypoints;

    // ---------- 联机 ----------
    this.net = net;
    this.mode = net ? mode : 'solo';
    this.isHost = !net || net.isHost;
    // 玩家阵营（teamId 是玩家对玩家敌我判定的唯一依据；PVE 世界阵营另走 e.side）
    this.team = team || 'blue';
    this.teamId = teamId ?? 0;
    this.teams = teams || [];
    this.isSymmetric = ['versus', 'duo', 'team5'].includes(this.mode);
    this.remotes = new Map(); // id -> RemotePlayer
    this.remoteEnemies = new Map(); // id -> Enemy（对战模式）
    this.pendingContainerOpens = new Map();
    this.pendingContainerOpenTimers = new Map();
    this.pendingContainerRewards = new Map();
    this.pendingContainerCommitTimers = new Map();
    this.containerOpenRequestSeq = 0;
    this.localDeathSeq = 0;
    this.remoteDeathSeq = new Map();
    // Bot（电脑玩家）：仅房主权威驱动，?bots=0 可关闭用于 A/B 性能对比
    this.bots = [];
    this.botSeq = 0;
    this.botT = 0;
    this.botViews = new Map(); // 非房主端只读的 Bot 显示代理，不进 targets，避免假 pdmg
    this.targets = [];
    this.enemyByUid = new Map();
    this.containerById = new Map();
    this.uidSeq = 0;
    this.pendingKills = [];
    this.netT = 0;
    this.esT = 0;
    this.fxT = 0;
    this.visionT = 0;
    this.globalRevealT = 0;
    this.visionVisible = new Uint8Array(N * N);
    this.visionExplored = new Uint8Array(N * N);
    this.shroomSeq = 0;
    this.unsubs = [];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1120);
    // 雾色不能太黑：阴影锥只覆盖玩家周围 46 单位，远处地面拿不到正确阴影，
    // 雾色一黑就变成"黑洞边缘"。用深蓝把远处渐隐成城市辉光，既遮瑕疵也符合夜城。
    this.scene.fog = new THREE.FogExp2(0x1c2a3e, 0.0052);
    // 2070 年废弃新城：冷蓝地雾与霓虹色环境补光，保持视野距离可读。
    this.sky = makeSky();
    this.scene.add(this.sky);
    // 光照（threejs-materials-lighting）：夜城版。主光从"暖白太阳"降成冷蓝月光，
    // 亮度让位给两盏霓虹点光，地面不再是被太阳晒亮的草地。
    const hemi = new THREE.HemisphereLight(0x6f9fd8, 0x0d1824, 1.85);
    const neonFill = new THREE.PointLight(0x2ad0ff, 105, 130, 2);
    neonFill.position.set(-42, 18, 28);
    const magentaFill = new THREE.PointLight(0xff2d8f, 78, 110, 2);
    magentaFill.position.set(44, 14, -36);
    const sun = new THREE.DirectionalLight(0xa8c8ff, 2.0);
    sun.position.set(60, 120, 40);
    // 阴影：主光投影 + 正交阴影视锥跟随玩家（关卡远大于视锥时必须跟随）
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46;
    sc.near = 20; sc.far = 260;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.035;
    this.sun = sun;
    this.sunOffset = new THREE.Vector3(46, 88, 30);
    this.scene.add(hemi, neonFill, magentaFill, sun, sun.target);

    this.fx = new Fx(this.scene, overlayEl);
    // Side-on 2.5D is the formal default presentation. Use ?view=3d for the
    // retained free-camera fallback while the new combat framing is reviewed.
    this.sideView = new URLSearchParams(globalThis.location?.search || '').get('view') !== '3d';
    this.sideLaneCenterZ = this.sideView ? 0 : null;
    this.sideLaneHalfDepth = 3.2;
    this.sideViewHeight = 5.5;
    this.sideViewDepth = 15.5;
    if (this.sideView) {
      // The legacy procedural sky is a camera-following enclosing mesh and
      // would occlude the screen-space panorama while remaining in front of it.
      if (this.sky) this.sky.visible = false;
      // A hand-painted AI panorama gives the side camera a real stage horizon;
      // the existing 3D city remains the playable foreground.
      this.sideBackdrop = new THREE.TextureLoader().load('/assets/ai-generated/tiles/sideview-cybercity-backdrop-v1.png');
      this.sideBackdrop.colorSpace = THREE.SRGBColorSpace;
      this.scene.background = this.sideBackdrop;
    }
    this.camera = this.sideView
      ? new THREE.OrthographicCamera(-this.sideViewHeight * 16 / 18, this.sideViewHeight * 16 / 18, this.sideViewHeight / 2, -this.sideViewHeight / 2, 0.1, 400)
      : new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 400);

    buildMapData(this.matchSeed);
    this.airdropEvents = this.makeAirdropSchedule();
    buildWorld(this.scene);
    this.visionFog = makeVisionFog(this.sideView, this.sideLaneCenterZ || 0);
    this.scene.add(this.visionFog);
    this.buildExtractions();

    // 出生点：对称模式（对立/组队）红方镜像到对角基地；coop/旧 pvp 保持旧式
    const spawns = mapInfo.spawns;
    let base = spawns[slot % spawns.length];
    if (this.isSymmetric && this.team === 'red') {
      const mirror = nearestWalkable(-base.x, -base.z);
      base = { x: mirror.x, z: mirror.z };
    }
    if (this.sideView) {
      // Reuse the existing MOBA X coordinate for start-side progression, but
      // project map positions onto the blue-to-red axis and share one depth.
      base = { ...base, x: toSideLaneX(base.x, base.z), z: this.sideLaneCenterZ };
      const row = w2c(this.sideLaneCenterZ);
      for (let x = 1; x < N - 1; x++) for (let dz = -1; dz <= 1; dz++) {
        const z = row + dz;
        if (z > 0 && z < N - 1) grid[idx(x, z)] = T.GROUND;
      }
      // Old MOBA props become hidden in this stage view, so their circular
      // blockers must not remain as invisible collisions in the new lane.
      mapInfo.obstacles = [];
      setWorldSideLane(this.sideLaneCenterZ);
      for (const drop of this.airdropEvents) {
        drop.x = toSideLaneX(drop.x, drop.z);
        drop.z = this.sideLaneCenterZ;
      }
    }
    this.spawnPoint = { ...base };
    this.spawnPoint.yaw = Math.atan2(-this.spawnPoint.x, -this.spawnPoint.z);
    // 让玩家 side 跟随队伍，便于小兵弹道识别玩家阵营
    if (profile && typeof profile === 'object') profile.side = this.team;
    this.player = new Player(this, profile);
    this.player.side = this.team;
    this.player.team = this.team;
    this.model = this.player.model;
    this.targets = [this.player];

    // 敌人（仅房主生成；非房主由快照创建傀儡）
    if (this.isHost) {
      for (const c of mapInfo.camps) this.spawnCamp(c);
      let raidTurrets = mapInfo.turrets;
      if (this.sideView) {
        raidTurrets = ['blue', 'red'].map((side) => {
          const base = mapInfo.bases?.[side];
          const baseX = base ? toSideLaneX(base.x, base.z) : (side === 'blue' ? -HALF * 0.72 : HALF * 0.72);
          return mapInfo.turrets
            .filter((t) => (t.team || 'red') === side)
            .sort((a, b) => Math.abs(toSideLaneX(a.x, a.z) - baseX) - Math.abs(toSideLaneX(b.x, b.z) - baseX))[0];
        }).filter(Boolean);
      }
      for (const t of raidTurrets) {
        const tx = this.sideView ? toSideLaneX(t.x, t.z) : t.x;
        const tz = this.sideView ? this.sideLaneCenterZ : t.z;
        const tur = new Enemy(this, 'turret', tx, tz);
        // 己方塔不攻击玩家：蓝方塔属于玩家阵营
        tur.team = t.team || 'red';
        setTurretFaction(tur.model, tur.team);
        tur.friendly = tur.team === 'blue';
        if (tur.friendly) {
          tur.name = '我方防御塔';
          tur.def = { ...tur.def, dmg: 0, aggro: 0 };
          tur.dmg = 0;
          if (tur.group) tur.group.userData.friendly = true;
        } else {
          tur.name = '敌方防御塔';
        }
        this.enemies.push(tur);
      }
      for (const e of this.enemies) this.enemyByUid.set(e.uid, e);
    }
    // 容器
    for (const c of mapInfo.containers) this.addContainer(c.type, this.sideView ? toSideLaneX(c.x, c.z) : c.x, this.sideView ? this.sideLaneCenterZ : c.z, c.locked);
    for (const treasure of this.makeHiddenTreasures()) {
      this.addContainer('supply', this.sideView ? toSideLaneX(treasure.x, treasure.z) : treasure.x, this.sideView ? this.sideLaneCenterZ : treasure.z, null, 'supply', null, {
        name: treasure.name, loot: treasure.loot, gold: treasure.gold, searchTime: 2.8,
        scale: 0.76, hiddenUntilNear: 9.5,
      });
    }
    if (this.net) this.netSetup();
    this.updateCamera(0);
  }

  // 房主创建 Bot。单机也要能打人机；?bots=0 时调用方不调用本方法，帧开销为 0。
  // 位置按 5 个分工轮询；teamId 指定要补的阵营（默认给非本地玩家阵营）。
  spawnBots(count = 5, difficulty = 'normal', teamId = null) {
    if (!this.isHost || !count) return this.bots;
    const keys = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUP'];
    const tid = teamId != null ? teamId : (this.isSymmetric && this.teamId === 0 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const id = ++this.botSeq;
      const role = keys[i % keys.length];
      const bot = new Bot(this, {
        id, uid: 9000 + id, name: `人机·${role}`, role,
        teamId: tid, difficulty,
      });
      this.bots.push(bot);
    }
    this.refreshTargets();
    return this.bots;
  }

  nextUid() {
    return ++this.uidSeq;
  }

  friendlyTo(e, actor = this.player) {
    if (!e) return true;
    if (e === actor) return true;
    if (e.isRemotePlayer || e.isBot) {
      const actorId=actor?.teamId??(actor===this.player?this.teamId:null);
      const tid = e.teamId ?? this.remoteTeamId(e);
      return tid != null && actorId != null ? Number(tid) === Number(actorId) : e.team === (actor?.team||this.team);
    }
    if (e.def?.structure || e.isMinion || e.summoned) {
      const side=e.side||e.team,actorSide=actor?.team||(actor===this.player?this.team:null);
      return side&&actorSide ? side===actorSide : !!e.friendly;
    }
    return !!e.friendly;
  }

  friendlyToMe(e) { return this.friendlyTo(e,this.player); }

  remoteTeamId(e) {
    const info = this.net?.players?.find((p) => p.id === (e.remoteId ?? e.id));
    return info ? info.teamId : (e.teamId ?? null);
  }

  isEnemyPlayer(e) {
    return !!(e && (e.isRemotePlayer || e.isBot) && !this.friendlyToMe(e));
  }

  refreshTargets() {
    this.targets = [this.player, ...this.remotes.values()].filter((t) => !t.removed);
  }

  // ================= 联机 =================
  netSetup() {
    const net = this.net;
    this.fx.onCall = (name, args) => {
      if (this.fx.budget <= 0) return;
      this.fx.budget--;
      const bot = this.fx.botSource;
      net.send({ t: 'fx', n: name, a: args, bi: bot?.uid, bt: bot?.teamId });
    };
    this.unsubs.push(net.on('relay', (from, d) => this.onRelay(from, d)));
    this.unsubs.push(net.on('sys', (m) => this.onSys(m)));
    this.unsubs.push(
      net.on('closed', () => {
        if (this.state === 'ended') return;
        this.ui.warn('与服务器断开连接');
      })
    );
    for (const p of net.players) if (p.id !== net.id) this.addRemote(p);
    this.refreshTargets();
  }

  addRemote(info) {
    if (!info || info.id === this.net.id || this.remotes.has(info.id)) {
      const ex = info && this.remotes.get(info.id);
      if (ex && info.name) ex.name = info.name;
      return ex;
    }
    // 视觉：队友显示为蓝绿色 ally，敌人显示为敌对；按 teamId 判定
    const foe = this.isSymmetric ? (info.teamId != null ? info.teamId !== this.teamId : info.team !== this.team)
                                 : this.mode === 'pvp';
    const r = new RemotePlayer(this, info, !foe);
    r.teamId = info.teamId ?? null;
    r.team = info.team || 'remote';
    r.side = info.team || 'blue';
    this.remotes.set(info.id, r);
    if (foe) {
      const e = makeRemotePlayerEnemy(this, r);
      this.enemies.push(e);
      this.remoteEnemies.set(info.id, e);
    }
    this.refreshTargets();
    if (this.state === 'playing') this.ui.killFeed(`${r.name} 加入了战场`);
    return r;
  }

  removeRemote(id) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.remotes.delete(id);
    r.dispose();
    const e = this.remoteEnemies.get(id);
    if (e) {
      this.remoteEnemies.delete(id);
      e.alive = false;
      e.dying = 1;
      e.remove();
      const i = this.enemies.indexOf(e);
      if (i >= 0) this.enemies.splice(i, 1);
    }
    this.refreshTargets();
    if (this.state === 'playing') this.ui.killFeed(`${r.name} 离开了战场`);
  }

  onSys(m) {
    if (this.state === 'ended') return;
    if (m.ev === 'join' && m.player) this.addRemote(m.player);
    else if (m.ev === 'leave' && m.player) this.removeRemote(m.player.id);
    else if (m.ev === 'meta' && m.player) {
      const r = this.remotes.get(m.player.id);
      if (r) r.name = m.player.name;
    } else if (m.ev === 'host') {
      const was = this.isHost;
      this.isHost = this.net.isHost;
      if (!was && this.isHost) this.becomeHost();
    }
  }

  // 房主离开后由新房主接管敌人模拟
  becomeHost() {
    for (const e of this.enemies) {
      if (e.isRemotePlayer) continue;
      e.puppet = false;
      e.home = { x: e.pos.x, z: e.pos.z };
      e.tx = e.pos.x;
      e.tz = e.pos.z;
      e.tgt = null;
      e.retT = 0;
    }
    this.pendingKills = [];
    this.ui.toast('你已成为房主，接管战场');
  }

  onRelay(from, d) {
    if (!d || this.state === 'ended') return;
    switch (d.t) {
      case 'ps':
        this.onPs(from, d);
        break;
      case 'bs':
        this.onBs(d);
        break;
      case 'sc': {
        const remote=this.remotes.get(from);
        if(remote){
          if(d.k==='r'&&remote.heroId==='annie'&&this.isHost){
            if((remote.annieSummonReadyAt||0)>this.time)break;
            remote.annieSummonReadyAt=this.time+42;
            remote.annieSummonCast={at:this.time,consumed:false};
          }
          remote.playSkill(d.k,d.i,{extendedSpin:d.ge===1,facingYaw:Number.isFinite(d.fy)?d.fy:undefined,facingHold:Number.isFinite(d.fh)?d.fh:undefined});
        }
        break;
      }
      case 'scx': {
        this.remotes.get(from)?.cancelSkill(d.i);
        break;
      }
      case 'airdropNotice':
        if (from === this.net?.host) this.announceAirdrop(d);
        break;
      case 'sum': {
        if(!this.isHost||d.k!=='tibbers')break;
        const owner=this.remotes.get(from);
        const cast=owner?.annieSummonCast;
        if(owner?.heroId==='annie'&&cast&&!cast.consumed&&this.time-cast.at<=2.5&&Number.isFinite(d.x)&&Number.isFinite(d.z)&&dist2(owner.pos.x,owner.pos.z,d.x,d.z)<=20){
          cast.consumed=true;
          this.summonTibbers(owner,d.x,d.z,owner.augments.includes('annie_r_tibbers'));
        }
        break;
      }
      case 'airdropLand':
        if (from === this.net?.host) this.landAirdrop(d);
        break;
      case 'atk': {
        const remote=this.remotes.get(from);
        if(remote)remote.playAttack(d.i,d.h,d.s,d.a);
        break;
      }
      case 'atkc': {
        const remote=this.remotes.get(from);
        if(remote)remote.cancelAttack(d.s);
        break;
      }
      case 'es':
        this.onEs(d);
        break;
      case 'fx':
        if (this.canSeeRemoteEffect(from, d.n, d.a, d.bi, d.bt)) {
          this.fx.replay(d.n, d.a);
          // castStart marks the wind-up. Show the ultimate banner and sound
          // only on the synchronized castRelease event, after its body action.
          if(d.n==='castRelease'&&Array.isArray(d.a)&&d.a[7]==='r'){
            const heroId=d.a[6]||this.remotes.get(from)?.heroId||'ezreal';
            sfx.ultimate(heroId);
            this.ui.ultimateFlash(heroId);
          }
        }
        break;
      case 'pj':
        {
        const locked=d.ti!=null?this.enemies.find(e=>e.uid===d.ti):null;
        this.spawnProjectile({
          x: d.x, y: d.y, z: d.z, dx: d.dx, dy: d.dy, dz: d.dz,
          speed: d.sp, range: d.rg, radius: d.rd, color: d.cl, size: d.sz,
          aoe: d.ao || 0, team: d.tm, trail: d.tr || 0, trailFx:d.tf||null, homing: !!d.hm&&!!locked, tgt:locked, ghost: true, ownerId: from,
        });
        break;
        }
      case 'lb':
        this.spawnLob({ x: d.x, y: d.y, z: d.z, tx: d.tx, tz: d.tz, target:d.ti!=null?this.enemies.find(e=>e.uid===d.ti):null, time: d.tm, height: d.h, color: d.cl, size: d.sz, ghost: true, ownerId: from });
        break;
      case 'dmg':
        if (this.isHost) this.applyRelayDamage(from, d);
        break;
      case 'bca': {
        if (!this.isHost || d.to !== this.net?.id || !Number.isInteger(d.bi) || !Number.isInteger(d.hi)) break;
        const sender = this.net?.players?.find((player) => player.id === from);
        if (!sender || sender.id === this.net?.id || ![0, 1].includes(Number(sender.teamId))) break;
        const bot = this.bots?.find((candidate) => candidate.uid === d.bi);
        if (!bot || bot.teamId === sender.teamId) break;
        bot.confirmEzWHit(d.hi, from, d.ok === 1);
        break;
      }
      case 'pha': {
        if (d.to !== this.net?.id || !Number.isSafeInteger(d.li) || d.li <= 0) break;
        const pending = this.pendingPvPHitAcks.get(d.li);
        if (!pending) break;
        if (pending.targetId !== from || pending.expiresAt <= Date.now()) {
          if (pending.expiresAt <= Date.now()) this.pendingPvPHitAcks.delete(d.li);
          break;
        }
        this.pendingPvPHitAcks.delete(d.li);
        const dealt = clamp(Number(d.a) || 0, 0, pending.maxDamage);
        if (dealt > 0) this.healPlayer(dealt * pending.lifestealPct / 100, 'ls');
        break;
      }
      case 'pdmg': {
        const attacker = d.bi != null
          ? (this.botViews.get(d.bi) || { id: d.bi, name: d.n || '人机', heroId: d.bh || 'garen', teamId: d.bt, isBot: true })
          : this.remotes.get(from);
        const ownTeamId = this.net?.me?.()?.teamId ?? this.teamId;
        if (d.bi != null && (!Number.isInteger(Number(d.bi)) || ![0, 1].includes(Number(d.bt))
          || (attacker?.teamId != null && Number(attacker.teamId) !== Number(d.bt))
          || (ownTeamId != null && Number(ownTeamId) === Number(d.bt)))) break;
        if (attacker && !attacker.isBot) attacker.isRemotePlayer = true;
        const dealt = this.damagePlayer(d.a, d.ty, attacker || { name: d.n || '对手', isRemotePlayer: true }, {
          basic: !!d.b, skill: !!d.s, dot: !!d.d, skillKey: d.sk || undefined, garenQ: !!d.gq, weaponTier: d.w || 0,
          returnHealthDamage: d.bi == null && d.b === 1 && Number.isSafeInteger(d.li),
          penPct: clamp(Number(d.pn) || 0, 0, 100), mpenPct: clamp(Number(d.mn) || 0, 0, 100),
          bonusDamage: d.bi != null ? Math.max(0, Number(d.ba) || 0) : 0,
          bonusType: d.bi != null && ['phys', 'magic', 'true'].includes(d.by) ? d.by : undefined,
          cc: d.bi != null && d.cc && { kind: d.cc.k, duration: d.cc.d },
          // pdmg wire format is compact (a/t); damagePlayer expects amount/duration.
          slow: d.sl && typeof d.sl === 'object'
            ? { amount: d.sl.a, duration: d.sl.t }
            : undefined,
        });
        if (d.bi != null && Number.isInteger(d.hi) && from === this.net?.host) {
          this.net.send({ t: 'bca', to: from, bi: Number(d.bi), hi: d.hi, ok: dealt > 0 ? 1 : 0 });
        }
        if (d.bi == null && d.b === 1 && Number.isSafeInteger(d.li) && d.li > 0) {
          this.net.send({ t: 'pha', to: from, li: d.li, a: Math.max(0, Math.round(dealt)) });
        }
        break;
      }
      case 'pcc': {
        const self = this.net?.me?.();
        const sender = this.net?.players?.find((player) => player.id === from);
        const sameTeam = (self?.teamId != null && sender?.teamId != null && self.teamId === sender.teamId)
          || (self?.team && sender?.team && self.team === sender.team);
        const botAttack = d.bi != null;
        if (d.to !== this.net?.id || !sender || sender.id === this.net.id
          || (botAttack && (!Number.isInteger(Number(d.bi)) || ![0, 1].includes(Number(d.bt))
            || from !== this.net?.host || (self?.teamId != null && Number(d.bt) === Number(self.teamId))
            || (this.botViews.get(d.bi)?.teamId != null && Number(this.botViews.get(d.bi).teamId) !== Number(d.bt))))
          || (!botAttack && sameTeam)) break;
        const amount = clamp(Number(d.a) || 0, 0, d.k === 'dot' ? 500 : 0.8);
        const duration = clamp(Number(d.d) || 0, 0, d.k === 'dot' ? 10 : 5);
        if (d.k === 'slow' && amount > 0 && duration > 0) this.player.addSlow(amount, duration);
        else if (d.k === 'dot' && amount > 0 && duration > 0) {
          const type = ['phys', 'magic', 'true'].includes(d.ty) ? d.ty : 'magic';
          this.player.addDot(amount, duration, type, { name: d.n || '对手' });
        } else if (d.k === 'cc' && ['stun', 'root', 'blind', 'silence'].includes(d.c) && duration > 0) {
          this.player.cc(duration, d.c);
          if (['stun', 'root'].includes(d.c)) this.interruptExtraction('敌方英雄控制打断撤离');
        }
        break;
      }
      case 'open':
        this.onContainerOpened(d.id);
        break;
      case 'openGranted': {
        if (from !== this.net?.id) break;
        if (this.pendingContainerOpens.get(d.id) !== d.n) {
          this.net?.send({ t: 'openCancel', id: d.id, n: d.n });
          break;
        }
        this.pendingContainerOpens.delete(d.id);
        clearTimeout(this.pendingContainerOpenTimers.get(d.id));
        this.pendingContainerOpenTimers.delete(d.id);
        const c = this.containerById.get(d.id);
        if (c && !c.opened) this.openContainer(c, true, d.n);
        else this.net?.send({ t: 'openCancel', id: d.id, n: d.n });
        break;
      }
      case 'openDenied': {
        if (from !== this.net?.id) break;
        if (this.pendingContainerOpens.get(d.id) !== d.n) break;
        this.pendingContainerOpens.delete(d.id);
        clearTimeout(this.pendingContainerOpenTimers.get(d.id));
        this.pendingContainerOpenTimers.delete(d.id);
        const c = this.containerById.get(d.id);
        if (c?.opened) this.ui.toast('这个容器已被其他玩家先行搜刮');
        else if (d.reason === 'busy') this.ui.toast('队友正在开启这个容器');
        else this.ui.warn('容器锁定失败，请重新交互');
        break;
      }
      case 'openCommitted': {
        if (from !== this.net?.id) break;
        const pending = this.pendingContainerRewards.get(d.id);
        if (!pending || pending.nonce !== d.n) break;
        clearTimeout(this.pendingContainerCommitTimers.get(d.id));
        this.pendingContainerCommitTimers.delete(d.id);
        this.pendingContainerRewards.delete(d.id);
        const c = pending.container || this.containerById.get(d.id);
        if (c && !c.opened) this.finalizeContainerOpen(c, pending.prepared);
        this.resumePendingFinish();
        break;
      }
      case 'openCommitDenied': {
        if (from !== this.net?.id) break;
        const pending = this.pendingContainerRewards.get(d.id);
        if (!pending || pending.nonce !== d.n) break;
        clearTimeout(this.pendingContainerCommitTimers.get(d.id));
        this.pendingContainerCommitTimers.delete(d.id);
        this.pendingContainerRewards.delete(d.id);
        this.ui.warn('开箱租约已失效，物资未结算；请重新交互');
        this.resumePendingFinish();
        break;
      }
      case 'openStatusResult': {
        if (from !== this.net?.id) break;
        const pending = this.pendingContainerRewards.get(d.id);
        if (!pending || pending.nonce !== d.n) break;
        if (d.state === 'claimed') {
          pending.attempts = 1;
          clearTimeout(this.pendingFinishTimeout);
          this.pendingFinishTimeout = setTimeout(() => this.abandonUnknownContainerCommits(), 4000);
          this.sendContainerOpenCommit(d.id, d.n);
        } else if (d.state === 'missing') {
          this.net?.send({ t: 'openCancel', id: d.id, n: d.n });
          clearTimeout(this.pendingContainerCommitTimers.get(d.id));
          this.pendingContainerCommitTimers.delete(d.id);
          this.pendingContainerRewards.delete(d.id);
          this.ui.warn('服务端确认箱子未提交，未确认物资不计入战报');
          this.resumePendingFinish();
        }
        break;
      }
      case 'cnew':
        this.onContainerNew(d);
        break;
      case 'lootPing':
        if (Array.isArray(d.ids)) {
          for (const id of d.ids.slice(0, 3)) {
            const c = this.containerById.get(id);
            if (c && !c.opened) c.lootSignalT = Math.max(c.lootSignalT || 0, 6);
          }
          this.ui.toast('队友战利品雷达 · 补给位置已同步');
        }
        break;
      case 'lootDrop':
        if (this.isHost) {
          const remote = this.remotes.get(from);
          const x = remote?.pos?.x ?? d.x;
          const z = remote?.pos?.z ?? d.z;
          if (ITEMS[d.id] && Number(d.qty) > 0) this.spawnGroundLoot(d.id, d.qty, x + 3.2, z, from);
        }
        break;
      case 'lootGive':
        if (d.to === this.net?.id && Array.isArray(d.items)) {
          const left = this.receiveGroundLoot(d.items);
          for (const it of left) this.net.send({ t: 'lootDrop', id: it.id, qty: it.qty, x: r1(this.player.pos.x), z: r1(this.player.pos.z) });
        }
        break;
      case 'shroom':
        this.addMushroom(d.x, d.z, d.id);
        break;
      case 'shroomPop':
        this.popMushroom(d.id, false);
        break;
      case 'pdead':
        this.onPlayerDead(from, d);
        break;
      case 'pext':
        this.onPlayerExtract(from);
        break;
      default:
        break;
    }
  }

  onPs(from, d) {
    let r = this.remotes.get(from);
    if (!r) {
      const info = this.net.players.find((p) => p.id === from) || { id: from, name: '玩家' + from, hero: d.h };
      r = this.addRemote(info);
      if (!r) return;
    }
    r.apply(d);
    r.pendingDeath = false;
    const e = this.remoteEnemies.get(from);
    if (e) {
      e.maxHp = d.mh || e.maxHp;
      e.applySnap([d.x, d.z, d.y, d.hp, d.mv, d.at]);
      if (d.dd && e.alive) {
        e.hp = 0;
        e.pendingDeath = false;
        e.die();
      } else if (!d.dd && e.pendingDeath) {
        // dd=0 表示玩家仍在倒地/存活阶段；即使 hp=0，也要撤销死亡预演以便队友救援。
        e.pendingDeath = false;
        e.alive = true;
      }
      if (!d.dd && !d.dn && d.hp > 0) e.pendingKillContext = null;
      e.downed = !!d.dn;
    }
  }

  onEs(d) {
    if (this.isHost) return;
    if (d.tl != null) this.timeLeft = d.tl;
    if (d.tm != null) this.time = Math.max(this.time, d.tm);
    this.flags.baron = !!(d.fl & 1);
    if (this.state === 'playing' && d.tl != null && d.tl <= 0) {
      this.player.interruptSkillWindups?.();
      this.player.dead = true;
      this.player.hp = 0;
      this.finish('timeout');
      return;
    }
    const seen = new Set();
    for (const s of d.l) {
      const uid = s[0];
      seen.add(uid);
      let e = this.enemyByUid.get(uid);
      if (!e || !e.alive) {
        e = this.spawnPuppet(s[1], s[2], s[3], uid, s[8] || '', s[9] === 1);
        if (!e) continue;
      }
      if (s[8]) {
        e.side = s[8];
        e.team = s[8];
        e.summoned=!!s[10];
        e.friendly=e.summoned?(e.side||e.team)===this.team:s[9]===1;
      }
      e.applySnap([s[2], s[3], s[4], s[5], s[6], s[7]]);
    }
    for (const [uid, e] of this.enemyByUid) {
      if (seen.has(uid) || !e.alive) continue;
      e.seenT += 0.125;
      if (e.seenT > 1.5) {
        e.die();
        this.enemyByUid.delete(uid);
      }
    }
    if (d.kl && d.kl.length) this.onKillList(d.kl);
  }

  spawnPuppet(typeIdx, x, z, uid, side = '', friendly = false) {
    const defId = ENEMY_TYPES[typeIdx] || ENEMY_TYPES[0];
    const e = new Enemy(this, defId, x, z, { puppet: true, uid, minion: defId === 'minion', side, team: side, friendly });
    this.enemies.push(e);
    this.enemyByUid.set(uid, e);
    return e;
  }

  onKillList(list) {
    for (const [uid, killer] of list) {
      const e = this.enemyByUid.get(uid);
      if (!e) continue;
      this.enemyByUid.delete(uid);
      if (!e.alive) continue;
      if (killer === this.net.id) this.killEnemy(e);
      else {
        e.die();
        this.ui.killFeed(`${this.net.nameOf(killer)} 击杀了 ${e.name}`, e.def.hero || e.def.boss ? 'hero' : '');
      }
    }
  }

  // 房主接收非房主玩家造成的伤害（只做抗性结算与击杀）
  applyRelayDamage(from, d) {
    const e = this.enemyByUid.get(d.u);
    if (!e || !e.alive || e.puppet || e.isRemotePlayer) return;
    const attacker=this.remotes.get(from);
    if(attacker&&this.friendlyTo(e,attacker))return;
    let dmg = d.a;
    if (d.ty === 'phys') dmg *= 100 / (100 + Math.max(0, e.armor * (1 - clamp(Number(d.pn) || 0, 0, 100) / 100)));
    else if (d.ty === 'magic') dmg *= 100 / (100 + Math.max(0, e.mr * (1 - clamp(Number(d.mn) || 0, 0, 100) / 100)));
    dmg = Math.max(1, Math.round(dmg));
    if (e.shield > 0) {
      const ab = Math.min(e.shield, dmg);
      e.shield -= ab;
      dmg -= ab;
    }
    e.hp -= dmg;
    e.lastHitT = 0;
    e.aggroT = Math.max(e.aggroT, 8);
    const r = this.remotes.get(from);
    if (r && !r.dead) {
      e.addThreat?.(r, THREAT.PLAYER_BASIC, 'player');
      e.retT = 0;
    }
    this.alertCamp(e);
    if (e.hp <= 0) this.killEnemy(e, from);
  }

  // 对远端玩家造成伤害：转发给对方客户端结算
  getAttackTier(equip) { return attackTier(equip || this.player.equip); }
  getDefenseTier(equip) { return defenseTier(equip || this.player.equip); }

  damageTarget(target, amount, type, src, opts = {}) {
    if (!target || target === this.player) return this.damagePlayer(amount, type, src, opts);
    if (target.dead) return 0;
    const hit = this.applyAugmentHit(target, amount, opts, src || this.player);
    amount = this.scaleAugmentDamage(target, hit.amount, hit.opts, src || this.player);
    opts = hit.opts;
    if (hit.color) this.fx.ring(target.pos.x, target.pos.z, 0.3, 1.65, 0.28, hit.color);
    if (target.isBot && target.bot) {
      const deferLifesteal = src === this.player && opts.basic && (src.stats?.ls || 0) > 0;
      const healthResult = deferLifesteal ? { healthLost: 0 } : null;
      const dealt = target.bot.damage(amount, type, src, {
        ...opts, penPct: src?.stats?.pen || 0, mpenPct: src?.stats?.mpen || 0,
        weaponTier: this.getAttackTier(src?.equip), defenseTier: this.getDefenseTier(target.bot.core.equip),
        healthResult,
      });
      if (src === this.player) this.hitFeedback(target, dealt, type, !!opts.crit, deferLifesteal ? { ...opts, deferLifesteal: true } : opts);
      if (healthResult?.healthLost > 0) this.healPlayer(healthResult.healthLost * src.stats.ls / 100, 'ls');
      return dealt;
    }
    const targetId = target.id ?? target.remoteId;
    // Never emit an untargeted pdmg packet: the server interprets a missing
    // `to` as a room broadcast, which would fan a Bot AoE hit out to teammates.
    if (!target.isRemotePlayer || targetId == null || !this.remotes.has(targetId)) return 0;
    let lifestealHitId;
    if (src === this.player && opts.basic && (src.stats?.ls || 0) > 0) {
      const now = Date.now();
      for (const [id, pending] of this.pendingPvPHitAcks) {
        if (pending.expiresAt <= now) this.pendingPvPHitAcks.delete(id);
      }
      while (this.pendingPvPHitAcks.size >= 128) {
        this.pendingPvPHitAcks.delete(this.pendingPvPHitAcks.keys().next().value);
      }
      lifestealHitId = ++this.pvpHitAckSeq;
      this.pendingPvPHitAcks.set(lifestealHitId, {
        targetId,
        lifestealPct: src.stats.ls,
        maxDamage: Math.ceil(Math.max(0, amount) * 2.55 + 2),
        expiresAt: now + 5000,
      });
      opts = { ...opts, deferLifesteal: true };
    }
    this.net.send({
      t: 'pdmg', to: targetId, a: Math.round(amount), ty: type,
      n: (src && src.name) || '虚空', b: opts.basic ? 1 : 0, s: opts.skill ? 1 : 0, d: opts.dot ? 1 : 0, w: this.getAttackTier(src?.equip),
      bi: src?.isBot ? (src.remoteId ?? src.botId ?? src.id) : undefined,
      bh: src?.isBot ? src.heroId : undefined,
      bt: src?.isBot ? src.teamId : undefined,
      hi: src?.isBot && Number.isInteger(opts.botHitId) ? opts.botHitId : undefined,
      ba: src?.isBot && Number(opts.bonusDamage) > 0 ? Math.round(Number(opts.bonusDamage)) : undefined,
      by: src?.isBot && Number(opts.bonusDamage) > 0 ? (opts.bonusType || 'magic') : undefined,
      sk: opts.skillKey || undefined, gq: opts.garenQ ? 1 : 0,
      li: lifestealHitId,
      cc: src?.isBot && opts.cc && { k: opts.cc.kind, d: clamp(Number(opts.cc.duration) || 0, 0, 5) },
      pn: clamp(Number(src?.stats?.pen) || 0, 0, 100), mn: clamp(Number(src?.stats?.mpen) || 0, 0, 100),
      sl: opts.slow && { a: clamp(Number(opts.slow.amount) || 0, 0, 0.8), t: clamp(Number(opts.slow.duration) || 0, 0, 5) },
    });
    // Remote PvP used to bypass hitFeedback/procOnHit entirely. Run local attacker
    // procs once after sending the base hit; proc damage uses noProc to avoid loops.
    if (src === this.player) {
      if (opts.basic) this.basicHitFx(target, src.hero?.accent || 0xffd9a0, src, false);
      this.hitFeedback(target, amount, type, !!opts.crit, opts);
    }
    return amount;
  }

  // 友军被攻击时，附近 12 单位内的友军对攻击者产生保护仇恨（+40）
  applyProtectThreat(src, target) {
    if (!src || !target) return;
    const tx = target.pos.x, tz = target.pos.z;
    const targetTeam = target.side || target.team;
    for (const e of this.enemies) {
      if (!e.alive || e === target || !e.threat) continue;
      const et = e.side || e.team;
      if (!targetTeam || !et || et !== targetTeam) continue;
      if (dist2(e.pos.x, e.pos.z, tx, tz) <= 12) e.addThreat?.(src, THREAT.PROTECT, 'protect');
    }
  }

  // 敌对单位之间的伤害（小兵打小兵 / 小兵打塔 / 塔打小兵）。
  // 以前 damageTarget 只会把伤害发给"联机对手玩家"，导致两条兵线撞上了也互相不掉血。
  damageUnit(src, target, amount, type, opts = {}) {
    if (!target || !amount) return 0;
    if (target === this.player) return this.damagePlayer(amount, type, src, opts);
    if (target.isRemotePlayer) return this.damageTarget(target, amount, type, src, opts);
    if (!target.alive || target.removed) return 0;
    // 防御塔打小兵（用户要求）：普通兵 1 下死、炮兵 3 下死。
    // 按 maxHp 比例真伤，最后一发直接扣剩余血量，消除取整造成的 1 血残留。
    if (opts.towerMinion && src?.def?.structure && target.isMinion) {
      const hits = target.minionKind === 'cannon' ? 3 : 1;
      target._turretHitCount = (target._turretHitCount || 0) + 1;
      amount = (hits === 1 || target._turretHitCount >= hits) ? target.hp : target.maxHp / hits;
      type = 'true';
      opts = { ...opts, tower: false, towerStack: 0 };
    }
    const armor = type === 'phys' ? (target.armor || 0) : type === 'magic' ? (target.mr || 0) : 0;
    const dmg = Math.max(1, Math.round(amount * 100 / (100 + Math.max(0, armor))));
    target.hp -= dmg;
    if (opts.slow && typeof target.addSlow === 'function') {
      target.addSlow(clamp(Number(opts.slow.amount) || 0, 0, 0.8), clamp(Number(opts.slow.duration) || 0, 0, 5));
    }
    target.lastHitT = 0;
    // 仇恨：任何来源（含塔）打单位都写入仇恨；附近友军获得保护仇恨
    if (src && src !== target) {
      target.addThreat?.(src, threatFromSource(src, this.player, opts), 'damage');
      this.applyProtectThreat(src, target);
    }
    if (target.hp <= 0) {
      // 单位互砍（兵线对撞、塔打小兵）不是玩家击杀。传 'world' 阻止单机模式下
      // 玩家挂机白拿红兵金币/经验，以及己方塔被拆还发奖励。
      this.killEnemy(target, 'world');
      return dmg;
    }
    // 伤害数字：小兵/塔也看得见在掉血
    if (type === 'phys' || type === 'magic') {
      this.fx.text(target.pos.x, (target.height || 2) * 0.85, target.pos.z, String(dmg), opts.basic ? 'dmg' : type);
    }
    if(opts.basic){
      const tint=target.isMinion?0xffb35c:target.def?.hero?0xb44cff:0x9ec5ff;
      this.fx.particles.burst(target.pos.x,Math.max(.55,(target.height||2)*.52),target.pos.z,tint,6,4,.24,5);
      if(target.isMinion)sfx.minionHit(type);else if(target.def?.boss)sfx.bossHit(type);else sfx.monsterHit(type);
    }
    return dmg;
  }

  onContainerNew(d) {
    if (this.isHost || this.containerById.has(d.id)) return;
    this.addContainer(d.ty, d.x, d.z, null, d.tb, d.id, { name: d.n, searchTime: d.st, scale: d.sc, rot: d.rt, opened: !!d.op, loot: d.lo || [], gold: d.g || 0 });
  }

  onContainerOpened(id) {
    const c = this.containerById.get(id);
    if (!c) return;
    if (c.type === 'itemdrop') { this.removeContainer(c); return; }
    if (c.opened) return;
    c.opened = true;
    c.foreign = true; // 战利品归开箱者
    c.loot = [];
  }

  onPlayerDead(from, d) {
    const r = this.remotes.get(from);
    if (!r) return;
    const killer = d.k != null
      ? (this.remotes.get(d.k) || this.botViews.get(d.k) || this.bots.find((bot) => bot.uid === d.k))
      : null;
    const deathSeq = Number(d.q);
    if (Number.isInteger(deathSeq) && deathSeq > 0) {
      if (deathSeq <= (this.remoteDeathSeq.get(from) || 0)) return;
      this.remoteDeathSeq.set(from, deathSeq);
    }
    r.dead = true;
    r.pendingDeath = false;
    r.hp = 0;
    const e = this.remoteEnemies.get(from);
    const killContext = e?.pendingKillContext || null;
    if (e) e.pendingKillContext = null;
    if (e && (e.alive || e.pendingDeath) && typeof e.die === 'function') {
      e.hp = 0;
      e.pendingDeath = false;
      e.downed = false;
      e.alive = true;
      e.die();
    }
    if (this.net && d.k === this.net.id) {
      this.stats.kills++;
      this.stats.heroKills++;
      this.player.gainXp(160);
      if (this.player.augments.includes('kill_feed')) {
        this.healPlayer(this.player.maxHp * 0.06, 'heal');
        this.player.raidGold += 25;
        this.fx.text(r.pos.x, 3.1, r.pos.z, '击杀回充 · +25', 'buff');
      }
      if (killContext?.attackerId === this.net.id) {
        if (killContext.garenQ && this.player.augments.includes('garen_q_overdrive')) {
          this.player.cd.q = Math.max(0, this.player.cd.q - this.player.cdMax.q * 0.5);
          this.player.removeBuff('garenQ');
          this.fx.text(this.player.pos.x, 2.5, this.player.pos.z, '审判超载', 'buff');
        }
        if (killContext.heroId === 'annie' && killContext.skillKey === 'q' && this.player.augments.includes('annie_q_spark')) {
          this.player.cd.q = 0;
          this.player.mp = Math.min(this.player.maxMp, this.player.mp + 20);
          this.fx.text(this.player.pos.x, 2.6, this.player.pos.z, '余烬回响', 'buff');
        }
        if (killContext.heroId === 'pyke' && killContext.skillKey === 'r' && this.player.augments.includes('pyke_r_execute')) {
          this.player.cd.r *= 0.7;
          this.fx.text(this.player.pos.x, 2.6, this.player.pos.z, '深渊收割', 'buff');
        }
      }
      this.heroKillAnnounce({ name: r.name, def: { hero: true } });
      this.ui.killFeed(`你 击杀了 ${r.name}`, 'hero');
    } else {
      this.ui.killFeed(killer ? `${killer.name} 击杀了 ${r.name}` : `${r.name} 已阵亡`, 'hero');
    }
    // PvP 遗骸：身上有装备/背包才生成，空的就不给（用户要求"没装备就摸不到东西"）
    const drop = Array.isArray(d.dr) ? d.dr.filter((it) => it && it.id) : [];
    // PvP 遗骸由房主分配唯一容器 ID 并通过 cnew 广播；非房主只接收广播，
    // 避免每个客户端各自按本地序列造箱后再把不同容器映射到同一 ID。
    if (drop.length && this.mode === 'pvp' && this.isHost) {
      const cx = d.x != null ? d.x : r.pos.x, cz = d.z != null ? d.z : r.pos.z;
      // PvP 赏金：与死者携带价值挂钩，上限 400；开箱时只结算一次（存 c.gold）。
      // 修掉"遗骸被精英表重 roll"后，这是 PvP 唯一的现金激励。
      const carried = drop.reduce((s, it) => s + (ITEMS[it.id]?.price || 0) * (it.qty || 1), 0);
      const bounty = Math.min(400, Math.round(carried * 0.3));
      const c = this.addContainer('corpse', cx, cz, null, null, null, {
        broadcast: true,
        name: `${r.name} 的遗骸`,
        scale: 0.75,
        searchTime: 1.8,
        gold: bounty,
        loot: drop.map((it) => ({ id: it.id, qty: it.qty || 1 })),
      });
      // 容器战利品按"死者真实携带"生成，不重新 roll
      c.loot = drop.map((it) => ({ id: it.id, qty: it.qty || 1 }));
      c.ownerPid = from;
      this.heroCorpses = this.heroCorpses || new Map();
      this.heroCorpses.set(from, c);
      this.ui.killFeed(`${r.name} 的遗骸可以被搜刮了`, 'hero');
    }
  }

  // 玩家复活后清掉他的遗骸（没被搜完的东西一并消失，避免无限刷）
  clearHeroCorpse(pid) {
    if (!this.heroCorpses) return;
    const c = this.heroCorpses.get(pid);
    if (!c) return;
    this.heroCorpses.delete(pid);
    this.removeContainer(c);
  }

  removeContainer(c) {
    const i = this.containers.indexOf(c);
    if (i >= 0) this.containers.splice(i, 1);
    if (this.containerById.get(c.id) === c) this.containerById.delete(c.id);
    if (c.model && c.model.group) {
      this.scene.remove(c.model.group);
      c.model.group.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) m.dispose?.();
      });
    }
  }

  onPlayerExtract(from) {
    const r = this.remotes.get(from);
    if (!r) return;
    r.extracted = true;
    this.ui.killFeed(`${r.name} 已成功撤离`);
  }

  sendPs() {
    const p = this.player;
    this.net.send({
      t: 'ps', x: r1(p.pos.x), z: r1(p.pos.z), y: r2(p.yaw), hp: Math.round(Math.max(0, p.hp)), mh: Math.round(p.maxHp),
      lv: p.level, mv: p.moving ? 1 : 0, at: r2(p.atkAnim), dd: p.dead ? 1 : 0, dn: p.downed ? 1 : 0, st: p.stealthed ? 1 : 0, ch: p.channel ? 1 : 0,
      ap: Math.round(p.stats.ap||0),
      jh: r2(p.pos.y || 0), sp: r2(p.motion?.speed || 0), vy: r2(p.motion?.vy || 0),
      k: this.stats.kills, h: p.heroId, ar: defenseTier(p.equip),
      ti: this.teamId, tm: this.team,
      ag: p.augments.slice(), bl: p.augmentBloodlineStacks || 0,
    });
  }

  // Bot 快照（8Hz，仅房主发送）。与 ps/es 分开，避免把 Bot 混进真人玩家列表。
  sendBs() {
    if (!this.net || !this.bots.length) return;
    this.net.send({
      t: 'bs', tm: r1(this.time), tl: Math.round(this.timeLeft),
      l: this.bots.map((b) => b.snapshot()),
    });
  }

  onBs(d) {
    if (this.isHost) return;
    for (const s of d.l || []) {
      if (s.i == null) continue;
      let r = this.botViews.get(s.i);
      if (!r) {
        r = new RemotePlayer(this, {
          id: s.i, hero: s.h, name: s.n || '人机', isBot: true,
          team: s.tm || 'red', teamId: s.ti ?? 1,
        });
        this.botViews.set(s.i, r);
      }
      r.apply(s);
      if (!r.botSnapshotInitialized) {
        r.botSkillSeq = Number.isInteger(s.cs) ? s.cs : 0;
        r.botCancelledSkillSeq = Number.isInteger(s.cx) ? s.cx : 0;
        r.botSnapshotInitialized = true;
      } else {
        if (Number.isInteger(s.cs) && s.cs > (r.botSkillSeq || 0) && ['q', 'w', 'e', 'r'].includes(s.ck)) {
          r.botSkillSeq = s.cs;
          r.playSkill(s.ck, s.cs);
          sfx.skill('cast');
        }
        if (Number.isInteger(s.cx) && s.cx > (r.botCancelledSkillSeq || 0)) {
          r.botCancelledSkillSeq = s.cx;
          r.cancelSkill(s.cx);
        }
      }
    }
  }

  sendEs() {
    const l = [];
    for (const e of this.enemies) {
      if (!e.alive || e.isRemotePlayer) continue;
      if (!this.enemyByUid.has(e.uid)) this.enemyByUid.set(e.uid, e);
      l.push([e.uid, TYPE_INDEX[e.defId] || 0, r1(e.pos.x), r1(e.pos.z), r2(e.yaw), Math.round(e.hp), e.moving ? 1 : 0, r2(e.atkAnim), e.side || (e.def?.structure ? e.team : ''), e.friendly ? 1 : 0, e.summoned ? 1 : 0]);
    }
    const msg = { t: 'es', l, tl: Math.round(this.timeLeft), tm: r1(this.time), fl: this.flags.baron ? 1 : 0 };
    if (this.pendingKills.length) {
      msg.kl = this.pendingKills;
      this.pendingKills = [];
    }
    this.net.send(msg);
  }


  // ---------- 生成 ----------
  spawnCamp(c) {
    const campDef = this.sideView
      ? { ...c, x: c._sideProjected ? c.x : toSideLaneX(c.x, c.z), z: this.sideLaneCenterZ, _sideProjected: true }
      : c;
    const camp = { members: [], def: campDef };
    if (c.boss) {
      const e = new Enemy(this, c.type, campDef.x, campDef.z, { camp });
      camp.members.push(e);
      this.enemies.push(e);
      return;
    }
    for (let i = 0; i < c.n; i++) {
      const a = (i / c.n) * Math.PI * 2 + 0.6;
      const r = c.n === 1 ? 0 : 3.2;
      const type = c.alpha && i === 0 ? 'wolf_alpha' : c.type;
      const e = new Enemy(this, type, campDef.x + Math.cos(a) * r, campDef.z + Math.sin(a) * r, { camp });
      camp.members.push(e);
      this.enemies.push(e);
    }
  }

  addContainer(type, x, z, locked = null, table = null, id = null, opts = {}) {
    if (this.sideView) z = this.sideLaneCenterZ;
    const containerId = id != null ? id : this.containerSeq++;
    if (this.containerById.has(containerId)) return this.containerById.get(containerId);
    if (typeof containerId === 'number') this.containerSeq = Math.max(this.containerSeq, containerId + 1);
    const cfg = CONTAINERS[type] || CONTAINERS.supply;
    const size = type === 'corpse' ? 0.72 : type === 'baron' ? 1.35 : 1;
    const model = type === 'itemdrop' && opts.loot?.[0]?.id
      ? this.makeGroundItemModel(opts.loot[0].id)
      : type === 'airdrop'
        ? makeAirdropPod({ color: cfg.color, glow: cfg.glow, size })
      : makeContainer({ color: cfg.color, glow: cfg.glow, size });
    if (type === 'airdrop') {
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(.22, .8, 30, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffa642, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      beacon.position.y = 16.2;
      model.group.add(beacon);
    }
    model.group.position.set(x, 0, z);
    model.group.rotation.y = opts.rot != null ? opts.rot : Math.random() * Math.PI * 2;
    this.scene.add(model.group);
    const c = {
      id: containerId,
      type,
      name: opts.name || cfg.name,
      table: table || cfg.table,
      searchTime: opts.searchTime || cfg.searchTime,
      x, z, locked, opened: !!opts.opened, foreign: false,
      gold: opts.gold || 0,
      loot: (opts.loot || []).map((it) => ({ id: it.id, qty: it.qty || 1 })), model, anim: opts.opened ? 1 : 0,
      hiddenUntilNear: opts.hiddenUntilNear || 0,
    };
    if (opts.scale) c.model.group.scale.setScalar(opts.scale);
    this.containers.push(c);
    this.containerById.set(c.id, c);
    this.applyLootTier(c);
    if (this.net && this.isHost && opts.broadcast) {
      this.net.send({ t: 'cnew', id: c.id, ty: type, x: r1(x), z: r1(z), n: c.name, tb: c.table, st: c.searchTime, sc: opts.scale || 1, rt: r2(model.group.rotation.y), op: c.opened ? 1 : 0, lo: c.loot, g: c.gold });
    }
    return c;
  }

  // A dropped item is represented by a small 3D silhouette instead of another supply crate.
  makeGroundItemModel(id) {
    const item = ITEMS[id] || { type: 'mat', name: '战利品', rarity: 'common' };
    const motif = itemMotifFor(item);
    const color = parseInt((RARITY[item.rarity]?.color || '#b9c7da').slice(1), 16);
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x69798c, metalness: 0.78, roughness: 0.28 });
    const body = new THREE.MeshStandardMaterial({ color, metalness: 0.38, roughness: 0.3, emissive: color, emissiveIntensity: 0.32 });
    const gem = new THREE.MeshStandardMaterial({ color: 0xe8fbff, metalness: 0.1, roughness: 0.16, emissive: color, emissiveIntensity: 1.35 });
    const add = (geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    if (item.type === 'cons' || motif === 'potion') {
      add(new THREE.CylinderGeometry(0.22, 0.3, 0.58, 8), body, 0, 0.34, 0);
      add(new THREE.CylinderGeometry(0.13, 0.16, 0.16, 8), metal, 0, 0.71, 0);
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 8), gem, 0, 0.84, 0);
      add(new THREE.BoxGeometry(0.28, 0.13, 0.035), metal, 0, 0.35, 0.27);
    } else if (['sword', 'bloodSword', 'dual', 'dagger', 'trident'].includes(motif)) {
      const blade = new THREE.Shape();
      blade.moveTo(-0.12, 0); blade.lineTo(0.12, 0); blade.lineTo(0.075, 0.78); blade.lineTo(0, 1.02); blade.lineTo(-0.075, 0.78); blade.closePath();
      const bladeMesh = add(new THREE.ExtrudeGeometry(blade, { depth: 0.045, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: 0.025, bevelThickness: 0.025 }), body, 0, 0.07, 0, -Math.PI / 2, 0, -0.1);
      bladeMesh.scale.setScalar(0.78);
      add(new THREE.BoxGeometry(0.52, 0.08, 0.12), metal, 0, 0.17, 0.03, 0, 0, -0.1);
      add(new THREE.CylinderGeometry(0.075, 0.09, 0.34, 7), metal, 0, 0.08, 0.03, 0, 0, -0.1);
      add(new THREE.OctahedronGeometry(0.13, 0), gem, 0, 0.38, 0.045);
    } else if (['bow', 'crossbow'].includes(motif)) {
      add(new THREE.TorusGeometry(0.42, 0.055, 7, 18, Math.PI), body, 0, 0.34, 0, 0, 0, Math.PI / 2);
      add(new THREE.BoxGeometry(0.1, 0.82, 0.12), metal, 0, 0.36, 0);
      add(new THREE.CylinderGeometry(0.025, 0.025, 0.76, 5), gem, 0, 0.36, 0.035, 0, 0, Math.PI / 2);
      add(new THREE.OctahedronGeometry(0.12, 0), gem, 0, 0.83, 0);
    } else if (['berserkerBoot', 'sorcererBoot', 'steelBoot', 'mercuryBoot'].includes(motif)) {
      add(new THREE.BoxGeometry(0.34, 0.5, 0.38), body, -0.03, 0.3, -0.08, 0, 0, -0.12);
      add(new THREE.BoxGeometry(0.7, 0.2, 0.44), body, 0.14, 0.12, 0.13, 0, 0, -0.03);
      add(new THREE.BoxGeometry(0.42, 0.08, 0.48), metal, 0.12, 0.08, 0.12);
      add(new THREE.OctahedronGeometry(0.13, 0), gem, 0, 0.42, 0.12);
    } else if (['shield', 'armor', 'helm', 'cloak'].includes(motif)) {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.58); shape.lineTo(0.42, 0.42); shape.lineTo(0.38, 0.04); shape.lineTo(0, -0.28); shape.lineTo(-0.38, 0.04); shape.lineTo(-0.42, 0.42); shape.closePath();
      add(new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.035, bevelThickness: 0.035 }), body, 0, 0.38, 0, -0.22, 0, 0);
      add(new THREE.OctahedronGeometry(0.18, 0), gem, 0, 0.48, 0.11);
      add(new THREE.TorusGeometry(0.32, 0.025, 5, 20), metal, 0, 0.39, 0.14, 0, 0, 0.1);
    } else if (['fang'].includes(motif)) {
      add(new THREE.ConeGeometry(0.2, 0.78, 7), body, 0, 0.38, 0, 0, 0, Math.PI);
      add(new THREE.ConeGeometry(0.1, 0.42, 7), gem, 0, 0.17, 0.02, 0, 0, Math.PI);
      add(new THREE.TorusGeometry(0.2, 0.035, 5, 16), metal, 0, 0.63, 0);
    } else if (motif === 'feather' || motif === 'leaf') {
      add(new THREE.SphereGeometry(0.16, 7, 5), body, 0, 0.32, 0, 0, 0, 0.65);
      add(new THREE.ConeGeometry(0.19, 0.68, 6), body, 0, 0.54, 0, 0, 0, Math.PI / 2.7);
      add(new THREE.CylinderGeometry(0.025, 0.035, 0.72, 5), metal, 0, 0.38, 0.05, 0, 0, Math.PI / 2.7);
    } else if (motif === 'ring') {
      add(new THREE.TorusGeometry(0.37, 0.085, 8, 24), metal, 0, 0.17, 0, Math.PI / 2.2, 0.25, 0);
      add(new THREE.OctahedronGeometry(0.2, 0), gem, 0.28, 0.48, 0);
    } else if (motif === 'book' || motif === 'scroll') {
      add(new THREE.BoxGeometry(0.62, 0.12, 0.78), body, 0, 0.14, 0, 0.1, 0, -0.12);
      add(new THREE.BoxGeometry(0.045, 0.1, 0.72), metal, 0, 0.21, 0, 0.1, 0, -0.12);
      add(new THREE.OctahedronGeometry(0.12, 0), gem, 0, 0.27, 0.28);
    } else if (motif === 'coin' || motif === 'plate' || motif === 'badge') {
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.1, motif === 'plate' ? 6 : 12), metal, 0, 0.15, 0, Math.PI / 2.6, 0, 0.16);
      add(new THREE.CylinderGeometry(0.32, 0.32, 0.12, motif === 'plate' ? 6 : 12), body, 0, 0.17, 0, Math.PI / 2.6, 0, 0.16);
      add(new THREE.OctahedronGeometry(0.13, 0), gem, 0, 0.43, 0.08);
    } else if (motif === 'eye' || motif === 'orb') {
      add(new THREE.SphereGeometry(0.38, 12, 8), body, 0, 0.38, 0);
      add(new THREE.SphereGeometry(0.17, 10, 8), gem, 0, 0.4, 0.31);
      add(new THREE.TorusGeometry(0.48, 0.045, 6, 24), metal, 0, 0.38, 0, Math.PI / 2.4, 0, 0.2);
    } else if (motif === 'trophy') {
      add(new THREE.CylinderGeometry(0.3, 0.42, 0.18, 8), metal, 0, 0.09, 0);
      add(new THREE.CylinderGeometry(0.1, 0.13, 0.32, 7), metal, 0, 0.33, 0);
      add(new THREE.ConeGeometry(0.37, 0.52, 8), body, 0, 0.72, 0, Math.PI, 0, 0);
      add(new THREE.TorusGeometry(0.4, 0.055, 6, 16, Math.PI), metal, 0, 0.79, 0, 0, 0, Math.PI);
      add(new THREE.OctahedronGeometry(0.13, 0), gem, 0, 0.9, 0);
    } else if (motif === 'hammer' || motif === 'axe') {
      add(new THREE.CylinderGeometry(0.055, 0.075, 0.8, 7), metal, 0, 0.39, 0, 0, 0, 0.12);
      add(new THREE.BoxGeometry(0.58, 0.32, 0.28), body, 0.08, 0.74, 0, 0, 0, -0.12);
      add(new THREE.OctahedronGeometry(0.14, 0), gem, 0.08, 0.74, 0.16);
    } else if (motif === 'crown') {
      add(new THREE.CylinderGeometry(0.4, 0.46, 0.14, 10), metal, 0, 0.17, 0);
      add(new THREE.CylinderGeometry(0.3, 0.42, 0.32, 8, 1, true), body, 0, 0.37, 0);
      for (const [x, z] of [[-0.32,0],[0,0.16],[0.32,0]]) add(new THREE.OctahedronGeometry(0.12, 0), gem, x, 0.62, z);
    } else if (motif === 'key') {
      add(new THREE.TorusGeometry(0.19, 0.065, 7, 18), metal, 0, 0.48, 0);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.58, 6), body, 0, 0.19, 0, 0, 0, Math.PI / 2.3);
      add(new THREE.BoxGeometry(0.25, 0.08, 0.08), metal, 0.24, 0.05, 0);
      add(new THREE.OctahedronGeometry(0.12, 0), gem, 0, 0.48, 0.02);
    } else if (motif === 'staff' || motif === 'gauntlet' || motif === 'hourglass') {
      add(new THREE.CylinderGeometry(0.055, 0.09, 0.8, 7), metal, 0, 0.39, 0, 0, 0, 0.12);
      add(new THREE.OctahedronGeometry(0.26, 1), body, 0.08, 0.83, 0);
      add(new THREE.OctahedronGeometry(0.12, 0), gem, 0.08, 0.83, 0.16);
      add(new THREE.TorusGeometry(0.32, 0.035, 6, 20), metal, 0.08, 0.83, 0, 0, 0, Math.PI / 2);
    } else {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(item.type === 'trophy' ? 0.46 : 0.36, 1), body);
      crystal.position.set(0, 0.34, 0); crystal.scale.y = 1.3; crystal.rotation.set(0.3, 0.45, 0.16); crystal.castShadow = true; group.add(crystal);
      add(new THREE.OctahedronGeometry(0.15, 0), gem, 0, 0.47, 0.12);
      add(new THREE.TorusGeometry(0.46, 0.035, 6, 24), metal, 0, 0.2, 0, Math.PI / 2.7, 0, 0);
    }
    const glowMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, transparent: true, opacity: 0.84 });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.045, 6, 28), glowMat);
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.045; group.add(halo);
    group.scale.setScalar(0.78);
    return { group, parts: { glowMat, halo } };
  }


  buildExtractions() {
    // 对称模式红方以蓝方泉水为撤离目标（蓝方仍是敌方泉水），实现双方对角推进
    this.extractId = (this.isSymmetric && this.team === 'red') ? 'blueFountain' : 'enemyFountain';
    this.homeBase = mapInfo.bases?.[this.team] || mapInfo.bases?.blue;
    this.extractions = EXTRACTIONS.map((ex) => {
      const mapPos = mapInfo.extractions[this.extractId] || mapInfo.extractions[ex.id];
      const pos = this.sideView ? { x: toSideLaneX(mapPos.x, mapPos.z), z: this.sideLaneCenterZ } : mapPos;
      const exInfo = ex.id === 'enemyFountain' && this.extractId === 'blueFountain'
        ? { ...ex, name: '蓝方泉水', desc: '抵达蓝方泉水并守住撤离引导 · 渡资 500 金币', color: 0xff8a4a }
        : ex;
      const g = new THREE.Group();
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 5.6, 30, 32, 1, true),
        new THREE.MeshBasicMaterial({ color: ex.color, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      pillar.position.y = 15;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(5.6, 6.1, 48),
        new THREE.MeshBasicMaterial({ color: ex.color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.45;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.35, 60, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: ex.color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      beam.position.y = 30;
      const portal = new THREE.Group();
      const metal = new THREE.MeshStandardMaterial({ color: 0x334154, roughness: .42, metalness: .58 });
      const light = new THREE.MeshStandardMaterial({ color: ex.color, emissive: ex.color, emissiveIntensity: 1.15, roughness: .25, metalness: .12 });
      const gate = new THREE.Mesh(new THREE.TorusGeometry(3.05, .19, 10, 48), metal);
      gate.position.set(0, 3.5, 0); portal.add(gate);
      const innerGate = new THREE.Mesh(new THREE.TorusGeometry(2.72, .055, 8, 48), light);
      innerGate.position.set(0, 3.5, .015); portal.add(innerGate);
      const sideRing = new THREE.Mesh(new THREE.TorusGeometry(2.7, .075, 8, 40), light);
      sideRing.position.set(0, 3.5, 0); sideRing.rotation.y = Math.PI / 2; portal.add(sideRing);
      const pylons = [];
      for (const [x, z] of [[-3.55,-3.55],[3.55,-3.55],[-3.55,3.55],[3.55,3.55]]) {
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(.68,.86,.42,8), metal); plinth.position.set(x,.21,z); portal.add(plinth);
        const column = new THREE.Mesh(new THREE.CylinderGeometry(.30,.48,2.55,7), metal); column.position.set(x,1.65,z); portal.add(column);
        const band = new THREE.Mesh(new THREE.TorusGeometry(.39,.065,7,18), light); band.position.set(x,2.28,z); band.rotation.x=Math.PI/2; portal.add(band);
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(.48,1), light); shard.position.set(x,3.18,z); shard.scale.y=1.55; portal.add(shard); pylons.push(shard);
      }
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.72,1), light); core.position.set(0,3.5,0); portal.add(core);
      portal.position.y = 0;
      g.add(pillar, ring, beam, portal);
      g.position.set(pos.x, 0, pos.z);
      this.scene.add(g);
      return { ...exInfo, x: pos.x, z: pos.z, group: g, pillar, ring, beam, portal, portalCore: core, pylons, radius: 6 };
    });
  }

  makeAirdropSchedule() {
    const camps = mapInfo.camps.filter((camp) => !camp.boss);
    const labels = {
      golem_blue: '蓝Buff能源井', golem_red: '红Buff熔炉', wolf: '狼群巢穴',
      bird: '锋喙鸟遗迹', frog: '魔沼蛙湿地', stone: '石甲虫断层', crab: '河蟹渡口',
    };
    const reserved = new Set();
    return [5, 8, 10].map((minute, index) => {
      const choices = camps.filter((camp) => !reserved.has(camp));
      let hash = (this.matchSeed + (index + 1) * 0x9e3779b9) >>> 0;
      hash ^= hash >>> 16; hash = Math.imul(hash, 0x7feb352d) >>> 0;
      const camp = choices.length ? choices[hash % choices.length] : camps[0];
      if (camp) reserved.add(camp);
      const angle = ((hash >>> 8) / 0x1000000) * Math.PI * 2;
      const origin = camp || { x: 0, z: 0, type: 'crab' };
      const pos = nearestWalkable(origin.x + Math.cos(angle) * 8, origin.z + Math.sin(angle) * 8);
      const site = `${labels[origin.type] || '古战场'} · ${pos.x < 0 ? '西' : '东'}侧林道`;
      return { id: index + 1, minute, at: minute * 60, noticeAt: minute * 60 - 30, x: pos.x, z: pos.z, site, notified: false, landed: false };
    });
  }

  makeHiddenTreasures() {
    const camps = mapInfo.camps.filter((camp) => !camp.boss);
    const equip = Object.keys(ITEMS).filter((id) => ITEMS[id].type === 'equip');
    const material = Object.keys(ITEMS).filter((id) => ITEMS[id].type === 'mat');
    const choose = (list, seed) => list.length ? list[(seed >>> 0) % list.length] : null;
    const sites = [
      { label: '失落的符文祭坛', rarity: 'epic', offset: 11 },
      { label: '裂谷守望者密室', rarity: 'legendary', offset: 13 },
      { label: '古代河道祭品', rarity: 'rare', offset: 10 },
    ];
    return sites.map((site, index) => {
      const hash = Math.imul((this.matchSeed ^ ((index + 31) * 0x45d9f3b)) >>> 0, 0x27d4eb2d) >>> 0;
      const camp = camps[hash % Math.max(1, camps.length)] || { x: 0, z: 0 };
      const angle = ((hash >>> 8) / 0x1000000) * Math.PI * 2;
      const pos = nearestWalkable(camp.x + Math.cos(angle) * site.offset, camp.z + Math.sin(angle) * site.offset);
      const rarityItems = equip.filter((id) => ITEMS[id].rarity === site.rarity);
      const relic = choose(rarityItems, hash >>> 1) || choose(equip, hash >>> 1);
      const keepsake = choose(material, hash ^ 0x5bd1e995);
      const loot = relic ? [{ id: relic, qty: 1 }] : [];
      if (keepsake) loot.push({ id: keepsake, qty: 2 });
      return { id: `easter-cache-${index + 1}`, x: pos.x, z: pos.z, name: site.label, loot, gold: 120 + (hash % 181) };
    });
  }

  announceAirdrop(data) {
    const event = this.airdropEvents?.find((item) => item.id === data.id);
    if (!event || event.notified) return;
    event.notified = true;
    event.x = Number.isFinite(data.x) ? data.x : event.x;
    event.z = Number.isFinite(data.z) ? data.z : event.z;
    event.site = typeof data.site === 'string' ? data.site : event.site;
    this.ui?.announce('海克斯空投预警', `${event.minute}:00 · ${event.site} · 30 秒后降落`, 'airdrop', { priority: 86, duration: 2.8 });
    this.ui?.toast(`空投信号：${event.site} · 30 秒后落地`);
    sfx.warn();
  }

  landAirdrop(data) {
    const event = this.airdropEvents?.find((item) => item.id === data.id);
    if (!event || event.landed) return;
    event.landed = true;
    const x = Number.isFinite(data.x) ? data.x : event.x;
    const z = Number.isFinite(data.z) ? data.z : event.z;
    event.x = x; event.z = z;
    event.site = typeof data.site === 'string' ? data.site : event.site;
    const loot = Array.isArray(data.loot) ? data.loot : event.loot;
    const containerId = Number.isSafeInteger(data.containerId) ? data.containerId : this.containerSeq++;
    event.containerId = containerId;
    if (!this.containerById.has(containerId) && Array.isArray(loot) && loot.length) {
      this.addContainer('airdrop', x, z, null, 'supply', containerId, {
        name: `海克斯空投舱 · ${event.site}`, loot, gold: 0, searchTime: 3.8, scale: 1.38, broadcast: this.isHost,
      });
    }
    this.fx.ring(x, z, .8, 13, 1.1, 0xffb84b, .62);
    this.fx.flash(x, 2.1, z, 4.2, .42, 0xffa642, .8);
    this.fx.named('fire/meteor', x, 19, z, { fit: 7, color: 0xff8d3b, life: .8 });
    this.fx.particles.burst(x, 1.2, z, 0xffa642, 42, 10, 1.35, 5);
    this.shake(.24);
    this.ui?.announce('空投已坠落', `${event.site} · 必出随机传说装备 · 30%追加大红装备`, 'airdrop', { priority: 88, duration: 2.8 });
    sfx.airdrop();
  }

  updateAirdrops() {
    if (!this.isHost || this.state !== 'playing') return;
    for (const event of this.airdropEvents || []) {
      if (!event.notified && this.time >= event.noticeAt) {
        const notice = { id: event.id, minute: event.minute, x: event.x, z: event.z, site: event.site };
        this.announceAirdrop(notice);
        this.net?.send({ t: 'airdropNotice', ...notice });
      }
      if (!event.landed && this.time >= event.at) {
        const gold = Object.keys(ITEMS).filter((id) => ITEMS[id].type === 'equip' && ITEMS[id].rarity === 'legendary');
        const red = Object.keys(ITEMS).filter((id) => ITEMS[id].type === 'equip' && ITEMS[id].rarity === 'mythic');
        event.loot = gold.length ? [{ id: pick(gold), qty: 1 }] : [];
        if (Math.random() < 0.30 && red.length) event.loot.push({ id: pick(red), qty: 1 });
        const land = { id: event.id, containerId: this.containerSeq, minute: event.minute, x: event.x, z: event.z, site: event.site, loot: event.loot };
        this.landAirdrop(land);
        this.net?.send({ t: 'airdropLand', ...land });
      }
    }
  }

  // ---------- 工具 ----------
  delay(t, fn) {
    this.timers.push({ t, fn });
  }

  // 震屏（game-feel）：trauma 模型。shake(a) 累加到 0..1 的 trauma，
  // 位移 = trauma² × 多频正弦，按真实时间衰减，绝不逐帧随机（随机抖会显得廉价且无法复现）。
  // 分层：small 0.1~0.2 / medium 0.3~0.5 / large 0.7~1.0。
  shake(a) {
    if (this.reduceShake) a *= 0.35;
    this.trauma = Math.min(1, this.trauma + a);
  }

  // 顿帧（hit-stop）：只有最新一次负责恢复，用真实时间计时，避免被游戏逻辑 dt 拖长
  hitStop(sec) {
    if (this.reduceShake) sec *= 0.4;
    this.stopT = Math.max(this.stopT, Math.min(0.15, sec));
  }

  // 按事件量级给一次完整反馈
  feel(level) {
    if (level === 'large') {
      this.shake(0.8);
      this.hitStop(0.12);
    } else if (level === 'medium') {
      this.shake(0.4);
      this.hitStop(0.055);
    } else if (level === 'small') {
      this.shake(0.15);
    }
  }

  rayWall(x, z, dx, dz, max) {
    return rayDist(x, z, dx, dz, max);
  }

  // 玩家的技能/普攻只会命中敌对单位：己方防御塔（friendly）必须排除，
  // 否则玩家会把自家塔当目标打。只影响玩家侧查询，野怪 AI 仍走各自逻辑。
  enemiesInRadius(x, z, r) {
    const out = [];
    for (const e of this.enemies) {
      if (!e.alive || e.pendingDeath || e.downed) continue;
      if (this.friendlyToMe(e)) continue;
      if (dist2(e.pos.x, e.pos.z, x, z) <= r + e.radius) out.push(e);
    }
    return out;
  }

  isCombatVisible(e){
    return !!e && ((e.revealedT||0)>0 || this.isPositionVisible(e.pos.x,e.pos.z));
  }

  isRemotePointVisible(from, x, z) {
    return !this.remoteEnemies.has(from) || this.isPositionVisible(x, z);
  }

  canSeeRemoteEffect(from, name, args = [], botUid = null, botTeamId = null) {
    const remoteBot = botUid != null ? this.botViews.get(botUid) : null;
    const botIsEnemy = botUid != null && Number(remoteBot?.teamId ?? botTeamId) !== Number(this.teamId);
    if (botUid != null && !botIsEnemy) return true;
    if (botUid == null && !this.remoteEnemies.has(from)) return true;
    const a = Array.isArray(args) ? args : [];
    let points;
    switch (name) {
      case 'ring': case 'disc': case 'arc': case 'divineStrike': case 'telegraphCircle': case 'telegraphRect':
        points = [[a[0], a[1]]]; break;
      case 'flash': case 'burst': case 'quarksHit': case 'castStart': case 'castRelease': case 'skillImpact': case 'castSprite':
        points = [[a[0], a[2]]]; break;
      case 'named':
        points = [[a[1], a[3]]]; break;
      case 'beam':
        points = [[a[0], a[2]], [a[3], a[5]]]; break;
      default: {
        const source = botUid != null ? remoteBot : this.remoteEnemies.get(from);
        points = source ? [[source.pos.x, source.pos.z]] : [];
      }
    }
    if (name === 'beam') {
      const [[x0, z0], [x1, z1]] = points;
      if (![x0, z0, x1, z1].every(Number.isFinite)) return false;
      const length = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(length / 2));
      // Never show only a visible endpoint while the rest of a beam crosses fog.
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (!this.isPositionVisible(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
      }
      return true;
    }
    return points.some(([x, z]) => Number.isFinite(x) && Number.isFinite(z) && this.isPositionVisible(x, z));
  }

  // 摄像机前向单位向量（与 getAimPoint 的射线同源，保证两处口径一致）
  camForward() {
    const p = this.player;
    const cp = Math.cos(p.pitch);
    return { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: Math.cos(p.yaw) * cp };
  }

  // 单位 e 相对准星射线的角偏差（弧度）。用于"准星指谁打谁"。
  aimAngleTo(e, dir = this.camForward()) {
    const cam = this.camera.position, p = this.player;
    const cy = Math.min(e.height * 0.55, 2.4);
    let vx = e.pos.x - cam.x, vy = cy - cam.y, vz = e.pos.z - cam.z;
    const l = Math.hypot(vx, vy, vz) || 1;
    const dot = (vx / l) * dir.x + (vy / l) * dir.y + (vz / l) * dir.z;
    return Math.acos(Math.max(-1, Math.min(1, dot)));
  }

  // 视线检查：探到「目标边缘」而不是目标中心。
  // 防御塔/建筑的底座本身就登记成墙格，测到中心必然被自己挡住，
  // 于是塔永远不可选中。这里沿射线退到目标半径之外再判定。
  losTo(e) {
    const p = this.player;
    const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const stop = Math.max(0, d - (e.radius || 0) - 0.6);
    return losClear(p.pos.x, p.pos.z, p.pos.x + (dx / d) * stop, p.pos.z + (dz / d) * stop);
  }

  // 选目标。旧实现按「剩余血量升序」全局吸附，导致准星形同装饰，
  // 而且把建筑（防御塔）直接排除 —— 推塔时旁边有小兵就永远打不到塔。
  //
  // 现在按「准星优先」三级判定：
  //   ① 准星锥角内的敌人才有资格（aimTol 弧度，默认约 9°）
  //   ② 锥内按「暴露面积」优先：准星越正、目标越大，得分越高（打大目标/塔更稳）
  //   ③ 再按距离近优先，健康血量只作为最后的兜底
  // 塔与建筑现在也进入候选，且结构单位有轻微的瞄准宽容度（体积大，容易瞄偏）。
  selectEnemyTarget(maxRange = 36, opts = {}) {
    const p = this.player;
    if (!p) return null;
    const aimTol = opts.aimTol != null ? opts.aimTol : (opts.anyAngle ? Math.PI : 0.16);
    const dir = this.camForward();
    const cam = this.camera.position;
    const cands = [];
    for (const e of this.enemies) {
      if (!e.alive || e.pendingDeath || e.downed || this.friendlyToMe(e)) continue;
      if (opts.autoFarmOnly && (e.def?.hero || e.def?.structure || e.isRemotePlayer || e.isBot)) continue;
      // 远端玩家包装体：pvp/对称模式下是敌人，可选中；coop 里队友不进 enemies
      if (e.isRemotePlayer && !(this.mode === 'pvp' || this.isSymmetric)) continue;
      if (opts.includeHidden !== true && !this.isCombatVisible(e)) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > maxRange + (e.radius || 0)) continue;
      if (!this.losTo(e)) continue;
      const isStruct = !!(e.def && e.def.structure);
      const ang = this.aimAngleTo(e, dir);
      if (opts.anyAngle) {
        // 全角度辅助锁敌仍保留精确准星命中的手动目标。
        cands.push({ e, d, ang, score: -d + (1 - Math.min(1, (e.hp || 1) / Math.max(1, e.maxHp || 1))) * 0.5 });
        continue;
      }
      // 建筑体积大、贴地，角偏差天然更大，给它 1.8 倍宽容度
      const tol = aimTol * (isStruct ? 1.8 : 1);
      if (ang > tol) continue;
      // 准星越正（ang 越小）、目标越近越优先；建筑再加一点权重，
      // 避免"塔在准星正中，旁边小兵稍近一点就抢走"
      const angularScore = 1 - ang / Math.max(1e-4, tol);
      const distScore = 1 - Math.min(1, d / Math.max(1, maxRange));
      const structBias = isStruct ? 0.22 : 0;
      cands.push({ e, d, ang, score: angularScore * 1.6 + distScore * 0.8 + structBias });
    }
    if (!cands.length) return null;
    if (opts.anyAngle) {
      if (opts.hpPriority) {
        const precise = cands.filter((c) => c.ang <= (opts.preciseAngle ?? 0.055));
        if (precise.length) {
          precise.sort((a, b) => a.ang - b.ang || a.d - b.d);
          return precise[0].e;
        }
      }
      // 处决/普攻智能锁敌优先绝对剩余 HP，距离只在生命值相同时作为决胜。
      cands.sort((a, b) => Math.max(0, Number(a.e.hp) || 0) - Math.max(0, Number(b.e.hp) || 0) || a.d - b.d);
      return cands[0].e;
    }
    if (opts.hpPriority) {
      // 精准准星是明确的手动意图；否则自动锁敌严格按绝对剩余 HP 优先，
      // 射程/视野/遮挡/瞄准容错已在候选过滤阶段处理。
      const precise = cands.filter((c) => c.ang <= (opts.preciseAngle ?? 0.055));
      if (precise.length) {
        precise.sort((a, b) => a.ang - b.ang || a.d - b.d);
        return precise[0].e;
      }
      cands.sort((a, b) => Math.max(0, Number(a.e.hp) || 0) - Math.max(0, Number(b.e.hp) || 0) || a.d - b.d || a.ang - b.ang);
      return cands[0].e;
    }
    const hpValues = cands.map(({ e }) => Math.max(0, Number(e.hp) || 0));
    const hpMax = Math.max(...hpValues), hpMin = Math.min(...hpValues);
    const hpSpan = hpMax - hpMin;
    for (let i = 0; i < cands.length; i++) {
      // 绝对剩余 HP 更低的候选获得最多 0.30 分；瞄准差距明显时仍以准星为主。
      cands[i].score += hpSpan > 0 ? 0.30 * (hpMax - hpValues[i]) / hpSpan : 0;
    }
    cands.sort((a, b) => b.score - a.score || a.d - b.d);
    return cands[0].e;
  }

  // 鼠标左键按住时（普攻进行中）用更宽的锥角，避免"边跑边打"时丢目标；
  // 单点/瞄准瞬间用窄锥角，保证准星能精确选到想打的那个。
  autoTargetFor(range) {
    const precise = this.selectEnemyTarget(range, { aimTol: 0.055, hpPriority: true, preciseAngle: 0.055 });
    if (precise) return precise;
    const farmTarget = this.selectEnemyTarget(range, { anyAngle: true, autoFarmOnly: true });
    const wide = !!(this.inputRef && this.inputRef.mouseDown);
    const aimedTarget = this.selectEnemyTarget(range, { aimTol: wide ? 0.26 : 0.16, hpPriority: true });
    const candidates = [...new Set([farmTarget, aimedTarget].filter(Boolean))];
    candidates.sort((a, b) => Math.max(0, Number(a.hp) || 0) - Math.max(0, Number(b.hp) || 0)
      || dist2(this.player.pos.x, this.player.pos.z, a.pos.x, a.pos.z) - dist2(this.player.pos.x, this.player.pos.z, b.pos.x, b.pos.z));
    return candidates[0] || null;
  }

  alertCamp(e) {
    if (e.def.structure || e.def.boss || e.isMinion) return;
    for (const o of this.enemies) {
      if (o === e || !o.alive || o.def.hero || o.def.structure) continue;
      if ((e.camp && o.camp === e.camp) || dist2(o.pos.x, o.pos.z, e.pos.x, e.pos.z) < 10) o.aggroT = Math.max(o.aggroT, 6);
    }
  }

  summonMinions(x, z, n) {
    spawnMinions(this, x, z, n);
  }

  summonTibbers(owner,x,z,empowered=false){
    if(this.net&&!this.isHost){
      this.net.send({t:'sum',k:'tibbers',x:r1(x),z:r1(z)});
      return null;
    }
    for(const old of this.enemies)if(old.summoned&&old.summonOwner===owner&&old.alive)old.die();
    const ap=owner.stats?.ap||0,level=owner.level||1;
    const team=owner.team==='red'?'red':'blue',size=empowered?1.5:1.18;
    const e=new Enemy(this,'tibbers',x,z,{summoned:true,owner,summonTtl:empowered?18:12,side:team,team,friendly:false});
    const hp=(520+ap*2.2+level*38)*(empowered?1.45:1);
    e.maxHp=hp;e.hp=hp;e.def={...e.def,hp,dmg:(58+ap*.38+level*7)*(empowered?1.32:1),speed:9.5,range:3.4,atkCd:1.05};
    e.baseDef=e.def;e.model.group.scale.multiplyScalar(size/e.def.scale);e.height*=size/e.def.scale;e.summonOwner=owner;e.name='提伯斯';e.equip=[];
    e.summonActor=owner===this.player?owner:{
      name:'提伯斯',heroId:owner.heroId,level,team:owner.team,teamId:owner.teamId,pos:owner.pos,
      stats:{ad:0,ap,pen:0,mpen:0,armor:0,mr:0,dmgAmp:1,crit:0,ls:0},flags:{},augmentStats:{},augments:[],equip:[],maxHp:owner.maxHp||1,
      junglePower:1,isBot:false,hasRune:()=>false,hasBuff:()=>false,
    };
    this.enemies.push(e);
    this.fx.ring(x,z,.5,empowered?7:5.5,.55,0xff7136);
    this.fx.named('fire/meteor',x,1.5,z,{fit:empowered?7:5.5,color:0xff7136,life:.6});
    this.fx.particles?.burst?.(x,1.1,z,0xff873c,empowered?34:25,8,.65,6);
    this.ui.announce('提伯斯降临',`${owner.heroId==='annie'?'安妮':'队友'}召唤提伯斯 · ${Math.ceil(e.summonTtl)} 秒`,'multi');
    sfx.roar();
    return e;
  }

  // ---------- 瞄准 ----------
  getAimPoint({ maxRange = 48 } = {}) {
    const cam = this.camera.position, p = this.player;
    // 只从镜头前方宽视角内寻找当前可见、无遮挡目标；精准准星命中由选择器优先保留。
    // 不会把镜头后方或战争迷雾里的目标吸附到技能方向。
    const locked = this.selectEnemyTarget(maxRange, { aimTol: 0.65, hpPriority: true, preciseAngle: 0.12 });
    if (locked) {
      const point = { x: locked.pos.x, y: (locked.pos.y || 0) + Math.min(locked.height * 0.55, 2.2), z: locked.pos.z };
      this.aimDir = { x: point.x - cam.x, y: point.y - cam.y, z: point.z - cam.z };
      // 只有真正瞄上才吸附；同时记录供 HUD 显示"当前锁定"
      this.aimLocked = locked;
      return point;
    }
    this.aimLocked = null;
    const cp = Math.cos(p.pitch);
    const dx = Math.sin(p.yaw) * cp, dy = Math.sin(p.pitch), dz = Math.cos(p.yaw) * cp;
    let t = 110;
    if (dy < -0.001) t = Math.min(t, (cam.y - 0.4) / -dy);
    const hl = Math.hypot(dx, dz);
    if (hl > 1e-4) t = Math.min(t, rayDist(cam.x, cam.z, dx / hl, dz / hl, 110) / hl);
    for (const e of this.enemies) {
      if (!e.alive || e.pendingDeath || e.downed || !this.isCombatVisible(e)) continue;
      const cy = Math.min(e.height * 0.55, 2.2);
      const vx = e.pos.x - cam.x, vy = cy - cam.y, vz = e.pos.z - cam.z;
      const proj = vx * dx + vy * dy + vz * dz;
      if (proj < 0) continue;
      const r = e.radius + 0.6;
      const perp2 = vx * vx + vy * vy + vz * vz - proj * proj;
      if (perp2 < r * r) t = Math.min(t, Math.max(0.5, proj - Math.sqrt(r * r - perp2)));
    }
    this.aimDir = { x: dx, y: dy, z: dz };
    return { x: cam.x + dx * t, y: cam.y + dy * t, z: cam.z + dz * t };
  }

  // ---------- 弹道 ----------
  spawnProjectile(o) {
    if (o.skill && o.team === 'player' && !o.skillKey && this.player.currentSkillKey) {
      o = { ...o, skillKey: this.player.currentSkillKey };
    }
    if (o.skill && o.team === 'player' && !o.ghost) {
      const rangeBonus = (this.player.augmentStats.skillRangePct || 0) + (this.player.augmentStats.projectileRangePct || 0);
      o = { ...o, range: o.range * (1 + rangeBonus) };
    }
    if (this.net && !o.ghost) {
      this.net.send({
        t: 'pj', x: r1(o.x), y: r1(o.y), z: r1(o.z), dx: r3(o.dx), dy: r3(o.dy), dz: r3(o.dz),
        sp: o.speed, rg: o.range, rd: o.radius, cl: o.color, sz: o.size, ao: o.aoe || 0, tm: o.team, tr: o.trail || 0, tf:o.trailFx||null, hm: o.homing ? 1 : 0, ti:o.tgt?.uid??null,
        tw: o.tower ? 1 : 0, ts: o.towerStack || 0,
      });
    }
    const mesh = new THREE.Group();
    const color = o.color || 0xffffff;
    const coreMaterial = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.58, roughness: 0.28, metalness: 0.16 });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.48, 1), coreMaterial);
    core.scale.set(1.25, 0.82, 0.82);
    mesh.add(core);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 7), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false }));
    tail.rotation.z = -Math.PI / 2;
    tail.position.x = -0.58;
    mesh.add(tail);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.035, 5, 18), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.rotation.y = Math.PI / 2;
    mesh.add(halo);
    mesh.scale.setScalar(o.size || 0.3);
    mesh.position.set(o.x, o.y, o.z);
    if (o.ghost && o.ownerId != null) mesh.visible = this.isRemotePointVisible(o.ownerId, o.x, o.z);
    projectileDirection.set(o.dx || 0, o.dy || 0, o.dz || 1).normalize();
    mesh.quaternion.setFromUnitVectors(projectileAxis, projectileDirection);
    this.scene.add(mesh);
    const p = {
      ...o,
      mesh,
      t: 0,
      traveled: 0,
      hitSet: new Set(),
      trailT: 0,
    };
    this.projectiles.push(p);
    return p;
  }

  spawnLob(o) {
    if (this.net && !o.ghost) {
      this.net.send({ t: 'lb', x: r1(o.x), y: r1(o.y), z: r1(o.z), tx: r1(o.tx), tz: r1(o.tz), ti:o.target?.uid??null, tm: o.time, h: o.height, cl: o.color, sz: o.size });
    }
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: o.color || 0xffffff }));
    mesh.scale.setScalar(o.size || 0.4);
    if (o.ghost && o.ownerId != null) mesh.visible = this.isRemotePointVisible(o.ownerId, o.x, o.z);
    this.scene.add(mesh);
    this.lobs.push({ ...o, mesh, t: 0 });
  }


  removeProjectile(p) {
    this.scene.remove(p.mesh);
    p.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    p.dead = true;
  }

  updateProjectiles(dt) {
    const player = this.player;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const visibleToPlayer = !p.ghost || p.ownerId == null || this.isRemotePointVisible(p.ownerId, p.x, p.z);
      if (p.ghost && p.ownerId != null) p.mesh.visible = visibleToPlayer;
      let step = p.speed * dt;
      let ended = false;
      const ht = p.tgt && !p.tgt.dead && p.tgt.alive!==false ? p.tgt : p.team==='enemy' ? player : null;
      if (p.homing && ht) {
        if(p.team==='player'&&!this.isCombatVisible(ht))p.homing=false;
      }
      if (p.homing && ht) {
        const tx = ht.pos.x - p.x, ty = (ht.pos.y || 0) + 1.2 - p.y, tz = ht.pos.z - p.z;
        const l = Math.hypot(tx, ty, tz) || 1;
        p.dx = tx / l;
        p.dy = ty / l;
        p.dz = tz / l;
        if (l < step + 0.8) {
          if (p.ghost) {
            if (this.isRemotePointVisible(p.ownerId, p.x, p.z)) this.fx.particles.burst(p.x, p.y, p.z, p.color, 8, 5, 0.35, 4);
          }
          else this.hitTarget(p, ht);
          ended = true;
        }
      }
      if (!ended) {
        const n = Math.max(1, Math.ceil(step / 0.9));
        const s = step / n;
        for (let k = 0; k < n && !ended; k++) {
          p.x += p.dx * s;
          p.y += p.dy * s;
          p.z += p.dz * s;
          p.traveled += s;
          if (p.y < 0.1 || isWallAt(p.x, p.z)) {
            ended = true;
            if (p.aoe) this.explodeAt(p, p.x, Math.max(0.3, p.y), p.z);
            else this.projectileImpactFx(p,1);
            break;
          }
          if (!p.ghost) {
            if (typeof p.team === 'string' && p.team.startsWith('minion:')) {
              const sourceSide = p.team.slice(7);
              for (const e of this.enemies) {
                const targetSide = e.side || (e.def?.structure ? e.team : '');
                if (!e.alive || targetSide === sourceSide || p.hitSet.has(e)) continue;
                if (!e.isMinion && !e.def?.structure) continue;
                if (dist2(e.pos.x, e.pos.z, p.x, p.z) > p.radius + e.radius) continue;
                if (p.y > (e.pos.y || 0) + e.height + 0.6 || p.y + p.radius < (e.pos.y || 0)) continue;
                p.hitSet.add(e);
                this.hitTarget(p, e);
                ended = true;
                break;
              }
            } else if (p.team === 'player') {
              for (const e of this.enemies) {
                if (!e.alive || e.pendingDeath || e.downed || this.friendlyToMe(e) || p.hitSet.has(e)) continue;
                if (dist2(e.pos.x, e.pos.z, p.x, p.z) > p.radius + e.radius) continue;
                if (p.y > (e.pos.y || 0) + e.height + 0.6 || p.y + p.radius < (e.pos.y || 0)) continue;
                p.hitSet.add(e);
                this.hitEnemy(p, e);
                if (!p.pierce) {
                  ended = true;
                  break;
                }
              }
            } else {
              for (const t of this.targets) {
                if (t.dead) continue;
                if (dist2(t.pos.x, t.pos.z, p.x, p.z) < p.radius + t.radius && p.y < (t.pos.y || 0) + 2.8 && p.y + p.radius > (t.pos.y || 0)) {
                  if (p.aoe) this.explodeAt(p, p.x, p.y, p.z);
                  else this.hitTarget(p, t);
                  ended = true;
                  break;
                }
              }
            }
          }
          if (p.traveled >= p.range) {
            ended = true;
            if (p.aoe) this.explodeAt(p, p.x, p.y, p.z);
          }
        }
      }
      if (ended) {
        this.removeProjectile(p);
        this.projectiles.splice(i, 1);
        continue;
      }
      p.mesh.position.set(p.x, p.y, p.z);
      projectileDirection.set(p.dx, p.dy, p.dz).normalize();
      p.mesh.quaternion.setFromUnitVectors(projectileAxis, projectileDirection);
      p.trailT -= dt;
      if (p.trailT <= 0 && visibleToPlayer) {
        p.trailT = p.trailFx ? 0.055 : 0.03;
        if(p.trailFx){
          const yaw=Math.atan2(p.dx,p.dz);
          this.fx.castSprite(p.x,Math.max(.42,p.y+.22),p.z,yaw,p.color,p.trailFx,Math.max(3.1,(p.size||.3)*3.4),.30,-.08);
        }else{
          const nT = p.trail || 1;
          for (let k = 0; k < nT; k++) {
            this.fx.particles.spawn(p.x + rand(-0.2, 0.2) * (p.size || 0.3), p.y + rand(-0.2, 0.2), p.z + rand(-0.2, 0.2) * (p.size || 0.3), 0, 0, 0, 0.28, p.color);
          }
        }
      }
    }
    // 抛物线弹
    for (let i = this.lobs.length - 1; i >= 0; i--) {
      const l = this.lobs[i];
      l.t += dt;
      if(l.target){if(l.target.alive!==false&&!l.target.pendingDeath&&!l.target.downed&&this.isCombatVisible(l.target)){l.tx=l.target.pos.x;l.tz=l.target.pos.z;}else l.target=null;}
      const k = Math.min(1, l.t / l.time);
      const x = l.x + (l.tx - l.x) * k, z = l.z + (l.tz - l.z) * k;
      const visibleToPlayer = !l.ghost || l.ownerId == null || this.isRemotePointVisible(l.ownerId, x, z);
      if (l.ghost && l.ownerId != null) l.mesh.visible = visibleToPlayer;
      const y = l.y * (1 - k) + 4 * l.height * k * (1 - k);
      l.mesh.position.set(x, y, z);
      if (visibleToPlayer && Math.random() < 0.7) this.fx.particles.spawn(x, y, z, 0, 0, 0, 0.4, l.color);
      if (k >= 1) {
        this.scene.remove(l.mesh);
        l.mesh.geometry.dispose();
        l.mesh.material.dispose();
        this.lobs.splice(i, 1);
        if (l.onLand) l.onLand(this, l.tx, l.tz);
      }
    }
  }

  hitEnemy(p, e) {
    if (!e || e.pendingDeath || e.downed || this.friendlyToMe(e)) return;
    this.projectileImpactFx(p,p.skill?1.15:1);
    this.damageEnemy(e, p.dmg, p.type, { basic: p.basic, skill: p.skill, skillKey: p.skillKey, crit: p.crit, miss: p.miss });
    if (!p.miss && p.onHit) p.onHit(this, e);
  }

  hitTarget(p, target) {
    const isUnit = target && target !== this.player && !target.isRemotePlayer;
    const col = isUnit ? (p.color || 0xff6a5a) : p.color;
    this.projectileImpactFx(p,p.skill?1.15:1,col);
    if (p.miss) {
      this.fx.text(target.pos.x, (target.height || 1) * 0.8, target.pos.z, '未命中', 'miss');
      return;
    }
    // Bot 的基础弹体伤害走权威 Bot.damage；随后仍执行技能 onHit 状态/次级目标回调。
    // 技能回调不得对同一目标再次补发基础命中伤害；当前英雄回调审计均符合此约束。
    if (target && target.isBot && target.bot) {
      const src = p.src || this.player;
      const hit = this.applyAugmentHit(target, p.dmg, { basic: p.basic, skill: p.skill, crit: p.crit }, src);
      const amount = this.scaleAugmentDamage(target, hit.amount, hit.opts, src);
      const dealt = target.bot.damage(amount, p.type, src, {
        ...hit.opts, penPct: src?.stats?.pen || 0, mpenPct: src?.stats?.mpen || 0,
        weaponTier: this.getAttackTier(src?.equip), defenseTier: this.getDefenseTier(target.bot.core.equip),
      });
      if (src === this.player) this.hitFeedback(target, dealt, p.type, !!p.crit, hit.opts);
      if (p.onHit) p.onHit(this, target);
      if (hit.color) this.fx.ring(target.pos.x, target.pos.z, 0.3, 1.65, 0.28, hit.color);
      if (p.basic) this.basicHitFx(target, col, p.src, src !== this.player);
      return;
    }
    if (isUnit) {
      // 兵线互殴 / 塔打小兵：走 unit 结算，避免把伤害当成"发给联机对手"
      const src = p.src || this.player;
      const hit = this.applyAugmentHit(target, p.dmg, { basic: p.basic, skill: p.skill }, src);
      this.damageUnit(src, target, hit.amount, p.type, { ...hit.opts, towerMinion: p.towerMinion });
      if (p.onHit) p.onHit(this, target);
      if (hit.color) this.fx.ring(target.pos.x, target.pos.z, 0.3, 1.65, 0.28, hit.color);
      // 普通攻击命中的随机种子特效，随攻速触发频率自然变高
      if (p.basic) this.basicHitFx(target, col, p.src);
      return;
    }
    const src = p.src || this.player;
    this.damageTarget(target, p.dmg, p.type, src, {
      basic: p.basic, skill: p.skill, crit: p.crit, slow: p.slow, tower: p.tower, towerStack: p.towerStack,
    });
    if (p.onHit) p.onHit(this, target);
    if (p.basic && target === this.player) this.basicHitFx(this.player, col, p.src);
  }

  projectileImpactFx(p,scale=1,color=p.color){
    if(p?.ghost&&p.ownerId!=null&&!this.isRemotePointVisible(p.ownerId,p.x,p.z))return;
    if(p.skill){
      this.fx.skillImpact(p.x,Math.max(.24,p.y),p.z,color,scale);
      if(p.hitFx)this.fx.castSprite(p.x,Math.max(.24,p.y),p.z,Math.atan2(p.dx,p.dz),color,p.hitFx,p.hitFxScale||1.8,.42,.08);
      return;
    }
    this.fx.particles.burst(p.x,Math.max(.3,p.y),p.z,color,8,5,.35,4);
  }

  // 普攻命中的通用反馈：火花环 + 命中音（随攻速变化，用户明确要求）
  basicHitFx(target, color = 0xffd9a0, src = null, playSound = true) {
    const x = target.pos?.x ?? 0, z = target.pos?.z ?? 0;
    const y = Math.min(3.2, (target.height || 2) * 0.62);
    this.fx.spark(x, y, z, color, 10);
    // 攻速越高，命中环越小越密（视觉上"密集打击"）
    const as = this.player?.stats?.as || 1;
    const r = clamp(1.9 - as * 0.25, 0.85, 1.6);
    this.fx.ring(x, z, 0.1, r, 0.16, color, 0.4);
    if (playSound) sfx.hit(as);
  }

  explodeAt(p, x, y, z) {
    if (p?.ghost && p.ownerId != null && !this.isRemotePointVisible(p.ownerId, x, z)) return;
    this.fx.flash(x, y, z, p.aoe, 0.35, p.color, 0.7);
    this.fx.ring(x, z, 0.5, p.aoe, 0.35, p.color);
    if(p.skill)this.fx.skillImpact(x,y,z,p.color,1.8);
    else this.fx.particles.burst(x, y, z, p.color, 16, 7, 0.5, 5);
    sfx.explode();
    if (p.ghost) return;
    for (const t of this.targets) {
      if (t.dead) continue;
      if (dist2(t.pos.x, t.pos.z, x, z) < p.aoe + t.radius) this.damageTarget(t, p.dmg, p.type, p.src, { skill: p.skill });
    }
  }

  // 统一结算白阶战斗触发卡，覆盖普通命中、Bot 命中与 PvP 投射物旁路。
  applyAugmentHit(target, amount, opts = {}, actor = this.player) {
    if (!actor || !Array.isArray(actor.augments)) return { amount, opts, color: 0 };
    const p = actor, s = p.stats;
    let dmg = amount, color = 0;
    opts = { ...opts };
    if (!opts.dot && !opts.noProc && p.augments.includes('hybrid_catalyst')) {
      if (opts.basic) {
        if (p.augmentHybridBasicUntil > this.time) {
          dmg *= 1.22;
          p.augmentHybridBasicUntil = 0;
          color = 0x7ce9ff;
          this.fx.ring(target.pos.x, target.pos.z, 0.25, 1.85, 0.3, 0x7ce9ff);
          this.fx.text(target.pos.x, (target.height || 1.6) + 0.75, target.pos.z, '相位普攻', 'crit');
        }
        p.augmentHybridSkillUntil = this.time + 5;
      } else if (opts.skill) {
        if (p.augmentHybridSkillUntil > this.time) {
          dmg *= 1.22;
          p.augmentHybridSkillUntil = 0;
          color = 0xd58aff;
          this.fx.ring(target.pos.x, target.pos.z, 0.25, 2.0, 0.34, 0xd58aff);
          this.fx.text(target.pos.x, (target.height || 1.6) + 0.75, target.pos.z, '相位技能', 'crit');
        }
        p.augmentHybridBasicUntil = this.time + 5;
      }
    }
    if (!opts.dot && !opts.noProc && opts.basic) {
      if (p.augments.includes('adrenal_drive') && p.augmentCrateStrikeT > 0) {
        dmg += s.ad * 0.16;
        p.augmentCrateStrikeT = 0;
        color = 0x9bc8ff;
      }
      if (p.augments.includes('targeting_array')) {
        const hitsByEnemy = p.augmentTargetHitsByEnemy || (p.augmentTargetHitsByEnemy = new Map());
        const previous = hitsByEnemy.get(target);
        const hits = previous && this.time - previous.at <= 5 ? previous.hits + 1 : 1;
        if (hits >= 3) {
          hitsByEnemy.delete(target);
          dmg += s.ad * 0.16;
          opts.slow = { amount: 0.15, duration: 1 };
          color = 0x75d9ff;
        } else {
          // Map insertion order doubles as a small LRU: hitting again refreshes this target's position.
          hitsByEnemy.delete(target);
          hitsByEnemy.set(target, { hits, at: this.time });
          if (hitsByEnemy.size > 128) hitsByEnemy.delete(hitsByEnemy.keys().next().value);
        }
      }
      if (p.augments.includes('vector_thrusters') && p.augmentVectorThrustersCd <= 0) {
        p.augmentVectorThrustersCd = 7;
        p.augmentVectorThrustersT = 1;
        this.fx.ring(p.pos.x, p.pos.z, 0.3, 1.6, 0.25, 0x63e8f1);
        this.fx.text(p.pos.x, 2.25, p.pos.z, '矢量推进', 'buff');
      }
    }
    if (!opts.dot && !opts.noProc && opts.skill && p.augments.includes('mana_cell') && p.augmentManaCellCd <= 0) {
      p.augmentManaCellCd = 6;
      if (p.maxMp > 0) {
        const restored = Math.min(p.maxMp - p.mp, p.maxMp * 0.03);
        p.mp += restored;
        if (restored > 0) this.fx.text(p.pos.x, 2.4, p.pos.z, `+${Math.round(restored)} MP`, 'buff');
      } else {
        const skills = ['q', 'w', 'e'].filter((key) => (p.cd?.[key] || 0) > 0);
        if (skills.length) {
          const key = skills[Math.floor(Math.random() * skills.length)];
          p.cd[key] = Math.max(0, p.cd[key] - 0.35);
          this.fx.text(p.pos.x, 2.4, p.pos.z, `${key.toUpperCase()} 冷却 -0.35s`, 'buff');
        }
      }
    }
    return { amount: dmg, opts, color };
  }

  // Keep combat augments consistent across jungle, player and Bot damage paths.
  scaleAugmentDamage(target, amount, opts = {}, actor = this.player) {
    if (!actor || opts.dot || opts.noProc) return amount;
    const stats = actor.augmentStats || {};
    let dmg = amount;
    if (opts.skill) dmg *= 1 + (stats.skillDamagePct || 0);
    if (actor.hp < actor.maxHp * 0.35) dmg *= 1 + (stats.lowHpDamagePct || 0);
    const dropType = target?.def?.drop;
    const neutralMonster = target && (target.jungleMob || target.def?.boss
      || ['beast', 'buff', 'crab', 'baron', 'dragon'].includes(dropType)
      || (target.def?.elite && !target.def?.hero && !target.def?.structure));
    if (neutralMonster) {
      dmg *= 1 + (stats.monsterDamagePct || 0);
    }
    return dmg;
  }

  // ---------- 伤害结算 ----------
  damageEnemy(e, amount, type, opts = {}) {
    if (!e || !e.alive || e.pendingDeath || e.downed || this.friendlyTo(e,opts.actor||this.player) || this.state === 'ended') return 0;
    // actor 接缝：Bot 与玩家共用同一套伤害公式。默认仍是本地玩家，既有调用零变化。
    const p = opts.actor || this.player, s = p.stats, f = p.flags;
    if (!opts.skillKey && p.currentSkillKey) opts = { ...opts, skillKey: p.currentSkillKey };
    // 左上角目标面板只跟随本地玩家，Bot 清兵不能抢走玩家的目标显示。
    if (p === this.player) this.aggroTarget = e;
    if (opts.miss) {
      this.fx.text(e.pos.x, e.height * 0.8, e.pos.z, '未命中', 'miss');
      return 0;
    }
    const augmentHit = this.applyAugmentHit(e, amount, opts, p);
    let dmg = augmentHit.amount;
    opts = augmentHit.opts;
    const augmentColor = augmentHit.color;
    dmg = this.scaleAugmentDamage(e, dmg, opts, p);
    // Bot 是房主权威单位：强化触发先在共用入口处理，伤害仍由 bot.damage() 结算。
    if (e.isBot && e.bot) {
      const dealt = e.bot.damage(dmg, type, opts.src || p, {
        ...opts, penPct: s.pen || 0, mpenPct: s.mpen || 0,
        weaponTier: this.getAttackTier(p.equip), defenseTier: this.getDefenseTier(e.bot.core.equip),
      });
      if (p === this.player) {
        this.hitFeedback(e, dealt, type, !!opts.crit, opts);
        if (augmentColor) this.fx.ring(e.pos.x, e.pos.z, 0.3, 1.65, 0.28, augmentColor);
      }
      return dealt;
    }
    // 打野刀倍率：普通野怪（beast/buff）吃满；虚空精英只吃 30% 的加成，避免一转秒杀。
    // 建筑、小兵、Boss 恒不吃加成。
    if (!opts.noJungle) {
      const jp = p.junglePower || 1;
      if (jp > 1) {
        const drop = e.def && e.def.drop;
        if (e.jungleMob || drop === 'beast' || drop === 'buff') dmg *= jp;
        else if (e.def && e.def.elite && !e.def.structure && !e.def.boss) dmg *= 1 + (jp - 1) * 0.30;
      }
    }
    let crit = !!opts.crit;
    if (opts.skill && f.skillCrit && !opts.dot && !opts.noProc && Math.random() * 100 < s.crit) {
      crit = true;
      dmg *= 1.75 + (f.critDmg || 0);
    }
    if (!opts.dot) {
      let amp = s.dmgAmp;
      if (e.paDebuff > 0) amp += 0.08;
      if (p.hasRune('coup_de_grace') && e.hp < e.maxHp * 0.4) amp += 0.1;
      if (p.hasRune('cut_down') && e.maxHp > p.maxHp * 1.3) amp += 0.1;
      if (p.hasRune('cheap_shot') && (e.slowAmount > 0 || e.stun > 0 || e.root > 0)) amp += 0.1;
      if (f.execute && e.hp < e.maxHp * 0.1) amp += f.execute;
      dmg *= amp;
    }
    // 联机统一发送放大后的抗性前伤害，接收端用目标当前护甲和穿透结算，避免重复减抗。
    const preResist = dmg;
    let resist = 0;
    if (type === 'phys') resist = e.armor * (1 - Math.min(1, s.pen / 100));
    else if (type === 'magic') resist = e.mr * (1 - Math.min(1, s.mpen / 100));
    if (type !== 'true') dmg *= 100 / (100 + Math.max(0, resist));
    dmg = Math.max(1, Math.round(dmg));
    if (e.shield > 0) {
      const ab = Math.min(e.shield, dmg);
      e.shield -= ab;
      dmg -= ab;
    }
    p.combatT = 0;
    if (p === this.player) this.stats.damageDealt += dmg;
    // ---------- 联机：傀儡敌人 / 远端玩家 ----------
    if (this.net && e.puppet) {
      if (e.isRemotePlayer) {
        this.net.send({
          t: 'pdmg', to: e.remoteId, a: Math.round(preResist), ty: type,
          n: (this.net.me() && this.net.me().name) || '对手', b: opts.basic ? 1 : 0, s: opts.skill ? 1 : 0, w: attackTier(p.equip),
          pn: clamp(Number(s.pen) || 0, 0, 100), mn: clamp(Number(s.mpen) || 0, 0, 100),
          sl: opts.slow && { a: clamp(Number(opts.slow.amount) || 0, 0, 0.8), t: clamp(Number(opts.slow.duration) || 0, 0, 5) },
        });
        e.hp -= dmg;
      } else {
        this.net.send({ t: 'dmg', to: this.net.host, u: e.uid, a: Math.round(preResist), ty: type, b: opts.basic ? 1 : 0, s: opts.skill ? 1 : 0,
          pn: clamp(Number(s.pen) || 0, 0, 100), mn: clamp(Number(s.mpen) || 0, 0, 100) });
          e.hp = Math.max(1, e.hp - dmg);
      }
      e.lastHitT = 0;
      // 持续伤害（灼烧/中毒等）每 0.5s 跳一次，不该每次都重播一遍 0.15s 的受击动作，
      // 否则角色会持续抽动。DOT 只走伤害数字，不触发骨骼反应。
      if(dmg>0&&!e.def?.structure&&!opts.dot)triggerChampionHitReact(e.model,crit||dmg>=e.maxHp*.07,p.pos.x<e.pos.x?-1:1);
      this.hitFeedback(e, dmg, type, crit, opts);
      if (augmentColor) this.fx.ring(e.pos.x, e.pos.z, 0.3, 1.65, 0.28, augmentColor);
      if (e.isRemotePlayer && e.hp <= 0) {
        // 远端英雄最终血量由其所在客户端裁定。暂时从目标集合移出，收到存活快照可恢复；
        // 等待带死亡序号的 pdead 广播后再播放死亡与发放奖励，避免预测误杀和重复计数。
        e.hp = 0;
        e.pendingDeath = true;
        e.pendingKillContext = {
          attackerId: p === this.player ? this.net.id : null,
          heroId: p.heroId,
          skillKey: opts.skillKey || (p.heroId === 'garen' && p.hasBuff('garenQ') ? 'q' : null),
          garenQ: !!opts.garenQ || (p.heroId === 'garen' && p.hasBuff('garenQ')),
        };
        const remote = this.remotes.get(e.remoteId);
        if (remote) remote.pendingDeath = true;
      }
      return dmg;
    }
    e.hp -= dmg;
    if (opts.slow && typeof e.addSlow === 'function') {
      e.addSlow(clamp(Number(opts.slow.amount) || 0, 0, 0.8), clamp(Number(opts.slow.duration) || 0, 0, 5));
    }
    e.lastHitT = 0;
    // Bot 不在 raid.targets，野怪不会把它当交战目标；这里显式标记 4 秒，
    // 暂停该单位的脱战回血，否则 Bot 打出的伤害会被 5%/s 回满，营地永远清不掉。
    if (p.isBot) e.botAggroT = 4;
    if(dmg>0&&!e.def?.structure&&!opts.dot)triggerChampionHitReact(e.model,crit||dmg>=e.maxHp*.07,p.pos.x<e.pos.x?-1:1);
    e.aggroT = Math.max(e.aggroT, 8);
    e.addThreat?.(p, opts.skill ? THREAT.PLAYER_SKILL : THREAT.PLAYER_BASIC, 'player');
    e.retT = 0;
    if (!opts.dot) this.alertCamp(e);
    this.hitFeedback(e, dmg, type, crit, opts);
    if (augmentColor) this.fx.ring(e.pos.x, e.pos.z, 0.3, 1.65, 0.28, augmentColor);
    if (e.hp <= 0) this.killEnemy(e, opts.creditId ?? (p.isBot ? p.botId : null), { ultimate: p === this.player && (opts.ult || opts.ultimate || opts.skillKey === 'r') });
    return dmg;
  }

  // 普攻伤害数字合并：攻速越高窗口越短（>=1.6 次/秒时几乎每下都单独显示），
  // 低攻速时把连续几下合成一个大数字，避免满屏数字互相覆盖。
  queueBasicNumber(e, dmg, cls, as) {
    const window = clamp(0.26 - as * 0.055, 0.07, 0.26);
    this._numAcc = this._numAcc || new Map();
    const cur = this._numAcc.get(e);
    const now = this.time;
    if (cur && cur.until > now) {
      cur.sum += dmg;
      cur.hits++;
      return;
    }
    const entry = { sum: dmg, hits: 1, until: now + window };
    this._numAcc.set(e, entry);
    this.delay(window, () => {
      if (this._numAcc.get(e) !== entry) return;
      this._numAcc.delete(e);
      if (!e || !e.pos) return;
      const label = entry.hits > 1 ? `${entry.sum}` : `${entry.sum}`;
      const big = entry.hits >= 3;
      this.fx.text(e.pos.x, e.height * 0.8 + 0.4, e.pos.z, label, cls, big ? 0.85 : 0.7);
      if (big) this.fx.text(e.pos.x, e.height * 0.8 + 0.85, e.pos.z, `×${entry.hits}`, 'dot', 0.7, true);
    });
  }

  hitFeedback(e, dmg, type, crit, opts) {
    const cls = crit ? 'crit' : type === 'true' ? 'true' : opts.dot ? 'dot' : type === 'magic' ? 'magic' : 'phys';
    if (!opts.silent) {
      // 普攻伤害数字按攻速合并：高攻速下不再一秒弹出十几个数字，
      // 而是在同一目标上累计 0.12s 后一次性打出更大更醒目的数字（用户要求"数字和攻击速度有关"）。
      const as = this.player?.stats?.as || 1;
      if (opts.basic && !crit) {
        this.queueBasicNumber(e, dmg, cls, as);
      } else if (crit) {
        // 暴击：飘字位置抬高，避免和普通伤害字号重叠
        this.fx.text(e.pos.x, e.height * 0.8 + 0.75, e.pos.z, String(dmg), cls, 1.15);
      } else {
        this.fx.text(e.pos.x, e.height * 0.8 + 0.4, e.pos.z, String(dmg), cls);
      }
    }
    if (crit) {
      // 暴击专属：金色爆闪 + 冲击环 + 火花，与普攻的普通命中完全区分
      sfx.crit();
      this.critFeedback(e, dmg);
    } else if (!opts.dot && !opts.silent) {
      if (e.isRemotePlayer || (e.def && e.def.hero)) sfx.hit();
      else if (e.def && e.def.structure) sfx.structureHit();
      else if (e.isMinion) sfx.minionHit(type);
      else if (e.def && (e.def.boss || e.def.model === 'baron' || e.def.model === 'dragon')) sfx.bossHit(type);
      else sfx.monsterHit(type);
    }
    if (!opts.dot && !opts.noProc) {
      this.ui.hitMarker();
      this.procOnHit(e, dmg, opts);
    }
    if (opts.skill && !opts.dot && !opts.silent && !crit) {
      const p = this.player;
      const impactColor = type === 'true' ? 0xffe6a1 : type === 'phys' ? (p.hero.accent || 0x78dfff) : (p.hero.color || 0xb68cff);
      this.fx.skillImpact?.(e.pos.x, Math.max(.65, (e.height || 2) * .48), e.pos.z, impactColor, dmg >= 180 ? 1.25 : 1);
    }
  }

  // 暴击视觉：比普通命中多一层，让"这一下打重了"一眼可见
  critFeedback(e, dmg) {
    const x = e.pos.x, z = e.pos.z;
    const y = Math.max(0.8, (e.height || 2) * 0.55);
    this.fx.flash(x, y, z, 1.6, 0.18, 0xffd76b, 0.85);
    this.fx.ring(x, z, 0.35, 2.1, 0.3, 0xffc23a);
    this.fx.particles.burst(x, y, z, 0xffd76b, 14, 7, 0.42, 2);
    this.fx.quarksHit?.(x, y, z, 0xffd76b, { scale: 1.15, count: 20, life: 0.4 });
    this.ui.critFlash();
    // 暴击额外震屏，比普通命中更明显
    this.shake(Math.min(0.34, 0.14 + dmg / 900));
    this.hitStop(e.def?.boss || e.def?.hero || e.isRemotePlayer ? 0.085 : 0.065);
  }


  procOnHit(e, dealt, opts) {
    const p = this.player, s = p.stats, f = p.flags;
    const basic = !!opts.basic, skill = !!opts.skill;
    if (e.paDebuff > 0) e.paDebuff -= 1;
    if (basic) {
      if(p.augments.includes('arsenal_overdrive')){
        p.augmentArsenalStacks=(p.augmentArsenalStacks||0)+1;
        if(p.augmentArsenalStacks>=4){
          p.augmentArsenalStacks=0;
          const dx=e.pos.x-p.pos.x,dz=e.pos.z-p.pos.z,len=Math.hypot(dx,dz)||1;
          for(const side of [-1,1]){
            const ox=p.pos.x+Math.cos(p.yaw)*side*.62,oz=p.pos.z-Math.sin(p.yaw)*side*.62;
            this.fx.beam(ox,.9,oz,e.pos.x,e.height*.5,e.pos.z,.18,.2,0xffbc6b);
            this.spawnProjectile({x:ox,y:.9,z:oz,dx:dx/len,dy:0,dz:dz/len,speed:42,range:32,radius:.48,team:'player',dmg:s.ad*.22,type:'phys',color:0xffa85c,size:.34,homing:true,tgt:e});
          }
          this.fx.text(e.pos.x,e.height+.7,e.pos.z,'浮游军械','crit');
        }
      }
      if(p.augments.includes('overclock_array')){
        p.augmentOverclockStacks=(p.augmentOverclockStacks||0)+1;
        if(p.augmentOverclockStacks>=5){
          p.augmentOverclockStacks=0;
          const dx=e.pos.x-p.pos.x,dz=e.pos.z-p.pos.z,len=Math.hypot(dx,dz)||1,baseYaw=Math.atan2(dx,dz);
          for(const offset of [-.2,0,.2]){
            const a=baseYaw+offset;
            this.spawnProjectile({x:p.pos.x,y:1.1,z:p.pos.z,dx:Math.sin(a),dy:0,dz:Math.cos(a),speed:46,range:34,radius:.38,team:'player',dmg:s.ad*.18,type:'magic',color:0xffd36e,size:.31,homing:true,tgt:e});
            this.fx.beam(p.pos.x,1.1,p.pos.z,e.pos.x,e.height*.45,e.pos.z,.12,.16,0xffd36e);
          }
          this.fx.text(e.pos.x,e.height+.7,e.pos.z,'折跃弹幕','crit');
        }
      }
      if(p.augments.includes('bloodline_circuit')&&p.augmentBloodlineCd<=0&&(e.def?.hero||e.isRemotePlayer||e.isBot||e.isPlayer)&&p.augmentBloodlineStacks<8){
        p.augmentBloodlineCd=1.5;
        p.augmentBloodlineStacks++;
        p.augmentStats.hpPct+=.02;
        p.model.group.scale.multiplyScalar(1.025);
        p.bodyScale*=1.025;
        p.recalc();
        p.syncBodyRadius();
        this.fx.ring(p.pos.x,p.pos.z,.55,2.2,.34,0xff8296);
        this.fx.text(p.pos.x,p.height+1,p.pos.z,`噬生 ${p.augmentBloodlineStacks}/8`,'buff');
        this.fx.particles?.burst?.(p.pos.x,p.height*.55,p.pos.z,0xff8296,8,3,.3,2);
      }
      if (p.augments.includes('volatile_rounds')) {
        p.augmentVolatileStacks = (p.augmentVolatileStacks || 0) + 1;
        if (p.augmentVolatileStacks >= 4) {
          p.augmentVolatileStacks = 0;
          this.fx.skillImpact(e.pos.x, Math.max(.6, e.height * .45), e.pos.z, 0xff9d5f, 1.1);
          for (const near of this.enemiesInRadius(e.pos.x, e.pos.z, 2.8)) this.damageEnemy(near, s.ad * .35, 'phys', { noProc: true });
        }
      }
      if (p.augments.includes('jinx_q_rocket')) {
        p.jinxRocketStacks = (p.jinxRocketStacks || 0) + 1;
        if (p.jinxRocketStacks >= 3) {
          p.jinxRocketStacks = 0;
          this.fx.named('explosions/small-explosion',e.pos.x,.65,e.pos.z,{fit:2.6,color:0xff75c7,life:.32});
          for(const near of this.enemiesInRadius(e.pos.x,e.pos.z,2.6))this.damageEnemy(near,s.ad*.3,'phys',{noProc:true});
        }
      }
      if (p.augments.includes('kinetic_rhythm') && p.augmentProcCd <= 0) {
        for (const k of ['q', 'w', 'e']) p.cd[k] = Math.max(0, p.cd[k] - 0.35);
        p.augmentProcCd = 0.35;
        this.fx.ring(e.pos.x, e.pos.z, 0.35, 1.9, 0.32, 0x8fffe0);
        this.fx.text(e.pos.x, e.height + 0.8, e.pos.z, '冷却回响', 'buff');
      }
      if (p.augments.includes('armor_piercer')) {
        p.augmentPiercerStacks=(p.augmentPiercerStacks||0)+1;
        if(p.augmentPiercerStacks>=3){
          p.augmentPiercerStacks=0;
          const dx=e.pos.x-p.pos.x,dz=e.pos.z-p.pos.z,len=Math.hypot(dx,dz)||1;
          const sx=p.pos.x+dx/len*.55,sz=p.pos.z+dz/len*.55;
          this.fx.beam(sx,.8,sz,e.pos.x,e.height*.48,e.pos.z,.3,.24,0xffa86c);
          this.fx.named('impacts/hit-spark',e.pos.x,e.height*.45,e.pos.z,{fit:2.6,color:0xffa86c,life:.32});
          for(const near of this.enemiesInRadius(e.pos.x,e.pos.z,5)){
            if(near===e||near.def?.structure)continue;
            const vx=near.pos.x-p.pos.x,vz=near.pos.z-p.pos.z,along=(vx*dx+vz*dz)/len,cross=Math.abs(vx*dz-vz*dx)/len;
            if(along>0&&along<len+1&&cross<1.25)this.damageEnemy(near,s.ad*.36,'phys',{noProc:true});
          }
          this.fx.text(e.pos.x,e.height+.75,e.pos.z,'穿甲钻头','crit');
        }
      }
      if(p.augments.includes('hunter_protocol')&&(e.jungleMob||e.def?.drop==='beast'||e.def?.drop==='buff')){
        p.augmentHunterStacks=(p.augmentHunterStacks||0)+1;
        if(p.augmentHunterStacks>=3){
          p.augmentHunterStacks=0;
          this.fx.arc(e.pos.x,e.pos.z,p.yaw,2.1,1.15,.22,0xb6e887);
          this.fx.particles?.burst?.(e.pos.x,e.height*.45,e.pos.z,0xb6e887,17,7,.34,4);
          this.damageEnemy(e,s.ad*.48,'phys',{noProc:true});
          this.fx.text(e.pos.x,e.height+.75,e.pos.z,'猎场拟态','buff');
        }
      }
      if(p.augments.includes('redline_overclock')){
        p.augmentRedlineStacks=(p.augmentRedlineStacks||0)+1;
        if(p.augmentRedlineStacks>=5){
          p.augmentRedlineStacks=0;
          const leftX=p.pos.x+Math.cos(p.yaw)*.55,leftZ=p.pos.z-Math.sin(p.yaw)*.55;
          const rightX=p.pos.x-Math.cos(p.yaw)*.55,rightZ=p.pos.z+Math.sin(p.yaw)*.55;
          this.fx.beam(leftX,p.height*.78,leftZ,leftX+Math.sin(p.yaw-1.15)*2.4,p.height*.58,leftZ+Math.cos(p.yaw-1.15)*2.4,.2,.2,0xff7693);
          this.fx.beam(rightX,p.height*.78,rightZ,rightX+Math.sin(p.yaw+1.15)*2.4,p.height*.58,rightZ+Math.cos(p.yaw+1.15)*2.4,.2,.2,0xff7693);
          this.fx.ring(e.pos.x,e.pos.z,.35,2.8,.42,0xff7693);
          this.fx.particles?.burst?.(e.pos.x,.8,e.pos.z,0xff7693,22,8,.38,4);
          for(const near of this.enemiesInRadius(e.pos.x,e.pos.z,2.8))this.damageEnemy(near,s.ad*.3,'magic',{noProc:true});
          this.fx.text(p.pos.x,p.height+1,p.pos.z,'红线超频','crit');
        }
      }
      if (p.augments.includes('swift_hands')) {
        p.augmentBasicStacks++;
        if (p.augmentBasicStacks >= 5) {
          p.augmentBasicStacks = 0;
          this.damageEnemy(e, p.stats.ad * 0.5, 'phys', { noProc: true });
          this.fx.ring(e.pos.x, e.pos.z, 0.2, 1.2, 0.3, 0xffdc78);
          this.fx.text(e.pos.x, e.height + 0.8, e.pos.z, '连击!', 'crit', 0.9, true);
        }
      }
      if (s.ls > 0 && !opts.deferLifesteal) this.healPlayer((dealt * s.ls) / 100, 'ls');
      if (f.onhitAd) this.damageEnemy(e, s.ad * f.onhitAd, 'phys', { noProc: true });
      if (f.onhitCurHp) {
        // Boss 对"当前生命百分比"伤害压到 1.5%，避免 6% 对 16000 血形成超线性斩杀。
        const curHpPct = e.def && e.def.boss ? 0.015 : f.onhitCurHp;
        this.damageEnemy(e, Math.min(e.hp, e.maxHp * curHpPct), 'phys', { noProc: true });
      }
      if (f.trueDamage && !(p.rcd.worldbreaker > 0)) {
        p.rcd.worldbreaker = f.trueDamageCd || 2;
        this.damageEnemy(e, f.trueDamage, 'true', { noProc: true });
        this.fx.named('shadow/dark-explosion', e.pos.x, 1.3, e.pos.z, { fit: 2.4, color: 0xff365d, life: 0.38 });
      }
      if (f.slowOnHit) e.addSlow(f.slowOnHit, 1.5);
      if (p.hasBuff('red')) {
        e.addDot(8 + 2 * p.level, 3, 'true');
        e.addSlow(0.2, 1.5);
      }
      if (p.heroId === 'teemo') e.addDot(10 + 0.25 * s.ap, 3, 'magic');
      if (p.hasBuff('ezE')) {
        p.removeBuff('ezE');
        this.damageEnemy(e, 50 + 0.55 * s.ad + 0.25 * s.ap, 'magic', { noProc: true });
        const refundEzrealE = !!p.ezEOverclock && !!e.def?.hero;
        p.ezEOverclock = false;
        if (refundEzrealE) {
          p.cd.e = Math.max(0, p.cd.e - p.cdMax.e * 0.25);
          this.fx.text(e.pos.x, e.height + 0.7, e.pos.z, '奥术回航', 'buff');
        }
      }
      if (e.luxMark > 0) {
        e.luxMark = 0;
        this.damageEnemy(e, 20 + 10 * p.level + 0.2 * s.ap, 'magic', { noProc: true });
        this.fx.particles.burst(e.pos.x, 1.2, e.pos.z, 0xfff2a8, 10, 5, 0.4, 3);
      }
      if (f.spellblade && p.spellbladeReady) {
        p.spellbladeReady = false;
        this.damageEnemy(e, f.spellblade * s.ap, 'magic', { noProc: true });
      }
      if (f.stackAs) {
        p.guinsooStacks = Math.min(5, (p.guinsooStacks || 0) + 1);
        p.guinsooT = 4;
        p.dirty = true;
      }
      // 强攻
      if (p.hasRune('press_attack')) {
        e.paStacks = (e.paT > 0 ? e.paStacks : 0) + 1;
        e.paT = 4;
        if (e.paStacks >= 3) {
          e.paStacks = 0;
          e.paDebuff = 3;
          this.fx.text(e.pos.x, e.height + 0.6, e.pos.z, '强攻!', 'buff');
          this.damageEnemy(e, dealt * 0.08, 'true', { noProc: true, silent: true });
        }
      }
      // 不灭之握
      if (p.hasRune('grasp') && !(p.rcd.grasp > 0)) {
        p.rcd.grasp = 4;
        this.healPlayer(p.maxHp * 0.04, 'heal');
      }
      // 冰川增幅
      if (p.hasRune('glacial') && !(p.rcd.glacial > 0)) {
        p.rcd.glacial = 5;
        e.addSlow(0.25, 2);
      }
    }
    if (skill) {
      if(p.augments.includes('chrono_lattice')){
        p.augmentChronoStacks=(p.augmentChronoStacks||0)+1;
        if(p.augmentChronoStacks>=3){
          p.augmentChronoStacks=0;
          const x=e.pos.x,z=e.pos.z;
          this.fx.named('arcane/magic-circle-cast',x,.22,z,{fit:4.2,color:0xb9a4ff,life:.6});
          this.fx.ring(x,z,.5,4.2,.48,0xb9a4ff);
          for(const near of this.enemiesInRadius(x,z,4.2))near.addSlow(.42,1.1);
          this.fx.text(x,e.height+.9,z,'时序停滞','crit');
          this.shake(.15);
        }
      }
      if(p.augments.includes('singularity_cannon')&&(p.augmentSingularityReadyAt||0)<=this.time){
        p.augmentSingularityReadyAt=this.time+5;
        const x=e.pos.x,z=e.pos.z;
        this.fx.named('shadow/void-orb',x,.5,z,{fit:5,color:0xe39cff,life:.8});
        this.fx.ring(x,z,.7,5,.7,0xe39cff);
        for(const near of this.enemiesInRadius(x,z,5)){
          near.addSlow(.3,1.4);
          if(!near.def?.structure&&near.pos?.distanceTo&&near.pos.distanceTo(e.pos)>1.2){
            near.moveToward?.(x,z,.28,Math.max(2,(near.def?.speed||4)*.22));
            near.syncModel?.(.12,true);
          }
        }
        this.fx.text(x,e.height+1,z,'奇点牵引','crit');
      }
      if(p.augments.includes('ability_resonance')){
        p.augmentSpellEchoStacks=(p.augmentSpellEchoStacks||0)+1;
        if(p.augmentSpellEchoStacks>=3){
          p.augmentSpellEchoStacks=0;
          const x=e.pos.x,y=Math.max(.6,e.height*.5),z=e.pos.z;
          this.fx.named('arcane/magic-circle-cast',x,.25,z,{fit:2.7,color:0xc69aff,life:.48});
          this.fx.text(x,e.height+.8,z,'施法残响','crit');
          this.delay(.24,()=>{if(e.alive)this.damageEnemy(e,Math.max(18,dealt*.3),'magic',{noProc:true,silent:true});});
        }
      }
      if (p.augments.includes('arc_overload')) {
        p.augmentArcStacks = (p.augmentArcStacks || 0) + 1;
        if (p.augmentArcStacks >= 3) {
          p.augmentArcStacks = 0;
          const near = this.enemiesInRadius(e.pos.x, e.pos.z, 5).filter((target) => target !== e).slice(0, 3);
          this.fx.beam(e.pos.x, Math.max(.6, e.height * .5), e.pos.z, near[0]?.pos.x ?? e.pos.x, Math.max(.6, (near[0]?.height || 1) * .5), near[0]?.pos.z ?? e.pos.z, .38, .32, 0x78e5ff);
          for (const target of near) this.damageEnemy(target, dealt * .45, 'magic', { noProc: true });
        }
      }
      p.spellbladeReady = true;
      if (f.slowOnSkill) e.addSlow(f.slowOnSkill, 1.5);
      if (f.burnOnSkill) e.addDot(f.burnOnSkill, 3, 'magic');
      if (f.splash && !(p.rcd.splash > 0)) {
        p.rcd.splash = 6;
        this.fx.ring(e.pos.x, e.pos.z, 0.5, 4, 0.3, 0x9ad0ff);
        for (const o of this.enemiesInRadius(e.pos.x, e.pos.z, 4)) this.damageEnemy(o, f.splash, 'magic', { noProc: true });
      }
      if (f.shieldOnSkill && !(p.rcd.sos > 0)) {
        p.rcd.sos = 12;
        p.shield += f.shieldOnSkill;
        p.shieldT = 3;
      }
      if (p.heroId === 'lux') e.luxMark = 5;
      // 奥术彗星
      if (p.hasRune('comet') && !(p.rcd.comet > 0)) {
        p.rcd.comet = 8;
        const tx = e.pos.x, tz = e.pos.z;
        this.delay(0.45, () => {
          if (!e.alive) return;
          this.fx.beam(tx + 3, 14, tz - 3, tx, 0.5, tz, 0.9, 0.35, 0x7fd0ff);
          this.fx.ring(tx, tz, 0.5, 3.5, 0.3, 0x7fd0ff);
          this.damageEnemy(e, 50 + 0.2 * p.stats.ap, 'magic', { noProc: true });
        });
      }
      // 焦灼
      if (p.hasRune('scorch') && !(p.rcd.scorch > 0)) {
        p.rcd.scorch = 6;
        this.damageEnemy(e, 25, 'magic', { noProc: true });
      }
    }
    // 伊泽瑞尔 W 标记引爆：必须过了 armedAt，避免施加标记的那一下自己引爆自己。
    if (e.mark && (basic || skill) && this.time >= (e.mark.armedAt || 0)) {
      const m = e.mark;
      e.mark = null;
      this.fx.text(e.pos.x, e.height + 0.8, e.pos.z, '引爆!', 'buff');
      this.fx.ring(e.pos.x, e.pos.z, 0.5, 3.5, 0.3, 0xffc23a);
      this.damageEnemy(e, m.dmg, 'magic', { noProc: true });
      if (p.maxMp > 0) p.mp = Math.min(p.maxMp, p.mp + 30);
    }
    // 征服者
    if (p.hasRune('conqueror')) {
      const bf = p.addBuff('conqueror', 8, Math.min(10, ((p.getBuff('conqueror') && p.getBuff('conqueror').data) || 0) + 1));
      p.dirty = true;
      if (bf.data >= 10) this.healPlayer(dealt * 0.08, 'ls');
    }
    // 致命节奏
    if (p.hasRune('lethal_tempo') && (e.def.hero || e.def.elite || e.def.boss)) p.addBuff('tempo', 3);
    // 电刑
    if (p.hasRune('electrocute')) {
      e.elecHits++;
      e.elecT = 3;
      if (e.elecHits >= 3 && !(p.rcd.elec > 0)) {
        e.elecHits = 0;
        p.rcd.elec = 12;
        this.fx.text(e.pos.x, e.height + 1.0, e.pos.z, '电刑!', 'crit', 0.9, true);
        this.fx.beam(e.pos.x, 12, e.pos.z, e.pos.x, 0.5, e.pos.z, 0.7, 0.3, 0xfff07a);
        this.damageEnemy(e, 60 + 0.2 * s.ad + 0.3 * s.ap, 'magic', { noProc: true });
      }
    }
    // 相位猛冲
    if (p.hasRune('phase_rush')) {
      e.phaseHits++;
      e.phaseT = 3;
      if (e.phaseHits >= 3) {
        e.phaseHits = 0;
        p.addBuff('phase', 3);
      }
    }
    // 艾黎
    if (p.hasRune('aery') && !(p.rcd.aery > 0)) {
      p.rcd.aery = 3;
      this.damageEnemy(e, 15 + 0.1 * s.ap + 0.05 * s.ad, 'magic', { noProc: true });
    }
    // 黑暗收割
    if (p.hasRune('dark_harvest') && e.hp < e.maxHp * 0.5 && !(p.rcd.dh > 0)) {
      p.rcd.dh = 20;
      this.fx.text(e.pos.x, e.height + 1.0, e.pos.z, '黑暗收割!', 'crit', 0.9, true);
      this.damageEnemy(e, 40 + 25 * p.rs.souls, 'magic', { noProc: true });
    }
  }

  applyCC(e, kind, dur) {
    if (!e.alive || e.def.structure) return;
    if (e.def.boss) {
      if (kind === 'root' || kind === 'stun') return;
      dur *= 0.4;
    }
    e.cc(kind, dur);
    if (this.player.hasRune('aftershock')) this.player.addBuff('aftershock', 2.5);
  }

  areaDamage(x, z, r, amount, type, opts = {}) {
    for (const e of this.enemiesInRadius(x, z, r)) this.damageEnemy(e, amount, type, opts);
  }

  killEnemy(e, killerId = null, killOpts = {}) {
    if (!e.alive) return;
    e.hp = 0;
    e.die();
    // 整营清空后安排重生：普通营地 90s、Buff 120s、河蟹 60s；Boss 一次性不重生
    const camp = e.camp;
    if (this.isHost && camp && camp.def && !camp.def.boss && !camp.respawnQueued) {
      if (camp.members.every((m) => !m.alive)) {
        camp.respawnQueued = true;
        const t = camp.def.type;
        const delay = t === 'crab' ? 60 : (t === 'golem_blue' || t === 'golem_red') ? 120 : 90;
        this.campRespawns.push({ at: this.time + delay, def: camp.def });
      }
    }
    const p = this.player;
    const killerBot = killerId != null ? this.bots.find((b) => b.id === killerId || b.uid === killerId) : null;
    const worldKill = killerId === 'world';
    // Bot 击杀只给 Bot 发经验/金币，绝不走玩家的 mine 分支；
    // 非房主也不接收 Bot 的 kl 播报（bs 快照会同步 Bot 状态）。
    const mine = !worldKill && !killerBot && (!this.net || killerId == null || killerId === this.net.id);
    if (this.net) {
      this.enemyByUid.delete(e.uid);
      if (this.isHost && !e.isRemotePlayer && !worldKill && !killerBot) this.pendingKills.push([e.uid, killerId != null ? killerId : this.net.id]);
    }
    if (killerBot) {
      const kb = killerBot.core;
      kb.gainXp(e.xpValue ?? e.def.xp, { silent: true, noAugment: true });
      const g = e.isMinion ? (e.goldBounty || 22) : (e.goldBounty ?? e.def.gold ?? e.def.tier * 12);
      kb.raidGold += g;
      if (e.isMinion) killerBot.stats.lastHits++;
      else if (e.camp) killerBot.stats.jungleKills++;
      else if (e.def.structure) killerBot.stats.towerKills++;
    } else if (mine) {
      if (!e.def.structure && e.def.model !== 'baron' && e.def.model !== 'dragon') sfx.enemyDown(e);
      this.stats.kills++;
      if (e.def.hero) this.stats.heroKills++;
      if (e.def.boss) this.stats.bossKills++;
      // 炮兵/远程兵的 xpValue 此前定义了却没被消费，统一在这里生效
      p.gainXp(e.xpValue ?? e.def.xp);
      if(p.augments.includes('garen_q_overdrive')&&p.heroId==='garen'&&p.hasBuff('garenQ')){p.cd.q=Math.max(0,p.cd.q-p.cdMax.q*.5);p.removeBuff('garenQ');this.fx.text(p.pos.x,2.5,p.pos.z,'审判超载','buff');}
      if (p.augments.includes('kill_feed') && (e.def.hero || e.def.elite)) {
        this.healPlayer(p.maxHp * 0.06, 'heal');
        p.raidGold += 25;
        this.fx.text(e.pos.x, (e.height || 1.6) + .8, e.pos.z, '击杀回充 · +25', 'buff');
      }
      if (!e.isMinion) {
        // 2026-12-07：ENEMIES[].gold 此前是死字段，非小兵一律 tier*6，
        // 导致蓝 Buff 105→18、河道蟹 60→6。改为优先读真实配置值。
        const g = e.goldBounty ?? e.def.gold ?? e.def.tier * 12;
        p.raidGold += g;
      } else {
        // 小兵是玩家主要的金币来源之一（用户明确要求"这也是玩家收集金币来源之一"）
        const g = e.goldBounty || 22;
        p.raidGold += g;
        this.fx.text(e.pos.x, (e.height || 1.6) * 0.9, e.pos.z, `+${g}`, 'heal', 0.7);
      }
    }
    // 掉落（房主生成并广播；远端玩家的遗骸不生成容器）
    if (!e.isRemotePlayer && (!this.net || this.isHost)) {
      if (!e.isMinion && !e.def.structure) {
        const c = this.addContainer('corpse', e.pos.x, e.pos.z, null, e.def.drop, null, {
          broadcast: true,
          name: e.name + ' 的遗骸',
          scale: 0.6,
          searchTime: e.def.boss ? 4.5 : e.def.hero ? 2.5 : 1.4,
        });
      } else if (e.def.structure) {
        // 只有玩家亲手拆的塔才发残骸与正面播报；己方塔被兵线拆掉不发奖
        if (mine) {
          this.addContainer('corpse', e.pos.x, e.pos.z, null, 'turret', null, { broadcast: true, name: '防御塔残骸', searchTime: 2 });
          this.ui.announce('防御塔已被摧毁', e.name, 'turret');
        }
        this.fx.named('explosions/big-explosion', e.pos.x, 2, e.pos.z, { fit: 10, color: 0xffc23a, life: 1 });
        sfx.explode();
        // 塔倒下后，后续小兵立刻改打下一座，避免整条兵线停在废墟上
        for (const m of this.enemies) if (m.isMinion && m.alive) reassignMinionGoal(m);
      }
    }
    // Buff
    if (mine) {
      if (e.def.buff === 'blue') {
        p.addBuff('blue', 120);
        this.ui.announce('获得蓝 Buff', '技能急速与法力回复提升', 'buff');
      } else if (e.def.buff === 'red') {
        p.addBuff('red', 120);
        this.ui.announce('获得红 Buff', '普攻附带灼烧与减速', 'buff');
      }
    }
    if (e.def.model === 'baron' && (mine || this.isHost)) {
      this.flags.baron = true;
      if (mine) p.addBuff('baron', 180);
      sfx.roar();
      this.fx.named('shadow/dark-explosion', e.pos.x, 2.5, e.pos.z, { fit: 16, color: 0x9b59ff, life: 1.2 });
      this.fx.ring(e.pos.x, e.pos.z, 1, 14, 0.9, 0x9b59ff);
      this.ui.announce('纳什男爵已被击杀！', '获得男爵之力 · 敌方泉水撤离路线已打开', 'baron');
    }
    if (e.def.model === 'dragon' && mine) {
      p.rs.dragon++;
      p.dirty = true;
      sfx.roar();
      this.fx.named('fire/meteor', e.pos.x, 1.5, e.pos.z, { fit: 11, color: 0xff6a3a, life: 1 });
      this.ui.announce('元素亚龙已被击杀！', `龙魂层数 ${p.rs.dragon} · 全伤害 +${p.rs.dragon * 8}%`, 'dragon');
    }
    // 符文击杀奖励
    if (mine && (e.def.hero || e.def.elite)) {
      if (p.hasRune('triumph')) {
        this.healPlayer((p.maxHp - p.hp) * 0.12, 'heal');
        if (p.maxMp > 0) p.mp = Math.min(p.maxMp, p.mp + 40);
      }
      if (p.hasRune('eyeball') && p.rs.eyeballs < 8) {
        p.rs.eyeballs++;
        p.dirty = true;
      }
      if (p.hasRune('dark_harvest')) p.rs.souls++;
    }
    if (mine && killOpts.ultimate && (e.def.hero || e.def.boss || e.def.elite || e.isRemotePlayer)) {
      const color = p.hero.accent || p.hero.color || 0xffd36b;
      const y = Math.max(.8, (e.height || 2) * .52);
      this.fx.named('explosions/big-explosion', e.pos.x, y, e.pos.z, { fit: e.def.boss ? 12 : 8, color, life: .72 });
      this.fx.ring(e.pos.x, e.pos.z, .45, e.def.boss ? 10 : 7, .64, color);
      this.fx.flash(e.pos.x, y, e.pos.z, 3.6, .34, color, .72);
      this.fx.particles.burst(e.pos.x, y, e.pos.z, color, 32, 9, .78, 4.2);
      this.ui.ultimateFlash(p.heroId);
      this.ui.announce('终极处决', `${p.hero.name || p.heroId} · ${e.name}`, 'ultimate-kill', { priority: 96, duration: 2.1 });
      this.shake(.62);
      this.hitStop(.12);
      sfx.ultimateKill(p.heroId);
    }
    if (mine && (e.def.hero || e.def.boss || e.def.elite)) this.heroKillAnnounce(e);
    if (mine) this.ui.killFeed(`你 击杀了 ${e.name}`, e.def.hero || e.def.boss ? 'hero' : '');
    // 单机"单位互砍"没有 net 也没有玩家攻击者，不发击杀播报（否则 nameOf 空指针且刷屏）
    else if (this.net && !worldKill) this.ui.killFeed(`${this.net.nameOf(killerId)} 击杀了 ${e.name}`, e.def.hero || e.def.boss ? 'hero' : '');
  }


  heroKillAnnounce(e) {
    const now = this.time;
    this.mk.count = now - this.mk.last < 10 ? this.mk.count + 1 : 1;
    this.mk.last = now;
    this.streak++;
    let title = null, en = '';
    if (!this.flags.firstBlood && e.def.hero) {
      this.flags.firstBlood = true;
      title = MULTI_KILL[1];
      en = MULTI_KILL_EN[1];
    } else if (this.mk.count >= 2) {
      const i = Math.min(5, this.mk.count);
      title = MULTI_KILL[i];
      en = MULTI_KILL_EN[i];
    } else {
      const st = STREAKS.find((s) => s.n === this.streak);
      if (st) {
        title = st.text;
        en = st.en;
      }
    }
    if (title) {
      this.ui.announce(title, `${en} · ${e.name}`, this.mk.count >= 2 ? 'multi' : 'streak');
      sfx.announce(true);
    }
  }

  // ---------- 玩家受伤 / 治疗 ----------
  damagePlayer(amount, type, src, opts = {}) {
    const p = this.player;
    if (p.dead || this.state !== 'playing') return 0;
    // 倒地中免疫后续伤害：否则剩余敌人会在倒地窗口里继续打，血量为 0 再次触发
    // tryKillPlayer → 直接走阵亡流程，导致"还没到 30 秒就结束"。
    if (p.downed) return 0;
    if (p.invuln > 0) {
      if (!opts.dot) this.fx.text(p.pos.x, 2.6, p.pos.z, '无敌', 'buff');
      return 0;
    }
    // 女妖 / 夜之锋刃
    if (opts.skill && p.flags.spellShield && !(p.rcd.spellShield > 0)) {
      p.rcd.spellShield = 60;
      this.fx.text(p.pos.x, 2.6, p.pos.z, '护盾抵挡', 'buff');
      this.fx.ring(p.pos.x, p.pos.z, 0.5, 3, 0.35, 0xfff2a8);
      sfx.skill('shield');
      return 0;
    }
    const s = p.stats;
    const penPct = type === 'phys' ? clamp(Number(opts.penPct) || 0, 0, 100) : type === 'magic' ? clamp(Number(opts.mpenPct) || 0, 0, 100) : 0;
    const baseResist = type === 'phys' ? s.armor : type === 'magic' ? s.mr : 0;
    const resist = baseResist * (1 - penPct / 100);
    // 防御塔递增伤害（用户明确要求"越打越痛，连续打最多 5 下就只剩 1 滴血"）：
    // 曲线按比例压缩，保证满装/无装在正常护甲区间内都能撑到第 5 下，
    // 到第 5 下再由下面的强制压血逻辑锁定"只剩 1 点"。
    const towerStack = Math.max(0, Math.min(5, opts.towerStack || 0));
    let towerMul = 1;
    if (opts.tower && towerStack > 0) {
      towerMul = TOWER_RAMP[towerStack - 1] ?? TOWER_RAMP[TOWER_RAMP.length - 1];
    }
    let dmg = amount * towerMul * gearDamageScale(opts.weaponTier || 0, defenseTier(p.equip));
    if (type !== 'true') dmg *= 100 / (100 + Math.max(0, resist));
    dmg *= 1 - s.dmgReduce;
    dmg = Math.max(1, Math.round(dmg));
    if (p.augments.includes('flux_mantle') && (p.augmentPhaseReadyAt || 0) <= this.time) {
      p.augmentPhaseReadyAt = this.time + 10;
      dmg = Math.max(1, Math.round(dmg * 0.65));
      this.fx.ring(p.pos.x,p.pos.z,.7,3.2,.42,0x8be1d1);
      this.fx.named('arcane/magic-circle-cast',p.pos.x,.25,p.pos.z,{fit:2.2,color:0x8be1d1,life:.34});
      this.fx.text(p.pos.x,p.height+0.7,p.pos.z,'相位护甲','buff');
      this.fx.particles?.burst?.(p.pos.x,p.height*.55,p.pos.z,0x8be1d1,15,5,.32,3);
    }
    // 塔的层数直接按"目标最大生命的比例"封顶：第 n 下最多扣 (n-1)/5 的血，
    // 这样装备再厚也不会被 3 下秒掉，而"越打越痛"仍然成立。
    if (opts.tower && towerStack > 0) {
      const capRatio = (towerStack - 1) / 5;
      const cap = Math.max(1, Math.round(p.maxHp * capRatio));
      dmg = Math.min(dmg, Math.max(1, cap));
    }
    // 第 5 下强制压血：直接算到"只剩 1 点"，无视护甲与减伤
    let towerForceLow = false;
    if (opts.tower && towerStack >= 5) {
      towerForceLow = true;
      dmg = Math.max(1, p.hp - 1);
    }
    // Mixed damage bundled into one Bot hit shares the same spell-shield gate,
    // but still uses its own resistance type before both portions meet the shield.
    if (opts.bonusDamage > 0 && ['phys', 'magic', 'true'].includes(opts.bonusType)) {
      const bonusType = opts.bonusType;
      const bonusPen = bonusType === 'phys'
        ? clamp(Number(opts.penPct) || 0, 0, 100)
        : bonusType === 'magic' ? clamp(Number(opts.mpenPct) || 0, 0, 100) : 0;
      const bonusResistBase = bonusType === 'phys' ? s.armor : bonusType === 'magic' ? s.mr : 0;
      const bonusResist = bonusResistBase * (1 - bonusPen / 100);
      let bonus = Number(opts.bonusDamage) * gearDamageScale(opts.weaponTier || 0, defenseTier(p.equip));
      if (bonusType !== 'true') bonus *= 100 / (100 + Math.max(0, bonusResist));
      bonus *= 1 - s.dmgReduce;
      dmg += Math.max(0, Math.round(bonus));
    }
    if (p.hasBuff('bonePlating')) {
      const bf = p.getBuff('bonePlating');
      bf.data = (bf.data || 3) - 1;
      if (bf.data <= 0) p.removeBuff('bonePlating');
    }
    let rem = dmg;
    if (p.shield > 0) {
      const ab = Math.min(p.shield, rem);
      p.shield -= ab;
      rem -= ab;
      if (p.shield <= 0) { p.shieldT = 0; this.triggerShieldAugment(p); }
    }
    const healthLost = Math.min(Math.max(0, p.hp), rem);
    p.hp -= rem;
    let hardCcApplied = false;
    if (opts.cc && ['stun', 'root', 'blind', 'silence'].includes(opts.cc.kind)) {
      const ccDuration = clamp(Number(opts.cc.duration) || 0, 0, 5);
      if (ccDuration > 0) {
        p.cc(ccDuration, opts.cc.kind);
        hardCcApplied = ['stun', 'root'].includes(opts.cc.kind);
      }
    }
    // A real enemy hero hit or hard control contests an active extraction.
    // Shield-only hits do not reset it; towers, PvE damage and lingering DoT
    // stay non-interrupting so reaching the enemy fountain remains achievable.
    const enemyHeroHit = this.isEnemyPlayer(src);
    if (this.extract && enemyHeroHit && !opts.dot && (healthLost > 0 || hardCcApplied)) {
      this.interruptExtraction(healthLost > 0 ? '敌方英雄命中，撤离进度已重置' : '敌方英雄控制打断撤离');
    }
    if (!opts.dot && opts.slow) {
      const slowAmount = clamp(Number(opts.slow.amount) || 0, 0, 0.8);
      const slowDuration = clamp(Number(opts.slow.duration) || 0, 0, 5);
      if (slowAmount > 0 && slowDuration > 0) p.addSlow(slowAmount, slowDuration);
    }
    if (dmg > 0 && p.garenCounterArmed && p.hasBuff('garenW') && src && (src.def?.hero || src.isRemotePlayer || src.isBot)) {
      p.garenCounterArmed = false;
      this.fx.ring(p.pos.x,p.pos.z,.45,5,.38,0xa8d4ff);
      this.fx.skillImpact(p.pos.x,.8,p.pos.z,0xa8d4ff,1.35);
      for(const enemy of this.enemiesInRadius(p.pos.x,p.pos.z,5)) enemy.addSlow(.35,1.5);
      this.fx.text(p.pos.x,2.65,p.pos.z,'不屈反震','buff');
    }
    if (rem > 0 && !opts.dot && p.augments.includes('escape_velocity') && src && (src.def?.hero || src.isRemotePlayer || src.isBot) && !(p.augmentEscapeCd > 0)) {
      p.augmentEscapeT = 1.2;
      p.augmentEscapeCd = 8;
      this.fx.ring(p.pos.x, p.pos.z, .45, 2.5, .3, 0x77e6db);
      this.fx.text(p.pos.x, 2.5, p.pos.z, '受击推进', 'buff');
    }
    if(rem>0)triggerChampionHitReact(p.model,rem>=p.maxHp*.07,src?.pos?.x<p.pos.x?-1:1);
    if (p.augments.includes('second_wind') && p.hp <= p.maxHp * 0.35 && p.augmentSecondWindCd <= 0) {
      p.hp = Math.max(p.hp, 1);
      p.shield += p.maxHp * 0.22;
      p.shieldT = 3;
      p.augmentSecondWindCd = 45;
      this.fx.ring(p.pos.x, p.pos.z, 0.8, 4.5, 0.65, 0xff9c75);
      this.fx.burst(p.pos.x, 1.3, p.pos.z, 0xff9c75, 22, 5, 0.7, 3);
      this.fx.text(p.pos.x, 2.8, p.pos.z, '不屈余烬', 'buff');
    }
    p.combatT = 0;
    this.stats.damageTaken += dmg;
    if (!opts.dot) p.interrupt();
    this.ui.hurtFlash(dmg, p.maxHp);
    // 塔层数提示：让玩家看见"越打越痛"这件事本身
    if (opts.tower && towerStack >= 2) {
      const label = towerForceLow ? '第5下 · 强制濒死' : `第${towerStack}下 ×${towerMul.toFixed(1)}`;
      this.fx.text(p.pos.x, 2.9, p.pos.z, label, towerForceLow ? 'crit' : 'warn');
      this.ui.warn(`防御塔伤害递增 ${towerStack}/5`);
      if (towerForceLow) {
        this.fx.flash(p.pos.x, 1.4, p.pos.z, 6, 0.5, 0xff2a2a, 0.85);
        this.shake(0.85);
      }
    }
    if (!opts.dot) {
      sfx.hurt();
      this.shake(Math.min(0.5, dmg / 200) + (towerForceLow ? 0.4 : 0));
    }
    // 复苏之风
    if (p.hasRune('second_wind') && !(p.rcd.secondWind > 0)) {
      p.rcd.secondWind = 20;
      p.hots = p.hots || [];
      p.hots.push({ amt: (p.maxHp - p.hp) * 0.06, t: 5 });
    }
    // 骸骨镀层
    if (p.hasRune('bone_plating') && !(p.rcd.bonePlating > 0) && !p.hasBuff('bonePlating')) p.addBuff('bonePlating', 6, 3);
    // 反伤 / 减速攻击者
    if (opts.basic && src && src.alive) {
      if (p.flags.thorns) this.damageEnemy(src, s.ad * p.flags.thorns, 'magic', { noProc: true });
      if (p.flags.slowAttackers) src.addSlow(p.flags.slowAttackers, 1.5);
    }
    if (p.hp <= 0) this.tryKillPlayer(src);
    else {
      // 低血保命
      const ratio = p.hp / p.maxHp;
      if (ratio < 0.35 && p.flags.shieldLow && !(p.rcd.shieldLow > 0)) {
        p.rcd.shieldLow = 90;
        p.shield += p.flags.shieldLow;
        p.shieldT = 4;
        this.fx.text(p.pos.x, 2.8, p.pos.z, '护盾!', 'buff');
        sfx.skill('shield');
      }
      if (ratio < 0.3 && (p.flags.stasis || p.hasRune('perfect_timing')) && !(p.rcd.stasis > 0)) {
        p.rcd.stasis = 120;
        p.invuln = 2;
        this.fx.text(p.pos.x, 2.8, p.pos.z, '金身!', 'buff');
        this.fx.flash(p.pos.x, 1.3, p.pos.z, 2.5, 0.6, 0xffe27a, 0.6);
        sfx.skill('shield');
      }
    }
    // Lifesteal ACKs use actual health lost; damage absorbed by a normal shield
    // is not eligible, while other callers retain the legacy total-damage return.
    return opts.returnHealthDamage ? healthLost : dmg;
  }

  healPlayer(amount, cls = 'heal') {
    const p = this.player;
    if (p.dead || amount <= 0) return;
    amount *= 1 + (p.augmentStats.healPowerPct || 0);
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + amount);
    const got = p.hp - before;
    this.stats.healed += got;
    if (cls !== 'ls' || got > 3) this.fx.text(p.pos.x, 2.5, p.pos.z, '+' + Math.round(got), cls === 'ls' ? 'heal-sm' : 'heal');
  }

  triggerShieldAugment(p) {
    if (p.luxAfterglowT > 0) {
      p.luxAfterglowT = 0;
      this.fx.flash(p.pos.x,.9,p.pos.z,3,.3,0xfff2b2,.45);
      this.fx.ring(p.pos.x,p.pos.z,.4,4,.32,0xfff2b2);
      for (const e of this.enemiesInRadius(p.pos.x,p.pos.z,4)) this.damageEnemy(e,28+.18*p.stats.ap,'magic',{skill:true,noProc:true});
    }
    if (p.leonaAfterglow) {
      p.leonaAfterglow = false;
      this.fx.named('holy/sunburst',p.pos.x,.8,p.pos.z,{fit:4,color:0xffe58b,life:.4});
      this.fx.ring(p.pos.x,p.pos.z,.35,4,.35,0xffe58b);
      const targets=this.enemiesInRadius(p.pos.x,p.pos.z,4);
      for (const e of targets) this.damageEnemy(e,32+.18*p.stats.ap,'magic',{skill:true,noProc:true});
      if(targets.length)p.cd.w=Math.max(0,p.cd.w-p.cdMax.w*.2);
    }
  }

  tryKillPlayer(src, forceFinal = false) {
    const p = this.player;
    if (p.flags.revive && !p.reviveUsed) {
      p.reviveUsed = true;
      p.hp = p.maxHp * 0.5;
      p.invuln = 2.5;
      this.ui.announce('守护天使', '你从致命伤害中复活', 'level');
      this.fx.ring(p.pos.x, p.pos.z, 1, 8, 0.8, 0xffffff);
      this.fx.particles.burst(p.pos.x, 1.5, p.pos.z, 0xffffff, 40, 9, 1.0, 2);
      this.fx.named('holy/heal-aoe', p.pos.x, 1.4, p.pos.z, { fit: 8, color: 0xffffff, life: 1.1 });
      sfx.levelup();
      return;
    }
    p.hp = 0;
    // 已经倒地时不要再走一次阵亡判定：倒地窗口由 raid.down 自己倒计时决定
    if (p.downed && !forceFinal) return;
    // 有队友时进入"倒地"而不是立即阵亡，留出被救援的窗口
    if (!forceFinal && this.down && !p.downed && this.down.enter(p)) {
      this.down.lastKiller = src || null;
      return;
    }
    p.interruptSkillWindups?.();
    p.dead = true;
    const deathSeq = ++this.localDeathSeq;
    p.channel = null;
    this.search = null;
    this.extract = null;
    this.state = 'dead';
    this.deathCause = src && src.name ? src.name : '虚空';
    this.killer = src;
    if (this.net) {
      // 把自己的装备/背包随死亡一起广播：对手要能在你复活前搜刮遗骸（用户明确要求）
      const drop = [];
      for (const id of p.equip || []) if (id) drop.push({ id, qty: 1 });
      for (const it of p.backpack || []) if (it && it.id) drop.push({ id: it.id, qty: it.qty || 1 });
      this.net.send({
        t: 'pdead', q: deathSeq, k: src?.isBot ? (src.remoteId ?? src.id) : (src && src.remoteId ? src.remoteId : null), n: this.deathCause,
        x: r1(p.pos.x), z: r1(p.pos.z), hp: p.heroId,
        dr: drop.slice(0, 24),
      });
    }
    this.fx.named('shadow/dark-explosion', p.pos.x, 1.3, p.pos.z, { fit: 8, color: 0x8a3aff, life: 1 });
    sfx.death();
    this.ui.announce('你已阵亡', `被 ${this.deathCause} 击杀`, 'death');
    this.deadT = 0;
  }

  // ---------- 玩家事件 ----------
  onPlayerAttack() {
    if (this.search) { this.ui.warn('攻击动作打断了搜刮'); this.ui.readCancel && this.ui.readCancel(); }
    this.search = null;
  }

  onPlayerSkill(key, heroId=this.player.heroId, castId=null, motionOptions={}) {
    if (this.search) { this.ui.warn('施放技能打断了搜刮'); this.ui.readCancel && this.ui.readCancel(); }
    this.search = null;
    if(this.net)this.net.send({t:'sc',k:key,h:heroId,i:castId,ge:motionOptions.extendedSpin?1:0,fy:motionOptions.castFacingYaw,fh:motionOptions.facingHold});
  }

  placeMushroom(x, z) {
    // 不能放在墙里
    if (isWallAt(x, z)) return;
    const id = ++this.shroomSeq;
    this.addMushroom(x, z, id, true);
    if (this.net) this.net.send({ t: 'shroom', x: r1(x), z: r1(z), id });
  }

  addMushroom(x, z, id = null, mine = false) {
    if (this.mushrooms.length >= 10) {
      const old = this.mushrooms.shift();
      this.scene.remove(old.mesh);
    }
    const m = makeMushroom();
    m.group.position.set(x, 0, z);
    m.group.rotation.y = Math.random() * 6.28;
    this.scene.add(m.group);
    this.mushrooms.push({ id, x, z, mine, arm: 1.0, mesh: m.group, age: 0 });
  }

  popMushroom(id, broadcast = true) {
    const i = this.mushrooms.findIndex((m) => m.id === id);
    if (i < 0) return;
    const m = this.mushrooms[i];
    const p = this.player;
    const s = p.stats;
    this.fx.flash(m.x, 0.8, m.z, 4.6, 0.4, 0xff6a8a, 0.6);
    this.fx.ring(m.x, m.z, 0.5, 4.8, 0.4, 0xff6a8a);
    this.fx.particles.burst(m.x, 0.6, m.z, 0xd94a4a, 24, 8, 0.7, 6);
    sfx.explode();
    if (broadcast) {
      for (const e of this.enemiesInRadius(m.x, m.z, 4.6)) {
        this.damageEnemy(e, 80 + 0.45 * s.ap, 'magic', { skill: true });
        e.addSlow(0.4, 3);
      }
      if (p.augments.includes('teemo_r_cluster')) {
        for (let pulse = 1; pulse <= 4; pulse++) this.delay(pulse * 0.55, () => {
          this.fx.ring(m.x, m.z, 0.45, 4.6, 0.3, 0x8bdb55);
          this.fx.particles.burst(m.x, .4, m.z, 0x8bdb55, 10, 2.5, .42, 1.2);
          for (const e of this.enemiesInRadius(m.x, m.z, 4.6)) this.damageEnemy(e, 18 + 0.12 * s.ap, 'magic', { skill: true, noProc: true });
        });
      }
      if (this.net) this.net.send({ t: 'shroomPop', id });
    }
    this.scene.remove(m.mesh);
    this.mushrooms.splice(i, 1);
  }


  placeWard(x, z) {
    if (isWallAt(x, z)) return;
    const w = makeWard();
    w.group.position.set(x, 0, z);
    this.scene.add(w.group);
    const ward = { x, z, t: 90, radius: WARD_VISION_RADIUS, mesh: w.group, parts: w.parts };
    this.wards.push(ward);
    // 放置瞬间立刻重算视野，让迷雾真正被"拨开"，而不是等 0.24s 后
    this.visionT = 0;
    this.updateVision(0);
    // 视觉反馈：地面画一圈视野范围，玩家能直观看到守卫覆盖到哪
    this.fx.ring(x, z, 1.2, WARD_VISION_RADIUS, 0.9, 0xffe27a, 0.55);
    this.fx.particles.burst(x, 1.2, z, 0xffe27a, 20, 7, 0.7, 3);
    this.ui.toast(`侦查守卫已放置 · 视野半径 ${WARD_VISION_RADIUS}`);
    sfx.pickup();
    if (this.net) this.net.send({ t: 'ward', x: r1(x), z: r1(z) });
  }

  // ---------- 搜刮 ----------
  nearestContainer() {
    const p = this.player;
    let best = null, bd = 3.8;
    for (const c of this.containers) {
      if (c.opened && !c.loot.length) continue;
      const d = dist2(p.pos.x, p.pos.z, c.x, c.z);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  spawnGroundLoot(id, qty, x, z, ignorePid = null) {
    if (!ITEMS[id] || !(qty > 0)) return null;
    const dropId = `drop-${this.net?.id || 'solo'}-${++this.groundLootSeq}`;
    const c = this.addContainer('itemdrop', x, z, null, 'supply', dropId, {
      name: ITEMS[id].name, opened: true, loot: [{ id, qty }], scale: 0.7, broadcast: true,
    });
    c.itemDrop = true;
    c.ignorePid = ignorePid;
    const col = parseInt(RARITY[ITEMS[id].rarity].color.slice(1), 16);
    c.model.parts.glowMat.color.setHex(col);
    c.model.parts.glowMat.emissive.setHex(col);
    c.model.parts.glowMat.emissiveIntensity = 1.25;
    this.fx.ring(x, z, 0.5, 1.4, 0.45, col);
    return c;
  }

  dropInventoryItem(id, qty = 1) {
    const p = this.player;
    const index = p.backpack.findIndex((it) => it?.id === id && it.qty >= qty);
    if (index < 0 || !(qty > 0)) return false;
    const stack = p.backpack[index];
    stack.qty -= qty;
    if (stack.qty <= 0) p.backpack.splice(index, 1);
    if (this.net && !this.isHost) {
      this.net.send({ t: 'lootDrop', id, qty, x: r1(p.pos.x), z: r1(p.pos.z) });
    } else {
      this.spawnGroundLoot(id, qty, p.pos.x + Math.sin(p.yaw) * 3.2, p.pos.z + Math.cos(p.yaw) * 3.2);
    }
    p.dirty = true;
    sfx.pickup();
    this.ui.toast(`${ITEMS[id].name} 已丢到地上，队友可以拾取`);
    return true;
  }

  receiveGroundLoot(items) {
    const p = this.player;
    let count = 0;
    const leftItems = [];
    for (const it of items) {
      if (!ITEMS[it?.id] || !(it.qty > 0)) continue;
      let rem = it.qty;
      if (ITEMS[it.id].type === 'equip') {
        const slot = p.equip.indexOf(null);
        if (slot >= 0) { p.equip[slot] = it.id; rem--; p.dirty = true; }
      }
      // 普通拾取统一进入战利品背包；装备只有在有空位时才自动穿戴。
      // 快捷栏由玩家自行整理，避免搜到消耗品时被悄悄塞进快捷栏而不在背包里。
      if (rem > 0) rem = addToBackpack(p.backpack, it.id, rem);
      if (rem < it.qty) {
        count++;
        this.lootLog.push({ id: it.id, qty: it.qty - rem });
      }
      if (rem > 0) leftItems.push({ id: it.id, qty: rem });
    }
    if (count) {
      p.dirty = true;
      sfx.pickup();
      this.ui.toast(`已自动拾取队友分享的 ${count} 件物资`);
      if (this.ui.panelOpen) this.ui.renderBackpack();
    }
    return leftItems;
  }

  updateGroundLoot() {
    if (!this.isHost) return;
    for (const c of [...this.containers]) {
      if (c.type !== 'itemdrop' || !c.loot?.length) continue;
      const local = this.net?.id !== c.ignorePid && Math.hypot(this.player.pos.x - c.x, this.player.pos.z - c.z) <= 2.6;
      if (local) {
        const loot = c.loot.slice();
        this.takeLoot(c, loot);
        if (c.loot.length) continue;
        this.removeContainer(c);
        if (this.net) this.net.send({ t: 'open', id: c.id });
        this.ui.toast(`已自动拾取地面物资`);
        this.ui.renderHud?.();
        continue;
      }
      if (!this.net) continue;
      for (const [pid, remote] of this.remotes) {
        if (pid === c.ignorePid || remote.dead || Math.hypot(remote.pos.x - c.x, remote.pos.z - c.z) > 2.6) continue;
        const loot = c.loot.slice();
        this.net.send({ t: 'lootGive', to: pid, items: loot });
        c.loot = [];
        this.removeContainer(c);
        this.net.send({ t: 'open', id: c.id });
        break;
      }
    }
  }

  // 找到附近倒地的队友（用于救援）
  nearestDownedAlly() {
    const p = this.player;
    let best = null;
    let bestD = 1e9;
    const consider = (o) => {
      if (!o || !o.downed || o.removed || o.extracted) return;
      const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
      if (d <= DOWN.reviveRange && d < bestD) { bestD = d; best = o; }
    };
    if (this.remotes) for (const r of this.remotes.values()) consider(r);
    if (this.enemies) for (const e of this.enemies) if (e.isRemotePlayer) consider(e);
    return best;
  }

  // 本地玩家作为救援方的进度推进：按住交互键累计，松开回退
  updateRescue(dt, input, kb) {
    const p = this.player;
    if (!p || p.dead || p.downed) return;
    const target = this.nearestDownedAlly();
    if (!target) {
      this.rescueTarget = null;
      this.rescueProgress = 0;
      return;
    }
    this.rescueTarget = target;
    // 按住交互键 = 持续救援
    const pressing = input && kb && input.isDown(kb.interact);
    if (pressing) {
      this.rescueProgress = (this.rescueProgress || 0) + dt;
      // 通过远程玩家的抢救标记驱动其倒地计时
      target.rescuePressing = true;
      // 救援他人也要跟着"对方第几次倒地"变慢（与倒地方自己的规则一致）
      const need = typeof reviveTimeFor === 'function' ? reviveTimeFor(target.reviveCount || 0) : DOWN.reviveTime;
      if (this.rescueProgress >= need) {
        this.rescueProgress = 0;
        target.rescuePressing = false;
        // coop 下本地玩家无法直接改远端血量，发送救援完成消息
        if (this.net) this.net.send({ t: 'prescue', to: target.remoteId || target.id });
        this.ui.toast(`已救起 ${target.name}`);
      }
    } else {
      target.rescuePressing = false;
      this.rescueProgress = Math.max(0, (this.rescueProgress || 0) - dt * 0.8);
    }
  }

  // 交互键优先级：救队友 > 搜刮容器
  interact() {
    const p = this.player;
    if (p.dead || p.downed || this.search) return;
    // 附近有倒地的队友时，交互键用于救援而不是搜刮
    const downed = this.nearestDownedAlly();
    if (downed) {
      this.rescueTarget = downed;
      this.rescueT = (this.rescueT || 0) + 0.35;
      this.ui.toast(`正在救助 ${downed.name}…`);
      return;
    }
    const c = this.nearestContainer();
    if (!c) return;
    if (c.locked === 'baron' && !this.flags.baron) {
      this.ui.toast('需要先击杀纳什男爵');
      return;
    }
    if (c.opened) {
      if (c.foreign) {
        this.ui.toast('这个容器已经被队友搜刮过了');
        return;
      }
      // 未装入的溢出物资留在原容器；再次交互时自动尝试收入背包。
      this.openContainer(c);
      return;
    }
    this.search = { c, t: 0, dur: c.searchTime };
    sfx.search();
  }

  // 容器是否对玩家可见：沿用敌人血条的 32 单位 + LOS 规则（见 enemies.js updateModel）
  containerVisible(c) {
    const p = this.player;
    if (!p) return true;
    if (c.hiddenUntilNear > 0 && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > c.hiddenUntilNear) return false;
    const visible = this.isPositionVisible(c.x, c.z);
    if (!visible) return false;
    if (c.hiddenUntilNear > 0 && !c.discovered) {
      c.discovered = true;
      this.fx.ring(c.x, c.z, .4, 3.6, .55, 0x7beaff, .48);
      this.ui.toast(`发现隐藏珍藏：${c.name}`);
    }
    return true;
  }

  pulseLootRadar() {
    const p = this.player;
    const radarRange = 42;
    const targets = this.containers
      .filter((c) => !c.opened && c.type !== 'corpse' && c.type !== 'itemdrop')
      .filter((c) => !c.hiddenUntilNear || Math.hypot(c.x - p.pos.x, c.z - p.pos.z) <= c.hiddenUntilNear)
      .filter((c) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z) <= radarRange)
      .sort((a, b) => Math.hypot(a.x - p.pos.x, a.z - p.pos.z) - Math.hypot(b.x - p.pos.x, b.z - p.pos.z))
      .slice(0, 3);
    for (const c of targets) c.lootSignalT = 6;
    const me = this.net?.me?.();
    if (me && targets.length) {
      for (const mate of this.net.players || []) {
        if (mate.id !== me.id && mate.teamId != null && mate.teamId === me.teamId) {
          this.net.send({ t: 'lootPing', to: mate.id, ids: targets.map((c) => c.id) });
        }
      }
    }
    this.fx.ring(p.pos.x, p.pos.z, 1, 8, .5, 0x72f4ff, .32);
    this.ui.toast(targets.length ? `战利品雷达 · 42 米内标记 ${targets.length} 个补给点` : '战利品雷达 · 42 米内没有未开启补给点');
  }

  // 视野来源：玩家自身 + 已放置且未过期的视野道具（守卫/真眼/先知之眼）。
  // 用户要求"有视野道具就要能拨开战争迷雾"，所以这里必须是多源判定，
  // 之前只看玩家距离 36，导致插了守卫也看不到迷雾里的东西。
  visionSources() {
    const list = [{ x: this.player.pos.x, z: this.player.pos.z, r: this.playerVisionRadius || 36 }];
    for (const w of this.wards || []) {
      if (!w || w.t <= 0) continue;
      list.push({ x: w.x, z: w.z, r: w.radius || WARD_VISION_RADIUS });
    }
    return list;
  }

  isPositionVisible(x, z) {
    // globalRevealT 只揭开地图雾层；单位仍须处于本地视野或拥有单独的 revealedT，
    // 避免全图地图展示意外变成所有小兵、建筑和容器的全图侦测/锁定。
    const cx = Math.floor((x + HALF) / CS), cz = Math.floor((z + HALF) / CS);
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return false;
    // 网格负责雾面采样；精确目标可见性仍要对每个视野源做距离和 LOS 检查。
    // 只查格中心会让贴墙格里的目标穿墙显形，实时距离兜底也必须遵守同一规则。
    for (const src of this.visionSources()) {
      if (Math.hypot(x - src.x, z - src.z) < src.r && losClear(src.x, src.z, x, z)) return true;
    }
    return false;
  }

  updateVision(dt) {
    const wasGlobalReveal = this.globalRevealT > 0;
    this.globalRevealT = Math.max(0, this.globalRevealT - dt);
    // 大地图/单位可见性会立即随计时器更新；3D 迷雾也要在揭示结束这一帧重算，
    // 不要等常规 0.24 秒网格节拍才重新盖回战争迷雾。
    if (wasGlobalReveal && this.globalRevealT <= 0) this.visionT = 0;
    this.visionT -= dt;
    if (this.visionT > 0) return;
    this.visionT = 0.24;
    this.visionVisible.fill(0);
    const p = this.player.pos;
    this.visionFog.material.uniforms.reveal.value = this.globalRevealT > 0 ? 1 : 0;
    // 每个视野源（玩家 + 守卫）各自做一次圆形 + 视线遮挡填充，取并集
    for (const src of this.visionSources()) {
      const cx = Math.floor((src.x + HALF) / CS), cz = Math.floor((src.z + HALF) / CS);
      const cells = Math.ceil(src.r / CS);
      for (let zc = Math.max(0, cz - cells); zc <= Math.min(N - 1, cz + cells); zc++) {
        for (let xc = Math.max(0, cx - cells); xc <= Math.min(N - 1, cx + cells); xc++) {
          const x = (xc + 0.5) * CS - HALF, z = (zc + 0.5) * CS - HALF;
          if (Math.hypot(x - src.x, z - src.z) >= src.r) continue;
          // 守卫也被墙挡：隔墙看不到，避免"插一个眼照亮全图"
          if (!losClear(x, z, src.x, src.z)) continue;
          const i = zc * N + xc;
          this.visionVisible[i] = 1;
          this.visionExplored[i] = 1;
        }
      }
    }
    const fogMap=this.visionFog.material.uniforms.fogMap.value;
    const fogBytes=fogMap.image.data;
    for(let i=0;i<N*N;i++){
      const offset=i*4;
      fogBytes[offset]=this.visionVisible[i]?255:0;
      fogBytes[offset+1]=this.visionExplored[i]?255:0;
    }
    fogMap.needsUpdate=true;
    for (const e of this.enemies) {
      const visible = e.revealedT > 0 || this.isPositionVisible(e.pos.x, e.pos.z);
      if (e.group) e.group.visible = visible;
      // 小地图需要知道"这个敌人此刻是否可见"，与 3D 单位保持同一判定
      e.mapVisible = visible;
      // 是否在和你交战（小地图上给敌方玩家打感叹号）
      if (e.isRemotePlayer) {
        const d = Math.hypot(e.pos.x - this.player.pos.x, e.pos.z - this.player.pos.z);
        e.combatWithPlayer = visible && (this.player.combatT < 4) && d < 30;
      }
    }
  }

  // 掉落品质 → 光效色：与 UI 稀有度颜色严格一致（稀有蓝 / 史诗紫 / 传说金 / 大红绯红）
  lootTierColor(tableName) {
    const tb = LOOT_TABLES[tableName];
    if (!tb) return null;
    let best = -1;
    for (const e of tb.pool) {
      const it = ITEMS[e.id];
      if (!it || !it.rarity) continue;
      const order = RARITY[it.rarity] ? RARITY[it.rarity].order : 0;
      if (order > best) best = order;
    }
    const key = RARITY_KEYS[best] || 'common';
    return { key, color: parseInt(RARITY[key].color.slice(1), 16), order: best };
  }

  // 用户决定：容器本体保持中性色，品质只在开箱后逐个揭晓，靠"等待时长"制造期待感。
  // 保留 lootTierColor 用于开箱反馈染色与脚本取证，但不再改变容器外观。
  applyLootTier(c) {
    const tier = this.lootTierColor(c.table);
    if (!c.model || !c.model.parts) return tier;
    const gm = c.model.parts.glowMat;
    if (gm) {
      // 中性微光：不透露掉落品质
      gm.color.setHex(NEUTRAL_GLOW);
      gm.emissive.setHex(NEUTRAL_GLOW);
      gm.emissiveIntensity = c.type === 'itemdrop' ? 1.25 : c.opened ? 0.25 : 0.85;
    }
    c.tier = tier ? tier.key : 'common';
    c.tierColor = tier ? tier.color : NEUTRAL_GLOW;
    return tier;
  }

  // 单件道具的"展示等待时长"：品质越高、占格越大，等得越久（用户要求 0.5s ~ 3s+）
  revealDelay(itemId) {
    const def = ITEMS[itemId];
    if (!def) return 0.5;
    const order = def.rarity && RARITY[def.rarity] ? RARITY[def.rarity].order : 0;
    const base = [0.5, 0.7, 1.0, 1.5, 2.2, 3.0][order] || 0.5;
    // 大格子在同品质内再多等一点：3×6 绯红再 +0.5s
    const cells = def.size ? def.size.w * def.size.h : 1;
    return Number((base + Math.min(0.5, Math.max(0, cells - 1) * 0.06)).toFixed(2));
  }

  rollLoot(tableName, opts = {}) {
    const tb = LOOT_TABLES[tableName] || LOOT_TABLES.supply;
    const items = [];
    const n = randInt(tb.rolls[0], tb.rolls[1]) + Math.max(0, Math.floor(opts.extraRolls || 0));
    for (let i = 0; i < n; i++) {
      // Equipment quality is weighted down at roll time so every loot source
      // follows the same white > green > blue > purple > gold > red curve.
      const equipEntries = tb.pool.filter((entry) => ITEMS[entry.id]?.type === 'equip');
      const weightedPool = tb.pool.filter((entry) => ITEMS[entry.id]?.type !== 'equip');
      if (equipEntries.length) {
        const equipWeight = equipEntries.reduce((sum, entry) => sum + entry.w, 0) * (opts.luckActive ? 2 : 1);
        const rarityChances = opts.luckActive
          ? LUCKY_EQUIP_RARITY_DROP_CHANCES
          : EQUIP_RARITY_DROP_CHANCES;
        for (const [rarity, chance] of Object.entries(rarityChances)) {
          // 各来源保留自己的装备总体权重，但每次装备抽取遵循用户指定的六档条件概率。
          // 某张 loot table 缺少该品质时，从全装备目录补候选，避免低阶箱把高品质概率吞掉。
          const tableCandidates = equipEntries.filter((entry) => ITEMS[entry.id]?.rarity === rarity);
          const candidates = tableCandidates.length
            ? tableCandidates
            : Object.entries(ITEMS)
              .filter(([, item]) => item.type === 'equip' && item.rarity === rarity)
              .map(([id]) => ({ id, w: 1 }));
          const subtotal = candidates.reduce((sum, entry) => sum + entry.w, 0);
          if (!subtotal) continue;
          for (const entry of candidates) weightedPool.push({ ...entry, w: equipWeight * chance * entry.w / subtotal });
        }
      }
      const e = weightedPick(weightedPool);
      const qty = e.qty ? randInt(e.qty[0], e.qty[1]) : 1;
      const ex = items.find((it) => it.id === e.id && ITEMS[e.id].type !== 'equip');
      if (ex) ex.qty += qty;
      else items.push({ id: e.id, qty });
    }
    const gold = randInt(tb.gold[0], tb.gold[1]);
    return { items, gold };
  }

  openContainer(c, serverGranted = false, requestNonce = null) {
    if (!c) return;
    if (c.opened) {
      if (c.loot && c.loot.length) {
        const remaining = c.loot.slice().sort((a, b) => (RARITY[ITEMS[a.id]?.rarity]?.order ?? 0) - (RARITY[ITEMS[b.id]?.rarity]?.order ?? 0));
        const left = this.takeLoot(c, remaining);
        this.ui.lootPopup(c.name, remaining, 0, { headNote: left.length ? '空间不足 · 未装入物品仍留在原地' : '装备自动穿戴 · 其余已入背包' });
        if (left.length) this.ui.warn('背包空间不足，装不下的物品仍留在原处');
        else this.ui.toast('装备已自动穿戴 · 其余物资已收入背包');
        this.ui.renderHud?.();
      }
      return;
    }
    if (this.pendingContainerRewards.has(c.id)) {
      this.ui.toast('正在等待服务端确认开箱…');
      return;
    }
    if (this.net && !serverGranted) {
      if (this.pendingContainerOpens.has(c.id)) return;
      const nonce = ++this.containerOpenRequestSeq;
      this.pendingContainerOpens.set(c.id, nonce);
      this.net.send({ t: 'openClaim', id: c.id, n: nonce });
      const timer = setTimeout(() => {
        if (this.pendingContainerOpens.get(c.id) !== nonce) return;
        this.pendingContainerOpens.delete(c.id);
        this.pendingContainerOpenTimers.delete(c.id);
        this.net?.send({ t: 'openCancel', id: c.id, n: nonce });
        this.ui.toast('开箱请求超时，可以重新交互');
      }, 8000);
      this.pendingContainerOpenTimers.set(c.id, timer);
      this.ui.toast('正在争夺容器开启权…');
      return;
    }
    if (this.net && serverGranted && (!Number.isSafeInteger(requestNonce) || requestNonce <= 0)) return;
    const prepared = this.prepareContainerOpen(c);
    if (this.net && serverGranted) {
      this.pendingContainerRewards.set(c.id, { nonce: requestNonce, prepared, container: c, attempts: 1 });
      this.sendContainerOpenCommit(c.id, requestNonce);
      this.ui.toast('正在确认战利品…');
      return;
    }
    this.finalizeContainerOpen(c, prepared);
  }

  prepareContainerOpen(c) {
    // PvP 遗骸/地面预置物不可按随机表重抽，防止预置物凭空增值。
    const preloaded = Array.isArray(c.loot) && c.loot.length > 0;
    const hasEquipmentPool = !preloaded && !!LOOT_TABLES[c.table]?.pool.some((entry) => ITEMS[entry.id]?.type === 'equip');
    const luckActive = hasEquipmentPool && this.player.lootLuckContainers > 0;
    const hotzoneActive = hasEquipmentPool && this.player.augments.includes('hotzone_contract');
    const hotzoneProc = hotzoneActive && (this.player.augmentHotzoneContainers + 1) % 3 === 0;
    const rolled = preloaded
      ? { items: c.loot.slice(), gold: c.gold || 0 }
      : this.rollLoot(c.table, { luckActive, extraRolls: hotzoneProc ? 1 : 0 });
    return { ...rolled, preloaded, luckActive, hotzoneActive, hotzoneProc };
  }

  sendContainerOpenCommit(id, nonce) {
    const pending = this.pendingContainerRewards.get(id);
    if (!pending || pending.nonce !== nonce) return;
    this.net?.send({ t: 'openCommit', id, n: nonce });
    clearTimeout(this.pendingContainerCommitTimers.get(id));
    const timer = setTimeout(() => {
      const current = this.pendingContainerRewards.get(id);
      if (!current || current.nonce !== nonce) return;
      if (current.attempts < 5) {
        current.attempts++;
        this.sendContainerOpenCommit(id, nonce);
      } else {
        if (!current.warned) {
          current.warned = true;
          this.ui.warn('开箱确认延迟，正在查询服务器结算状态…');
        }
        this.net?.send({ t: 'openStatus', id, n: nonce });
        const retryTimer = setTimeout(() => {
          const latest = this.pendingContainerRewards.get(id);
          if (!latest || latest.nonce !== nonce) return;
          this.net?.send({ t: 'openCancel', id, n: nonce });
          this.pendingContainerRewards.delete(id);
          this.pendingContainerCommitTimers.delete(id);
          this.ui.warn('服务器状态仍不可达，最后一箱战利品状态未知；将继续结算');
          this.resumePendingFinish();
        }, 3000);
        this.pendingContainerCommitTimers.set(id, retryTimer);
      }
    }, 1200);
    this.pendingContainerCommitTimers.set(id, timer);
  }

  finalizeContainerOpen(c, prepared) {
    c.opened = true;
    if (this.player.augments.includes('field_triage') && this.player.augmentFieldTriageCd <= 0
      && (this.player.hp < this.player.maxHp || this.player.mp < this.player.maxMp)) {
      this.player.augmentFieldTriageCd = 12;
      if (this.player.hp < this.player.maxHp) this.healPlayer(this.player.maxHp * 0.04, 'heal');
      this.player.mp = Math.min(this.player.maxMp, this.player.mp + this.player.maxMp * 0.04);
      this.fx.ring(this.player.pos.x, this.player.pos.z, 0.4, 2.1, 0.3, 0x9ce8a2);
      this.fx.text(this.player.pos.x, 2.5, this.player.pos.z, '战地补给', 'buff');
    }
    if (this.player.augments.includes('adrenal_drive')) this.player.augmentCrateStrikeT = 8;
    const { items, gold, preloaded, luckActive, hotzoneActive, hotzoneProc } = prepared;
    if (luckActive) {
      this.player.lootLuckContainers--;
      this.fx.ring(c.x, c.z, 0.4, 3.2, 0.48, 0x8edfff);
      this.fx.named('pickups/loot-beam', c.x, 0.9, c.z, { fit: 4.2, color: 0x8edfff, life: 0.68 });
      this.ui.toast(`寻宝芯片触发 · 装备权重 ×2 · 剩余 ${this.player.lootLuckContainers} 个容器`);
    }
    if (hotzoneActive) this.player.augmentHotzoneContainers++;
    if (hotzoneProc) {
      this.player.revealT = Math.max(this.player.revealT, 6);
      this.fx.named('arcane/magic-circle-cast', c.x, 0.65, c.z, { fit: 5, color: 0xff8f66, life: 0.82 });
      this.fx.ring(c.x, c.z, 0.5, 5, 0.55, 0xff8f66);
      this.ui.announce('高危补给契约', '额外战利品已触发 · 你的位置暴露 6 秒', 'level');
    }
    c.loot = items;
    this.player.raidGold += gold;
    // 2026-12-07：搜刮也给经验，低强度局不再卡在 Lv3、首强化空置
    if (!preloaded) this.player.gainXp(c.type === 'baron' ? 200 : 80);
    this.stats.opened++;
    sfx.pickup();
    // 按品质升序排列：先出白，最后出大红/传说，把最好的留到最后（期待感）
    const sorted = items.slice().sort((a, b) => {
      const oa = RARITY[ITEMS[a.id]?.rarity]?.order ?? 0;
      const ob = RARITY[ITEMS[b.id]?.rarity]?.order ?? 0;
      return oa - ob;
    });
    let bestOrder = -1;
    let bestKey = 'common';
    for (const it of sorted) {
      const def = ITEMS[it.id];
      const order = def?.rarity && RARITY[def.rarity] ? RARITY[def.rarity].order : 0;
      if (order > bestOrder) { bestOrder = order; bestKey = def?.rarity || 'common'; }
    }
    const dropColor = parseInt(RARITY[bestKey].color.slice(1), 16);
    c.dropTier = bestKey;
    this.fx.particles.burst(c.x, 1.0, c.z, NEUTRAL_GLOW, 12, 4, 0.6, 3);
    const revealed = sorted.map((it) => ({ ...it }));
    const overflow = this.takeLoot(c, sorted);
    this.showLootReveal(c, {
      items: revealed,
      gold,
      overflow: overflow.length,
      revealDelay: (id) => this.revealDelay(id),
      onReveal: (it, idx) => {
        // 每件道具揭晓时给一次反馈：品质越高越明显
        const def = ITEMS[it.id];
        const order = def?.rarity && RARITY[def.rarity] ? RARITY[def.rarity].order : 0;
        const col = parseInt(RARITY[def.rarity].color.slice(1), 16);
        if (order >= 3) {
          this.fx.ring(c.x, c.z, 0.6, order >= 4 ? 4 : 3, 0.45, col);
          sfx.crit();
        } else if (order >= 2) {
          sfx.gold();
        } else {
          sfx.click();
        }
      },
      onDone: () => {
        this.fx.named('pickups/loot-beam', c.x, 0.6, c.z, {
          fit: bestOrder >= 4 ? 4 : 3,
          color: dropColor,
          life: bestOrder >= 4 ? 1.0 : 0.8,
        });
        if (bestOrder >= 3) this.fx.ring(c.x, c.z, 0.6, bestOrder >= 4 ? 4.2 : 3, 0.5, dropColor);
      },
    });
  }

  // 逐件揭晓弹窗；物资已在动画揭晓前自动入包，不需要二次领取。
  showLootReveal(c, opts = {}) {
    const list = (opts.items || c.loot || []).slice().sort(
      (a, b) => (RARITY[ITEMS[a.id]?.rarity]?.order ?? 0) - (RARITY[ITEMS[b.id]?.rarity]?.order ?? 0),
    );
    if (!list.length) { this.ui.toast('这个容器已经空了'); return; }
    this.ui.lootPopup(c.name, list, opts.gold || 0, {
      headNote: opts.overflow ? `已自动拾取 · ${opts.overflow}件因空间不足留在原地` : '装备自动穿戴 · 其余已入背包',
      revealDelay: opts.revealDelay,
      onReveal: opts.onReveal,
      onDone: opts.onDone,
    });
    if (opts.overflow) this.ui.warn(`背包空间不足，${opts.overflow} 件仍留在容器里`);
    if (this.ui.panelOpen) this.ui.renderBackpack();
  }

  takeLoot(c, selected = c.loot) {
    const p = this.player;
    const left = [];
    let took = 0;
    const selectedSet = new Set(selected || []);
    for (const it of c.loot) {
      if (!selectedSet.has(it)) { left.push(it); continue; }
      let rem = it.qty;
      const def = ITEMS[it.id];
      if (def.type === 'equip') {
        const slot = p.equip.indexOf(null);
        if (slot >= 0) {
          p.equip[slot] = it.id;
          rem--;
          p.dirty = true;
        }
      }
      // 全部非装备战利品直接入背包；装备无空位时也走同一回退路径。
      if (rem > 0) rem = addToBackpack(p.backpack, it.id, rem);
      if (rem < it.qty) {
        took++;
        const ex = this.lootLog.find((l) => l.id === it.id);
        if (ex) ex.qty += it.qty - rem;
        else this.lootLog.push({ id: it.id, qty: it.qty - rem });
      }
      if (rem > 0) left.push({ id: it.id, qty: rem });
    }
    c.loot = left;
    if (took) { p.dirty = true; sfx.pickup(); }
    if (took && this.ui.panelOpen) this.ui.renderBackpack();
    // 提示由调用方统一给出，这里不重复 toast
    return left;
  }

  // ---------- 撤离 ----------
  extractionStatus(ex) {
    const p = this.player;
    if (ex.require === 'baron' && !this.flags.baron) return { ok: false, reason: '需要先击杀纳什男爵' };
    if (ex.require === 'kills10' && this.stats.kills < 10) return { ok: false, reason: `需要本局击杀 ≥ 10（当前 ${this.stats.kills}）` };
    if (ex.cost && this.profile.gold + p.raidGold < ex.cost) return { ok: false, reason: `金币不足（需要 ${ex.cost}）` };
    return { ok: true };
  }

  updateExtraction(dt) {
    const p = this.player;
    let inside = null;
    for (const ex of this.extractions) {
      const d = dist2(p.pos.x, p.pos.z, ex.x, ex.z);
      ex.near = d < ex.radius + 14;
      if (d < ex.radius) inside = ex;
      const st = this.extractionStatus(ex);
      ex.available = st.ok;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
      ex.pillar.material.opacity = st.ok ? 0.1 + pulse * 0.1 : 0.04;
      ex.beam.material.opacity = st.ok ? 0.35 + pulse * 0.3 : 0.08;
      ex.ring.material.opacity = st.ok ? 0.85 : 0.25;
      ex.portal.rotation.y += dt * (st.ok ? .48 : .12);
      ex.portalCore.rotation.y += dt * (st.ok ? 1.2 : .38);
      ex.portalCore.position.y = 3.5 + Math.sin(this.time * 2.5) * .15;
      for (let i=0;i<ex.pylons.length;i++) ex.pylons[i].rotation.y += dt * (i%2 ? .6 : -.6);
    }
    if (inside && inside.available) {
      if (!this.extract || this.extract.id !== inside.id) {
        this.extract = { id: inside.id, t: 0, dur: inside.hold, ex: inside };
        sfx.skill('cast');
      }
      this.extract.t += dt;
      if (this.extract.t >= this.extract.dur) {
        const cost = inside.cost || 0;
        this.finish('extract', cost);
      }
    } else {
      // 撤离读条被打断（走出圈）：这是玩家最容易归因成「游戏坏了」的时刻
      if (this.extract) {
        this.ui.warn('已离开撤离范围，读条中断');
        this.ui.readCancel && this.ui.readCancel();
      }
      this.extract = null;
    }
    this.insideExtraction = inside;
  }

  interruptExtraction(reason) {
    if (!this.extract) return false;
    this.extract = null;
    this.ui.warn(reason);
    this.ui.readCancel && this.ui.readCancel();
    return true;
  }

  // ---------- 结束 ----------
  finish(result, cost = 0) {
    if (this.state === 'ended') return;
    for (const [id, nonce] of this.pendingContainerOpens) {
      clearTimeout(this.pendingContainerOpenTimers.get(id));
      this.pendingContainerOpenTimers.delete(id);
      this.net?.send({ t: 'openCancel', id, n: nonce });
    }
    this.pendingContainerOpens.clear();
    if (this.pendingContainerRewards.size) {
      if (this.pendingFinish) return; // 终局原因锁定为首次请求，防止撤离结果被后续菜单动作覆盖。
      this.pendingFinish = { result, cost };
      this.state = 'settling';
      this.ui.toast('正在同步最后一箱战利品，确认后结束对局…');
      this.pendingFinishTimeout = setTimeout(() => {
        if (!this.pendingFinish || !this.pendingContainerRewards.size) return;
        for (const [id, pending] of this.pendingContainerRewards) {
          this.net?.send({ t: 'openStatus', id, n: pending.nonce });
        }
        this.ui.warn('开箱确认超时，正在做最终状态查询…');
        this.pendingFinishTimeout = setTimeout(() => this.abandonUnknownContainerCommits(), 4000);
      }, 15000);
      return;
    }
    this.state = 'ended';
    this.player.interruptSkillWindups?.();
    // 结束对局时清掉倒地状态，避免 HUD 残留半透明的倒地面板
    if (this.down && this.down.active) {
      this.down.active = false;
      this.down.progress = 0;
      this.player.downed = false;
      setChampionDowned(this.player.model,false);
    }
    if (this.net && result === 'extract') this.net.send({ t: 'pext' });
    const p = this.player;
    const list = (arr) => arr.filter(Boolean).map((s) => ({ id: s.id, qty: s.qty }));
    const backpack = list(p.backpack);
    const quick = list(p.quick);
    const equip = p.equip.filter(Boolean).map((id) => ({ id, qty: 1 }));
    const safe = list(p.safe);
    const cargoItems = backpack.filter((item) => ITEMS[item.id]?.type !== 'equip');
    const cargoBonus = result === 'extract' && p.augments.includes('cargo_broker')
      ? Math.min(300, Math.round(listValue(cargoItems) * 0.10))
      : 0;
    const results = {
      result,
      mode: this.mode,
      hero: p.heroId,
      level: p.level,
      augments: p.augments.slice(),
      kills: this.stats.kills,
      heroKills: this.stats.heroKills,
      bossKills: this.stats.bossKills,
      opened: this.stats.opened,
      duration: this.time,
      timeLeft: this.timeLeft,
      // 2026-12-07：原 bounty_hunter 只给 tier*6 的 20%（全场最多 82 金），
      // 改为撤离时按局内金币 25% 结算（上限 400）；保险同步 180→120。
      gold: p.raidGold
        + (result === 'extract' && p.augments.includes('extraction_insurance') ? 120 : 0)
        + (result === 'extract' && p.augments.includes('bounty_hunter') ? Math.min(400, Math.round(p.raidGold * 0.25)) : 0)
        + cargoBonus,
      cargoBonus,
      cost,
      backpack,
      quick,
      equip,
      safe,
      lootLog: this.lootLog.slice(),
      cause: this.deathCause || null,
    };
    if (result === 'extract') sfx.extract();
    this.onEnd(results);
  }

  resumePendingFinish() {
    if (!this.pendingFinish || this.pendingContainerRewards.size) return;
    clearTimeout(this.pendingFinishTimeout);
    this.pendingFinishTimeout = null;
    const pending = this.pendingFinish;
    this.pendingFinish = null;
    this.finish(pending.result, pending.cost);
  }

  abandonUnknownContainerCommits() {
    if (!this.pendingFinish || !this.pendingContainerRewards.size) return;
    for (const [id, pending] of this.pendingContainerRewards) {
      clearTimeout(this.pendingContainerCommitTimers.get(id));
      this.pendingContainerCommitTimers.delete(id);
      this.net?.send({ t: 'openCancel', id, n: pending.nonce });
    }
    this.pendingContainerRewards.clear();
    this.ui.warn('服务器状态仍不可达，最后一箱战利品状态未知；将继续结算');
    this.resumePendingFinish();
  }

  // ---------- 主循环 ----------
  update(dt, input, realDt = dt) {
    if (this.state === 'ended' || this.state === 'settling') return;
    this.time += dt;
    this.updateAirdrops();
    this.updateGroundLoot();
    this.pathBudget = 8; // 穿模修复 F4：提高寻路预算，避免多单位竞争时归位野怪拿不到预算而穿墙
    // 营地重生：到期后整营重新生成，并登记到 UID 索引供联机快照使用
    if (this.isHost && this.campRespawns.length) {
      for (let i = this.campRespawns.length - 1; i >= 0; i--) {
        const q = this.campRespawns[i];
        if (this.time < q.at) continue;
        this.campRespawns.splice(i, 1);
        const before = this.enemies.length;
        this.spawnCamp(q.def);
        for (let j = before; j < this.enemies.length; j++) this.enemyByUid.set(this.enemies[j].uid, this.enemies[j]);
      }
    }
    // 精英分批投放：180s 4 只 / 360s 2 只 / 540s 2 只。
    // 原实现 180s 一次性刷 8 只，掉落池约 13,830 EV，会把整局节奏压成"打精英"。
    if (this.isHost) {
      const eliteWaves = [[180, 4], [360, 2], [540, 2]];
      for (let wi = 0; wi < eliteWaves.length; wi++) {
        const [at, count] = eliteWaves[wi];
        if (this.time < at) continue;
        const flag = wi === 0 ? 'eliteHeroesSpawned' : `eliteWave${wi + 1}`;
        if (this[flag]) continue;
        this[flag] = true;
        for (const spawn of mapInfo.eliteSpawns.slice(0, count)) {
          const hero = new Enemy(this, spawn.type, this.sideView ? toSideLaneX(spawn.x, spawn.z) : spawn.x, this.sideView ? this.sideLaneCenterZ : spawn.z);
          this.enemies.push(hero);
          this.enemyByUid.set(hero.uid, hero);
        }
        if (wi === 0) this.ui?.announce('虚空精英进入战场', '高价值营地已开放，继续发育并留意敌方动向与撤离路线。', 'hero');
      }
    }
    if (this.state === 'playing') {
      // 倒地期间冻结全局倒计时：倒地窗口（30s）+ 自我急救（5s）不能被对局时限吃掉，
      // 否则会出现"还没救起来，时间到了直接结束"的体验断裂。救援结束后计时继续。
      const downedPause = !!(this.player && this.player.downed);
      if ((!this.net || this.isHost) && !downedPause) {
        this.timeLeft -= dt;
        if (this.timeLeft <= 120 && !this.warned.t120) {
          this.warned.t120 = true;
          this.ui.warn('距离虚空吞噬峡谷还剩 2 分钟！');
          sfx.warn();
        }
        if (this.timeLeft <= 30 && !this.warned.t30) {
          this.warned.t30 = true;
          this.ui.warn('最后 30 秒！立即前往撤离点！');
          sfx.warn();
        }
        if (this.timeLeft <= 0) {
          // 此处已排除倒地中（外层 !downedPause），直接按超时结束
          this.player.interruptSkillWindups?.();
          this.player.dead = true;
          this.player.hp = 0;
          this.finish('timeout');
          return;
        }
      }
    }

    // 延时器
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) {
        this.timers.splice(i, 1);
        t.fn();
      }
    }

    const p = this.player;
    if (this.state === 'playing') {
      p.update(dt, input);
      // Bot：单机/房主权威驱动，与玩家同一帧推进；非房主不运行 Bot 逻辑。
      for (const b of this.bots) b.update(dt);
      updatePlayerEffects(this, p, dt);
      // 持续治疗
      if (p.hots && p.hots.length) {
        for (let i = p.hots.length - 1; i >= 0; i--) {
          const h = p.hots[i];
          this.healPlayer((h.amt / 5) * dt, 'ls');
          h.t -= dt;
          if (h.t <= 0) p.hots.splice(i, 1);
        }
      }
      if (p.guinsooT > 0) {
        p.guinsooT -= dt;
        if (p.guinsooT <= 0) {
          p.guinsooStacks = 0;
          p.dirty = true;
        }
      }
      // 搜刮
      if (this.search) {
        const s = this.search;
        if (dist2(p.pos.x, p.pos.z, s.c.x, s.c.z) > 5 || p.dead) {
          // 走远了导致中断：必须说清原因，否则玩家会以为「游戏没反应」
          if (!p.dead && dist2(p.pos.x, p.pos.z, s.c.x, s.c.z) > 5) this.ui.warn('离得太远，搜刮中断');
          this.ui.readCancel && this.ui.readCancel();
          this.search = null;
        } else {
          s.t += dt;
          if (Math.random() < dt * 6) sfx.search();
          if (s.t >= s.dur) {
            this.search = null;
            this.openContainer(s.c);
          }
        }
      }
      this.updateExtraction(dt);
    } else if (this.state === 'dead') {
      this.deadT += dt;
      p.model.group.rotation.x = -Math.min(1, this.deadT * 2) * (Math.PI / 2);
      if (this.deadT > 2.6) {
        this.finish('dead');
        return;
      }
    }

    // 敌人
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.update(dt);
      if (e.removed) {
        this.enemies.splice(i, 1);
        this.enemyByUid.delete(e.uid);
      }
    }
    this.updateVision(dt);
    if (!this.net || this.isHost) this.waves.update(dt);
    if (this.down) this.down.update(dt, input);
    this.updateRescue(dt, input, this.player && this.player.binds);

    // 敌人互相推开（穿模修复 F1：推完必须重新解墙碰撞，否则静止单位会被永久推进墙里）
    const list = this.enemies;
    const pushed = new Set();
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.def.fixed) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.def.fixed) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const rr = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.5;
          a.pos.x -= (dx / d) * push;
          a.pos.z -= (dz / d) * push;
          b.pos.x += (dx / d) * push;
          b.pos.z += (dz / d) * push;
          pushed.add(a);
          pushed.add(b);
        }
      }
    }
    // 被推动过的单位统一夹回可行走区域（每帧只解一次，避免高频开销）
    for (const e of pushed) {
      const wr = Math.min(e.radius, 1.6);
      resolveCircle(e.pos, wr);
      if (e.group) e.group.position.set(e.pos.x, e.group.position.y, e.pos.z);
    }
    this.updateProjectiles(dt);

    // 蘑菇
    for (let i = this.mushrooms.length - 1; i >= 0; i--) {
      const m = this.mushrooms[i];
      m.age += dt;
      m.arm -= dt;
      m.mesh.scale.setScalar(Math.min(1, m.age * 5) * (1 + Math.sin(this.time * 4 + i) * 0.05));
      if (m.arm > 0 || !m.mine) continue;
      let trig = false;
      for (const e of this.enemies) {
        if (!e.alive || e.def.structure) continue;
        if (dist2(e.pos.x, e.pos.z, m.x, m.z) < 1.7 + e.radius * 0.5) {
          trig = true;
          break;
        }
      }
      if (trig) this.popMushroom(m.id, true);
    }

    // 侦查守卫
    for (let i = this.wards.length - 1; i >= 0; i--) {
      const w = this.wards[i];
      w.t -= dt;
      w.parts.eye.rotation.y += dt * 2;
      for (const e of this.enemies) {
        if (e.alive && dist2(e.pos.x, e.pos.z, w.x, w.z) < 45) e.revealedT = 0.5;
      }
      if (w.t <= 0) {
        this.scene.remove(w.mesh);
        this.wards.splice(i, 1);
        this.visionT = 0; // 视野源消失，立即重算，避免多留一格假视野
      }
    }
    // 容器动画
    for (const c of this.containers) {
      if (c.lootSignalT > 0) c.lootSignalT = Math.max(0, c.lootSignalT - dt);
      if (c.type === 'itemdrop') {
        c.dropT = (c.dropT || 0) + dt;
        c.model.group.rotation.y += dt * 0.55;
        c.model.group.position.y = 0.035 + Math.sin(c.dropT * 2.4) * 0.045;
        if (c.model.parts.halo) c.model.parts.halo.rotation.z += dt * 0.7;
        c.model.group.visible = this.containerVisible(c);
        continue;
      }
      const target = c.opened ? 1 : 0;
      if (c.anim !== target) {
        c.anim += (target - c.anim) * Math.min(1, dt * 8);
        c.model.parts.lidPivot.rotation.x = -c.anim * 1.9;
        if (c.anim > 0.5) {
          c.model.parts.beacon.visible = false;
          c.model.parts.glowMat.emissiveIntensity = 0.25;
        }
      } else if (!c.opened) {
        c.model.parts.beacon.rotation.y += dt * 2;
        c.model.parts.beacon.position.y = 1.9 + Math.sin(this.time * 2.5 + c.x) * 0.15;
      }
      // 品质光效遵守与敌人血条一致的 32 单位 + 遮挡规则：看不见的容器不发光，
      // 避免玩家靠光束隔墙定位宝箱；已开箱的容器保留微光作为"已搜过"标记。
      if (!c.opened) {
      const gated = this.containerVisible(c);
        if (c.beaconShown !== gated) {
          c.beaconShown = gated;
          c.model.parts.beacon.visible = gated;
          c.model.parts.glowMat.emissiveIntensity = gated ? 1.2 : 0.18;
        }
      }
    }
    updateWorld(dt, p.pos.x, p.pos.z, (x, z) => this.isPositionVisible(x, z));
    this.updateCamera(dt, realDt);
    this.fx.update(dt, this.camera, this.ui.width, this.ui.height);
    // ---------- 联机同步 ----------
    if (this.net) {
      this.netT += dt;
      this.esT += dt;
      this.fxT += dt;
      if (this.fxT >= 1) {
        this.fxT = 0;
        this.fx.budget = 60;
      }
      if (this.netT >= 0.066) {
        this.netT = 0;
        this.sendPs();
      }
      if (this.isHost && this.esT >= 0.11) {
        this.esT = 0;
        this.sendEs();
      }
      if (this.isHost && this.bots.length) {
        this.botT += dt;
        if (this.botT >= 0.125) { this.botT = 0; this.sendBs(); }
      }
      for (const r of this.remotes.values()) r.update(dt);
      for (const r of this.botViews.values()) r.update(dt);
    }
  }

  // 标记哪些队友挡住了相机视线（相机 → 玩家端点之间的圆柱体判定）
  // coop 队友在 this.remotes（RemotePlayer），pvp 队友是 enemies 里的 puppet，两处都查。
  updateAllyOcclusion(px, py, pz, cx, cy, cz) {
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-4) return;
    const len = Math.sqrt(len2);
    const active = len > 2.2; // 相机贴太近时不判，避免闪一下
    const list = [];
    if (this.remotes) for (const r of this.remotes.values()) if (r && !r.removed && r.pos) list.push(r);
    if (this.enemies) for (const e of this.enemies) if (e && e.isRemotePlayer) list.push(e);
    for (const o of list) {
      if (!active) { o.occludedByCamera = false; continue; }
      const pr = (o.radius || 0.6) * 1.15;
      const h = o.model && o.model.height ? o.model.height : 2;
      const vx = o.pos.x - cx, vz = o.pos.z - cz;
      const t = (vx * dx + vz * dz) / (dx * dx + dz * dz + 1e-6);
      if (t <= 0.05 || t >= 0.98) { o.occludedByCamera = false; continue; }
      // 水平投影落进队友横向半径？
      const projX = cx + dx * t, projZ = cz + dz * t;
      const horiz = Math.hypot(o.pos.x - projX, o.pos.z - projZ);
      if (horiz > pr) { o.occludedByCamera = false; continue; }
      // 关键：判断"视线线段是否穿过队友身体柱体"，而不是只看 t 点的精确高度。
      // 相机是俯视的，视线会从 3.4 一路降到玩家高度，只要这段在 t 附近穿过 [0, h] 就算遮挡。
      // 取 t 两侧 ±0.12 的采样，任一落在身体高度内即判遮挡（等价于线段与柱体相交）。
      let hit = false;
      for (const k of [-0.12, -0.06, 0, 0.06, 0.12]) {
        const tt = t + k;
        if (tt <= 0.02 || tt >= 0.99) continue;
        const sy = cy + dy * tt;
        if (sy > -0.2 && sy < h + 0.3) { hit = true; break; }
      }
      o.occludedByCamera = hit;
    }
  }

  updateCamera(dt, realDt = dt) {
    const p = this.player, cam = this.camera;
    let cx, cy, cz, dx, dy, dz;
    if (this.sideView) {
      // Fixed side camera with a slight downward angle: X reads as screen
      // horizontal, Y remains jump/height, and Z becomes a shallow dodge lane.
      const lookX=p.pos.x, lookY=(p.pos.y||0)+1.05, lookZ=p.pos.z;
      // Keep the lens almost level with the actor. A steep pitch makes the
      // huge ground plane fill the frame and recreates the old 3D overview.
      cx=lookX; cy=lookY+1.6; cz=lookZ+this.sideViewDepth;
      dx=0; dy=lookY-cy; dz=lookZ-cz;
    } else {
      const cp = Math.cos(p.pitch);
      dx = Math.sin(p.yaw) * cp; dy = Math.sin(p.pitch); dz = Math.cos(p.yaw) * cp;
      const rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw);
      let side = 0.95;
      if (isWallAt(p.pos.x + rx * 1.2, p.pos.z + rz * 1.2)) side = 0;
      const px = p.pos.x + rx * side, pz = p.pos.z + rz * side;
      const py = 2.05 + (p.pos.y || 0);
      let dist = p.dead ? 8 : 5.6;
      cx = px - dx * dist; cy = py - dy * dist; cz = pz - dz * dist;
      const hx = cx - px, hz = cz - pz, hl = Math.hypot(hx, hz);
      if (hl > 0.01) {
        const free = rayDist(px, pz, hx / hl, hz / hl, hl + 0.4);
        if (free < hl + 0.4) {
          const k = Math.max(0.12, (free - 0.4) / hl);
          cx = px + hx * k; cz = pz + hz * k; cy = py - dy * dist * Math.max(0.5, k);
        }
      }
      if (cy < 0.5) cy = 0.5;
      this.updateAllyOcclusion(px, py, pz, cx, cy, cz);
    }
    // trauma² 震屏：多频正弦叠加（不用随机），按真实时间衰减
    if (this.trauma > 0.001) {
      const feedbackDt = Math.min(0.05, Math.max(0, realDt));
      this.shakeT += feedbackDt;
      const t = this.shakeT, k = this.trauma * this.trauma;
      const amp = this.reduceShake ? 0.22 : 0.6;
      const sx = (Math.sin(t * 37.1) + Math.sin(t * 61.7 + 1.3)) * 0.5;
      const sy = (Math.sin(t * 43.3 + 2.1) + Math.sin(t * 71.9)) * 0.5;
      const sr = Math.sin(t * 29.7 + 0.7);
      cx += sx * k * amp;
      cy += sy * k * amp * 0.8;
      cz += sr * k * amp;
      this.camRoll = sr * k * 0.035;
      this.trauma = Math.max(0, this.trauma - feedbackDt * 1.9);
    } else {
      this.camRoll = 0;
      this.trauma = 0;
    }
    cam.position.set(cx, cy, cz);
    cam.lookAt(cx + dx, cy + dy, cz + dz);
    if (this.camRoll) cam.rotateZ(this.camRoll);
    // 天空跟着相机；主光与阴影视锥跟着玩家（量化到阴影贴图像素，避免阴影边缘抖动）
    if (this.sky) this.sky.position.copy(cam.position);
    if (this.sun) {
      const texel = 92 / 2048;
      const qx = Math.round(p.pos.x / texel) * texel;
      const qz = Math.round(p.pos.z / texel) * texel;
      this.sun.position.set(qx + this.sunOffset.x, this.sunOffset.y, qz + this.sunOffset.z);
      this.sun.target.position.set(qx, 0, qz);
      this.sun.target.updateMatrixWorld();
    }
  }

  resize(w, h) {
    if (this.camera.isOrthographicCamera) {
      const halfH=this.sideViewHeight/2, halfW=halfH*(w/h);
      this.camera.left=-halfW;this.camera.right=halfW;this.camera.top=halfH;this.camera.bottom=-halfH;
    } else this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const timer of this.pendingContainerOpenTimers.values()) clearTimeout(timer);
    this.pendingContainerOpenTimers.clear();
    this.pendingContainerOpens.clear();
    for (const timer of this.pendingContainerCommitTimers.values()) clearTimeout(timer);
    this.pendingContainerCommitTimers.clear();
    this.pendingContainerRewards.clear();
    clearTimeout(this.pendingFinishTimeout);
    this.pendingFinishTimeout = null;
    if (this.fx) this.fx.onCall = null;
    this.fx.clear();
    disposeWorldSideLane();
    if (this.sideBackdrop) this.sideBackdrop.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
    this.state = 'ended';
  }
}
