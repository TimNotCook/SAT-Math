'use strict';
/* 320 宽设置弹层六个 tab 等分只有约 39px，「Appearance」「Language」会互相压字。
   窄屏改成单行横向滚动，每个中文 tab 至少 44×44 触控面；英文可滑，也更省高度。 */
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
  assert.match(t[1], /min-width:44px/, '窄屏中文 tab 的触控宽度不足 44px');
  assert.match(src, /html\[lang="en"\] \.td-set-tabs\{flex-wrap:wrap/, '英文长标签需要两行，不能截成半截词');
  /* 高级区展开后内容比一屏高；标题和关闭键必须吸顶，滚到底也能直接关。 */
  assert.match(src, /\.td-acct-head\{[^}]*position:sticky;top:0/, '设置标题/关闭键没有吸顶，滚到底只能点背板');
  assert.match(src, /\.td-acct-head\{[^}]*margin:0 0 14px/, '吸顶头部没有和页签留出正常间距');
  assert.doesNotMatch(src, /\.td-acct-head\{[^}]*margin:-22px/, '吸顶头部又用负 margin，桌面端关闭键会压住「关于」页签');
  assert.match(src, /html\[lang="en"\] \.td-set-tabs\{flex-wrap:wrap;row-gap:2px\}/,
    '英文页签在 430px 面板里仍单行等分，长标签会互相压字');
  assert.match(src, /html\[lang="en"\] \.td-set-tab\{flex:0 0 calc\(33\.333% - 2px\);white-space:normal/,
    '英文页签必须允许换行并按三列排');
  const tabRuleEnd = src.indexOf('border:0;border-bottom:2px solid transparent;background:transparent;color:var(--sub,#51648a)}');
  const enRule = src.indexOf('html[lang="en"] .td-set-tabs{flex-wrap:wrap;row-gap:2px}');
  assert.ok(tabRuleEnd >= 0 && enRule > tabRuleEnd,
    '英文规则被插进 .td-set-tab 声明块里会变成无效 CSS，必须放在规则闭合之后');
  /* 外观页「自定义」底色：选中「藏青」等预设时，取色器不该被染成预设色，
     标签也不该写「自定义 #12233f」——读起来像自定义色等于预设色。 */
  assert.match(src, /var customTint = !!\(curTint && presetVals\.indexOf\(curTint\) < 0\)/,
    '没有区分预设色与自定义色，标签会把预设 hex 当自定义色写出来');
  assert.match(src, /pick\.value = customTint \? curTint : '#ffffff'/,
    '选中预设时取色器仍被染成预设色，看起来像自定义色等于预设色');
  assert.match(src, /\(tintEN \? 'Custom' : '自定义'\) \+ \(customTint \? ' ' \+ curTint : ''\)/,
    '「自定义」标签仍无条件拼当前 hex');
  assert.doesNotMatch(src, /'自定义'\) \+ ' ' \+ \(curTint \|\| '#ffffff'\)/,
    '旧的无条件 hex 文案回流');
  /* 设置关闭键与意见箱 .fb-x 是同一角色：44px 圆形触控面 + 悬停底色。
     以前是 0 圆角透明按钮，弹层一打开焦点自动落在它身上，蓝色焦点框成了大方块。 */
  const xRule = src.match(/\.td-acct-x\{([^}]*)\}/);
  assert.ok(xRule, '缺少 .td-acct-x 规则');
  assert.match(xRule[1], /border-radius:50%/, '设置关闭键没有圆形触控面，自动聚焦时焦点框是个方块');
  assert.match(src, /\.td-acct-x:hover\{background:var\(--wash/, '关闭键悬停没有底色，看不出是可以点的按钮');
  assert.match(src, /html\[data-theme="dark"\] \.td-acct-x:hover\{background:rgba\(255,255,255,\.09\)/,
    '暗色悬停用了比卡片更深的 --wash，会像挖了个洞');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(cssSrc, /\.fb-x \{[^}]*border-radius:50%/, '意见箱关闭键不再是圆形，两个弹层的关闭键外形会不一致');
});

test('280 极窄屏 tab 三列两行，六个页签都不被裁切', () => {
  const m = src.match(/@media\(max-width:300px\)\{\.td-set-tabs\{([^}]*)\}/);
  assert.ok(m, '缺少 ≤300px 的极窄屏 tab 规则');
  assert.match(m[1], /flex-wrap:wrap/, '280 内容区仅 194px，单行会把「关于」裁成「关」');
  assert.match(m[1], /overflow:visible/, '两行布局不应再依赖隐藏横向滚动');
  const t = src.match(/@media\(max-width:300px\)\{[^\n]*\.td-set-tab\{([^}]*)\}/);
  assert.ok(t && /33\.333%/.test(t[1]), '极窄屏页签应按三列等分');
});

test('≤340px 英文页签靠收窄面板留白保持三列，不贴字也不切底部按钮', () => {
  assert.match(src, /@media\(max-width:340px\)\{\.td-acct-layer\{padding:10px\}/, '极窄屏没有收面板外留白');
  assert.match(src, /\.td-acct-panel\{padding:16px;max-height:calc\(100dvh - 20px\)\}/, '面板没有利用窄屏的可用高度');
  assert.match(src, /html\[lang="en"\] \.td-set-tab\{flex:0 0 calc\(33\.333% - 2px\);padding:7px 3px\}/, '英文页签仍会被压成半截词');
});
