'use strict';
/* sw.js 的测试装具：把 Service Worker 脚本放进 vm，用假的 caches / fetch / self
   跑真实的 install / fetch 分支，看它到底怎么回、往缓存里写了什么。 */
const vm = require('node:vm');

const ORIGIN = 'https://sat.test';

function makeResponse(body, init) {
  const res = {
    body: body == null ? '' : String(body),
    status: (init && init.status) || 200,
    statusText: (init && init.statusText) || '',
    headers: (init && init.headers) || {},
    ok: ((init && init.status) || 200) < 400,
    text() { return Promise.resolve(this.body); },
    clone() { return makeResponse(this.body, { status: this.status, statusText: this.statusText, headers: this.headers }); },
    json() { return Promise.resolve(JSON.parse(this.body)); },
  };
  return res;
}

function makeRequest(url, opts) {
  const o = opts || {};
  return {
    url: url.indexOf('http') === 0 ? url : ORIGIN + url,
    method: o.method || 'GET',
    mode: o.mode || 'no-cors',
    destination: o.destination || '',
  };
}

/* Cache 的键在浏览器里总是被规范化成绝对 URL：'/drill.html' 与
   'https://sat.test/drill.html' 是同一格。装具必须照这个语义做，
   否则「按相对路径回退」的真实逻辑会被测成 miss。 */
function normKey(req) {
  const raw = typeof req === 'string' ? req : (req && req.url);
  if (!raw) return String(raw);
  try { return new URL(raw, ORIGIN).href; } catch (e) { return String(raw); }
}

function asRequest(req) {
  if (typeof req !== 'string') return req;
  try {
    const u = new URL(req, ORIGIN);
    return { url: u.href, method: 'GET', mode: 'no-cors', destination: '' };
  } catch (e) { return { url: String(req), method: 'GET', mode: 'no-cors', destination: '' }; }
}

function makeCaches() {
  const stores = new Map();
  const keyOf = normKey;
  function bucket() {
    const m = new Map();
    return {
      m,
      put: async (req, res) => { m.set(keyOf(req), res); },
      match: async (req) => m.get(keyOf(req)),
      delete: async (req) => m.delete(keyOf(req)),
      keys: async () => [...m.keys()],
      add: async (u) => { m.set(normKey(u), makeResponse('added')); },
      addAll: async (list) => { list.forEach((u) => m.set(normKey(u), makeResponse('added'))); },
    };
  }
  return {
    stores,
    api: {
      open: async (name) => {
        if (!stores.has(name)) stores.set(name, bucket());
        return stores.get(name);
      },
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      match: async () => undefined,
      has: async () => false,
    },
  };
}

/**
 * 装载 sw.js。
 * @param {object} opts
 *   online      页面上 navigator.onLine（默认 true）
 *   fetchImpl   (req, init) => Promise<Response>；默认 200 空体
 */
function loadSw(opts) {
  const o = opts || {};
  const listeners = {};
  const calls = [];
  const cachesBox = makeCaches();
  const state = { skippedWaiting: false, claimed: false };

  const ctx = vm.createContext({
    console,
    URL, URLSearchParams, AbortController, Promise, setTimeout, clearTimeout,
    Map, Set, Date, JSON, Math, String, Number, Boolean, Array, Object, Error, RegExp,
    Response: function Response(body, init) { return makeResponse(body, init); },
    Request: function Request(url, init) { return makeRequest(url, init); },
    location: { pathname: '/sw.js', origin: ORIGIN },
    navigator: { onLine: o.online !== false },
    caches: cachesBox.api,
    clients: { claim: async () => { state.claimed = true; }, matchAll: async () => [] },
    registration: { scope: '/', waiting: null, installing: null },
    fetch: (req, init) => {
      const r = asRequest(req);
      calls.push({ url: r && r.url || String(req), init: init || {} });
      if (o.fetchImpl) return o.fetchImpl(r, init);
      return Promise.resolve(makeResponse('net'));
    },
    skipWaiting: async () => { state.skippedWaiting = true; },
    indexedDB: undefined,
  });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };

  const src = o.source || require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'sw.js'), 'utf8');
  vm.runInContext(src, ctx, { filename: 'sw.js' });

  /** 触发一次 fetch 事件，等 respondWith 的 promise 落定 */
  function fireFetch(req) {
    const waits = [];
    let responded = null;
    listeners.fetch[0]({
      request: req,
      respondWith: (p) => { responded = p; },
      waitUntil: (p) => waits.push(p),
    });
    return Promise.resolve(responded);
  }

  /** 触发 install，返回 { threw, waited } */
  async function runInstall() {
    const waits = [];
    let threw = null;
    try {
      listeners.install[0]({ waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    } catch (e) { threw = e; }
    return { threw };
  }

  async function cacheContents(name) {
    const keys = cachesBox.stores.has(name) ? [...cachesBox.stores.get(name).m.keys()] : [];
    return keys;
  }

  return { ctx, listeners, calls, state, caches: cachesBox, fireFetch, runInstall, cacheContents, makeRequest, makeResponse };
}

module.exports = { loadSw, makeRequest, makeResponse, ORIGIN, normKey };
