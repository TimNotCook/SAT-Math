'use strict';
/* 模考页是英文界面：site-chrome 初始化时不能再用本机语言偏好覆盖
   i18n 已设置的 <html lang="en">，否则读屏器会用中文声调念整页英文。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const JS = fs.readFileSync(path.join(__dirname, '..', 'site-chrome.js'), 'utf8');

test('site-chrome 同步 html lang 时尊重 i18n 的强制语言', () => {
  const block = JS.match(/function syncDocLang\(\) \{[\s\S]*?\n  \}/);
  assert.ok(block, '找不到 syncDocLang');
  assert.match(block[0], /TDI18n\.get\(\)/, 'syncDocLang 必须先问 i18n 当前语言');
  assert.match(block[0], /active === 'en' \|\| active === 'zh'/, '只接受 en/zh 两种有效值');
  assert.doesNotMatch(block[0], /setAttribute\('lang', pref === 'en'/, '不能再按 localStorage 偏好直接覆盖 lang');
});
