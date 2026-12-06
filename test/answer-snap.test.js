/* 本机时间点快照：定期留档、按时间点找回、不把快照塞进云端与导出。 */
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

test('recoverAll 能从时间点快照补回答案', () => {
  const { A, store } = boot();
  store['tdsat_snap_1700000000000'] = JSON.stringify({ t: 1700000000000, sec: { [SEC]: { 'U1-01': { v: 'C', c: true } } } });
  const r = A.recoverAll();
  assert.ok(r.timing >= 1, '时间点快照一条都没补回来');
  assert.ok(r.total >= 1);
  const st = A.state;
  assert.equal(st.sections[SEC].answers['U1-01'].v, 'C');
});

test('时间点快照只留最近 10 份', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(src.indexOf("var SNAP_KEEP = 10;") >= 0, '快照保留份数不是 10');
  assert.ok(src.indexOf('while (ks.length > SNAP_KEEP)') >= 0, '快照没有做数量裁剪');
});

test('写盘成功后才写快照，且带 10 分钟节流', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.ok(src.indexOf('try { snapTick(st); }') >= 0, '写盘流程里没接快照');
  assert.ok(src.indexOf('var SNAP_GAP = 10 * 60 * 1000;') >= 0, '快照没有节流间隔');
});

test('快照不进云端导出与文件夹备份', () => {
  const ac = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  const acFilter = ac.slice(ac.indexOf('var BACKUP_SKIP'), ac.indexOf('function exportLocalBackup'));
  const acSkipMatch = acFilter.match(/var BACKUP_SKIP_RE = (\/[^\n]+\/);/);
  assert.ok(acSkipMatch, '本机备份缺少统一的内部键排除规则');
  const acSkipRe = new Function('return ' + acSkipMatch[1])();
  for (const key of ['tdsat_snap_x', 'tdsat_anon_x', 'tdsat_ans_cloud_x']) {
    assert.ok(acSkipRe.test(key), '本机备份会把 ' + key + ' 一起导出');
  }
  const fb = fs.readFileSync(path.join(ROOT, 'folder-backup.js'), 'utf8');
  const skipMatch = fb.match(/var SKIP_RE = (\/[^\n]+\/);/);
  assert.ok(skipMatch, '文件夹备份缺少统一的内部键排除规则');
  const skipRe = new Function('return ' + skipMatch[1])();
  for (const key of ['tdsat_snap_x', 'tdsat_anon_x', 'tdsat_ans_cloud_x']) {
    assert.ok(skipRe.test(key), '文件夹备份没有排除 ' + key);
  }
  assert.doesNotMatch(fb, /alert\(/, '文件夹备份又用原生 alert 打断用户');
});
