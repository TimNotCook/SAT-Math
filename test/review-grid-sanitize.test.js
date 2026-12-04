/* 复查页口径（2026-12-04 对齐 Bluebook）：
   复查屏只做题号网格 + 跳转回看，不在网格内嵌作答控件；改答案必须回到答题页。
   清洗/校验口径（capGridText / gridTextOk）仍由答题页共用，不能因为复查页
   拆掉内嵌框就把统一清洗函数一起删掉。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('填空清洗只有一个口径，答题页共用 capGridText / gridTextOk', () => {
  assert.match(SRC, /const capGridText = v =>/, '缺少统一的 capGridText');
  assert.match(SRC, /const gridTextOk = s =>/, '缺少统一的 gridTextOk');
  assert.ok((SRC.match(/capGridText/g) || []).length >= 2, '答题页没有共用 capGridText');
});

test('复查页是题号网格，不渲染内嵌作答控件', () => {
  /* 抽出 renderReview 函数体，确认里面不再拼 miniopts 字母钮或 gridmini 填空框 */
  const body = SRC.slice(SRC.indexOf('function renderReview()'), SRC.indexOf('function renderSubmit()'));
  assert.ok(body.length > 0, '找不到 renderReview');
  assert.ok(!/miniopts/.test(body), '复查页仍内嵌 A/B/C/D 字母钮');
  assert.ok(!/gridmini/.test(body), '复查页仍内嵌填空输入框');
  assert.ok(!/<input/.test(body), '复查页仍内嵌可编辑输入框');
});

test('复查网格按钮只负责跳转回看', () => {
  const body = SRC.slice(SRC.indexOf('function renderReview()'), SRC.indexOf('function renderSubmit()'));
  assert.match(body, /data-go=/, '复查格缺少跳转目标');
  assert.match(body, /setStage\('answer'\)/, '点击复查格没有回到答题页');
});
