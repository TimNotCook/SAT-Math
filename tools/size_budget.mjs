#!/usr/bin/env node
/* tools/size_budget.mjs — 发布产物体积闸门
 *
 * 用户要求「无质量损失时体积只减不增」。光靠人肉看 du -sh 守不住：
 * 一次顺手 import、一张没压的图，下次谁也不会发现。这里把上次实测值
 * 固化成基线（tools/size-baseline.json），构建完自动对比。
 *
 * 判定口径：
 *   - 分类原始字节（js / css / html / 图片 / 字体 / 其它）与总量
 *   - 分类 gzip 传输字节与总量
 *   - 同类涨幅超过容差即 FAIL（容差为正当内容增长留口子）
 *
 * 用法：
 *   node tools/size_budget.mjs --site _site            # CI / 本地校验
 *   node tools/size_budget.mjs --site _site --update   # 有意增长后重设基线
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SITE = argVal('--site', '_site');
const UPDATE = args.includes('--update');
/* 基线路径可覆盖：单测要在临时目录里造一套产物跑真逻辑，
   不能把仓库里那份基线改掉。 */
const BASELINE_FILE = argVal('--baseline', join(ROOT, 'tools/size-baseline.json'));

const CAT = (ext) => {
  if (/^\.(js|mjs)$/.test(ext)) return 'js';
  if (ext === '.css') return 'css';
  if (ext === '.html') return 'html';
  if (/^\.(png|jpe?g|webp|gif|svg|ico)$/.test(ext)) return 'image';
  if (/^\.(woff2?|ttf|otf)$/.test(ext)) return 'font';
  return 'other';
};

/* 容差：正常内容增长（加一道题、补一段文案）不该报红，结构性膨胀才该。 */
const TOLERANCE = { total: 0.01, js: 0.01, css: 0.005, html: 0.02, image: 0.02, font: 0.02, other: 0.05 };

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push({ path: p, size: st.size });
  }
  return out;
}

if (!statSync(SITE, { throwIfNoEntry: false })) {
  console.error(`没有找到产物目录 ${SITE}：先跑 python3 tools/build_site.py`);
  process.exit(2);
}

const files = walk(SITE);
const sum = { total: { raw: 0, gz: 0, files: 0 }, js: { raw: 0, gz: 0, files: 0 }, css: { raw: 0, gz: 0, files: 0 },
  html: { raw: 0, gz: 0, files: 0 }, image: { raw: 0, gz: 0, files: 0 }, font: { raw: 0, gz: 0, files: 0 }, other: { raw: 0, gz: 0, files: 0 } };
for (const f of files) {
  const k = CAT(extname(f.path).toLowerCase());
  sum[k].raw += f.size; sum[k].files += 1;
  sum.total.raw += f.size; sum.total.files += 1;
  /* 只对文本类算 gzip；图片/字体已经压过，CDN 也不会再 gzip 它们。 */
  if (k === 'js' || k === 'css' || k === 'html' || k === 'other') {
    const gz = gzipSync(readFileSync(f.path), { level: 9 }).length;
    sum[k].gz += gz; sum.total.gz += gz;
  } else {
    sum[k].gz += f.size; sum.total.gz += f.size;
  }
}
const measured = {};
for (const [k, v] of Object.entries(sum)) measured[k] = { raw: v.raw, gz: v.gz, files: v.files };

const pct = (a, b) => (b === 0 ? 'N/A' : `${a >= b ? '+' : ''}${((a - b) / b * 100).toFixed(2)}%`);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

if (UPDATE || !statSync(BASELINE_FILE, { throwIfNoEntry: false })) {
  const payload = { note: '构建产物体积基线；有意增长请跑 node tools/size_budget.mjs --site _site --update 并在 PR 里说明原因', measuredAt: new Date().toISOString().slice(0, 10), budget: measured };
  writeFileSync(BASELINE_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`已写入基线 ${BASELINE_FILE}`);
  console.log(`总量 ${kb(measured.total.raw)} 原始 / ${kb(measured.total.gz)} gzip / ${measured.total.files} 个文件`);
  process.exit(0);
}

const base = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).budget;
const fails = [];
console.log('分类         原始(前 → 后)               gzip(前 → 后)');
for (const k of ['js', 'css', 'html', 'image', 'font', 'other', 'total']) {
  const b = base[k]; const m = measured[k];
  if (!b) continue;
  const tol = TOLERANCE[k] ?? 0.01;
  console.log(`${k.padEnd(8)} ${kb(b.raw).padStart(10)} → ${kb(m.raw).padStart(10)} ${pct(m.raw, b.raw).padStart(8)}   ${kb(b.gz).padStart(9)} → ${kb(m.gz).padStart(9)} ${pct(m.gz, b.gz).padStart(8)}`);
  if (b.raw > 0 && m.raw > b.raw * (1 + tol)) fails.push(`${k} 原始体积 ${kb(m.raw)} 超过基线 ${kb(b.raw)} 的 ${(tol * 100).toFixed(1)}% 容差`);
  if (b.gz > 0 && m.gz > b.gz * (1 + tol)) fails.push(`${k} gzip 体积 ${kb(m.gz)} 超过基线 ${kb(b.gz)} 的 ${(tol * 100).toFixed(1)}% 容差`);
}

if (fails.length) {
  console.error('\nFAIL 体积闸门：');
  for (const f of fails) console.error(' -', f);
  console.error('若增长来自正当功能/内容，用 --update 重设基线并在 PR 说明；否则先找出来源。');
  process.exit(1);
}
console.log('\nPASS 体积闸门：各分类均在容差内');
