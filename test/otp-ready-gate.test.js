'use strict';
/* 验证码入口是 fail-closed：配置开关、后端可达、探测存活三者同时满足才就绪。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'supa-cloud.js');

function readyContext(overrides = {}) {
  const config = {
    supabase: {
      url: 'https://example.supabase.co',
      anonKey: 'key',
      otpCode: true,
      ...overrides,
    },
  };
  const ctx = h.runSource([
    h.statementUntilSemicolon(src, 'var CFG ='),
    h.statementUntilSemicolon(src, 'var BASE ='),
    h.statementUntilSemicolon(src, 'var KEY ='),
    h.balancedBlock(src, 'function available()'),
    h.statementUntilSemicolon(src, 'var codeRelayOk = false'),
    h.balancedBlock(src, 'function codeReady()'),
    'globalThis.codeReady = codeReady;',
    'globalThis.available = available;',
    'globalThis.setCodeRelayOk = (v) => { codeRelayOk = v; };',
  ].join('\n'), { window: { TD_CLOUD_CONFIG: config } }, 'supa-code-ready.js');
  return ctx;
}

test('探测未存活时验证码入口保持隐藏', () => {
  const ctx = readyContext();
  assert.equal(ctx.available(), true);
  assert.equal(ctx.codeReady(), false);
});

test('配置开关、后端凭证、探测存活同时满足后才显示入口', () => {
  const ctx = readyContext();
  ctx.setCodeRelayOk(true);
  assert.equal(ctx.codeReady(), true);
});

test('otpCode 关闭或后端凭证缺失时不显示入口', () => {
  const disabled = readyContext({ otpCode: false });
  assert.equal(disabled.codeReady(), false);

  const noCredential = readyContext({ url: '', anonKey: '' });
  assert.equal(noCredential.available(), false);
  assert.equal(noCredential.codeReady(), false);
});
