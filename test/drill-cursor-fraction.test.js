'use strict';
/* 练习进度 cursor 写成 1.5 时，必须先取整再夹区间，不能拿小数当数组下标。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'drill.js');
const ctx = h.runSource([
  h.balancedBlock(src, 'function cursorIndex(st)'),
  'globalThis.cursorIndex = cursorIndex;',
].join('\n'), {}, 'drill-cursor-index.js');

test('游标先取整再夹到非负整数', () => {
  assert.equal(ctx.cursorIndex({ cursor: 1.5 }), 1);
  assert.equal(ctx.cursorIndex({ cursor: 2.9 }), 2);
  assert.equal(ctx.cursorIndex({ cursor: -1 }), 0);
  assert.equal(ctx.cursorIndex({ cursor: '2' }), 2);
  assert.equal(ctx.cursorIndex({}), 0);
  assert.equal(ctx.cursorIndex(null), 0);
});
