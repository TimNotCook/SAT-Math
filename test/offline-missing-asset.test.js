/* 审计 03-001：缺资源时返回空体 504，脚本/CSS 空体直接解析失败，页面白屏且没有任何提示。
 * 真实行为验证：把 sw.js 放进 vm，断网 + 缓存未命中，分别请求 script / style / 导航页，
 * 断言返回的不是"空体"，且脚本体必须是能通过解析的合法 JS（否则浏览器只会丢一个 SyntaxError）。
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
    this.headers = { get: (k) => (init.headers || {})[k.toLowerCase()] || (init.headers || {})[k] || null };
  }
  clone() { return new FakeResponse(this._body, { status: this.status, statusText: this.statusText }); }
  text() { return Promise.resolve(this._body); }
}

function loadSw({ online }) {
  const caches = {
    open: () => Promise.resolve({ match: () => Promise.resolve(undefined), put: () => Promise.resolve() }),
    keys: () => Promise.resolve([]),
  };
  const sandbox = {
    self: { location: { pathname: '/SAT-Math/sw.js', origin: ORIGIN, href: ORIGIN + '/SAT-Math/sw.js' }, navigator: { onLine: online }, addEventListener() {} },
    navigator: { onLine: online },
    location: { origin: ORIGIN, pathname: '/SAT-Math/sw.js' },
    caches,
    Response: FakeResponse,
    Request: class { constructor(u, o) { this.url = String(u); this.destination = (o && o.destination) || ''; } },
    AbortController: class { constructor() { this.signal = {}; } abort() {} },
    setTimeout, clearTimeout, console, URL,
    fetch: () => Promise.reject(new Error('offline')),
    Promise, Object, String, JSON,
  };
  sandbox.self.caches = caches;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'sw.js' });
  const ctx = vm.runInContext('({ swr: typeof swr === "function" ? swr : null, networkFirst: typeof networkFirst === "function" ? networkFirst : null })', sandbox);
  return ctx;
}

test('断网且没缓存时，script 请求不能回空体：必须是可解析的 JS 且带说明', async () => {
  const { swr } = loadSw({ online: false });
  const res = await swr({ url: ORIGIN + '/SAT-Math/drill.js?v=abc', destination: 'script', mode: 'no-cors' });
  const body = await res.text();
  assert.ok(body.trim().length > 0, '脚本返回空体 → 浏览器解析失败，页面白屏（审计 03-001）');
  assert.notStrictEqual(res.status, 504, '仍用 504 空体，等于没修');
  assert.doesNotThrow(() => new vm.Script(body), '返回的脚本体不是合法 JS，仍然会 SyntaxError');
  assert.ok(body.includes('td:asset-missing') && body.includes('drill.js'), '脚本体没带缺哪个文件的信息，界面无从提示');
});

test('断网且没缓存时，style 请求不能回空体', async () => {
  const { swr } = loadSw({ online: false });
  const res = await swr({ url: ORIGIN + '/SAT-Math/styles.css?v=abc', destination: 'style', mode: 'no-cors' });
  const body = await res.text();
  assert.ok(body.trim().length > 0, 'CSS 返回空体，样式直接丢，且无任何痕迹（审计 03-001）');
  assert.ok(body.includes('styles.css'), 'CSS 体没说明缺哪个文件');
});

test('导航页断网且没缓存：仍给可读的离线说明页，不是空体', async () => {
  const { networkFirst } = loadSw({ online: false });
  const res = await networkFirst({ url: ORIGIN + '/SAT-Math/drill.html', destination: 'document', mode: 'navigate' });
  const body = await res.text();
  assert.ok(body.includes('离线'), '导航兜底页没有说明文案');
  assert.strictEqual(res.status, 200, '离线说明页必须是 200，否则浏览器显示自己的错误页');
});

test('占位脚本的广播真的有人听：app-core 弹出可重载的提示条', () => {
  const s = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(s.includes("addEventListener('td:asset-missing'"), '事件发了没人听，用户仍然只看到功能失效');
  assert.ok(s.includes('showAssetMissing'), '缺少资源缺失提示函数');
  assert.ok(s.includes('location.reload()'), '提示里没有"重新加载"自救入口');
});
