'use strict';
/* 双空题提交必须保留空段占位；这里执行 exam.js 的真实 commitMulti 片段，
   验证部分填写时落库值、漏填提示与空框标记的实际行为。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');
const commitMulti = h.balancedBlock(src, 'const commitMulti = () => {');

function runCommit(values, lang) {
  const calls = { persist: 0, renderNavigator: 0, toggles: [] };
  const boxes = values.map((value) => ({
    value,
    classList: { toggle: (cls, flag) => calls.toggles.push([cls, flag]) },
  }));
  const answer = { v: '' };
  const gridWarn = { hidden: false, textContent: '' };
  const ctx = h.runSource([
    commitMulti,
    'globalThis.commitMulti = commitMulti;',
  ].join('\n'), {
    boxes,
    curA: () => answer,
    persist: () => { calls.persist += 1; },
    renderNavigator: () => { calls.renderNavigator += 1; },
    gridWarnM: gridWarn,
    EN_LANG: () => lang === 'en',
    gridTextOk: () => true,
    console,
  }, 'dual-blank-placeholder.js');

  ctx.commitMulti();
  return { answer, calls, gridWarn };
}

test('两空都填时落库逗号值，不标漏填', () => {
  const { answer, calls, gridWarn } = runCommit(['2', '4'], 'zh');
  assert.equal(answer.v, '2,4');
  assert.equal(gridWarn.hidden, true);
  assert.deepEqual(calls.toggles.filter(([, flag]) => flag), []);
  assert.equal(calls.persist, 1);
  assert.equal(calls.renderNavigator, 1);
});

test('只填第二空时保留空段，提示漏填并标记空框', () => {
  const { answer, calls, gridWarn } = runCommit(['', '4'], 'zh');
  assert.equal(answer.v, ',4');
  assert.equal(gridWarn.hidden, false);
  assert.match(gridWarn.textContent, /还有一空没填/);
  assert.deepEqual(calls.toggles, [
    ['is-invalid', false],
    ['is-invalid', false],
    ['is-missing', true],
    ['is-missing', false],
  ]);
});

test('英文界面只填一空时给英文漏填提示', () => {
  const { answer, gridWarn } = runCommit(['', '7/8'], 'en');
  assert.equal(answer.v, ',7/8');
  assert.match(gridWarn.textContent, /One box is still empty/);
});
