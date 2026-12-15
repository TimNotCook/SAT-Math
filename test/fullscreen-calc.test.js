'use strict';
/* p11 · 全屏链路与计算器两档预设 · 行为测试。
   事故面：①全屏只调标准 requestFullscreen，WebKit（Safari/WKWebView）没有兜底，
   题库异步重载丢了用户手势后整段考试停在窗口里；②计算器收起按钮直接藏掉内容区，
   没有官方 Compact ↔ Expand 两档预设，手柄只有 22px，触屏抓不中。
   下面把 exam.js / app-ui.js 的真实函数片段放进沙箱执行，断言执行后的状态与返回值；
   剩余接线 / CSS 几何契约作为守门断言。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const examJs = read('exam.js');
const appUiJs = read('app-ui.js');
const styles = read('styles.css');
const examHtml = read('exam.html');
const i18n = read('i18n.js');

/* ---------- 全屏：真实 helper 进沙箱 ---------- */

const fsRequest = h.balancedBlock(examJs, 'function fsRequest() {');
const fsExit = h.balancedBlock(examJs, 'function fsExit() {');
const fsIsActive = h.balancedBlock(examJs, 'function fsIsActive() {');

function runFs(docExtra, blocks) {
  const document = { documentElement: {}, ...docExtra };
  const ctx = h.runSource([...blocks, 'globalThis.fsIsActive = fsIsActive;'].join('\n'),
    { document, Promise, console }, 'exam-fs.js');
  return { ctx, document };
}

test('进入全屏：标准 API 优先，缺失时兜底 webkitRequestFullscreen', async () => {
  const calls = [];
  const doc = {
    documentElement: {
      requestFullscreen() { calls.push('std'); return Promise.resolve(); },
      webkitRequestFullscreen() { calls.push('wk'); return Promise.resolve(); },
    },
  };
  const ctx = h.runSource([fsRequest, 'globalThis.fsRequest = fsRequest;'].join('\n'),
    { document: doc, Promise, console }, 'exam-fs.js');
  await ctx.fsRequest();
  assert.deepEqual(calls, ['std'], '标准 API 存在时应优先用标准');

  const doc2 = {
    documentElement: {
      requestFullscreen: undefined,
      webkitRequestFullscreen() { calls.push('wk'); return Promise.resolve(); },
    },
  };
  const ctx2 = h.runSource([fsRequest, 'globalThis.fsRequest = fsRequest;'].join('\n'),
    { document: doc2, Promise, console }, 'exam-fs.js');
  await ctx2.fsRequest();
  assert.deepEqual(calls, ['std', 'wk'], '标准缺失时应兜底 WebKit 前缀');
});

test('退出全屏：标准 exitFullscreen 优先，兜底 webkitExitFullscreen', () => {
  const calls = [];
  const doc = {
    exitFullscreen() { calls.push('std'); },
    webkitExitFullscreen() { calls.push('wk'); },
  };
  const ctx = h.runSource([fsExit, 'globalThis.fsExit = fsExit;'].join('\n'),
    { document: doc, Promise, console }, 'exam-fs.js');
  ctx.fsExit();
  assert.deepEqual(calls, ['std']);

  const doc2 = { exitFullscreen: undefined, webkitExitFullscreen() { calls.push('wk'); } };
  const ctx2 = h.runSource([fsExit, 'globalThis.fsExit = fsExit;'].join('\n'),
    { document: doc2, Promise, console }, 'exam-fs.js');
  ctx2.fsExit();
  assert.deepEqual(calls, ['std', 'wk']);
});

test('fsIsActive 认标准与 WebKit 两种全屏元素', () => {
  const a = runFs({ fullscreenElement: { tag: 'html' } }, [fsIsActive]);
  assert.equal(a.ctx.fsIsActive(), true);
  const b = runFs({ webkitFullscreenElement: { tag: 'html' } }, [fsIsActive]);
  assert.equal(b.ctx.fsIsActive(), true);
  const c = runFs({}, [fsIsActive]);
  assert.equal(c.ctx.fsIsActive(), false);
});

