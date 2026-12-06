'use strict';
/* 320 宽设置弹层六个 tab 等分只有约 39px，「Appearance」「Language」会互相压字。
   窄屏改成单行横向滚动、按内容取宽：中文全部可见，英文可滑，也更省高度。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');

test('设置弹层窄屏 tab 单行横向滚动且不强行等分', () => {
  const m = src.match(/@media\(max-width:400px\)\{\.td-set-tabs\{([^}]*)\}/);
  assert.ok(m, '缺少 ≤400px 的 tab 规则');
  assert.match(m[1], /flex-wrap:nowrap/, 'tab 又折成多排，320 矮屏会挤掉底部操作');
  assert.match(m[1], /overflow-x:auto/, 'tab 超出时必须能横向滑动');
  const t = src.match(/@media\(max-width:400px\)\{[^\n]*\.td-set-tab\{([^}]*)\}/);
  assert.ok(t && /flex:0 0 auto/.test(t[1]), 'tab 仍被 flex:1 等分到装不下文字');
  assert.match(src, /html\[lang="en"\] \.td-set-tabs\{flex-wrap:wrap/, '英文长标签需要两行，不能截成半截词');
});

test('280 极窄屏 tab 三列两行，六个页签都不被裁切', () => {
  const m = src.match(/@media\(max-width:300px\)\{\.td-set-tabs\{([^}]*)\}/);
  assert.ok(m, '缺少 ≤300px 的极窄屏 tab 规则');
  assert.match(m[1], /flex-wrap:wrap/, '280 内容区仅 194px，单行会把「关于」裁成「关」');
  assert.match(m[1], /overflow:visible/, '两行布局不应再依赖隐藏横向滚动');
  const t = src.match(/@media\(max-width:300px\)\{[^\n]*\.td-set-tab\{([^}]*)\}/);
  assert.ok(t && /33\.333%/.test(t[1]), '极窄屏页签应按三列等分');
});
