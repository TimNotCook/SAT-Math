/* test/official-alignment-guard.test.js
   2026-12-04 对照 Bluebook 官考做题面逐页收口后的守门测试。
   锁死本轮 A–G 批次的修复条件，防止以后回退成旧的网页感版式。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(ROOT, f), 'utf8');

const app = read('styles.css');
const examjs = read('exam.js');
const examhtml = read('exam.html');
const drilljs = read('drill.js');
const jiangyihtml = read('jiangyi.html');
const jiangyijs = read('jiangyi-page.js');
const histjs = read('history-page.js');
const wrongjs = read('wrong-page.js');

/* ---- B 组：开场页清空的规则卡必须完全不占位 ---- */
test('开场页 introParams 隐藏时有高特异性规则压过历史 mock-stats 覆盖层', () => {
  assert.match(app, /#introParams\[hidden\]\{display:none!important\}/);
  assert.match(app, /#introParams\[hidden\]:empty\{display:none!important/);
});

/* ---- C 组：目录页 ---- */
test('目录容器放宽到 1120，右侧不再留大片空白', () => {
  assert.match(app, /html body\.shell-drill \.drill-select\{width:min\(1120px/);
});
test('未开始的目录卡不挂「未开始」文字标签', () => {
  assert.match(app, /html body \.tile-grid \.tile-state\.is-new\{display:none!important\}/);
});

/* ---- D 组：空态页 ---- */
test('空态图标不再带蓝色对勾完成徽章（空态语义矛盾已根除）', () => {
  assert.ok(!/m71 68 4\.6 4\.6L85 63/.test(histjs), '模考记录空态仍残留对勾');
  assert.ok(!/m71 68 4\.6 4\.6L85 63/.test(wrongjs), '错题回顾空态仍残留对勾');
});
test('空态卡片在内容区水平居中，不再贴左偏窄', () => {
  assert.match(app, /\.empty-panel\{max-width:720px!important;margin-left:auto!important;margin-right:auto!important/);
});

/* ---- E 组：讲义页 ---- */
test('讲义进度用细进度条 jy-card-bar，不再排小方块点阵 jy-card-dots', () => {
  assert.match(jiangyijs, /jy-card-bar/);
  assert.ok(!/jy-card-dots/.test(jiangyijs), '讲义卡片仍在渲染点阵');
  assert.match(app, /\.jy-card-bar\{/);
  assert.ok(!/jy-card-dots/.test(app) || /jy-card-bar/.test(app), '点阵样式未清');
});
test('讲义页重复的「怎么用这一页」说明块已从 HTML 根除', () => {
  assert.ok(!/jiangyi-how/.test(jiangyihtml), '讲义 HTML 仍保留用法说明块');
});

/* ---- F 组：复查面板 ---- */
test('复查主体是题号网格 rev-grid，不再是大表格 rev-table', () => {
  assert.match(examhtml, /class="drill-question-grid rev-grid" id="revBody"/);
  assert.ok(!/rev-table/.test(examhtml), '复查 HTML 仍挂表格');
});
test('复查网格只跳转回看，不内嵌作答控件', () => {
  const body = examjs.slice(examjs.indexOf('function renderReview()'), examjs.indexOf('function renderSubmit()'));
  assert.ok(body.length > 0, '找不到 renderReview');
  assert.ok(!/miniopts/.test(body), '复查仍内嵌 A/B/C/D 字母钮');
  assert.ok(!/gridmini/.test(body), '复查仍内嵌填空框');
  assert.ok(!/<input/.test(body), '复查仍内嵌可编辑输入');
});

/* ---- G 组：语言统一 ---- */
test('顶栏工具文案跟随站点语言，不再静态英文与动态中文混用', () => {
  assert.match(examjs, /const UI_EN = EN_LANG\(\)/);
  assert.match(examjs, /setToolLabel\('btnCalculator'/);
  assert.match(examjs, /setToolLabel\('btnReference'/);
  assert.match(examjs, /setToolLabel\('btnMore'/);
});

/* ---- 复查 / 交卷闭环不外露站点设置入口 ---- */
test('复查与交卷确认态隐藏注入的设置按钮', () => {
  assert.match(app, /#stage-review:not\(\[hidden\]\)\)\s*\.ctx-settings/);
  assert.match(app, /#stage-review:not\(\[hidden\]\)\)\s*\.floating-settings/);
  assert.match(app, /#stage-submit:not\(\[hidden\]\)\)\s*\.floating-settings/);
});

/* ---- 回归守卫：历史废弃锚点不得回流 ---- */
test('目录 JS 不再给未开始卡拼「未开始」状态文案', () => {
  /* stateLabel 仍服务进行中/已完成；is-new 标签由 CSS 隐藏，JS 不应再为其拼可见文案 */
  assert.ok(!/tile-state is-new">未开始/.test(drilljs), '目录卡又给未开始挂文字标签');
});
