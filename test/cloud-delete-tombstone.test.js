/* 审计 04-004：本机删除不同步云端。合并是「并集 + 时间戳取新」，
 * 本机删掉的答案/标记在云端还在，合并时又被并回来——用户删了又回来，永远删不干净。
 * 这里用真实 cloud-account 合并函数复现：基线里有 q1、本机已把 q1 删掉、云端仍有 q1，
 * 合并结果必须不含 q1。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const BASE_KEY = 'tdprofile_base_v1';

function boot(seed) {
  const store = Object.assign({}, seed);
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      key: (i) => Object.keys(store)[i] || null,
      get length() { return Object.keys(store).length; },
    },
    location: { pathname: '/', href: '', reload() {} },
    document: {
      readyState: 'loading',
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
      body: { style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
      documentElement: { style: {}, classList: { add() {}, remove() {} }, setAttribute() {} },
    },
    window: {}, navigator: { language: 'zh' }, setTimeout: () => 1, clearTimeout() {},
    setInterval: () => 1, clearInterval() {}, addEventListener() {}, URLSearchParams, JSON,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8'), sandbox);
  return sandbox.window.TD_CLOUD_MERGE;
}

function appState(answers) {
  return JSON.stringify({ sections: { '1.1': { answers: answers } } });
}

test('删掉的答案不许被云端旧值补回', () => {
  const base = { sections: { '1.1': { answers: { q1: { v: 'B', ts: 100 }, q2: { v: 'C', ts: 200 } } } } };
  const local = { sections: { '1.1': { answers: { q2: { v: 'C', ts: 200 } } } } };   // 用户删了 q1
  const cloud = { sections: { '1.1': { answers: { q1: { v: 'B', ts: 100 }, q2: { v: 'C', ts: 200 } } } } };
  const seed = {};
  seed['tdsat_app_v1'] = appState(local.sections['1.1'].answers);
  seed[BASE_KEY] = JSON.stringify({ owner: 'u1', ts: 300, payload: { tdsat_app_v1: appState(base.sections['1.1'].answers) } });
  const M = boot(seed);
  const out = M.mergeLocalWithCloud({ tdsat_app_v1: appState(cloud.sections['1.1'].answers) });
  const merged = JSON.parse(out.tdsat_app_v1);
  assert.ok(!merged.sections['1.1'].answers.q1, '删掉的 q1 被云端补回来了（审计 04-004）：用户永远删不干净');
  assert.ok(merged.sections['1.1'].answers.q2, '误删了仍然存在的 q2');
});

test('删掉的标记不许被云端旧值补回，且没删的标记要保留', () => {
  const base = { marks: { q1: 1, q2: 1, q3: 1 } };
  const local = { marks: { q2: 1, q3: 1 } };        // 取消 q1 的标记
  const cloud = { marks: { q1: 1, q2: 1, q3: 1, q4: 1 } };
  const seed = { tdsat_app_v1: JSON.stringify({ marks: local.marks }) };
  seed[BASE_KEY] = JSON.stringify({ owner: 'u1', ts: 1, payload: { tdsat_app_v1: JSON.stringify({ marks: base.marks }) } });
  const M = boot(seed);
  const out = M.mergeLocalWithCloud({ tdsat_app_v1: JSON.stringify({ marks: cloud.marks }) });
  const merged = JSON.parse(out.tdsat_app_v1);
  assert.ok(!merged.marks.q1, '取消的标记被云端旧值补回来了');
  assert.ok(merged.marks.q2 && merged.marks.q3, '误删了仍在本机的标记');
  assert.ok(merged.marks.q4, '云端新增的标记应该并进来，不能被整体删除逻辑误伤');
});

test('没有基线时不做删除推断：不能把云端数据平白删掉', () => {
  const local = { marks: { q2: 1 } };
  const cloud = { marks: { q1: 1, q2: 1 } };
  const M = boot({ tdsat_app_v1: JSON.stringify({ marks: local.marks }) });
  const out = M.mergeLocalWithCloud({ tdsat_app_v1: JSON.stringify({ marks: cloud.marks }) });
  const merged = JSON.parse(out.tdsat_app_v1);
  assert.ok(merged.marks.q1, '没有基线就没有"删除"证据，不该删云端数据');
});
