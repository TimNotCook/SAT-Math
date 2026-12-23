'use strict';
/* 页面装配层面的守卫：脚本加载顺序、设置页签接线、语言切换后的重画钩子。
   这些是「文件和文件之间怎么接」的拓扑，没有可以在 Node 里跑出结果的运行时
   行为可断言（需要真 DOM）。其余可行为化的 i18n 契约见 i18n.test.js。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('五个页面都在 theme.js 之后加载 i18n.js', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html']) {
    const html = read(f);
    const theme = html.indexOf('theme.js?v=');
    const i18nAt = html.indexOf('i18n.js?v=');
    assert.ok(theme >= 0, `${f} 缺 theme.js`);
    assert.ok(i18nAt > theme, `${f} 的 i18n.js 应在 theme.js 之后`);
  }
});

test('设置里有「语言」页签，接到 TDI18n.set；模考 boot 不再强制整站英文', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /\['language', '语言'\]/);
  assert.match(acct, /TDI18n\.set/);
  assert.match(acct, /function renderLanguageTab/);
  assert.match(acct, /TDI18n\.get\(\) === 'en'/, '设置按钮文字没跟界面语言');

  const boot = acct.slice(acct.indexOf('function boot()'), acct.indexOf('function boot()') + 700);
  assert.ok(!/TDI18n\.force\('en'\)/.test(boot), 'boot 里还在强制模考整站英文');
});

test('语言切换后草稿板与题号盘会重画，不把首次语言焊死', () => {
  const pad = read('scratch-pad.js');
  assert.match(pad, /TDI18n\.get\(\) === 'en'/, '草稿模块把首次语言焊死了');

  const drill = read('drill.js');
  assert.match(drill, /addEventListener\('td-lang-change',[\s\S]{0,180}paintSaveState/,
    '语言切换后保存状态没有重画');
  assert.match(drill, /function renderNavigator\(\) \{\s*var st = stateFor\(section, false\);\s*var en = EN_LANG\(\);/,
    'en 必须在生成题号网格前赋值，否则英文界面仍拼出“未答”');
  assert.doesNotMatch(drill, /Question ' \+ \(n \+ 1\) \+ ', ' \+ \(answered \? '已答'/,
    '英文状态词不能落回中文');
});
