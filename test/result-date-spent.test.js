'use strict';
/* 成绩页日期/耗时不能把对象、布尔、空串当成真实时间。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const ctx = h.runSource([
  h.statementUntilSemicolon(src, 'const safeNum ='),
  'globalThis.safeNum = safeNum;',
].join('\n'), {}, 'exam-safe-num.js');

test('date 与 spent 都先过 safeNum，坏形状返回 null', () => {
  assert.equal(ctx.safeNum({}), null);
  assert.equal(ctx.safeNum(true), null);
  assert.equal(ctx.safeNum('   '), null);
  assert.equal(ctx.safeNum(null), null);
  assert.equal(ctx.safeNum(1700000000000), 1700000000000);
  assert.equal(Math.round((ctx.safeNum({}) || 0) / 1000), 0);
  assert.equal(Math.round((ctx.safeNum(true) || 0) / 1000), 0);
});
