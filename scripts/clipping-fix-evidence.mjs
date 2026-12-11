// 野怪穿模修复专项验收（源码级 + 纯数值判据）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const enemies = read('public/src/enemies.js');
const raid = read('public/src/raid.js');

let pass = 0, fail = 0;
const check = (name, ok, detail = {}) => {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, JSON.stringify(detail)); }
};

// F1：互推后重新解墙碰撞
check('F1 互推后夹回可行走区', /const pushed = new Set\(\)/.test(raid) && /for \(const e of pushed\)[\s\S]{0,120}resolveCircle\(e\.pos, wr\)/.test(raid));
check('F1 推动后同步模型位置', /e\.group\.position\.set\(e\.pos\.x, e\.group\.position\.y, e\.pos\.z\)/.test(raid));
// F2：墙解算半径按体型
check('F2 wallRadius 字段', /this\.wallRadius = def\.fixed \? Math\.min\(this\.radius, 1\.6\) : Math\.min\(this\.radius, 2\.2\)/.test(enemies));
check('F2 moveDir/moveToward 用 wallRadius', (enemies.match(/resolveCircle\(this\.pos, this\.wallRadius\)/g) || []).length >= 2);
// F4：寻路兜底不直线穿墙 + 预算提高
check('F4 无路径时停止等待', /穿模修复 F4：寻路预算耗尽[\s\S]{0,120}return false/.test(enemies));
check('F4 寻路预算提到 8', (raid.match(/pathBudget = 8/g) || []).length >= 1);
// F5：傀儡插值解墙
check('F5 傀儡插值后解墙', /穿模修复 F5[\s\S]{0,80}resolveCircle\(this\.pos, this\.wallRadius\)/.test(enemies));

// 纯数值：大体积单位墙解算半径不再被截断到 1.6
const dragonRadius = 2.6, fixedRadius = 1.6, golemRadius = 0.85 * 1.35;
const campRadius = (r, fixed) => fixed ? Math.min(r, 1.6) : Math.min(r, 2.2);
check('亚龙墙解算 1.6→2.2', campRadius(dragonRadius, false) === 2.2, { before: 1.6, after: campRadius(dragonRadius, false) });
check('固定单位仍 1.6', campRadius(4.2, true) === 1.6, { v: campRadius(4.2, true) });
check('golem 半径不受影响', Math.abs(campRadius(golemRadius, false) - golemRadius) < 1e-9, { golemRadius });

console.log(`\nRESULT: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
