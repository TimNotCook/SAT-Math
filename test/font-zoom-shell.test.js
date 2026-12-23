/* Aa 字号按钮（html[data-fontsize]）与答题壳（TDAnsShell）的高度契约：
   2026-12-23 用户报「专项训练点一下 Aa，下面的下一题按钮全消失」。
   真因是 data-fontsize 只写了 zoom、没写 --td-font-zoom，答题壳按 zoom=1 算高度，
   整页放大 1.1/1.2 倍后底栏被顶到视口外。这里把「zoom 与变量成对」和
   「切字号后通知答题壳重算」都钉住，并用 vm 真跑 theme.js 验证事件确实发出。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sandbox() {
  const attrs = new Map();
  const styleProps = new Map();
  const listeners = [];
  const root = {
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    style: { setProperty: (k, v) => styleProps.set(k, String(v)), removeProperty: (k) => styleProps.delete(k) },
    classList: { add() {}, remove() {}, toggle() {} },
  };
  const store = new Map();
  const el = {
    setAttribute() {}, getAttribute() { return ''; }, removeAttribute() {},
    style: { setProperty() {}, removeProperty() {} },
    content: '', textContent: '',
  };
  const win = {
    addEventListener: (type) => listeners.push(type),
    removeEventListener() {},
    dispatchEvent: (ev) => { listeners.push('dispatch:' + ev.type); return true; },
  };
  const ctx = {
    document: {
      documentElement: root,
      body: el,
      readyState: 'loading',
      visibilityState: 'visible',
      activeElement: null,
      title: '',
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => el,
      addEventListener() {},
    },
    window: win,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { onLine: true, userAgent: 'node' },
    location: { search: '', reload() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    Event: class { constructor(type) { this.type = type; } },
    URLSearchParams,
    fetch: () => Promise.reject(new Error('no network in test')),
    setTimeout: (fn) => 0,
    clearTimeout() {},
    console: { warn() {}, log() {}, error() {} },
    _attrs: attrs, _style: styleProps, _listeners: listeners, _store: store,
  };
  ctx.globalThis = ctx;
  return ctx;
}

test('切字号后 html 属性变化，并且真的发出了 resize 让答题壳重算', () => {
  const ctx = sandbox();
  const code = fs.readFileSync(path.join(ROOT, 'theme.js'), 'utf8');
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  assert.equal(typeof ctx.window.TDSetFontSize, 'function', 'theme.js 没暴露 TDSetFontSize');
  assert.equal(ctx.window.TDGetFontSize(), 'std', '默认字号应是标准');

  ctx.window.TDSetFontSize('lg');
  assert.equal(ctx._attrs.get('data-fontsize'), 'lg', '大字号没有挂到 html 上');
  assert.equal(ctx.window.TDGetFontSize(), 'lg', '字号没写回存储');
  assert.ok(ctx._listeners.includes('dispatch:resize'), '切字号后没有发出 resize，答题壳会按旧高度停住底栏');

  const before = ctx._listeners.filter(t => t === 'dispatch:resize').length;
  ctx.window.TDSetFontSize('std');
  assert.equal(ctx._attrs.has('data-fontsize'), false, '回到标准字号应移除属性，避免残留 zoom');
  assert.equal(ctx._listeners.filter(t => t === 'dispatch:resize').length, before + 1, '每次切字号都要重算一次');
});

test('每个带 zoom 的字号档位都必须同时给出 --td-font-zoom', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const blocks = [...css.matchAll(/html\[data-fontsize="[^"]+"\]\{([^}]*)\}/g)];
  assert.ok(blocks.length >= 2, '没找到 Aa 字号档位的 zoom 规则');
  let checked = 0;
  for (const b of blocks) {
    const body = b[1];
    if (!/zoom:/.test(body)) continue;
    checked++;
    const zoom = /zoom:\s*([\d.]+)/.exec(body);
    const zv = /--td-font-zoom:\s*([\d.]+)/.exec(body);
    assert.ok(zv, `${b[0]} 有 zoom 却没写 --td-font-zoom，答题壳会按 1 算高度、底栏掉出视口`);
    assert.equal(parseFloat(zoom[1]), parseFloat(zv[1]), `${b[0]} 的 zoom 与 --td-font-zoom 必须同值`);
  }
  assert.ok(checked >= 2, '只检查到 0–1 档字号规则，选择器可能改名了');
});
