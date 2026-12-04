'use strict';
/* 320 宽下「2 missed」会被 flex 挤成两行（2 / missed），像坏掉了。
   锁定单元头右侧计数：不换行、不参与收缩。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const css = fs.readFileSync(require('node:path').join(__dirname, '..', 'styles.css'), 'utf8');

test('错题页单元头计数不换行', () => {
  const m = css.match(/\.wrong-unit>h2 span\{([^}]*)\}/);
  assert.ok(m, '缺少 .wrong-unit>h2 span 规则');
  assert.match(m[1], /white-space:nowrap/, '计数仍可能被拆成两行');
  assert.match(m[1], /flex:none/, '计数仍会被标题挤压');
});

test('错题页中文界面的单元标签写「单元 N」，不再全大写 UNIT', () => {
  const s = require('fs').readFileSync(require('path').join(__dirname, '..', 'wrong-page.js'), 'utf8');
  assert.ok(!/<span>UNIT /.test(s) && !/>UNIT '/.test(s), '仍有硬编码 UNIT 标签');
  assert.ok((s.match(/TT\('单元 ','Unit '\)/g) || []).length >= 3, '统计卡/筛选条/分组标题三处都要走 TT');
});

test('390 长单元名不在统计卡里断出单独一个「析」字', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(css, /@media\(max-width:400px\)\{[\s\S]*?body\.shell-wrong \.unit-stat small\{font-size:12px!important;letter-spacing:-\.02em!important;text-wrap:balance\}/);
});

test('320 错题统计四张卡同高，不因长单元名一高一矮', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(css, /@media\(max-width:360px\)\{[\s\S]*?body\.shell-wrong \.unit-stat\{min-height:130px!important\}/);
});
