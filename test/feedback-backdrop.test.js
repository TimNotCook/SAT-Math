/* 意见箱是 aria-modal 对话框：不能只有一块浮板而没有遮罩。
   这里不猜源码，直接在一个最小 DOM 里跑 feedback-box.js，检查真实节点：
   永远只有一个面板、一个遮罩；打开显示遮罩，关闭隐藏；重复初始化不叠层。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(ROOT, 'feedback-box.js'), 'utf8');

function runFeedback(storage) {
  const nodes = [];
  function makeEl(tag) {
    const el = {
      tagName: tag || 'div',
      id: '',
      className: '',
      hidden: false,
      style: {},
      children: [],
      attrs: {},
      listeners: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c, ref) {
        const i = this.children.indexOf(ref);
        this.children.splice(i < 0 ? this.children.length : i, 0, c);
        return c;
      },
      addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
      querySelector(sel) { return (this.bySel ||= {})[sel] ||= makeEl('div'); },
      querySelectorAll() { return []; },
      closest() { return null; },
      focus() {},
      click() {},
    };
    nodes.push(el);
    return el;
  }

  const body = makeEl('body');
  body.classList = { add() {}, remove() {} };
  const document = {
    readyState: 'loading',
    documentElement: { lang: 'zh-CN' },
    activeElement: null,
    body,
    listeners: {},
    getElementById(id) { return nodes.find(n => n.id === id) || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement: makeEl,
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
  };
  const window = {
    listeners: {},
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
    dispatchEvent() {},
  };
  const sandbox = {
    document,
    window,
    console,
    localStorage: storage || { getItem() { return null; }, setItem() {}, removeItem() {} },
    getComputedStyle() { return { position: 'fixed' }; },
    setTimeout() { return 0; },
    clearTimeout() {},
    URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
    Image: function () {},
    fetch() { return Promise.resolve({ ok: true }); },
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    TextEncoder,
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'feedback-box.js' });
  return { document, window, body };
}

test('意见箱只有一个面板和一个遮罩，开合与重复初始化都正确', () => {
  const { document, window, body } = runFeedback();
  const fire = name => {
    for (const fn of document.listeners[name] || []) fn();
  };

  fire('DOMContentLoaded');
  const panel = body.children.find(n => n.id === 'fbPanel');
  const backdrop = body.children.find(n => n.className === 'fb-backdrop');
  assert.ok(panel, '意见箱没有创建面板');
  assert.ok(backdrop, '意见箱没有创建遮罩');
  assert.equal(body.children.filter(n => n.className === 'fb-backdrop').length, 1, '遮罩叠了不止一层');
  assert.equal(backdrop.hidden, true, '首屏遮罩应当是隐藏的');
  assert.equal(backdrop.getAttribute('aria-hidden'), 'true', '遮罩没对读屏隐藏');

  const api = window.TDFeedback;
  assert.equal(typeof api.open, 'function', '没有公开打开入口');
  api.open();
  assert.equal(panel.getAttribute('data-open'), '1', '打开后没有 data-open');
  assert.equal(backdrop.hidden, false, '打开后遮罩仍隐藏，页面可以穿透点击');
  api.close();
  assert.equal(panel.getAttribute('data-open'), null, '关闭后仍标记为打开');
  assert.equal(backdrop.hidden, true, '关闭后遮罩没有收起');

  // DOMContentLoaded 再跑一次，不能新增第二个面板或遮罩。
  const before = body.children.length;
  fire('DOMContentLoaded');
  assert.equal(body.children.length, before, '重复初始化叠出了第二层面板/遮罩');
  assert.equal(body.children.filter(n => n.className === 'fb-backdrop').length, 1, '重复初始化后遮罩不止一层');
});

test('旧队列的 image 字段被剥掉，只留可投递文本字段', () => {
  const { document, window, body } = runFeedback();
  for (const fn of document.listeners['DOMContentLoaded'] || []) fn();
  const api = window.TDFeedback;
  const clean = api && api._cleanItem;
  assert.equal(typeof clean, 'function', '没有暴露队列归一函数');
  const item = JSON.parse(JSON.stringify(clean({ id: 'old', text: '  旧反馈  ', image: true, imageName: 'x.jpg', page: '../bad?x=1' })));
  assert.equal(item.id, 'old');
  assert.equal(item.page, 'index.html');
  assert.equal(item.text, '旧反馈');
  assert.equal(item.image, undefined);
  assert.equal(clean({ text: 'x', image: 'data:image/jpeg;base64,AAAA' }).image, undefined);
  assert.equal(clean({ text: '   ' }), null);
  assert.ok(body.children.some(n => n.id === 'fbPanel'), '面板不存在');
});

test('旧队列清洗后写回本机，base64 附件不再永久占容', () => {
  const raw = JSON.stringify([{
    id: 'old', at: '2026-12-07T00:00:00.000Z', page: 'history.html',
    text: '  旧反馈  ', image: 'data:image/jpeg;base64,' + 'A'.repeat(4096), imageName: 'huge.jpg',
  }]);
  const storage = {
    data: raw,
    getItem(k) { return k === 'tdsat_fb_queue_v1' ? this.data : null; },
    setItem(k, v) { if (k === 'tdsat_fb_queue_v1') this.data = v; },
    removeItem() {},
  };
  const { window } = runFeedback(storage);
  const queue = window.TDFeedback._readQueue();
  assert.deepEqual(JSON.parse(JSON.stringify(queue)), [{
    id: 'old', at: '2026-12-07T00:00:00.000Z', page: 'history.html', text: '旧反馈',
  }]);
  const persisted = JSON.parse(storage.data);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].image, undefined);
  assert.equal(persisted[0].imageName, undefined);
  assert.equal(persisted[0].text, '旧反馈');
});

test('意见箱只看邮箱/手机号，不会把普通题目数字当成隐私', () => {
  const { document, window } = runFeedback();
  for (const fn of document.listeners['DOMContentLoaded'] || []) fn();
  const looks = window.TDFeedback._looksPrivate;
  assert.equal(typeof looks, 'function', '没有暴露隐私识别函数');
  assert.equal(looks('联系我 test@example.com'), true, '邮箱没识别出来');
  assert.equal(looks('电话 138 0013 8000'), true, '手机号没识别出来');
  assert.equal(looks('邮箱 ｔｅｓｔ＠ｅｘａｍｐｌｅ．ｃｏｍ'), true, '全角邮箱没识别出来');
  assert.equal(looks('电话 ＋８６ １３８ ００１３ ８０００'), true, '全角手机号没识别出来');
  assert.equal(looks('答案是 176，不是 184'), false, '普通数学数字被误伤');
});
