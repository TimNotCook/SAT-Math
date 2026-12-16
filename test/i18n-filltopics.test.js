'use strict';
/* 抽查起始页「涵盖考点」会把 topic 里的「（填空）」剥掉再显示；剥掉后的名字
   若没有英文词条，英文界面就会漏出中文（线上 320 实测到「表格求百分比」）。
   这里直接调 i18n 的真实翻译函数，断言英文界面拿到的是英文、且关键词对得上。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const i18n = require(path.join(__dirname, '..', 'i18n.js'));

const pairs = [
  ['三角形内角与图形求角', /triangle angles/i],
  ['平行线被截线所截求角', /angles from parallel lines/i],
  ['直线方程与夹角参数', /line equation and angle parameters/i],
  ['平行线与垂直', /parallel and perpendicular lines/i],
  ['表格求百分比', /percent from a table/i],
  ['频数表求中位数', /median from a frequency table/i],
];

for (const [zh, en] of pairs) {
  test(`剥掉（填空）后仍有英文：${zh}`, () => {
    const out = i18n.t(zh);
    assert.notEqual(out, zh, `「${zh}」在英文界面会原样漏出中文`);
    assert.doesNotMatch(out, /[\u4e00-\u9fff]/, `「${zh}」的译文仍含汉字：${out}`);
    assert.match(out, en, `「${zh}」的英文关键词对不上：${out}`);
  });
}
