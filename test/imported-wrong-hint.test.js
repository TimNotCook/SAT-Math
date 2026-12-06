/* 导入错题只存在独立仓库，不写进 sections。错题页的同步索引如果只看
   sections，就会给出 wrong:[]，只拉 meta；匹配到题库的导入卡随后缺少
   题干/答案。这里直接跑真实 app-core，确认导入记录匹配到的单元也进索引。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot(store) {
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: { search: '', hash: '', pathname: '/wrong.html' },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => ({
        style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {},
      }),
    },
    window: {},
    URLSearchParams,
    navigator: { language: 'zh' },
    setTimeout,
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return sandbox.window.TD_APP;
}

test('导入错题匹配到题库的单元也写进错题索引', () => {
  const store = {
    tdsat_imported_wrong_v1: JSON.stringify({
      items: [
        { matchId: 'U1-01', stem: 'a' },
        { matchId: 'TD-41-02', stem: 'b' },
        { matchId: 'SP3-1', stem: 'c' },
      ],
    }),
  };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.deepStrictEqual(hint && hint.wrong, [1, 3, 4]);
});

test('导入错题没有匹配到题库时不虚增单元', () => {
  const store = {
    tdsat_imported_wrong_v1: JSON.stringify({ items: [{ stem: '没有 matchId 的手工导入' }] }),
  };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.deepStrictEqual(hint && hint.wrong, []);
});

test('导入错题仓库被写成数组/坏值时不崩，索引仍可写', () => {
  const store = { tdsat_imported_wrong_v1: '[null, 3, {"matchId":"U2-01"}]' };
  assert.doesNotThrow(() => boot(store));
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.deepStrictEqual(hint && hint.wrong, [2]);
});

test('讲义有作答时把 jy 位写进错题索引，错题页才拉讲义题库', () => {
  const store = {
    tdsat_jiangyi_v1: JSON.stringify({ answers: { 'JY1-001': { v: 'A', correct: false } } }),
  };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.strictEqual(hint && hint.jy, 1);
});

test('讲义没有有效作答时 jy 位为 0', () => {
  const store = { tdsat_jiangyi_v1: JSON.stringify({ answers: { 'JY1-001': { v: '', correct: false } } }) };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.strictEqual(hint && hint.jy, 0);
});

test('讲义全对时 jy 位为 0，错题页不必下载讲义题库', () => {
  const store = { tdsat_jiangyi_v1: JSON.stringify({ answers: { 'JY1-001': { v: 'A', correct: true } } }) };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.strictEqual(hint && hint.jy, 0);
});

test('导入记录只带 id 时也能写进索引', () => {
  const store = { tdsat_imported_wrong_v1: JSON.stringify({ items: [{ id: 'TD-22-01' }] }) };
  boot(store);
  const hint = JSON.parse(store.tdsat_units_hint_v1 || 'null');
  assert.deepStrictEqual(hint && hint.wrong, [2]);
});
