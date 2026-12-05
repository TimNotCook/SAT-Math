/* 注册后的邮箱确权状态机：注册完先发信、再撤本地会话，人必须去邮箱点一下。
   事故面：图形码挡得住「随手刷」，挡不住「有脚本、能批量填表」的人；
   真正拖住批量注册的是收件箱。这里把状态机从 cloud-account.js 抽出来真跑，
   不查字符串——release-hygiene 也要求新测试走执行型（静态断言只降不升）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ACC = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
const SUPA = fs.readFileSync(path.join(ROOT, 'supa-cloud.js'), 'utf8');

function loadMailWait(nowRef, seed) {
  const start = ACC.indexOf("var SIGNUP_GUARD_KEY = 'tdsat_signup_guard_v1';");
  const end = ACC.indexOf('  function field(labelText, inputType, placeholder, autocomplete) {');
  assert.ok(start > 0 && end > start, '找不到验证码 / 邮箱确权代码块');

  const store = Object.assign({}, seed || {});
  const RealDate = Date;
  const FakeDate = new Proxy(RealDate, {
    get(target, key) {
      if (key === 'now') return () => nowRef.v;
      return target[key];
    },
  });
  const sandbox = {
    window: { crypto: { getRandomValues: (a) => a.fill(7) } },
    navigator: { webdriver: false, userAgent: 'Mozilla/5.0 Chrome/146', languages: ['zh-CN'] },
    location: { hostname: 'timnotcook.github.io' },
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    document: { documentElement: { getAttribute: () => 'light' }, createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }), style: {} }) },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    Date: FakeDate, Math, String, Number, JSON, Object, Array, console,
    trText: (s) => s,
    trTpl: (t, v) => String(t).replace(/\{(\w+)\}/g, (m, k) => String(v[k])),
  };
  vm.createContext(sandbox);
  vm.runInContext(
    ACC.slice(start, end)
    + '\nthis.API = { MAIL_WAIT_KEY, MAIL_RESEND_GAP, MAIL_WAIT_TTL, mailWaitStart, mailWaitClear,'
    + ' mailWaitLeft, getWait: () => mailWait, reload: () => { mailWait = mailWaitLoad(); return mailWait; } };',
    sandbox,
  );
  return { api: sandbox.API, store };
}

test('注册后进入等待确认状态：60 秒冷却、地址落盘', () => {
  const nowRef = { v: 1796467000000 };
  const { api, store } = loadMailWait(nowRef, {});
  assert.strictEqual(api.mailWaitLeft(), 0, '还没发信时不应该有冷却');
  api.mailWaitStart('tim@example.com');
  assert.strictEqual(api.getWait().mail, 'tim@example.com');
  assert.strictEqual(api.mailWaitLeft(), 60000, '刚发完要等满 60 秒');
  assert.ok(store[api.MAIL_WAIT_KEY], '等待状态必须落盘，刷新后还要提示去邮箱');
  const saved = JSON.parse(store[api.MAIL_WAIT_KEY]);
  assert.strictEqual(saved.mail, 'tim@example.com');
  assert.strictEqual(saved.at, nowRef.v);
});

test('冷却随时间走完，且刷新后能读回同一个地址', () => {
  const nowRef = { v: 1796467000000 };
  const first = loadMailWait(nowRef, {});
  first.api.mailWaitStart('tim@example.com');
  nowRef.v += 30000;
  assert.strictEqual(first.api.mailWaitLeft(), 30000);
  nowRef.v += 30001;
  assert.strictEqual(first.api.mailWaitLeft(), 0, '过了 60 秒就该允许重发');

  const second = loadMailWait(nowRef, first.store);
  const back = second.api.reload();
  assert.strictEqual(back.mail, 'tim@example.com', '重新打开页面还要知道在等哪个邮箱');
});

test('等待状态挂过一天自动作废，不长期占着注册面板', () => {
  const nowRef = { v: 1796467000000 };
  const { api, store } = loadMailWait(nowRef, {});
  api.mailWaitStart('tim@example.com');
  nowRef.v += api.MAIL_WAIT_TTL + 1000;
  assert.strictEqual(api.reload(), null, '过期的等待状态要自己消失');
  assert.strictEqual(api.mailWaitLeft(), 0);
});

test('清除等待状态同时清掉落盘', () => {
  const nowRef = { v: 1796467000000 };
  const { api, store } = loadMailWait(nowRef, {});
  api.mailWaitStart('tim@example.com');
  api.mailWaitClear();
  assert.strictEqual(api.getWait(), null);
  assert.ok(!(api.MAIL_WAIT_KEY in store), '清掉后本地不该再留记录');
});

test('重发冷却与服务端限流对齐（60 秒）', () => {
  const nowRef = { v: 0 };
  const { api } = loadMailWait(nowRef, {});
  assert.strictEqual(api.MAIL_RESEND_GAP, 60000, 'Supabase 对同一邮箱就是 60 秒冷却，前端不能比它短');
});

test('确权邮件走 Supabase 自带通道，且不允许顺手建号', () => {
  assert.ok(SUPA.includes('async function sendMailLink(email)'), '缺少 sendMailLink');
  const at = SUPA.indexOf('async function sendMailLink(email)');
  const body = SUPA.slice(at, at + 900);
  assert.ok(body.includes("'/auth/v1/otp'"), '必须走 /auth/v1/otp');
  assert.ok(body.includes('create_user: false'), '确权信不能顺手建号，否则又开一条灌号的路');
  assert.ok(body.includes('redirect_to'), '要带 redirect_to，否则回跳会丢 /SAT-Math/ 路径');
  assert.ok(SUPA.includes('sendMailLink: sendMailLink'), '没有导出就拿不到通道');
});
