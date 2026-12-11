// 美术协作日志监听器：每 3 分钟比对 ART_REVIEW_LOG.md 的哈希。
// 一旦检测到对方写入新内容，立即输出新增尾部并退出 —— 退出会触发 agent 通知，
// agent 读取新需求 -> 执行 -> 回写日志 -> 重新拉起本脚本，形成持续循环。
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.argv[2] || path.join(__dir, '..', 'ART_REVIEW_LOG.md');
const INTERVAL_MS = 3 * 60 * 1000; // 3 分钟

function snap() {
  try {
    const buf = fs.readFileSync(FILE);
    return {
      hash: crypto.createHash('sha256').update(buf).digest('hex'),
      text: buf.toString('utf8'),
      size: buf.length,
      mtime: fs.statSync(FILE).mtime.toISOString(),
    };
  } catch (e) {
    return { hash: '', text: '', size: 0, mtime: '', error: e.message };
  }
}

let prev = snap();
console.log(JSON.stringify({
  event: 'WATCH_START',
  at: new Date().toISOString(),
  file: FILE,
  hash: prev.hash.slice(0, 12),
  size: prev.size,
  mtime: prev.mtime,
  intervalMs: INTERVAL_MS,
}));

let checks = 0;
const timer = setInterval(async () => {
  checks++;
  const cur = snap();
  if (cur.hash !== prev.hash) {
    clearInterval(timer);
    // 等待 2 秒，避免对方正在分段写入时读到半截内容
    await new Promise((r) => setTimeout(r, 2000));
    const final = snap();
    console.log(JSON.stringify({
      event: 'CHANGE_DETECTED',
      at: new Date().toISOString(),
      checks,
      from: prev.hash.slice(0, 12),
      to: final.hash.slice(0, 12),
      prevSize: prev.size,
      size: final.size,
      mtime: final.mtime,
    }));
    console.log('===LOG_TAIL_START===');
    console.log(final.text.slice(-12000));
    console.log('===LOG_TAIL_END===');
    process.exit(0);
  }
  if (checks % 5 === 0) {
    console.log(JSON.stringify({ event: 'HEARTBEAT', at: new Date().toISOString(), checks, hash: cur.hash.slice(0, 12) }));
  }
}, INTERVAL_MS);
