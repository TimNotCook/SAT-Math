'use strict';
/* 回到前台/落笔前，isLocked 必须按绝对截止时间补做超时判定。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');

function runIsLocked(S, C, calls) {
  const ctx = h.runSource([
    h.arrowConstBlock(src, 'const isLocked = uid =>'),
    'globalThis.isLocked = isLocked;',
  ].join('\n'), {
    S,
    C,
    tick: () => { calls.tick += 1; },
    finalize: (...args) => { calls.finalize += 1; calls.finalizeArgs = args; },
  }, 'exam-timeout-lock.js');
  return ctx;
}

test('模块一到点立即推进并锁住作答', () => {
  const S = { locked: false, finished: false, startedAt: 1, answers: { uid: { locked: false } } };
  const calls = { tick: 0, finalize: 0 };
  const ctx = runIsLocked(S, { sessionTimeout: () => 'module1' }, calls);

  assert.equal(ctx.isLocked('uid'), true);
  assert.equal(calls.tick, 1);
  assert.equal(calls.finalize, 0);
});

test('整卷到点立即交卷并锁住作答', () => {
  const S = { locked: false, finished: false, startedAt: 1, answers: { uid: { locked: false } } };
  const calls = { tick: 0, finalize: 0 };
  const ctx = runIsLocked(S, { sessionTimeout: () => 'total' }, calls);

  assert.equal(ctx.isLocked('uid'), true);
  assert.equal(calls.finalize, 1);
  assert.deepEqual(calls.finalizeArgs, [true, 'time']);
});

test('已完成或已锁定会话直接锁住', () => {
  const finished = { locked: true, finished: true, startedAt: 1, answers: { uid: { locked: false } } };
  const calls = { tick: 0, finalize: 0 };
  const ctx = runIsLocked(finished, { sessionTimeout: () => 'total' }, calls);
  assert.equal(ctx.isLocked('uid'), true);
  assert.equal(calls.finalize, 0);
});
