'use strict';
/* 顶栏「设置」在已登录状态下不能变成实心蓝块。
 * glass.css / bluebook.css 对 .td-acct-btn[data-on="1"] 写了蓝底 + !important，
 * 其中 .drill-page / .exam-page 前缀那条是 (0,3,0)，普通覆盖压不住。
 * 侧栏拆掉后入口改挂顶栏右侧的 .appbar-actions，安静样式的断言跟着入口走。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
const NAV = fs.readFileSync(path.join(ROOT, 'site-nav.js'), 'utf8');

test('设置入口挂在顶栏操作位（不再找 .site-rail）', () => {
  assert.match(SRC, /#appnav \.appbar-actions/, 'host() 没有优先找顶栏操作位');
  assert.ok(!/\.querySelector\('\.site-rail'\)/.test(SRC), 'host() 还在找已删除的侧栏');
  assert.match(NAV, /class="appbar-actions"/, '导航没有渲染操作位容器');
});

test('已登录的设置按钮保留安静样式（四段选择器仍在）', () => {
  assert.match(SRC, /\.ctx-settings\[data-on="1"\]|rail-settings\[data-on="1"\]/,
    '缺了这条，登录后设置按钮会被刷成实心蓝');
});
