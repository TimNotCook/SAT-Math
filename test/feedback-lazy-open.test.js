/* 意见箱懒加载入口行为测试：真把 lazy-apps.js 放进 vm 沙箱执行。
   锁住三条底线：
   1) 空闲预取/队列预取正在下载脚本时，用户点入口不会被吞（下载完自动补开面板）；
   2) 冷启动点击下载完成后直接开面板，不跳走 GitHub Issues；
   3) 下载失败时不静默吞点击，按原有兜底回退到 GitHub Issues，且不残留「待打开」标记。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(ROOT, 'lazy-apps.js'), 'utf8');

function runLazy(opts = {}) {
  const listeners = [];
  const timers = [];
  const assigned = [];
  const opened = [];
  const scripts = [{ getAttribute: (k) => (k === 'src' ? 'feedback-box.js?v=1' : '') }];

  const document = {
    documentElement: { lang: 'zh-CN' },
    body: { appendChild() {} },
    addEventListener(type, fn) { if (type === 'click') listeners.push(fn); },
    querySelectorAll(sel) {
      return sel === 'script[data-td-app][data-td-lazy]' ? scripts : [];
    },
    querySelector() { return null; },
    getElementById() { return null; },
    createElement() {
      return { style: {}, dataset: {}, setAttribute() {}, appendChild() {} };
    },
  };

  let pendingResolvers = [];
  const loads = [];
  const TD_LOAD_APP = (name) => {
    loads.push(name);
    return new Promise((resolve) => { pendingResolvers.push(resolve); });
  };

  const sandbox = {
    document,
    localStorage: { getItem() { return null; } },
    location: { assign(u) { assigned.push(u); } },
    requestIdleCallback: (fn) => fn(),
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout() {},
    console: { error() {} },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    addEventListener() {},
    dispatchEvent() {},
    Promise,
    Array,
    JSON,
    String,
    Math,
    TD_LOAD_APP,
  };
  sandbox.window = sandbox;
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.TDFeedback = { open() { opened.push('open'); } };

  vm.runInNewContext(src, sandbox, { filename: 'lazy-apps.js' });

  function clickEntry() {
    const entry = {
      dataset: {},
      style: {},
      setAttribute() {},
      getAttribute(k) { return k === 'href' ? 'https://github.com/TimNotCook/SAT-Math/issues' : null; },
      closest(sel) { return sel === '[data-td-feedback-open]' ? entry : null; },
    };
    let prevented = false, stopped = false;
    const ev = {
      target: { closest(sel) { return sel === '[data-td-feedback-open]' ? entry : null; } },
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; },
    };
    for (const fn of listeners) fn(ev);
    return { prevented, stopped };
  }

  function finishLoad(ok) {
    const rs = pendingResolvers;
    pendingResolvers = [];
    if (ok) sandbox.TDFeedback = { open() { opened.push('open'); } };
    for (const r of rs) r(ok);
  }

  function runTimers() {
    const ts = timers.splice(0);
    for (const fn of ts) fn();
  }

  return { clickEntry, finishLoad, runTimers, opened, assigned, loads, sandbox };
}

const tick = () => new Promise((r) => setImmediate(r));

test('空闲预取下载期间点击意见箱，下载完成后自动补开面板（不吞首点）', async () => {
  const t = runLazy();
  t.runTimers(); // 触发 1500ms 的 preloadIdle，开始预取（TD_LOAD_APP 尚未返回）
  assert.deepEqual(t.loads, ['feedback-box.js'], '预取应已开始下载 feedback-box.js');

  const c = t.clickEntry();
  assert.equal(c.prevented, true, '预取中点击应被接管，不直接跳 GitHub');
  assert.equal(t.opened.length, 0, '脚本未下完前还没打开');

  t.finishLoad(true);
  await tick();
  assert.equal(t.opened.length, 1, '预取下载完成后必须补开一次意见箱面板');
  assert.equal(t.assigned.length, 0, '成功下载不应跳去 GitHub Issues');
});

test('冷启动首次点击下载完成后开面板，不跳 GitHub', async () => {
  const t = runLazy();
  t.clickEntry();
  assert.deepEqual(t.loads, ['feedback-box.js']);
  t.finishLoad(true);
  await tick();
  assert.equal(t.opened.length, 1);
  assert.equal(t.assigned.length, 0);
});

test('脚本下载失败时回退 GitHub Issues，且不残留待打开状态', async () => {
  const t = runLazy();
  t.runTimers();
  t.clickEntry(); // 预取进行中点击，标记 fbWantOpen
  t.finishLoad(false);
  await tick();
  assert.equal(t.opened.length, 0);

  // 预取失败后用户再次主动点击：这次仍失败 → 走 location.assign 回退 Issues
  t.clickEntry();
  t.finishLoad(false);
  await tick();
  assert.equal(t.assigned.length, 1);
  assert.match(t.assigned[0], /github\.com\/TimNotCook\/SAT-Math\/issues/);
  assert.equal(t.opened.length, 0);
});
