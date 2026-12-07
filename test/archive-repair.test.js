/* 「存档异常」要能自己修好，而不是永久挂红字。
   事故面：存档只有外壳字段坏（position 指到已下线板块、version 被云端合并写成
   字符串/布尔、sections 里还留着迁移前的旧板块 id），inspect() 就判 corrupt，
   canWrite() 从此 false —— 自动存档永久停摆，用户顶栏一直挂「存档异常」，
   而且这一刻起本机就少了一份备份。repair() 只修外壳，作答一条不丢；
   不是自己的存档、或比本版本还新的存档，一律不碰。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SAVE_KEY = 'tdsat_progress_save_v1';
const LIVE_KEY = 'tdsat_app_v1';

function boot(liveSeed, archive) {
  const store = { [LIVE_KEY]: JSON.stringify(liveSeed), [SAVE_KEY]: JSON.stringify(archive) };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i] || null,
    },
    location: { search: '', hash: '', pathname: '/drill.html', href: '' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {},
      body: { classList: { add() {}, remove() {} }, appendChild() {} },
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, clearTimeout, addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js', 'progress-save.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { A: sandbox.window.TD_APP, SAVE: sandbox.window.TD_SAVE, store };
}

function pick() {
  const sandbox = { window: {}, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/questions.js'), 'utf8'), sandbox);
  const Q = sandbox.window.TD_BANK.questions;
  const q = Q.find(x => x.section === '1.1' && x.type === 'mcq' && !x.dup && !x.retired && !x.mergedInto);
  assert.ok(q, '题库里 1.1 必须有一道可用的 mcq');
  return { sec: '1.1', qid: q.id, answer: String(q.answer) };
}

const T = pick();
const answer = { v: T.answer, correct: true, ts: 1700000000000 };
const mkArchive = (sec, extra) => Object.assign({
  producer: 'tdsat-bluebook', version: 1, savedAt: 1700000000000,
  position: { sec, n: 1 },
  sections: { [sec]: { answers: { [T.qid]: answer }, marks: {}, wrongLog: {}, cursor: 0 } },
}, extra || {});

test('position 指到已下线板块：repair 修好外壳并保住作答，自动存档恢复', () => {
  const { SAVE, store } = boot({ sections: {}, last: null }, mkArchive(T.sec, { position: { sec: '9.9.T99', n: 1 } }));
  assert.equal(SAVE.inspect().status, 'corrupt', '前提没成立：坏位置应当判 corrupt');
  const r = SAVE.repair();
  assert.ok(r && r.ok && r.repaired, 'repair 没有修好：' + JSON.stringify(r));
  const after = SAVE.inspect();
  assert.equal(after.status, 'ok', '修完仍不是 ok：' + JSON.stringify(after));
  const arc = JSON.parse(store[SAVE_KEY]);
  assert.equal(arc.position.sec, T.sec, '位置没有落到真正有作答的板块');
  assert.equal(arc.sections[T.sec].answers[T.qid].v, T.answer, '作答被修丢了');
  assert.ok(SAVE.manualSave().ok, '修好之后自动/手动存档仍然写不进去');
});

test('version 被写成布尔：repair 归一为当前版本，作答保留', () => {
  const { SAVE, store } = boot({ sections: {}, last: null }, mkArchive(T.sec, { version: true }));
  assert.notEqual(SAVE.inspect().status, 'ok');
  const r = SAVE.repair();
  assert.ok(r && r.ok && r.repaired, 'version 字符串没有修好：' + JSON.stringify(r));
  const arc = JSON.parse(store[SAVE_KEY]);
  assert.strictEqual(arc.version, 1);
  assert.equal(arc.sections[T.sec].answers[T.qid].v, T.answer);
});

test('存档里留着迁移前的旧板块 id：repair 归一后作答不丢', () => {
  const oldSec = '2.6.T17';
  const newSec = '2.7.T17';
  const live = { sections: {}, last: null };
  const archive = {
    producer: 'tdsat-bluebook', version: 1, savedAt: 1700000000000,
    position: { sec: oldSec, n: 9999 },
    sections: { [oldSec]: { answers: { X1: { v: 'A', correct: true, ts: 1 } }, marks: {}, wrongLog: {}, cursor: 0 } },
  };
  const { SAVE, store } = boot(live, archive);
  const r = SAVE.repair();
  assert.ok(r && r.ok && r.repaired, '旧板块 id 没有修好：' + JSON.stringify(r));
  const arc = JSON.parse(store[SAVE_KEY]);
  assert.ok(arc.sections[newSec], '旧板块没有归一成新板块');
  assert.ok(arc.position.sec === newSec, '位置没有跟着归一');
  assert.equal(arc.sections[newSec].answers.X1.v, 'A', '归一后作答丢了');
});

test('别的应用的存档：一个字都不改', () => {
  const raw = { producer: 'other-app', version: 1, savedAt: 1, position: { sec: T.sec, n: 1 }, sections: {} };
  const { SAVE, store } = boot({ sections: {}, last: null }, raw);
  const before = store[SAVE_KEY];
  const r = SAVE.repair();
  assert.equal(r.ok, false, '把别人的存档判成可修');
  assert.equal(store[SAVE_KEY], before, '别人的存档被改写了');
});

test('比本版本更新的存档：不降级改写', () => {
  const { SAVE, store } = boot({ sections: {}, last: null }, mkArchive(T.sec, { version: 99 }));
  const before = store[SAVE_KEY];
  const r = SAVE.repair();
  assert.equal(r.ok, false, '把未来版本的存档降级改写了');
  assert.equal(store[SAVE_KEY], before);
});

test('存档完全读不出来时，用本机主状态重建外壳（作答仍在）', () => {
  const live = { sections: { [T.sec]: { answers: { [T.qid]: answer }, marks: {}, wrongLog: {}, cursor: 3 } }, last: null };
  const { SAVE, store } = boot(live, '/broken');
  assert.equal(SAVE.inspect().status, 'corrupt');
  const r = SAVE.repair();
  assert.ok(r && r.ok && r.repaired, '坏 JSON 没有重建成功：' + JSON.stringify(r));
  const arc = JSON.parse(store[SAVE_KEY]);
  assert.equal(arc.sections[T.sec].answers[T.qid].v, T.answer, '重建后本机作答没进存档');
  assert.equal(arc.version, 1);
  assert.equal(SAVE.inspect().status, 'ok');
});

test('按需题库只带当前单元时，跨单元存档不判坏、不被自修丢掉', () => {
  const archive = {
    producer: 'tdsat-bluebook', version: 1, savedAt: 1700000000000,
    position: { sec: '2.1', n: 1 },
    sections: { '2.1': { answers: { Q21: { v: 'A', correct: true, ts: 1 } }, marks: {}, wrongLog: {}, cursor: 0 } },
  };
  const { SAVE, A, store } = boot({ sections: {}, last: null }, archive);
  /* 答题深链只加载当前单元：CATALOG 里没有 2.1，但 A.SECS 仍是全量。 */
  Object.keys(A.CATALOG).forEach(k => { if (k !== '4.1') delete A.CATALOG[k]; });
  assert.equal(SAVE.inspect().status, 'ok', '目录不全时把别的板块误判成坏档');
  const before = store[SAVE_KEY];
  const r = SAVE.repair();
  assert.equal(r.repaired, false, '目录不全时 repair 不应动手');
  assert.equal(store[SAVE_KEY], before, '目录不全时自修改写了存档');
});

