/* 记录页账号隔离回归：同一台设备换过账号时，history.html 不能把上一个账号的
   模考成绩、未做完卷画给当前账号看。错题本早已按 owner 过滤，记录页曾经漏掉，
   于是 A 的成绩会出现在 B 的记录页里。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');

function fakeEl() {
  return {
    innerHTML: '', hidden: false, dataset: {},
    classList: { add() {}, remove() {}, toggle() { return true; } },
    setAttribute() {}, getAttribute() { return null; }, appendChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, insertAdjacentHTML(pos, html) { this.innerHTML += html; },
  };
}

function boot(store) {
  const els = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      key: i => Object.keys(store)[i] ?? null,
      get length() { return Object.keys(store).length; },
    },
    location: { search: '', hash: '', pathname: '/', href: '', replaceState() {}, assign() {} },
    history: { replaceState() {} },
    document: {
      getElementById: id => (els[id] = els[id] || fakeEl()),
      querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {},
      body: { classList: { add() {}, remove() {}, toggle() { return true; } }, appendChild() {} },
      createElement: () => fakeEl(),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, addEventListener() {},
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['grade-core.js', 'grade-explain.js', 'history-page.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return els.histList.innerHTML;
}

const rec = (o, date) => ({ date, mode: 'quiz', total: 1, correct: 1, detail: [], report: {}, o });

test('记录页只画当前账号的成绩，并明确提示别人的记录已隐藏', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-B' }),
    tdsat_owner_device_v1: 'uid-A',
    tdsat_owner_stamped_v1: '1',
    tdsat_exam_suite_results_v1: JSON.stringify([rec('uid-A', 1765000000000), rec('uid-B', 1765000001000)]),
  };
  const html = boot(store);
  assert.strictEqual((html.match(/<section class="hist-bar/g) || []).length, 1, 'B 的记录页画出了 A 的成绩');
  assert.ok(/另有 1 条其他登录账号的记录/.test(html), '没有提示别人的记录已隐藏');
});

test('记录页只有别人的记录时落到「其他账号的记录已隐藏」，而不是谎称没有记录', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-B' }),
    tdsat_owner_device_v1: 'uid-A',
    tdsat_owner_stamped_v1: '1',
    tdsat_exam_suite_results_v1: JSON.stringify([rec('uid-A', 1765000000000)]),
  };
  const html = boot(store);
  assert.ok(/其他账号的记录已隐藏/.test(html), '空态仍说「还没有记录」');
  assert.ok(!/还没有模考或抽查记录/.test(html), '空态泄露了错误结论');
});

test('history.html 先加载归属模块，再加载记录页', () => {
  const h = fs.readFileSync(path.join(ROOT, 'history.html'), 'utf8');
  const core = h.indexOf('grade-core.js');
  const page = h.indexOf('history-page.js');
  assert.ok(core > 0 && page > 0 && core < page, '缺 grade-core.js 或加载晚于 history-page.js');
});
