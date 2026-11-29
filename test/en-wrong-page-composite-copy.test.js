/* test/en-wrong-page-composite-copy.test.js
 *
 * 2026-11-28 巡检：错题页（wrong.html）的统计行与标题是运行时拼出来的整句
 * ——「Weak spot: 1.1 由参数判断直线图像」「概念判断错误 ·」。
 * i18n 的精确字典只能命中整串，这些拼串之前整句留在中文（英文界面实测）。
 * 这里钉住拼串：知识点名、错因名、以及「综合」这种两字板块名都要能翻。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'))(win);
const t = win.__i18nT;
const CJK = s => /[\u4e00-\u9fff]/.test(s);

test('错题页统计行：知识点名与编号拼串要翻完整', () => {
  const cases = [
    ['Weak spot: 1.1 由参数判断直线图像', 'Weak spot: 1.1 Identify a line graph from its parameters'],
    ['1.1 由参数判断直线图像 ·', '1.1 Identify a line graph from its parameters ·'],
  ];
  cases.forEach(([zh, en]) => assert.strictEqual(t(zh), en));
});

test('错因名拼串不留中文', () => {
  assert.strictEqual(t('概念判断错误 ·'), 'Concept error ·');
  assert.ok(!CJK(t('概念判断错误 ·')));
});

test('两字板块名「综合」只在错题页固定句式里翻，不污染其他文本', () => {
  assert.strictEqual(t('Weak spot: 综合'), 'Weak spot: Mixed');
  assert.strictEqual(t('综合'), 'Mixed');
  assert.strictEqual(t('综合题'), '综合题', '未定义整串时宁可留原文，也不要拆出半句英文');
});
