'use strict';
/* 错题回顾页 · 洋葱学园风错题本皮肤（2026-12-16）
   用户反馈「整个错题查看页都很丑」，要求模仿洋葱学园错题本：
   蓝紫渐变底、白色大圆角卡片、胶囊筛选与标签、亮黄「查看本题」按钮。
   同时左上要让用户一眼看到「共几道错题 · 几道待订正」，每张卡要能分清
   题号 / 错因标签 / 来源日期 / 正确答案。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'wrong-page.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');

/* 行为断言：抽出 wrong-page.js 里真正的副标题统计片段，在沙箱里跑中/英/空三组数据。 */
function runHeroSub(all, en) {
  const src = h.readText(ROOT, 'wrong-page.js');
  const start = src.indexOf('var pendingN=all.filter');
  assert.ok(start > -1, '找不到页头副标题统计代码');
  const endLine = src.indexOf('\n', src.indexOf('heroSub.textContent=', start));
  const snippet = src.slice(start, endLine);
  const heroSub = { textContent: '' };
  h.runSource(
    'var all = globalThis.__all; var heroSub = globalThis.__hero; var TT = function (zh, e) { return globalThis.__en ? e : zh; };\n' + snippet,
    { __all: all, __hero: heroSub, __en: en }
  );
  return heroSub.textContent;
}

test('页头有副标题位：共几道错题、几道待订正（中英双语）', () => {
  assert.match(html, /<div class="wrong-hero-copy"><h1>错题回顾<\/h1><p class="wrong-hero-sub" id="wrongHeroSub"><\/p><\/div>/);
  const rows = [{ corrected: false }, { corrected: false }, { corrected: true }];
  assert.strictEqual(runHeroSub(rows, false), '共 3 道错题 · 2 道待订正');
  assert.strictEqual(runHeroSub(rows, true), '3 mistakes · 2 to fix');
  assert.strictEqual(runHeroSub([], false), '', '空态不应显示「0 道错题」');
});

test('错题卡头部三层结构：题号 chip + 错因标签 + 来源/日期', () => {
  assert.match(js, /<div class="wrong-card-tags"><b>'/);
  assert.match(js, /<span class="wrong-tag">'\+esc\(analysisTitle\(a\.title\)\.split\(' · '\)\[0\]\)/);
  assert.match(js, /<span class="wrong-card-meta">'\+esc\(x\.sources\.map\(sourceEn\)\.join\(' \/ '\)\)/);
  assert.ok(js.indexOf("'</b>'+(x.corrected?'<span class=\"wb-flag\">'") > -1, '已订正徽标要移出标题 b，避免在蓝底 chip 里套娃');
});

test('洋葱学园皮肤：渐变底、白卡大圆角、亮黄胶囊按钮（深浅主题同一套变量）', () => {
  assert.ok(css.includes('--wb-bg:radial-gradient(') && css.includes('linear-gradient(168deg,#3560e8 0%,#4e5fe8 48%,#6a5ae8 100%) fixed'));
  assert.ok(css.includes('html[data-theme="dark"] body.site-shell.shell-wrong.wrong-ready{--wb-bg:'), '深色主题只换变量');
  const skinRule = (sel) => {
    const k = 'html body.shell-wrong.wrong-ready ' + sel + '{';
    const i = css.indexOf(k);
    assert.ok(i > -1, '缺少皮肤规则 ' + sel);
    return css.slice(i, css.indexOf('}', i));
  };
  assert.match(skinRule('.unit-stat'), /border-radius:20px!important/);
  assert.match(skinRule('.wrong-card'), /border-radius:22px!important/);
  assert.match(skinRule('.wrong-card::before'), /linear-gradient\(180deg,#4d7dff,#6f7bff\)/);
  assert.match(skinRule('.wrong-view-link'), /linear-gradient\(135deg,#ffe066,#ffc53d\)/);
  assert.match(skinRule('.wrong-view-link'), /border-radius:999px/);
  assert.ok(css.includes('--wb-badge-bg:#ffd84d'));
  assert.match(skinRule('.cause-box'), /background:var\(--wb-cause-bg\)!important/);
});

test('新皮肤只作用于错题回顾页，且不抬高全站 !important 总量', () => {
  const total = (css.match(/!important/g) || []).length;
  assert.ok(total <= 4134, `!important 只许降不许升：当前 ${total}，基线 4134`);
  for (const m of css.matchAll(/html body\.site-shell\.shell-wrong\.wrong-ready\{[^}]*\}/g)) {
    assert.ok(!/body\s*\{/.test(m[0]));
  }
  assert.match(css, /html body\.shell-wrong\.wrong-ready \.wrong-hero-sub\{[^}]*color:rgba\(255,255,255,\.94\)!important/);
});

test('触屏下亮黄按钮与返回键保持 44px 点击高度', () => {
  assert.match(css, /@media \(max-width:820px\),\(hover:none\),\(pointer:coarse\)\{\n  html body\.shell-wrong\.wrong-ready \.wrong-view-link\{min-height:44px;height:44px\}/);
  assert.match(css, /@media \(max-width:820px\),\(hover:none\),\(pointer:coarse\)\{\n  html body\.shell-wrong\.wrong-ready \.wrong-view-link\{min-height:44px;height:44px\}\n  html body\.shell-wrong\.wrong-ready #backPractice\{min-height:44px!important;height:44px!important\}\n\}/);
});
