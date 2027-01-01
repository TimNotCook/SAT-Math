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
  'globalThis.isTrueFlag = isTrueFlag;',
].join('\n');

const ctx = h.runSource(setup, {}, 'cloud-account-prefs.js');

test('布尔标记按字符串 true 解析', () => {
  assert.equal(ctx.isTrueFlag('false'), false);
  assert.equal(ctx.isTrueFlag('true'), true);
  assert.equal(ctx.isTrueFlag('1'), true);
});

/* 2027-01-01 Tim：单元练习里面不能有计算器。原来「设置 → 练习 → 单元练习计算器」
   的开关与 tdsat_prefs_v1.calcUnit 偏好整条下线，练习页不再读写这份偏好。 */
test('单元练习计算器开关已下线：practiceRead 不再读 calcUnit 偏好', () => {
  assert.ok(!/calcUnit/.test(src), 'cloud-account.js 还在读写 calcUnit 偏好');
  assert.ok(!/loadPrefs|savePrefs/.test(src), 'cloud-account.js 还留着外观偏好读写');
  assert.ok(!/tdsat_prefs_v1/.test(h.readText(ROOT, 'drill.js')), 'drill.js 还在读 tdsat_prefs_v1');
  assert.ok(!/calcUnit/.test(h.readText(ROOT, 'exam.js')), 'exam.js 还在读 calcUnit');
  assert.ok(!/calcUnit/.test(h.readText(ROOT, 'theme.js')), 'theme.js 还留着 calcUnit 兜底');
  assert.ok(/localStorage\.removeItem\('tdsat_prefs_v1'\)/.test(h.readText(ROOT, 'theme.js')),
    'theme.js 没把旧版 tdsat_prefs_v1 残留清掉');
});

test('旧版 compact / fontScale 偏好不会再写回 html 属性', () => {
  const start = src.indexOf('function clearLegacyPrefs()');
  const end = src.indexOf('clearLegacyPrefs();', start);
  assert.ok(start >= 0 && end > start, 'cloud-account.js 缺 clearLegacyPrefs');
  const body = src.slice(start, end);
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
