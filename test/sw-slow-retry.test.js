/* 06-011：4 秒上限只能用来"别干等"，不能拿来判死。
 *
 * 真实现场（iPad + 弱网 / VPN / Pages 刚部署的冷节点）：questions.js 750KB，
 * swr 的 timedFetch 4 秒一到就 abort，然后回落 missingAsset → 503
 * "Asset unavailable offline"。页面看到脚本加载失败，直接进"清缓存重试"死循环，
 * 而那个文件其实再等两秒就能下来。
 *
 * 这里用 vm 跑真 sw.js：第一次 fetch 模拟超时失败，第二次（不掐表的直连）成功，
 * 断言拿到的是真内容 200；真断网时仍然回 503 占位脚本。
 */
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
  clone() { return new FakeResponse(this._body, { status: this.status, statusText: this.statusText }); }
  text() { return Promise.resolve(this._body); }
  json() { return Promise.resolve(JSON.parse(this._body)); }
}

function loadSw({ online, fetches }) {
  const emptyCache = {
    match: () => Promise.resolve(undefined),
    put: () => Promise.resolve(),
    keys: () => Promise.resolve([]),
    delete: () => Promise.resolve(true),
  };
  const caches = {
    open: () => Promise.resolve(emptyCache),
    keys: () => Promise.resolve([]),
    match: () => Promise.resolve(undefined),
    delete: () => Promise.resolve(true),
  };
  let i = 0;
  const sandbox = {
    self: {
      location: { pathname: '/SAT-Math/sw.js', origin: ORIGIN, href: ORIGIN + '/SAT-Math/sw.js' },
      navigator: { onLine: online },
      addEventListener() {},
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve(), matchAll: () => Promise.resolve([]) },
    },
    navigator: { onLine: online },
    location: { origin: ORIGIN, pathname: '/SAT-Math/sw.js' },
    caches,
    Response: FakeResponse,
    Request: class { constructor(u, o) { this.url = String(u); this.destination = (o && o.destination) || ''; } },
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    setTimeout, clearTimeout, console, URL,
    fetch: (req) => {
      const step = fetches[Math.min(i, fetches.length - 1)];
      i += 1;
      return step(req);
    },
    Promise, Object, String, JSON,
  };
  sandbox.self.caches = caches;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sw.js' });
  return vm.runInContext('({ swr, missingAsset })', sandbox);
}

const VERSIONED = ORIGIN + '/SAT-Math/data/questions.js?v=4d7ad31d36f9';

test('06-011：联网时 4 秒超时不能变成 503，第二次直连成功必须返回真内容', async () => {
  const { swr } = loadSw({
    online: true,
    fetches: [
      () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
      () => Promise.resolve(new FakeResponse('window.TD_QUESTIONS = {};', { status: 200 })),
    ],
  });
  const res = await swr({ url: VERSIONED, destination: 'script' });
  assert.strictEqual(res.status, 200, '超时后仍返回 503；弱网用户会看到"脚本没加载下来"');
  const body = await res.text();
  assert.ok(body.includes('TD_QUESTIONS'), '第二次直连的内容没被采用');
});

test('06-011：真断网时仍然回 503 占位脚本（不能把离线伪装成正常）', async () => {
  const { swr } = loadSw({
    online: false,
    fetches: [() => Promise.reject(new Error('offline'))],
  });
  const res = await swr({ url: VERSIONED, destination: 'script' });
  assert.strictEqual(res.status, 503, '断网却回了 200，界面会以为脚本正常');
  const body = await res.text();
  assert.ok(body.includes('td:asset-missing'), '断网占位脚本没带缺失事件');
});

test('06-011：sw.js 必须真的存在不掐表的兜底请求', () => {
  assert.match(SRC, /function slowRetry\(/, 'sw.js 没有 slowRetry 兜底');
  assert.match(SRC, /if \(isOffline\(\)\) return Promise\.resolve\(null\)/, 'slowRetry 没区分真离线');
  assert.match(SRC, /\.catch\(function \(\) \{ return slowRetry\(req\); \}\)/, 'swr 超时分支没接 slowRetry');
});
