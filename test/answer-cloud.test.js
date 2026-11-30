/* 答案云端备份：答案包结构、写盘通知、面板入口与云端模块的契约。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot(seed) {
  const store = Object.assign({}, seed || {});
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i],
    },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      body: { appendChild() {} },
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, removeChild() {},
      createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, addEventListener() {}, appendChild() {}, setAttribute() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout,
    addEventListener() {}, console,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { A: sandbox.window.TD_APP, store };
}

const SEC = 'L1';

test('answerPack 输出扁平答案包，只含题目 id 与选项', () => {
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: { 'U1-01': { v: 'B', correct: true, ts: 111 } }, marks: {}, cursor: 0 } }, last: null }),
  });
  const p = A.answerPack();
  assert.equal(p.v, 1);
  assert.ok(p.sec && p.sec[SEC], '答案包里没有这一节');
  assert.equal(p.sec[SEC]['U1-01'].v, 'B');
  assert.equal(p.sec[SEC]['U1-01'].c, true);
  assert.ok(JSON.stringify(p).length < 4096, '单题答案包不该超过 4KB');
});

test('app-core 写盘后通知云端备份模块', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(src.indexOf('TD_ANSWER_CLOUD.noteSave') >= 0, 'app-core 写盘后没有通知云端备份');
});

test('云端备份模块与面板入口都在', () => {
  const ac = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(ac.indexOf("'satmath/answers/'") >= 0, '答案云端路径缺失');
  assert.ok(ac.indexOf('latest.json') >= 0, '没有最新包');
  assert.ok(ac.indexOf('KEEP_DAYS') >= 0, '没有日期快照保留策略');
  assert.ok(ac.indexOf('recoverFromArchive') >= 0, '恢复没有复用只补空缺的合并');
  const ca = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(ca.indexOf('云端备份') >= 0, '设置面板没有云端备份入口');
  assert.ok(ca.indexOf('从云端恢复') >= 0, '设置面板没有从云端恢复按钮');
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html']) {
    const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(h.indexOf('answer-cloud.js') >= 0, f + ' 没有引入 answer-cloud.js');
  }
});
