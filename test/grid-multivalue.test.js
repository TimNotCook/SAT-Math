/* 01-005/006：一道 grid 题若有多个合法值，判分必须全部接受，不能只看 value 首值。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'grade-core.js'));
require(path.join(__dirname, '..', 'data/questions.js'));
require(path.join(__dirname, '..', 'data/text.js'));
const G = global.window.TDGrade;
const bank = global.window.TD_BANK.questions;
const text = global.window.TD_TEXT;

test('R04-082 的 6 个合法写法全部判对', () => {
  const q = bank.find(x => x.id === 'R04-082');
  for (const v of ['10/3', '3.33', '15/4', '3.75', '25/6', '4.17']) {
    assert.equal(G.isCorrect(q, v, text[q.id]), true, '合法值被判错：' + v);
  }
  assert.equal(G.isCorrect(q, '3.5', text[q.id]), false, '范围外值被判对');
});

test('多值答案不是只取 value 第一个数', () => {
  const q = bank.find(x => x.id === 'R04-082');
  const accepted = G.acceptedValues(q);
  assert.ok(accepted.length >= 5, '解析出的可接受值不足：' + accepted.length);
});
