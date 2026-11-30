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
  /* 启动自动找回已经会把整节空掉的板块补上，所以 recoverAll 可能返回 0——
     这里要守的是「答案回到了主状态」，不是它从哪个入口回来。 */
  const r = A.recoverAll();
  const st = A.secState(SEC, false);
  assert.ok(st.answers['U1-02'] && st.answers['U1-02'].v === 'D', '存档槽里的作答没有回到主状态');
  assert.ok(r.archive >= 1 || st.answers['U1-02'], '存档槽既没在启动补回，也没在手动找回里补回');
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

/* 配额事故：整节答案被吃空（不是个别题），日志里没有那一节，只有存档槽/
   云端备份还留着完整一节。启动必须自动补回来，否则用户看到「一节全空」。 */
test('某节答案整体丢失时，启动自动从存档槽补回该节', () => {
  const archive = { savedAt: 1, sections: { [SEC]: { answers: { 'U1-01': { v: 'B', correct: false, ts: 900 }, 'U1-02': { v: 'D', correct: true, ts: 901 } }, marks: {}, cursor: 0 } } };
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } }, last: null }),
    tdsat_progress_save_v1: JSON.stringify(archive),
  });
  const st = A.secState(SEC, false);
  assert.ok(st && st.answers['U1-01'] && st.answers['U1-02'], '整节丢失的答案没有自动补回');
  const disk = JSON.parse(store.tdsat_app_v1);
  assert.ok(disk.sections[SEC].answers['U1-02'], '自动补回的结果没有落盘');
});

test('自动补回不碰已有作答的板块，也不改答案', () => {
  const archive = { sections: { [SEC]: { answers: { 'U1-01': { v: 'A', correct: false, ts: 1 } } } } };
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: { 'U1-01': { v: 'C', correct: true, ts: 500 } }, marks: {}, cursor: 0 } } }),
    tdsat_progress_save_v1: JSON.stringify(archive),
  });
  const st = A.secState(SEC, false);
  assert.equal(st.answers['U1-01'].v, 'C', '自动补回把已有的新答案覆盖成了旧的');
});

test('影子快照能把整节被覆盖的作答补回来（recoverAll 第一顺位）', () => {
  const shadow = { t: 900, sec: { [SEC]: { 'U1-01': { v: 'B', c: true }, 'U1-02': { v: 'D', c: false } } } };
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } }, last: null }),
    tdsat_ans_shadow_v1: JSON.stringify(shadow),
  });
  const r = A.recoverAll();
  assert.equal(r.shadow, 2, '影子快照没补回两条');
  const st = A.secState(SEC, false);
  assert.equal(st.answers['U1-01'].v, 'B');
  assert.equal(st.answers['U1-02'].v, 'D');
  assert.ok(JSON.parse(store.tdsat_app_v1).sections[SEC].answers['U1-02'], '补回结果没落盘');
});

test('影子快照只增不减：作答变少时不覆盖更全的一份', () => {
  const shadow = { t: 900, sec: { [SEC]: { 'U1-01': { v: 'A', c: true }, 'U1-02': { v: 'A', c: true }, 'U1-03': { v: 'A', c: true }, 'U1-04': { v: 'A', c: true }, 'U1-05': { v: 'A', c: true } } } };
  const { A, store } = boot({ tdsat_ans_shadow_v1: JSON.stringify(shadow) });
  A.shadowWrite({ sections: { [SEC]: { answers: { 'U1-01': { v: 'A', correct: true, ts: 1 } } } } });
  const kept = JSON.parse(store.tdsat_ans_shadow_v1);
  assert.equal(Object.keys(kept.sec[SEC]).length, 5, '变少时影子被覆盖，最全的一份丢了');
});

/* 主状态整节空掉、连存档槽也没有时，错题本里的作答也算真答案：
   items 带 matchSec/matchId/given，能直接补回那一节。 */
test('整节丢失时从错题本补回作答', () => {
  const wb = { items: [{ key: 'i:U1-01', matchId: 'U1-01', matchSec: SEC, given: 'B', importedAt: 7 }] };
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } } }),
    tdsat_imported_wrong_v1: JSON.stringify(wb),
  });
  const st = A.secState(SEC, false);
  assert.ok(st.answers['U1-01'] && st.answers['U1-01'].v === 'B', '错题本里的作答没有补回');
  assert.equal(st.answers['U1-01'].correct, false, '错题本里的题应当按答错恢复');
});

/* 模考留档 detail 里有 section/id/given：交过卷的答案不能因为一次配额故障就消失。 */
test('整节丢失时从模考留档补回作答', () => {
  const rs = [{ date: 9, detail: [{ id: 'U1-02', section: SEC, given: 'D', correct: true }] }];
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } } }),
    tdsat_exam_suite_results_v1: JSON.stringify(rs),
  });
  const st = A.secState(SEC, false);
  assert.ok(st.answers['U1-02'] && st.answers['U1-02'].v === 'D', '模考留档里的作答没有补回');
});

/* 同一节同时有错题本和模考留档：先合进来的来源不能把另一个来源挡在外面。 */
test('多个来源同时能补同一节时全部合入', () => {
  const wb = { items: [{ key: 'i:U1-01', matchId: 'U1-01', matchSec: SEC, given: 'B' }] };
  const rs = [{ date: 9, detail: [{ id: 'U1-02', section: SEC, given: 'D', correct: true }] }];
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } } }),
    tdsat_imported_wrong_v1: JSON.stringify(wb),
    tdsat_exam_suite_results_v1: JSON.stringify(rs),
  });
  const st = A.secState(SEC, false);
  assert.ok(st.answers['U1-01'] && st.answers['U1-02'], '同一节的多个来源只合进来一个');
});
