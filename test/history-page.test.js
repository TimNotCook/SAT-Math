'use strict';
/* 记录页的取值归一：旧记录 / 云端合并把 finished 写成字符串、
   日期写成数组、原始分写成 999，都要在渲染前收敛成能显示的值。
   这里把 history-page.js 里的小工具抽进沙箱真跑，喂坏形状看输出。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'history-page.js');
const X = require(path.join(ROOT, 'grade-explain.js'));

function boot() {
  return h.runSource([
    'var window = globalThis;',
    h.lineContaining(src, 'var X = window.TDExplain'),
    h.lineContaining(src, 'var flagKey ='),
    h.lineContaining(src, 'var num = X.num'),
    h.lineContaining(src, 'var MODE_NAME ='),
    h.balancedBlock(src, 'function isEn() {'),
    h.balancedBlock(src, 'function txt(v) {'),
    h.balancedBlock(src, 'function modeOf(rec) {'),
    h.balancedBlock(src, 'function fmtDate(t) {'),
    h.balancedBlock(src, 'function fmtStamp(t) {'),
    h.balancedBlock(src, 'function subtitleOf(rec) {'),
    h.balancedBlock(src, 'function finishedFlag(v) {'),
    h.balancedBlock(src, 'function unfinishedFlag(v) {'),
    h.balancedBlock(src, 'function voidFlag(rec) {'),
    h.balancedBlock(src, 'function abandonedRecord(rec) {'),
    [
      'globalThis.api = {',
      '  finishedFlag: finishedFlag, unfinishedFlag: unfinishedFlag, voidFlag: voidFlag,',
      '  abandonedRecord: abandonedRecord, txt: txt, modeOf: modeOf,',
      '  fmtDate: fmtDate, fmtStamp: fmtStamp, subtitleOf: subtitleOf, num: X.num, rawOf: X.rawOf,',
      '};',
    ].join('\n'),
  ].join('\n'), {
    TDExplain: X,
    localStorage: { getItem: () => null },
  }, 'history-flags.js').api;
}

test('finished 写成字符串 "false"/"true" 时仍按布尔处理', () => {
  const api = boot();
  assert.equal(api.finishedFlag(true), true);
  assert.equal(api.finishedFlag('true'), true);
  assert.equal(api.finishedFlag(' TRUE '), true);
  assert.equal(api.finishedFlag('false'), false, '字符串 false 被当成已交卷');
  assert.equal(api.unfinishedFlag('false'), true);
  assert.equal(api.unfinishedFlag(false), true);
  assert.equal(api.unfinishedFlag('true'), false);
});

test('作废档案（void）一律按未做完处理，「继续这卷」不会藏掉', () => {
  const api = boot();
  assert.equal(api.abandonedRecord({ finished: 'false' }), true);
  assert.equal(api.abandonedRecord({ finished: false }), true);
  assert.equal(api.abandonedRecord({ finished: true }), false);
  assert.equal(api.abandonedRecord({ void: 'true', finished: true }), true, 'void 记录被当成正式成绩');
  assert.equal(api.abandonedRecord(null), false);
});

test('num / txt 不把布尔和空串当内容', () => {
  const api = boot();
  assert.equal(api.num(''), null, "'' 被当成 0，旧记录会显示 0 分");
  assert.equal(api.num('  '), null);
  assert.equal(api.num('0'), 0);
  assert.equal(api.num(true), null, '布尔被 Number 成 1');

  assert.equal(api.txt(true), '', '布尔被写成 true/false 文案');
  assert.equal(api.txt(false), '');
  assert.equal(api.txt(null), '');
  assert.equal(api.txt(0), '0');
  assert.equal(api.txt('mock'), 'mock');
  assert.equal(api.modeOf({ mode: ' MOCK ' }), 'mock', '大小写/空格没归一');
});

test('日期是 null / 0 / 数组 / 对象时显示「—」，不印 1970', () => {
  const api = boot();
  for (const bad of [null, 0, false, true, '', [], {}, { at: 1 }]) {
    assert.equal(api.fmtDate(bad), '—', `坏日期 ${JSON.stringify(bad)} 被印成了时间`);
    assert.equal(api.fmtStamp(bad), '—', `坏时间戳 ${JSON.stringify(bad)} 被印成了时间`);
  }
  const ok = api.fmtDate(1700000000000);
  assert.doesNotMatch(ok, /1970/, `正常时间戳被印成 1970：${ok}`);
  assert.match(ok, /2023/, `正常时间戳年份不对：${ok}`);
});

test('副标题不把标题里的模式名再拼一遍', () => {
  const api = boot();
  const date = 1700000000000;
  for (const mode of ['mock', 'quiz', 'jiangyi']) {
    const sub = api.subtitleOf({ date, mode });
    assert.doesNotMatch(sub, /模考|单元抽查|讲义/, `${mode} 的副标题又拼了一次模式名：${sub}`);
    assert.doesNotMatch(sub, / · /, `${mode} 的副标题应只留日期：${sub}`);
  }
  const custom = api.subtitleOf({ date, mode: 'custom' });
  assert.match(custom, / · /, '未知模式应补模式名');
});

test('原始分越界夹到 0–44，夹取口径与成绩页一致', () => {
  const api = boot();
  assert.equal(api.rawOf({ estimate: { raw: 999 } }), 44);
  assert.equal(api.rawOf({ estimate: { raw: -1 } }), 0);
  assert.equal(X.rawOf({ estimate: { raw: 999 } }), 44, '成绩页与记录页口径分叉');
});
