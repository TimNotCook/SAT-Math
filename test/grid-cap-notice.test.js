/* 答题卡 5 格截断必须给提示（不能静默改掉学生输入）。
 *
 * 实证：模块里输入 "14.666"，capGrid 会截成 "14.66"（5 格），页面没有任何
 * 提示，判分时按 14.66 算 —— 学生看到的是自己打的 14.666，结果却错。
 * 修法是在截断时复用既有 #gridWarn 说明一句。这里锁源码，防止被改回静默。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('drill.js：截断时补 #gridWarn 说明', () => {
  const s = read('drill.js');
  assert.match(s, /v !== raw && gridWarn\.hidden/);
  assert.match(s, /答题卡只有 5 格/);
});

test('exam.js：单空截断有中英提示', () => {
  const s = read('exam.js');
  const hits = s.split('Extra characters were dropped').length - 1;
  assert.ok(hits >= 1, `found ${hits}`);
});

test('exam.js：两空截断也提示', () => {
  const s = read('exam.js');
  assert.match(s, /Each box holds 5 characters/);
});
