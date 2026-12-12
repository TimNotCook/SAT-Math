'use strict';
/* 验证码中继探测必须打 Supabase 函数网关；403/5xx/断网都按不可用处理。
   这里执行 supa-cloud.js 的真实 probeCodeRelay 片段，用假 fetch 观察请求与状态。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'supa-cloud.js');
const withTimeout = h.balancedBlock(src, 'function withTimeout(');
const probe = h.balancedBlock(src, 'function probeCodeRelay() {');

function runProbe(fetchResult) {
  const calls = { fetch: [], dispatched: [] };
  const config = { supabase: { url: 'https://example.supabase.co', anonKey: 'key', otpCode: true } };
  const ctx = h.runSource([
    h.statementUntilSemicolon(src, 'var CFG ='),
    h.statementUntilSemicolon(src, 'var BASE ='),
    h.statementUntilSemicolon(src, 'var KEY ='),
    h.statementUntilSemicolon(src, 'var codeRelayOk = false'),
    h.balancedBlock(src, 'function available()'),
    withTimeout,
    probe,
    'globalThis.probeCodeRelay = probeCodeRelay;',
    'globalThis.__relayOk = () => codeRelayOk;',
  ].join('\n'), {
    window: { TD_CLOUD_CONFIG: config },
    fetch: (url, opts) => { calls.fetch.push({ url, opts }); return Promise.resolve(fetchResult); },
    document: { dispatchEvent: (ev) => calls.dispatched.push(ev) },
    CustomEvent: function (type, detail) { this.type = type; this.detail = detail; },
    setTimeout,
    clearTimeout,
    console,
  }, 'code-relay-guard.js');

  return { ctx, calls };
}

test('探测请求走函数网关 /functions/v1/otp，并用 OPTIONS 探活', async () => {
  const { ctx, calls } = runProbe({ status: 200 });
  ctx.probeCodeRelay();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls.fetch.length, 1);
  assert.match(calls.fetch[0].url, /\/functions\/v1\/otp$/);
  assert.equal(calls.fetch[0].opts.method, 'OPTIONS');
  assert.equal(ctx.__relayOk(), true);
  assert.equal(calls.dispatched.length, 1);
  assert.equal(calls.dispatched[0].type, 'tdsupa-code-relay');
});

test('403 或 5xx 网关状态判为不可用', async () => {
  const forbidden = runProbe({ status: 403 });
  forbidden.ctx.probeCodeRelay();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(forbidden.ctx.__relayOk(), false);

  const serverError = runProbe({ status: 502 });
  serverError.ctx.probeCodeRelay();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(serverError.ctx.__relayOk(), false);
});

test('断网或 fetch 抛错时保持 fail-closed', async () => {
  const { ctx, calls } = runProbe(Promise.reject(new Error('network down')));
  ctx.probeCodeRelay();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ctx.__relayOk(), false);
  assert.equal(calls.dispatched.length, 0);
});
