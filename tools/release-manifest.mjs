#!/usr/bin/env node
/* 生成线上发布清单 release.json。
 *
 * 只写构建产物，不入库：pages-deploy 在 upload-pages-artifact 之前跑一次，
 * canary 用 commit 对比“线上到底是哪一版”，不再靠人眼 curl 猜缓存。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
/* 以实际 checkout 的 HEAD 为准。push 事件里的 GITHUB_SHA 是触发提交，
   分支如果在这之后又前进，构建树已经是新提交、清单却还写旧 SHA，
   canary 就会把「内容已更新」误判成「部署没跟上」。 */
let sha = '';
try {
  sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch (e) { /* 没有 git 的构建环境再退回事件 SHA */ }
sha = sha || String(process.env.GITHUB_SHA || '').trim();
const version = JSON.parse(readFileSync(resolve(root, 'version.json'), 'utf8'));
const out = {
  commit: sha,
  short: sha.slice(0, 7),
  version: String(version.v || ''),
  builtAt: new Date().toISOString(),
  runId: String(process.env.GITHUB_RUN_ID || ''),
  runAttempt: String(process.env.GITHUB_RUN_ATTEMPT || ''),
};
writeFileSync(resolve(root, 'release.json'), JSON.stringify(out, null, 2) + '\n');
console.log('release.json:', JSON.stringify(out));
