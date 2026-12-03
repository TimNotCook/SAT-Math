/* 审计 02-010：作答键两套口径。
 * exam-core 里 finalize 按 uid 取作答（quiz 实例 uid 是 QZ-1，不是题库 id），
 * 而对外导出的 scoreSession 只按 q.id 取：任何按 uid 存的答案传进来，
 * scoreSession 一律读不到，整卷 given 为空、correct 全 false——看起来像"全没答"。
 * 本文件锁住：实例带 uid 时按 uid 取；没有 uid 时仍按 id 取（老调用方式不许坏）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot() {
  const sandbox = {
    console,
    document: {
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, appendChild() {}, setAttribute() {}, querySelector: () => null }),
      body: { appendChild() {} },
    },
    window: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {}, length: 0, key: () => null },
    location: { search: '', hash: '', pathname: '/exam.html' },
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    navigator: { language: 'zh' }, URLSearchParams, JSON, Date, Promise, Math,
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'exam-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return sandbox.window.TD_EXAM_CORE;
}

test('按 uid 存的作答，scoreSession 必须读得到（否则整卷全空）', () => {
  const C = boot();
  const q = { id: 'U1-01', uid: 'QZ-1', unit: 1, section: 'L1', type: 'mcq', answer: 'C' };
  const out = C.scoreSession([q], { 'QZ-1': { v: 'C', marked: false, spent: 1000 } });
  assert.strictEqual(out[0].given, 'C', 'uid 键的作答没被读到，整卷被当成空白');
  assert.strictEqual(out[0].correct, true, '答对被判成错');
});

test('没有 uid 的老调用仍按 id 取，行为不变', () => {
  const C = boot();
  const q = { id: 'U1-01', unit: 1, section: 'L1', type: 'mcq', answer: 'C' };
  const out = C.scoreSession([q], { 'U1-01': { v: 'C' } });
  assert.strictEqual(out[0].given, 'C');
  assert.strictEqual(out[0].correct, true);
});

test('uid 与 id 同时存在时以 uid 为准，避免串题', () => {
  const C = boot();
  const q = { id: 'U1-01', uid: 'QZ-7', unit: 1, section: 'L1', type: 'mcq', answer: 'C' };
  const out = C.scoreSession([q], { 'U1-01': { v: 'A' }, 'QZ-7': { v: 'C' } });
  assert.strictEqual(out[0].given, 'C', 'uid 存在时仍去读 id，会把别的题的作答串进来');
});
