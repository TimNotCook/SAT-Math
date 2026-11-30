/* 答案找回：主状态被云端旧档/配额/旧快照顶掉后，本机日志与存档要能把答案补回来，
   而且只能「补缺」——不能把用户后来主动清掉的作答又翻出来。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot(seed) {
  const store = Object.assign({}, seed || {});
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i],
    },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      body: { appendChild() {} },
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, removeChild() {},
      createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, addEventListener() {}, appendChild() {}, setAttribute() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout,
    addEventListener() {}, console,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { A: sandbox.window.TD_APP, store };
}

const SEC = 'L1';

test('主状态丢失答案，启动时从本机日志补回', () => {
  const journal = { [SEC]: { 'U1-01': { v: 'B', c: false, t: 111 } } };
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } }, last: null }),
    tdsat_ans_journal_v1: JSON.stringify(journal),
  });
  const st = A.secState(SEC, false);
  assert.ok(st && st.answers['U1-01'] && st.answers['U1-01'].v === 'B', '日志里的作答没有补回主状态');
  const disk = JSON.parse(store.tdsat_app_v1);
  assert.ok(disk.sections[SEC].answers['U1-01'], '补回结果没有落盘，刷新后还会丢');
});

test('日志补回不覆盖已有作答，也不把用户清掉的题复活', () => {
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: { 'U1-01': { v: 'C', correct: true, ts: 500 } }, marks: {}, cursor: 0 } }, last: null }),
    tdsat_ans_journal_v1: JSON.stringify({ [SEC]: { 'U1-01': { v: 'A', c: false, t: 111 } } }),
  });
  const st = A.secState(SEC, false);
  assert.equal(st.answers['U1-01'].v, 'C', '日志的旧答案覆盖了主状态里的新答案');
  /* 取消作答后写盘会把日志一起更新成「没有这题」 */
  A.setAnswer(SEC, 'U1-01', '');
  assert.ok(!A.secState(SEC, false).answers['U1-01']);
  const j = JSON.parse(store.tdsat_ans_journal_v1 || '{}');
  assert.ok(!(j[SEC] && j[SEC]['U1-01']), '取消作答后日志还留着旧答案，下次启动会把它复活');
});

test('日志里的导入来源标记跟着补回', () => {
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: {} }),
    tdsat_ans_journal_v1: JSON.stringify({ [SEC]: { 'U1-01': { v: 'B', c: false, t: 1, src: 'imported_wrong_json_v1' } } }),
  });
  const a = A.secState(SEC, false).answers['U1-01'];
  assert.equal(a.importSrc, 'imported_wrong_json_v1', '补回后丢了导入来源，错题会被当成真实作答');
});

test('存档槽里的作答能补回（progress-save 格式）', () => {
  const archive = {
    producer: 'tdsat-bluebook', version: 1, savedAt: 42,
    position: { sec: SEC, n: 1 },
    sections: { [SEC]: { answers: { 'U1-02': { v: 'D', correct: false, ts: 42 } }, marks: {}, cursor: 0 } },
  };
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } } }),
    tdsat_progress_save_v1: JSON.stringify(archive),
  });
  const r = A.recoverAll();
  assert.ok(r.archive >= 1, '存档槽里的作答没有被找回');
  assert.equal(A.secState(SEC, false).answers['U1-02'].v, 'D');
});

test('云端上一版备份里的作答能补回（payload 格式）', () => {
  const app = { sections: { [SEC]: { answers: { 'U1-03': { v: 'A', correct: false, ts: 9 } } } } };
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: {} }),
    tdsat_cloud_backup_v1: JSON.stringify({ savedAt: 9, payload: { tdsat_app_v1: JSON.stringify(app) } }),
  });
  const r = A.recoverAll();
  assert.ok(r.cloud >= 1, '云端备份里的作答没有被找回');
  assert.equal(A.secState(SEC, false).answers['U1-03'].v, 'A');
});

test('云端模块把本机答案日志排除在同步集合之外', () => {
  const SRC = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.match(SRC, /'tdsat_ans_journal_v1':\s*1/, '答案日志仍在同步集合里，applyPayload 会把它一起删掉');
  assert.match(SRC, /applyArchive\(payload, opts\)[\s\S]*?repairFromJournal/, '整份替换后没有用本机日志补回答案');
});
