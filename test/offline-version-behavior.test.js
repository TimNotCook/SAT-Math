/* 真实行为验证（不是断言"代码长什么样"）：把 sw.js 放进 vm 沙箱，
 * 用内存版 CacheStorage + 可控 fetch 跑 swr()，复现「部署后首访」与「断网」两种场景。
 * 场景 A：缓存里是上一版 drill.js，HTML 已引用新 ?v= —— 必须返回新版，而不是旧缓存。
 * 场景 B：同一请求在断网时 —— 必须返回缓存里的旧版（保证离线能开），不许 504。
 * 场景 C：在线但网络失败 —— 回缓存兜底，不许把用户卡住。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const ORIGIN = 'https://example.test';

class FakeResponse {
  constructor(body, init = {}) {
    this._body = String(body == null ? '' : body);
    this.status = init.status || 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.statusText = init.statusText || '';
  }
  clone() { return new FakeResponse(this._body, { status: this.status, statusText: this.statusText }); }
  text() { return Promise.resolve(this._body); }
}

function makeCaches() {
  const store = new Map();
  function norm(k) {
    const raw = typeof k === 'string' ? k : (k && k.url) || String(k);
    // 真实 CacheStorage 会用 SW scope 把 '/SAT-Math/x' 解析成绝对 URL
    return raw.startsWith('/') ? ORIGIN + raw : raw;
  }
  return {
    store,
    keys() { return Promise.resolve([...store.keys()]); },
    delete(name) { store.delete(name); return Promise.resolve(true); },
    open(name) {
      if (!store.has(name)) store.set(name, new Map());
      const m = store.get(name);
      return Promise.resolve({
        match(key, options) {
          const k = norm(key);
          if (m.has(k)) return Promise.resolve(m.get(k).clone());
          // 真实 CacheStorage 默认不会忽略查询串；只有显式 ignoreSearch 才允许。
          if (options && options.ignoreSearch) {
            const bare = k.split('?')[0];
            if (m.has(bare)) return Promise.resolve(m.get(bare).clone());
          }
          return Promise.resolve(undefined);
        },
        put(key, res) { m.set(norm(key), res.clone()); return Promise.resolve(); },
        delete(key) { m.delete(norm(key)); return Promise.resolve(true); },
        keys() { return Promise.resolve([...m.keys()].map((u) => ({ url: u }))); },
      });
    },
  };
}

function loadSw({ online, cacheSeed }) {
  const caches = makeCaches();
  const calls = [];
  const sandbox = {
    self: {
      location: { pathname: '/SAT-Math/sw.js', origin: ORIGIN, href: ORIGIN + '/SAT-Math/sw.js' },
      navigator: { onLine: online },
      addEventListener() {},
    },
    navigator: { onLine: online },
    location: { origin: ORIGIN, pathname: '/SAT-Math/sw.js' },
    caches,
    Response: FakeResponse,
    Request: class { constructor(u) { this.url = String(u); } },
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    setTimeout, clearTimeout,
    console,
    URL,
    fetch: (req, init) => {
      const url = typeof req === 'string' ? req : req.url;
      calls.push(url);
      if (!online) return Promise.reject(new Error('offline'));
      const v = new URL(url, ORIGIN).searchParams.get('v');
      // 服务端按版本号给内容：新版本 v2，老版本 v1
      const body = v === 'NEWVERSION' ? 'content-v2' : 'content-v1';
      return Promise.resolve(new FakeResponse(body));
    },
  };
  sandbox.self.caches = caches;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sw.js' });
  const ctx = vm.runInContext('({ swr: typeof swr === "function" ? swr : null, cacheKey: typeof cacheKey === "function" ? cacheKey : null, cacheOne: typeof cacheOne === "function" ? cacheOne : null, CORE_ASSETS: typeof CORE_ASSETS !== "undefined" ? CORE_ASSETS : [] })', sandbox);
  return { caches, calls, swr: ctx.swr, cacheOne: ctx.cacheOne, coreAssets: ctx.CORE_ASSETS, sandbox };
}

test('场景A：缓存有旧版时，带新 ?v= 的请求必须拿到新版', async () => {
  const env = loadSw({ online: true });
  const cacheName = 'satmath-test';
  // 预置上一版内容
  const c = await env.caches.open(cacheName);
  await c.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-v1'));
  // sw.js 内部的 VERSION 决定 caches.open(VERSION)，这里对齐它的名字
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const c2 = await env.caches.open(version);
  await c2.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-v1-old'));

  const res = await env.swr({ url: ORIGIN + '/SAT-Math/drill.js?v=NEWVERSION' });
  const body = await res.text();
  assert.strictEqual(body, 'content-v2', '带新版本号却仍返回旧缓存：就是「新 HTML 配旧 JS」');
  const cachedAfter = await (await env.caches.open(version)).match(ORIGIN + '/SAT-Math/drill.js?v=NEWVERSION');
  assert.strictEqual(await cachedAfter.text(), 'content-v2', '新版本内容没写回版本键，旧页面再打开又会重复下载');
});

test('当前版本核心件直接复用无版本副本，不再为同一份文件发网络请求', async () => {
  const env = loadSw({ online: true });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const assetVersion = version.replace(/^satmath-/, '');
  const c = await env.caches.open(version);
  await c.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-current'));
  const res = await env.swr({ url: ORIGIN + '/SAT-Math/drill.js?v=' + assetVersion });
  assert.strictEqual(await res.text(), 'content-current', '当前版本核心件应从无版本副本直接命中');
  assert.strictEqual(env.calls.length, 0, '当前版本核心件重复请求网络，首访每个按钮都会等');
});

test('当前版本非核心件不能被上一版无版本副本冒充', async () => {
  const env = loadSw({ online: true });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const assetVersion = version.replace(/^satmath-/, '');
  const c = await env.caches.open(version);
  await c.put(ORIGIN + '/SAT-Math/data/bank/u3.js', new FakeResponse('stale-inherited'));
  const res = await env.swr({ url: ORIGIN + '/SAT-Math/data/bank/u3.js?v=' + assetVersion });
  assert.strictEqual(await res.text(), 'content-v1', '非核心件沿用了旧缓存，会新 HTML 配旧题库');
  assert.strictEqual(env.calls.length, 1, '非核心件未联网取当前版本');
});

test('cacheOne 只给核心件留一份，非核心件仍留版本键', async () => {
  const env = loadSw({ online: true });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const c = await env.caches.open(version);
  await env.cacheOne(c, 'styles.css');
  let keys = (await c.keys()).map((x) => x.url).sort();
  assert.deepStrictEqual(keys, [ORIGIN + '/SAT-Math/styles.css'], '核心件 styles.css 被重复存了两份');
  await env.cacheOne(c, 'data/bank/u3.js');
  keys = (await c.keys()).map((x) => x.url).sort();
  assert.ok(keys.includes(ORIGIN + '/SAT-Math/data/bank/u3.js'), '非核心件缺无版本副本，离线会 503');
  assert.ok(keys.some((u) => u.includes('/data/bank/u3.js?v=')), '非核心件缺版本键，联网每次都要重下');
});

test('场景B：断网时同一请求仍回缓存，能开页', async () => {
  const env = loadSw({ online: false });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const c = await env.caches.open(version);
  await c.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-v1-old'));

  const res = await env.swr({ url: ORIGIN + '/SAT-Math/drill.js?v=NEWVERSION' });
  assert.strictEqual(res.status, 200, '断网时必须回缓存 200，不能给 504 让页面白屏');
  assert.strictEqual(await res.text(), 'content-v1-old');
  assert.strictEqual(env.calls.length, 0, '明确离线时不该再发注定失败的请求');
});

test('场景C：在线但网络失败，回缓存兜底', async () => {
  const env = loadSw({ online: true });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const c = await env.caches.open(version);
  await c.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-v1-old'));
  // 让 fetch 抛错，模拟弱网/502
  env.sandbox.fetch = () => Promise.reject(new Error('502'));
  vm.runInContext('fetch = ' + 'fetchStub', Object.assign(env.sandbox, { fetchStub: env.sandbox.fetch }));

  const res = await env.swr({ url: ORIGIN + '/SAT-Math/drill.js?v=NEWVERSION' });
  assert.strictEqual(res.status, 200, '网络失败必须回缓存，不能把用户卡在 504');
});

test('无 ?v= 的老请求仍走 SWR，缓存命中即返回', async () => {
  const env = loadSw({ online: true });
  const version = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const c = await env.caches.open(version);
  await c.put(ORIGIN + '/SAT-Math/drill.js', new FakeResponse('content-v1-old'));
  const res = await env.swr({ url: ORIGIN + '/SAT-Math/drill.js' });
  assert.strictEqual(await res.text(), 'content-v1-old', '无版本号时不该改变原有 SWR 行为');
});

/* ---------- staging / last-known-good ---------- */

