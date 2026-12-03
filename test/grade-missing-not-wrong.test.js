/* 审计 02-001：判分器没加载时，不许把"没判分"伪造成"答错"。
 * 事故面：grade-core.js 偶发 404 / 弱网未到时，app-core 的 isCorrect 回落成 `return false`，
 *       于是每一道作答都被写成 correct:false，并被追加进 wrongLog（错题台账只增不删）。
 *       用户明明做对，成绩单却是 0 分，错题本凭空多出一堆"错题"，而且错题记录擦了以后
 *       还会因为 wrongLog 只增不删而永久留着。
 * 本文件锁三条：① 判分器缺失时不得把 correct 写成 false；② 不得写 wrongLog；
 *            ③ 判分器在场时行为完全不变（该对是对、该错是错）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot(withGrader) {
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
  const files = ['data/questions.js', 'data/aliases.js'];
  if (withGrader) files.push('grade-core.js');
  files.push('app-core.js');
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  return { A: sandbox.window.TD_APP, store };
}

/* U1-01 的答案是 C，给一个确定正确的作答 */
const SEC = 'L1';
const QID = 'U1-01';

test('判分器缺失：正确作答不得被写成 correct:false，也不得进错题台账', () => {
  const { A } = boot(false);
  assert.ok(A, 'app-core 没初始化出 TD_APP');
  const rec = A.setAnswer(SEC, QID, 'C');
  assert.ok(rec, 'snapshot 没返回作答记录');
  assert.notStrictEqual(rec.correct, false, '判分器缺失却把作答判成错（正是 02-001）');
  const st = A.secState(SEC, true) || {};
  const wl = st.wrongLog || {};
  assert.ok(!(QID in wl), '判分器缺失却把题写进错题台账，用户会看到凭空多出的错题');
});

test('判分器在场：答对仍是 true、答错仍进错题台账（行为不许被改坏）', () => {
  const { A } = boot(true);
  const right = A.setAnswer(SEC, QID, 'C');
  assert.strictEqual(right.correct, true, '答对被判错了');
  const wrong = A.setAnswer(SEC, QID, 'A');
  assert.strictEqual(wrong.correct, false, '答错没有被判错');
  const st = A.secState(SEC, true) || {};
  assert.ok(QID in (st.wrongLog || {}), '答错没有进错题台账');
});

test('判分器缺失：refreshVerdict 不得把已有的正确记录改写成 false', () => {
  const { A } = boot(false);
  A.setAnswer(SEC, QID, 'C');
  const out = A.refreshVerdict(SEC, QID, 'C');
  assert.notStrictEqual(out, false, '复查页把"未判分"写成了 false');
  const st = A.secState(SEC, true) || {};
  assert.notStrictEqual(st.answers[QID].correct, false, 'refreshVerdict 把正确记录写坏');
});
