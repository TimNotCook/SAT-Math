/* 05-001/002/004/006/007/008：模态焦点闭环、弹窗 dvh、暗色正确色、导航可发现性、公告持久化。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('05-001 弹窗保存焦点并做 Tab 首尾回绕，关闭后归还', () => {
  const s = root('app-ui.js');
  assert.match(s, /modalAnchor = document\.activeElement/, '没有保存打开前的焦点');
  const tab = s.slice(s.indexOf("if (e.key !== 'Tab')"), s.indexOf("if (e.key !== 'Tab')") + 500);
  assert.ok(tab.includes('first.focus()') && tab.includes('last.focus()'), '没有 Tab 首尾回绕');
  assert.match(s, /function closeModal\(\)[\s\S]{0,220}?modalAnchor\.focus\(\)/, '关闭后没有归还焦点');
});

test('05-002 计算器支持 Esc、焦点归还，窄屏改底部抽屉', () => {
  const js = root('app-ui.js');
  const css = root('bluebook.css');
  assert.match(js, /if \(e\.key === 'Escape'\) \{ closeCalculator\(\); return; \}/, '计算器没有 Esc 关闭');
  assert.match(js, /calcAnchor = document\.activeElement/, '计算器没有记录打开前焦点');
  assert.match(js, /calcAnchor\.focus\(\)/, '计算器关闭后没有归还焦点');
  assert.match(css, /@media \(max-width:980px\)[\s\S]{0,300}?\.bb-calc-panel\{left:8px!important;right:8px!important;top:auto!important/, '窄屏没有把计算器改成底部抽屉');
  assert.match(css, /body\.bb-calc-open \.exam-main\{padding-bottom:calc\(42dvh/, '正文没有为底部抽屉留出空间');
});

test('05-004 主弹窗有 dvh 兜底', () => {
  assert.match(root('bluebook.css'), /\.bb-modal\{[^}]*max-height:86vh;max-height:86dvh/, 'bb-modal 仍只写 vh');
});

test('05-006 暗色 --ok 不再与 --ink-2 同值', () => {
  const s = root('glass.css');
  assert.match(s, /--ink-2:#c8c8cc;/, '测试前提变了：--ink-2 不再是 #c8c8cc');
  assert.ok(!/--ok:#c8c8cc/.test(s), '暗色 --ok 仍是主文字灰');
  assert.match(s, /--ok:#7ee2a8/, '暗色正确色不是可辨的浅绿');
});

test('05-007 触屏导航保留可见滚动提示', () => {
  const s = root('bluebook.css');
  assert.match(s, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]{0,350}?scrollbar-width:thin/, '粗指针下仍隐藏滚动条');
  assert.match(s, /::-webkit-scrollbar\{display:block;height:4px\}/, 'WebKit 仍把滚动条设成 none');
});

test('05-008 公告关闭状态持久化且热区 ≥40px', () => {
  const css = root('site-chrome.css');
  const js = root('site-chrome.js');
  assert.match(css, /\.td-notice-x \{[\s\S]{0,80}?width: 44px; height: 44px;/, '公告关闭热区仍小于 40px');
  assert.match(js, /td:notice-dismissed:v1/, '没有持久化已关闭公告');
  assert.match(js, /localStorage\.getItem\(dismissKey\) === fingerprint/, '重进页面没有跳过同一条公告');
});
