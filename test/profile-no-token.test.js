'use strict';
/* test/profile-no-token.test.js — 登录会话绝不进云端档案
 *
 * 运行真实排除规则：会话键、本机快照键等必须被 NO_SYNC / 前缀规则挡在档案同步之外。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'cloud-account.js');

const setup = [
  h.lineContaining(src, "var SNAP_PREFIX = 'tdsat_'"),
  h.balancedBlock(src, 'var NO_SYNC = {'),
  h.lineContaining(src, 'var NO_SYNC_PREFIX ='),
  h.balancedBlock(src, 'function isNoSync(k) {'),
  'globalThis.isNoSync = isNoSync;',
  'globalThis.SNAP_PREFIX = SNAP_PREFIX;',
  'globalThis.NO_SYNC = NO_SYNC;',
].join('\n');

const ctx = h.runSource(setup, {}, 'cloud-account-no-sync.js');

test('tdsat_auth_v1 不在档案同步范围（NO_SYNC 白名单含它）', () => {
  assert.equal(ctx.NO_SYNC['tdsat_auth_v1'], 1);
  assert.equal(ctx.isNoSync('tdsat_auth_v1'), true);
});

test('快照与回写只在 SNAP_PREFIX 内挑键，且统一排除 NO_SYNC', () => {
  assert.equal(ctx.SNAP_PREFIX, 'tdsat_');
  assert.equal(ctx.isNoSync('tdsat_snap_123'), true);
  assert.equal(ctx.isNoSync('tdsat_anon_abc'), true);
  assert.equal(ctx.isNoSync('tdsat_state_v1'), false);
  assert.equal(ctx.isNoSync('tdsat_prefs_v1'), true);
});
