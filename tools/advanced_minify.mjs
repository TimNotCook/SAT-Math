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

let terser;
let csso;
try {
  terser = await import('terser');
  csso = await import('csso');
} catch (e) {
  console.log('SKIP 进阶压缩：未安装 terser/csso（npm install --no-save terser@5.36.0 csso@5.0.5）');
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

function jsFilesIn(dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...jsFilesIn(p));
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(p);
  }
  return out;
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
      compress: { passes: 2, drop_debugger: true },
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
    const out = csso.minify(src, { restructure: true });
    if (out.css && out.css.length < old) {
      writeFileSync(cssFile, out.css);
      before += old;
      after += bytes(cssFile);
    }
  } catch (e) {
    failed++;
    console.warn('WARN 跳过 CSS 压缩：' + e.message);
  }
}

/* HTML 里还藏着两类可无损省下的字节：
   1) 页面内联 <style>（已压缩过但还留空白）；
   2) 标签之间的缩进换行。
   只处理标签外文本，<script>/<style>/<pre>/<textarea> 原样保护；
   同一空白只折成一个空格，不改变正常排版里的词间距。
   CSP 的 sha256 在 build_site.py 后一步才计算，脚本正文不受影响。 */
let htmlBefore = 0;
let htmlAfter = 0;
let htmlFiles = 0;
const protectedTag = /<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi;
for (const name of readdirSync(root)) {
  if (!name.endsWith('.html')) continue;
  const file = join(root, name);
  if (!statSync(file).isFile()) continue;
  const src = readFileSync(file, 'utf8');
  let out = src;
  // 先压内联样式；样式表没有 CSP 哈希，折叠空白不会动脚本白名单。
  out = out.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (m, attrs, css) => {
    try {
      const min = csso.minify(css, { restructure: true }).css;
      return min && min.length < css.length ? '<style' + attrs + '>' + min + '</style>' : m;
    } catch (e) {
      failed++;
      return m;
    }
  });
  const slots = [];
  out = out.replace(protectedTag, (m) => '\u0000' + (slots.push(m) - 1) + '\u0000');
  out = out.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
  out = out.replace(/>\s+</g, '> <').replace(/^\s+|\s+$/g, '');
  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
  if (out.length < src.length) {
    writeFileSync(file, out);
    htmlBefore += Buffer.byteLength(src);
    htmlAfter += Buffer.byteLength(out);
    htmlFiles++;
  }
}
const saved = before - after;
console.log(
  `进阶压缩：${jsFiles.length} 个 JS + styles.css，${(before / 1024).toFixed(1)} KB → ` +
  `${(after / 1024).toFixed(1)} KB（省 ${(saved / 1024).toFixed(1)} KB）` +
  (failed ? `，失败 ${failed} 个` : '')
);
if (htmlFiles) {
  console.log(`HTML 压缩：${htmlFiles} 页，${(htmlBefore / 1024).toFixed(1)} KB → ` +
    `${(htmlAfter / 1024).toFixed(1)} KB（省 ${((htmlBefore - htmlAfter) / 1024).toFixed(1)} KB）`);
}
