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

/* 数字字体（Space Grotesk）的预加载：承载业务/自定义样式的页面必须有，且 href 必须与 @font-face 的 src 逐字一致。
   少了它，首屏计时器/题号先以回退字体出现再闪换；URL 不一致则预加载白下一份（缓存键含查询串）。
   纯文案法务页不引用该字体，不能为了通过门禁白下 14KB；一旦页面自己用了字体，仍按下面的 href 校验。 */
const FONT_SRC = (() => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const m = css.match(/@font-face\{[^}]*SpaceGrotesk-VF\.woff2\?v=[0-9a-zA-Z]+"\)[^}]*\}/);
  if (!m) { errors.push('styles.css 里找不到 Space Grotesk 的 @font-face'); return ''; }
  return m[0].match(/url\("([^"]+)"\)/)[1];
})();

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

  const fontPre = html.match(/<link rel="preload" as="font"[^>]*SpaceGrotesk-VF\.woff2[^>]*>/);
  if (!fontPre) {
    /* 法务页只在正文里提到字体名，不算使用；真的写了 font-family 才要求预加载。 */
    const usesFont = /font-family:[^;{}]*Space\s*Grotesk/i.test(html);
    if (!PLAIN.has(page) || usesFont) errors.push(`${page}: 没预加载数字字体`);
  } else {
    if (page === 'index.html') errors.push(`${page}: 跳转页不要预加载数字字体`);
    if (!/type="font\/woff2"/.test(fontPre[0])) errors.push(`${page}: 字体 preload 缺 type`);
    if (!/crossorigin/.test(fontPre[0])) errors.push(`${page}: 字体 preload 缺 crossorigin（会重复下载）`);
    const href = (fontPre[0].match(/href="([^"]+)"/) || [])[1];
    if (FONT_SRC && href !== FONT_SRC) errors.push(`${page}: 字体 preload ${href} 与 @font-face ${FONT_SRC} 不一致`);
  }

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
