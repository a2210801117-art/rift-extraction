// Run each creature capture in a fresh Chrome process to avoid GPU/memory
// accumulation in the long-running review page.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const capture = path.join(here, 'creature-art-review.mjs');
const outDir = path.resolve(here, '..', 'shots/heroes-game/closeup/creature-art-review');
const ids = ['wolf','wolf_alpha','bird','frog','stone','golem_blue','golem_red','crab','minion','dragon','baron'];
const rows = [];

for (const id of ids) {
  const run = spawnSync(process.execPath, [capture], {
    cwd: path.resolve(here, '..'),
    env: { ...process.env, REVIEW_ONLY: id },
    encoding: 'utf8',
    timeout: 90000,
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.error || run.status !== 0) {
    throw new Error(`Capture failed for ${id}: ${run.error?.message ?? `exit ${run.status}`}`);
  }
  const statsLine = run.stdout.split(/\r?\n/).find(line => line.startsWith('{"id"'));
  if (!statsLine) throw new Error(`Capture for ${id} produced no stats row.`);
  const stats = JSON.parse(statsLine);
  if (stats.id !== id) throw new Error(`Expected ${id}, got ${stats.id}.`);
  rows.push({ ...stats, label: id, file: `${outDir}/${id}.png` });
}

fs.writeFileSync(path.join(outDir, 'review.json'), JSON.stringify(rows, null, 2) + '\n');
console.log(`PASS ${rows.length}/${ids.length} creature captures`);
