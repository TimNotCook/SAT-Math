/* 未登录兜底：有作答才建匿名账号，已登录不动，空状态不建。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');

function boot(seed, answers, opts = {}) {
  const store = Object.assign({}, seed || {});
  const calls = { signUp: 0, signIn: 0, signOut: 0, notify: 0, upload: 0 };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { if (opts.writeFail) throw new Error('quota'); store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), head: { appendChild() {} }, addEventListener() {} },
    navigator: { language: 'zh' },
    CustomEvent: function () {}, Blob: function () {}, FileReader: function () {},
    setTimeout: (fn, ms) => { if (opts.kickNow && ms === 5000) fn(); return 0; }, clearTimeout: () => {},
    Promise, JSON, Date, Math, Number, String, Object, Array,
  };
  sandbox.window = sandbox;
  sandbox.window.TD_APP = {
    state: {},
    countAnswers: () => answers,
    answerPack: () => ({ v: 1, sec: { L1: { 'U1-01': { v: 'B', c: true } } } }),
  };
  sandbox.window.TDSupa = {
    signUpPassword: () => { calls.signUp += 1; return Promise.resolve({}); },
    signInPassword: () => { calls.signIn += 1; return Promise.resolve({}); },
    signOut: () => { calls.signOut += 1; delete store['tdsat_auth_v1']; return Promise.resolve(true); },
  };
  if (opts.cloud) {
    sandbox.window.TD_CLOUD_CONFIG = { endpoint: 'https://cloud.example', publishableKey: 'pk' };
    sandbox.window.WorkBuddyCloud = {
      createWorkBuddyCloud: () => ({
        auth: {
          getSession: () => Promise.resolve({ data: { session: { user: opts.user } } }),
          onAuthStateChange: () => {},
        },
        storage: {
          userPath: (uid, name) => 'users/' + uid + '/satmath/answers/' + name,
          from: () => ({
            upload: () => { calls.upload += 1; return Promise.resolve({}); },
            list: () => Promise.resolve({ data: [] }),
            remove: () => Promise.resolve({}),
          }),
        },
      }),
    };
  }
  sandbox.window.TDSync = { notify: () => { calls.notify += 1; } };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return { A: sandbox.window.TD_ANSWER_CLOUD, store, calls };
}

test('有作答且未登录：自动建匿名账号并触发同步', async () => {
  const { A, store, calls } = boot({}, 2);
  const r = await A.anonBoot();
  assert.equal(r.ok, true);
  assert.equal(calls.signUp, 1, '没有发起注册');
  assert.ok(store['tdsat_anon_acct_v1'], '匿名凭据没落盘');
  assert.equal(calls.notify, 1, '建号后没有触发同步');
});

test('已经登录：不去建匿名账号', async () => {
  const { A, calls } = boot({ tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000 }) }, 2);
  const r = await A.anonBoot();
  assert.equal(r.hasAccount, true);
  assert.equal(calls.signUp + calls.signIn, 0);
});

test('本机没有作答：不建空账号', async () => {
  const { A, calls } = boot({}, 0);
  const r = await A.anonBoot();
  assert.equal(r.empty, true);
  assert.equal(calls.signUp, 0);
});

test('自动备份带防回退守卫：本机变少就不覆盖云端', () => {
  const src = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(src.indexOf("var COUNT_KEY = 'tdsat_ans_cloud_count_v1'") >= 0, '没有记录上次备份条数');
  assert.ok(src.indexOf("mark(false, 0, 'shrink')") >= 0, '没有 shrink 分支');
  assert.ok(src.indexOf("reason !== 'manual' && lastCnt && cnt < lastCnt - 1") >= 0, '没有拦住变少的自动上传');
});

test('建号靠抢时间：答一题就排，页面空闲兜底 6 秒', () => {
  const src = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(src.indexOf('var ANON_DELAY = 6000') >= 0, '空闲兜底不是 6 秒');
  assert.ok(src.indexOf('if (!cloudOff() && !anonState().ok) kickAnon()') >= 0, 'noteSave 没有排建号');
  assert.ok(src.indexOf('function kickAnon()') >= 0, '缺 kickAnon');
  assert.ok(src.indexOf('}, 5000);') >= 0, '建号没有 5 秒起步');
});

test('失败原因写进状态，面板才能解释', () => {
  const src = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(src.indexOf('err: failMsg') >= 0, '失败原因没落到 anon_state');
  assert.ok(src.indexOf('ANON_RETRY = 45 * 1000') >= 0, '失败重试间隔不是 45 秒');
  assert.ok(src.indexOf('netFail ? Date.now() - ANON_RETRY + 15000') >= 0, '网络失败后没有 15 秒重试');
});

/* 2026-12-08：匿名建号是用户没点按钮就发生的，隐私说明写了、界面也得有开关与告知。 */
test('关掉云端自动留底后：不建号、不上传，开关可逆', async () => {
  const { A, store, calls } = boot({ tdsat_cloud_off_v1: '1' }, 2);
  assert.equal(A.cloudOff(), true, 'cloudOff() 没读到开关');
  const r = await A.anonBoot();
  assert.equal(r.off, true, '关了开关还在建号');
  assert.equal(calls.signUp, 0, '关了开关仍发起注册');
  assert.equal(A.setCloudOff(false), false, 'setCloudOff(false) 没把开关清掉');
  const r2 = await A.anonBoot();
  assert.equal(r2.ok, true, '重新打开后没建号');
  assert.equal(calls.signUp, 1);
});

