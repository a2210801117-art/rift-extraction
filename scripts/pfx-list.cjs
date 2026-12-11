const fs = require('fs');
const path = require('path');
const root = process.argv[2] || '.';
const dirs = fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory());
for (const d of dirs) {
  const files = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js'));
  const out = [];
  for (const f of files) {
    const s = fs.readFileSync(path.join(root, d, f), 'utf8');
    const m = s.match(/export const meta = \{([\s\S]*?)\n\};/);
    if (!m) {
      out.push(f + ':NOMETA');
      continue;
    }
    const body = m[1];
    const g = (k) => {
      const r = body.match(new RegExp(k + ':\\s*([^,\\n]+)'));
      return r ? r[1].trim() : '';
    };
    const loop = /loop:\s*true/.test(body) ? ' loop' : '';
    const actor = /actor:/.test(body) ? ' ACTOR' : '';
    out.push(f.replace('.js', '') + ' [' + g('size') + ' ' + g('duration') + 's' + loop + actor + ']');
  }
  console.log('## ' + d + ' (' + files.length + ')');
  console.log('  ' + out.join('\n  '));
}
