/* test/storage-budget.test.js — 本机存储配额守门
 *
 * 2026-11-29 用户实测：做题时反复弹「本机存储已满」。进度本身很小，元凶是
 * 每份模考报告里重复的 report.wrongDetail / report.weakTopics，以及登录同步
 * 基线 tdsprofile_base_v1 又整份复制一遍。旧清理只删草稿，所以清完仍然写不进。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const GUARD = fs.readFileSync(path.join(ROOT, 'storage-guard.js'), 'utf8');
const EXAM = fs.readFileSync(path.join(ROOT, 'exam.js'), 'utf8');
const CORE = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
const BIG = fs.readFileSync(path.join(ROOT, 'big-store.js'), 'utf8');
const DRILL = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');

function storageMock(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _dump() { return Object.fromEntries(map); },
  };
}
function runGuard(seed) {
  const store = storageMock(seed);
  const window = {};
  vm.runInNewContext(GUARD, { window, localStorage: store, setTimeout: () => {}, console });
  return { window, store };
}

function rec(i) {
  return {
    date: 1700000000000 + i, mode: 'mock', total: 44, correct: 41,
    detail: [{ id: 'Q1', correct: false, answer: 'A', given: 'B' }],
    report: {
      units: [{ name: '代数' }],
      topics: [{ name: '1.1', n: 1 }],
      priority: [{ name: '1.1', reason: '错 1 条' }],
      weakTopics: Array.from({ length: 44 }, (_, k) => ({ name: 'topic ' + k, n: 1, ids: ['TD-11-01'] })),
      wrongDetail: Array.from({ length: 44 }, () => ({ id: 'TD-11-01', hint: 'x'.repeat(40), topic: '1.1' })),
      correct: 41, total: 44,
    },
  };
}

test('存量模考记录：只删页面没读的派生报告字段，保留 units/topics/priority', () => {
  const records = [rec(1), rec(2)];
  const { window, store } = runGuard({ 'tdsat_exam_suite_results_v1': JSON.stringify(records) });
  window.TD_STORAGE.compactResults();
  const after = JSON.parse(store.getItem('tdsat_exam_suite_results_v1'));
  assert.equal(after.length, 2);
  after.forEach((r) => {
    assert.ok(!('wrongDetail' in r.report), 'wrongDetail 还在白占空间');
    assert.ok(!('weakTopics' in r.report), 'weakTopics 还在重复 topics');
    assert.ok(Array.isArray(r.report.units), 'units 被误删');
    assert.ok(Array.isArray(r.report.topics), 'topics 被误删');
    assert.ok(Array.isArray(r.report.priority), 'priority 被误删');
  });
});

test('同步基线 tdsprofile_base_v1 里的旧成绩也压缩，避免同一份历史存两遍', () => {
  const records = [rec(3), rec(4)];
  const base = { owner: 'u1', ts: 1, payload: { 'tdsat_exam_suite_results_v1': JSON.stringify(records), 'tdsat_app_v1': '{}' } };
  const { window, store } = runGuard({ 'tdprofile_base_v1': JSON.stringify(base) });
  window.TD_STORAGE.compactBase();
  const after = JSON.parse(store.getItem('tdprofile_base_v1'));
  const arr = JSON.parse(after.payload['tdsat_exam_suite_results_v1']);
  assert.ok(!('wrongDetail' in arr[0].report));
  assert.ok(!('weakTopics' in arr[0].report));
  assert.equal(after.payload['tdsat_app_v1'], '{}', '别的同步键被误删');
});

test('新交卷成绩不写重复 report 字段，写失败会先清缓存再重试', () => {
  assert.match(EXAM, /function compactReport\(rep\)/);
  assert.match(EXAM, /delete out\.wrongDetail/);
  assert.match(EXAM, /delete out\.weakTopics/);
  assert.match(EXAM, /report: compactReport\(rep\)/);
  assert.match(EXAM, /TD_STORAGE\.free\(3, 10\)/, '交卷保存失败没有释放缓存');
  assert.match(EXAM, /while \(!resultSaved && all\.length > 6\)/, '极端配额下没有丢最老记录保当前成绩');
});

test('做题落盘前检查水位，失败后走统一存储守卫而不是只删草稿', () => {
  assert.match(CORE, /TD_STORAGE\.usage\(\) > 4\.1 \* 1024 \* 1024/);
  assert.match(CORE, /TD_STORAGE\.free\(3, 10\)/);
  assert.ok(CORE.indexOf('TD_STORAGE') < CORE.indexOf('TD_TrimDrafts'), '优先走统一守卫，守卫未加载才退回草稿清理');
});

test('五个做题/记录页面都先加载 storage-guard', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(html, /storage-guard\.js\?v=/, f + ' 没引 storage-guard');
  }
});


/* 2026-12-08 复现：屏蔽 IndexedDB + localStorage 后答一题，顶栏仍写「本机已保存」，
   同一屏的红色提示却说「这次改动没能存到本机」。BigStore 的 setItem 先同步返回、
   IndexedDB 异步失败，页面只看 save() 返回值就会永远以为写成功。刷新即丢。 */
test('BigStore 记录每个键最近一次成功/失败时间', () => {
  assert.match(BIG, /var failAt = Object\.create\(null\), okAt = Object\.create\(null\)/);
  assert.match(BIG, /failAt\[String\(k\)\] = Date\.now\(\)/);
  assert.match(BIG, /okAt\[k\] = Date\.now\(\)/);
  assert.match(BIG, /writeState: function \(k\)/);
  assert.match(BIG, /\(failAt\[k\] \|\| 0\) > \(okAt\[k\] \|\| 0\) \? 'fail' : 'ok'/);
});

test('练习页在异步写失败后改口，不宣布已保存；英文同样报失败', () => {
  assert.match(DRILL, /addEventListener\('td:storage-write-failed'/);
  assert.match(DRILL, /TD_BIG\.writeState\('tdsat_app_v1'\)/);
  assert.match(DRILL, /function paintStorageWriteFailed/);
  assert.match(DRILL, /if \(bigWriteFailed\(\)\) ok = false;/);
  assert.match(DRILL, /k !== 'tdsat_app_v1' && k !== 'tdsat_progress_save_v1'/);
  assert.match(DRILL, /var isErr = base\.indexOf\('存档异常'\) >= 0 \|\| base\.indexOf\('保存失败'\) >= 0;/);
});
