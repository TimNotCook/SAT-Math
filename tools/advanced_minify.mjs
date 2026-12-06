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

const saved = before - after;
console.log(
  `进阶压缩：${jsFiles.length} 个 JS + styles.css，${(before / 1024).toFixed(1)} KB → ` +
  `${(after / 1024).toFixed(1)} KB（省 ${(saved / 1024).toFixed(1)} KB）` +
  (failed ? `，失败 ${failed} 个` : '')
);