function loadSwRaw({ online = true } = {}) {
  const caches = makeCaches();
  const sandbox = {
    self: {
      location: { pathname: '/SAT-Math/sw.js', origin: ORIGIN, href: ORIGIN + '/SAT-Math/sw.js' },
      navigator: { onLine: online },
      addEventListener() {},
    },
    navigator: { onLine: online },
    location: { origin: ORIGIN, pathname: '/SAT-Math/sw.js' },
    caches, Response: FakeResponse,
    Request: class { constructor(u) { this.url = String(u); } },
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    setTimeout, clearTimeout, console, URL,
    fetch: () => Promise.reject(new Error('offline')),
  };
  sandbox.self.caches = caches;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sw.js' });
  return sandbox;
}

test('半成品新桶不得顶替上一版可用包：读路径回退到带 LKG 标记的旧桶', async () => {
  const box = loadSwRaw();
  const VERSION = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const OLD = 'satmath-000000000000';
  const old = await box.caches.open(OLD);
  for (const p of ['', 'index.html', 'drill.html', 'exam.html']) {
    await old.put(ORIGIN + '/SAT-Math/' + (p || 'index.html'), new FakeResponse('old-' + (p || 'index')));
  }
  await old.put(ORIGIN + '/SAT-Math/__offline-lkg__', new FakeResponse('1700000000000|' + OLD + '|install'));

  const cur = await box.caches.open(VERSION);
  await cur.put(ORIGIN + '/SAT-Math/index.html', new FakeResponse('new-index-only'));

  const read = await vm.runInContext('openRead()', box);
  const drill = await read.match(ORIGIN + '/SAT-Math/drill.html');
  assert.ok(drill, '新桶不完整时应能读到旧桶的 drill.html，否则离线打不开');
  assert.strictEqual(await drill.text(), 'old-drill.html', '读到的应是上一版完整包，而不是新桶里的半份');
});

