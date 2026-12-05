/* 线上实测（2026-12-06）：GitHub Pages 在正常网络下偶尔 >250ms，
   从未缓存的 about / privacy / terms / licenses / 404 会被 SW 直接判成离线页，
   显示「这个页面还没有离线副本」。这不是断网，是导航超时把网络请求丢掉了。
   这里用 400ms 才返回的 fetch 复现：有缓存仍可 250ms 先给缓存；
   没缓存必须等网络，不能提前回 offlineNotice。 */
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
    this.headers = { get: () => null };
  }
  clone() { return new FakeResponse(this._body, { status: this.status }); }
  text() { return Promise.resolve(this._body); }
}

function loadSw({ online = true, fetchImpl } = {}) {
  const caches = {
    open: () => Promise.resolve({ match: () => Promise.resolve(undefined), put: () => Promise.resolve() }),
    keys: () => Promise.resolve([]),
  };
  const sandbox = {
    self: { location: { pathname: '/SAT-Math/sw.js', origin: ORIGIN, href: ORIGIN + '/SAT-Math/sw.js' }, navigator: { onLine: online }, addEventListener() {} },
    navigator: { onLine: online },
    location: { origin: ORIGIN, pathname: '/SAT-Math/sw.js' },
    caches, Response: FakeResponse,
    Request: class { constructor(u, o) { this.url = String(u); this.destination = (o && o.destination) || ''; } },
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    setTimeout, clearTimeout, console, URL,
    fetch: fetchImpl || (() => Promise.reject(new Error('offline'))),
    Promise, Object, String, JSON,
  };
  sandbox.self.caches = caches;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sw.js' });
  return vm.runInContext('({ networkFirst: networkFirst })', sandbox);
}

test('在线且缓存未命中：网络慢于 NAV_TIMEOUT 也必须等网络，不能假离线', async () => {
  const { networkFirst } = loadSw({
    online: true,
    fetchImpl: () => new Promise(resolve => setTimeout(() => resolve(new FakeResponse('<html>privacy ok</html>')), 400)),
  });
  const res = await networkFirst({ url: ORIGIN + '/SAT-Math/privacy.html', destination: 'document', mode: 'navigate' });
  const body = await res.text();
  assert.strictEqual(res.status, 200);
  assert.match(body, /privacy ok/);
  assert.ok(!/还没有离线副本/.test(body), '正常网络下法务页被打成离线页');
});

test('法务页进入首装核心页，断网也有副本', () => {
  const m = SRC.match(/var CORE_PAGES = \[([\s\S]*?)\];/);
  assert.ok(m);
  for (const page of ['about.html', 'privacy.html', 'terms.html', 'licenses.html', '404.html']) {
    assert.ok(m[1].includes(`'${page}'`), `${page} 不在 CORE_PAGES`);
  }
});
