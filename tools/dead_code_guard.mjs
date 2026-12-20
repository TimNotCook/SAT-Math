#!/usr/bin/env node
/* 死代码守卫 —— 把「有没有废代码」从口头争论变成构建期可复现的红/绿。
 *
 * 背景（2026-12-20 全量审计的结论，写在这里免得下次再从零查一遍）：
 *   · 根目录 41 个 .js 全部有引用（sw.js 由 SW 自我注册、bank-fallback.js 由
 *     bank-loader.js 用字符串动态加载），没有孤立脚本；
 *   · 1614 个函数/具名 IIFE/window 挂载跨文件引用计数，零引用 6 个全是误报
 *     （window 挂载 / 自执行 IIFE / 运行时调试字段）；
 *   · CSS 里 640 个 .class / #id token 与全站源码交叉比对，零引用只有颜色值误判；
 *   · 1307 道题里 62 道 retired/mergedInto 已在 build_site.py 打包时剔除，不进发布体积。
 *   也就是说：死文件、死函数、死选择器基本不存在。真正「看起来废」的是
 *   styles.css 里 4100+ 条 !important —— 但那是**承重墙**：JS 会往元素上写内联样式，
 *   去掉 !important 会让内联值反压，实测（同页同视口 computed style 对比）
 *   去掉约 530 条就出现导航底线消失、exam 页 html 背景由深变白、整页高度差 1px。
 *   所以这里只锁「真正可证明的死物」，不碰 !important（那条线由 style_guard 只降不升看着）。
 *
 * 本脚本严格守三件事，任何一条破例都直接红：
 *   1. CSS 自定义属性只许定义+使用成对出现。定义了没人 var() → 红（就是纯死代码）。
 *   2. 根目录每个 .js 必须被某个页面、SW 预缓存清单或动态加载字符串引用 → 否则红
 *      （孤立脚本 = 最典型的废代码，也是最容易悄悄长出来的）。
 *   3. 发布产物里每个脚本也必须被引用（抓「只有 _site 里才多出来的孤儿文件」）。
 * 另外做两项体检、只报不拦（口径新、误报边界还在摸）：
 *   W1 HTML 里写了 class，但样式表（含内联 <style>）和 JS 都不认识；
 *   W2 同一 media + 同一选择器 + 完全相同的声明体重复出现（纯冗余）。
 *
 * 用法：node tools/dead_code_guard.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asJson = process.argv.includes('--json');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const walk = (dir, out = []) => {
  if (!exists(dir)) return out;
  for (const name of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, name.name);
    if (name.isDirectory()) {
      if (name.name === 'node_modules' || name.name === '_site') continue;
      walk(rel, out);
    } else out.push(rel);
  }
  return out;
};

const errors = [];
const warns = [];

/* ---------- 语料 ---------- */
const htmlFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const rootJs = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js'));
const srcJs = [...walk('data'), ...walk('vendor'), ...walk('tools')].filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
const css = read('styles.css');
const inlineCss = htmlFiles.map((f) => (read(f).match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).map((b) => b.replace(/^<style[^>]*>|<\/style>$/g, '')).join('\n')).join('\n');
const htmlText = htmlFiles.map((f) => read(f)).join('\n');
const jsText = [...rootJs, ...srcJs].map((f) => read(f)).join('\n');
const everything = [css, inlineCss, htmlText, jsText].join('\n');

