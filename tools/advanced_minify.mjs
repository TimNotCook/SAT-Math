#!/usr/bin/env node
/* 发布件进阶压缩：在 build_site.py 的 rjsmin/rcssmin 之后，用 terser/csso
 * 对运行时 JS、data 分片与 styles.css 再做一遍语义级压缩。
 *
 * 只是构建期工具：源文件保持可读，发布件才变。依赖缺失时安静跳过，
 * build_site.py 仍能产出可运行的基础压缩版本；任何单文件压缩失败也只跳过
 * 该文件，绝不让构建失败或写坏产物。
 *
 * 用法：node tools/advanced_minify.mjs _site
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pruneDeadCss } from './css_dead_decl.mjs';
import { repairCssVars, assertCssVars } from './lib/css_fix.mjs';

let terser;
let csso;
try {
  terser = await import('terser');
  csso = await import('csso');
} catch (e) {
  console.log('SKIP 进阶压缩：未安装 terser/csso（npm install --no-save terser@5.51.4 csso@5.0.5）');
  process.exit(0);
}

const root = resolve(process.argv[2] || '_site');
if (!statSync(root).isDirectory()) {
  console.error('不是目录：' + root);
  process.exit(1);
}

let before = 0;
let after = 0;
let failed = 0;

function bytes(p) { return statSync(p).size; }

/* csso 的 restructure 会把 `var(--sp2) 0` 压成 `var(--sp2)0`、把 calc 里的
   `var(--x) * -1` 压成 `var(--x)*-1`；Safari/严格解析器会因此丢掉整条声明。
   修正在 tools/lib/css_fix.mjs，这里只调用。 */

function jsFilesIn(dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...jsFilesIn(p));
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(p);
  }
  return out;
}

function htmlFilesIn(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.html'))
    .map((name) => join(dir, name))
    .filter((p) => statSync(p).isFile());
}

/* 页面里的内联 style/script 是首屏兜底，体积不大但每页都带一份。
   build_site 的 rcssmin/rjsmin 只做基础压缩；这里再用 csso/terser 收一遍。
   内联脚本不 mangle：它们和页面里的全局函数/变量互相引用，改名风险大于收益。
   只处理没有 src 的脚本，跳过 JSON-LD、text/plain 模板和 module。 */
async function minifyInlineHtml(file) {
  const src = readFileSync(file, 'utf8');
  const old = bytes(file);
  let out = src;
  out = out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (all, open, body, close) => {
    try {
      /* forceMediaMerge 合并条件相同的 @media，减少重复条件。它可能调整相邻
         规则顺序，发布前用明暗×桌面/移动截图逐像素 + verify_all 锁住层叠结果。 */
      const css = csso.minify(body, { restructure: true, forceMediaMerge: true }).css;
      const fixed = repairCssVars(css);
      assertCssVars(fixed, file);
      return fixed && fixed.length < body.length ? open + fixed + close : all;
    } catch (e) { return all; }
  });

  const scripts = [];
  out.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (all) => {
    scripts.push(all);
    return all;
  });
  const parts = [];
  let pos = 0;
  for (const all of scripts) {
    const at = out.indexOf(all, pos);
    if (at < 0) continue;
    parts.push(out.slice(pos, at));
    const m = all.match(/^<script\b([^>]*)>([\s\S]*?)<\/script>$/i);
    if (!m) { parts.push(all); pos = at + all.length; continue; }
    const open = '<script' + m[1] + '>';
    const close = '</script>';
    const body = m[2];
    let next = all;
    if (!/\bsrc\s*=/i.test(open)) {
      const type = (open.match(/\btype\s*=\s*["']([^"']+)/i) || [])[1] || '';
      const skip = type && !/^(?:text|application)\/(?:javascript|ecmascript)$|^module$/i.test(type);
      if (!skip && body.trim()) {
        try {
          const res = await terser.minify(body, {
            compress: { passes: 1, drop_debugger: true },
            mangle: false,
            format: { comments: false, ascii_only: false },
          });
          if (res.code && res.code.length < body.length) next = open + res.code + close;
        } catch (e) { /* 单段失败就保留原文 */ }
      }
    }
    parts.push(next);
    pos = at + all.length;
  }
  parts.push(out.slice(pos));
  out = parts.join('');
  if (out.length < old) writeFileSync(file, out);
  return old - bytes(file);
}

const jsFiles = [
  ...readdirSync(root)
    .filter((name) => name.endsWith('.js'))
    .map((name) => join(root, name)),
  ...jsFilesIn(join(root, 'data')),
].filter((p) => statSync(p).isFile());

for (const file of jsFiles) {
  const src = readFileSync(file, 'utf8');
  const old = bytes(file);
  try {
    const out = await terser.minify(src, {
      compress: {
        passes: 3,
        drop_debugger: true,
        /* 生产包不保留调试日志；console.error 仍保留，线上故障还能有迹可循。 */
        pure_funcs: ['console.log', 'console.info', 'console.debug', 'console.warn'],
      },
      mangle: true,
      format: { comments: false, ascii_only: false },
    });
    if (!out.code || out.code.length >= old) continue;
    writeFileSync(file, out.code);
    before += old;
    after += bytes(file);
  } catch (e) {
    failed++;
    console.warn('WARN 跳过 JS 压缩 ' + file + '：' + e.message);
  }
}

const cssFile = join(root, 'styles.css');
if (statSync(cssFile).isFile()) {
  const src = readFileSync(cssFile, 'utf8');
  const old = bytes(cssFile);
  try {
    const out = csso.minify(src, { restructure: true, forceMediaMerge: true });
    if (out.css && out.css.length < old) {
      const fixed = repairCssVars(out.css);
      assertCssVars(fixed, 'styles.css');
      const pruned = pruneDeadCss(fixed);
      writeFileSync(cssFile, pruned.length < fixed.length ? pruned : fixed);
      before += old;
      after += bytes(cssFile);
    }
  } catch (e) {
    failed++;
    console.warn('WARN 跳过 CSS 压缩：' + e.message);
  }
}

const htmlFiles = htmlFilesIn(root);
let htmlSaved = 0;
for (const file of htmlFiles) {
  const old = bytes(file);
  try {
    const saved = await minifyInlineHtml(file);
    if (saved > 0) {
      before += old;
      after += old - saved;
      htmlSaved += saved;
    }
  } catch (e) {
    failed++;
    console.warn('WARN 跳过 HTML 内联压缩 ' + file + '：' + e.message);
  }
}

const saved = before - after;
console.log(
  `进阶压缩：${jsFiles.length} 个 JS + styles.css + ${htmlFiles.length} 个 HTML 内联块，` +
  `${(before / 1024).toFixed(1)} KB → ${(after / 1024).toFixed(1)} KB（省 ${(saved / 1024).toFixed(1)} KB；` +
  `其中 HTML 内联 ${(htmlSaved / 1024).toFixed(1)} KB）` +
  (failed ? `，失败 ${failed} 个` : '')
);
