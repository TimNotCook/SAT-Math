'use strict';
/* analysis 的作答归一化：成绩记录里的 given 可能是对象/数组（云端合并/旧版本）。
   这类值必须按「未作答」处理，不能 String 成 [object Object] 后被判成概念错。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = { TD_TEXT: {} };
window.window = window;
require('../analysis.js');
const AN = window.TD_ANALYSIS;

test('对象/数组作答 → 未作答，不误判为知识点概念错', () => {
  assert.equal(AN.analyze({ type: 'grid' }, { x: 1 }).type, 'blank');
  assert.equal(AN.analyze({ type: 'grid' }, ['A']).type, 'blank');
});

test('真正的字符串答案仍走正常分析', () => {
  assert.notEqual(AN.analyze({ type: 'grid', value: 5 }, '6').type, 'blank');
});

test('aggregate 不把 correct:"false" 的题目当成已答对而跳过', () => {
  const groups = AN.aggregate([{ id: 'q-a', correct: 'false', given: 'B' }], [{ id: 'q-a', type: 'mcq', answer: 'A' }], {});
  assert.ok(groups.length >= 1, '字符串 false 的错题被漏掉');
});

test('aggregate 把 correct:"True" 当已答对跳过，不误算成错题', () => {
  const groups = AN.aggregate(
    [{ id: 'q-b', correct: 'True', given: 'A' }],
    [{ id: 'q-b', type: 'mcq', answer: 'A' }], {}
  );
  assert.equal(groups.length, 0, '大写 True 的答对题被算成错题');
});

test('错因标题不重复题号尾巴（中英两种 topic 写法）', () => {
  for (const topic of ['1.1 Linear Equations · Question 3', '1.1 一次方程 · 第 3 题']) {
    const r = AN.analyze({ type: 'mcq', topic, answer: 'B' }, 'A', {});
    assert.ok(!/Question\s*\d+|第\s*\d+\s*题/.test(r.title), `错因标题残留题号：${r.title}`);
  }
});

test('填空错因优先展示精确分数，不印十六位浮点', () => {
  const q = { type: 'grid', answer: '67/3', value: 22.333333333333332, section: '1.1', topic: '1.1 函数图像' };
  const r = AN.analyze(q, '7');
  assert.ok(r.cause.includes('67/3'), `错因没带精确答案：${r.cause}`);
  assert.ok(!/\d+\.\d{6,}/.test(r.cause), `错因印出长浮点：${r.cause}`);
});

test('倍数归因里的比值最多两位小数', () => {
  const q = { type: 'grid', answer: '17/4', value: 4.25, section: '1.2', topic: '1.2 一元线性方程' };
  const r = AN.analyze(q, '8.4');
  assert.ok(r.cause.includes('倍'), `没走倍数归因：${r.cause}`);
  assert.ok(!/\d+\.\d{6,}/.test(r.cause), `倍数文案印出长浮点：${r.cause}`);
});

test('2.7.T21 概率题归概率建议，不误配 T22 误差范围', () => {
  const q = { type: 'grid', answer: '23/60', value: 23 / 60, section: '2.7.T21', topic: '专项练习 · Topic 21' };
  const r = AN.analyze(q, '99');
  assert.ok(r.fix.includes('概率'), `T21 没落到概率建议：${r.fix}`);
  assert.ok(!/误差范围|样本推断/.test(r.fix), `T21 错配成误差范围建议：${r.fix}`);
});

test('题库有专属 hint 时，解析直接用本题解法，不套板块套话', () => {
  const q = { type: 'grid', answer: '42', value: 42, section: '2.7.T21', topic: '专项练习 · Topic 21',
    hint: '9/30 总数 97 million，MTN 占比 0.43：p = 97 × 0.43 = 41.71，四舍五入 ≈ 42。' };
  const r = AN.analyze(q, '46');
  assert.equal(r.fix, q.hint, `fix 没优先用专属 hint：${r.fix}`);
});
