/* 题干不变量：每一道题都必须能渲染出题干。
   2026-12-05 事故：构建脚本假设 text.js 已 1307/1307 带 stem，直接删掉
   questions.js 的 stem；而 text.js 早被精简到只剩 196 条 stem，
   结果重新构建后 1111 道题（85%）在页面上变成「题干文字暂缺。」。
   这条测试盯源数据：text.stem || q.stem 至少一处非空，覆盖不全就 FAIL。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

function load(rel, name) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const win = {};
  new Function('window', src)(win);
  assert.ok(win[name], name + ' 未定义：' + rel);
  return win[name];
}

test('题干覆盖：每题 text.stem 或 q.stem 至少一处非空', () => {
  const bank = load('data/questions.js', 'TD_BANK');
  const text = load('data/text.js', 'TD_TEXT');
  const questions = bank.questions || [];
  assert.ok(questions.length > 1000, '题库题量异常：' + questions.length);
  const missing = questions
    .filter((q) => !String(((text[q.id] || {}).stem || q.stem || '')).trim())
    .map((q) => q.id);
  assert.deepStrictEqual(missing, [], '这些题没有题干：' + missing.slice(0, 10).join(','));
});