test('全屏开关：未进全屏请求进入，已在全屏则退出', () => {
  const toggle = h.balancedBlock(examJs, 'function toggleFullscreen() {');
  const state = { entered: false, exited: false };
  const document = {
    fullscreenElement: null,
    exitFullscreen() { state.exited = true; },
    webkitExitFullscreen: undefined,
  };
  const ctx = h.runSource([
    fsIsActive,
    'function fsRequest() { state.entered = true; return Promise.resolve(); }',
    'function fsExit() { document.exitFullscreen(); }',
    'function syncFsButton() {}',
    toggle,
    'globalThis.toggleFullscreen = toggleFullscreen;',
  ].join('\n'), { document, Promise, console, state }, 'exam-fs.js');
  ctx.toggleFullscreen();
  assert.equal(state.entered, true);
  document.fullscreenElement = { tag: 'html' };
  ctx.toggleFullscreen();
  assert.equal(state.exited, true);
});

/* ---------- 计算器：Compact / Expand 状态机进沙箱 ---------- */

const setCalcExpanded = h.balancedBlock(appUiJs, 'function setCalcExpanded(on) {');

function runCalc() {
  const btn = { setAttribute() {}, textContent: '' };
  const p = {
    dataset: { expanded: '0', manual: '' },
    style: { width: '380px', height: '460px' },
    querySelector: () => btn,
  };
  const syncCalcWidth = () => {};
  const ctx = h.runSource([
    setCalcExpanded,
    'globalThis.setCalcExpanded = setCalcExpanded;',
  ].join('\n'), { p, syncCalcWidth, calcEn: true }, 'app-ui.js');
  return { ctx, p, btn };
}

test('展开档：写 expanded=1，按钮文案 Collapse，预设接管几何', () => {
  const { ctx, p, btn } = runCalc();
  ctx.setCalcExpanded(true);
  assert.equal(p.dataset.expanded, '1');
  assert.equal(p.style.width, '', '展开档应清掉内联宽度交回预设');
  assert.equal(p.style.height, '', '展开档应清掉内联高度交回预设');
  assert.equal(p.dataset.manual, '');
  assert.equal(btn.textContent, 'Collapse');
});

test('切回 Compact：清内联宽高、重置 manual，按钮文案 Expand', () => {
  const { ctx, p, btn } = runCalc();
  /* 先模拟手柄自由拖过：手动尺寸留在内联，manual 标记置位 */
  p.dataset.manual = '1';
  p.style.width = '500px';
  p.style.height = '500px';
  ctx.setCalcExpanded(false);
  assert.equal(p.dataset.expanded, '0');
  assert.equal(p.style.width, '', '回紧凑档应清掉内联宽度');
  assert.equal(p.style.height, '', '回紧凑档应清掉内联高度');
  assert.equal(p.dataset.manual, '');
  assert.equal(btn.textContent, 'Expand');
});

/* ---------- 接线 / 几何契约守门 ---------- */

test('全屏按钮已接线：HTML 按钮 + JS 绑定 + 双向状态事件', () => {
  assert.match(examHtml, /id="btnFullscreen"[^>]*data-en-aria="Enter fullscreen"/,
    'exam.html 缺全屏按钮或英文兜底缺失');
  assert.match(examJs, /btnFs\.addEventListener\('click', toggleFullscreen\)/,
    '全屏按钮没有绑定 toggleFullscreen');
  assert.match(examJs, /'fullscreenchange'/, '监听了 fullscreenchange');
  assert.match(examJs, /'webkitfullscreenchange'/, '监听了 webkitfullscreenchange');
});

