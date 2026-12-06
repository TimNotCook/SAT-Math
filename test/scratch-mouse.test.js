/* 草稿板只认电子笔：手指和鼠标只能点按钮、翻页，不能在画布上落墨。
   2026-11-30 用户明确要求「像之前用电子笔写，而不是用手」。
   同时保留 WebKit 手掌遮挡时 stylus TouchEvent 的兜底路径。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'scratch-pad.js'), 'utf8');

test('只有 pointerType === pen 能落墨，鼠标和手指不画', () => {
  assert.match(SRC, /function isDraw\(e\)\s*\{\s*return isPen\(e\);\s*\}/, 'isDraw 没有收紧到只认电子笔');
  assert.doesNotMatch(SRC, /pointerType === 'mouse'[\s\S]{0,80}(button === 0|buttons === 1)/, '鼠标仍被允许书写');
  assert.match(SRC, /请用电子笔写；手指和鼠标只用来点按钮、翻页/, '缺少非电子笔输入提示');
});

test('三个指针事件都继续用 isDraw 门控', () => {
  const seg = SRC.slice(SRC.indexOf("canvas.addEventListener('pointerdown'"), SRC.indexOf("canvas.addEventListener('pointercancel'"));
  const guards = seg.match(/!isDraw\(e\)/g) || [];
  assert.equal(guards.length, 3, 'pointerdown/move/up 没有全部走电子笔门控');
  assert.match(seg, /penOnlyHint\(e\)/, 'pointerdown 没给手指/鼠标提示');
});

test('WebKit 手掌遮挡仍只补 stylus，不补手指', () => {
  assert.match(SRC, /touchType === 'stylus'/);
  assert.match(SRC, /stylusTouches\(e\.changedTouches\)/);
});

test('草稿板文案跟随界面语言，模考/抽查屏仍英文', () => {
  assert.match(SRC, /var EN = MOCK \|\| EXAM_SCREEN \|\| langEn;/);
  assert.match(SRC, /function langIsEn\(\)[\s\S]{0,220}TDI18n\.get\(\) === 'en'/,
    '草稿模块没有读当前语言，页面内切到英文后新提示仍会出中文');
  assert.match(SRC, /var TOOL = function \(zh, en\) \{ return langIsEn\(\) \? en : zh; \}/);
  assert.doesNotMatch(SRC, /PRACTICE\) \? en : zh/);
  assert.match(SRC, /var T = function \(zh, en\) \{ return langIsEn\(\) \? en : zh; \}/);
});
