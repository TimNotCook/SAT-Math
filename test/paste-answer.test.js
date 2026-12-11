'use strict';
/* 防抄层必须放行答案框粘贴/快捷键，但题干、选项仍拦截。
   这里执行 exam.js 的真实 installProtection 片段，用假事件目标验证各分支行为。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const installProtection = h.balancedBlock(src, 'function installProtection() {');

function runProtection() {
  const listeners = {};
  const calls = { toast: 0, prevented: 0, stopped: 0 };
  const document = {
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
  };
  const ctx = h.runSource([
    installProtection,
    'globalThis.installProtection = installProtection;',
  ].join('\n'), {
    document,
    navigator: { clipboard: {} },
    EN_LANG: () => false,
    toast: () => { calls.toast += 1; },
    console,
  }, 'paste-answer.js');

  ctx.installProtection();
  return { listeners, calls };
}

function eventTarget(className) {
  const target = {
    closest: (selector) => selector.includes(className),
  };
  const ev = {
    target,
    preventDefault() { ev.prevented += 1; },
    stopPropagation() { ev.stopped += 1; },
    prevented: 0,
    stopped: 0,
  };
  return ev;
}

function keyEvent(target, key) {
  const ev = {
    key,
    metaKey: true,
    target,
    preventDefault() { ev.prevented += 1; },
    stopPropagation() { ev.stopped += 1; },
    prevented: 0,
    stopped: 0,
  };
  return ev;
}

test('答案框 paste 放行，题干粘贴仍被拦截并提示', () => {
  const { listeners, calls } = runProtection();
  const paste = listeners.paste[0];

  const answer = eventTarget('.gridmini');
  paste(answer);
  assert.equal(answer.prevented, 0);
  assert.equal(answer.stopped, 0);

  const stem = eventTarget('#questionStem');
  paste(stem);
  assert.equal(stem.prevented, 1);
  assert.equal(stem.stopped, 1);
  assert.equal(calls.toast, 1);
});

test('答案框 Ctrl+V 放行，题干 Ctrl+V 仍被拦截', () => {
  const { listeners } = runProtection();
  const keydown = listeners.keydown[0];

  const answer = eventTarget('.gridmini');
  const answerKey = keyEvent(answer.target, 'v');
  keydown(answerKey);
  assert.equal(answerKey.prevented, 0);

  const stem = eventTarget('#questionStem');
  const stemKey = keyEvent(stem.target, 'V');
  keydown(stemKey);
  assert.equal(stemKey.prevented, 1);
  assert.equal(stemKey.stopped, 1);
});
