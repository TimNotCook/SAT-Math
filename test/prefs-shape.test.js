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
  'var prefs = { calcUnit: false };',
  'var p = { compact: \'true\', fontScale: \'large\', calcUnit: \'1\' };',
  h.lineContaining(src, 'prefs.calcUnit = isTrueFlag(p.calcUnit);'),
  'globalThis.isTrueFlag = isTrueFlag;',
  'globalThis.prefs = prefs;',
].join('\n');

const ctx = h.runSource(setup, {}, 'cloud-account-prefs.js');

test('外观偏好 calcUnit 是字符串 "false" 时不能当开启', () => {
  assert.equal(ctx.isTrueFlag('false'), false);
  assert.equal(ctx.isTrueFlag('true'), true);
  assert.equal(ctx.isTrueFlag('1'), true);
  assert.equal(ctx.prefs.calcUnit, true);
  assert.equal(ctx.prefs.compact, undefined, '紧凑模式字段已下线');
  assert.equal(ctx.prefs.fontScale, undefined, '旧全站 fontScale 字段不再进入 prefs');
});

test('旧版 compact / fontScale 偏好不会再写回 html 属性', () => {
  const loadStart = src.indexOf('function loadPrefs()');
  const loadEnd = src.indexOf('function savePrefs()', loadStart);
  const applyStart = src.indexOf('function applyPrefs()');
  const applyEnd = src.indexOf('loadPrefs();', applyStart);
  assert.ok(loadStart >= 0 && applyStart >= 0);
  const body = src.slice(loadStart, loadEnd) + src.slice(applyStart, applyEnd);
  assert.doesNotMatch(body, /prefs\.compact|prefs\.fontScale/);
  assert.match(body, /removeAttribute\('data-compact'\)/);
  assert.match(body, /removeAttribute\('data-font-scale'\)/);
});
