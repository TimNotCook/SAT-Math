/* 错题台账必须记「最后一次错的答案」，不是「第一次碰到的那个字符」。
 *
 * 事故（Tim 2026-12-11）：单元练习里填数值题，输入「1」的瞬间就被判错写进台账，
 * 后面补成 1.732 也改不回来——错题本里永远是那个半截的 "1"，人根本认不出自己错在哪；
 * 选择题同理，先点 A 再改 B，台账里永远留着 A。
 * 本文件锁三条：
 *   ① 输入过程中的草稿（opts.live）不判错、不进台账；
 *   ② 真错的时候台账记的是最后一次写的值；
 *   ③ 第一次错的值另存 firstV，不丢线索；订正成正确后台账不删（只增不删的既有约定）。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot() {
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: (i) => Object.keys(store)[i],
    },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      body: { appendChild() {} },
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, removeChild() {},
      createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, addEventListener() {}, appendChild() {}, setAttribute() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout: () => 1, clearTimeout() {},
    addEventListener() {}, JSON, Date, Promise,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return sandbox.window.TD_APP;
}

/* U1-01 的答案是 C */
const SEC = 'L1';
const QID = 'U1-01';
const wlOf = (A) => (A.secState(SEC, false) || {}).wrongLog || {};

test('输入过程中的草稿不写进错题台账', () => {
  const A = boot();
  A.setAnswer(SEC, QID, '1', { live: 1 });
  assert.ok(!(QID in wlOf(A)), '敲第一个字符就被记成错题（正是 Tim 反馈的那条）');
  assert.strictEqual(A.secState(SEC, false).answers[QID].v, '1', '草稿本身还是要落下来，刷新不能丢');
});

test('真错时台账记最后一次写的值，第一次另存 firstV', () => {
  const A = boot();
  A.setAnswer(SEC, QID, '1.7');
  A.setAnswer(SEC, QID, '1.732');
  const wl = wlOf(A)[QID];
  assert.ok(wl, '最后一次写的答案明明是错的，却没进台账');
  assert.strictEqual(String(wl.v), '1.732', '台账还停在中间那个半截值');
  assert.strictEqual(String(wl.firstV), '1.7', '第一次错的值没留档');
});

test('改对了以后台账保留，但答案本身是对的', () => {
  const A = boot();
  A.setAnswer(SEC, QID, 'B');
  A.setAnswer(SEC, QID, 'C');
  assert.strictEqual(A.secState(SEC, false).answers[QID].correct, true, '改成正确答案后仍是错判');
  assert.strictEqual(String((wlOf(A)[QID] || {}).v), 'B', '订正后「曾经写过 B」这条线索不该被抹掉');
});