/* ---------- 1. 未使用的 CSS 自定义属性 ---------- */
const defined = [...strip(css).matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((m) => m[1]);
const uniqueVars = [...new Set(defined)];
const unusedVars = uniqueVars.filter((v) => {
  const re = new RegExp('var\\(\\s*' + v.replace(/[-]/g, '\\-') + '(?![\\w-])');
  return !re.test(everything);
});
for (const v of unusedVars) errors.push(`CSS 变量 ${v} 定义了但全站没人 var() 使用（纯死声明）`);

/* ---------- 2. 根目录 JS 是否被引用 ---------- */
const referenced = (file) => {
  // 页面 src、SW 预缓存清单、动态加载字符串（w('x.js') / TD_LOAD_APP('x.js') / chunkSrc('x')）都能命中
  if (everything.includes(file)) return true;
  const stem = file.replace(/\.js$/, '');
  return new RegExp("['\"]" + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "['\"]").test(everything);
};
const orphanJs = rootJs.filter((f) => f !== 'sw.js' && !referenced(f));
for (const f of orphanJs) errors.push(`根目录 ${f} 没有被任何页面 / SW / 动态加载字符串引用（孤立脚本）`);

/* ---------- 3. 发布产物里的孤儿脚本 ---------- */
let siteOrphans = [];
if (exists('_site')) {
  const siteJs = fs.readdirSync(path.join(ROOT, '_site')).filter((f) => f.endsWith('.js'));
  const siteText = siteJs.map((f) => read('_site/' + f)).join('\n') + read('_site/offline-manifest.json');
  const siteHtml = fs.readdirSync(path.join(ROOT, '_site')).filter((f) => f.endsWith('.html')).map((f) => read('_site/' + f)).join('\n');
  const siteAll = siteText + siteHtml;
  siteOrphans = siteJs.filter((f) => f !== 'sw.js' && !siteAll.includes(f));
  for (const f of siteOrphans) errors.push(`发布产物 _site/${f} 没有被任何页面或清单引用（孤儿文件）`);
}

/* ---------- W1. HTML 里没人认识的 class ---------- */
const cssTokens = new Set([...strip(css + '\n' + inlineCss).matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const htmlClasses = new Set();
for (const f of htmlFiles) {
  for (const m of read(f).matchAll(/class="([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) if (c && !c.includes('{{')) htmlClasses.add(c);
  }
}
const unknownClasses = [...htmlClasses].filter((c) => !cssTokens.has(c) && !jsText.includes(c));
for (const c of unknownClasses) warns.push(`HTML 用了 class="${c}"，样式表与 JS 都没提到它（可能是没用的标记）`);

/* ---------- W2. 完全重复的规则块 ---------- */
function blocks(text) {
  const out = [];
  let i = 0;
  const n = text.length;
  const ctx = [];
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const j = text.indexOf('*/', i + 2);
      i = j < 0 ? n : j + 2;
      continue;
    }
    if (c === '{') {
      let j = i - 1;
      while (j >= 0 && !'};'.includes(text[j])) j--;
      const head = text.slice(j + 1, i).trim();
      if (head.startsWith('@')) { ctx.push(head); i++; continue; }
      const k = text.indexOf('}', i);
      out.push({ media: ctx.join(' & '), sel: head.replace(/\s+/g, ' '), body: text.slice(i + 1, k) });
      i = k + 1;
      continue;
    }
    if (c === '}') { if (ctx.length) ctx.pop(); }
    i++;
  }
  return out;
}
const seen = new Map();
for (const b of blocks(strip(css))) {
  const key = b.media + '||' + b.sel + '||' + b.body.split(';').map((s) => s.trim()).filter(Boolean).sort().join(';');
  seen.set(key, (seen.get(key) || 0) + 1);
}
const dupBlocks = [...seen.values()].filter((n) => n > 1).length;
if (dupBlocks) warns.push(`${dupBlocks} 组规则块「同媒体+同选择器+同声明」完全重复（纯冗余，可删）`);

/* ---------- 汇总 ---------- */
const importantTotal = (css.match(/!important/g) || []).length;
const report = {
  ok: errors.length === 0,
  errors,
  warns,
  stats: {
    cssVars: uniqueVars.length,
    unusedCssVars: unusedVars.length,
    rootJs: rootJs.length,
    orphanJs: orphanJs.length,
    siteOrphanJs: siteOrphans.length,
    htmlClasses: htmlClasses.size,
    unknownClasses: unknownClasses.length,
    duplicateRuleBlocks: dupBlocks,
    importantTotal,
  },
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`死代码体检：CSS 变量 ${report.stats.cssVars} 个（未使用 ${report.stats.unusedCssVars}）/ 根目录脚本 ${report.stats.rootJs} 个（孤立 ${report.stats.orphanJs}）/ 发布产物孤儿 ${report.stats.siteOrphanJs}`);
  for (const w of warns) console.log('  WARN ' + w);
  for (const e of errors) console.log('  FAIL ' + e);
  console.log(report.ok ? 'PASS 没有可证明的死代码（孤立脚本、未使用变量、产物孤儿全为 0）' : 'FAIL 发现死代码，见上');
}

process.exit(report.ok ? 0 : 1);
