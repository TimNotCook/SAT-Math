/* 02-007：题型以 q.type 为权威，不能因为 answer 是单个 A-D 就反推成选择题。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'grade-core.js'), 'utf8');
const sandbox = { window: {}, Math, Number, String, Object, Array, RegExp };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const G = sandbox.TDGrade;

test('grid 题即使 answer 是 A，也不能把字母 A 判对', () => {
  assert.strictEqual(G.isCorrect({ type: 'grid', answer: 'A', value: '5' }, 'A'), false,
    'grid 题输入 A 被判对，题型字段被答案形状架空');
  assert.strictEqual(G.isCorrect({ type: 'grid', answer: 'A', value: '5' }, '5'), true,
    'grid 题的合法数值没有被判对');
});

test('mcq 题只比对选项，不因 answer 为空而猜填空', () => {
  assert.strictEqual(G.isCorrect({ type: 'mcq', answer: 'A' }, 'A'), true);
  assert.strictEqual(G.isCorrect({ type: 'mcq', answer: 'A' }, '5'), false);
  assert.strictEqual(G.isCorrect({ type: 'mcq', answer: '' }, 'A'), false);
});

test('未知题型不静默判对', () => {
  assert.strictEqual(G.isCorrect({ type: 'mystery', answer: 'A', value: '5' }, 'A'), false);
  assert.strictEqual(G.isCorrect({ type: 'mystery', answer: 'A', value: '5' }, '5'), false);
});
