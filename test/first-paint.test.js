'use strict';
/* 首屏 CLS 回归：模考与练习页必须在首帧占好侧栏宽度。
   2026-12-05 实测 1280 下 exam 曾 0.155、答题深链 0.158，根因是
   site-nav.js 运行时才加 has-rail，以及答题深链先留 216px 再切成 0。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ALL_PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

function read(f) {
  return fs.readFileSync(path.join(ROOT, f), 'utf8');
}

test('样式表先以 media=print 异步加载，再由 styles-loader 启用，noscript 兜底', () => {
  for (const f of ALL_PAGES) {
    const html = read(f);
    if (!html.includes('styles.css')) continue; // 404/离线页按设计内联样式
    assert.match(html, /<link rel="stylesheet" fetchpriority="high" href="styles\.css\?v=[^"]+" media="print" data-td-async-style>/,
      `${f} 的主样式不是高优先级异步加载，首屏可能被 CSS 优先级拖慢`);
    assert.match(html, /<script defer src="styles-loader\.js\?v=[^"]+"><\/script>/,
      `${f} 缺少 styles-loader，media=print 将永远不会切到 all`);
    assert.match(html, /<noscript><link rel="stylesheet" href="styles\.css\?v=[^"]+"><\/noscript>/,
      `${f} 缺少无 JS 时的同步样式兜底`);
  }
});

test('模考与练习页首帧静态占位侧栏，并恢复收起状态', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html']) {
    const html = read(f);
    assert.match(html, /<body[^>]*class="[^"]*\bhas-rail\b[^"]*"/, `${f} body 缺少 has-rail`);
    assert.match(
      html,
      /<body[^>]*>\s*<script>try\{if\(localStorage\.getItem\("tdsat_rail_collapsed"\)==="1"\)document\.body\.classList\.add\("rail-collapsed"\)\}catch\(e\)\{\}<\/script>/,
      `${f} 未在首帧恢复侧栏收起状态`
    );
  }
});

test('答题深链首帧不留侧栏宽度，避免 216→0 的整页横移', () => {
  const html = read('drill.html');
  const css = read('styles.css');
  const js = read('drill.js');
  assert.match(html, /deep-question/);
  assert.match(css, /body\.has-rail\.deep-question\{--rail-w:0px\}/);
  assert.match(js, /classList\.remove\('deep-question'\)/);
});
