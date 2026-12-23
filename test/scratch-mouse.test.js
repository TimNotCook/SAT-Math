/* 草稿板输入口：电子笔和鼠标都能落墨，手指只负责点按钮、翻页。
   2026-11-30 曾要求「只认电子笔」，但桌面浏览器只有 mouse/触控板，
   结果电脑版草稿一笔都画不出来只弹「请用电子笔写」，功能等于废的；
   2026-12-21 用户要求电脑版可用，改为 pen + mouse 可写、手指仍不可写。
   同时保留 WebKit 手掌遮挡时 stylus TouchEvent 的兜底路径。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'scratch-pad.js'), 'utf8');

test('电子笔和鼠标都能落墨，手指不画', () => {
  assert.match(SRC, /function isMouse\(e\)\s*\{\s*return e\.pointerType === 'mouse';\s*\}/, '鼠标输入没有被识别');
  assert.match(SRC, /function isDraw\(e\)\s*\{\s*return isPen\(e\) \|\| isMouse\(e\);\s*\}/,
    'isDraw 没有放开到 pen + mouse（桌面浏览器只有 mouse，草稿会一笔都画不出来）');
  assert.match(SRC, /isDraw\(e\) \|\| hand/, '手指提示没有跟着 isDraw 一起放行');
  assert.match(SRC, /手指只用来点按钮、翻页；书写请用笔或鼠标/, '缺少手指输入提示');
});

test('三个指针事件都继续用 isDraw 门控；起笔前先把残留平移落定', () => {
  const seg = SRC.slice(SRC.indexOf("canvas.addEventListener('pointerdown'"), SRC.indexOf("canvas.addEventListener('pointercancel'"));
  const guards = seg.match(/!isDraw\(e\)/g) || [];
  assert.equal(guards.length, 3, 'pointerdown/move/up 没有全部走电子笔门控');
  assert.match(seg, /penOnlyHint\(e\)/, 'pointerdown 没给手指/鼠标提示');
  /* 滚动跟随时画布靠 CSS translateY 临时贴住页面，停手 180ms 才重锚定。
     在这个窗口里落笔，触点按未平移的 rect 归一化、墨却画在平移过的画布上，
     整笔偏离光标（最远一整屏），180ms 后又自己跳回去——用户看到的是「笔迹离开光标」。 */
  /* 滚动时画布靠 CSS translateY 临时贴住页面，停手 180ms 才重锚定。
     在这个窗口里落笔，触点按未平移的 rect 归一化、墨却画在平移过的画布上，
     整笔偏离光标（最远一整屏），180ms 后又自己跳回去——用户看到的是「笔迹离开光标」。 */
  assert.match(SRC, /function settleScroll\(\) \{/,
    '缺少 settleScroll：滚动跟随的残留 translateY 没有落定就被拿来落笔');
  assert.match(SRC, /function settleScroll\(\) \{[\s\S]{0,500}canvas\.style\.transform = '';\s*rebuild\(\);/,
    'settleScroll 没有收掉 translateY 并重画，坐标口径会停在两套');
  /* 主路径：pointerdown 先落定再归一化，顺序反了就白改 */
  const down = SRC.slice(SRC.indexOf("canvas.addEventListener('pointerdown'"), SRC.indexOf("canvas.addEventListener('pointermove'"));
  assert.match(down, /settleScroll\(\);/,
    'pointerdown 没有在落笔前落定残留平移');
  assert.ok(down.indexOf('settleScroll()') < down.indexOf('surfaceNorm('),
    'pointerdown 先归一化后落定，坐标仍然错');
  /* 兜底路径：WebKit stylus 的 touch 补画也必须先落定 */
  const touch = SRC.slice(SRC.indexOf("canvas.addEventListener('touchmove'"), SRC.indexOf('function handleTouchEnd'));
  assert.match(touch, /if \(!active\) settleScroll\(\);/, 'touchmove 补画前没有落定残留平移');
  const end = SRC.slice(SRC.indexOf('function handleTouchEnd'), SRC.indexOf("canvas.addEventListener('touchend'"));
  assert.match(end, /settleScroll\(\);\s*var nt2 = surfaceNorm/, 'touchend 补单点笔画前没有落定残留平移');
  /* 验收脚本靠 debug() 把归一化坐标还原成屏幕像素，baseScroll 必须暴露 */
  assert.match(SRC, /baseScroll: baseScroll, scroll: scrollPos\(\)/,
    'debug() 没有暴露 baseScroll，真浏览器验收算不出「屏幕上真实渲染位置」');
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
  /* 草稿键不能拿「翻译后的板块名」拼：中文界面写、英文界面读会对不上，
     学生看到的是自己写满的题突然一片空白。键必须取自语言无关的题目 id。 */
  assert.match(SRC, /function currentKey\(\) \{\s*var qid = \(window\.TD_CURRENT_QID \|\| ''\)/,
    '草稿键没有优先用语言无关的题目 id');
  assert.match(SRC, /if \(qid\) return 'q:' \+ qid/, '有题目 id 时仍然退回显示名拼键');
  assert.doesNotMatch(SRC, /return \(sec \? sec\.textContent\.replace\([\s\S]{0,90}'#' \+ num\),/,
    '草稿键仍在拿界面显示名当键，切语言必丢草稿');
  assert.match(SRC, /function legacyKeys\(\)/, '缺少老键认领：升级前的草稿会读不到');
  assert.match(SRC, /TD_APP\.sectionLabel\(id\)/, '英文界面下认领不了中文时期写的老草稿');
  assert.match(SRC, /store\[kk\] = larr;\s*persist\(kk\);/, '认领到老草稿后没有落到新键');
  assert.match(SRC, /legacyKeys\(\)\.forEach\(function \(lk\) \{ localStorage\.removeItem/,
    '清空草稿没清老键，旧笔迹会被认领逻辑复活');
  const drill = fs.readFileSync(path.join(__dirname, '..', 'drill.js'), 'utf8');
  assert.match(drill, /setAttribute\('data-sec', section\)/, '做题页没有把板块编号留给草稿键');
});
