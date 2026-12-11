'use strict';
/* 作废留档写盘失败时，绝不能紧接着删掉原会话；这里执行 exam.js 的
   salvageSession / salvageThenClear / runtimeVoid 真实片段，断言返回值、
   记录标记、提示与磁盘删除行为。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const salvageSession = h.balancedBlock(src, 'function salvageSession(session, reason) {');
const salvageThenClear = h.balancedBlock(src, 'function salvageThenClear(session, reason) {');
const runtimeVoid = h.balancedBlock(src, 'function runtimeVoid() {');

function runSalvage({ saveOk }) {
  const calls = { toast: 0, save: [], removed: [] };
  const localStorage = { removeItem: (k) => calls.removed.push(k) };
  const S = {
    mode: 'quiz',
    unitId: 2,
    paper: [{ id: 'q1', uid: 'u1' }],
    answers: { u1: { v: 'x', marked: true, spent: 2000 } },
  };
  const ctx = h.runSource([
    'let preserveSession = false;',
    salvageSession,
    salvageThenClear,
    runtimeVoid,
    'globalThis.salvageSession = salvageSession;',
    'globalThis.salvageThenClear = salvageThenClear;',
    'globalThis.runtimeVoid = runtimeVoid;',
    'globalThis.__preserve = () => preserveSession;',
  ].join('\n'), {
    S,
    MODE: 'quiz',
    QUIZ_UNIT: 2,
    KEY_RESULTS: 'results',
    KEY_SESSION: 'session',
    byId: () => ({ unit: 2, section: 'Heart of Algebra', topic: 'linear equation', type: 'calc', image: null }),
    safeText: (v) => String(v == null ? '' : v),
    isRightFlag: (v) => !!v,
    safeNum: (v) => Number(v) || 0,
    asArr: (v) => (Array.isArray(v) ? v : []),
    ownerNow: () => 'device-owner',
    load: () => [],
    save: (_key, all) => { calls.save.push(JSON.parse(JSON.stringify(all))); return saveOk; },
    toast: (msg) => { calls.toast += 1; calls.toastMsg = msg; },
    localStorage,
    adopt: () => {},
    newSession: () => ({ fresh: true }),
    renderIntro: () => {},
    setStage: () => {},
    console,
  }, 'exam-salvage-save.js');

  return { ctx, calls, S };
}

test('留档写失败会标记记录，salvageThenClear 拒绝清会话并提示保留原卷', () => {
  const { ctx, calls, S } = runSalvage({ saveOk: false });

  const rec = ctx.salvageSession(S, 'runtime');
  const canClear = ctx.salvageThenClear(S, 'runtime');
  assert.equal(canClear, false);
  assert.ok(calls.save.length >= 1);
  assert.equal(rec.storageWriteFailed, true);
  assert.equal(calls.toast, 1);
  assert.match(calls.toastMsg, /已保留|保留原卷/);
});

test('留档写成功时允许清会话，不弹写失败提示', () => {
  const { ctx, calls, S } = runSalvage({ saveOk: true });

  const rec = ctx.salvageSession(S, 'runtime');
  const canClear = ctx.salvageThenClear(S, 'runtime');
  assert.equal(canClear, true);
  assert.equal(rec.storageWriteFailed, undefined);
  assert.equal(calls.toast, 0);
});

test('runtimeVoid 在留档失败时不删本地会话，成功时才清理', () => {
  const failed = runSalvage({ saveOk: false });
  failed.ctx.runtimeVoid();
  assert.equal(failed.calls.removed.length, 0);
  assert.equal(failed.ctx.__preserve(), true);

  const succeeded = runSalvage({ saveOk: true });
  succeeded.ctx.runtimeVoid();
  assert.deepEqual(succeeded.calls.removed, ['session']);
  assert.equal(succeeded.ctx.__preserve(), false);
});
