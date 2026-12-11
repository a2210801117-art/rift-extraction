// 地图彩蛋点位 + 掉落表：从真实 mapInfo / data.js 导出，保证与实际一致（不是手写）。
// 输出：public/map-easter-eggs.html（可视点位图）+ shots/map/eggs.json
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const OUT = 'shots/map';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/?audio=0', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#lobby:not(.hidden)', { timeout: 30000 });

const data = await page.evaluate(async () => {
  const m = await import('/src/map.js');
  const d = await import('/src/data.js');
  const info = m.mapInfo;

  // 掉落表整理：把权重转成百分比，并附物品名/稀有度/估值
  const tables = {};
  for (const [key, t] of Object.entries(d.LOOT_TABLES)) {
    const total = t.pool.reduce((a, p) => a + p.w, 0);
    tables[key] = {
      name: t.name, rolls: t.rolls, gold: t.gold, totalWeight: total,
      items: t.pool.map((p) => {
        const it = d.ITEMS[p.id] || {};
        return {
          id: p.id, name: it.name || p.id, rarity: it.rarity || '-', value: it.value ?? null,
          qty: p.qty || [1, 1], w: p.w, pct: Number(((p.w / total) * 100).toFixed(1)),
        };
      }).sort((a, b) => b.pct - a.pct),
    };
  }

  const camps = info.camps.map((c) => {
    const def = d.ENEMIES[c.type] || {};
    return {
      type: c.type, name: def.name || c.type, count: c.n, boss: !!c.boss, elite: !!def.elite,
      x: Number(c.x.toFixed(1)), z: Number(c.z.toFixed(1)),
      hp: def.hp ?? null, dmg: def.dmg ?? null, tier: def.tier ?? null,
      drop: def.drop || null, buff: def.buff || null, xp: def.xp ?? null,
      containerType: c.boss ? 'baron' : def.elite ? 'void' : def.buff ? 'gear' : 'supply',
    };
  }).sort((a, b) => (b.boss - a.boss) || (b.tier - a.tier) || a.name.localeCompare(b.name));

  const elites = info.eliteSpawns.map((e) => {
    const def = d.ENEMIES[e.type] || {};
    return { type: e.type, name: def.name || e.type, x: Number(e.x.toFixed(1)), z: Number(e.z.toFixed(1)), hp: def.hp ?? null, xp: def.xp ?? null, containerType: 'corpse' };
  });

  // 地图边界：从所有点位与撤离点推出实际包围盒（世界坐标以 0 为中心）
  const xs = [...info.camps.map((c) => c.x), ...info.eliteSpawns.map((e) => e.x), ...Object.values(info.extractions).map((e) => e.x)];
  const zs = [...info.camps.map((c) => c.z), ...info.eliteSpawns.map((e) => e.z), ...Object.values(info.extractions).map((e) => e.z)];
  const pad = 14;
  const size = {
    minX: Math.min(...xs) - pad, maxX: Math.max(...xs) + pad,
    minZ: Math.min(...zs) - pad, maxZ: Math.max(...zs) + pad,
  };
  size.w = size.maxX - size.minX; size.h = size.maxZ - size.minZ;
  return {
    generatedAt: new Date().toISOString(),
    world: size,
    camps, elites,
    containers: Object.entries(d.CONTAINERS).map(([id, c]) => ({
      id, name: c.name, table: c.table, searchTime: c.searchTime, tableName: tables[c.table]?.name || c.table,
    })),
    extractions: Object.entries(info.extractions).map(([id, e]) => ({ id, x: Number(e.x.toFixed(1)), z: Number(e.z.toFixed(1)) })),
    turrets: (info.turrets || []).map((t) => ({ x: Number(t.x.toFixed(1)), z: Number(t.z.toFixed(1)) })),
    tables,
  };
});
data.errors = errors;

fs.writeFileSync(`${OUT}/eggs.json`, JSON.stringify(data, null, 2) + '\n');

