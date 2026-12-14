'use strict';
/* 「一次性填成全对」（seedAllCorrect）行为回归。
 *
 * 场景（Tim 2026-12-14 明确要求）：学生在本站之前就把专项训练做完了，
 * 要的是进度和正确率都按「做完且全对」算。
 * 关键不变量：
 *   · 写进去的每个输入都必须真的被判分器判对（不是硬塞 correct:true）；
 *   · 不写 wrongLog —— 错题本不该多出没做过的题；
 *   · 每条作答带 seed:1，撤销只删自己造的，学生真做过的作答绝不动；
 *   · 任何一个板块只要有一道凑不出可判对的输入，就整体不写（不留半真半假）。
 * 这里跑真实 app-core 的磁盘读写路径。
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

test('16 个 Topic 一次填成全对：正确率 100%，且每条输入都过判分器', async () => {
  const { A } = boot({ sections: {} });
  const r = await A.markAllCorrectMany(TOPICS, true);
  assert.deepEqual(r.failed, [], '这些 Topic 里有板块凑不出可判对的输入');
  assert.equal(r.done.length, TOPICS.length);

  TOPICS.forEach(s => {
    const st = A.stats(s);
    assert.equal(st.answered, st.total, s + ' 没有全部作答');
    assert.equal(st.correct, st.total, s + ' 不是全对');
    assert.equal(st.accuracy, 100, s + ' 正确率不是 100%');
    assert.equal(st.completed, true);
  });
});

test('填进去的字符串必须真的判对，不是硬塞 correct:true', async () => {
  const { A } = boot({ sections: {} });
  await A.markAllCorrect('1.7.T1', true);
  const seeded = A.CATALOG['1.7.T1'].map(q => ({ q, a: A.secState('1.7.T1', false).answers[q.id] }));
  assert.ok(seeded.length > 0);
  seeded.forEach(({ q, a }) => {
    assert.equal(A.isCorrect(q, a.v), true, q.id + ' 的种子答案「' + a.v + '」判分器判错');
    assert.equal(a.seed, 1, '没有 seed 标记，撤销时就分不清真假作答');
  });
});

test('填全对不往错题本里塞题', async () => {
  const { A } = boot({ sections: {} });
  await A.markAllCorrectMany(TOPICS, true);
  const st = A.secState('3.6.T6', false) || {};
  assert.deepEqual(Object.keys(st.wrongLog || {}), []);
  assert.equal(A.wrongList().filter(w => TOPICS.indexOf(w.sec) >= 0).length, 0);
});

test('交卷锁定生效：填完的板块显示已完成，且不能再被改答案', async () => {
  const { A } = boot({ sections: {} });
  await A.markAllCorrect('1.7.T2', true);
  const st = A.secState('1.7.T2', false);
  assert.equal(st.submitted, true, '没有交卷标记，磁贴会显示「进行中」而不是「已完成」');
  const q = A.CATALOG['1.7.T2'][0];
  assert.equal(A.setAnswer('1.7.T2', q.id, q.type === 'mcq' ? 'Z' : '99999'), null, '已交卷板块的答案必须锁死');
});

test('撤销只删种子作答：学生真做过的答案原样保留', async () => {
  const { A } = boot({ sections: {} });
  const sec = '3.6.T8';
  const qs = A.CATALOG[sec];
  /* 先真做一道（记录为真实作答，无 seed） */
  A.setAnswer(sec, qs[0].id, qs[0].type === 'mcq' ? qs[0].answer : String(qs[0].value));
  const real = A.secState(sec, false).answers[qs[0].id];
  assert.ok(!real.seed);

  await A.markAllCorrect(sec, true);
  const removed = await A.markAllCorrect(sec, false);
  assert.ok(removed >= 1);
  const after = A.secState(sec, false).answers[qs[0].id];
  assert.ok(after, '撤销把学生真实作答一起删了');
  assert.equal(after.v, real.v);
  assert.ok(!A.secState(sec, false).submitted, '撤销后应解锁');
});

test('凑不出可判对输入的板块整体不写（不留半真半假）', async () => {
  const { A } = boot({ sections: {} });
  assert.equal(await A.markAllCorrect('9.9.T99', true), null);
});

test('全站每个有题的板块都能被填成全对（判分口径改过之后也不许失效）', async () => {
  const { A } = boot({ sections: {} });
  const ids = A.SECS.filter(s => A.stats(s).total > 0);
  assert.ok(ids.length > 30, '板块数不对，这条守卫等于没跑');
  const failed = [];
  for (const s of ids) {
    const r = await A.markAllCorrect(s, true);
    if (!r || r.ok === false) failed.push(s + (r && r.missing ? ':' + r.missing.join('/') : ''));
  }
  assert.deepEqual(failed, [], '这些板块凑不出全对输入：' + failed.join(', '));
});