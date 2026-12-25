'use strict';
/* 2026-12-24 第二轮：用户说「但我不要本地」——
   草稿必须能云同步，但不能要求登录 WorkBuddy。改走本站 Supabase 账号：
   cloud-account.js 把最近 8 张草稿打成一个带 ts 的原子包 tdsat_draft_pack_v1@o<uid>，
   随进度 payload 一起上云；换设备登录同一本站账号后解包写回本机草稿库。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function boot(seed, scope, timers) {
  const store = Object.assign({}, seed);
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
      key: i => Object.keys(store)[i] || null,
      get length() { return Object.keys(store).length; },
    },
    location: { pathname: '/', href: '', reload() {} },
    document: {
      readyState: 'loading',
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
      body: { style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
      documentElement: { style: {}, classList: { add() {}, remove() {} }, setAttribute() {} },
    },
    navigator: { language: 'zh' }, setTimeout: (fn) => { if (timers) timers.push(fn); return timers ? timers.length : 1; }, clearTimeout() {},
    setInterval: () => 1, clearInterval() {}, addEventListener() {}, URLSearchParams, JSON,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('cloud-account.js'), sandbox);
  if (scope) sandbox.TD_OWNER = { scopeSuffix: () => scope, draftKey: k => k + scope };
  return { sandbox, M: sandbox.window.TD_CLOUD_MERGE, pack: sandbox.window.TDDraftPack, store };
}

function seedDraft(store, suf, id, ts, data) {
  store['tdsat_draft_v1_' + id + suf] = data || ('data:image/jpeg;base64,IMG_' + id);
  store['tdsat_draft_index_v1' + suf] = JSON.stringify([{ id, ts, n: 3, pts: 9, bbox: [0, 0, 50, 50], source: 'snapshot' }]);
}

test('云端草稿包：原始草稿键不进 payload，带 ts 的包进 payload', () => {
  const suf = '@oU1';
  const store = {};
  seedDraft(store, suf, 'Q1', 100);
  const { pack, sandbox } = boot(store, suf);
  pack.build();
  const raw = sandbox.localStorage.getItem('tdsat_draft_pack_v1' + suf);
  assert.ok(raw, '没生成云端草稿包');
  const p = JSON.parse(raw);
  assert.equal(p.items.Q1.d, 'data:image/jpeg;base64,IMG_Q1');
  assert.equal(p.items.Q1.m.id, 'Q1');
  const snap = sandbox.TD_CLOUD_MERGE.snapshot();
  assert.ok(snap['tdsat_draft_pack_v1' + suf], '进度 payload 没带草稿包');
  assert.ok(!Object.keys(snap).some(k => /^tdsat_draft_v1_/.test(k) || /^tdsat_draft_index_v1/.test(k)), '原始草稿键不该直接进 payload');
});

test('云端草稿包只带最新 8 张，且换账号作用域的包不会混进当前 payload', () => {
  const suf = '@oU1';
  const store = { ['tdsat_draft_pack_v1@oOTHER']: JSON.stringify({ v: 1, ts: 999, items: {} }) };
  const idx = [];
  for (let i = 1; i <= 12; i++) {
    store['tdsat_draft_v1_Q' + i + suf] = 'data:image/jpeg;base64,X' + i;
    idx.push({ id: 'Q' + i, ts: i * 10, n: 1, source: 'snapshot' });
  }
  store['tdsat_draft_index_v1' + suf] = JSON.stringify(idx);
  const B = boot(store, suf);
  B.pack.build();
  const p = JSON.parse(B.store['tdsat_draft_pack_v1' + suf]);
  assert.deepEqual(Object.keys(p.items).sort(), ['Q10', 'Q11', 'Q12', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9']);
  const snap = B.sandbox.TD_CLOUD_MERGE.snapshot();
  assert.ok(!snap['tdsat_draft_pack_v1@oOTHER'], '别的账号的草稿包混进了当前账号云档');
});

test('整包按 ts 取新：另一台设备有新草稿时，旧包不会盖掉新包', () => {
  const suf = '@oU1';
  const localOld = JSON.stringify({ v: 1, ts: 100, items: { Q1: { t: 10, m: { id: 'Q1', ts: 10, source: 'snapshot' }, d: 'data:image/jpeg;base64,OLD' } } });
  const cloudNew = JSON.stringify({ v: 1, ts: 200, items: { Q1: { t: 20, m: { id: 'Q1', ts: 20, source: 'upload' }, d: 'data:image/jpeg;base64,NEW' } } });
  const { M } = boot({ ['tdsat_draft_pack_v1' + suf]: localOld }, suf);
  const out = M.mergeLocalWithCloud({ ['tdsat_draft_pack_v1' + suf]: cloudNew });
  assert.equal(out['tdsat_draft_pack_v1' + suf], cloudNew, '旧草稿包盖掉了云端更新的包');
});

test('换设备登录同一本站账号：解包写回草稿库；别的设备删掉的云草稿会跟着清掉；本机私有草稿不受影响', () => {
  const suf = '@oU1';
  const aStore = {};
  seedDraft(aStore, suf, 'Q1', 100);
  const a = boot(aStore, suf);
  a.pack.build();
  const packRaw = a.store['tdsat_draft_pack_v1' + suf];

  const bSeed = { ['tdsat_draft_v1_LOCALONLY' + suf]: 'data:image/jpeg;base64,MINE', ['tdsat_draft_index_v1' + suf]: JSON.stringify([{ id: 'LOCALONLY', ts: 5, n: 1, source: 'snapshot' }]) };
  const b = boot(bSeed, suf);
  b.pack.unpack('tdsat_draft_pack_v1' + suf, packRaw);
  assert.equal(b.store['tdsat_draft_v1_Q1' + suf], 'data:image/jpeg;base64,IMG_Q1', '云草稿没写回本机');
  const idxB = JSON.parse(b.store['tdsat_draft_index_v1' + suf]);
  assert.ok(idxB.find(x => x.id === 'Q1' && x.cloud === 1));
  assert.ok(idxB.find(x => x.id === 'LOCALONLY'), '本机自己的草稿被误删');

  /* 设备 A 删掉 Q1 → 新空包（ts 更大）→ 设备 B 解包后云草稿也消失，本机私有草稿仍在 */
  const emptyPack = JSON.stringify({ v: 1, ts: 999, items: {} });
  b.pack.unpack('tdsat_draft_pack_v1' + suf, emptyPack);
  assert.ok(!b.store['tdsat_draft_v1_Q1' + suf], '别的设备删掉的草稿还留在本机');
  const idxC = JSON.parse(b.store['tdsat_draft_index_v1' + suf]);
  assert.ok(!idxC.find(x => x.id === 'Q1'));
  assert.ok(idxC.find(x => x.id === 'LOCALONLY') && b.store['tdsat_draft_v1_LOCALONLY' + suf]);
});

