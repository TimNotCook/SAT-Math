/* test/result-count-fraction.test.js — 成绩页题数/答对数必须是整数
 *
 * 2026-12-11：这些口径从「grep exam.js 里的变量名」改成喂坏数据看结论。
 * 原来断言 `const rTotal = countNum(r.total)` 是否存在，一旦这段逻辑搬进
 * grade-explain.js（成绩页与记录页共用），字符串消失但行为完全正确，测试却红——
 * 这正是静态断言挡不住重构、也挡不住真 bug 的原因。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const X = require(path.join(ROOT, 'grade-explain.js'));

const detail = (n, right) => Array.from({ length: n }, (_, i) => ({ id: 'Q' + i, correct: i < right, given: 'A' }));

test('成绩页 total/correct 走整数口径，小数不直接进「correct / total」', () => {
  const f = X.facts({ mode: 'quiz', total: 22.5, correct: 10.9, detail: detail(22, 11) });
  assert.strictEqual(f.total, 22, '22.5 会印成「10.9 / 22.5」');
  assert.strictEqual(f.correct, 11, '10.9 没有按明细兜底');
  assert.ok(Number.isInteger(f.pct), '正确率必须取整');
  assert.strictEqual(f.pct, 50);
});

test('成绩页换算分/原始分：小数一律当坏值，不印 555.5 / 3.7', () => {
  assert.strictEqual(X.scaledOf({ estimate: { scaled: 555.5 } }), null);
  assert.strictEqual(X.rawOf({ estimate: { raw: 3.7 } }), null);
});

test('成绩页模考 total 999 封到 44，抽查封到 30', () => {
  assert.strictEqual(X.facts({ mode: 'mock', total: 999, correct: 30, detail: [] }).total, 44);
  assert.strictEqual(X.facts({ mode: 'quiz', total: 999, correct: 0, detail: [] }).total, 30);
});
