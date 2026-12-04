#!/usr/bin/env node
/* 「废话提示」闸门（2026-12-04 Tim：全部彻底根除，以后不可能再出现那种）。
 *
 * 同一个毛病反复犯了三次：
 *   1.「选项右侧的 ✕ 是“划掉”，再点一次恢复；答案不会被改。」（原话：是个人都知道）
 *   2. 页脚「题目导航」副标题、弹层标题「题目导航」（原话：这也没必要显示）
 *   3.「题目原文是 SAT 英文」「开始前 30 秒」「01/02/03」「全真结构 · 自适应」……
 * 每次删完，后来的 PR 又原样加回来。光靠人记不住，所以这里做三道闸：
 *   A. 禁句表：整句「解释界面怎么用 / 说第二遍」的话不许出现在任何页面或脚本里；
 *   B. 禁用结构：只服务过这些文案的 class / id 不许回来；
 *   C. 字数预算：每页静态中文正文只减不增 —— 想加说明文字先撞墙，逼自己判断值不值。
 *
 * 用法：node tools/copy-guard.mjs   （CI 由 test/release-hygiene.test.js 调起）
 * 预算真需要上调时（例如新增功能按钮），改这里并写清理由；
 * 但「解释界面怎么用」的文字永远不加。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const PAGES = ['index.html', 'drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'];
const SCRIPTS = ['drill.js', 'exam.js', 'exam-core.js', 'wrong-page.js', 'jiangyi-page.js',
  'i18n.js', 'cloud-account.js', 'app-ui.js', 'app-core.js'];

/* A. 禁句：整句都是「人人都懂」或「同一句话说第二遍」。命中即失败。 */
const BANNED_SENTENCES = [
  '只划掉选项，不改答案',
  '再点一次恢复',
  '题目原文是 SAT 英文',
  '本节的题目覆盖多项重要数学能力',
  '所有题目都可以使用计算器；考试全程可查看参考表',
  '点题号可直接跳回修改',
  '本次错题类型分布',
  '怎么用这一页',
  '先选板块',
  '一次一小节',
  '回真题验一遍',
  '按单元过一遍核心概念',
  '检查完这三件事',
  '开始前 30 秒',
  '上传题目照片',
  '做真题或抽查答错的题也会记到这里',
  '全真结构',
  '两模块都能用计算器'
];

/* B. 禁用结构：这些 selector / id 只服务过被删的说明文案，回来就是复发。 */
const BANNED_SELECTORS = [
  'drill-crossout-hint',
  'crossoutHintDismiss',
  'drill-nav-caption',
  'exam-lang-note',
  'exam-preflight',
  'jiangyi-how',
  'jiangyi-lead',
  'checkLead',
  'drill-check-legend',
  'drill-nav-legend',
  'navLegend',
  'jy-card-meta',
  'jy-card-dots'
];

/* C. 每页静态中文正文字数上限（去掉 script/style/注释/标签后只数汉字）。只减不增。 */
const COPY_BUDGET = {
  'index.html': 16,
  'drill.html': 174,
  'exam.html': 230,
  'wrong.html': 116,
  'jiangyi.html': 104,
  'history.html': 38
};

const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/<style[\s\S]*?<\/style>/gi, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<[^>]+>/g, ' ');

const problems = [];

/* A */
for (const f of [...PAGES, ...SCRIPTS]) {
  const src = read(f);
  for (const s of BANNED_SENTENCES) {
    if (src.includes(s)) problems.push(`禁句 ${f}: 「${s}」`);
  }
}

/* B */
const scanned = [...PAGES, ...SCRIPTS,
  ...fs.readdirSync(ROOT).filter((n) => n.endsWith('.css')),
  ...fs.readdirSync(path.join(ROOT, 'tools')).filter((n) => n.endsWith('.css')).map((n) => 'tools/' + n)];
for (const f of [...new Set(scanned)]) {
  let src = '';
  try { src = read(f); } catch (e) { continue; }
  for (const sel of BANNED_SELECTORS) {
    if (src.includes(sel)) problems.push(`结构 ${f}: ${sel}`);
  }
}

/* C */
for (const f of PAGES) {
  const n = (visibleText(read(f)).match(/[\u4e00-\u9fa5]/g) || []).length;
  const cap = COPY_BUDGET[f];
  if (n > cap) problems.push(`字数 ${f}: ${n} > ${cap}`);
}

if (problems.length) {
  console.error('文案闸门未通过（这些是 Tim 明确判过「人人都懂/说两遍」的东西）：');
  for (const p of problems) console.error('  - ' + p);
  console.error('\n新增必要文案时可以上调 tools/copy-guard.mjs 里的预算，但要写清理由；');
  console.error('「解释界面怎么用」的文字永远不加。');
  process.exit(1);
}
console.log('文案闸门通过：无禁句、无残留结构、六页字数在预算内');
