'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'cloud-account.js');

const setup = [
  h.balancedBlock(src, 'function flagKey(v) {'),
  h.balancedBlock(src, 'function isTrueFlag(v) {'),
  'var prefs = { compact: false, calcUnit: false };',
  'var p = { compact: \'false\', calcUnit: \'1\' };',
  h.lineContaining(src, 'prefs.calcUnit = isTrueFlag(p.calcUnit);'),
  h.lineContaining(src, 'prefs.compact = isTrueFlag(p.compact);'),
  'globalThis.isTrueFlag = isTrueFlag;',
  'globalThis.prefs = prefs;',
].join('\n');

const ctx = h.runSource(setup, {}, 'cloud-account-prefs.js');

test('外观偏好 compact/calcUnit 是字符串 "false" 时不能当开启', () => {
  assert.equal(ctx.isTrueFlag('false'), false);
  assert.equal(ctx.isTrueFlag('true'), true);
  assert.equal(ctx.isTrueFlag('1'), true);
  assert.equal(ctx.prefs.compact, false);
  assert.equal(ctx.prefs.calcUnit, true);
});
