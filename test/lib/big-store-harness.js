/* test/lib/big-store-harness.js — 把 big-store.js 装进 vm 真跑
 *
 * big-store.js 是「localStorage 门面 + IndexedDB 大仓库」的运行时桥。静态断言
 * 只能看出源码里写了 defineProperty / SMALL_EXACT，看不出真实行为：
 * 哪些键同步落原生层、哪些键进内存/仓库、IDB 打不开时页面还能不能启动、
 * 业务脚本是不是并行插入但按原顺序执行。这里用最小浏览器替身把它们跑出来。
 *
 * 替身只做三件事：
 *   1. 一个按 Storage 语义工作的内存存储（length/key(i)/getItem/setItem/removeItem/clear）；
 *   2. 一棵只认 `script[data-td-app]` 选择器的假 DOM，记录 appendChild 顺序；
 *   3. 可选的真 IndexedDB（不传就是「浏览器不给用」的分支）。
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', '..', 'big-store.js');

function makeStorage(seed) {
  const map = Object.create(null);
  Object.keys(seed || {}).forEach((k) => { map[k] = String(seed[k]); });
  return {
    _map: map,
    get length() { return Object.keys(map).length; },
    key(i) { const ks = Object.keys(map); return i >= 0 && i < ks.length ? ks[i] : null; },
    getItem(k) { k = String(k); return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem(k, v) { map[String(k)] = String(v); },
    removeItem(k) { delete map[String(k)]; },
    clear() { Object.keys(map).forEach((k) => { delete map[k]; }); },
    keys() { return Object.keys(map); }
  };
}

function makeTag(attrs) {
  const a = Object.assign({}, attrs);
  return {
    _attrs: a,
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(a, n) ? a[n] : null; },
    addEventListener() { }
  };
}

/**
 * @param {object} opts
 * @param {string[]} [opts.scripts] data-td-app 脚本 src 列表（按页面顺序）
 * @param {string[]} [opts.lazy]    额外带 data-td-lazy 的脚本
 * @param {object}  [opts.seed]     原生 localStorage 里预置的键值
 * @param {boolean} [opts.withIdb]  是否装一个能用的假 IndexedDB
 * @param {object}  [opts.nav]      覆盖 navigator 字段（connection 等）
 * @param {string}  [opts.search]   location.search
 */
function loadBigStore(opts) {
  opts = opts || {};
  const storage = makeStorage(opts.seed);
  const appended = [];
  const listeners = Object.create(null);

  const tags = [];
  (opts.scripts || []).forEach((s) => {
    if (typeof s === 'string') tags.push(makeTag({ src: s, 'data-td-app': '' }));
    else {
      const attrs = { src: s.src, 'data-td-app': '' };
      if (s.lazy) attrs['data-td-lazy'] = '';
      if (s.after) attrs['data-td-after'] = 'idle';
      tags.push(makeTag(attrs));
    }
  });

  function matches(el, sel) {
    if (!el || !el._attrs) return false;
    if (sel.indexOf('script[data-td-app]') === 0) {
      if (!Object.prototype.hasOwnProperty.call(el._attrs, 'data-td-app')) return false;
      if (sel.indexOf(':not([data-td-lazy])') >= 0 && Object.prototype.hasOwnProperty.call(el._attrs, 'data-td-lazy')) return false;
      if (sel.indexOf(':not([data-td-after])') >= 0 && Object.prototype.hasOwnProperty.call(el._attrs, 'data-td-after')) return false;
      if (sel.indexOf('[data-td-after]') >= 0 && sel.indexOf(':not') < 0 &&
          !Object.prototype.hasOwnProperty.call(el._attrs, 'data-td-after')) return false;
      if (sel.indexOf('[data-td-lazy]') >= 0 && sel.indexOf(':not') < 0 &&
          !Object.prototype.hasOwnProperty.call(el._attrs, 'data-td-lazy')) return false;
      const m = /src\*="([^"]+)"/.exec(sel);
      if (m && String(el._attrs.src || '').indexOf(m[1]) < 0) return false;
      return true;
    }
    return false;
  }

  const document = {
    readyState: 'complete',
    head: { appendChild(el) { appended.push({ src: el.src, async: el.async }); } },
    documentElement: null,
    querySelectorAll(sel) { return tags.filter((t) => matches(t, sel)); },
    querySelector(sel) {
      if (sel === '.drill-question') return null;
      const hit = tags.filter((t) => matches(t, sel));
      return hit.length ? hit[0] : null;
    },
    createElement() { return { src: '', async: true, setAttribute() { } }; },
    addEventListener(type, fn) { (listeners['d:' + type] = listeners['d:' + type] || []).push(fn); },
    removeEventListener() { }
  };

  const events = [];
  const win = {
    document,
    location: { search: opts.search || '' },
    navigator: Object.assign({ onLine: true }, opts.nav || {}),
    addEventListener(type, fn) { (listeners['w:' + type] = listeners['w:' + type] || []).push(fn); },
    removeEventListener() { },
    dispatchEvent(ev) { events.push(ev && ev.type); return true; },
    setTimeout, clearTimeout, Promise, console,
    Event, CustomEvent, Object, String, Number, Math, Date, JSON, Error
  };
  win.window = win;
  win.self = win;
  /* 浏览器里 window.localStorage 一开始就是原生 Storage；big-store 在 IIFE 顶部
     直接抓它当 real。门面装上后这个属性会被 getter 换掉，所以先放原件。 */
  win.localStorage = storage;
  if (opts.withIdb) {
    win.indexedDB = makeIdb();
    /* 预置「上一次会话留在仓库里」的记录，用来验证启动迁移。
       记录形状与 big-store 自己 put 的一致：{ k, v }。 */
    Object.keys(opts.idbSeed || {}).forEach((k) => {
      win.indexedDB._data.set(k, { k, v: String(opts.idbSeed[k]) });
    });
  }

  const sandbox = vm.createContext(win);
  const code = fs.readFileSync(SRC, 'utf8').replace(/\(window\)\s*;?\s*$/, '(window);');
  vm.runInContext(code, sandbox, { filename: 'big-store.js', timeout: 5000 });

  return {
    window: win,
    TD_BIG: win.TD_BIG,
    appended,
    events,
    storage,
    document,
    listeners,
    /* 门面读法要一致：installShim 会把 window.localStorage 换成 getter。 */
    ls() { return win.localStorage; },
    fire(type) {
      (listeners['d:' + type] || []).forEach((fn) => fn({ type }));
      (listeners['w:' + type] || []).forEach((fn) => fn({ type }));
    }
  };
}

