/* 讲义数据自检（真实数据）：audit() 必须 0 issue。
 * 页面与 tools/verify_jiangyi.mjs 共用 audit 规则；这里把它变成单测，
 * 任何一次题库导入坏了小节题数、来源三段、选项/答案字母，都会在 CI 里红。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function bootReal() {
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, addEventListener() {}
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/jiangyi_figures.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/jiangyi.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'jiangyi-core.js'), 'utf8'), sandbox);
  return sandbox.window.TD_JY;
}

const J = bootReal();

test('讲义真实数据 audit() 零问题', () => {
  const issues = J.audit();
  assert.equal(issues.length, 0, JSON.stringify(issues.slice(0, 6)));
});

test('四个子板块、24 节，节数 6/7/6/5', () => {
  const bs = J.boards();
  assert.equal(bs.length, 4);
  const counts = bs.map((b) => J.sectionsOf(b.id).length);
  assert.deepEqual(counts, [6, 7, 6, 5]);
});

test('每一节都有题，且每节题数等于该节题库实际条数', () => {
  let empty = [], mismatch = [];
  J.boards().forEach((b) => {
    J.sectionsOf(b.id).forEach((sec) => {
      const qs = J.questionsOf(b.id, sec);
      if (!qs.length) empty.push(b.id + '|' + sec);
      const st = J.stats(b.id, sec);
      if (st.total !== qs.length) mismatch.push(b.id + '|' + sec);
    });
  });
  assert.deepEqual(empty, []);
  assert.deepEqual(mismatch, []);
});
