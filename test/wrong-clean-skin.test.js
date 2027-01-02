'use strict';
/* 错题回顾页 · 清爽精简皮肤（2026-12-16 第二版）
   用户反馈洋葱学园风「好丑、不简洁了」，改为浅灰底 + 白卡 + 细描边，
   单一蓝色强调，去掉渐变、彩斑、阴影与装饰；页头仍保留「共几道错题 ·
   几道待订正」，每张卡能分清题号 / 错因 / 来源日期 / 正确答案。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'wrong-page.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
const skinStart = css.indexOf('/* =====================================================================\n   错题回顾 · 清爽精简皮肤');
const skinEnd = css.indexOf('/* ==================== bluebook.css ==================== */');
const skin = skinStart > -1 && skinEnd > skinStart ? css.slice(skinStart, skinEnd) : '';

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
  assert.ok(js.indexOf("'</b>'+(x.corrected?'<span class=\"wb-flag\">'") > -1, '已订正徽标要移出标题 b，避免在 chip 里套娃');
});

test('清爽精简皮肤：浅灰底、白卡细描边、单一蓝色强调，无渐变彩斑（深色只换变量）', () => {
  assert.ok(skin.length > 500, '缺少清爽皮肤样式块');
  assert.ok(skin.includes('--wb-bg:#f6f7f9') && !/gradient\(/.test(skin), '皮肤不允许再出现渐变');
  assert.ok(!/#ffd84d|#ffe066|#ffc53d/.test(skin), '不再使用亮黄按钮');
  assert.ok(skin.includes('html[data-theme="dark"] body.site-shell.shell-wrong.wrong-ready{--wb-bg:#0c0e13'), '深色主题只换变量');
  assert.ok(!skin.includes(':has('), '不要用 :has() 选择器（WebKit 兼容闸）');
  const skinRule = (sel) => {
    const k = 'html body.shell-wrong.wrong-ready ' + sel + '{';
    const i = skin.indexOf(k);
    assert.ok(i > -1, '缺少皮肤规则 ' + sel);
    return skin.slice(i, skin.indexOf('}', i));
  };
  assert.match(skinRule('.unit-stat'), /border:1px solid var\(--wb-line\)!important/);
  assert.match(skinRule('.wrong-card'), /border:1px solid var\(--wb-line\)!important/);
  assert.match(skinRule('.wrong-card'), /border-radius:14px!important/);
  assert.match(skinRule('.wrong-card'), /border-left:3px solid #e5484d!important/);
  assert.match(skinRule('.wrong-view-link'), /background:var\(--wb-view-bg\);/);
  assert.match(skinRule('.wrong-view-link'), /border-radius:8px;/);
  assert.match(skinRule('.cause-box'), /background:var\(--wb-cause-bg\)!important/);
});

test('新皮肤只作用于错题回顾页，且不抬高全站 !important 总量', () => {
  const total = (css.match(/!important/g) || []).length;
  /* 基线 4804：2026-12-23 官方 Bluebook 整洁皮 v3（顶栏浅蓝+藏青验验带、760 列、48px 选项官方蓝、底栏长虚线、题号盘浮层），新增 599 条全部在末段 ㉔；
     此前基线 4175：2026-12-23 做题页示范皮增量（作答反馈/显示答案高亮/底栏用户名/宽屏题号胶囊居中），
     新增 35 条必要覆盖全部集中在末段并已在 style_guard 同步分段预算；
     此前基线 4140（2026-12-19 专项导航盘错题标红 +6）。此后全站总量仍只许降。 */
  /* 2027-01-02 基线 5344：全站非做题页「原风格升级（简洁蓝白）」覆盖层，详见 release-hygiene 注释。
     2027-01-02 基线 5351：专项训练末题「Check your work」按钮自适应宽不折行（+7），详见 release-hygiene 注释。
     2027-01-02 基线 5353：专项训练表格选项 width:auto + 叉号右移不压边框（+2），详见 release-hygiene 注释。 */
  assert.ok(total <= 5353, `!important 只许降不许升：当前 ${total}，基线 5353`);
  assert.ok(skin.includes('html body.shell-wrong.wrong-ready .wrong-hero-sub{margin:6px 0 0;color:var(--wb-sub)!important'));
  assert.ok(!skin.includes('.wrong-card::before'), '去掉卡片左侧渐变色条');
});

test('触屏下查看本题与返回键保持 44px 点击高度', () => {
  assert.match(skin, /@media \(hover:none\),\(pointer:coarse\)\{\n  html body\.shell-wrong\.wrong-ready \.wrong-view-link\{min-height:44px;height:44px\}\n  html body\.shell-wrong\.wrong-ready #backPractice\{min-height:44px!important;height:44px!important\}\n\}/);
});
