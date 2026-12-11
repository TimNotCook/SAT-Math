#!/usr/bin/env node
/* tools/budget/measure.mjs —— 每页体积预算的可复跑度量
 *
 * 只做一件事：把 _site 里每个页面的「首屏要下多少字节」量出来，可重复、可对照。
 * 不联网、不跑浏览器、不引第三方依赖；所有数字都直接来自构建产物的文件本身。
 *
 * 口径（与 README 一致，改动需同步）：
 *   1. 页面预算 = 页面 HTML 本体 + 该 HTML 直接静态引用的文件（去重）。
 *   2. 只统计文档里写死的引用：<script src>、<link rel=stylesheet>、<img src>。
 *      运行时才拉的（题库切片 data/bank/*、i18n-en.js、懒加载业务脚本）不计入页面
 *      静态预算，另在「运行时按需」一节单列，避免把两件事混成一个数。
 *   3. CSS 里 url() 引到的字体等资源算「间接引用」，单列，不计入页面预算主体。
 *   4. 未压缩字节 = 磁盘文件字节数；gzip 字节 = Node zlib gzip -9 后的字节数。
 *   5. 分级：
 *        critical   解析期就会下载执行的（普通 <script>、样式表）
 *        first-wave data-td-app 无 data-td-after / data-td-lazy，DOM 后立刻注入
 *        idle       data-td-after：浏览器空闲才注入（requestIdleCallback，2.5s 兜底）
 *        lazy-click data-td-lazy：点了才下载
 *        lazy-img   <img loading="lazy">
 *      首屏必需 = critical + first-wave；可延后 = idle + lazy-click + lazy-img。
 *
 * 用法：
 *   node tools/budget/measure.mjs                 # 人读表格
 *   node tools/budget/measure.mjs --json          # 机器读（check.mjs / 基线生成）
 *   node tools/budget/measure.mjs --site _site    # 指定产物目录
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const argVal = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const SITE = resolve(ROOT, argVal('--site', '_site'));
const AS_JSON = args.includes('--json');

if (!existsSync(SITE)) {
  console.error(`找不到构建产物：${SITE}\n先跑 python3 tools/build_site.py`);
  process.exit(2);
}

/* ---------- 文件字节（带缓存） ---------- */
const fileCache = new Map();
function fileInfo(rel) {
  if (fileCache.has(rel)) return fileCache.get(rel);
  const abs = join(SITE, rel);
  let info = null;
  if (existsSync(abs)) {
    const buf = readFileSync(abs);
    info = { raw: buf.length, gz: gzipSync(buf, { level: 9 }).length };
  }
  fileCache.set(rel, info);
  return info;
}

/* ---------- 极简 HTML 属性解析（不引依赖，够用且可测） ---------- */
function attrsOf(src) {
  const out = {};
  /* 布尔属性（data-td-app、data-td-lazy）没有 =""，必须一并收进来：
     只认 key="value" 会把「点了才下」误判成首屏，预算直接虚高。 */
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(src))) {
    const k = m[1].toLowerCase();
    if (k in out) continue;
    out[k] = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
  }
  return out;
}
function hasAttr(a, name) { return Object.prototype.hasOwnProperty.call(a, name); }

