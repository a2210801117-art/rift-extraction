// 构建部署包：只复制运行必需的运行时文件，排除历史版本资产、临时目录、测试截图。
// 目的：公网部署时上传体积过大（413），同时不删除原目录任何文件。
// 用法：node scripts/build-deploy.mjs [输出目录]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.resolve(process.argv[2] || '.deploy');

// 代码实际引用的角色资产（与 public/src/models.js 保持一致；对方日志明确 v9/v10/v11 未接入）
const USED_HERO_ASSETS = [
  'ahri-style-v2-painted',
  'annie-style-v2-painted',
  'ashe-style-v2-painted',
  'ezreal-style-v2-painted',
  'garen-style-selected-v4-painted',
  'garen-style-selected-v4-body-painted',
  'garen-v4-heavy-warhammer',
  'jinx-style-v2-painted',
  'leona-style-v2-painted',
  'lux-style-v2-painted',
  'pyke-style-v2-painted',
  'teemo-style-v4-painted',
];

const copy = (src, dst) => {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
};
const copyDir = (srcRel, dstRel, filter) => {
  const src = path.join(ROOT, srcRel);
  if (!fs.existsSync(src)) return;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const rel = path.join(srcRel, ent.name);
    const outRel = path.join(dstRel, ent.name);
    if (filter && !filter(rel, ent)) continue;
    if (ent.isDirectory()) copyDir(rel, outRel, filter);
    else copy(path.join(ROOT, rel), path.join(OUT, outRel));
  }
};

// 干净重建输出目录
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1) 服务端、入口、依赖声明
// 部署包写成"零依赖"：three 走 public/vendor 本地文件，lamejs/puppeteer 只在开发期用（转码/取证），
// 线上不需要任何 npm 依赖。否则部署环境会尝试联网拉包并失败（EALLOWREMOTE）。
const srcPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const deployPkg = {
  name: srcPkg.name,
  version: srcPkg.version,
  private: true,
  type: srcPkg.type,
  scripts: { start: 'node server/index.js' },
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(deployPkg, null, 2) + '\n');
copyDir('server', 'server');

// 2) 前端：只带运行需要的子目录
copyDir('public', 'public', (rel, ent) => {
  if (ent.isDirectory()) {
    // hero-prototypes 单独处理（要白名单过滤）
    // hero-lobby-raw 是生成式立绘的未抠图原件，线上只用抠好的 hero-lobby
    if (rel === path.join('public', 'assets', 'hero-lobby-raw')) return false;
    return true;
  }
  return true;
});

// 3) 角色资产白名单过滤：删掉输出目录里未引用的 .glb
const heroOut = path.join(OUT, 'public/assets/hero-prototypes');
if (fs.existsSync(heroOut)) {
  let removed = 0;
  let removedBytes = 0;
  for (const f of fs.readdirSync(heroOut)) {
    if (!f.endsWith('.glb')) continue;
    const used = USED_HERO_ASSETS.some((u) => f.startsWith(u));
    if (!used) {
      const p = path.join(heroOut, f);
      removedBytes += fs.statSync(p).size;
      fs.rmSync(p);
      removed++;
    }
  }
  console.log(`[deploy] 角色资产：移除未引用 ${removed} 个（${(removedBytes / 1048576).toFixed(1)} MB）`);
}

// 4) 去掉输出目录里多余的东西（测试页、探针页不参与线上）
for (const extra of ['probe-quarks.html', 'art-lightweight.html', 'map-easter-eggs.html']) {
  const p = path.join(OUT, 'public', extra);
  if (fs.existsSync(p)) fs.rmSync(p);
}

// 5) 体积统计
let total = 0;
let files = 0;
const walk = (d) => {
  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, ent.name);
    if (ent.isDirectory()) walk(p);
    else { total += fs.statSync(p).size; files++; }
  }
};
walk(OUT);
console.log(`[deploy] 输出 ${OUT}`);
console.log(`[deploy] ${files} 个文件，共 ${(total / 1048576).toFixed(1)} MB`);
