/* 单题钉子：每题一条同步落盘的小记录，管住「答完最后一题立刻刷新」这种场景。
   整包主状态要过 IndexedDB 异步事务，刷断就只落个半截；钉子几十字节、同步写。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SEC = 'L1';
const PIN = 'tdpin_@@' + SEC + '@@';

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

test('主状态整包没落盘、只剩钉子：启动时全部补回并落盘', () => {
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } }, last: null }),
    [PIN + 'U1-01']: 'B|1000',
    [PIN + 'U1-02']: 'C|1001',
    [PIN + 'U1-03']: 'D|1002',
  });
  const st = A.secState(SEC, false);
  ['U1-01', 'U1-02', 'U1-03'].forEach(function (q) {
    assert.ok(st && st.answers[q] && st.answers[q].v, '钉子里的 ' + q + ' 没有补回');
  });
  assert.equal(A.countAnswers(A.state), 3, '补回条数不对');
  const disk = JSON.parse(store.tdsat_app_v1);
  assert.equal(Object.keys(disk.sections[SEC].answers).length, 3, '补回结果没有落盘');
});

test('钉子比主状态新：用较新的那份，不丢最后一笔', () => {
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: { 'U1-01': { v: 'A', correct: false, ts: 100 } }, marks: {}, cursor: 0 } }, last: null }),
    [PIN + 'U1-01']: 'D|900',
  });
  assert.equal(A.secState(SEC, false).answers['U1-01'].v, 'D', '较新的钉子没有生效');
});

test('钉子比主状态旧：不覆盖已有的新答案', () => {
  const { A } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: { 'U1-01': { v: 'A', correct: true, ts: 900 } }, marks: {}, cursor: 0 } }, last: null }),
    [PIN + 'U1-01']: 'B|100',
  });
  assert.equal(A.secState(SEC, false).answers['U1-01'].v, 'A', '旧钉子把新答案盖了');
});

test('用户亲手清掉的题：墓碑挡住，不许复活', () => {
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0 } }, last: null }),
    [PIN + 'U1-01']: '#DEL#|900',
  });
  assert.equal(A.countAnswers(A.state), 0, '墓碑被当成答案补回来了');
});

test('重新作答之后，旧钉子不许把清掉的答案复活', () => {
  /* redoAt 是「用户亲手清空」的时间线：比它旧的钉子/日志/存档都只能算历史，
     补回来就会让「重新作答」看起来什么都没清。 */
  const { A, store } = boot({
    tdsat_app_v1: JSON.stringify({ sections: { [SEC]: { answers: {}, marks: {}, cursor: 0, redoAt: 2000 } }, last: null }),
    [PIN + 'U1-01']: 'A|1500',
    [PIN + 'U1-02']: 'B|2500',
  });
  const left = A.state.sections[SEC].answers || {};
  assert.equal(left['U1-01'], undefined, '重做前的老答案被钉子补回来了');
  assert.equal(left['U1-02'] && left['U1-02'].v, 'B', '重做之后的新答案应该照常补回');
  const core = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.match(core, /function repairFromJournal[\s\S]*?if \(st\.redoAt && !\(Number\(e\.t\) > Number\(st\.redoAt\)\)\) return;/, '日志补答没认重做时间线');
  assert.match(core, /function recoverFromArchive[\s\S]*?if \(st\.redoAt && !\(t > Number\(st\.redoAt\)\)\) return;/, '存档补答没认重做时间线');
  const drill = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  assert.match(drill, /st\.answers = \{\};[\s\S]*?st\.redoAt = Date\.now\(\);/, '重新作答没有留清空时间点');
});

test('答题与清空都同步写钉子（含墓碑）', () => {
  const { A, store } = boot({});
  A.setAnswer(SEC, 'U1-01', 'B');
  assert.ok(store[PIN + 'U1-01'] && store[PIN + 'U1-01'].indexOf('#O') === 0 && store[PIN + 'U1-01'].indexOf('B|') > 0, '作答没有钉住');
  A.setAnswer(SEC, 'U1-01', '');
  assert.ok(store[PIN + 'U1-01'].indexOf('#DEL#|') > 0, '清空没有写墓碑');
  assert.equal(A.countAnswers(A.state), 0);
});

test('钉子走原生 localStorage，不进 IndexedDB 大仓库前缀', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(src.indexOf("var PIN_PREFIX = 'tdpin_@@'") >= 0, '钉子前缀改了');
  assert.ok(src.indexOf('try { pinSync(st); }') >= 0, '写盘前没有先钉住');
});
