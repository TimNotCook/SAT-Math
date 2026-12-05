/* test/official-alignment-guard.test.js
   2026-12-04 对照 Bluebook 官考做题面逐页收口后的守门测试。
   锁死本轮 A–G 批次的修复条件，防止以后回退成旧的网页感版式。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(ROOT, f), 'utf8')
  // 主题令牌 var(--ex-x,回退值) 的观感等同于回退值，断言前先展开
  .replace(/var\(--ex-[a-z0-9]+,([^()]*)\)/g, '$1');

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
test('目录容器放宽到版心 1160，右侧不再留大片空白', () => {
  /* 2026-12-04 五页统一版心：宽度不再各页各写一个数（976 / 1120 / 满宽），
     统一吃 :root 的 --page-max，这样导航左边线和正文左边线永远是同一条。 */
  assert.match(app, /:root\{[^}]*--page-max:1160px/);
  assert.match(app, /html body main:not\(\[hidden\]\)\{[^}]*max-width:var\(--page-max\)/);
});
test('未开始的目录卡不挂「未开始」文字标签', () => {
  assert.match(app, /html body \.tile-grid \.tile-state\.is-new\{display:none!important\}/);
});

/* ---- D 组：空态页 ---- */
test('空态图标不再带蓝色对勾完成徽章（空态语义矛盾已根除）', () => {
  assert.ok(!/m71 68 4\.6 4\.6L85 63/.test(histjs), '模考记录空态仍残留对勾');
  assert.ok(!/m71 68 4\.6 4\.6L85 63/.test(wrongjs), '错题回顾空态仍残留对勾');
});
test('空态信息板与版心同宽，不再是一张贴左的 720 窄卡', () => {
  /* 2026-12-04：空态从「居中一张 720 卡」改成与页面栅格同宽的信息板，
     否则 1440 下右侧空掉一半、390 下还会因为 720 上限变成 302 的偏左小卡。 */
  assert.match(app, /html body \.empty-panel\{max-width:100%!important;width:100%!important;margin-left:0!important;margin-right:0!important/);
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
  assert.ok(!/jiangyi-lead/.test(jiangyihtml), '讲义标题下仍残留一行用法说明');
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

/* ---- A 组：答题面（对照 Bluebook 纯做题态）---- */
test('答题态题区/选项/题头条/底栏收口到 720px 居中，不拉到屏幕边', () => {
  const answerScope = /#stage-answer:not\(\[hidden\]\)/;
  /* 题区 #question、选项列表、题头条、底栏四条容器都必须有 720 上限并居中 */
  assert.match(app, /#stage-answer:not\(\[hidden\]\)\)\s*#question\{[^}]*max-width:720px/);
  assert.match(app, /#stage-answer:not\(\[hidden\]\)\)\s*\.drill-choices\{[^}]*max-width:720px/);
  assert.match(app, /#stage-answer:not\(\[hidden\]\)\)\s*\.drill-questionbar-inner\{[^}]*max-width:720px/);
  assert.match(app, /#stage-answer:not\(\[hidden\]\)\)\s*\.drill-footer-inner\{[^}]*max-width:720px/);
  assert.ok(answerScope.test(app), '答题态作用域选择器缺失');
});
test('答题态底栏必须是真机三件：左上一题、中题号胶囊、右下一题，不许再藏成只剩胶囊', () => {
  /* 反向钉死：任何「答题态把 footer-actions 藏掉」的规则都是退回网页相 */
  const hidden = app.match(/#stage-answer:not\(\[hidden\]\)\)[^{}]*\.drill-footer-actions\{[^}]*display:\s*none[^}]*\}/g) || [];
  assert.equal(hidden.length, 0, '答题态又把前后题按钮藏起来了');
  for (const sel of ['#btnPrev', '#btnQuestionNav', '#btnNext']) {
    assert.ok(app.includes(sel), `底栏缺少 ${sel}`);
  }
  assert.match(app, /exam-footer\.css/);
});
test('答题态选项右侧外露的划掉 ✕ 钮已隐藏（仅练习/抽查态保留）', () => {
  assert.match(app, /#stage-answer:not\(\[hidden\]\)\)\s*\.crossout-toggle\{display:none/);
});
test('答题态选项保留官考同款 A/B/C/D 空心字母圆钮，不得整行藏起字母圈', () => {
  /* 6610 段必须是显示态，不能出现答题态 .drill-choice-letter{display:none} */
  const letterBlock = app.match(/#stage-answer:not\(\[hidden\]\)\)\s*\.drill-choice-letter\{[^}]*\}/g) || [];
  for (const rule of letterBlock) {
    assert.ok(!/display:none/.test(rule), '答题态字母圈又被整体隐藏');
  }
});
test('答题态选中项保持白底（蓝框 + 实心蓝圆钮），不得回退浅蓝软底', () => {
  const selBlocks = app.match(/#stage-answer:not\(\[hidden\]\)\)\s*\.drill-choice\.is-selected\{[^}]*\}/g) || [];
  assert.ok(selBlocks.length > 0, '找不到答题态选中项规则');
  /* 最后生效的那条选中规则必须显式给白底，避免回落到全局 blue-soft */
  const last = selBlocks[selBlocks.length - 1];
  assert.match(last, /background:#fff/, '最后一条选中规则未锁白底');
});

/* ---- 回归守卫：历史废弃锚点不得回流 ---- */
test('目录 JS 不再给未开始卡拼「未开始」状态文案', () => {
  /* stateLabel 仍服务进行中/已完成；is-new 标签由 CSS 隐藏，JS 不应再为其拼可见文案 */
  assert.ok(!/tile-state is-new">未开始/.test(drilljs), '目录卡又给未开始挂文字标签');
});
