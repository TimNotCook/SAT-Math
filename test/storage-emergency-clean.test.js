/* 本机配额满时，一键清理只动可再生的草稿/分析/笔迹缓存，
   答题记录、答案日志、进度存档、导入错题必须原样保留。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
function boot(seed) {
  const store = Object.assign({}, seed);
  const localStorage = {
    get length() { return Object.keys(store).length; },
    key(i) { return Object.keys(store)[i] || null; },
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
  const sandbox = {
    console,
    localStorage,
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, body: { appendChild() {} },
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {}, removeChild() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, addEventListener() {}, clearTimeout() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { win: sandbox, store };
}

test('TD_EmergencyClean 保留答题/进度/导入，只清草稿缓存与旧笔迹', () => {
  const seed = {
    tdsat_app_v1: '{"sections":{}}',
    tdsat_ans_journal_v1: '{"x":1}',
    tdsat_progress_save_v1: '{"sections":{}}',
    tdsat_imported_wrong_v1: '{"items":[]}',
    tdsat_scratch_drill_a: 'OLD1',
    tdsat_scratch_drill_b: 'OLD2',
    tdsat_scratch_drill_c: 'CURRENT',
    tdsat_draft_ai_v1_q1: 'BIG-AI-CACHE',
    tdsat_draft_ai_v1_q2: 'BIG-AI-CACHE-2',
  };
  const { win, store } = boot(seed);
  assert.equal(typeof win.TD_EmergencyClean, 'function');
  const freed = win.TD_EmergencyClean(1);
  assert.ok(freed > 0, '没有释放任何空间');
  for (const k of ['tdsat_app_v1', 'tdsat_ans_journal_v1', 'tdsat_progress_save_v1', 'tdsat_imported_wrong_v1']) {
    assert.ok(k in store, '误删了不可再生数据：' + k);
  }
  assert.ok(!('tdsat_draft_ai_v1_q1' in store), 'AI 分析缓存没清掉');
  assert.ok(!('tdsat_draft_ai_v1_q2' in store), 'AI 分析缓存没清掉');
  assert.ok('tdsat_scratch_drill_b' in store && 'tdsat_scratch_drill_c' in store, '当前/上一题的笔迹应保留');
  assert.ok(!('tdsat_scratch_drill_a' in store), '最老的笔迹没清掉');
});

test('存储警告里有可点的「立即清理空间」按钮', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(src.includes("btn.textContent = '立即清理空间'"), '警告条没有一键清理入口');
  assert.ok(src.includes('window.TD_EmergencyClean(1)'), '按钮没有调用紧急清理');
  assert.ok(src.includes('ok = save()'), '清理后没有重试保存当前作答');
});