test('建号成功只告知一次（notice 一次性旗标）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(src.indexOf("var ANON_NOTICE_KEY = 'tdsat_anon_notice_v1'") >= 0, '缺一次性旗标');
  assert.ok(src.indexOf('if (isNew) { try { anonNotice(); } catch (eN) { } }') >= 0, '新建档案后没有告知');
  assert.ok(src.indexOf('function anonNotice()') >= 0, '缺告知组件');
  assert.ok(src.indexOf('cloudOff: cloudOff') >= 0 && src.indexOf('setCloudOff: setCloudOff') >= 0, '开关没有对外暴露');
});

test('关掉自动留底后，排队中的匿名自动备份也要放弃', () => {
  const src = fs.readFileSync(path.join(ROOT, 'answer-cloud.js'), 'utf8');
  assert.ok(src.indexOf("reason !== 'manual' && cloudOff() && isAnonUser(u)") >= 0,
    '备份入口没有复核开关，关闭前排队的一次自动上传仍会发出');
  assert.ok(src.indexOf('function isAnonUser(u)') >= 0, '缺匿名账号身份判断');
  assert.ok(src.indexOf('if (!realSession()) kickAnon(); noteSave();') >= 0,
    '重新打开后没有按真实会话状态补登录/差量上传');
});

test('关闭自动留底：匿名会话不再上传，返回 off', async () => {
  const user = { id: 'anon-1', email: 'anon.x@example.com' };
  const { A, calls } = boot({
    tdsat_cloud_off_v1: '1',
    tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000, user }),
    tdsat_anon_acct_v1: JSON.stringify({ email: user.email, pass: 'p' }),
  }, 2, { cloud: true, user });
  const r = await A.backupNow('auto');
  assert.equal(r.off, true, '匿名会话关掉开关后 backupNow 仍在上传');
  assert.equal(calls.upload, 0, '关掉自动留底后仍发生了云上传');
});

test('关闭自动留底：真账号登录后的同步不被误停', async () => {
  const user = { id: 'real-1', email: 'tim@example.com' };
  const { A, calls } = boot({
    tdsat_cloud_off_v1: '1',
    tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000, user }),
    tdsat_anon_acct_v1: JSON.stringify({ email: 'anon.x@example.com', pass: 'p' }),
  }, 2, { cloud: true, user });
  const r = await A.backupNow('auto');
  assert.equal(r.ok, true, '真账号被匿名开关误伤');
  assert.ok(calls.upload >= 1, '真账号关掉匿名留底后无法备份');
});

test('关闭自动留底：匿名会话要退出，档案同步也不能继续', () => {
  const user = { id: 'anon-1', email: 'anon.x@example.com' };
  const { A, calls } = boot({
    tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000, user }),
    tdsat_anon_acct_v1: JSON.stringify({ email: user.email, pass: 'p' }),
  }, 2);
  A.setCloudOff(true);
  assert.equal(calls.signOut, 1, '匿名会话没退出，cloud-account 仍会继续同步档案');
});

test('关闭自动留底：真账号会话不能被误退出', () => {
  const user = { id: 'real-1', email: 'tim@example.com' };
  const { A, calls } = boot({
    tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000, user }),
    tdsat_anon_acct_v1: JSON.stringify({ email: 'anon.x@example.com', pass: 'p' }),
  }, 2);
  A.setCloudOff(true);
  assert.equal(calls.signOut, 0, '真账号被匿名开关误退出');
});

test('本机存储写不进：开关不能假装关掉，也不退出匿名会话', () => {
  const user = { id: 'anon-1', email: 'anon.x@example.com' };
  const { A, calls } = boot({
    tdsat_auth_v1: JSON.stringify({ access: 'x', expiresAt: Date.now() + 3600000, user }),
    tdsat_anon_acct_v1: JSON.stringify({ email: user.email, pass: 'p' }),
  }, 2, { writeFail: true });
  assert.equal(A.setCloudOff(true), false, '存储写不进却返回已关闭');
  assert.equal(A.cloudOff(), false, '存储写不进却读到了关闭状态');
  assert.equal(calls.signOut, 0, '开关没落下却先把匿名会话退了');
});

test('关掉后再打开：匿名会话被退出后必须重新登录，不能只看 state.ok', () => {
  const acc = JSON.stringify({ email: 'anon.x@example.com', pass: 'p' });
  const { A, calls } = boot({
    tdsat_cloud_off_v1: '1',
    tdsat_anon_acct_v1: acc,
    tdsat_anon_state_v1: JSON.stringify({ ok: true, email: 'anon.x@example.com' }),
  }, 2, { kickNow: true });
  assert.equal(A.setCloudOff(false), false);
  assert.equal(calls.signIn, 1, '重新打开后没有补匿名登录：备份会一直 needLogin');
});
