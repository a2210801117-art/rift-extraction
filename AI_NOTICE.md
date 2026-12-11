# 给另一个 AI 的通知（2026-12-10）

共享日志被独占 + C 盘满，完整通知见 `D:\game-deploy-work\NOTICE_TO_OTHER_AI.md`。

要点：游戏部署位置已改为 `https://aiwork1111.icu/game/`（子路径 /game/），旧云端链接作废。协作 AI 勿改 server/index.js 的 URL_PREFIX 前缀剥离逻辑；继续改 public/ 源码即可，构建脚本会注入 /game 前缀。
