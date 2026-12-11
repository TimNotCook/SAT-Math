#!/usr/bin/env node
/* tools/budget/check.mjs —— 每页字节棘轮
 *
 * 规则只有一条：**只许降，不许涨**。
 *   - 任何一页的未压缩字节 > 基线 → 退出码 1
 *   - 全站合计（逐页相加）> 基线 → 退出码 1
 *   - 页面消失 不算失败（预算变小了），但会提示
 *   - 出现新页面 不算「改坏」，但它的字节会进合计；合计仍须在基线内
 *
 * 基线是 origin/main 那一次真实构建的实测值（见 BASELINE，来源 ../budget/README.md），
 * 不是估算，也不是从别处抄来的分数。要抬预算必须显式改这里，并说明理由。
 *
 * gzip 字节只展示、不设闸：它是同一份内容的另一种压缩结果，跟着原文走，
 * 单独设阈值只会制造无意义的红。真正的闸在未压缩字节上。
 *
 * 用法：
 *   node tools/budget/check.mjs              # CI / 本地
 *   node tools/budget/check.mjs --update     # 打印可粘贴的新基线块（不会自动写入）
 */

import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* ---------------- 基线：origin/main @ 5a84dda1 实测（2026-12-11） ---------------- */
const BASELINE = {
  builtFrom: '5a84dda1',
  measuredAt: '2026-12-11',
  tool: 'tools/budget/measure.mjs',
  /* raw = 页面未压缩字节合计（HTML 本体 + 去重后的静态引用） */
  pages: {
    '404.html': { raw: 8726, gz: 4009 },
    'about.html': { raw: 31354, gz: 12442 },
    'drill.html': { raw: 997842, gz: 263451 },
    'exam.html': { raw: 1046020, gz: 280988 },
    'history.html': { raw: 749203, gz: 183182 },
    'index.html': { raw: 5803, gz: 2869 },
    'jiangyi.html': { raw: 969601, gz: 242054 },
    'licenses.html': { raw: 31648, gz: 12171 },
    'offline.html': { raw: 27168, gz: 10943 },
    'privacy.html': { raw: 50800, gz: 19035 },
    'recover.html': { raw: 76627, gz: 27269 },
    'reset.html': { raw: 7130, gz: 3443 },
    'terms.html': { raw: 37383, gz: 15116 },
    'wrong.html': { raw: 994342, gz: 265193 },
  },
  total: { raw: 5033647, gz: 1342165 },
  unique: { files: 56, raw: 1754266, gz: 516995 },
};
/* ------------------------------------------------------------------------------- */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const MEASURE = resolve(dirname(fileURLToPath(import.meta.url)), 'measure.mjs');
const SITE = (() => { const i = args.indexOf('--site'); return i >= 0 ? args[i + 1] : '_site'; })();

let data;
try {
  data = JSON.parse(execFileSync(process.execPath, [MEASURE, '--json', '--site', SITE], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  }));
} catch (e) {
  console.error('度量失败：' + (e.stderr || e.message).toString().trim());
  process.exit(2);
}

if (args.includes('--update')) {
  const pad = (p) => `    '${p.page}':`.padEnd(22) + `{ raw: ${String(p.raw).padStart(8)}, gz: ${String(p.gz).padStart(7)} }` + ',';
  const block = [
    'const BASELINE = {',
    `  builtFrom: '${data.commit}',`,
    `  measuredAt: '${new Date().toISOString().slice(0, 10)}',`,
    "  tool: 'tools/budget/measure.mjs',",
    '  pages: {',
    ...data.pages.map(pad),
    '  },',
    `  total: { raw: ${data.total.raw}, gz: ${data.total.gz} },`,
    `  unique: { files: ${data.unique.files}, raw: ${data.unique.raw}, gz: ${data.unique.gz} },`,
    '};',
  ].join('\n');
  /* 只在需要抬基线时手动粘贴；脚本自己不写文件，避免「顺手 --update」把闸悄悄抬掉 */
  console.log(block);
  process.exit(0);
}

const KB = (n) => (n / 1024).toFixed(1);
const signed = (n) => (n === 0 ? '±0' : (n > 0 ? '+' : '') + n + 'B');
const lines = [];
const fail = [];
const warn = [];
let measuredTotal = 0;

const seen = new Set();
for (const p of data.pages) {
  seen.add(p.page);
  measuredTotal += p.raw;
  if (p.missing && p.missing.length) {
    warn.push(`${p.page} 引用了不存在的文件：${p.missing.join(', ')}（预算被少算，先修引用）`);
  }
  const base = BASELINE.pages[p.page];
  if (!base) {
    warn.push(`新页面 ${p.page}：${KB(p.raw)} KB（无基线，计入合计）`);
    continue;
  }
  const d = p.raw - base.raw;
  const dgz = p.gz - base.gz;
  const mark = d > 0 ? 'FAIL' : d < 0 ? 'DOWN' : 'OK';
  if (d > 0) fail.push(`${p.page} 超出 ${d} 字节（+${KB(d)} KB）`);
  lines.push(`  ${mark.padEnd(5)}${p.page.padEnd(14)}`
    + `${KB(p.raw).padStart(9)} KB  ${signed(d).padStart(9)}  `
    + `${KB(p.gz).padStart(7)} KB  ${signed(dgz).padStart(9)}`);
}
for (const name of Object.keys(BASELINE.pages)) {
  if (!seen.has(name)) warn.push(`基线里的 ${name} 不在本次构建里（页面被删或改名）`);
}

const totalDelta = measuredTotal - BASELINE.total.raw;
if (totalDelta > 0) fail.push(`全站合计超出 ${totalDelta} 字节（+${KB(totalDelta)} KB）`);

console.log(`\n每页字节棘轮 · 基线 ${BASELINE.builtFrom}（${BASELINE.measuredAt} 实测）· 当前构建 ${data.commit}`);
console.log('       ' + '页面'.padEnd(12) + '未压缩'.padStart(11) + '   Δ'.padEnd(11)
  + 'gzip'.padStart(9) + '   Δ');
for (const l of lines) console.log(l);
console.log(`\n  合计 ${KB(measuredTotal)} KB / 基线 ${KB(BASELINE.total.raw)} KB`
  + `  ${totalDelta === 0 ? '±0' : (totalDelta > 0 ? '+' : '') + totalDelta + ' B'}`
  + `   gzip ${KB(data.total.gz)} KB / 基线 ${KB(BASELINE.total.gz)} KB`);
console.log(`  去重总量 ${data.unique.files} 个文件 ${KB(data.unique.raw)} KB（基线 ${BASELINE.unique.files} 个 / ${KB(BASELINE.unique.raw)} KB）`);
console.log('  未测量：LCP / INP / CLS = N/A（不做浏览器 lab 测量，不拿外部分数顶替）');

for (const w of warn) console.log('  ! ' + w);
if (fail.length) {
  console.log('\nFAIL 体积棘轮：只许降不许涨');
  for (const f of fail) console.log('  × ' + f);
  console.log('\n要抬预算就改 tools/budget/check.mjs 的 BASELINE 并在 PR 里写清为什么。'
    + '\n（node tools/budget/check.mjs --update 只打印新块，不会自动写文件。）\n');
  process.exit(1);
}
console.log('\nPASS 体积棘轮：没有页面涨，合计未超基线\n');
process.exit(0);