test('错题页：草稿状态区分本站账号云同步/未登录，登录按钮走本站账号面板，不再出现 WorkBuddy', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /已同步云端/);
  assert.match(wp, /data-draft-cloud-login="1"/);
  assert.match(wp, /TD_ACCOUNT\.open\('account'\)/);
  assert.match(wp, /TDDraftPack\.touch\(\)/);
  assert.doesNotMatch(wp, /登录 WorkBuddy 后自动上云|登录 WorkBuddy Cloud 后查看|data-draft-signin/);
  const card = wp.slice(wp.indexOf('function draftCard('), wp.indexOf('function draftShotInner('));
  assert.doesNotMatch(card, /WorkBuddy/);
  const acct = read('cloud-account.js');
  assert.match(acct, /signedIn: function \(\) \{ return !!user; \}/);
  assert.match(acct, /window\.TDDraftPack = \{/);
});


test('停笔防抖：touch 不再当场重打整包；800ms 后才落盘并通知云端', () => {
  const suf = '@oU1';
  seedDraft({}, suf, 'Q1', 100);
  const store = {};
  seedDraft(store, suf, 'Q1', 100, 'data:image/jpeg;base64,' + 'A'.repeat(100000));
  const timers = [];
  const B = boot(store, suf, timers);
  B.pack.touch();
  assert.ok(!B.store['tdsat_draft_pack_v1' + suf], 'touch 当场同步打包了，落笔时会卡主线程');
  assert.ok(timers.length >= 1, 'touch 没有排防抖定时器');
  /* 模拟定时器到点 */
  const fn = timers[timers.length - 1];
  fn();
  assert.ok(B.store['tdsat_draft_pack_v1' + suf], '防抖到点后没落包');
  const p = JSON.parse(B.store['tdsat_draft_pack_v1' + suf]);
  assert.equal(p.items.Q1.d, 'data:image/jpeg;base64,' + 'A'.repeat(100000));
});

test('草稿包不再重复携带手写矢量对应的整张截图；补传照片仍保留原图', () => {
  const suf = '@oU1';
  const vec = { v: 1, ts: 200, w: 390, h: 844, strokes: [{ t: 'pen', c: '#111', s: 1, p: [[0.1, 0.1, 0.5]] }] };
  const store = {
    ['tdsat_draft_v1_QV' + suf]: 'data:image/png;base64,' + 'A'.repeat(300000),
    ['tdsat_draft_vec_v1_QV' + suf]: JSON.stringify(vec),
    ['tdsat_draft_v1_QP' + suf]: 'data:image/jpeg;base64,PHOTO',
    ['tdsat_draft_vec_v1_QP' + suf]: JSON.stringify(vec),
    ['tdsat_draft_index_v1' + suf]: JSON.stringify([
      { id: 'QV', ts: 201, n: 1, source: 'snapshot' },
      { id: 'QP', ts: 202, n: 0, source: 'upload' }
    ]),
    ['tdsat_draft_vec_index_v1' + suf]: JSON.stringify([{ id: 'QV', ts: 200 }, { id: 'QP', ts: 200 }])
  };
  const B = boot(store, suf);
  B.pack.build();
  const p = JSON.parse(B.store['tdsat_draft_pack_v1' + suf]);
  assert.equal(p.items.QV.d, undefined, '矢量草稿还塞了 300KB 重复截图');
  assert.ok(p.items.QV.v && p.items.QV.v.strokes.length, '矢量草稿丢了笔迹');
  assert.equal(p.items.QP.d, 'data:image/jpeg;base64,PHOTO', '补传照片的原图被误删');
});

test('本地哈希不再逐字符扫描草稿包里的 base64，但包更新仍能被识别', () => {
  const suf = '@oU1';
  const big = 'A'.repeat(1500000);
  const store = {};
  store['tdsat_draft_pack_v1' + suf] = JSON.stringify({ v: 1, ts: 100, items: { Q1: { t: 1, d: big } } });
  const B = boot(store, suf);
  const M = B.M;
  const h1 = M.localHash();
  B.store['tdsat_draft_pack_v1' + suf] = JSON.stringify({ v: 1, ts: 101, items: { Q1: { t: 1, d: big } } });
  const h2 = M.localHash();
  assert.ok(h1 && h2);
  assert.notEqual(h1, h2, '草稿包 ts 变了但哈希没变，会漏同步');
  const src = read('cloud-account.js');
  assert.doesNotMatch(src.slice(src.indexOf('function snapshot()'), src.indexOf('function localHash()')), /ensureDraftPack\(\)/,
    'snapshot 里又在轮询路径同步打整包');
  assert.match(src, /function packHashSig\(v\)/);
});
