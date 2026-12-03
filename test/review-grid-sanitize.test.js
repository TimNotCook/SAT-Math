/* 02-002：复查页迷你填空框不能再把原始输入直接写进答案。
   `5 meters`、`1,000`、`abc` 必须先过与作答页相同的清洗/校验；
   非法中间态（单独的负号、半个分数）不得落库。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('填空清洗只有一个口径，作答页和复查页共用', () => {
  assert.match(SRC, /const capGridText = v =>/, '缺少统一的 capGridText');
  assert.match(SRC, /const gridTextOk = s =>/, '缺少统一的 gridTextOk');
  assert.ok((SRC.match(/capGridText/g) || []).length >= 3, '复查页/作答页没有共用 capGridText');
});

test('复查页不再把 inp.value 原样落库', () => {
  assert.ok(!/S\.answers\[inp\.dataset\.uid\]\.v = inp\.value/.test(SRC), '复查页仍然直写原始输入');
  assert.match(SRC, /const v = capGridText\(raw\);/, '复查页没有调用 capGridText');
  assert.match(SRC, /if \(!valid\) return;\s*\n\s*S\.answers\[uid\]\.v = v; persist\(\);/, '非法中间态仍然落库');
});

test('复查页有格式反馈，非法值标红而不是静默接受', () => {
  assert.match(SRC, /gridmini-warn/, '复查页缺少格式提示容器');
  assert.match(SRC, /classList\.toggle\('is-invalid', !valid\)/, '复查页没有标红非法值');
});
