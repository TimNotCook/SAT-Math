#!/usr/bin/env node
/* 站点守卫：把「白屏 / 点不开 / 假离线」变成构建期硬红。
 *
 * 样式守卫管的是样式互相压制；这个管的是页面还能不能正常打开：
 * 1. 标签配对：<script>/<style>/<noscript> 开闭必须成对。
 *    历史事故：用正则删 <link> 时按旧偏移切串，切出 </noscriiipt>、</styipt>，
 *    整页白屏——症状和「iPad 加载不出来」一模一样。
 * 2. 每页必须有 viewport meta、必须有且只有一个 styles.css 入口链接。
 * 3. 离线完整性：页面引用的每个本地 js/css/json/字体/图片都必须进
 *    offline-manifest.json。漏一个，断网时那个页面就是白屏，但线上看起来正常。
 *
 * 用法：node tools/site_guard.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const notes = [];

const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
const manifest = new Set(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'offline-manifest.json'), 'utf8')).map((p) =>
    String(p).replace(/^\.\//, '')
  )
);

/* 允许不带骨架/不带样式的页面：都是纯文案或救援页，不承载业务。 */
const PLAIN = new Set(['index.html', 'offline.html', 'recover.html', 'reset.html', '404.html', 'privacy.html', 'terms.html', 'about.html', 'licenses.html']);

const PAIRED = ['script', 'style', 'noscript'];

for (const page of pages) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');

  for (const tag of PAIRED) {
    const open = (html.match(new RegExp(`<${tag}\\b`, 'g')) || []).length;
    const close = (html.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    if (open !== close) errors.push(`${page}: <${tag}> 开 ${open} 个 / 闭 ${close} 个，标签没配对`);
  }

  if (!/name=["']viewport["']/.test(html)) errors.push(`${page}: 缺 viewport meta`);

  const cssLinks = (html.match(/<link[^>]+rel=["']stylesheet["'][^>]*>/g) || []).filter(
    (t) => !/styles\.css/.test(t)
  );
  if (cssLinks.length) errors.push(`${page}: 除 styles.css 外还有 ${cssLinks.length} 个样式表链接`);

  if (!PLAIN.has(page)) {
    if (!/styles\.css\?v=/.test(html)) errors.push(`${page}: 没有引用 styles.css`);
    if (!/boot-skeleton\.js/.test(html)) errors.push(`${page}: 缺首屏骨架（弱网/冷缓存时会白屏）`);
  }

  for (const m of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const raw = m[1];
    if (/^(https?:|data:|blob:|mailto:|#)/.test(raw)) continue;
    const file = raw.split('?')[0].split('#')[0].replace(/^\.\//, '');
    if (!/\.(js|css|json|woff2?|png|svg|webmanifest)$/.test(file)) continue;
    if (file === 'version.json') continue;
    if (!manifest.has(file)) errors.push(`${page}: ${file} 不在离线清单里（断网时这一页会白）`);
  }
}

if (!pages.length) errors.push('仓库根目录没有找到任何 .html');

if (errors.length) {
  for (const e of errors) console.error('  红 ' + e);
  console.error(`\n站点守卫：${errors.length} 处不合格（${pages.length} 页）`);
  process.exit(1);
}

console.log(`站点守卫：${pages.length} 页 / 标签配对、viewport、单一样式入口、离线清单全覆盖 ${notes.join('')} PASS`);