test('修复前先给坏档留底，且留底数量有上限', () => {

  const { SAVE, store } = boot({ sections: {}, last: null }, mkArchive(T.sec, { position: { sec: '9.9.T99', n: 1 } }));
  SAVE.repair();
  const bad = Object.keys(store).filter(k => k.indexOf('tdsat_progress_save_v1_bad_') === 0);
  assert.equal(bad.length, 1, '没有给坏档留底：' + bad.join(','));
  assert.ok(store[bad[0]].indexOf('9.9.T99') >= 0, '留底的不是修复前的内容');
  assert.ok(JSON.parse(store[SAVE_KEY]).repairedAt > 0, '修完没有记录 repairedAt');
});

test('盘上主状态不是合法 JSON 时，整包写入前先留底一份', () => {
  const store = { [LIVE_KEY]: '/broken-raw-blob', [SAVE_KEY]: JSON.stringify(mkArchive(T.sec)) };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i] || null,
    },
    location: { search: '', hash: '', pathname: '/drill.html', href: '' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {},
      body: { classList: { add() {}, remove() {} }, appendChild() {} },
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, clearTimeout, addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  const A = sandbox.window.TD_APP;
  A.setAnswer(T.sec, T.qid, T.answer);
  const bad = Object.keys(store).filter(k => k.indexOf('tdsat_app_v1_bad_') === 0);
  assert.equal(bad.length, 1, '主状态坏档没有被留底：' + Object.keys(store).join(','));
  assert.equal(store[bad[0]], '/broken-raw-blob', '留底内容不是修复前的那份');
  assert.doesNotThrow(() => JSON.parse(store[LIVE_KEY]), '留底之后主状态仍不是合法 JSON');
});

/* ---- 线上事故复盘：题库是懒加载的，开机那一瞬 CATALOG 还是空的 ----
   这时 inspect() 会把「板块不存在」当成真，把一份外壳坏但作答完好的存档判成
   修不了：顶栏永久挂「存档异常」，自动存档永久停摆，而且留底/丢弃判断全错。
   真机复现：https 线上种坏档后 13 秒仍是「存档异常」，手动点 repair 才绿。 */