test('Directions「开始答题」手势里会补一次全屏请求', () => {
  assert.match(examJs, /function beginAnsweringRun\(\)\s*{[\s\S]*?if \(!fsIsActive\(\)\) enterFullscreen\(\)/,
    '开始答题手势里没有在未进入全屏时补请求');
});

test('旧的藏内容区收起态已下线：不再写 dataset.collapsed', () => {
  assert.doesNotMatch(appUiJs, /dataset\.collapsed/, '仍在写旧的 collapsed 状态');
  assert.doesNotMatch(appUiJs, /setCalcCollapsed/, '旧 setCalcCollapsed 还在引用');
});

test('CSS 预设：展开档约五分之三屏宽，手柄命中区不小于 44px', () => {
  assert.match(styles, /\.bb-calc-panel\[data-expanded="1"\]\{[^}]*width:min\(60vw,980px\)/,
    '展开档没有 60vw 宽预设');
  const grip = styles.match(/\.bb-calc-grip\{[^}]*nwse-resize[^}]*\}/);
  assert.ok(grip, '缺手柄基础样式');
  assert.match(grip[0], /width:44px/, '手柄命中区宽度不足 44px');
  assert.match(grip[0], /height:44px/, '手柄命中区高度不足 44px');
});

test('拖拽期间关掉 iframe 指针事件，松手必须还回去', () => {
  /* iframe 是独立文档：指针滑进去后 move/up 都在里面，父页收不到。
     capture 一旦失败，拖到 iframe 边界就断。所以拖拽时挡住 iframe，
     松手再恢复——不恢复的话 Desmos 整块点不动。 */
  assert.match(appUiJs, /function shieldFrame\(\)[\s\S]{0,220}?pointerEvents = 'none'/,
    '拖拽时没有挡住 iframe');
  assert.match(appUiJs, /function endPointer\(\)[\s\S]{0,260}?pointerEvents = ''/,
    '松手后没有把 iframe 的指针事件还回去');
});

test('全屏词条进了中英词典，英文模式不念中文', () => {
  assert.match(i18n, /'进入全屏': 'Enter fullscreen'/);
  assert.match(i18n, /'退出全屏': 'Exit fullscreen'/);
  assert.match(i18n, /'全屏': 'Fullscreen'/);
});

/* ---------- 触摸拖拽：不许再依赖 setPointerCapture ---------- */

test('拖拽监听挂在 document 上，不依赖 setPointerCapture 成功', () => {
  /* 事故面：head/grip 上的 pointermove 只有在 capture 成功时才会落到自己身上；
     Safari 和部分触屏驱动让 setPointerCapture 抛错，拖拽当场死掉且无提示。 */
  assert.match(appUiJs, /document\.addEventListener\('pointermove'/,
    'pointermove 仍挂在面板内部，capture 失败就拖不动');
  assert.match(appUiJs, /document\.addEventListener\('pointerup', endPointer\)/,
    'pointerup 没有 document 级收尾');
  assert.match(appUiJs, /document\.addEventListener\('pointercancel', endPointer\)/,
    'pointercancel 没有收尾，触摸被打断后状态会残留');
});

test('setPointerCapture 只当加速、抛错也必须继续拖', () => {
  const tryCapture = appUiJs.match(/try\s*\{\s*(?:head|grip)\.setPointerCapture\(e\.pointerId\);\s*\}\s*catch/g) || [];
  assert.equal(tryCapture.length, 2, `setPointerCapture 必须 head/grip 都包 try/catch，实际 ${tryCapture.length} 处`);
});

test('触摸起点会挡默认行为：不挡会被判成滚动/长按，直接 pointercancel', () => {
  assert.match(appUiJs, /pointerType === 'touch'[^\n]*preventDefault/,
    'head 的触摸 pointerdown 没有 preventDefault');
  const gripDown = appUiJs.slice(appUiJs.indexOf("grip.addEventListener('pointerdown'"));
  assert.match(gripDown.slice(0, 320), /preventDefault/, '手柄的触摸 pointerdown 没有 preventDefault');
});

test('面板标题栏与手柄禁掉长按菜单和文字选中', () => {
  assert.match(styles, /\.bb-calc-head\{[^}]*-webkit-touch-callout:none/);
  assert.match(styles, /\.bb-calc-head\{[^}]*user-select:none/);
  assert.match(styles, /\.bb-calc-grip\{[^}]*-webkit-touch-callout:none/);
});
