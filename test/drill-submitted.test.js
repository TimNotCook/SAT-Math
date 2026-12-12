'use strict';
/* 练习页 submitted 是字符串 "false" 时不能直接跳成绩页；落笔前要问磁盘。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'drill.js');

function runDiskSubmitted(tdBig) {
  const ctx = h.runSource([
    h.balancedBlock(src, 'function flagKey(v)'),
    h.balancedBlock(src, 'function isTrueFlag(v)'),
    h.balancedBlock(src, 'function diskSubmitted(sec)'),
    'globalThis.isTrueFlag = isTrueFlag;',
    'globalThis.diskSubmitted = diskSubmitted;',
  ].join('\n'), { window: { TD_BIG: tdBig }, TD_BIG: tdBig }, 'drill-submitted.js');
  return ctx;
}

test('isTrueFlag 归一字符串布尔值', () => {
  const ctx = runDiskSubmitted(null);
  assert.equal(ctx.isTrueFlag('false'), false);
  assert.equal(ctx.isTrueFlag('true'), true);
  assert.equal(ctx.isTrueFlag(1), true);
  assert.equal(ctx.isTrueFlag(' 1 '), true);
});

test('跨标签磁盘查询按已交卷状态锁定', async () => {
  const big = { getItem: () => Promise.resolve(JSON.stringify({
    sections: { sec: { submitted: 'true' } },
  })) };
  const locked = runDiskSubmitted(big);
  assert.equal(await locked.diskSubmitted('sec'), true);

  const bigFalse = { getItem: () => Promise.resolve(JSON.stringify({
    sections: { sec: { submitted: 'false' } },
  })) };
  const open = runDiskSubmitted(bigFalse);
  assert.equal(await open.diskSubmitted('sec'), false);

  assert.equal(await runDiskSubmitted(null).diskSubmitted('sec'), false);
});
