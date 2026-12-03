/* 02-005：模块二自适应路由不能把“题库里找不到的题”算成答错。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('路由样本剔除缺题，不把 undefined 送进 grade', () => {
  assert.match(SRC, /function module2Path\(\)/, '缺少统一的路由统计函数');
  assert.match(SRC, /if \(!q\) \{ missing\+\+; continue; \}/, '缺题仍被计入样本');
  assert.match(SRC, /gradeable\+\+;/, '没有统计可判定题数');
  assert.ok(!/C\.grade\(byId\(inst\.id\)/.test(SRC), '仍把 byId 可能返回 undefined 的题直接判分');
});

test('可判定样本按比例折算，缺题不稀释正确率', () => {
  assert.match(SRC, /Math\.round\(\(correct \/ gradeable\) \* S\.m1Size\)/, '没有按可判定样本折算');
  assert.match(SRC, /missing, scaled/, '路由结果没有记录缺题数');
});

test('进入模块二和提前交卷共用同一路由函数', () => {
  assert.match(SRC, /function enterModule2\(\)[\s\S]{0,220}?const path = module2Path\(\);/, '进入模块二没有用统一路由');
  assert.match(SRC, /if \(MODE === 'mock' && S\.module === 1 && S\.m2Options\)[\s\S]{0,160}?const path = module2Path\(\);/, '提前交卷仍走旧路由循环');
});
