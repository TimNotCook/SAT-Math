'use strict';
/* 意见箱的行为测试（不带浏览器）。
   2026-12-04 真实反馈：「导入图片之后它就不见了，就是它收回去了」。
   根因：点「＋ 贴图」时隐藏 file input 的 click 会冒泡到 document，
   被「点面板外面就收起」的监听当成外部点击，于是文件选择器弹出的同时面板关闭。
   这里用一个最小 DOM 复现这条链路：面板必须扛住 file input 的冒泡。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.style = {};
    this.listeners = {};
    this.parentNode = null;
    this.classList = {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }
    };
    this._sel = {};
    this.textContent = '';
    this.value = '';
    this.files = [];
    this.disabled = false;
    this._html = '';
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._sel = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c) { c.parentNode = this; this.children.unshift(c); return c; }
  contains(n) {
    if (!n) return false;
    if (n === this) return true;
    return this.children.some(k => k === n || k.contains(n));
  }
  querySelector(sel) {
    if (!this._sel[sel]) {
      const e = new El(sel.indexOf('input') >= 0 ? 'input' : 'div');
      e.parentNode = this;
      this.children.push(e);
      this._sel[sel] = e;
    }
    return this._sel[sel];
  }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  focus() { }
  click() { return dispatch(this, { type: 'click', target: this }); }
}

function runHandlers(node, ev) {
  (node.listeners[ev.type] || []).forEach(fn => fn({
    ...ev,
    preventDefault() { },
    stopPropagation() { ev._stopped = true; }
  }));
  return ev._stopped;
}
function dispatch(node, ev) {
  if (runHandlers(node, ev)) return;
  if (ev.type === 'click') {
    let p = node.parentNode;
    while (p && !ev._stopped) { runHandlers(p, ev); p = p.parentNode; }
    if (!ev._stopped) runHandlers(doc, ev);
  }
}

const doc = new El('body');
doc.readyState = 'complete';
doc.getElementById = () => null;
doc.body = new El('body');
doc.appendChild(doc.body);
doc.createElement = tag => new El(tag);
doc.documentElement = new El('html');

const store = {};
const win = {
  document: doc,
  location: { pathname: '/drill.html' },
  navigator: { userAgent: 'node-test' },
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  fetch: () => Promise.reject(new Error('no network in test')),
  setTimeout: fn => { try { fn(); } catch (e) { } return 0; },
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() { } },
  _win: {},
  addEventListener(t, fn) { (this._win[t] = this._win[t] || []).push(fn); },
  console
};
win.window = win;

vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'feedback-box.js'), 'utf8'), win);

const panel = () => doc.body.children.find(c => c.id === 'fbPanel');

test('点面板外面仍然收起（外部点击的语义不能被改坏）', () => {
  /* 选图回来浏览器会先给 window 一个 focus，代码据此清掉「正在选图」标记；
     测试也走同一条路，不靠用例顺序。 */
  (win._win.focus || []).forEach(fn => fn());
  const outside = new El('div');
  doc.appendChild(outside);
  dispatch(outside, { type: 'click', target: outside });
  assert.strictEqual(panel().getAttribute('data-open'), null);
});

test('点「＋ 贴图」弹出文件选择器时，面板不能自己收起', () => {
  const btn = doc.body.children.find(c => c.id === 'fbBox');
  assert.ok(btn, '意见箱按钮要挂到 body 上');
  btn.click();
  assert.ok(panel(), '面板要挂到 body 上');
  assert.strictEqual(panel().getAttribute('data-open'), '1');

  const pick = panel().querySelector('.fb-pick');
  pick.click();   /* pick 的监听里会 fileInput.click()，那次 click 冒泡到 document */
  assert.strictEqual(panel().getAttribute('data-open'), '1', '贴图动作不能把面板收掉');
});
