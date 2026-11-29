/* test/en-choice-figure-copy.test.js
 *
 * 2026-11-28 巡检：英文界面里，选项图的 alt/title 与划掉按钮的 aria/title 仍是中文
 * （choice-figures.js 输出「选项 A」「图形暂缺」，crossout.js 输出「选项 A（只读）」）。
 * 这些不进可见正文，但会进读屏、鼠标悬停提示、以及无图时的占位文字，属于英文界面残留。
 * 这里钉住 i18n 的对应词条，防止后续重排词典时被顺手删掉。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'))(win);
const t = win.__i18nT;
assert.strictEqual(typeof t, 'function', 'i18n.js 没暴露 __i18nT');

test('选项图占位与 alt 文案在英文模式有对应英文', () => {
  assert.strictEqual(t('图形暂缺'), 'Figure unavailable');
  assert.strictEqual(t('图形或公式选项'), 'Figure or formula choice');
  assert.strictEqual(t('选项 A'), 'Choice A');
  assert.strictEqual(t('选项 D'), 'Choice D');
});

test('划掉按钮的只读态无障碍文案不再残留中文', () => {
  assert.strictEqual(t('选项 B（只读）'), 'Choice B (read only)');
  assert.strictEqual(t('选项 C 已划掉（只读）'), 'Choice C crossed out (read only)');
  assert.strictEqual(t('划掉选项 A'), 'Cross out choice A');
  assert.strictEqual(t('取消划掉选项 A'), 'Restore choice A');
});
