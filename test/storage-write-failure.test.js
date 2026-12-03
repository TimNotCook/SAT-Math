/* 审计 03-005：存储写失败不许静默吞掉。
 * 事故面：IDB 打不开（无痕/被禁用）时答案类回退原生 localStorage；原生也满时
 *        两处 catch 一个 `{ }` 一个 `console.warn`，内存副本还在，所以界面一切正常，
 *        用户继续答题，一刷新整份作答消失——丢数据的那一刻没有任何提示或留痕。
 * 本文件锁住：写失败必须计数、必须记下最后一条错误、必须广播事件。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot({ nativeThrows }) {
  const events = [];
  const store = {};
  const sandbox = {
    console,
    indexedDB: undefined,           // 模拟 IDB 不可用 → enabled=false
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { if (nativeThrows) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: (i) => Object.keys(store)[i],
    },
    navigator: { onLine: true, storage: undefined },
    location: { pathname: '/drill.html', href: 'https://x/drill.html' },
    document: {
      head: { appendChild() {} }, documentElement: { appendChild() {} },
      body: { appendChild() {} },
      querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
      addEventListener() {}, createElement: () => ({ setAttribute() {}, style: {} }),
      readyState: 'complete',
    },
    window: {}, URLSearchParams, JSON, Date, Promise, Math,
    setTimeout: (fn) => { try { fn(); } catch (e) {} return 1; }, clearTimeout() {},
    setInterval: () => 1, clearInterval() {},
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = (o || {}).detail; } },
    dispatchEvent: (ev) => { events.push(ev); return true; },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'big-store.js'), 'utf8'), sandbox);
  return { B: sandbox.TD_BIG || sandbox.window.TD_BIG, events, sandbox };
}

test('IDB 不可用 + 原生也写不进：必须计数、留错因、广播事件', async () => {
  const { B, events } = boot({ nativeThrows: true });
  await B.ready;
  B.setItem('tdsat_app_v1', '{"sections":{}}');
  await B.flush();
  assert.ok(B.writeFailures >= 1, '写失败没有任何计数，等于静默丢数据（03-005）');
  assert.ok(/Quota/i.test(B.lastWriteError || ''), '没有留下最后一条失败原因，线上无从诊断');
  const ev = events.filter((e) => e.type === 'td:storage-write-failed');
  assert.ok(ev.length >= 1, '写失败没有广播事件，界面无法提示用户"这次没存上"');
  assert.strictEqual(ev[0].detail.key, 'tdsat_app_v1', '事件没带上是哪个键失败');
});

test('写成功时不产生失败记录（不许误报）', async () => {
  const { B, events } = boot({ nativeThrows: false });
  await B.ready;
  B.setItem('tdsat_app_v1', '{"sections":{}}');
  await B.flush();
  assert.strictEqual(B.writeFailures, 0, '正常写入被误记成失败');
  assert.strictEqual(events.filter((e) => e.type === 'td:storage-write-failed').length, 0);
});

test('界面真的会告诉用户：监听失败事件并弹出不会自动消失的提示条', () => {
  const s = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(s.includes("addEventListener('td:storage-write-failed'"), 'app-core 没监听写失败事件，事件发了也没人管');
  assert.ok(s.includes('showStorageUnsaved'), '缺少提示函数');
  const fn = s.slice(s.indexOf('function showStorageUnsaved'), s.indexOf("addEventListener('td:storage-write-failed'"));
  assert.ok(fn.includes('没能存到本机'), '提示没说清后果');
  assert.ok(fn.includes('刷新') && fn.includes('丢失'), '提示没警告刷新会丢');
  assert.ok(!fn.includes('setTimeout'), '这条提示不能自动消失，否则用户仍然错过');
  assert.ok(s.includes('storageWarnedCount'), '缺"已提示过"标记，会反复弹');
});
