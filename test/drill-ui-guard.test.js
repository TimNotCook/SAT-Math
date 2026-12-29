/* app-ui.js 弱网/首屏截断没加载时，drill 页不能整页初始化中断；
   另一个旧 bug 是关闭计算器时查 window.U，而 app-ui 暴露的是 window.TD_UI，
   导致切到不允许计算器的单元练习后，已打开的计算器留在屏幕上。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const JS = fs.readFileSync(path.join(__dirname, '..', 'drill.js'), 'utf8');

test('练习页 bindTools 前检查 TD_UI 是否存在', () => {
  assert.match(JS, /if \(U && typeof U\.bindTools === 'function'\) \{[\s\S]*?U\.bindTools\(/,
    'app-ui 缺失时 drill 初始化会在 U.bindTools 处抛错');
});

test('关闭计算器走 TD_UI 的 closeCalculator，不再查不存在的 window.U', () => {
  assert.doesNotMatch(JS, /window\.U\s*&&/, '还在用 window.U 作判断；app-ui 只暴露 window.TD_UI');
  assert.match(JS, /if \(!allow\) \{[\s\S]*?if \(U && typeof U\.closeCalculator === 'function'\)/,
    '没有用 TD_UI.closeCalculator 关闭已打开的计算器');
});

test('练习页保存失败时提示一次，不把 A.save() 当永远成功', () => {
  assert.match(JS, /function saveDrill\(\) \{[\s\S]*?var ok = A\.save\(\);[\s\S]*?进度保存失败/, 'A.save() 失败仍静默，刷新后作答丢失');
});

test('交卷标记写盘失败时不跳成绩页，写成后等大仓库落盘再跳', () => {
  assert.match(JS, /if \(!saveDrill\(\)\) \{[\s\S]*?st\.submitted = false;[\s\S]*?return;[\s\S]*?gotoAfterFlush\(resultUrl\(section\)\)/, '交卷写盘失败仍跳到读旧盘的成绩页，页面会显示这一节没交');
  /* 跳转前必须等 IndexedDB 队列落盘：一卸载事务就被掐，成绩页读回旧状态再存一遍，
     这一节会被写回「没交卷、可改答案」。 */
  assert.match(JS, /function gotoAfterFlush\(url\) \{[\s\S]*?location\.href = url;[\s\S]*?TD_BIG\.flush\(\)/, '交卷/重做没有等落盘就跳转，返回键后仍可能变回可编辑');
});

test('练习页保存状态必须反映 saveDrill 真实结果', () => {
  assert.match(JS, /function setSaved\(\) \{[\s\S]*?var ok = saveDrill\(\);[\s\S]*?保存失败：本地存储不可写/, 'setSaved 仍无条件写「已保存到此设备」');
});

test('最后一题的「下一题」在英文模式变成 Check your work，读屏标签同步', () => {
  assert.match(JS, /var en = EN_LANG\(\);[\s\S]*?label: en \? 'Check your work' : '检查作答'/, '最后一题的按钮文案仍固定中文');
  assert.match(JS, /button\.setAttribute\('aria-label', label\)/, '可见文字改了但 aria-label 没同步');
});
