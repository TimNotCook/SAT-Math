/* 考场顶栏只能有一份实现，样式表必须按顺序同步加载。
   2026-12-04：app.css / bluebook.css 里叠了 34 条 :has(#stage-answer) 的
   height / min-height 补丁（66→84→62→50→46→92→100→104），互相 !important
   对砍，最后 104 那条赢：手机一条顶栏吃掉 104px，桌面标题被藏青缎带压掉半行。
   同时样式表用 preload+onload 异步切换，加载顺序不保证，谁覆盖谁看运气。
   这两条都是「看起来像私家网站」的根，这里锁死。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('app.css');
const BB = read('bluebook.css');
const CHROME = read('site-chrome.css');

test('app.css / bluebook.css 不再有考场顶栏的高度补丁', () => {
  assert.ok(!/\.exam-context\{[^}]*height:/.test(APP), 'app.css 里还有 .exam-context 高度补丁');
  assert.ok(!/\.exam-context\{[^}]*height:/.test(BB), 'bluebook.css 里还有 .exam-context 高度补丁');
  assert.ok(!/\.exam-clock-group\{[^}]*top:/.test(APP), 'app.css 里还有计时器定位补丁');
});

test('site-chrome.css 只有一套高度口径：桌面 60 / 手机 52', () => {
  const heights = CHROME.match(/\.exam-context\{height:\d+px!important/g) || [];
  assert.strictEqual(heights.length, 2, '应该是两条（桌面 + 手机断点内），实际 ' + heights.length);
  assert.match(CHROME, /body\.exam-page \.exam-context\{height:60px!important;min-height:60px!important/);
  assert.match(CHROME, /@media\(max-width:720px\)\{[\s\S]{0,200}?body\.exam-page \.exam-context\{height:52px!important;min-height:52px!important/);
});

test('PRACTICE TEST 藏青缎带不会回来', () => {
  assert.match(CHROME, /body\.exam-page \.exam-context::after\{content:none!important;display:none!important\}/);
  assert.ok(!/content:\s*"THIS IS A PRACTICE TEST"/.test(APP), 'app.css 不应再生成装饰带文案');
});

test('五页样式表同步加载，不靠 preload 抢顺序', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html']) {
    const html = read(f);
    assert.ok(!/rel="preload" as="style"/.test(html), f + ' 还在用 preload 异步切样式表');
    assert.match(html, /<link rel="stylesheet" href="site-chrome\.css/, f + ' 缺少同步加载的 site-chrome.css');
    const chrome = html.indexOf('site-chrome.css');
    const app = html.indexOf('app.css');
    assert.ok(app >= 0 && app < chrome, f + ' 里 site-chrome.css 必须在 app.css 之后');
  }
});

test('粗指针下考场翻页键仍是 44px 触控目标', () => {
  assert.match(APP, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]{0,400}?\.drill-page-button\{width:44px!important;min-width:44px!important;height:44px!important\}/);
});
