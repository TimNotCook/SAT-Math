'use strict';
/* 02-003：另一个标签页写来的会话必须先过 repairSaved/parseSession。
   这里把 exam.js 里的真实 repairSaved 与 storage 监听片段放进 Node 沙箱，
   喂坏形状/合法存档，断言内存会话、提示与恢复落点的实际行为。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const repair = h.balancedBlock(src, 'function repairSaved(saved) {');
const listener = h.balancedBlock(src, "window.addEventListener('storage', event => {") + ');';

function runStorage({ saved, S, parseSession, calls }) {
  const listeners = {};
  const ctx = h.runSource([
    'let BASE = null;',
    'let resumeStage = null;',
    repair,
    listener,
    'globalThis.__getState = () => ({ S: JSON.parse(JSON.stringify(S)), BASE: JSON.parse(JSON.stringify(BASE)), resumeStage });',
  ].join('\n'), {
    window: { addEventListener(type, fn) { listeners[type] = fn; } },
    KEY_SESSION: 'tdsat_session_v1',
    load: () => saved,
    S,
    C: { parseSession },
    MODE: 'quiz',
    QUIZ_UNIT: 2,
    byId: (id) => (id === 'q1' ? { id, unit: 2 } : null),
    T: (_zh, en) => en,
    toast: (msg) => { calls.toast += 1; calls.toastMsg = msg; },
    snap: (s) => ({ ...s }),
    console,
  }, 'exam-storage-repair.js');

  const handler = listeners.storage;
  handler({ key: 'tdsat_session_v1' });
  return ctx.__getState();
}

test('坏存档不覆盖当前内存会话，并给出可见提示', () => {
  const calls = { toast: 0 };
  const S = { stale: true, paper: [{ id: 'local' }] };
  const saved = { mode: 'quiz', paper: [{ id: 'q1' }] };

  const state = runStorage({
    saved,
    S,
    parseSession: () => ({ status: 'invalid', reason: 'bad-shape' }),
    calls,
  });

  assert.deepEqual(state.S, { stale: true, paper: [{ id: 'local' }] });
  assert.equal(calls.toast, 1);
  assert.match(calls.toastMsg, /corrupted session|损坏/);
  assert.equal(state.resumeStage, null);
});

test('合法存档使用校验后的归一化副本，而不是原始对象', () => {
  const calls = { toast: 0 };
  const S = { stale: true, paper: [{ id: 'local' }] };
  const normalized = {
    mode: 'quiz',
    paper: [{ id: 'q1' }],
    stage: 'answer',
    startedAt: 1,
    finished: false,
  };

  const state = runStorage({
    saved: { mode: 'quiz', dirtyField: true, paper: [{ id: 'q1' }] },
    S,
    parseSession: () => ({ status: 'ok', session: normalized }),
    calls,
  });

  assert.deepEqual(state.S, normalized);
  assert.equal(state.S.dirtyField, undefined);
  assert.deepEqual(state.BASE, normalized);
  assert.equal(state.resumeStage, 'answer');
  assert.equal(calls.toast, 0);
});

test('非会话 key 的 storage 事件不碰当前内存会话', () => {
  const calls = { toast: 0 };
  const S = { stale: true, paper: [{ id: 'local' }] };
  const listeners = {};
  const ctx = h.runSource([
    'let BASE = null;',
    'let resumeStage = null;',
    listener,
  ].join('\n'), {
    window: { addEventListener(type, fn) { listeners[type] = fn; } },
    KEY_SESSION: 'tdsat_session_v1',
    load: () => ({ shouldNotBeLoaded: true }),
    S,
    toast: (msg) => { calls.toast += 1; calls.toastMsg = msg; },
    T: (_zh, en) => en,
  }, 'exam-storage-other-key.js');

  listeners.storage({ key: 'other-key' });
  assert.deepEqual(S, { stale: true, paper: [{ id: 'local' }] });
  assert.equal(calls.toast, 0);
});
