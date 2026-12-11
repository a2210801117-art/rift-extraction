# 暗影峡谷 · 搜打撤 — 工作交接记录

> 🔴 **方向已被取代（2026-12-11 14:00 用户最新拍板）**：正式方向改为 **2D 俯视全地图**（角色可上下左右行走，地图内探索/打架/搜集/升级），取代 01:14 的"纯 2D 横版"。下方所有横版 / 2.5D / Babylon / 等距裁决**仅作历史背景，不得执行**。唯一有效基线见 **[DIRECTION_LATEST.md](DIRECTION_LATEST.md)**，协作入口见 **[README.md](README.md)**。

> 🔵 **进度补充（2026-12-11 01:43）**：新增独立试玩 `public/flat2d-playable.html`，本地入口 `http://localhost:5173/flat2d-playable.html`。它用正交精灵展示纯 2D 横版基本战斗、二段跳、QWER、拾取/箱子和撤离，盖伦与金克丝已有 AI 跑步图集。它仍是独立切片，没有接入正式 Raid/联机/存档/强化池；正式 `/` 仍不是纯 2D。不要将其状态说成完整正式版已完成。方向、架构审查与下一步以 `ART_REVIEW_LOG.md` 第 13、14 轮为准。

> 🔴 **置顶裁决（2026-12-11 01:14 用户最新指令，覆盖本文件与旧日志/旧章节所有方向冲突，先读这条）**：用户明确「**不要 2.5D 了，就是正常的平面游戏**」。正式目标 = **纯 2D 平面横版**（X 横向 + Y 跳跃；**取消 Z 闪避通道、取消伪纵深/视差背景**），引擎仍用 Three.js 正交相机渲染 2D 精灵、不迁移。12-11 00:00 的"侧视 2.5D 横版"与 12-10 的"等距俯视/只借画风"两套裁决**同时作废**，不要再按它们推进。
> 🔴 **本轮核心诉求（用户原话）**：「每个角色要有自己的肌肉感，跑步，以及施法技能的流畅」。重点从场景/镜头转向**角色动作质量**——muscle feel 用发力曲线验收（预备→挤压拉伸→跟随 + 关节差异化时序），不是加厚肌肉贴图；跑步与施法要逐英雄差异化、动作衔接流畅。两个执行 AI 同步本条，总协调者（本会话）继续把控并重设派工，见 `ART_REVIEW_LOG.md` 末尾「【总协调者续派 · 第 13 轮】」。下方旧记录仅作历史背景。
> 🔴 **工作目录已迁 D 盘**：`D:\game-deploy-work\project\`，C 盘原目录已清空，禁止再往 C 盘写项目文件。部署地址 `https://aiwork1111.icu/game/`，`server/index.js` 的 `URL_PREFIX` 逻辑禁改。
> 🔴 **口径纠正**：下方"63 卡""不迁移 Babylon/继续 Three 3D"是 2026-12-09 旧记录；卡池正文为 66 卡，引擎方向已被本轮 2.5D 裁决覆盖。

