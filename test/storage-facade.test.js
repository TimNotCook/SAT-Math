/* localStorage 门面不能把自己的方法暴露成「数据键」。
 * 事故面：老写法把 getItem/setItem/... 直接赋到 Storage 实例上，等于真的写入
 * 5 条同名存储项；更早的门面实现则把 5 个函数放在 localStorage 对象上且可枚举，
 * 于是 Object.keys(localStorage) 多出 5 项——备份导出（recover.html）会把它们
 * 当数据打包，容量统计也会误算。本文件用 vm 跑真 big-store.js 锁住行为。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function boot() {
  const store = { tdsat_theme: 'dark' };
  boot.lastStore = store;
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i],
  };
  const sandbox = {
    console,
    indexedDB: undefined,
    localStorage,
    navigator: { onLine: true, storage: undefined },
    location: { pathname: '/drill.html', href: 'https://x/drill.html' },
    document: {
      head: { appendChild() {} }, documentElement: { appendChild() {} }, body: { appendChild() {} },
      querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
      addEventListener() {}, createElement: () => ({ setAttribute() {}, style: {} }), readyState: 'complete',
    },
    window: {},
    URLSearchParams, JSON, Date, Promise, Math,
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 1; }, clearTimeout() {},
    setInterval: () => 1, clearInterval() {},
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = (o || {}).detail; } },
    dispatchEvent: () => true, addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'big-store.js'), 'utf8'), sandbox);
  return sandbox;
}

test('Object.keys(localStorage) 只吐真实数据键，不吐门面方法', async () => {
  const sb = boot();
  await sb.TD_BIG.ready;
  const ls = sb.localStorage;
  assert.deepStrictEqual(Object.keys(ls), ['tdsat_theme'], '门面方法被当成了数据键：' + Object.keys(ls).join(','));
  const forIn = [];
  for (const k in ls) forIn.push(k);
  assert.ok(!forIn.includes('getItem') && !forIn.includes('setItem'), 'for…in 也会遍历到门面方法');
  const d = Object.getOwnPropertyDescriptor(ls, 'getItem');
  assert.strictEqual(d.enumerable, false, 'getItem 必须不可枚举');
});

test('门面读写照常工作，小键仍落在原生层', async () => {
  const sb = boot();
  await sb.TD_BIG.ready;
  sb.localStorage.setItem('tdsat_lang', 'en');
  assert.strictEqual(sb.localStorage.getItem('tdsat_lang'), 'en');
  assert.ok(Object.keys(sb.localStorage).includes('tdsat_lang'));
  sb.localStorage.setItem('tdsat_app_v1', '{"sections":{}}');
  assert.strictEqual(sb.localStorage.getItem('tdsat_app_v1'), '{"sections":{}}');
});

test('备份导出不会带上 getItem 这类函数键', async () => {
  const sb = boot();
  await sb.TD_BIG.ready;
  const dump = {};
  for (const k of Object.keys(sb.localStorage)) dump[k] = sb.localStorage.getItem(k);
  for (const junk of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
    assert.ok(!(junk in dump), '备份里混进了 ' + junk);
  }
});

test('侧栏颜色/折叠态留在原生层，刷新首帧就能读到', async () => {
  const sb = boot();
  await sb.TD_BIG.ready;
  sb.localStorage.setItem('tdsat_rail_tint', '#ffcc00');
  sb.localStorage.setItem('tdsat_rail_collapsed', '1');
  await sb.TD_BIG.flush();
  const raw = boot.lastStore;
  assert.strictEqual(raw.tdsat_rail_tint, '#ffcc00', '侧栏色被搬进 IndexedDB：theme.js 解析阶段读不到，刷新后变回白色');
  assert.strictEqual(raw.tdsat_rail_collapsed, '1', '折叠态同理，刷新会先展开再收起');
});