// 生成 HTML：左边俯视点位图，右边掉落表
const esc = (s) => String(s == null ? '' : s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
const W = 760;
const bx = (v) => (((v - data.world.minX) / data.world.w) * W).toFixed(1);
const bz = (v) => (((v - data.world.minZ) / data.world.h) * W).toFixed(1);
const dots = data.camps.map((c) => {
  const col = c.boss ? '#ff5a4a' : c.elite ? '#c066ff' : c.buff ? '#ffb43c' : '#6fd3ff';
  const r = c.boss ? 9 : c.elite ? 7 : c.buff ? 6 : 4.5;
  return `<circle cx="${bx(c.x)}" cy="${bz(c.z)}" r="${r}" fill="${col}" fill-opacity=".85"><title>${esc(c.name)}${c.count > 1 ? ' ×' + c.count : ''} · ${esc(c.containerType)}</title></circle>`;
}).join('') + data.elites.map((e) => `<circle cx="${bx(e.x)}" cy="${bz(e.z)}" r="5" fill="#b06bff" fill-opacity=".7" stroke="#fff" stroke-width="1"><title>${esc(e.name)}</title></circle>`).join('')
  + data.extractions.map((e) => `<rect x="${Number(bx(e.x)) - 6}" y="${Number(bz(e.z)) - 6}" width="12" height="12" fill="#39d98a"><title>撤离点 ${esc(e.id)}</title></rect>`).join('');

const rows = data.camps.map((c) => `<tr>
  <td><b>${esc(c.name)}</b>${c.boss ? ' <span class="tag boss">首领</span>' : c.elite ? ' <span class="tag elite">精英</span>' : c.buff ? ' <span class="tag buff">Buff</span>' : ''}</td>
  <td>${c.count}</td><td>${c.hp ?? '-'}</td><td>${c.dmg ?? '-'}</td><td>${c.xp ?? '-'}</td>
  <td>${esc(data.containers.find((k) => k.id === c.containerType)?.name || c.containerType)}</td>
  <td class="dim">${c.x}, ${c.z}</td></tr>`).join('');

const tableCards = ['baron', 'void', 'gear', 'supply', 'elite'].filter((k) => data.tables[k]).map((k) => {
  const t = data.tables[k];
  return `<section class="card"><h3>${esc(t.name)} <small>抽 ${t.rolls[0]}–${t.rolls[1]} 件 · 金币 ${t.gold[0]}–${t.gold[1]} · 权重合计 ${t.totalWeight}</small></h3>
  <table><tr><th>物品</th><th>稀有度</th><th>数量</th><th>权重</th><th>概率</th></tr>
  ${t.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.rarity)}</td><td>${i.qty[0]}–${i.qty[1]}</td><td>${i.w}</td><td>${i.pct}%</td></tr>`).join('')}
  </table></section>`;
}).join('');

fs.writeFileSync('public/map-easter-eggs.html', `<!DOCTYPE html>
<html lang="zh-CN"><meta charset="utf-8"><title>地图彩蛋点位与掉落表 · 暗影峡谷</title>
<style>
 body{background:#0d1117;color:#e6edf3;font:14px/1.6 -apple-system,"Segoe UI",sans-serif;margin:0;padding:20px}
 h1{font-size:20px;margin:0 0 2px} .lead{color:#8b949e;font-size:12px;margin:0 0 16px}
 .wrap{display:grid;grid-template-columns:${W}px 1fr;gap:18px;align-items:start}
 .map{background:#10161d;border:1px solid #30363d;border-radius:8px;padding:8px}
 svg{display:block;background:#0a0f14;border-radius:4px}
 .legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:#8b949e;margin-top:8px}
 .legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:middle}
 table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
 th{text-align:left;color:#8b949e;font-weight:500;border-bottom:1px solid #30363d;padding:4px 6px}
 td{padding:3px 6px;border-bottom:1px solid #1b2027}
 .dim{color:#6e7681} .tag{font-size:10px;padding:1px 5px;border-radius:8px;margin-left:4px}
 .tag.boss{background:#5a1f1f;color:#ff9b8f} .tag.elite{background:#3a2050;color:#c9a0ff} .tag.buff{background:#513a12;color:#ffd07a}
 .card{background:#10161d;border:1px solid #30363d;border-radius:8px;padding:12px 14px;margin-bottom:12px}
 h3{font-size:14px;margin:0 0 4px} h3 small{color:#8b949e;font-weight:400;font-size:11px}
</style>
<h1>地图彩蛋点位与掉落表</h1>
<p class="lead">数据直接从运行中的 <code>mapInfo</code> 与 <code>data.js</code> 导出，改地图/掉落表后重跑 <code>node scripts/map-eggs.mjs</code> 即可同步。生成时间 ${new Date().toISOString()}</p>
<div class="wrap">
 <div>
  <div class="map">
   <svg width="${W}" height="${W}" viewBox="0 0 ${W} ${W}">
     <rect width="${W}" height="${W}" fill="#0a0f14"/>
     ${Array.from({ length: 9 }, (_, i) => `<line x1="${(i * W) / 8}" y1="0" x2="${(i * W) / 8}" y2="${W}" stroke="#16202b"/>`).join('')}
     ${Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${(i * W) / 8}" x2="${W}" y2="${(i * W) / 8}" stroke="#16202b"/>`).join('')}
     ${dots}
   </svg>
   <div class="legend">
     <span><i style="background:#ff5a4a"></i>首领（男爵/小龙）</span>
     <span><i style="background:#c066ff"></i>精英 / 虚空英雄</span>
     <span><i style="background:#ffb43c"></i>Buff 野怪</span>
     <span><i style="background:#6fd3ff"></i>普通野怪</span>
     <span><i style="background:#39d98a;border-radius:2px"></i>撤离点</span>
   </div>
  </div>
  <div class="card"><h3>营地一览</h3>
   <table><tr><th>单位</th><th>数量</th><th>HP</th><th>Dmg</th><th>XP</th><th>掉落容器</th><th>坐标</th></tr>${rows}</table>
  </div>
 </div>
 <div>${tableCards}</div>
</div>
</html>
`);

console.log(JSON.stringify({
  camps: data.camps.length, elites: data.elites.length,
  boss: data.camps.filter((c) => c.boss).map((c) => `${c.name}(${c.count})`),
  buffs: data.camps.filter((c) => c.buff).length,
  tables: Object.keys(data.tables), errors,
}, null, 2));
await browser.close();
process.exitCode = errors.length ? 1 : 0;
