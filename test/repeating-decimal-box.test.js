/* 循环小数「填满格」规则（grading core，2026-12 起 100% 对齐 College Board）。
 *
 * 起因：14 2/3 这类答案在题库里存成浮点 14.666666666666666，答题卡只有 5 格，
 * 学生唯一能写的是 14.67 —— 「按标准答案写成 5 格最精确形式」必须判对。
 * 官方同时明确：.66 / .67 / .666（对 2/3）不认，因为没把格子用到该用的精度。
 * 所以这里锁四件事：填满格的截断/舍入放行、没填满的判错、等价写法放行、
 * 1% 相对容差已废止（-.556 对 -5/9 判错）。
 */
const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.window = {};
// eslint-disable-next-line no-eval
eval(fs.readFileSync(path.join(__dirname, '..', 'grade-core.js'), 'utf8'));
const G = global.window.TDGrade;

const q = (value) => ({ type: 'grid', value });

test('14 2/3（浮点存储）学生填 14.67 应判对', () => {
  assert.equal(G.isCorrect(q('14.666666666666666'), '14.67'), true);
});
test('10 1/3（浮点存储）学生填 10.33 应判对', () => {
  assert.equal(G.isCorrect(q('10.333333333333334'), '10.33'), true);
});
test('2/3 学生填 .666（4 格没填满）判错', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.666'), false);
});
test('2/3 学生填 0.666（补前导 0 填满 5 格）判对', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '0.666'), true);
});
test('2/3 学生填 .66 判错（官方 Examples 表明确不认）', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.66'), false);
});
test('2/3 学生填 .67 判错（官方 Examples 表明确不认）', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.67'), false);
});
test('-5/9 学生填 -.556 判错（正值才装得下 3 位）', () => {
  assert.equal(G.isCorrect(q('-0.5555555555555556'), '-.556'), false);
});
test('-5/9 学生填 -.5556 判对（6 格填满）', () => {
  assert.equal(G.isCorrect(q('-0.5555555555555556'), '-.5556'), true);
});
test('填满格豁免不放过超容差的数：14.67 对 14.2 仍判错', () => {
  assert.equal(G.isCorrect(q('14.2'), '14.67'), false);
});

/* 1% 容差已废止：这些「差 1% 左右」的短小数按官方口径一律判错。 */
for (const [key, entry] of [
  ['-0.5555555555555556', '-0.56'],
  ['0.030303030303030304', '0.03'],
  ['0.6896551724137931', '0.69'],
  ['-1.8888888888888888', '-1.89']
]) {
  test(`${entry} 对 ${key} 判错（1% 容差已废止）`, () => {
    assert.equal(G.isCorrect(q(key), entry), false);
  });
}
/* 同一批标准答案，学生按「填满格子」写就该判对。 */
for (const [key, entry] of [
  ['-0.5555555555555556', '-0.556'],
  ['0.030303030303030304', '0.0303'],
  ['0.6896551724137931', '0.6897'],
  ['-1.8888888888888888', '-1.889']
]) {
  test(`${entry} 对 ${key} 判对（填满格子）`, () => {
    assert.equal(G.isCorrect(q(key), entry), true);
  });
}
