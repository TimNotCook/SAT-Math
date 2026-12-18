/* 忘记密码：用 Supabase 的邮件重置链接（免费版能发链接，改不了模板也能用）。
   这里不 grep 字符串，而是把 supa-cloud.js 的 sendRecovery 连同它的账号判定
   抽进沙箱，用一个假的 raw() 接住请求，看它对不同输入到底发了什么、拒了什么。
   DOM/UI 接线（面板入口、Esc、焦点回绕、live region）留在
   recovery-panel-guard.test.js。 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');
const cloud = h.readText(ROOT, 'supa-cloud.js');

function boot() {
  const calls = [];
  const store = {};
  const ctx = h.runSource([
    'var window = globalThis;',
    h.lineContaining(cloud, 'var SITE_URL ='),
    h.lineContaining(cloud, 'var RECOVER_KEY ='),
    h.lineContaining(cloud, 'INTERNAL_MAIL_DOMAIN =') || 'var INTERNAL_MAIL_DOMAIN = "p.satmath.app";',
    'var KEY = "test-anon-key";',
    h.balancedBlock(cloud, 'function errOf('),
    h.balancedBlock(cloud, 'function authHeaders('),
    h.balancedBlock(cloud, 'function isInternalEmail('),
    h.balancedBlock(cloud, 'function idToEmail('),
    h.balancedBlock(cloud, 'function mailOf('),
    h.balancedBlock(cloud, 'function validEmail('),
    h.balancedBlock(cloud, 'function rejectInternalMail('),
    h.balancedBlock(cloud, 'async function sendRecovery('),
    h.balancedBlock(cloud, 'function recoveryPending('),
    h.balancedBlock(cloud, 'function clearRecovery('),
    'globalThis.api = { sendRecovery: sendRecovery, recoveryPending: recoveryPending, clearRecovery: clearRecovery };',
  ].join('\n'), {
    CFG: { siteUrl: 'https://sat.example.test' },
    SITE_URL: 'https://sat.example.test',
    raw: (p, opts) => { calls.push({ path: p, opts: opts }); return Promise.resolve({ ok: true }); },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    sessionStorage: { removeItem: () => {} },
  }, 'supa-recovery.js');
  return { api: ctx.api, calls, store };
}

test('重置密码打到 /auth/v1/recover，并把回跳地址一起带上', async () => {
  const { api, calls } = boot();
  assert.equal(await api.sendRecovery('student@example.com'), true);
  assert.equal(calls.length, 1, '应只发一次请求');
  const { path: p, opts } = calls[0];
  assert.match(p, /^\/auth\/v1\/recover\?redirect_to=/, '端点与查询串不对：' + p);
  assert.ok(p.includes(encodeURIComponent('https://sat.example.test/')), 'redirect_to 没带上站点地址');
  assert.equal(opts.method, 'POST');
  const body = JSON.parse(opts.body);
  assert.equal(body.email, 'student@example.com');
  assert.equal(body.redirect_to, 'https://sat.example.test/');
});

test('邮箱大小写/空格先归一再发，避免同一人拆成两个账号', async () => {
  const { api, calls } = boot();
  await api.sendRecovery('  Student@Example.COM  ');
  assert.equal(JSON.parse(calls[0].opts.body).email, 'student@example.com');
});

test('手机号账号不会被假装发一封重置邮件', async () => {
  const { api, calls } = boot();
  await assert.rejects(() => api.sendRecovery('13800138000'), /手机号/);
  await assert.rejects(() => api.sendRecovery('+1 415 555 0123'), /手机号/);
  assert.equal(calls.length, 0, '手机号账号不该发出任何请求');
});

test('邮箱格式坏在本地就拦掉，不发请求', async () => {
  const { api, calls } = boot();
  await assert.rejects(() => api.sendRecovery('not-an-email'), /邮箱/);
  await assert.rejects(() => api.sendRecovery('a@b'), /邮箱/);
  await assert.rejects(() => api.sendRecovery('x'.repeat(250) + '@example.com'), /邮箱/);
  assert.equal(calls.length, 0);
});

test('recovery 标记能记住、能清掉（清掉后下次重置才能重新自动开面板）', () => {
  const { api, store } = boot();
  assert.equal(api.recoveryPending(), false);
  store.tdsat_recovery_v1 = '1';
  assert.equal(api.recoveryPending(), true, '带 recovery 标记回来没被认出来');
  api.clearRecovery();
  assert.equal(api.recoveryPending(), false);
  assert.equal('tdsat_recovery_v1' in store, false, 'recovery 标记没被清掉');
});
