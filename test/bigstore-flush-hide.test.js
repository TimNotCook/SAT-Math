'use strict';
/* 页面隐藏/回收前必须主动 flush BigStore；这里执行 big-store.js 的真实
   flushOnHide 片段，分别验证成功落盘与失败时的状态记录。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'big-store.js');
const flushOnHide = h.balancedBlock(src, 'function flushOnHide(reason) {');

function runFlush(flush) {
  const TD_BIG = { flush };
  const ctx = h.runSource([
    flushOnHide,
    'global.TD_BIG.flushOnHide = flushOnHide;',
    'globalThis.flushOnHide = flushOnHide;',
  ].join('\n'), { global: { TD_BIG }, Date, console }, 'bigstore-flush-hide.js');
  return { ctx, TD_BIG };
}

test('flush 成功后记录落盘时间、成功状态与触发原因', async () => {
  const before = Date.now();
  const { ctx, TD_BIG } = runFlush(() => Promise.resolve());

  await ctx.flushOnHide('pagehide');
  assert.equal(TD_BIG.lastFlushOk, true);
  assert.equal(TD_BIG.lastFlushReason, 'pagehide');
  assert.ok(TD_BIG.lastFlushAt >= before);
  assert.equal(TD_BIG.lastFlushError, undefined);
});

test('flush 失败时记录失败状态与错误信息，不让异常吞掉', async () => {
  const { ctx, TD_BIG } = runFlush(() => Promise.reject(new Error('IDB busy')));

  await ctx.flushOnHide('visibilitychange');
  assert.equal(TD_BIG.lastFlushOk, false);
  assert.match(TD_BIG.lastFlushError, /IDB busy/);
});
