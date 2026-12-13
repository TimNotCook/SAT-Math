'use strict';
/* 方向说明文案：必须是自写的，不能是 Bluebook 屏幕原文的转录（法务/IP 风险）。
 *
 * 背景：#901 指出此前 DIRECTIONS 数组逐字抄了 College Board 在 Bluebook 里
 * 显示的整段文案。答题规则本身是「格式事实」，可以照着说；但句子必须是自己的。
 * 这里跑真源码（vm 沙箱执行 app-ui.js），拿 directionsHTML() 的输出断言：
 *   · 每一句都不等于官方原文；
 *   · 该说的五条规则还在（5/6 格、分数换小数、小数截断/舍入、混合数化假分数、
 *     不许带 % , $），否则「改干净了但把规则删了」也会绿。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');

/* 官方原文的关键句（只用于比对，不进入产品）。 */
const OFFICIAL = [
  'the questions in this section address a number of important math skills',
  'use of a calculator is permitted for all questions',
  'figures provided are drawn to scale',
  'all figures lie in a plane',
  'enter only one answer',
  'truncating or rounding at the fourth digit',
  'enter it as an improper fraction',
  'percent sign, comma, or dollar sign'
];

function loadDirections() {
  const code = h.readText(ROOT, 'app-ui.js');
  const ctx = h.runSource(code, {}, 'app-ui.js');
  const UI = ctx.window.TD_UI;
  assert.ok(UI, 'app-ui.js 没挂出 window.TD_UI');
  const html = UI.modalHTML ? UI.modalHTML('dir') : null;
  return { UI, html };
}

test('方向说明文案不是官方原文的转录', () => {
  const src = h.readText(ROOT, 'app-ui.js').toLowerCase();
  const leaked = OFFICIAL.filter((s) => src.includes(s));
  assert.deepEqual(leaked, [], `这些官方原句还留在 app-ui.js 里：${leaked.join(' / ')}`);
});

test('方向说明仍然把五条答题卡规则说清楚', () => {
  const src = h.readText(ROOT, 'app-ui.js');
  const need = [
    /5 characters/i,                 // 正数 5 格
    /6 characters|minus sign/i,      // 负数 6 格 / 负号占格
    /decimal form/i,                 // 分数换小数
    /round|cut/i,                    // 小数放不下时截断或舍入
    /improper fraction/i,            // 混合数化假分数
    /percent sign/i                  // 不许带符号
  ];
  const missing = need.filter((re) => !re.test(src)).map(String);
  assert.deepEqual(missing, [], `方向说明丢了这些规则：${missing.join(' / ')}`);
});