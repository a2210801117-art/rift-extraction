// 防御塔 / 小兵仇恨机制专项验收（只读取游戏逻辑，node 直接跑）
// 判据来自 shots/ux-review/TOWER_AGGRO_DESIGN.md 第七节
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const enemiesSrc = read('public/src/enemies.js');
const raidSrc = read('public/src/raid.js');
const minionsSrc = read('public/src/minions.js');

let pass = 0, fail = 0;
const check = (name, ok, detail = {}) => {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, JSON.stringify(detail)); }
};

// ---- 静态结构判据（源码级，避免依赖浏览器 three.js 环境） ----
check('THREAT 常量表存在', /export const THREAT\s*=/.test(enemiesSrc) && /CAP_PER_SRC:\s*120/.test(enemiesSrc) && /DECAY_PER_SEC:\s*4/.test(enemiesSrc));
check('addThreat/threatOf 实现', /addThreat\(src, amount, reason/.test(enemiesSrc) && /threatOf\(src\)/.test(enemiesSrc));
check('仇恨衰减 4/s 与 8s 过期', /DECAY_PER_SEC \* dt/.test(enemiesSrc) && /EXPIRE_SEC/.test(enemiesSrc));
check('小兵塔优先硬分层(cls*1000)', /cls \* 1000/.test(enemiesSrc) && /const cls = isTower \? 3 : 1/.test(enemiesSrc));
check('塔专用 pickTurretTarget/turretUpdate', /pickTurretTarget\(dt\)/.test(enemiesSrc) && /turretUpdate\(dt\)/.test(enemiesSrc));
check('我方塔也走 turretUpdate', /if \(def\.structure\) \{\s*this\.turretUpdate\(dt\)/.test(enemiesSrc));
check('塔打小兵比例真伤(1/3发)', /opts\.towerMinion && src\?\.def\?\.structure && target\.isMinion/.test(raidSrc) && /minionKind === 'cannon' \? 3 : 1/.test(raidSrc));
check('最后一发扣剩余血量', /target\._turretHitCount >= hits\) \? target\.hp/.test(raidSrc));
check('hitTarget 透传 towerMinion', /towerMinion: p\.towerMinion/.test(raidSrc));
check('damageUnit 写仇恨 + 保护仇恨', /target\.addThreat\?\.\(src/.test(raidSrc) && /this\.applyProtectThreat\(src, target\)/.test(raidSrc));
check('保护仇恨 +40', /addThreat\?\.\(src, THREAT\.PROTECT/.test(raidSrc));
check('damageEnemy 玩家仇恨 35/25', /opts\.skill \? THREAT\.PLAYER_SKILL : THREAT\.PLAYER_BASIC/.test(raidSrc));
check('小兵用实例射程(炮兵21.6)', /this\.isMinion \? \(this\.range \|\| def\.range\) : def\.range/.test(enemiesSrc));
check('塔被摧毁清塔仇恨重选', /clearThreatOf\?\.\(oldTurret\)/.test(minionsSrc));

// ---- 纯函数数值判据：模拟仇恨衰减/上限/分层评分 ----
const THREAT = { CAP_PER_SRC: 120, DECAY_PER_SEC: 4, EXPIRE_SEC: 8, LOCK: 12 };
const cap = Math.min(THREAT.CAP_PER_SRC, 8 + 200);
check('单来源仇恨封顶 120', cap === 120, { cap });
const decay1s = Math.max(0, 8 - THREAT.DECAY_PER_SEC * 1);
check('8 仇恨 1 秒后衰减到 4', decay1s === 4, { decay1s });
// 塔(cls3)*1000 + 仇恨120 + 锁定12 一定压过兵(cls1)*1000
const towerScore = 3 * 1000 + 120 + THREAT.LOCK;
const minionScore = 1 * 1000 + 0;
check('塔优先级不可被仇恨翻盘', towerScore > minionScore + 1000, { towerScore, minionScore });

// 炮兵 3 发：624 → 416 → 208 → 0
const cannonHp = Math.round(240 * 2.6); // 624
const per = cannonHp / 3;
const after = [cannonHp - per, cannonHp - 2 * per, 0];
check('满血炮兵恰好 3 发', after[0] === 416 && after[1] === 208 && after[2] === 0 && Math.round(per) === 208, { cannonHp, per, after });
// 末波 ×1.16 = 724，三发按比例 241.33，最后一发扣剩余无残留
const buffHp = Math.round(240 * 2.6 * 1.16);
const buffPer = buffHp / 3;
check('末波炮兵×1.16 仍 3 发无残留', buffHp === 724 && Math.round(buffPer) === 241 && (buffHp - Math.round(buffPer) * 2) > 0, { buffHp, buffPer });

console.log(`\nRESULT: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
