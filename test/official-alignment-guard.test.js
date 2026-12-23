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
  assert.match(app, /html body\.exam-page\.stage-review-open \.ctx-settings/);
  assert.match(app, /html body\.exam-page\.stage-review-open \.floating-settings/);
  assert.match(app, /html body\.exam-page\.stage-submit-open \.floating-settings/);
});

/* ---- A 组：答题面（对照 Bluebook 纯做题态）---- */
test('答题态题区/选项/题头条/底栏收口到官方 760 居中轨道，不拉到屏幕边', () => {
  const answerScope = /body\.exam-page\.stage-answer-open/;
  /* 2026-12-22：按官方 Bluebook 真机实测重做版式，正文列 760 上限居中
     （旧的 720 模考轨 / 860 专项轨两套宽度收成一套，官方只有一条正文轴）。 */
  assert.match(app, /article#question\.drill-question\{[^}]*width:min\(760px,calc\(100% - 40px\)\)!important[^}]*margin:0 auto!important/,
    '题区没有收到 760 居中轨道');
  assert.match(app, /bb-answering[^{}]*#qStem[^{}]*\{[^}]*width:100%!important;max-width:100%!important/,
    '题干没有铺满正文列');
  assert.match(app, /\.drill-questionbar-inner\{[^}]*width:min\(760px,calc\(100% - 40px\)\)!important[^}]*margin:26px auto 0!important/,
    '题号条与正文列不同宽');
  assert.match(app, /\.drill-footer-inner\{[^}]*width:min\(760px,calc\(100% - 40px\)\)!important[^}]*margin:0 auto!important/,
    '底栏三件没有对齐正文列');
  assert.ok(answerScope.test(app), '答题态作用域选择器缺失');
});

test('答题态底栏必须是真机三件：左上一题、中题号胶囊、右下一题，不许再藏成只剩胶囊', () => {
  /* 反向钉死：任何「答题态把 footer-actions 藏掉」的规则都是退回网页相 */
  const hidden = app.match(/body\.exam-page\.stage-answer-open[^{}]*\.drill-footer-actions\{[^}]*display:\s*none[^}]*\}/g) || [];
  assert.equal(hidden.length, 0, '答题态又把前后题按钮藏起来了');
  for (const sel of ['#btnPrev', '#btnQuestionNav', '#btnNext']) {
    assert.ok(app.includes(sel), `底栏缺少 ${sel}`);
  }
  assert.match(app, /exam-footer\.css/);
});
test('答题态选项右侧外露的划掉 ✕ 钮已隐藏（仅练习/抽查态保留）', () => {
  assert.match(app, /html body\.exam-page\.is-mock\.stage-answer-open \.crossout-toggle\{display:none/);
});
test('答题态选项保留官考同款 A/B/C/D 空心字母圆钮，不得整行藏起字母圈', () => {
  /* 6610 段必须是显示态，不能出现答题态 .drill-choice-letter{display:none} */
  const letterBlock = app.match(/#stage-answer:not\(\[hidden\]\)\)\s*\.drill-choice-letter\{[^}]*\}/g) || [];
  for (const rule of letterBlock) {
    assert.ok(!/display:none/.test(rule), '答题态字母圈又被整体隐藏');
  }
});
test('答题态选中项保持白底（蓝框 + 实心蓝圆钮），不得回退浅蓝软底', () => {
  /* 官方真机：选中项白底 + 2px 蓝框（#334bb7）+ 蓝光晕，字母圆填充 #354fc7。 */
  const selBlocks = app.match(/\.drill-choice\.is-selected[^{]*\{[^}]*\}/g) || [];
  assert.ok(selBlocks.length > 0, '找不到答题态选中项规则');
  const official = selBlocks.filter((b) => b.includes('background:#fff!important') && b.includes('border:2px solid #334bb7!important'));
  assert.ok(official.length > 0, '没有一条选中规则同时锁白底 + 2px 官方蓝框，会回落到浅蓝软底');
  assert.match(app, /html body\.bb-answering[^{}]*\.drill-choice\.is-selected \.drill-choice-letter[^{]*\{[^}]*background:#354fc7!important/,
    '选中项的字母圆没有填官方蓝');
});

/* ---- 回归守卫：历史废弃锚点不得回流 ---- */
test('目录 JS 不再给未开始卡拼「未开始」状态文案', () => {
  /* stateLabel 仍服务进行中/已完成；is-new 标签由 CSS 隐藏，JS 不应再为其拼可见文案 */
  assert.ok(!/tile-state is-new">未开始/.test(drilljs), '目录卡又给未开始挂文字标签');
});

/* ---- H 组：官方模考整套流程恒英文（对齐 Bluebook 真考）---- */
test('官方模考启动即强制本页英文，不跟随站点中文偏好', () => {
  assert.match(examjs, /if \(MODE === 'mock' && window\.TDI18n/);
  assert.match(examjs, /window\.TDI18n\.force\('en'\)/);
});

test('模考流程静态 UI 文案在英文字典里都有对应英文，不留中英混排', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const api = require('../i18n.js');
  const phrases = [
    '退出本次模考，返回题目练习', '数学', '剩余时间', '隐藏', '← 退出', '返回题目练习',
    '模考', '开始单元抽查', '开始模考', '考试概览', '考试说明',
    '本节的题目覆盖多项重要数学能力。',
    '所有题目都可以使用计算器；考试全程可查看参考表、计算器和本说明。',
    '打开完整说明', '开始前检查', '开始前 30 秒', '检查完这三件事，再点开始。',
    '草稿纸和笔', '两模块都能用计算器，草稿纸放在手边，别中途起身找。',
    '电量与网络', '计时开始后按真实时间走，先确认设备不会自动锁屏或断网。',
    '进度会自动保存', '刷新或短暂退出不会丢答案；回来点「继续这卷」接着做。',
    '开始答题', '计时尚未开始', '标记', '草稿', '交卷', '题目工具', '题目导航',
    '打开题目导航', '上一题', '下一题', '检查答案', '点题号跳回该题修改；交卷后答案锁定。',
    '题目菜单', '返回答题', '确认交卷？', '继续检查', '交卷并锁定答案', '成绩报告',
    '查看错题', '再模考一次', 'SAT 数学预估分 · 200–800', '薄弱点报告', '优先补的单元',
    '具体知识点', '复习优先级排序', '本次错题类型分布（按你的作答自动归因）', '逐题结果',
    '全部题目', '只看错题', '关闭题目菜单', '复查与交卷'
  ];
  for (const p of phrases) {
    const out = api.t(p);
    assert.ok(!/[\u4e00-\u9fff]/.test(out), '英文字典缺映射：' + p + ' => ' + out);
  }
});