test('新桶核心页齐全才打 LKG 标记，缺页则记为不完整', async () => {
  const box = loadSwRaw();
  const VERSION = (SRC.match(/var VERSION = '([^']+)'/) || [])[1];
  const cur = await box.caches.open(VERSION);
  await cur.put(ORIGIN + '/SAT-Math/index.html', new FakeResponse('ok'));
  const miss = await vm.runInContext('(async () => bucketMissing(await caches.open(' + JSON.stringify(VERSION) + ')))()', box);
  assert.ok(miss.length > 0, '只缓存了一页却被判定为齐全');
  assert.ok(miss.includes('drill.html'), '缺页清单必须点名具体页面');
});

/* 2026-12-06：首装离线包只缓存 CORE_ASSETS。线上实测正常访问一次后断网刷新，
   drill/exam 等页的 data-td-app 业务脚本没进缓存，页面卡在「正在载入题库…」。
   把五个核心页的非懒加载脚本钉在 CORE_ASSETS 里，少一个就失败。 */
test('五个核心页的非懒加载脚本都在首装离线缓存里', () => {
  const box = loadSwRaw();
  const core = new Set(vm.runInContext('CORE_ASSETS', box));
  for (const page of ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const refs = [];
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"?]+)(?:\?[^" ]*)?"[^>]*>/g)) {
      if (m[0].includes('data-td-lazy') || m[0].includes('data-td-after')) continue;
      if (/^https?:/i.test(m[1])) continue;
      refs.push(m[1]);
    }
    assert.ok(refs.length > 0, `${page} 没解析到脚本`);
    for (const ref of refs) {
      assert.ok(core.has(ref), `${page} 的 ${ref} 没进 CORE_ASSETS，离线首开会 503`);
    }
  }
  for (const ref of ['data/bank/meta.js', 'data/bank/c1.js', 'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js']) {
    assert.ok(core.has(ref), `首装离线缓存缺 ${ref}`);
  }
});