/* 极简假 IndexedDB：只实现 big-store 用到的 open/transaction/objectStore 表面，
 * 数据落在内存 Map 里，用来验证「IDB 可用」这条正常路径。 */
function makeIdb() {
  const data = new Map();
  function req(result) {
    const r = { result, onsuccess: null, onerror: null };
    setTimeout(() => { if (r.onsuccess) r.onsuccess({ target: r }); }, 0);
    return r;
  }
  function storeApi() {
    const api = {
      _busy: false,
      get(k) { const r = req(data.has(k) ? data.get(k) : undefined); return r; },
      /* big-store 的 store 带 keyPath: 'k'，put 只传一个 { k, v }。 */
      put(rec, k) { const key = k == null ? (rec && rec.k) : k; data.set(key, rec); return req(key); },
      delete(k) { data.delete(k); return req(undefined); },
      clear() { data.clear(); return req(undefined); },
      getAllKeys() { return req(Array.from(data.keys())); },
      /* readAll 走游标逐行拿：先快照键序，再每步异步吐一行。 */
      openCursor() {
        const ks = Array.from(data.keys());
        let i = 0;
        api._busy = true;
        const r = { result: null, onsuccess: null, onerror: null, error: null };
        const step = () => {
          if (typeof r.onsuccess !== 'function') { setTimeout(step, 0); return; }
          if (i >= ks.length) { api._busy = false; r.result = null; r.onsuccess(); return; }
          const k = ks[i];
          r.result = {
            key: k,
            value: data.get(k),
            continue() { i++; setTimeout(step, 0); }
          };
          r.onsuccess();
        };
        setTimeout(step, 0);
        return r;
      }
    };
    return api;
  }
  function transaction() {
    /* 事务对象本身要能被赋值 oncomplete（big-store 就是直接 t.oncomplete = ...），
       而且必须在游标走完之后才 complete —— 否则 readAll 拿到的 rows 还是空壳。 */
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    const store = storeApi();
    t.objectStore = function () { return store; };
    let done = false;
    const check = () => {
      if (done) return;
      if (store._busy) { setTimeout(check, 1); return; }
      done = true;
      if (t.oncomplete) t.oncomplete({ target: t });
    };
    setTimeout(check, 2);
    return t;
  }
  return {
    _data: data,
    open() {
      const r = { result: { transaction, objectStoreNames: { contains() { return false; } }, createObjectStore() { return storeApi(); }, onversionchange: null, close() { } }, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => { if (r.onsuccess) r.onsuccess({ target: r }); }, 0);
      return r;
    },
    deleteDatabase() { return req(undefined); }
  };
}

module.exports = { loadBigStore, makeStorage, makeIdb, pageScripts };

/* 从真实页面里抠出 data-td-app 业务脚本，顺序即 DOM 顺序。
 * 页面里这些标签是 type="text/plain"（先不执行，等 big-store 决定何时注入），
 * 所以这里只取 src 与 lazy/after 两个标记。 */
function pageScripts(file) {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
  const out = [];
  const re = /<script\b([^>]*\bdata-td-app\b[^>]*)><\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const src = (/\bsrc="([^"]+)"/.exec(attrs) || [])[1];
    if (!src) continue;
    out.push({ src, lazy: /\bdata-td-lazy\b/.test(attrs), after: /\bdata-td-after\b/.test(attrs) });
  }
  return out;
}
