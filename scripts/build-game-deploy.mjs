// Build deploy-game/ from public/ + server/ for CloudRun at https://aiwork1111.icu/game/
// Injects /game prefix into client root-absolute paths so the gateway routes them to CloudRun.
// Source files are never modified. Local dev at :5173 keeps working unchanged.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
// Keep build artifacts off C: (disk full). Override with DEPLOY_OUT env if needed.
const OUT = process.env.DEPLOY_OUT || 'D:/game-deploy-work/deploy-game';
const SRC_PUBLIC = path.join(ROOT, 'public');
const SRC_SERVER = path.join(ROOT, 'server');

function rmrf(p){ if(fs.existsSync(p)) fs.rmSync(p,{recursive:true,force:true}); }
function copyDir(src,dst){
  fs.mkdirSync(dst,{recursive:true});
  for(const e of fs.readdirSync(src,{withFileTypes:true})){
    const s=path.join(src,e.name), d=path.join(dst,e.name);
    if(e.isDirectory()) copyDir(s,d);
    else fs.copyFileSync(s,d);
  }
}

rmrf(OUT);
fs.mkdirSync(OUT,{recursive:true});
copyDir(SRC_PUBLIC, path.join(OUT,'public'));
fs.mkdirSync(path.join(OUT,'server'),{recursive:true});
fs.copyFileSync(path.join(SRC_SERVER,'index.js'), path.join(OUT,'server','index.js'));

// Text files whose contents reference root-absolute game paths.
const TEXT_EXT = new Set(['.html','.js','.css','.json','.mjs','.svg']);
const PREFIX = '/game';
// Replace root-absolute game paths, but never double-prefix an existing /game/...
const RE = /(?<!\/game)\/(assets|api|ws|healthz)(?=[\/'"`?\s])/g;
let filesChanged=0, replacements=0;
function walk(dir){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,e.name);
    if(e.isDirectory()){ walk(p); continue; }
    const ext=path.extname(e.name).toLowerCase();
    if(!TEXT_EXT.has(ext)) continue;
    const before=fs.readFileSync(p,'utf8');
    const after=before.replace(RE, `${PREFIX}/$1`);
    if(after!==before){
      const n=(before.match(RE)||[]).length;
      fs.writeFileSync(p,after,'utf8');
      filesChanged++; replacements+=n;
    }
  }
}
walk(path.join(OUT,'public'));

// Minimal package.json for the image (server uses only Node built-ins).
fs.writeFileSync(path.join(OUT,'package.json'), JSON.stringify({
  name:'rift-extraction-game',version:'1.0.0',private:true,type:'commonjs',
  scripts:{start:'node server/index.js'}
},null,2));
// Prefix config read by server at startup; keeps /game prefix out of shell env
// (Git Bash mangles /game into a Windows path; Linux containers don't).
fs.writeFileSync(path.join(OUT,'server','deploy-config.json'), JSON.stringify({prefix:PREFIX},null,2));

console.log(JSON.stringify({out:OUT,filesChanged,replacements,prefix:PREFIX},null,2));
