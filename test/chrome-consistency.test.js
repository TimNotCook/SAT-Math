/* 全站骨架一致性守门（2026-12-04）
   ------------------------------------------------------------------
   这一组断言不是给某个功能用的，是给「别再长回私家园子」用的。
   每条都对应一次真实事故或一次实测出来的不一致：
   - 同一入口出现两遍（顶栏 + 页头按钮），用户不知道点哪个；
   - hidden 被某张表的 display:flex!important 顶回来，页面上留一个空药丸；
   - 窄屏六个中文标签放不下，第四项被切掉半个字；
   - 五个页面在同一宽度下出现三种左右留白和两种顶栏高度，换页就跳。
   改样式前先看这里：这些不变量是刻意固定的，不是随手写的。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGES = ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const chrome = read('site-chrome.css');

test('同一入口不许出现两遍：页面里不再手写「返回真题练习」按钮', () => {
  PAGES.forEach(f => {
    const s = read(f);
    assert.ok(!/>返回真题练习</.test(s), f + ' 又手写了一个返回入口，顶栏第一项就是它');
  });
  ['wrong-page.js', 'exam.js', 'history-page.js', 'jiangyi-page.js'].forEach(f => {
    assert.ok(!/backPractice/.test(read(f)), f + ' 还在给已删除的返回按钮接线');
  });
});

test('[hidden] 必须真的隐藏（挡住 display:flex!important 的反向覆盖）', () => {
  assert.match(chrome, /html body \[hidden\]\[hidden\][\s\S]{0,200}?display:none!important/,
    '缺这条兜底，任何 !important 的 display 都能把 hidden 元素放出来');
});

test('窄屏导航不截断：每个入口都有两字短标签，≤520 切换过去', () => {
  const nav = read('site-nav.js');
  const shorts = nav.match(/short: '/g) || [];
  assert.equal(shorts.length, 6, '六个入口都要有 short，否则窄屏必被切');
  assert.match(nav, /class="nav-short"/, '导航没输出短标签节点');
  assert.match(chrome, /@media\(max-width:520px\)\{[\s\S]{0,900}?\.nav-full\{display:none\}/);
  assert.match(chrome, /@media\(max-width:520px\)\{[\s\S]{0,900}?\.nav-short\{display:inline\}/);
});

test('手机端留白与顶栏高度只有一套（16px / 56px）', () => {
  assert.match(chrome, /@media\(max-width:720px\)\{[\s\S]{0,700}?padding:20px 16px 64px!important;box-sizing:border-box/,
    '五个页面的内容列要共用同一组内边距');
  assert.match(chrome, /height:56px!important;min-height:56px!important/, '顶栏高度必须固定，换页不许跳');
});

test('栏宽只有一个来源：--page-max 1160 / --read-max 860', () => {
  const app = read('app.css');
  assert.match(app, /--page-max:\s*1160px/);
  assert.match(app, /--read-max:\s*860px/);
  PAGES.forEach(f => {
    const s = read(f);
    assert.ok(!/max-width:\s*(1240|1120|1080|1040)px/.test(s), f + ' 又写死了一个页面级栏宽');
  });
});

test('空态面板同宽：错题页与记录页共用 760px', () => {
  assert.match(chrome, /body \.empty-panel,\s*body \.hist-empty\{[\s\S]{0,160}?max-width:760px!important/);
});

test('模考开场的旧参数栏已彻底移除（DOM 与 CSS 都不许回魂）', () => {
  assert.ok(!read('exam.html').includes('introParams'), 'exam.html 里又出现 #introParams');
  assert.ok(!read('app.css').includes('#introParams'), 'app.css 里又出现 #introParams 规则');
  assert.ok(!read('exam.js').includes("$('introParams')"), 'exam.js 还在操作 #introParams');
});