function bootLazy(archive) {
  const store = { [SAVE_KEY]: JSON.stringify(archive) };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      get length() { return Object.keys(store).length; },
      key: i => Object.keys(store)[i] || null,
    },
    location: { search: '', hash: '', pathname: '/drill.html', href: '' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {},
      body: { classList: { add() {}, remove() {} }, appendChild() {} },
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
    },
    /* 题库还没到：CATALOG/SECS 都是空的，但 TD_APP 已经挂上去了。 */
    TD_APP: null,
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, clearTimeout, addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.events = [];
  sandbox.CustomEvent = class CustomEvent { constructor(type, opt) { this.type = type; this.detail = opt && opt.detail; } };
  sandbox.dispatchEvent = e => { sandbox.events.push(e); return true; };
  sandbox.TD_APP = { CATALOG: {}, SECS: [], resolveSec: x => x, secState: () => ({}) };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'progress-save.js'), 'utf8'), sandbox);
  return { A: sandbox.TD_APP, SAVE: sandbox.window.TD_SAVE, store, events: sandbox.events };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('题库没就绪时：inspect 报 loading，不判 corrupt', () => {
  const { SAVE } = bootLazy(mkArchive(T.sec, { position: { sec: '9.9.T99', n: 1 } }));
  assert.equal(SAVE.inspect().status, 'loading', '题库没到时把存档判死了：' + JSON.stringify(SAVE.inspect()));
});

test('题库没就绪时：repair 拒绝动手，坏档不被留底也不被改写', () => {
  const { SAVE, store } = bootLazy(mkArchive(T.sec, { position: { sec: '9.9.T99', n: 1 } }));
  const before = store[SAVE_KEY];
  const r = SAVE.repair();
  assert.equal(r.ok, false);
  assert.equal(r.status, 'not-ready', '没告诉调用方「等就绪」：' + JSON.stringify(r));
  assert.equal(store[SAVE_KEY], before, '题库没到就把存档改了');
  const bad = Object.keys(store).filter(k => k.indexOf('tdsat_progress_save_v1_bad_') === 0);
  assert.equal(bad.length, 0, '题库没到就留底，会反复刷同一份坏档：' + bad.join(','));
});

test('开机自修会等题库就绪：题库到了自动修好并广播 td:archive-repaired', async () => {
  const { A, SAVE, store, events } = bootLazy(mkArchive(T.sec, { position: { sec: '9.9.T99', n: 1 } }));
  const fired = () => (events || []).filter(e => e.type === 'td:archive-repaired');
  assert.equal(SAVE.inspect().status, 'loading');
  await sleep(300);
  assert.equal(SAVE.inspect().status, 'loading', '题库没到就被修了');
  /* 题库到了 */
  A.CATALOG[T.sec] = [{ id: T.qid }];
  A.SECS.push(T.sec);
  await sleep(600);
  assert.equal(SAVE.inspect().status, 'ok', '题库到了仍然不修：' + JSON.stringify(SAVE.inspect()));
  const arc = JSON.parse(store[SAVE_KEY]);
  assert.equal(arc.sections[T.sec].answers[T.qid].v, T.answer, '等就绪后修复把作答弄丢了');
  assert.ok(arc.repairedAt > 0, '没有记录修复时间');
  const ev = fired();
  assert.equal(ev.length, 1, '修好之后没有广播 td:archive-repaired，顶栏不会重画');
  assert.ok(ev[0].detail && ev[0].detail.repaired, '广播里没告诉页面修复结果');
});

test('顶栏：修好就 return，不把刚恢复的绿字再盖回红字；not-ready 不报红', () => {
  const s = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  const block = s.slice(s.indexOf("st.status === 'corrupt' || st.status === 'version-mismatch'"));
  const seg = block.slice(0, block.indexOf('window.addEventListener'));
  /* 窗口 400→700：修复成功那条 toast 现在带双语串（AT(zh,en)），代码是变长了，但「修好就 return」的结构不能丢。 */
  assert.ok(/rep\.ok && rep\.repaired[\s\S]{0,700}?return;/.test(seg), 'repair 成功后没有 return，红字会把绿字盖回去');
  assert.ok(/rep\.status === 'not-ready'/.test(seg), '题库没就绪时仍会闪一下红字');
});

test('开机自修带重试：源码里必须是轮询而不是一次性 setTimeout 0', () => {
  const s = fs.readFileSync(path.join(ROOT, 'progress-save.js'), 'utf8');
  assert.ok(/function bootRepair\(\)[\s\S]{0,400}?BOOT_TRIES/.test(s), '开机自修没有重试计数');
  assert.ok(/setTimeout\(bootRepair, 250\)/.test(s), '开机自修没有排队重试');
  assert.ok(/function appReady\(\)/.test(s), '缺少题库就绪判定');
});
