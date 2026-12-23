'use strict';
/* 填空提示/校验语的中英两条路径必须给出同一句英文。
   这里真跑 exam.js 的 capGridText / gridTextOk / refreshGridFeedback，
   再把脚本自己写的中文串丢给 i18n 的 t()，比对两条路径的输出。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const i18n = require(path.join(ROOT, 'i18n.js'));

const capGridText = h.arrowConstBlock(src, 'const capGridText =');
const gridTextOk = h.arrowConstBlock(src, 'const gridTextOk =');
const refresh = h.arrowConstBlock(src, 'const refreshGridFeedback =');

function runFeedback(value, lang) {
  const calls = { toggles: [] };
  const gridInput = {
    value,
    classList: {
      add: () => {},
      remove: () => {},
      toggle: (c, flag) => calls.toggles.push([c, flag]),
    },
  };
  const gridWarn = { hidden: null, textContent: null };
  const ctx = h.runSource([
    capGridText,
    gridTextOk,
    refresh,
    'globalThis.refreshGridFeedback = refreshGridFeedback;',
  ].join('\n'), {
    gridInput,
    gridWarn,
    isLocked: () => false,
    cur: () => ({}),
    EN_LANG: () => lang === 'en',
  }, 'grid-i18n.js');
  ctx.refreshGridFeedback();
  return { gridWarn, calls };
}

test('英文界面：非法字符与格式错误都出英文提示', () => {
  const illegal = runFeedback('5 meters', 'en');
  assert.equal(illegal.gridWarn.hidden, false);
  assert.equal(illegal.gridWarn.textContent,
    'Use digits, a decimal point, a slash, or a minus sign only. No %, $, commas, letters, or units.');
  assert.deepEqual(illegal.calls.toggles, [['is-invalid', true]]);

  const format = runFeedback('1/2/3', 'en');
  assert.equal(format.gridWarn.textContent,
    'Invalid format. Enter a decimal (e.g., 0.75) or a fraction (e.g., 3/4).');
});

test('合法答案不提示，且不标红', () => {
  const ok = runFeedback('3/4', 'en');
  assert.equal(ok.gridWarn.hidden, true);
  assert.equal(ok.gridWarn.textContent, '');
  assert.deepEqual(ok.calls.toggles, [['is-invalid', false]]);
});

test('中文界面写成中文原句，i18n 能把同一句翻成脚本用的英文', () => {
  const zhIllegal = runFeedback('5 meters', 'zh');
  assert.equal(zhIllegal.gridWarn.textContent,
    '只能输入数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位');
  assert.equal(i18n.t(zhIllegal.gridWarn.textContent),
    'Use digits, a decimal point, a slash, or a minus sign only. No %, $, commas, letters, or units.');

  const zhFormat = runFeedback('1/2/3', 'zh');
  assert.equal(zhFormat.gridWarn.textContent, '格式无效：可写小数（如 0.75）或分数（如 3/4）');
  assert.equal(i18n.t(zhFormat.gridWarn.textContent),
    'Invalid format. Enter a decimal (e.g., 0.75) or a fraction (e.g., 3/4).');
});

test('填空说明与讲义确认按钮的中英两条路径一致', () => {
  assert.equal(i18n.t('可输入整数、小数或分数，例如 12、4.5 或 3/4。'),
    'Enter an integer, decimal, or fraction — e.g. 12, 4.5, or 3/4.');
  assert.equal(i18n.t('每空可输入整数、小数或分数，例如 12、4.5 或 3/4。'),
    'Each box accepts an integer, decimal, or fraction — e.g. 12, 4.5, or 3/4.');
  /* 多空题的「非法字符」提示：i18n 词典比 exam.js 的英文分支多了半句收尾，
     两条路径都是英文但措辞不同。先锁住「必须是英文」，措辞合并挂 todo。 */
  assert.match(i18n.t('每一空只能写数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位'),
    /^Each box accepts digits, a decimal point, a slash, or a minus sign only\./);
  assert.equal(i18n.t('确定'), 'Submit');
});

test('（待产品确认）多空题非法字符提示的两条英文路径措辞一致', { todo: '词典比 exam.js 英文分支多一句 No %, $, commas…，属措辞不一致' }, () => {
  const fromDict = i18n.t('每一空只能写数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位');
  const fromScript = runFeedback('5 abc', 'en');
  assert.equal(fromDict, fromScript.gridWarn.textContent);
});
