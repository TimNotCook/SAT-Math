'use strict';
/* exam.js 的文案选择器必须按界面语言返回中英文，不能被局部文本对象遮蔽。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');

function textContext(mode, lang) {
  return h.runSource([
    h.statementUntilSemicolon(src, 'const EN_LANG ='),
    h.statementUntilSemicolon(src, 'const T ='),
    'globalThis.T = T;',
    'globalThis.EN_LANG = EN_LANG;',
  ].join('\n'), { MODE: mode, window: { TDI18n: { get: () => lang } } }, 'exam-text-selector.js');
}

test('模考模式按当前实现进入英文文案分支', () => {
  const ctx = textContext('mock', 'zh');
  assert.equal(ctx.EN_LANG(), true);
  assert.equal(ctx.T('查看图形答案…', 'Show graph answer'), 'Show graph answer');
});

test('英文界面的抽查页也走英文文案', () => {
  const en = textContext('quiz', 'en');
  assert.equal(en.EN_LANG(), true);
  assert.equal(en.T('查看图形答案…', 'Show graph answer'), 'Show graph answer');

  const zh = textContext('quiz', 'zh');
  assert.equal(zh.EN_LANG(), false);
  assert.equal(zh.T('查看图形答案…', 'Show graph answer'), '查看图形答案…');
});