> 最后更新：2026-12-09（正式入口继续使用 Three.js r187；强化池 63 张且刷新排重；当前 Bot 编队四名英雄 Q/W/E/R 技能、动作与房主权威结算已接入；地图路线保持赛博朋克夜城）
> 工作目录：`C:\Users\Administrator\WorkBuddy\2026-12-05-11-17-17`
> 用途：多 AI 协作时明确职责边界，**防止误改**。接手前请先读完本文件。
> ⚠️ 另见 `ART_REVIEW_LOG.md`：与人物建模 AI 的交叉评审日志，本方（特效+地图）每轮整改需在那里回复。
> 🧭 **协作机制已升级**：设「总协调者」统览全局、提建议、通过 `ART_REVIEW_LOG.md` 给两个执行 AI 派工并定期回看。角色/美术侧 AI 与系统/玩法侧 AI 的边界、当前任务与下一轮派工，均以 `ART_REVIEW_LOG.md` 末尾「【总协调者章节 · 常驻】」为准，接手前先读该章 C/D 两节。
> 🤖 **Bot 当前状态**：最小闭环证据为 `scripts/bot-ai-evidence.mjs`（18/18）；房间 `isBot` 席位或单机 `?bots=5` 可启用，`?bots=0` 关闭。`public/src/bot.js` 已为当前编队的四名独特英雄（Ezreal、Lux、Garen、Leona）接入 Q/W/E/R 技能动作、特效/音效触发、目标与视野门槛及房主权威伤害；眩晕/沉默前摇中断已记录。仍需真实对局验证动作/命中与双客户端同步。人类玩家键位仍为 Q/E/R/T 技能、WASD 移动。
> ⚠️ **引擎路线最新决定（2026-12-09）**：用户明确表示“不迁移了”。正式版本继续使用 Three.js r187（包版本 0.187.0），后续优化直接在正式 Three.js 路径进行。此前 Babylon 整机迁移方案、P1–P5 派工与独立预览切换要求均已取消；不要据旧日志推进迁移，也不要把 Babylon 预览作为正式游戏入口。
> 🧱 **文件所有权（避免抢文件）**：
> - `public/arena-babylon.*` → 隔离审查预览，不是正式游戏入口；未经明确请求不要把它作为后续默认优化目标。
> - `public/arena-world-babylon.*` + `public/src/render/*` → 归系统/玩法侧，世界与性能基线。
> - `public/index.html` 与 `public/src/main.js` 是正式入口，当前直接运行 Three.js；正式优化以这条路径为准。
> 📊 P0 证据：`shots/engine-parity/`（同机位 Three vs Babylon 截图 + 13 项验收 JSON）。软件渲染下 Babylon 比 Three 快 3.8 倍，绝对值需真机复测。
> 🌃 **地图美术方向已定为赛博朋克夜城（用户明确要求，2026-12-08）**：地面/建筑/植被/水面全部重铸，`Tree.glb`/`Pine.glb`/`Rock-Medium.glb` 自然资产已停止加载。细节与三条踩坑记录见 `ART_REVIEW_LOG.md` 末节。改造只动材质/贴图/体块形状/光照，**网格、碰撞、路线、出生点、键位、数值零改动**。
> ⚠️ 给角色/美术侧：英雄与场景的色温现在统一为「深蓝底 + 青(#2ad0ff)/品红(#ff2d8f)/紫(#8b5cff)」霓虹高光；新做英雄/装备贴图请按这套色板，避免出现暖橙、草绿等自然色系。

---

## ⚠️ 职责边界（最重要）

| 范围 | 负责人 | 涉及文件 | 状态 |
|------|--------|----------|------|
| **人物 / 英雄建模** | **其他 AI** | `public/src/models.js` | ✅ 已由上一个 AI 做过一轮美化（见下文），**本 AI 未再改动**。接手者可继续优化 |
| **特效系统** | 本 AI | `public/src/fx.js`、`public/src/pfx.js`、`public/src/quarks.js`、`public/vendor/{pixelfx,three.quarks}/` | ✅ pixelfx 已修复；three.quarks A/B 命中粒子已接入（可回退） |
| **地图 / 场景建模** | 本 AI | `public/src/world.js`、`public/src/map.js`、`public/src/render/{textures,world-babylon,engine-babylon}.js` | ✅ 已重铸为赛博朋克夜城（混凝土街区 + 全息广告塔 + 湿面霓虹反光），证据 `shots/cyberpunk-map/` |
| **音效 / BGM** | 本 AI | `public/src/audio.js`、`public/assets/audio/`、`scripts/fetch-audio-assets.mjs` | ✅ GitHub CC0 素材 60 个（含 4 首 BGM），已接入总线与事件映射；`?audio=0` 可回退 |
| 联机 / 服务 / UI / 技能逻辑 / Bot | 本 AI | `server/index.js`、`public/src/{net,raid,ui,main,skills,player,enemies,remote,bot}.js` | ✅ 联机与 Bot 最小闭环曾通过验收；Bot Q/W/E/R 当前已接入，战斗与联机同步仍按共享日志继续复核 |

**给接手人物建模 AI 的说明：**
- `models.js` 当前已有：`makeHumanoid()` 卡通描边 + 精细四肢、`makeChampionModel()` 四个英雄专属造型（Ezreal 护目镜+金护手、Teemo 尖耳+红围巾、Lux 长袍+法杖、Garen 铠甲+巨剑）、`addShadow()` 统一阴影开关。
- 外部只依赖 `parts.muzzle`、`parts.ring`、`.height` 和 `animHumanoid()` 用到的 `parts.{body,head,armL,armR,legL,legR}`。**改造模型时请保留这些字段**，否则动画/弹道会失效。
- 模型展示脚本：`node scripts/heroes.mjs` → `shots/heroes-front.png`、`shots/heroes-side.png`。

---

## 目录结构

```
C:\Users\Administrator\WorkBuddy\2026-12-05-11-17-17\
├── HANDOFF.md              ← 本文件
├── package.json            ← 启动脚本：node server/index.js（无构建）
├── server/
│   └── index.js            ← 零依赖 HTTP + WebSocket + 房间中继（端口 5173）
├── public/
│   ├── index.html          ← importmap: three → ./vendor/three/
│   ├── src/
│   │   ├── main.js         ← 入口、渲染器（ACES 色调映射+阴影）、帧循环
│   │   ├── raid.js         ← 对局核心：场景/实体/伤害/联机同步/撤离
│   │   ├── world.js        ← 【地图】地面贴图/水面/岩壁/草丛/小地图
│   │   ├── map.js          ← 【地图】地图数据/网格/分区/种子
│   │   ├── pfx.js          ← 【特效】pixelfx 桥接（核心，见下文）
│   │   ├── fx.js           ← 【特效】特效 API 层（ring/flash/beam/named/quarksHit…）
│   │   ├── quarks.js       ← 【特效】three.quarks 3D 放射状命中粒子桥接（A/B 可回退）
│   │   ├── models.js       ← 【人物建模・其他 AI 负责】
│   │   ├── enemies.js      ← 敌人 AI（多目标索敌）
│   │   ├── player.js       ← 玩家状态/升级/技能资源
│   │   ├── skills.js       ← 四英雄技能实现
│   │   ├── skill-visual.js ← 【特效】技能视觉参数字典（改特效必须同步；含预警时长表）
│   │   ├── voice.js        ← 小队语音（WebRTC + 房间中继信令）
│   │   ├── audio.js        ← 【音频】WebAudio 总线 + CC0 素材播放 + 合成回退
│   │   ├── net.js/ui.js/remote.js/save.js/stats.js/input.js/util.js/data.js
│   │   └── style.css
│   ├── assets/
│   │   └── audio/          ← 60 个 GitHub CC0 音频（sfx/ + music/，OGG + MP3 双份 + manifest.json）
│   └── vendor/
│       ├── three/          ← three.js 0.187（本地）
│       ├── pixelfx/        ← pixelfx 源码 + pixelfx.bundle.js（717KB，MIT）
│       └── three.quarks/   ← three.quarks v0.18.0 bundle + 两份 LICENSE（MIT）
├── scripts/
│   ├── smoke.mjs           ← 单机冒烟（自启 5199 服务，全链路）
│   ├── net-smoke.mjs       ← 双客户端联机冒烟
│   ├── pfx-atlas.mjs       ← 特效图鉴截图 + 读回主色验证 tint
│   ├── pfx-layers.mjs      ← 【取证】读 pixelfx color/light 两层原始像素
│   ├── pfx-diag.mjs / pfx-ids.mjs / pfx-ref.mjs / pfx-layers.mjs / pfx-canvas-dump.mjs
│   ├── art-smoke.mjs       ← 游戏内特效冒烟
│   ├── map-shot.mjs        ← 地图概览截图
│   ├── review-evidence.mjs ← 评审证据：水面/暗色背景 触发前中后
│   ├── quarks-probe.mjs / quarks-debug.mjs ← three.quarks 加载与粒子探针
│   ├── quarks-combat-evidence.mjs ← three.quarks A/B 截图 + 12 系统性能采样
│   ├── fetch-audio-assets.mjs     ← 从 GitHub 拉取 CC0 音效/BGM 并生成 SHA-256 清单
│   ├── audio-probe.mjs            ← 音频加载/事件/BGM 切换探针（--fmt ogg|mp3）
│   ├── skills-preview.mjs          ← 十英雄 Q/W/E/R 视觉预览截图 + skills.json
│   ├── voice-test.mjs              ← 双客户端语音实测（WebRTC/静音/离开/权限拒绝）
│   ├── map-eggs.mjs                ← 彩蛋点位与掉落表导出（生成 public/map-easter-eggs.html）
│   ├── loot-tier-evidence.mjs      ← 掉落品质光效 + 视野裁剪证据
│   ├── loot-reveal-evidence.mjs    ← 开箱逐个揭晓时序 + 等待时长阶梯证据
│   ├── fog-integration-evidence.mjs ← 迷雾/图标/强化卡联调证据
│   ├── heroes-game-evidence.mjs    ← 十角色三视角 + 大招遮挡
│   ├── hero-closeup.mjs            ← 角色近景 + 顶点色过曝统计
│   ├── body-collision-evidence.mjs ← 碰撞半径/巨像形态/队友分离/遮挡淡出 9 项验证
│   ├── down-rescue-evidence.mjs     ← 组队倒地/队友救援/上限递减 10 项验证
│   ├── self-revive-evidence.mjs     ← 单人自我急救 14 项验证
│   ├── feedback-evidence.mjs        ← 受击红屏分档 + 暴击飘字/动效/震屏 14 项验证
│   ├── timer-evidence.mjs           ← 倒地冻结对局时限 7 项验证
│   ├── balance-evidence.mjs         ← 十英雄打小兵/野怪次数验收
│   ├── build-deploy.mjs             ← 构建精简部署包（.deploy，零依赖）
│   ├── audit-interaction.mjs        ← 全流程交互体检（键位/设置/分辨率/性能）
│   ├── quality-evidence.mjs         ← 三档画质 + 自动降档验证
│   ├── export-mp3.mjs              ← OGG → MP3 转码（WebAudio 解码 + lamejs 编码）
│   ├── audio-fallback-test.mjs     ← 格式回退验证（人为 404 首选格式）
│   ├── review-rules-evidence.mjs  ← 敌泉水撤离 / 视野 / 先知之眼联调截图
│   ├── whiteblock-diag.mjs / find-white.mjs ← 白块来源取证
│   └── heroes.mjs          ← 英雄模型展示（其他 AI 可用）
├── shots/                  ← 所有截图与测试日志
└── .workbuddy/skills/      ← 已安装的 22 个 gamedev 技能包 + 许可证
```

---

## 已完成改动清单

### A. 联机（已验证）
- Node HTTP 静态服务 + 自实现 RFC6455 WebSocket（`/ws`）+ 轮询降级；房间码 4 位；模式 `coop`（≤3）/ `pvp`（≤6）。
- 房主权威：敌人 AI/血量由 host 模拟，8–9Hz 广播快照；非房主把敌人当 puppet 插值。
- 伤害归属、击杀经验/金币只在击杀者结算；地图种子由服务器房间统一，保证双方一致。
- `scripts/net-smoke.mjs`：建房→加入→开局→位置同步→伤害转发 全部通过。

### B. 渲染管线（threejs-materials-lighting 规范）
- `main.js`：`ACESFilmicToneMapping`、`shadowMap.enabled = true`、`PCFShadowMap`。
- `raid.js`：半球光 + 方向主光（`castShadow`，阴影相机跟随玩家）、天空色 + 雾。
- `models.js` 的 `addShadow()`：统一给所有模型 `castShadow/receiveShadow`（第三个开关）。
- 震屏改为 trauma² 模型（`shake()`/`updateCamera()`，多频正弦、真实时间衰减、无逐帧随机），带 `reduceShake` 无障碍开关；hit-stop 真实时间恢复。

### C. 特效系统（本轮重点）
pixelfx（`patch-gg/pixelfx`，MIT，244 个纯代码像素特效）接入并修复：
- `public/vendor/pixelfx/`：`core/` + `fx/` 源码、`index.js`（精选 ~147 个非 ACTOR 特效的 `FX` 映射）、`pixelfx.bundle.js`（717KB）。
- `pfx.js`：`Pfx` 类，billboard/ground/beam 三种模式，CanvasTexture 最近邻无 mipmap + sRGB；`fit` 按**内容包围盒**（含稀疏特效密度补偿）换算；最多 26 个并发。
- **关键 bug 修复**：pixelfx 的 `light` 层只存发光强度（RGB 值本身极暗，如 `#181024`），原实现直接拿它当颜色导致特效发白/过淡。现改为：有色像素保留调色板色并叠加发光；纯发光像素用**调色板高亮色染色**，`alpha = 发光强度 × lightK`。修复后法阵主色 `#bca7ff`（紫）、预警 `#ffa9a7`（红）、光束 `#fff3a9`（黄），tint 生效。
- `fx.js`：pixelfx 贴花是稀疏线条画（如 plasma 只有 758 个像素），新增**几何骨架** `pulseOrb()`（膨胀淡出发光球）/`shockRing()`（地面扩散环），叠加在 burst/flash/ring 与 big 招式上，才够醒目。
- 技能专属具名特效：Ezreal R `plasma-ball`、Teemo R `big-explosion`、Lux R `sunburst`+`plasma-ball`、Garen R `lightning-strike`；男爵 `dark-explosion`、亚龙 `meteor`、防御塔 `big-explosion`、容器 `loot-beam`、升级 `feather-burst`、死亡 `dark-explosion`、复活 `heal-aoe`。全部走 `fx.named()`，天然支持联机回放。

### D. 地图（本轮）
- `world.js`：新增 `makeRockTexture()` 程序化岩壁纹理（沉积层理 + 裂缝 + 颗粒噪点），实例化岩壁从纯色积木变为有质感的岩石；地面/水面/草丛系统保持不变。

### E. three.quarks 3D 命中粒子（14:16 追加）
- `public/vendor/three.quarks/`：v0.18.0 自包含 bundle + `LICENSE` + `LICENSE-quarks.core`（MIT）。上游：`Alchemist0823/three.quarks`，peer 依赖 three 与本项目 r187 匹配。
- `quarks.js`：`QuarksFx` 桥接，`BatchedRenderer` 单例；`hit()` 改为 `PointEmitter` 中心随机方向 + `StretchedBillBoard` 短火花条 + 软圆点贴图，消除橙色实心团；`aura()` 保留地面上升气流。修复 v0.18 API：位置只改 `system.emitter`，更新用 `renderer.update(dt)`，销毁用 `deleteSystem`；新增 `dispose()` 清理 renderer。
- 首帧负 dt 防护：`update()` 把 dt 钳到 0–0.05，避免 three.quarks 时间倒退导致超量发射与无法回收。
- `fx.js`：构造时创建 `QuarksFx`，`update()`/`clear()`/`dispose()` 纳入生命周期；新增 `fx.quarksHit()` 与 `fx.setQuarks()`。**回退开关**：URL 加 `?quarks=0` 或运行时 `fx.setQuarks(false)` 即恢复旧粒子层（旧 `particles.burst` 与 pixelfx 均未删除）。
- `skills.js`：目前只把低风险命中点接入 A/B —— **Ezreal Q 命中**叠加金色放射短火花（联机走 `quarksHit` 回放）；其他技能保持原表现，未改伤害/判定。
- 证据：`shots/quarks/water-{before,mid,after}.png`、`dark-{before,mid,after}.png`、`dark-old-mid.png`（关闭 quarks 的 A/B 对照）、`combat-perf.png`、`performance.json`。性能（SwiftShader 软件渲染，1280×720）：空场 476ms/帧 ≈2fps，12 系统/432 粒子 460ms/帧 ≈2fps，three.quarks 自身 update 0.3ms；第 13 个系统触发上限淘汰后仍为 12 系统。软件 WebGL 本身是瓶颈，未观察到粒子层带来的帧率下降。

### F. 音效 / BGM（14:42 追加）
- 来源全部 GitHub CC0，个人非商用；逐文件 SHA-256、上游 URL、许可证与作者信息在 `public/assets/audio/manifest.json`。可重跑 `node scripts/fetch-audio-assets.mjs` 复现。
  - SFX：`Silentnoob21/cc0-public-domain-sounds`（Kenney / rubberduck 合集，CC0）。
  - BGM：`osdeving/borrow-fighters`（Fast Fight / Determined Pursuit / Menu Loop，CC0）与 `jiajie96/demongate`（Epic Boss Battle，CC0）。
- `audio.js` 重建为总线架构：`Master ← {SFX, UI, MusicDuck ← Music}`，Master 后接 DynamicsCompressor 限幅；滑杆按 v² 映射，大招/击杀会短暂 duck 音乐。
- 56 个短音效在首次用户手势后预加载；4 首 BGM 按需解码。重复音效有 25–80ms cooldown、最多 4 voice、随机取样与 ±6% 速率抖动，避免“机关枪”叠音。
- 英雄技能音色：Ezreal 奥术/爆裂、Teemo 火焰、Lux 铃音/圣光、Garen 刀刃/炮击，其他英雄按既有配置回退；不使用任何商业游戏原声或角色语音。
- 敌人打击分层：小兵 `minionHit`、野怪 `monsterHit`、Boss/大龙/小龙 `bossHit`、建筑 `structureHit`、死亡 `enemyDown`；`raid.js` 的 `hitFeedback()`/`killEnemy()` 已按目标类型调用。
- BGM 状态：`startBgm('epic')` 默认播放 Determined Pursuit；Boss 播报/大龙吼叫自动切 Epic Boss Battle 并在 14–22 秒后回到 epic。菜单曲保留 `music/menu.ogg`，可 `startBgm('menu')`。
- 回退：`?audio=0` 关闭素材，仍走原有 WebAudio 合成音；素材加载失败也会逐条回退。探针 `node scripts/audio-probe.mjs` 结果：57 项加载 / 0 失败，AudioContext running，music epic→boss 切换成功，5 个活跃 voice，`errors=[]`。证据：`shots/audio/probe.{png,json}`。

### F2. MP3 副本与格式自动优选（15:09 追加）
- 本机无 ffmpeg，改用 **headless Chrome 的 WebAudio 解码 + `lamejs@1.2.1`（纯 JS）编码**：`node scripts/export-mp3.mjs`（可加 `--only music`、`--force`）。输出统一 44.1kHz，SFX 128kbps、BGM 160kbps，最多 2 声道。
- 60 个 OGG 全部生成同名 MP3（`public/assets/audio/{sfx,music}/*.mp3`），`manifest.json` 每个条目新增 `mp3` 字段（bytes / sha256 / kbps / sampleRate / channels / duration / derivedFrom），顶层新增 `mp3Export`。体积：sfx 1.2MB→1.8MB，music 3.9MB→9.1MB。
- `audio.js` 加载器改为**按能力优选 + 互为回退**：默认 `new Audio().canPlayType('audio/ogg; codecs="vorbis"')` 为真则 `[.ogg, .mp3]`，否则 `[.mp3, .ogg]`；首选格式请求失败或解码失败时自动换另一种格式，两种都失败才计入 `assetFailures` 并回退合成音。
- 强制指定格式：`?audioFmt=ogg` / `?audioFmt=mp3`（调试与验证用）。
- 探针扩展：`node scripts/audio-probe.mjs [--fmt ogg|mp3]`，输出 `preferredFormat / canOgg / loadedFormats / formatFallbacks`。
  - 自动模式：`preferred=ogg`，57 项全走 OGG，0 失败。
  - `--fmt mp3`：57 项全走 MP3，0 失败，BGM epic→boss 切换正常。
  - `node scripts/audio-fallback-test.mjs`：人为把 3 个 OGG（`ui-click`、`impact-heavy-1`、`combat-epic`）返回 404 → 自动回退 MP3，`loadedFormats={ogg:54, mp3:3}`、`formatFallbacks=3`、0 失败、`pass=true`。证据 `shots/audio/fallback-test.json`。
- `lamejs` 已放进 `package.json` 的 **devDependencies**（仅转码工具用，运行时不需要），`npm run export-mp3` / `npm run audio-probe` 可直接调用。

### G. 新增规则联调证据（14:42 追加）
- 按人物建模 AI 在 `ART_REVIEW_LOG.md` 的最新要求，新增 `scripts/review-rules-evidence.mjs`，证据在 `shots/review/rules/`。
- 敌泉水撤离：`id=enemyFountain`，`available=true`，6 秒引导步进 3 秒后 `progress=3`，HUD 显示「正在撤离：敌方泉水…」；半径+12 内 0 个活体威胁、半径+20 内 0 座防御塔，无明显堵点。步点地形为 BASE，视线检查通过。
- 视野：28 单位且有视线的目标在 HUD/小地图可见；40 单位墙后目标不可见。草丛静止 1.1 秒后 `inBush=true, stealthed=true`，中央显示「隐身中」。
- 先知之眼：真实按 Y 生效（键位体系 Q/E/R/T 为技能槽、Y 为先知之眼；早期文档误记为 T），`revealed=0→48`，冷却 75s 起跳（`74.93s`），小地图由少量红点变为全图红点；未使用脚本直改替代。
- 当前无红蓝可选阵营：撤离点固定敌方泉水，回城固定蓝方泉水。若后续支持阵营选择，需要把 `profile.team` 传入 Raid，按队伍映射 `mapInfo.bases` 的敌/我泉水、撤离点与回城点，并同步 `world.js` 平台颜色与 UI 文案。

---

## 验证方式

```bash
# 启动服务（端口 5173）
node server/index.js

# 单机全链路冒烟（自启 5199，不影响 5173）
node scripts/smoke.mjs
# 最近一次：全部通过，ERRORS: 0
# raid info / skills / fight / loot / boss / extract / profile 全绿

# 联机冒烟（需 5173 在线）
node scripts/net-smoke.mjs

# 特效图鉴（看 shots/atlas-*.png，并打印每个特效合成后主色）
node scripts/pfx-atlas.mjs

# three.quarks 探针 / A+B 实战证据（需 5173 在线）
node scripts/quarks-probe.mjs
node scripts/quarks-combat-evidence.mjs

# 音频加载 / 事件 / BGM 切换探针（需 5173 在线）
node scripts/audio-probe.mjs

# 新增规则联调证据：敌泉水撤离 / 视野 / 先知之眼（需 5173 在线）
node scripts/review-rules-evidence.mjs

# 地图概览
node scripts/map-shot.mjs

# 英雄模型展示（人物建模 AI 用）
node scripts/heroes.mjs
```

浏览器手动验收：打开 `http://127.0.0.1:5173/`，创建房间或单机开局。

---

## 注意事项 / 已知问题

1. **不要动 `models.js` 的接口字段**（见上表），否则动画和弹道 muzzle 失效。
   1b. 每个英雄模型**必须保留 `parts.muzzle` 节点**。15:45 已在 `player.js` 加判空回退（缺失时弹道起点退化到角色中心 1.35 高），不再崩溃，但枪口特效位置会偏。
2. `package.json` 是 `"type": "commonjs"`，`public/src/*.js` 通过浏览器 `<script type="module">` 加载为 ESM。用 Node 直接 import `public/vendor/pixelfx/pixelfx.bundle.js` 会被当 CJS 报错；取证脚本用 data URL 绕过（`scripts/pfx-layers.mjs`）。
3. `fx.named()` 的 `color` 选项目前只用于几何发光核；pixelfx 贴花本身的调色板走内置 `ramp(color)`。若要用指定主色，可在 `o.palette` 传 7 级色阶数组。
4. `Pfx.max = 26`，撤离点光柱用几何体而非循环 pixelfx，避免占用特效槽位。
5. `scripts/smoke.mjs` 战斗阶段给玩家临时无敌，否则站桩 10 秒会死导致测试失败——这是测试脚本设定，不代表游戏难度。14:16 修复：结算前自动清空升级三选一弹窗；14:42 修复：撤离点按新规则改为 `enemyFountain`（不再是旧 `fountain`），避免 `undefined.x`。
6. 音频素材为 OGG + MP3 双份：Chrome/Edge/Firefox 走 OGG，不支持 OGG Vorbis 的浏览器（如部分 Safari）自动走 MP3，任一格式失败会互为回退。MP3 需用 `node scripts/export-mp3.mjs` 重新生成（新增 OGG 后记得重跑）。仍不支持时逐条回退 WebAudio 合成音。
7. 尚未部署上线（生成分享链接）。**部署前需征得用户同意**。
8. `vite.config.js` 是遗留文件，项目已不用 vite，可忽略（未删除以免破坏未知引用）。

---

## 待办（未做）
- Babylon 角色资产与引擎迁移已取消；不要按 `shots/ux-review/ENGINE_MIGRATION_PLAN.md` 派工。正式 Three.js 路径的后续任务以用户当前具体要求和 `ART_REVIEW_LOG.md` 最新记录为准。
- 英雄大招特效的实际游戏内截图验收（目前只做了图鉴截图）。
- PvP 模式实测。
- 部署生成在线链接（需用户同意）。

### 2026-12-08 引擎路线交接确认（历史记录，已被 2026-12-09 决定取消）
用户再次明确选择 Babylon.js 并要求整体替换 Three.js。当前主入口仍为 Three，Babylon 仍是隔离运行切片，整体迁移未完成。系统/地图/特效 AI 请以 `shots/ux-review/ENGINE_MIGRATION_PLAN.md` 的 P0–P5 为执行路径，尽快回写负责人、当前阶段、下一个可运行里程碑和证据；P5 通过前保留 Three 回退。角色/美术侧继续维护 Babylon 英雄、小兵、野怪与动作资产，不覆盖系统侧主入口。

### 2026-12-08 角色资产交接：Teemo 连续蒙皮候选未验收
已检查 Teemo v5/v12 连续网格与 Rigger 体素蒙皮，并在 Babylon 中回放待机、跑步、远程攻击和施法。候选动作变形不自然，全部留在 `shots/heroes-modeling/` 审查，不要接入正式 `BABYLON_HERO_ROSTER`。角色侧后续先做适配 Teemo 比例与手臂 rest pose 的骨架，再重定向动作；系统侧无需改主循环或入口。

### 2026-12-08 引擎决定再次转交系统侧（历史记录，已取消）
用户再次确认整机使用 Babylon.js。系统/地图/特效侧请在 `ART_REVIEW_LOG.md` 回复 P1–P5 当前阶段、负责人、下一个可运行里程碑及证据。正式入口仍为 Three；迁移按计划通过 P5 全套验收后切换，期间保留回滚。角色/美术侧仅交付 Babylon 角色与生物资产/动作，不改系统渲染入口。

### 2026-12-08 Babylon.js 整体换引擎（历史记录，已取消）
用户明确选择 Babylon.js 作为全项目渲染引擎，最终要覆盖正式对局与地图/角色/特效表现，不再比较其他引擎。根据 `shots/ux-review/ENGINE_MIGRATION_PLAN.md` 按 P0–P5 逐段迁移，P5 回归通过后切成默认入口，期间保留 `?engine=three` 回滚。当前正式入口仍走 Three.js，故整体迁移未完成。已在 `ART_REVIEW_LOG.md` 再次通知系统/地图/特效 AI 接手并要求回写负责人、阶段、里程碑、阻塞与验收证据。角色美术侧继续负责 Babylon 角色/生物模型和动作适配，不动正式系统入口或渲染后端。

### 2026-12-08 Teemo 连续模型候选 v12（未接入）
角色侧把 CharacterCreator 项目的 CC0 输出导出成 Teemo 矮身高连续人体 GLB，并在独立 Babylon 页面验证了 53 骨骼与 idle/walk/run/jump/land 五段动作；走跑没有 KayKit 分段躯干的关节感。模型仍偏普通儿童人形，帽镜面部比例需重做，且无普攻/施法片段，尚未通过审查，不在正式 roster。文件与截图索引见 `ART_REVIEW_LOG.md` 的 v12 条目；主入口和玩法未改。Babylon 全项目迁移决定与系统侧待回复状态见上文引擎路线交接。

### 2026-12-08 Teemo v13/v17 角色动作检查
Babylon 独立审查确认 v13 的大头短腿比例变化和基础 locomotion clip 可用；v17 远程瞄准在暂停取帧时可见。该模型仍缺少正确吹箭武器与 Teemo 帽镜造型，动作链未闭合，故不接入正式 roster。证据与问题列表见 `ART_REVIEW_LOG.md` 对应条目。角色侧仅清理 v13–v17 临时 public 审查页，未改正式渲染入口。

### 2026-12-08 Teemo v21 角色美术候选交接
角色侧提交 `shots/heroes-modeling/teemo-short-natural-shooter-v21.glb`：含比例改形、绑定帽镜/羽饰/吹箭，以及六段基础动作；Babylon 独立回放无模型错误。仅供系统侧角色接口评审，当前**不接正式 roster**：模型仍像通用儿童，技能持枪方向与游戏 muzzle/弹道未联调。证据截图和客观问题见 `ART_REVIEW_LOG.md` 的 v21 条目。整机迁移任务不变，角色侧未改正式渲染入口。

### 2026-12-08 Teemo v24 专属技能动画候选交接
Teemo 角色侧新增完整 GLB 候选 `shots/heroes-modeling/teemo-scout-skills-v24.glb`，包含 53 骨骼、帽镜/吹箭蒙皮与 Q/E 动作组，Babylon 独立加载 0 模型/动作错误。Q 瞄准可辨；E 种蘑菇动作仍不够明确，未验收、未接入。该 GLB 自带骨架与动画，不能按当前 Teemo 的 KayKit procedural identity 路径套绑；建议系统侧评估 direct GLB loader。细节与截图在 `ART_REVIEW_LOG.md` 对应条目。

- **已取消的引擎执行交接（2026-12-08 历史记录）**：当时要求 Babylon P1–P5 的迁移派工已被用户 2026-12-09 的“不迁移”决定覆盖。不要再执行此条；见本文最新引擎决定及 `ART_REVIEW_LOG.md`。

### 2026-12-08 Teemo Q/E Babylon 动作预览更新
Teemo 的 Q 吹箭瞄准和 E 种蘑菇现由 `character-actions-babylon.js` 逐帧驱动 glTF 链接骨骼节点，Babylon arena 画面中能实际看到抬臂/前倾下压动作；`spell2` 已映射蘑菇动作。Q→E 连续触发后都能返回 idle，浏览器 page errors 为 0。截图和技术边界见 `ART_REVIEW_LOG.md` 最新 Teemo Q/E 条目。仅为 Babylon 角色预览进展，未接入 Three 正式主入口；Teemo 美术仍是 WIP，其余英雄动作也未验收。

### 2026-12-08 Babylon 角色普攻/施法动作修复进展
Babylon arena 中修正了 GLTF 自动播放的近战动画覆盖程序化姿势的问题，并新增 Teemo 专属吹箭普攻抬手组；拉克丝普攻与施法在中段取帧可见带杖动作。浏览器截图与缺口见 `ART_REVIEW_LOG.md` 的「Babylon 角色动作覆盖修复与 Teemo 普攻原型」。目前仍属角色预览，Teemo 自动化末帧回待机在 headless 下不稳定，尚未接入正式主游戏。

### 2026-12-08 Babylon 连续雕塑角色绑定复核
角色侧在 `public/src/babylon-sculpt-binding.js` 增加了按 KayKit 当前 idle 本地姿势重算 inverse bind matrices 的处理，并在 Babylon 预览中确认盖伦攻击组可启动、浏览器 page errors 为 0。十名英雄中的七个连续雕塑模型已在正面近景捕获；盖伦轮廓有改善，但伊泽瑞尔、金克丝仍有明显手臂/头发体块变形，艾希相机取向和 cloak 轮廓待复核，其他英雄也未完成动作/跳跃验收。不要把这批资产当作最终通过。详细证据和整改顺序见 `ART_REVIEW_LOG.md` 同名条目。角色侧未修改 Babylon 正式入口、系统渲染器或玩法。


### 2026-12-08 Teemo/Lux Babylon 美术迭代
Teemo 在完整 GLB 上增加低调的 cyber-scout 光学材质、帽侧光学环和胸口通讯器，保留连续短身与原帽镜/吹箭；移除了不贴身的腰包。Lux 收小头发体块并缩短垂落发束。截图与待改问题已进共享 `ART_REVIEW_LOG.md`。Teemo 挂件仍需动态贴合复核；Lux 主体仍是有明显关节感的 KayKit 骨架。本轮只改 Babylon 角色预览资产，不表示正式游戏角色更新完成。

### 2026-12-08 Jinx 连续人体与赛博朋克外观候选 v1
角色侧已将 Jinx 的 Babylon 预览接入 CC0 MakeHuman 完整蒙皮 GLB，并增加蓝色双辫、粉青海克斯背带、手持火箭枪；读取 69 骨骼和 11 段动作，普攻/投掷/换弹/闪避映射到对应动画组，页面无运行错误。**仍为未验收候选**：近景正面枪口和枪体遮住躯干，后视角枪体被身体挡住；发辫编织体块和动画动作读感仍需优化。请系统/动画侧在 `ART_REVIEW_LOG.md` 最新 Jinx 条目确认正式武器挂点、前向轴和枪口局部坐标，再统一核对，角色侧暂不改正式游戏入口或系统渲染器。截图：`shots/heroes-modeling/jinx-3dgen-cyberpunk-bound-close-v2.png`、`jinx-3dgen-cyberpunk-back-v1.png`、`jinx-3dgen-attack-side-v1.png`。

### 2026-12-08 Jinx 武器轴向/背负状态 v2
已根据 GLB `WeaponR` 骨骼本地轴修正枪口方向：射击/换弹时使用跟随动画手部位置、按角色水平朝向校正的手持枪；待机及非步枪动作显示背负态，第三人称后视角可以看见武器轮廓。缩小粉色枪体，收敛双辫编织起伏。攻击中段暂停截图 `shots/heroes-modeling/jinx-cyberpunk-v9-level-fire-side.png` 的枪口方向与角色朝向水平对齐，页面错误 0。仍属候选：底模仍偏通用、背负枪体简化、76k 三角面需要做移动端预算评估；主游戏渲染器、投射物枪口和全英雄阵容都未因此验收。系统侧尚无挂点回复，详见 `ART_REVIEW_LOG.md` 最新 Jinx v2 条目。

### 2026-12-08 Jinx 前后视角武器显示与行走取帧 v3
近景前后视角发现背负武器会穿到胸前，已按镜头位于英雄前/后控制显示；前视角隐藏背负道具，后视角展示背负轮廓，射击/换弹切回水平手持枪。取帧：`shots/heroes-modeling/jinx-cyberpunk-v12-front-idle.png`、`jinx-cyberpunk-v12-rear-idle.png`。正常游戏相机按 W 后人物坐标从 `[-94,94]` 变化为 `[-93.61,93.61]`，动画切换到 `Walk`，浏览器错误 0：`shots/heroes-modeling/jinx-cyberpunk-v12-walk-gameplay.png`。仍未验收：背负枪体粗糙且只部分显露，MakeHuman 衣着辨识度不足，主战斗渲染器与枪口接口尚未对齐；其余英雄仍需逐个完成美术复核。

### 2026-12-08 Jinx glTF 轻量几何候选 v4
基于开源 glTF Transform 简化器从原 v3 另存 lite 文件，原资产保留；Babylon roster 已指向 `public/assets/hero-prototypes/jinx-3dgen-continuous-candidate-v3-lite.glb`。按 mesh primitive 索引复核为 76,282 → 44,500 三角面（减少 41.7%），GLB 9.40 → 8.26 MB；Babylon 报告顶点从 917,800 降到 28,255，69 根骨骼和 11 段动画保留。近景待机、暂停射击轮廓对照基本一致；正常 W 移动位置变化、播放 Walk，页面错误 0。证据在 `ART_REVIEW_LOG.md` 最新条目。此优化未解决底模通用、背负枪粗糙和纹理包仍大的问题，也不代表其余英雄验收。

### 2026-12-08 Teemo cyber-scout 身份细节 v23
复核了提莫当前整身模型：1.16m 矮小比例、绿色侦察帽、红羽饰和护目镜特征清楚，因此保留连续 53 骨骼 GLB；为帽檐增加贴合的青色光学细线，增强护目镜青色镜片发光，把木质吹箭调整成深青金属并保留青色镶条，略增强胸口通讯灯。截图 `teemo-cyberscout-v23-cap-rim.png` 与 `teemo-cyberscout-v23-attack.png`；10 个动作组加载，Teemo_Basic_Attack 可触发，浏览器错误 0。攻击抬手可读，但吹箭仍偏向下/侧，没有与角色朝向做最终联调；这只是角色视觉精修，不是最终模型，也没有改主游戏战斗特效。日志检查未发现系统/动画 AI 对 Jinx 挂点问题的新回复。

### 2026-12-08 Teemo 手持赛博吹箭与瞄准轴修正 v24/v25
隐藏了 GLB 中单独的两段木质吹箭网格，替换为挂在 `hand_r` 上的深色金属短管、握把、青色光学芯和枪口环；枪口锚点移到自制枪口。Teemo 普攻/Q 期间将枪管 +Z 轴按玩家 yaw 转换到动画手腕局部，攻击/瞄准中枪口水平朝角色前方；待机/非步枪动作下垂在手侧。触发普攻/Q 预览可加载 53 骨骼、10 动作组、页面错误 0；暂停中段实测轴 `[0.636,~0,-0.636]` 与 yaw=2.356 预期方向 `[0.707,0,-0.707]` 相符。截图 `teemo-cyberscout-v24-idle-gun.png`、`teemo-cyberscout-v25-attack-aligned.png`、`teemo-cyberscout-v25-q-pose.png`。仅为 Babylon 角色预览；武器模型仍是低面数新道具，需继续多角度查穿插；SwiftShader 低帧率下动作计时慢，尚未通过正常 GPU 动画时序验收。
### 2026-12-09 当前执行状态：留在 Three.js

用户最新指令为“不迁移”。正式版本继续从 `public/index.html` 加载 `public/src/main.js`，使用 Three.js r187 / package 0.187.0；不得按旧条目推进 Babylon 整机迁移。角色美术目前不在本轮范围。

强化牌池当前有 63 张唯一卡（白 15、金 28、棱彩 20）；本局展示/刷新排重已实现，且品质按同房间 seed 固定。抽卡有玩法变化卡优先槽位；通用白阶玩法卡已增至 7 张，覆盖开箱、5 秒内同目标连击、技能回蓝和短时机动；强化 HUD 显示触发进度与冷却。「空中火控」「跃迁震荡」与普攻命中帧对齐、受控取消同步。PvP 伤害减速与技能控制/减速/DOT 状态通过定向 relay 同步；技能命中回调移至基础伤害后以支持击杀触发。仍未做浏览器与双客户端实战复核，实战平衡未验收。没有改键位与角色/地图/特效美术。

强化三选一 UI 已按白/金/棱彩建立银白金属、金色扫光、棱彩流光三套卡面；矮横屏（宽 ≥540px）保持三列并完整显示说明，主要操作按钮 44px。选卡/刷新回调加入队首身份校验与转场保护；架构师和游戏设计师只读复核完成，未运行浏览器或联机实测。当前本地体验入口 `http://localhost:5173/`（node server/index.js；静态资源已确认 HTTP 200）。


### 2026-12-09 强化选择战斗连续性
强化升级在脱战 3.5 秒后自动弹出；持续交战时最多延后 8 秒，玩家也可以用 HUD 按钮打开或“稍后再选”。升级弹窗期间主循环继续运行，玩家移动、跳跃、施法和自动普攻不中断。完成 Node ESM 静态语法检查，未做浏览器/联机实战验证。卡面同步修正巨像模型比例说明，并为金克丝 R 棱彩扩展加入额外爆心冲击波。

### 2026-12-09 海克斯池扩充：搜撤路径卡
历史记录：强化池当时为 61 张唯一卡（白 14、金 27、棱彩 20）。新增金阶“战利品雷达”：每 52 秒在战争迷雾中短暂标记最近 3 个未开启补给容器的位置，不透露内容，不改变 3D 战争迷雾。属于 Delta 式搜物资路线选择。
战利品雷达在联机房间通过定向 relay 同步给队友，不发给对方阵营；服务端仍不验证客户端强化合法性。
战利品雷达经游戏设计复审，已由全图扫描改为玩家 42 米内最近 3 个容器，避免过度削弱搜索路线风险；同队共享，敌队不收消息。
架构审查发现容器按数组长度分配 ID 会在删除后复用。现换成单调递增 `containerSeq`，PvP 遗骸统一由房主创建并 `cnew` 广播；非房主接收同一 ID。静态语法检查通过，双客户端实战仍待复核。



### 2026-12-09 金币循环与多人开箱租约

新增 420 金海克斯寻宝芯片：接下来 4 个有装备池的随机箱装备权重翻倍，装备品质条件分布为白3/绿6/蓝6/紫30/金30/大红25%，最多叠 12 次；普通爆率保持原定分布。强度较高且双方均可购买，属于有风险的战前金币投入。新增金阶高价值托运，成功撤离时背包非装备货值 10% 额外金币、每局最多 300，不含装备和安全箱，死亡不结算；背包预估与结果拆分同步。

多人开箱新增服务端 8 秒租约、成功结算后 `openCommit`，申请者断线/超时会释放；客户端请求超时可重试，对局结束清理计时器。仍缺服务端权威容器目录和申请位置验证，需后续处理伪造未来 ID 占位边界。架构/设计只读反馈认为芯片有明显滚雪球强度；按用户要求暂留高强度。当前牌池 64 张唯一卡：白15、金29、棱彩20。尚未做浏览器或双客户端实战验收。预览仍为 Three.js：`http://localhost:5173/`。

### 2026-12-09 海克斯排重与构筑扩充（保留 Three.js）

架构师/玩法设计师复核当前强化抽选：初次三张、刷新替代与已选卡都进入单局 `augmentSeen`；刷新排除已见卡及同组三张；同房间同等级品质一致。当前 64 张、64 个唯一 ID。UI 标明每个卡位只能刷一次，已见强化整局不回流。玩法师建议多做搜撤风险收益卡，已采纳。

新加金阶「相位连携」：普攻→技能→普攻交替命中强化下一击 +22%，充能 5 秒；棱彩「高危补给契约」：每第三个含装备池容器多一次随机战利品抽取，触发时脱潜 6 秒，敌人需进入正常视野才能发现。库现 66 卡、ID 唯一（白15、金30、棱彩21）。灵感方向参考 Riot ARAM Mayhem 的 Hybrid 交替机制及 Dota Scepter/Shards 能力变体，未复制名称或素材。

多人开箱 claim/grant/commit/cancel 已绑定递增 nonce，超时旧 grant 会被拒绝并取消；租约、断线清理仍保留。服务端尚未建立权威容器目录/距离验证。ESM/CJS 语法检查通过；未做浏览器或联机实战验收。继续使用 Three.js；本地链接 `http://localhost:5173/`。

开箱服务端竞态继续修正：随机箱的物资在 `openCommitted` 确认前暂存，不先发金币/经验或入包；服务端提交按 owner+nonce 幂等，超时持续低频重试；客户端只接受来自服务端包装且 `from` 等于本人 ID 的批准/确认，服务端拒绝伪造控制消息和数字 ID 裸 open。地面物资字符串 ID 清理仍保留。架构师发现并促成来源校验；尚未双客户端实战验证，权威容器目录/距离验证仍缺。

终局竞态补充：`Raid.finish()` 在存在已获开箱租约但未收到服务端提交确认时暂缓最终结算并进入 settling；匹配 ack/拒绝处理后再落袋最终背包/金币结果。已验证语法；未双客户端实战。若长时间断网，终局会等待确认和重试，恢复连接后继续。

终局竞态最终边界：首次 finish 原因锁定；已批准容器的对象引用保留到服务端确认；未批准的 claim 在终局取消。15 秒仍没确认则丢弃未确认暂存物资并继续出战报，避免永久卡住或重复奖励；已说明极端断线可能丢失已经在服务器关闭的箱子。未做断网实测。

最终架构复核闭环：15 秒未收到提交 ack 后用 openStatus 按 nonce 查询；claimed 重发 commit 并给 4 秒宽限，missing 丢弃暂存、confirmed 结算、完全无响应约 19 秒后提示状态未知并结束。settling 锁定首次终局原因，放弃按钮不改 dead。审查未发现二次结算；持续断网仍可能丢弃状态未知的箱子，避免重复发货。未进行双端断网演练。

最新本地实机冒烟：新开单人局可加载 Three.js 游戏/HUD；拉克丝按 Q 可看到抬手、台词和冷却反馈。该局未到 Lv4，未实测强化刷新；无双客户端验证。
### 2026-12-09 金币循环扩展与远征委托

新增大厅每日远征委托板：日期轮换三项目标，容器开启/单位击杀可跨局累积；每单完成奖励约 300–800 金币，三单全清另奖 500。完成进度与领取状态存 profile，阵亡仍能领取开箱/击杀类任务奖励；没有连续登录中断惩罚。高价值撤离按单趟背包价值触发。

首次成功撤离并登记蓝/紫/金/大红收藏品，分别额外奖励 80/160/320/700 金币，重复登记无额外奖金。结算明细显示首次发现和委托奖金。商店已有 420 金海克斯寻宝芯片（4 个装备池容器装备权重 ×2，装备品质条件概率偏向金/大红），作为高风险金币消费点保留。

主要代码：`public/src/contracts.js`、`save.js`、`main.js`、`ui.js`、`style.css`。本轮未做浏览器或双端联机验收；后续复核每日轮换/存档、重复结算、不同设备时区和金币通胀，再用实际局数调整奖金。


### 2026-12-09 受击白闪、兵线可读性与隐藏空投

野怪连续受击导致全身白图：把全身高强度白 emissive 改为 75ms 低强度冷青受击闪，结束后恢复材质原始 emissive。蓝/红小兵新增阵营色护甲、胸口标识及地面阵营环。审查发现地面环先前会在模型清理时被删除且挂接变量未初始化；已修正，并实际替换蓝方小兵确认青蓝地面环存在。

新增每局三处可发现珍藏点：在 9.5 米内且处于视野时揭示，含紫/金/蓝装备之一、材料与 120–300 金币。地点与奖励由房间地图种子确定。新增 5/8/10 分钟空投（4:30/7:30/9:30 全员预警），全员共享可争夺；保证随机金装，30% 独立追加红装。服务端租约要求数值容器 ID，隐藏珍藏与空投现在使用主机同步的数值 ID。

加强技能命中贴图、双冲击环与短闪光；大招击杀英雄/精英/首领触发独立处决播报、击杀音、特效、顿帧和震屏。没有替换 Three.js 引擎或键位。

本地浏览器验证：无页面错误；检查了 270/300 秒空投时序、必出金，以及固定随机值触发金+红；三处隐藏珍藏均在可行走位置且 ID 为数值；小兵实际模型升级与阵营环成功。未做双客户端联机争夺、迁主或不同网络延迟验证。金币风险：隐藏点与既有委托/收藏奖金叠加可能加快商店成长，待收集真实局数后再平衡。

### 2026-12-09 大厅主视觉与刷新实机核验

imagegen 新生成 16:9 赛博朋克撤离竞技场主视觉，存放在 `public/assets/lobby-bg/rift-v2.png` 并接入大厅，不覆盖旧 `rift.jpg`。首页新增 15 分钟行动简报和 5/8/10 分钟空投时刻，保留原有开始、换英雄、仓库、商店、联机、展览入口。1280×720 本地截图确认主出击和主要功能区均在首屏可见。

架构师与玩法设计师复核 66 张强化均 ID 唯一，刷新只替换目标槽且见过的卡不回流。浏览器实测在一次强化草稿里刷新三个槽：三张均变为此前未见卡、品质不变；再次点刷新后卡不变，所有槽刷新按钮已用。无页面错误。

整合 `fog-integration-evidence.mjs` 中强化相关检查全部通过，但完整脚本因雾视野边界、草丛潜行和先知之眼分支失败而返回非零；需后续单独分析，不把整合脚本记作全绿。
