/* 02-008：防抄层只能挡题干/选项，不能把答案输入框里的粘贴也挡死。
   粘贴后仍由 input 事件走 capGridText 清洗，非法字符不会原样落库。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('答案输入框的 paste 被放行，题干/选项仍拦截', () => {
  assert.match(SRC, /const inAnswer = e\.target && e\.target\.closest &&[\s\S]{0,200}input\.editable|const inAnswer = e\.target && e\.target\.closest &&/, '没有识别答案输入框');
  assert.match(SRC, /if \(inAnswer && \(evt === 'paste' \|\| evt === 'selectstart'\)\) return;/, '答案框粘贴仍被 preventDefault');
  assert.match(SRC, /e\.preventDefault\(\); e\.stopPropagation\(\);/, '题干/选项的拦截被一起删掉了');
});

test('Ctrl+V 在答案框内不被 keydown 提前拦截', () => {
  assert.match(SRC, /const inAnswer = e\.target && e\.target\.closest &&[\s\S]{0,200}gridmini/, 'keydown 没有识别答案框');
  assert.match(SRC, /if \(mod && k === 'v' && inAnswer\) return;/, 'Ctrl+V 仍被 keydown 拦截');
});
