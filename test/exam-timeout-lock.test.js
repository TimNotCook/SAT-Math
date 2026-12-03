/* 02-004：后台节流/锁屏回来后，任何作答写入前都必须先按绝对截止时间判定；
   已超时就不能再改答案，模块一到点也不能继续答模块一。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('isLocked 在写入前补做超时判定', () => {
  assert.match(SRC, /const isLocked = uid => \{[\s\S]{0,260}?C\.sessionTimeout\(S, Date\.now\(\)\)/, 'isLocked 不看绝对截止时间');
  assert.match(SRC, /timeout === 'module1'[\s\S]{0,80}?tick\(\); return true;/, '模块一到点没有立即推进');
  assert.match(SRC, /timeout === 'total'[\s\S]{0,80}?finalize\(true, 'time'\); return true;/, '整卷到点没有立即交卷');
});
