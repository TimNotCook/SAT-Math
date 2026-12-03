/* 02-006：双空题落库必须保留空段占位，不能 filter 掉后把 ",4" 变成 "4"。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('双空提交保留空段，不再过滤空字符串', () => {
  assert.ok(!/\.filter\(x => x !== ''\)\.join\(', '\)/.test(SRC), '双空提交仍在过滤空段');
  assert.match(SRC, /const parts = boxes\.map\(n => n\.value\.trim\(\)\);/, '双空提交没有保留原始分段');
  assert.match(SRC, /const v = any \? parts\.join\(','\) : '';/, '双空提交没有用逗号保留空位');
});

test('只填一空时提示漏填，并给空框标记', () => {
  assert.match(SRC, /const missing = any && parts\.some\(t => !t\);/, '没有计算漏填空位');
  assert.match(SRC, /还有一空没填；两空都填完才算作答/, '没有提示漏填');
  assert.match(SRC, /classList\.toggle\('is-missing'/, '空框没有视觉标记');
});
