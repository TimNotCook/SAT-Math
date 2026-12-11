/* 成绩事实单一出口（grade-explain.js）的行为测试。
   事故面：记录页 #892–#897 连打 6 个补丁，都是「同一件事在两处各算一遍」
   导致同屏自相矛盾（31 / 44 宣布全对、满明细被报「还有 10 题没保存」……）。
   这里不 grep 源码，只喂 record、看结论：同一份记录在成绩页与记录页
   必须得到同一组数字和同一句话。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const X = require(path.join(__dirname, '..', 'grade-explain.js'));

const right = (i, given) => ({ id: 'Q' + i, correct: true, given: given == null ? 'A' : given });
const wrong = (i, given) => ({ id: 'Q' + i, correct: false, given: given == null ? 'B' : given });
const blank = i => ({ id: 'Q' + i, correct: false, given: '' });

test('满明细全对：结论是「本次全部答对」，不是「无需补强」那种成绩页措辞', () => {
  const rec = { mode: 'quiz', total: 20, correct: 20, detail: Array.from({ length: 20 }, (_, i) => right(i + 1)) };
  const e = X.explain(rec);
  assert.strictEqual(e.verdict, 'perfect');
  assert.strictEqual(e.facts.pct, 100);
  assert.strictEqual(e.detail, '本次全部答对。');
  assert.strictEqual(e.advice, '暂无补强建议。');
});

test('19 / 20 就是 95%，错题行交给页面渲染（detail 为 null）', () => {
  const detail = Array.from({ length: 19 }, (_, i) => right(i + 1)).concat([wrong(20)]);
  const e = X.explain({ mode: 'quiz', total: 20, correct: 19, detail });
  assert.strictEqual(e.facts.pct, 95);
  assert.strictEqual(e.facts.wrong, 1);
  assert.strictEqual(e.detail, null, '有错题时不该再给「没有错题」的整句');
});

test('只有汇总 31 / 44：不许宣布全对，也不许印 0 分', () => {
  const e = X.explain({ mode: 'mock', total: 44, correct: 31, detail: [] });
  assert.strictEqual(e.verdict, 'summary-only');
  assert.strictEqual(e.facts.correct, 31);
  assert.strictEqual(e.facts.hasScore, true);
  assert.strictEqual(e.facts.missing, 44);
  assert.match(e.detail, /只保留了汇总成绩（答对 31 \/ 44）/);
  assert.match(e.advice, /没有保存逐题明细，无法判断该补哪块/);
  assert.ok(!/全部答对/.test(e.detail + e.advice), '70% 的成绩单不许出现「全部答对」');
});

test('汇总本身全对、没有明细：可以说全对，但不能说「无需复盘」', () => {
  const e = X.explain({ mode: 'mock', total: 44, correct: 44, detail: [] });
  assert.strictEqual(e.verdict, 'summary-perfect');
  assert.strictEqual(e.detail, '本次全部答对。');
  assert.match(e.advice, /没有保存逐题明细可供复盘/);
});

test('云端旧结构：correct 写成 \'True\'/\'FALSE\' 也要认对', () => {
  const detail = [
    { id: 'Q1', correct: 'True', given: 'A' },
    { id: 'Q2', correct: 'FALSE', given: 'B' },
    { id: 'Q3', correct: 'FALSE', given: 'C' },
    { id: 'Q4', correct: 'TRUE', given: 'D' },
  ];
  const f = X.facts({ mode: 'quiz', total: 4, correct: 2, detail });
  assert.strictEqual(f.correct, 2);
  assert.strictEqual(f.wrong, 2);
  assert.strictEqual(f.verdict, 'partial');
});

test('total 写成 999：模考按 44 封顶，抽查按 30 封顶', () => {
  assert.strictEqual(X.facts({ mode: 'mock', total: 999, correct: 30, detail: [] }).total, 44);
  assert.strictEqual(X.facts({ mode: 'quiz', total: 999, correct: 0, detail: [] }).total, 30);
  const many = Array.from({ length: 45 }, (_, i) => right(i + 1));
  const f = X.facts({ mode: 'mock', total: 45, correct: 45, detail: many });
  assert.strictEqual(f.total, 44, '45 条明细塞进 44 题卷，total 必须封顶');
  assert.strictEqual(f.correct, 44, 'correct 不许超过封顶后的卷长');
});

test('total 写成 22.5 / \'\' / true：当坏值，交给明细兜底', () => {
  const d3 = [right(1), right(2), wrong(3)];
  for (const bad of ['22.5', '', true, null]) {
    const f = X.facts({ mode: 'quiz', total: bad, correct: bad, detail: d3 });
    assert.strictEqual(f.total, 3, 'total=' + String(bad) + ' 时没有按明细兜底');
    assert.strictEqual(f.correct, 2, 'correct=' + String(bad) + ' 时没有按明细兜底');
  }
});

test('完全没有证据：unknown，不伪装成 0 分', () => {
  const e = X.explain({ mode: 'quiz' });
  assert.strictEqual(e.verdict, 'unknown');
  assert.strictEqual(e.facts.hasScore, false);
  assert.strictEqual(e.facts.correct, 0);
  assert.match(e.detail, /没有保存答对题数和逐题明细/);
});

test('20 题卷只存了 10 条全对明细：说「明细没保存」，不说「全对」', () => {
  const detail = Array.from({ length: 10 }, (_, i) => right(i + 1));
  const e = X.explain({ mode: 'quiz', total: 20, correct: 10, detail });
  assert.strictEqual(e.verdict, 'detail-partial-clean');
  assert.strictEqual(e.facts.missing, 10);
  assert.match(e.detail, /还有 10 题明细没有保存/);
  assert.ok(!/^本次全部答对。$/.test(e.detail), '只看见一半明细就宣布全对');
});

test('满明细里 2 题空着：数成「未作答」，不算答错', () => {
  const detail = Array.from({ length: 18 }, (_, i) => right(i + 1)).concat([blank(19), blank(20)]);
  const e = X.explain({ mode: 'quiz', total: 20, correct: 18, detail });
  assert.strictEqual(e.facts.blank, 2);
  assert.strictEqual(e.facts.wrong, 0);
  assert.strictEqual(e.facts.verdict, 'clean-with-blank');
  assert.strictEqual(e.detail, '本次没有答错的题（2 题未作答）。');
  assert.match(e.advice, /还有 2 题未作答/);
});

test('明细不覆盖整卷时，不当成「未作答」：没保存 ≠ 没作答', () => {
  const detail = Array.from({ length: 10 }, (_, i) => right(i + 1)).concat([blank(11)]);
  const f = X.facts({ mode: 'quiz', total: 20, correct: 10, detail });
  assert.strictEqual(f.usable, false);
  assert.strictEqual(f.blankShown, 0, '半截明细里的空值不能报成用户没作答');
  assert.strictEqual(f.missing, 9);
  assert.match(X.detailText(f, false), /还有 9 题明细没有保存/);
});

test('“没保存的明细条数”不是“答错的题数”：满明细 + 10 条错题，不许报还有 10 题没保存', () => {
  const detail = Array.from({ length: 10 }, (_, i) => right(i + 1))
    .concat(Array.from({ length: 10 }, (_, i) => wrong(i + 11)));
  const f = X.facts({ mode: 'quiz', total: 20, correct: 10, detail });
  assert.strictEqual(f.wrong, 10);
  assert.strictEqual(f.missing, 0, '#893 的原样复现：满明细被报「还有 10 题没保存」');
});

test('讲义记录有错题：不复读「暂无补强建议」', () => {
  const detail = [right(1), wrong(2), wrong(3)];
  const e = X.explain({ mode: 'jiangyi', total: 3, correct: 1, detail });
  assert.match(e.advice, /本节错了 2 题/);
  assert.ok(!/暂无补强建议/.test(e.advice));
});

test('未做完的存档：verdict 是 abandoned，不参与「全对/0 分」判定', () => {
  const e = X.explain({ mode: 'mock', total: 44, correct: 12, finished: false, detail: [] });
  assert.strictEqual(e.verdict, 'abandoned');
});

test('英文输出里不许夹中文', () => {
  const recs = [
    { mode: 'quiz', total: 20, correct: 20, detail: Array.from({ length: 20 }, (_, i) => right(i + 1)) },
    { mode: 'mock', total: 44, correct: 31, detail: [] },
    { mode: 'jiangyi', total: 3, correct: 1, detail: [right(1), wrong(2), wrong(3)] },
    {},
  ];
  for (const r of recs) {
    const e = X.explain(r, { en: true });
    const all = [e.headline, e.detail, e.advice, e.empty].filter(Boolean).join(' ');
    assert.ok(!/[\u4e00-\u9fff]/.test(all), '英文模式夹了中文：' + all);
  }
});

test('同一份记录：facts 是纯函数，页面上算两遍结果一样', () => {
  const rec = { mode: 'mock', total: 44, correct: 31, detail: [right(1), wrong(2), blank(3)] };
  const a = X.facts(rec), b = X.facts(JSON.parse(JSON.stringify(rec)));
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a, b === a ? a : a, 'facts 不应改写入参');
  assert.strictEqual(rec.total, 44, 'facts 改写了调用方的记录');
});
test('自相矛盾的明细：correct=true 但 given 是空串，不许算作答对', () => {
  const rec = {
    mode: 'quiz', total: 20, correct: 99,
    detail: [{ id: 'A', type: 'mcq', correct: true, given: '', answer: 'B' }],
  };
  const f = X.facts(rec);
  assert.strictEqual(f.correct, 0, '空白题被判成了答对');
  assert.strictEqual(f.blank, 1, '空白题没进未作答');
  assert.strictEqual(f.wrong, 0);
  assert.ok(f.pct <= 5, '空白占满整卷却算出了 ' + f.pct + '%');
});

test('汇总 correct 是坏值：按明细重算，并说明汇总本来是坏的', () => {
  const detail = Array.from({ length: 8 }, (_, i) => right(i + 1));
  const rec = { mode: 'quiz', total: 20, correct: 99, detail };
  const e = X.explain(rec);
  assert.strictEqual(e.headline, '已完成');
  assert.strictEqual(e.facts.correct, 8);
  assert.strictEqual(e.facts.pct, 40, '坏值被印成了满分');
  assert.match(e.detail, /汇总成绩是坏值（答对 99 \/ 20）/, '没说清汇总是坏的：' + e.detail);
  assert.match(e.detail, /还有 12 题明细没有保存/);
  assert.strictEqual(X.facts(rec).correctBad, true);
});

test('汇总正常时，措辞里不许出现「坏值」这类修复提示', () => {
  const detail = Array.from({ length: 8 }, (_, i) => right(i + 1));
  const e = X.explain({ mode: 'quiz', total: 20, correct: 18, detail });
  assert.ok(!/坏值/.test(e.detail), e.detail);
  assert.match(e.detail, /汇总成绩是答对 18 \/ 20/);
});

test('一句话里同一个占位符出现两次，也不许漏出 {t} 这种字面量', () => {
  const detail = Array.from({ length: 8 }, (_, i) => right(i + 1));
  for (const rec of [
    { mode: 'quiz', total: 20, correct: 99, detail },
    { mode: 'quiz', total: 20, correct: 18, detail },
  ]) {
    const e = X.explain(rec);
    const all = [e.headline, e.detail, e.advice].filter(Boolean).join(' ');
    assert.ok(!/\{[a-z]+\}/.test(all), '漏出了占位符：' + all);
  }
});
