/* test/otp-channel.test.js — 邮箱验证码通道的真行为
 *
 * 背景：Supabase 免费版不许改邮件模板，正文里没有 {{ .Token }}，所以 6 位码
 * 改由站长发信中继投递官方 email_otp；cloud-config.js 的 supabase.otpCode 是
 * 总开关，中继探活失败时入口按 fail-closed 收起来，绝不给「点了收不到码」的按钮。
 *
 * 旧 test/otp-code-ui.test.js 靠正则看 supa-cloud.js 里有没有 `otpCode === true`、
 * `body.ok !== true` 这些字。这里把 codeReady / sendEmailCode / verifyOtp 连同
 * 账号判定抽进沙箱，用假 fetch / 假 raw 看它到底发了什么、拒了什么。
 * 面板 DOM（输入框语义、入口文案、退出中提示）留在 otp-code-ui.test.js。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');
const cloud = h.readText(ROOT, 'supa-cloud.js');

/**
 * @param {object} o
 * @param {boolean} o.otpCode     配置开关
 * @param {boolean} o.relayOk     探活结果（codeRelayOk）
 * @param {function} [o.fetchImpl] 发码用的假 fetch
 */
function boot(o) {
  const fetched = [];
  const rawCalls = [];
  const fetchImpl = o.fetchImpl || (() => Promise.resolve({
    ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ ok: true }))
  }));
  const ctx = h.runSource([
    'var window = globalThis;',
    'var CFG = { url: "https://proj.supabase.co", anonKey: "anon", siteUrl: "https://sat.example.test", otpCode: ' + (o.otpCode === true) + ' };',
    'var BASE = "https://proj.supabase.co";',
    'var KEY = "anon-key";',
    'var SITE_URL = "https://sat.example.test";',
    'var codeRelayOk = ' + (o.relayOk === true) + ', codeProbeStarted = true;',
    h.lineContaining(cloud, 'var RECOVER_KEY ='),
    h.lineContaining(cloud, 'INTERNAL_MAIL_DOMAIN ='),
    'function available() { return !!(BASE && KEY); }',
    h.balancedBlock(cloud, 'function withTimeout('),
    h.balancedBlock(cloud, 'function errOf('),
    h.balancedBlock(cloud, 'function authHeaders('),
    h.balancedBlock(cloud, 'function isInternalEmail('),
    h.balancedBlock(cloud, 'function idToEmail('),
    h.balancedBlock(cloud, 'function mailOf('),
    h.balancedBlock(cloud, 'function validEmail('),
    h.balancedBlock(cloud, 'function rejectInternalMail('),
    h.balancedBlock(cloud, 'function relayMsg('),
    h.balancedBlock(cloud, 'function codeReady('),
    h.balancedBlock(cloud, 'async function sendEmailCode('),
    h.balancedBlock(cloud, 'async function verifyOtp('),
    'function sessionFrom(r) { return { access: r.access_token, user: { email: r.email } }; }',
    'globalThis.api = { codeReady: codeReady, sendEmailCode: sendEmailCode, verifyOtp: verifyOtp };',
  ].join('\n'), {
    window: null, /* 下面用 var window = globalThis 覆盖 */
    TD_CLOUD_CONFIG: { supabase: { otpCode: (o.otpCode === true) } },
    fetch: (url, init) => { fetched.push({ url: url, init: init }); return fetchImpl(url, init); },
    raw: (p, opts) => { rawCalls.push({ path: p, opts: opts }); return Promise.resolve({ access_token: 'at', email: 'ok@example.com' }); },
    AbortController: class { constructor() { this.signal = {}; } abort() { } },
    setTimeout, clearTimeout, Promise, console, JSON, String, Number, Date, Object, Error,
  }, 'supa-otp.js');
  return { api: ctx.api, fetched, rawCalls };
}

test('codeReady 只在「开关开着 + 中继探活成功」时成立', () => {
  assert.equal(boot({ otpCode: false, relayOk: true }).api.codeReady(), false,
    '开关关着，中继活着也不该露入口');
  assert.equal(boot({ otpCode: true, relayOk: false }).api.codeReady(), false,
    '中继探活失败要 fail-closed，不能给点了收不到码的按钮');
  assert.equal(boot({ otpCode: true, relayOk: true }).api.codeReady(), true);
});

test('发码打到 Supabase 函数网关，带上邮箱，成功返回 true', async () => {
  const { api, fetched } = boot({ otpCode: true, relayOk: true });
  assert.equal(await api.sendEmailCode('student@example.com'), true);
  assert.equal(fetched.length, 1, '应只发一次请求');
  assert.equal(fetched[0].url, 'https://proj.supabase.co/functions/v1/otp',
    '发码端点必须在 supabase.co 自己的域名上，不能是隧道域名');
  assert.equal(fetched[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(fetched[0].init.body), { email: 'student@example.com' });
});

test('网关不认（ok 不为 true）时抛专属错误码，面板才能说清是通道问题', async () => {
  const { api } = boot({
    otpCode: true, relayOk: true,
    fetchImpl: () => Promise.resolve({
      ok: false, status: 503,
      text: () => Promise.resolve(JSON.stringify({ ok: false, err: 'relay_down' }))
    })
  });
  await assert.rejects(api.sendEmailCode('student@example.com'), (e) => {
    assert.equal(e.code, 'auth/otp-unavailable', '要能区分「通道没开」与「登录服务异常」');
    assert.equal(e.relay, 'relay_down');
    assert.equal(e.status, 502);
    return true;
  });
});

test('手机号与内部邮箱在本地就拦住，不浪费一次发信', async () => {
  const a = boot({ otpCode: true, relayOk: true });
  await assert.rejects(a.api.sendEmailCode('13800138000'), /手机号/);
  assert.equal(a.fetched.length, 0, '手机号不该打到发码网关');

  const b = boot({ otpCode: true, relayOk: true });
  await assert.rejects(b.api.sendEmailCode('someone@p.satmath.app'), (e) => {
    assert.ok(e.status === 400 || /内部|域名/.test(String(e.message)), '内部邮箱必须拒：' + e.message);
    return true;
  });
  assert.equal(b.fetched.length, 0);
});

test('校验码只认 6 位数字，本地先挡住，不发请求', async () => {
  for (const bad of ['', '12345', '1234567', '12345a', '12 34 56x']) {
    const b = boot({ otpCode: true, relayOk: true });
    await assert.rejects(b.api.verifyOtp('student@example.com', bad), /6 位数字/,
      '「' + bad + '」不该被当成验证码');
    assert.equal(b.rawCalls.length, 0, '格式不对就别打后端');
  }
});

test('6 位数字走 /auth/v1/verify，type=email，带码与邮箱', async () => {
  const { api, rawCalls } = boot({ otpCode: true, relayOk: true });
  await api.verifyOtp('student@example.com', ' 012345 ');
  assert.equal(rawCalls.length, 1);
  assert.equal(rawCalls[0].path, '/auth/v1/verify');
  assert.equal(rawCalls[0].opts.method, 'POST');
  assert.deepEqual(JSON.parse(rawCalls[0].opts.body), {
    type: 'email', token: '012345', email: 'student@example.com'
  });
});

test('校验时的坏邮箱也在本地拦住', async () => {
  const { api, rawCalls } = boot({ otpCode: true, relayOk: true });
  await assert.rejects(api.verifyOtp('not-an-email', '123456'), /邮箱/);
  assert.equal(rawCalls.length, 0);
});
