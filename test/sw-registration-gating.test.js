/* test/sw-registration-gating.test.js — 锁「SW 安装不和首屏题库抢带宽」
 *
 * 2026-12-07 产品裁决：SW install 会缓存核心页面 + 题库 + 首屏脚本，
 * 旧逻辑在 load 后 1.2 秒注册，弱网下正好和题库/业务脚本抢带宽。
 * 现在必须等 load 后 5 秒再注册：首屏和题库先跑完，离线能力稍后装上。
 *
 * 这是行为测试：在 vm 里跑真实 theme.js，用假 navigator/document/timer
 * 观察 register() 的调用时机，而不是 grep 源码字符串。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(resolve(ROOT, 'theme.js'), 'utf8');

function makeEnv(pathname = '/drill.html') {
  let now = 0;
  let seq = 0;
  let timers = [];
  const listeners = new Map();
  const registerCalls = [];

  function on(key, fn) {
    if (!listeners.has(key)) listeners.set(key, []);
    listeners.get(key).push(fn);
  }
  function fire(key, ev) {
    for (const fn of [...(listeners.get(key) || [])]) fn(ev || { type: key.split(':').pop() });
  }

  const root = {
    attrs: {},
    style: { setProperty() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; }
  };
  const document = {
    documentElement: root,
    body: { appendChild() {} },
    readyState: 'complete',
    title: '',
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { on('doc:' + type, fn); },
    createElement() {
      return { setAttribute() {}, appendChild() {}, querySelector() { return null; }, style: {}, innerHTML: '' };
    }
  };
  const windowObj = {
    addEventListener(type, fn) { on('win:' + type, fn); },
    dispatchEvent(ev) { fire('win:' + ev.type, ev); },
    requestIdleCallback: null
  };
  function storage() {
    const store = new Map();
    return {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    };
  }
  const navigator = {
    onLine: true,
    serviceWorker: {
      register(url, opts) {
        registerCalls.push({ url, opts, at: now });
        return Promise.resolve({ active: { postMessage() {} } });
      },
      ready: Promise.resolve({ active: { postMessage() {} } })
    }
  };
  const sandbox = {
    console,
    document,
    window: windowObj,
    navigator,
    localStorage: storage(),
    sessionStorage: storage(),
    location: {
      protocol: 'https:',
      hostname: 'example.test',
      href: 'https://example.test' + pathname,
      pathname
    },
    performance: { getEntriesByType() { return []; } },
    URL,
    Promise,
    Date,
    String,
    Number,
    Object,
    Array,
    Math,
    JSON,
    RegExp,
    Error,
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.push({ id, fn, due: now + ms, ms });
      return id;
    },
    clearTimeout(id) { timers = timers.filter((t) => t.id !== id); }
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'theme.js' });

  async function tick(ms) {
    const target = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.due <= target).sort((a, b) => a.due - b.due)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      now = due.due;
      due.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
    now = target;
  }

  return { registerCalls, fire, tick };
}

test('SW 在 load 后 5 秒才注册，不和首屏题库抢带宽', async () => {
  const env = makeEnv('/drill.html');
  assert.equal(env.registerCalls.length, 0, '页面就绪时不应立刻注册 SW');
  await env.tick(4999);
  assert.equal(env.registerCalls.length, 0, '5 秒前不应注册');
  await env.tick(1);
  assert.equal(env.registerCalls.length, 1, 'load 后 5 秒必须注册');
  const examEnv = makeEnv('/exam.html');
  await examEnv.tick(14999);
  assert.equal(examEnv.registerCalls.length, 0, '模考页 15 秒前不应注册 SW');
  await examEnv.tick(1);
  assert.equal(examEnv.registerCalls.length, 1, '模考页 load 后 15 秒必须注册');
});
