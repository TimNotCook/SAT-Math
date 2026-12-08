/* test/error-journal.test.js — 本机错误日志的行为验收
 *
 * 线上没有上报通道，「设置 → 关于 → 复制诊断」是用户报障时唯一的现场来源。
 * 这里在 vm 里真跑 error-journal.js：模拟脚本错误、Promise 拒绝、资源 404，
 * 验证 12 条上限、4 秒去重、噪声过滤、构建号解析、存储不可用时仍能工作，
 * 并确认它不外传数据（沙箱里没有 fetch）。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'error-journal.js'), 'utf8');

function boot(opts) {
  opts = opts || {};
  const store = new Map();
  const listeners = {};
  const sandbox = {
    navigator: { userAgent: opts.ua || 'test-agent' },
    localStorage: { getItem: () => opts.lang || 'zh', setItem: () => {} },
    sessionStorage: opts.storageThrows ? {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); }
    } : {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v)
    },
    document: {
      currentScript: { src: 'https://example.test/error-journal.js?v=' + (opts.build || 'abc123def456') },
      documentElement: { getAttribute: () => 'dark' },
      createElement: () => ({ style: {}, setAttribute() {}, select() {} }),
      body: { appendChild() {}, removeChild() {} }
    },
    console
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  sandbox.window.addEventListener = sandbox.addEventListener;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  const fire = (type, ev) => (listeners[type] || []).forEach((fn) => fn(ev));
  return { sandbox, store, fire, log: sandbox.TD_ERRLOG };
}

test('构建号从 ?v= 读出来，dump 里带版本与错误列表', () => {
  const { log } = boot({ build: 'deadbeefcafe' });
  assert.strictEqual(log.build, 'deadbeefcafe');
  assert.strictEqual(log.count(), 0);
  const empty = log.dump();
  assert.match(empty, /build: deadbeefcafe/);
  assert.match(empty, /errors: 0/);
});

test('脚本错误 / Promise 拒绝 / 资源加载失败都会被记下并去重', () => {
  const { fire, log } = boot();
  fire('error', { message: 'x is not a function', filename: 'https://x/app.js', lineno: 42 });
  assert.strictEqual(log.count(), 1);
  assert.match(log.list()[0].s, /app\.js$/);
  assert.strictEqual(log.list()[0].l, 42);

  /* 同一处 4 秒内连报不刷屏 */
  fire('error', { message: 'x is not a function', filename: 'https://x/app.js', lineno: 42 });
  assert.strictEqual(log.count(), 1, '同一错误重复记录');

  fire('unhandledrejection', { reason: { message: 'network down' } });
  assert.strictEqual(log.count(), 2);
  assert.match(log.dump(), /prom network down/);

  /* 资源错误：target 是元素，不是 window */
  fire('error', { target: { tagName: 'SCRIPT', src: 'https://x/missing.js' } });
  assert.strictEqual(log.count(), 3);
  assert.match(log.dump(), /res script failed @missing\.js/);
});

test('平台噪声（ResizeObserver / Script error）不占记录', () => {
  const { fire, log } = boot();
  fire('error', { message: 'ResizeObserver loop limit exceeded', filename: 'x', lineno: 1 });
  fire('error', { message: 'Script error.' });
  assert.strictEqual(log.count(), 0);
});

test('环形缓冲最多 12 条，最旧的先丢', () => {
  const { fire, log } = boot();
  for (let i = 0; i < 20; i++) fire('error', { message: 'boom-' + i, filename: 'f.js', lineno: i });
  assert.strictEqual(log.count(), 12);
  assert.match(log.list()[0].m, /boom-8/);
  assert.match(log.list()[11].m, /boom-19/);
  const d = log.dump();
  assert.ok(d.split('\n').filter((l) => l.startsWith('- [')).length === 12, 'dump 条数不对');
});

test('sessionStorage 被禁时不抛错，内存里照样能用；clear 会清空', () => {
  const { fire, log } = boot({ storageThrows: true });
  fire('error', { message: 'denied storage', filename: 'a.js', lineno: 7 });
  assert.strictEqual(log.count(), 1);
  log.clear();
  assert.strictEqual(log.count(), 0);
  assert.match(log.dump(), /errors: 0/);
});

test('日志不联网：沙箱里根本没有 fetch', () => {
  const { sandbox, fire } = boot();
  assert.strictEqual(typeof sandbox.fetch, 'undefined');
  fire('error', { message: 'no network please', filename: 'a.js', lineno: 1 });
  assert.strictEqual(typeof sandbox.fetch, 'undefined', '日志代码试图发起网络请求');
});
