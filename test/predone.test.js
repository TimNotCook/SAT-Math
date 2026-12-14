'use strict';
/* 「课外完成」（preDone）行为回归。
 *
 * 场景：学生在开始用本站之前，已经把专项训练 Topic 1–5、6–16 在纸上做完。
 * 这些板块没有逐题作答可录，所以只能标「已完成」，不能伪造 answers：
 *   · completed / percent 跟着变成完成，好让总览与磁贴反映真实进度；
 *   · accuracy 分母仍是真实作答数（0 作答 → 0/未作答，不假装 100% 正确）；
 *   · 错题本不会因为标记而多出没做过的题；
 *   · 真做完（逐题作答）的板块不被标记覆盖；取消标记后回到未完成。
 * 这里跑真实 app-core 的磁盘读写路径（mutateSection → writeDisk）。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');

function boot(seed) {
  const store = { tdsat_app_v1: JSON.stringify(seed) };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} })
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, addEventListener() {}
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { A: sandbox.window.TD_APP, store };
}

const TOPICS = [
  '1.7.T1', '1.7.T2', '1.7.T3', '1.7.T4', '1.7.T5',
  '3.6.T6', '3.6.T7', '3.6.T8', '3.6.T9', '3.6.T10', '3.6.T11',
  '3.6.T12', '3.6.T13', '3.6.T14', '3.6.T15', '3.6.T16'
];

test('标记课外完成：completed/percent 变，accuracy 分母不动', () => {
  const { A } = boot({ sections: {} });
  const sec = '1.7.T1';
  const before = A.stats(sec);
  assert.equal(before.completed, false);
  assert.equal(before.answered, 0);

  assert.equal(A.markPreDone(sec, true), true);
  const after = A.stats(sec);
  assert.equal(after.completed, true, '标了课外完成，板块必须算完成');
  assert.equal(after.percent, 100);
  assert.equal(after.preDone, true);
  assert.equal(after.answered, 0, '不许为了显示完成而伪造成答过的题');
  assert.equal(after.accuracy, 0, '没有作答就没有正确率，不能假装 100%');
});

test('标记课外完成不写错题本、不产生假作答', () => {
  const { A } = boot({ sections: {} });
  A.markPreDone('3.6.T6', true);
  const st = A.secState('3.6.T6', false) || {};
  assert.deepEqual(Object.keys(st.answers || {}), []);
  assert.deepEqual(Object.keys(st.wrongLog || {}), []);
  assert.ok(A.wrongList().every(w => w.sec !== '3.6.T6'), '课外完成不该让这道题进错题本');
});

test('批量补录 16 个 Topic 一次成功，且总览完成板块数跟着涨', () => {
  const { A, store } = boot({ sections: {} });
  const changed = A.markPreDoneMany(TOPICS, true);
  assert.deepEqual(changed.slice().sort(), TOPICS.slice().sort());
  TOPICS.forEach(s => assert.equal(A.stats(s).completed, true, s + ' 没被标完成'));
  const g = A.globalStats();
  assert.ok(g.completedSections >= TOPICS.length, '总览里的已完成板块数没有跟着涨');
  const disk = JSON.parse(store.tdsat_app_v1);
  assert.ok(disk.sections['1.7.T1'].preDone, 'preDone 必须落到磁盘，否则刷新/同步就丢');
});

test('逐题真做完的板块：标课外完成不会覆盖真实作答与正确率', () => {
  const { A } = boot({ sections: {} });
  const sec = '1.7.T2';
  const qs = A.CATALOG[sec];
  qs.forEach(q => A.setAnswer(sec, q.id, q.type === 'mcq' ? q.answer : String(q.value)));
  const real = A.stats(sec);
  assert.equal(real.completed, true);
  const realAnswered = real.answered;
  A.markPreDone(sec, true);
  const after = A.stats(sec);
  assert.equal(after.answered, realAnswered, '标记不该动真实作答');
  assert.equal(after.correct, real.correct);
  assert.equal(after.accuracy, real.accuracy);
});

test('取消标记后回到未完成（可撤销，不是单向烧死）', () => {
  const { A } = boot({ sections: {} });
  A.markPreDone('1.7.T3', true);
  assert.equal(A.stats('1.7.T3').completed, true);
  assert.equal(A.markPreDone('1.7.T3', false), false);
  const after = A.stats('1.7.T3');
  assert.equal(after.completed, false);
  assert.equal(after.preDone, false);
  assert.equal(after.percent, 0);
});

test('不存在的板块 id 返回 null，不写脏数据', () => {
  const { A } = boot({ sections: {} });
  assert.equal(A.markPreDone('9.9.T99', true), null);
  assert.equal(A.markPreDone(null, true), null);
});