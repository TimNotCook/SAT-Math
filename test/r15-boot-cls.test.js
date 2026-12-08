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

test('样式晚到会撤掉 4 秒兜底的白底黑字，主题不被永久锁死', () => {
  const listeners = {};
  const classes = new Set();
  const rootStyle = {}, bodyStyle = {};
  const attrs = { href: 'styles.css?v=abc' };
  const link = {
    sheet: null,
    media: 'print',
    getAttribute: k => attrs[k] || null,
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const fakeWindow = {
    __TD_STYLES_READY: undefined,
    addEventListener() {},
    dispatchEvent() {}
  };
  const sandbox = {
    window: fakeWindow,
    document: {
      documentElement: {
        classList: {
          add: c => classes.add(c),
          remove: c => classes.delete(c)
        },
        style: rootStyle
      },
      body: { style: bodyStyle },
      querySelectorAll: () => [link],
      addEventListener() {},
      dispatchEvent() {}
    },
    CustomEvent: class { constructor(type) { this.type = type; } },
    Event: class { constructor(type) { this.type = type; } },
    setTimeout() {},
    console
  };
  vm.runInNewContext(read('styles-loader.js'), sandbox);
  listeners.error();
  assert.strictEqual(fakeWindow.__TD_STYLES_READY, 'failed');
  assert.ok(classes.has('td-style-failed'));
  assert.match(attrs.href, /[?&]r=\d+/, 'CSS 失败后必须带新 query 补取一次，不能永久停在无样式');
  assert.strictEqual(rootStyle.background, '#fff');
  assert.strictEqual(bodyStyle.color, '#111');

  link.sheet = { cssRules: [{ cssText: 'x{}' }] };
  listeners.load();
  assert.strictEqual(fakeWindow.__TD_STYLES_READY, true);
  assert.ok(!classes.has('td-style-failed'), '晚到的 CSS 应撤掉失败样式类');
  assert.strictEqual(rootStyle.background, '', '晚到的 CSS 应撤掉根节点白底');
  assert.strictEqual(bodyStyle.background, '', '晚到的 CSS 应撤掉正文白底');
  assert.strictEqual(bodyStyle.color, '', '晚到的 CSS 应撤掉正文黑字');
});

test('首屏骨架必须等样式就绪，且只认真正激活的练习视图', () => {
  const js = read('boot-skeleton.js');
  assert.match(js, /__TD_STYLES_READY\s*===\s*false\)\s*return false/);
  assert.match(js, /\['questionView',\s*'resultView',\s*'checkView',\s*'selectView',\s*'specialView'\]/);
  assert.match(js, /textContent \|\| ''\)\.trim\(\)\.length > 30/,
    '门控期间 innerText 为空，必须用 textContent');
});

test('骨架的视口宽度必须在写 DOM 之前读取，不能在 innerHTML 后强制同步回流', () => {
  const js = read('boot-skeleton.js');
  const readAt = js.indexOf('var mob = window.innerWidth');
  const writeAt = js.indexOf('el.innerHTML =');
  assert.ok(readAt >= 0, '骨架需要按视口宽度选择尺寸');
  assert.ok(writeAt >= 0, '骨架仍然要写入卡片 DOM');
  assert.ok(readAt < writeAt, '宽度读取不能排在 innerHTML/style 写入之后');
  const body = js.slice(writeAt, js.indexOf('(function sizeSkeletonCard', writeAt));
  assert.doesNotMatch(body, /window\.innerWidth/, 'sizeSkeletonCard 内不能再读视口，否则会强制回流');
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

test('CSS 连续两次失败时给出可读提示，恢复后提示自动消失', () => {
  const listeners = {};
  const bars = [];
  const attrs = { href: 'styles.css?v=abc' };
  const link = {
    sheet: null,
    media: 'print',
    getAttribute: k => attrs[k] || null,
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const makeEl = tag => ({
    tagName: tag.toUpperCase(), style: {}, children: [], parentNode: null, id: '', textContent: '',
    setAttribute() {}, appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  });
  const body = {
    style: {},
    appendChild(el) { el.parentNode = body; bars.push(el); },
    removeChild(el) { const i = bars.indexOf(el); if (i >= 0) bars.splice(i, 1); el.parentNode = null; }
  };
  const fakeWindow = { __TD_STYLES_READY: undefined, addEventListener() {}, dispatchEvent() {} };
  const sandbox = {
    window: fakeWindow,
    location: { href: 'https://example.test/drill.html' },
    document: {
      documentElement: {
        classList: { add() {}, remove() {} },
        style: {},
        getAttribute: k => (k === 'lang' ? 'zh-CN' : null)
      },
      body,
      querySelectorAll: () => [link],
      createElement: makeEl,
      getElementById: id => bars.find(b => b.id === id) || null,
      dispatchEvent() {},
      addEventListener() {}
    },
    CustomEvent: class { constructor(type) { this.type = type; } },
    Event: class { constructor(type) { this.type = type; } },
    setTimeout() {},
    console
  };
  vm.runInNewContext(read('styles-loader.js'), sandbox);
  listeners.error();
  assert.strictEqual(bars.length, 0, '第一次失败只应静默重试，不该先打扰用户');
  listeners.error();
  assert.strictEqual(bars.length, 1, '重试也失败时必须给用户明确提示');
  assert.strictEqual(bars[0].id, 'tdStyleFailBar');
  assert.ok(bars[0].children.some(c => /样式加载失败/.test(c.textContent)), '提示必须是中文可读文案');
  assert.ok(bars[0].children.some(c => /刷新重试/.test(c.textContent)), '提示必须给出恢复入口');

  link.sheet = { cssRules: [{ cssText: 'x{}' }] };
  listeners.load();
  assert.strictEqual(bars.length, 0, 'CSS 恢复后提示必须自动消失');
  assert.strictEqual(fakeWindow.__TD_STYLES_READY, true);
});

test('意见箱面板在 CSS 生效前不参与布局，且不留常驻浮动球', () => {
  const js = read('feedback-box.js');
  assert.match(js, /panel\.style\.display = 'none'/);
  assert.match(js, /getComputedStyle\(panel\)\.position/);
  assert.doesNotMatch(js, /fbBox/);
  assert.match(js, /data-td-feedback-open/);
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
