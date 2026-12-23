#!/usr/bin/env node
/* tools/preflight.mjs — 推送前的最后一道闸（只看 HEAD 里真正要推的东西）
 *
 * 为什么需要：main 上已经出现过两次同型事故——一次把 `<<<<<<< HEAD` 冲突标记
 * 提交进 exam.js（整页 SyntaxError，模考/抽查/成绩页全挂，线上也中招），
 * 一次把 image-import.js 写成了 0 字节（一批图片导入单测全红）。
 * 这两种都不是"业务写错了"，是提交前根本没跑检查。npm test 能抓到，
 * 但没人跑；所以把它塞进 pre-push：不通过就不许推。
 *
 * 检查项（全部基于 HEAD 快照，不看工作树，避免误伤别人的未提交改动）：
 *   1) Git 冲突标记（<<<<<<< / ======= / >>>>>>>）
 *   2) 空的 .js 文件
 *   3) 每个 .js 的语法（node --check）；.mjs 不查，页面脚本都是普通脚本
 *   4) 第三方/品牌暴露的回退闸（docs/legal/ip-risk-register.md 的 A24 / A25）：
 *      不许再引用考试机构专用的 Desmos 构建、不许把「照抄」写成注释
 *
 * 用法：
 *   node tools/preflight.mjs          # 直接跑，PASS/FAIL
 *   git config core.hooksPath ...     # 或装成 .git/hooks/pre-push
 */
import { execFileSync } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
let files;
try {
  files = git('ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean);
} catch (e) {
  console.error('读不到 HEAD 文件列表（不是 git 仓库？）：' + e.message);
  process.exit(2);
}
files = files.filter((f) =>
  /\.js$/.test(f) &&
  !f.startsWith('docs/') &&
  !f.startsWith('node_modules/') &&
  !/\.min\.js$/.test(f));

const problems = [];
let checked = 0;
for (const f of files) {
  let src;
  try { src = git('show', `HEAD:${f}`); } catch { continue; }
  if (!src.trim()) { problems.push(`${f}: 空文件（0 内容）`); continue; }
  const marker = src.split('\n').find((l) => /^(<<<<<<<|=======|>>>>>>>)/.test(l));
  if (marker) problems.push(`${f}: Git 冲突标记残留「${marker.slice(0, 12)}」`);
  /* 法务回退闸：这两条都是 2026-12-23 清理过的暴露点，回来一次就等于把
     已经关掉的书面证据重新打开（见 docs/legal/ip-risk-register.md）。 */
  if (/desmos\.com\/testing\//.test(src)) {
    problems.push(`${f}: 又引用了考试机构专用的 Desmos 构建（/testing/），第三方站点嵌它违反供应商条款`);
  }
  {
    /* 「照抄」性质的自我陈述：只在注释里出现才有意义，但整文件扫也不会误报业务文案 */
    const banned = [/exact English copy/i, /exact formulas and stated facts/i, /1:1 shell/i];
    const hit = banned.map((re) => src.match(re)).find(Boolean);
    if (hit) problems.push(`${f}: 出现承认照抄的注释「${hit[0]}」——这类句子在法律上比代码本身更糟`);
  }
  /* 文件名带 pid：两个 preflight 并行（本机手动跑 + push hook，或两条并发会话同时推）
     会写到同一个 preflight-<file>，先跑完的那个 unlink 掉它的临时文件，另一个的
     node --check 就报 Cannot find module，把好好的推送挡下来。 */
  const tmp = join(tmpdir(), 'preflight-' + process.pid + '-' + f.replace(/[\/\\]/g, '_'));
  try {
    writeFileSync(tmp, src);
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
  } catch (e) {
    const line = String(e.stderr || '').split('\n').find((l) => /Error|error/.test(l)) || '语法错误';
    problems.push(`${f}: ${line.trim().slice(0, 120)}`);
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
  checked++;
}

if (problems.length) {
  console.error(`❌ 推送前检查不通过（${problems.length} 项 / 共查 ${checked} 个 js）：`);
  for (const p of problems.slice(0, 20)) console.error('   - ' + p);
  if (problems.length > 20) console.error(`   ...还有 ${problems.length - 20} 项`);
  process.exit(1);
}
console.log(`✅ 推送前检查通过：${checked} 个 js 无冲突标记、非空、语法正确`);
