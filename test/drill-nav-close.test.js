/* 2026-12-03 Tim 反馈：题目导航弹层右上角的叉「点不动」。
   根因：叉按钮里包着 <svg><path>，点下去 event.target 是 svg/path，
   旧代码只检查 event.target.hasAttribute('data-nav-close')，永远不成立。
   约定：关闭判定必须向上找 [data-nav-close]，并让 svg 不接管点击。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'drill.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

test('叉按钮的关闭判定向上找 [data-nav-close]', () => {
  assert.match(js, /closest\('\[data-nav-close\]'\)/);
  assert.doesNotMatch(js, /event\.target\.hasAttribute\('data-nav-close'\)/);
});

test('叉按钮内含 svg，且 svg 不接管点击', () => {
  const btn = html.match(/<button[^>]*data-nav-close[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(btn, '叉按钮要存在');
  assert.match(btn[1], /<svg/, '叉按钮图形是 svg');
  assert.match(css, /\.drill-nav-close svg\{pointer-events:none\}/);
});

test('遮罩点击仍然关闭', () => {
  assert.match(html, /drill-nav-backdrop[^>]*data-nav-close/);
  assert.match(js, /event\.target === els\.nav/);
});
