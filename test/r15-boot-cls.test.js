'use strict';
/* 2026-12-06 慢网 CLS 回归：真实 1.6Mbps/150ms 下测到
   练习答题页 CLS 0.85、模考开场 0.25、错题页 0.16。
   根因是 CSS 未生效就撤首屏门控、练习页被隐藏父级里的子 <main> 骗过，
   以及意见箱脚本在 CSS 前把浮层插进普通文档流。这里锁住四处修复。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('样式加载器真的会在 link load 后广播就绪', () => {
  const listeners = {};
  const events = [];
  const link = {
    sheet: null,
    media: 'print',
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const fakeWindow = {
    __TD_STYLES_READY: undefined,
    addEventListener() {},
    dispatchEvent: e => events.push(e.type)
  };
  const sandbox = {
    window: fakeWindow,
    document: {
      documentElement: { classList: { remove() {} } },
      querySelectorAll: () => [link]
    },
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout() {},
    console
  };
  vm.runInNewContext(read('styles-loader.js'), sandbox);
  assert.strictEqual(fakeWindow.__TD_STYLES_READY, false);
  listeners.load();
  assert.strictEqual(fakeWindow.__TD_STYLES_READY, true);
  assert.deepStrictEqual(events, ['td:styles-ready']);
  assert.strictEqual(link.media, 'all');
});

test('首屏骨架必须等样式就绪，且只认真正激活的练习视图', () => {
  const js = read('boot-skeleton.js');
  assert.match(js, /__TD_STYLES_READY\s*===\s*false\)\s*return false/);
  assert.match(js, /\['questionView',\s*'resultView',\s*'checkView',\s*'selectView',\s*'unitView',\s*'specialView'\]/);
  assert.match(js, /textContent \|\| ''\)\.trim\(\)\.length > 30/,
    '门控期间 innerText 为空，必须用 textContent');
});

test('模考撤门控统一走 releaseGate，不直接删 td-preload', () => {
  const js = read('exam.js');
  assert.match(js, /function releaseGate\(\)/);
  assert.match(js, /window\.__TD_STYLES_READY !== false/);
  assert.match(js, /link\.media === 'print'/);
  assert.strictEqual((js.match(/document\.documentElement\.classList\.remove\('td-preload'\)/g) || []).length, 1,
    '只允许 releaseGate 内部这一处删除');
  assert.match(js, /releaseGate\(\)/);
});

test('意见箱在 CSS 生效前不参与布局', () => {
  const js = read('feedback-box.js');
  assert.match(js, /btn\.style\.display = 'none'/);
  assert.match(js, /panel\.style\.display = 'none'/);
  assert.match(js, /getComputedStyle\(btn\)\.position/);
  assert.match(js, /getComputedStyle\(panel\)\.position/);
});

test('抽查开场考点清单不再用嵌套 aside 地标', () => {
  const js = read('exam.js');
  assert.match(js, /scope = document\.createElement\('div'\)/);
  assert.doesNotMatch(js, /scope = document\.createElement\('aside'\)/);
});

test('未成年人条款覆盖 COPPA 13 岁与 GDPR 16 岁两套口径', () => {
  const privacy = read('privacy.html');
  const terms = read('terms.html');
  for (const html of [privacy, terms]) {
    assert.match(html, /COPPA/);
    assert.match(html, /GDPR/);
    assert.match(html, /13/);
    assert.match(html, /16/);
  }
});
