/* 循环小数「填满格」豁免（grading core）。
 *
 * 起因：14 2/3 这类答案在题库里存成浮点 14.666666666666666，判分把它当
 * 「无限小数」，要求学生至少写 3 位小数；但答题卡只有 5 格，14.666 是 6
 * 字符根本打不进去，学生唯一能写的是 14.67 —— 于是「按标准答案写成
 * 5 格最精确形式」被判错。CB 规则允许填满格的舍入写法。
 * 这里锁住两边：填满格放行，没填满的偷懒写法（.66 / .67）仍然判错。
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
test('2/3 学生填 .666（3 位小数）判对', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.666'), true);
});
test('2/3 学生填 .66（没填满格）仍判错', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.66'), false);
});
test('2/3 学生填 .67（4 格没填满）仍判错', () => {
  assert.equal(G.isCorrect(q('0.6666666666666666'), '.67'), false);
});
test('-5/9 学生填 -.556 判对', () => {
  assert.equal(G.isCorrect(q('-0.5555555555555556'), '-.556'), true);
});
test('填满格豁免不放过超容差的数：14.67 对 14.2 仍判错', () => {
  assert.equal(G.isCorrect(q('14.2'), '14.67'), false);
});
