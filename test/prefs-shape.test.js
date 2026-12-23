'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'cloud-account.js');

const setup = [
  h.balancedBlock(src, 'function flagKey(v) {'),
  h.balancedBlock(src, 'function isTrueFlag(v) {'),
  'var prefs = { calcUnit: false };',
  'var p = { compact: \'true\', fontScale: \'large\', calcUnit: \'1\' };',
  h.lineContaining(src, 'prefs.calcUnit = isTrueFlag(p.calcUnit);'),
  'globalThis.isTrueFlag = isTrueFlag;',
  'globalThis.prefs = prefs;',
].join('\n');

const ctx = h.runSource(setup, {}, 'cloud-account-prefs.js');

test('外观偏好 calcUnit 是字符串 "false" 时不能当开启', () => {
  assert.equal(ctx.isTrueFlag('false'), false);
  assert.equal(ctx.isTrueFlag('true'), true);
  assert.equal(ctx.isTrueFlag('1'), true);
  assert.equal(ctx.prefs.calcUnit, true);
  assert.equal(ctx.prefs.compact, undefined, '紧凑模式字段已下线');
  assert.equal(ctx.prefs.fontScale, undefined, '旧全站 fontScale 字段不再进入 prefs');
});

test('旧版 compact / fontScale 偏好不会再写回 html 属性', () => {
  const loadStart = src.indexOf('function loadPrefs()');
  const loadEnd = src.indexOf('function savePrefs()', loadStart);
  const applyStart = src.indexOf('function applyPrefs()');
  const applyEnd = src.indexOf('loadPrefs();', applyStart);
  assert.ok(loadStart >= 0 && applyStart >= 0);
  const body = src.slice(loadStart, loadEnd) + src.slice(applyStart, applyEnd);
  assert.doesNotMatch(body, /prefs\.compact|prefs\.fontScale/);
  assert.match(body, /removeAttribute\('data-compact'\)/);
  assert.match(body, /removeAttribute\('data-font-scale'\)/);
});

/* 2026-12-23：全站缩放（data-font-scale / body zoom 1.12）已经从产品里下线，
   cloud-account 只是兜底清属性。真正的漏点在首屏内联脚本：14 个页面都还留着
   `m=s.match(/"fontScale":"(large|small)"/)` 命中就 dataset.fontScale=... 的一行，
   老用户 localStorage 里带着 fontScale:'large' 时，页面会被悄悄放大 12%，
   官方对齐的 1040 列宽、19px 题干全部失真。这里把 14 页 + 样式表一起钉死。 */
test('首屏内联与样式表都不再让 data-font-scale 生效', () => {
  const fs = require('node:fs');
  const htmls = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
  assert.ok(htmls.length >= 14, '页面清单读空了');
  for (const f of htmls) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(html, /dataset\.fontScale/, f + ' 又在首屏写 data-font-scale');
    assert.doesNotMatch(html, /"fontScale":"\(large\|small\)"/, f + ' 还在读旧 fontScale 偏好');
    assert.doesNotMatch(html, /fontScale/, f + ' 还留着 fontScale 字样');
  }
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.doesNotMatch(css, /html\[data-font-scale=/, 'styles.css 还留着全站缩放规则');
  assert.doesNotMatch(css, /body\{zoom:1\.12\}|body\{zoom:\.92\}/, 'styles.css 还在整页 zoom');
});