/* 把 href/src 归一成站点内相对路径；站外、data:、锚点一律返回 null（不计预算）。 */
function toSitePath(url) {
  if (!url) return null;
  const u = url.trim();
  if (!u || u.startsWith('#') || u.startsWith('data:') || u.startsWith('blob:')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return null;
  const clean = u.split('#')[0].split('?')[0];
  if (!clean) return null;
  const norm = posix.normalize(clean).replace(/^\.\//, '');
  if (norm.startsWith('..')) return null;
  return norm;
}

/* 一条引用的等级 */
const FIRST_SCREEN = new Set(['critical', 'first-wave']);

function scanPage(htmlFile, html) {
  const refs = new Map();      // rel -> level
  const prefetch = new Set();  // 预取文档，不进预算
  const tagRe = /<(script|link|img)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    const tag = m[1].toLowerCase();
    const a = attrsOf(m[2]);
    if (tag === 'script') {
      const p = toSitePath(a.src);
      if (!p) continue;
      let level;
      if ((a.type || '').toLowerCase().startsWith('text/plain')) {
        level = hasAttr(a, 'data-td-lazy') ? 'lazy-click'
          : hasAttr(a, 'data-td-after') ? 'idle'
            : 'first-wave';
      } else {
        level = 'critical';
      }
      /* 同一文件被两个标签引用（如样式表 preload + 正式引用）时保留更强的等级 */
      const prev = refs.get(p);
      refs.set(p, prev && FIRST_SCREEN.has(prev) ? prev : (prev === 'critical' ? prev : level));
    } else if (tag === 'link') {
      const rel = (a.rel || '').toLowerCase();
      const p = toSitePath(a.href);
      if (!p) continue;
      if (/\bstylesheet\b/.test(rel)) {
        const prev = refs.get(p);
        if (!prev) refs.set(p, 'critical');
      } else if (/\b(prefetch|preload|modulepreload)\b/.test(rel) && /\.html$/.test(p)) {
        prefetch.add(p);
      }
    } else if (tag === 'img') {
      const p = toSitePath(a.src);
      if (!p) continue;
      if (!refs.has(p)) refs.set(p, (a.loading || '').toLowerCase() === 'lazy' ? 'lazy-img' : 'critical');
    }
  }

  const files = [];
  let raw = 0, gz = 0, first = 0, defer = 0, missing = [];
  for (const [rel, level] of [...refs.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    const info = fileInfo(rel);
    if (!info) { missing.push(rel); continue; }
    files.push({ rel, level, raw: info.raw, gz: info.gz });
    raw += info.raw; gz += info.gz;
    if (FIRST_SCREEN.has(level)) first += info.raw; else defer += info.raw;
  }

  const selfBuf = readFileSync(join(SITE, htmlFile));
  const selfRaw = selfBuf.length, selfGz = gzipSync(selfBuf, { level: 9 }).length;
  files.push({ rel: htmlFile, level: 'html', raw: selfRaw, gz: selfGz });
  raw += selfRaw; gz += selfGz;

  files.sort((x, y) => y.raw - x.raw || x.rel.localeCompare(y.rel));
  return {
    page: htmlFile,
    refs: refs.size,
    filesCount: files.length,
    raw, gz, first, defer,
    html: { raw: selfRaw, gz: selfGz },
    top: files.slice(0, 5),
    files,
    missing,
    prefetch: [...prefetch].sort(),
  };
}

/* ---------- CSS 间接引用（字体等） ---------- */
function cssIndirect(cssRel) {
  const abs = join(SITE, cssRel);
  if (!existsSync(abs)) return [];
  const css = readFileSync(abs, 'utf8');
  const out = new Map();
  const re = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
  let m;
  while ((m = re.exec(css))) {
    const p = toSitePath(m[1]);
    if (!p) continue;
    const info = fileInfo(p);
    if (info) out.set(p, info);
  }
  return [...out.entries()].map(([rel, v]) => ({ rel, ...v })).sort((x, y) => y.raw - x.raw);
}

/* ---------- 运行时按需（不占页面静态预算，但用户迟早要下） ---------- */
function runtimeDir(rel) {
  const abs = join(SITE, rel);
  if (!existsSync(abs)) return { files: 0, raw: 0, gz: 0 };
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = join(d, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
  let raw = 0, gz = 0, files = 0;
  for (const f of walk(abs)) {
    const b = readFileSync(f);
    raw += b.length; gz += gzipSync(b, { level: 9 }).length; files++;
  }
  return { files, raw, gz };
}

/* ---------- 主流程 ---------- */
const pages = readdirSync(SITE).filter((f) => f.endsWith('.html')).sort();
const measured = pages.map((p) => scanPage(p, readFileSync(join(SITE, p), 'utf8')));

/* 全站去重总量：同一文件多页共享只算一次 */
const unique = new Map();
for (const pg of measured) for (const f of pg.files) if (!unique.has(f.rel)) unique.set(f.rel, f);
const uniqueRaw = [...unique.values()].reduce((s, f) => s + f.raw, 0);
const uniqueGz = [...unique.values()].reduce((s, f) => s + f.gz, 0);

const totalRaw = measured.reduce((s, p) => s + p.raw, 0);
const totalGz = measured.reduce((s, p) => s + p.gz, 0);

const bank = runtimeDir('data/bank');
const i18nEn = fileInfo('i18n-en.js');
const cssInd = cssIndirect('styles.css');

let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch { /* 没有 git 也能量，只是少一条溯源信息 */ }

const report = {
  site: SITE.replace(ROOT + '/', ''),
  commit,
  pages: measured.map((p) => ({
    page: p.page, refs: p.refs, files: p.filesCount,
    raw: p.raw, gz: p.gz, first: p.first, defer: p.defer,
    html: p.html, top: p.top, missing: p.missing,
  })),
  total: { raw: totalRaw, gz: totalGz },
  unique: { files: unique.size, raw: uniqueRaw, gz: uniqueGz },
  runtime: { bank, i18nEn: i18nEn || null },
  cssIndirect: cssInd,
};

if (AS_JSON) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  process.exit(0);
}

/* ---------- 人读表格 ---------- */
const KB = (n) => (n / 1024).toFixed(1);
const w = (s) => [...String(s)].reduce((n, ch) => n + (/[\u2e80-\uffff]/.test(ch) ? 2 : 1), 0);
const pad = (s, n) => String(s) + ' '.repeat(Math.max(0, n - w(s)));
const padL = (s, n) => ' '.repeat(Math.max(0, n - w(s))) + String(s);

console.log('');
console.log(`每页体积预算 · ${report.site} · 构建 ${commit}`);
console.log('');
console.log(pad('页面', 16) + padL('引用', 6) + padL('未压缩 KB', 12) + padL('gzip KB', 10)
  + padL('首屏 KB', 10) + padL('可延后 KB', 11) + padL('延后占比', 10));
console.log('-'.repeat(75));
for (const p of measured) {
  const share = p.raw ? ((p.defer / p.raw) * 100).toFixed(1) + '%' : '—';
  console.log(pad(p.page, 16) + padL(p.refs, 6) + padL(KB(p.raw), 12) + padL(KB(p.gz), 10)
    + padL(KB(p.first), 10) + padL(KB(p.defer), 11) + padL(share, 10));
  if (p.missing.length) console.log(`   ! 引用缺失：${p.missing.join(', ')}`);
}
console.log('-'.repeat(75));
console.log(pad('合计（逐页相加）', 16) + padL('', 6) + padL(KB(totalRaw), 12) + padL(KB(totalGz), 10));
console.log(pad('全站去重总量', 16) + padL(unique.size, 6) + padL(KB(uniqueRaw), 12) + padL(KB(uniqueGz), 10));

console.log('\n最重的 5 个文件（每页）');
for (const p of measured) {
  console.log(`\n  ${p.page}  —— 共 ${p.filesCount} 个文件（含文档本体），首屏 ${KB(p.first)} KB / 可延后 ${KB(p.defer)} KB`);
  if (!p.filesCount) { console.log('    （无静态引用）'); continue; }
  for (const f of p.top) {
    const tag = f.level === 'html' ? '文档本体'
      : FIRST_SCREEN.has(f.level) ? '首屏'
        : f.level === 'idle' ? 'idle 延后'
          : f.level === 'lazy-click' ? '点击才下' : '懒加载图';
    console.log(`    ${pad(f.rel, 34)} ${padL(KB(f.raw), 9)} KB  ${padL(KB(f.gz), 8)} KB gzip   ${tag}`);
  }
}

console.log('\n拆分建议（按实测数据，不做推测）');
const shared = new Map();
for (const pg of measured) for (const f of pg.files) {
  if (f.level === 'html') continue;
  const e = shared.get(f.rel) || { raw: f.raw, gz: f.gz, pages: 0, level: f.level };
  e.pages++; shared.set(f.rel, e);
}
const sharedTop = [...shared.entries()].sort((a, b) => b[1].raw - a[1].raw).slice(0, 6);
for (const [rel, e] of sharedTop) {
  console.log(`  · ${pad(rel, 30)} ${padL(KB(e.raw), 8)} KB（gzip ${KB(e.gz)} KB）  被 ${e.pages} 页静态引用  [${e.level}]`);
}
const deferrable = [...shared.entries()].filter(([, e]) => !FIRST_SCREEN.has(e.level) && e.level !== 'html')
  .sort((a, b) => b[1].raw - a[1].raw).slice(0, 6);
if (deferrable.length) {
  console.log('  已移出首屏的：');
  for (const [rel, e] of deferrable) {
    console.log(`    · ${pad(rel, 30)} ${padL(KB(e.raw), 8)} KB  ${e.level}  影响 ${e.pages} 页`);
  }
}
const heavyFirst = [...shared.entries()].filter(([, e]) => FIRST_SCREEN.has(e.level))
  .sort((a, b) => b[1].raw - a[1].raw).slice(0, 5);
console.log('  仍在首屏、体积最大的（若要降首屏预算，从这里下手）：');
for (const [rel, e] of heavyFirst) {
  console.log(`    · ${pad(rel, 30)} ${padL(KB(e.raw), 8)} KB  ${e.pages} 页`);
}

console.log('\n运行时按需（不计入页面静态预算，用户迟早要下）');
console.log(`  · 题库切片 data/bank/  ${bank.files} 个文件  ${KB(bank.raw)} KB / gzip ${KB(bank.gz)} KB`);
if (i18nEn) console.log(`  · i18n-en.js（仅英文界面）  ${KB(i18nEn.raw)} KB / gzip ${KB(i18nEn.gz)} KB`);
if (cssInd.length) {
  console.log('  · CSS 间接引用：' + cssInd.map((f) => `${f.rel} ${KB(f.raw)} KB`).join('，'));
}

console.log('\n未测量项：LCP / INP / CLS = N/A（本工具只量传输字节，不做浏览器 lab 测量，也不拿外部分数顶替）');
console.log('');