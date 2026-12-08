/* test/visual-mobile-polish.test.js — 窄屏/桌面小屏排版守门
 * 1) 1440 讲义四列里「问题解决与数据分析」被 nowrap+ellipsis 切成「问题解决与数…」；
 * 2) 320 做题页「Mark for Review」被 flex 压成两行，把工具条撑高一倍；
 * 3) 390/320 模考卡三块 104px 定宽数字排不下，「1」孤零零掉到第二行。
 * 这些只在真实视口截图里看得到，用静态 CSS 断言锁住修复条件。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const norm = (t) => t.replace(/var\(--ex-[a-z0-9]+,([^()]*)\)/g, '$1');
const app = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
const examjs = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');
const scratch = readFileSync(resolve(ROOT, 'styles.css'), 'utf8');   // 草稿纸样式已并入唯一入口
const drilljs = readFileSync(resolve(ROOT, 'drill.js'), 'utf8');
const bluebook = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
const histjs = readFileSync(resolve(ROOT, 'history-page.js'), 'utf8');
const accjs = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
const wrongjs = readFileSync(resolve(ROOT, 'wrong-page.js'), 'utf8');

test('讲义卡两列，长板块名换行不省略', () => {
  assert.match(app, /body\.jy-page #jyBoardCards\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
  assert.doesNotMatch(app, /body\.jy-page #jyBoardCards\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/,
    '四列早已被两列覆盖，死规则不许回流');
  assert.match(app, /body\.jy-page #jyBoardCards \.jy-board-card b\{[^}]*white-space:normal/);
});

test('模考/抽查页隐藏右下角离线胶囊，别压住选项和开始按钮', () => {
  assert.match(app, /body\.exam-page :is\(#offlineChip,#tdFolderChip\)\{display:none!important\}/);
  assert.match(app, /body:has\(#tdFolderChip\.is-on\) #offlineChip\{display:none!important\}/);
  assert.match(app, /body:has\(\.td-acct-layer\[data-open="1"\]\) :is\(#offlineChip,#tdFolderChip\)\{display:none!important\}/);
});

test('桌面做题页离线胶囊抬到底栏上方，不压下一题', () => {
  assert.match(app, /body:has\(\.drill-footer\) #offlineChip\{bottom:calc\(84px \+ env\(safe-area-inset-bottom\)\)\}/);
});

test('手机顶部导航：≤640 换两字短标签，单行不折、当前页顺序不动', () => {
  const nav = readFileSync(resolve(ROOT, 'site-nav.js'), 'utf8');
  /* 四项四字标签在 390 宽一行里仍会挤；解法是短标签（题目/抽查/错题/模考/记录），
     不是换行也不是横滑半截。讲义不占导航项（它是练习页的第三 tab）。 */
  ['题目', '抽查', '错题', '模考', '记录'].forEach(t => {
    assert.ok(nav.includes("short: '" + t + "'"), '缺短标签 ' + t);
  });
  assert.match(app, /@media \(max-width:520px\)\{[\s\S]*?\.side-rail \.rail-nav a \.nav-full\{display:none\}/,
    '≤520 必须切短标签');
  assert.match(app, /\.side-rail \.rail-nav a \.nav-short\{display:inline;white-space:nowrap\}/);
  assert.match(app, /\.side-rail \.rail-nav \.nav-short\{display:none\}/, '桌面默认只显示全称');
});

test('手机端不再弹离线胶囊，避免压住空态说明和按钮', () => {
  assert.match(app, /@media\(max-width:640px\)\{\s*#offlineChip\{display:none!important\}/);
});

test('320 做题页 Mark for Review 完整可见，不再剩一个空按钮', () => {
  /* 只藏图标、保留文字；旧版把 #markLabel 也 1px 视觉隐藏，320 顶栏只剩题号。 */
  assert.doesNotMatch(bluebook, /#btnMark>span[^{]*\{display:none/);
  assert.match(bluebook, /#btnScratch>span,#btnReference>span,#btnBbExit>span/);
  assert.match(readFileSync(resolve(ROOT, 'exam.html'), 'utf8'), /id="markLabel"/);
});

test('手机模考卡三个数字等分成一行，320 不再把「of 2 modules」拆两行', () => {
  assert.match(app, /html body\.exam-page\.is-mock \.quiz-card-facts \.quiz-fact\{flex:1 1 0!important;width:auto!important;white-space:nowrap!important/);
  assert.match(app, /html body\.exam-page\.is-mock \.quiz-card-facts \.quiz-fact\{font-size:clamp\(8\.5px,3\.1vw,10px\)!important\}/);
});

test('320 模考卡标题 21px 单行，不在 Practice 后断开', () => {
  assert.match(app, /html body\.exam-page\.is-mock #mockCardTitle\{font-size:21px!important;line-height:1\.25!important\}/);
  /* 抽查卡最长单元名在 320 下 26px 会断成「…数据 / 分析」，随宽度缩到一行。 */
  assert.match(app, /html body \.quiz-unit-name,html body #quizUnitName\{font-size:clamp\(22px,7vw,26px\)!important/,
    '抽查单元名必须随窄屏缩字号，320 不把「分析」挤到第二行');
  assert.match(app, /html\[data-lang="en"\] body \.quiz-unit-name,html\[data-lang="en"\] body #quizUnitName\{font-size:clamp\(20px,5\.8vw,26px\)!important;line-height:1\.15!important\}/,
    '英文抽查标题在 320/390 被 26px 撑成两行，未按语言降字号');
});

test('320 讲义一列卡的长板块名允许两行，不再截成省略号', () => {
  assert.match(app, /html body\.jy-page #jyBoardCards \.entry-tile b\{white-space:normal!important;overflow:visible!important;/);
  assert.match(app, /text-overflow:clip!important;line-height:1\.25!important;word-break:normal!important;text-wrap:balance!important/);
});

test('320 空态卡收窄左右内边距，记录页标题不再拆成「…抽查 / 记录」', () => {
  assert.match(app, /html body\.shell-history \.hist-list>\.hist-empty\{padding-left:12px!important;padding-right:12px!important\}/);
  assert.match(app, /html body \.empty-panel\{padding-left:12px!important;padding-right:12px!important\}/);
  assert.match(app, /html body \.empty-panel p,html body \.hist-empty \.he-d\{text-wrap:pretty\}/);
});
test('320/390 首页板块行标题两行均分，不把「方程」拆开、不留单字「题」', () => {
  assert.match(app, /html body \.tile-grid>\.tile-section\.drill-section-row \.tile-name\{text-wrap:balance!important;padding-right:0!important\}/);
  /* 44px 三列已撤，交回文件末尾的两行式区域。 */
  assert.match(app, /html body \.tile-grid>\.tile-section\.drill-section-row\{/);
});

test('320 首页状态列收成三态圆点，标题列回到 122px', () => {
  assert.match(app, /html body \.tile-grid>\.tile-section\.drill-section-row \.tile-state\{/);
  assert.match(app, /width:8px!important;min-width:8px!important;height:8px!important/);
  assert.match(app, /\.tile-state\.is-active::after\{background:#2563eb\}/);
  assert.match(app, /\.tile-state\.is-done::after\{background:#16a34a\}/);
});

test('320「继续上次练习」允许折行，不再截断小节名', () => {
  assert.match(app, /html body \.drill-resume\{/);
  assert.match(app, /white-space:normal!important/);
  assert.match(app, /text-overflow:clip!important/);
});

test('320 成绩报告 Q1 与知识点名同排，不被挤成孤儿行', () => {
  /* 8c6ca1d 之后知识点名不再拖「· 第 N 题」：题号只在 Q${dPos} 上出现一次，
     拼进知识点名的 rev-qno/rev-sep 结构已删除，这里反向守住别又被拼回去。 */
  assert.ok(!/<span class="rev-qno"><span class="rev-sep">[^<]*<\/span>/.test(examjs), '知识点名后面不要重复拼题号');
  assert.match(app, /html body \.rev-line1\{gap:4px!important\}/);
  assert.match(app, /html body \.rev-topic\{font-size:12.3px!important/);
  assert.match(app, /html body \.rev-q\{font-size:10.5px!important\}/);
  assert.ok(!/html body \.rev-line1 \.rev-q\{display:none!important\}/.test(app), '320 不能藏掉 Q1，否则同知识点题分不清');
});

test('首页窄屏板块卡改成两行式：编号与状态一行、标题独占一行', () => {
  /* 390 下三段（编号｜标题｜状态）挤一起，英文长标题被压成 4–5 行、卡片高低不齐。
     改成 "code state" / "name name" 两行，标题拿到整行宽度。 */
  assert.match(app, /grid-template-areas:"code state" "name name"!important/);
  assert.match(app, /grid-template-columns:auto minmax\(0,1fr\)!important/);
});

test('窄屏标题限两行、英文预留两行高度，卡片高度不再一高一矮', () => {
  assert.match(app, /-webkit-line-clamp:2/);
  assert.match(app, /html\[data-lang="en"\] \.site-shell \.tile-grid>\.tile-section\.drill-section-row \.tile-name\{\s*min-height:2\.7em/);
});

test('别再用三列 columns 抢两行式区域：area 被 grid-column:auto 顶掉会掉回三行', () => {
  assert.ok(!/\.drill-section-row\.drill-section-row\{grid-template-columns:44px/.test(app), '320 的三列定义已删，交回两行式');
  assert.ok(!/grid-area:state!important;grid-column:auto!important/.test(app), 'grid-area 后面不能再跟 grid-column:auto');
});

test('草稿纸关着的时候不留隐形按钮噪音', () => {
  /* 只压 opacity 的话画布和工具条还在版面里，读屏会念「清空 / 完成」，
     innerText 也会在每页页尾捡到这两颗按钮。 */
  assert.match(scratch, /\.mist-layer\{position:fixed;inset:0;z-index:(?:70|var\(--z-modal,70\));pointer-events:none;opacity:0;visibility:hidden;/);
  assert.match(scratch, /\.mist-layer\.show\{opacity:1;visibility:visible;transition:opacity \.14s ease\}/);
});

test('逐题回顾不再印仓库单元号 U1/U2，改印单元名', () => {
  /* 学生看不懂 U2；英文用 UNIT_EN、中文用 UNIT_CN 的单元名。 */
  assert.match(examjs, /const UNIT_CN = \{ 1: '代数核心', 2: '问题解决与数据分析', 3: '高等数学', 4: '几何与三角' \}/);
  assert.ok(!/'U' \+ dUnit/.test(examjs), '逐题回顾 meta 不要再拼 U 号');
  assert.ok(!/qt-code">U\$\{u\.id\}/.test(examjs), '单元折叠条不要 U 号前缀');
});

test('320 错题四个单元统计卡排成两列，不竖着占两屏', () => {
  assert.match(app, /body\.shell-wrong \.wrong-overview\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important\}/);
});

test('错题筛选条按三列排，末行两枚拉满不留半块空格', () => {
  /* 5 枚 chip 塞不进一行时（≤480）排成 3+2。之前用固定三列网格，末行两枚只占左半边，
     右边空出一大块，看着像布局漏了。改成按 1/3 宽的 flex，末行两枚自动对半分满。 */
  assert.match(app, /body\.shell-wrong \.unit-filter\{display:flex!important;flex-wrap:wrap!important;[^}]*width:100%!important/);
  assert.match(app, /body\.shell-wrong \.filter-btn\{flex:1 1 calc\(33\.333% - 6px\);[^}]*white-space:nowrap!important/);
  assert.match(app, /body\.shell-wrong \.filter-btn\{font-size:12px!important;padding:7px 4px!important/);
  assert.ok(app.indexOf('body.shell-wrong .unit-filter{display:grid') < 0, '筛选条不要再退回固定三列网格');
});

test('窄屏错题卡答案对照单列，不被蓝皮书 1fr 1fr!important 压回两栏', () => {
  assert.match(bluebook, /@media\(max-width:760px\)\{\s*\.answer-compare\{grid-template-columns:1fr!important\}/);
  assert.match(bluebook, /\.wrong-card\{padding:18px!important\}/);
});
test('抽查成绩页副标题不再重复正确率，组卷范围不带 U 编号', () => {
  /* 大数字与统计表已各报一次正确率，副标题第三遍只是噪音。 */
  assert.ok(!/correct · ' \+ pct \+ '% accuracy/.test(examjs), '副标题只留题数，不再拼百分比');
  assert.ok(!/'U' \+ u\.id \+ ' 专项练习/.test(examjs), '组卷范围不要再印 U1 编号');
  assert.match(examjs, /chipEN \? 'Unit ' \+ u\.id \+ ' · Targeted Practice'/);
});

test('320 优先补强条目：题数用 em 包住，不拆成「1 / 道错题」', () => {
  const wrongjs = readFileSync(resolve(ROOT, 'wrong-page.js'), 'utf8');
  assert.match(wrongjs, /class="weak-topic".*<em>'\+w\.n\+TT\(' 道错题',' missed'\)/);
  assert.match(app, /\.weak-topic em\{font-style:normal;white-space:nowrap\}/);
});

test('首页分组标题在中文界面写「单元 N」，不写 Unit N', () => {
  /* 之前中文界面标题是「Unit 1 · 代数核心」，一半英文一半中文。 */
  assert.match(drilljs, /headCN \? '单元 ' : 'Unit '/);
  assert.match(drilljs, /' · ' \+ \(A\.unit\(u\)\.cn/);
  assert.ok(!/var head = 'Unit ' \+ u/.test(drilljs), '中文界面不能再硬拼 Unit');
});

test('抽查答题页顶部标签在中文界面写「单元 N · 已用」', () => {
  /* 原来是「Unit 1 · 00:13 elapsed」，中文界面整条是英文。 */
  assert.match(examjs, /EN_LANG\(\) \? 'Unit ' \+ QUIZ_UNIT \+ ' · ' : '单元 ' \+ QUIZ_UNIT \+ ' · '/);
  assert.match(examjs, /EN_LANG\(\) \? ' elapsed' : ' 已用'/);
  assert.match(examjs, /EN_LANG\(\) \? 'Unit ' \+ QUIZ_UNIT : '单元 ' \+ QUIZ_UNIT/);
});

test('窄屏错题筛选条拉满面板宽度，不再挤在左边', () => {
  assert.match(app, /@media\(max-width:480px\)\{[\s\S]*?body\.shell-wrong \.unit-filter\{[^}]*width:100%!important\}/);
});
test('窄屏提示条改成底部 snackbar，不盖导航/计时/工具条', () => {
  assert.match(app, /@media\(max-width:760px\)\{[\s\S]*?#toast\{top:auto!important;bottom:calc\(env\(safe-area-inset-bottom, 0px\) \+ 88px\)!important;/);
  assert.match(app, /#toast\{top:auto!important;bottom:calc\(env\(safe-area-inset-bottom, 0px\) \+ 88px\)!important;[\s\S]*?left:50%!important;right:auto!important;width:max-content!important;/);
});

test('答题页题号占位不留英文初始值（中文界面读屏会念到）', () => {
  const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');
  assert.ok(!/Question 1 of 22/.test(html), 'exam.html 仍写死英文题号');
});

test('设置面板两个开关都声明 role=switch 与 aria-checked', () => {
  /* 开关是 <button>，只有 data-on 时读屏软件念不出「开/关」。 */
  assert.ok(accjs.split("setAttribute('role', 'switch')").length >= 3, '开关没有 role=switch');
  assert.ok(accjs.split("setAttribute('aria-checked',").length >= 3, '开关没有 aria-checked');
});

test('错题页单元标签走中英分流，中文界面不再出现 UNIT 1', () => {
  assert.ok(!/'>UNIT '|'UNIT ' \+ u\.id/.test(wrongjs), '错题页仍写死 UNIT N');
  assert.ok(wrongjs.split("TT('单元 ','Unit ')").length >= 4, '三处单元标签没有都走 TT() 分流');
});

test('记录页单元抽查标题用单元名，不露内部编号 U1', () => {
  /* 「单元抽查 · U1」里的 U1 是仓库内部单元号，学生看不懂；改成「单元抽查 · 代数核心」。 */
  assert.ok(!/' · U' \+ unit/.test(histjs), '记录页仍在拼 U 编号');
  assert.match(histjs, /return \(en \? 'Unit Quiz' : '单元抽查'\) \+ \(nm/);
  assert.match(histjs, /\['\u4ee3\u6570\u6838\u5fc3', 'Heart of Algebra'\]/);
});

test('抽查相关页面的单元编号统一写「单元 N」，不再写「第 N 单元」', () => {
  /* 同一站里分组标题、顶部标签都是「单元 1」，抽查介绍页和成绩页却写「第 1 单元」。 */
  assert.ok(!/\u7b2c ' \+ QUIZ_UNIT \+ ' 单元/.test(examjs), '仍有「第 N 单元」写法');
  assert.match(examjs, /kicker.textContent = \(EN_LANG\(\) \? 'Unit ' : '单元 '\) \+ QUIZ_UNIT;/);
  assert.ok(!/kicker.textContent = '单元 ' \+ QUIZ_UNIT;/.test(examjs), '抽查介绍页 kicker 英文模式又显示中文「单元 N」');
  assert.match(examjs, /modeName\(MODE\) \+ ' · 单元 ' \+ QUIZ_UNIT\)/);
  assert.match(examjs, /T\('单元抽查 · 单元 ', 'Unit quiz · Unit '\) \+ QUIZ_UNIT/);
});

test('小节卡片名称不重复左上角编号（4.5 / 4.5 圆（练习册））', () => {
  assert.match(readFileSync(resolve(ROOT, 'drill.js'), 'utf8'), /if \(cd && name\.indexOf\(cd \+ ' '\) === 0\) name = name\.slice\(cd\.length \+ 1\)/);
});

test('讲义单元标题中英不混排：中文界面「代数 · 单元 1」，不再 Unit', () => {
  const jy = readFileSync(resolve(ROOT, 'jiangyi-page.js'), 'utf8');
  assert.match(jy, /jyBoardTitle\.textContent = b\.cn \+ ' · 单元 ' \+ b\.unit/);
  assert.match(jy, /jyCrumb\.textContent = '讲义复习 › 单元 ' \+ b\.unit/);
});

test('320 交卷确认按钮竖排等宽，不再右对齐参差两行', () => {
  assert.match(app, /@media\(max-width:360px\)\{[\s\S]*?#stage-submit \.exam-submit-actions\{flex-direction:column!important;align-items:stretch!important/);
  assert.match(app, /#stage-submit \.exam-submit-actions \.btn\{width:100%!important/);
});

test('讲义卡的 › 箭头必须落在卡内右上角，标题/进度文字/进度条不许叠在一起', () => {
  /* 卡片是 flex 纵排，箭头是唯一绝对定位子元素：不写 grid-area:auto 时它的
     包含块会被旧的 grid-row:2 拉到「第 2 行」，top/right 相对那一格算，箭头
     就悬到卡片下沿。进度文字和进度条也必须回文档流，否则都钉在 bottom:16px。 */
  assert.match(app, /body\.jy-page #jyBoardCards \.jy-board-card\{[^}]*display:flex[^}]*flex-direction:column/);
  assert.match(app, /body\.jy-page #jyBoardCards \.jy-board-card \.entry-arrow\{[^}]*grid-area:auto(?:!important)?[^}]*top:18px(?:!important)?/);
  assert.match(app, /body\.jy-page #jyBoardCards \.jy-card-meta\{[^}]*position:static/);
  assert.match(app, /body\.jy-page #jyBoardCards \.jy-card-bar\{[^}]*position:static/);
});

test('390 导航不劈词：长标签有短标签兜底，页面里没有手工换行锚点', () => {
  const nav = readFileSync(resolve(ROOT, 'site-nav.js'), 'utf8');
  /* 旧做法是在第 3、4 项之间插 rail-break 手工换行，结果 390 下变成两行。
     现在改为「全称 + 短标签」，由 CSS 在 ≤520 切换，页面里不再需要换行锚点。 */
  assert.doesNotMatch(nav, /rail-break/);
  for (const page of ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html']) {
    const html = readFileSync(resolve(ROOT, page), 'utf8');
    assert.ok(!html.includes('rail-break'), page + ' 仍有 rail-break 残留');
  }
  /* 单行是硬要求：旧样式在 ≤640 把 .mainnav 钉成 flex:0 0 100%!important，新规则
     必须在同一断点内以更高特异度覆盖它，否则窄屏又会折成两行。 */
  assert.match(app, /@media \(max-width:520px\)\{[\s\S]*?\.side-rail \.rail-nav a \.nav-full\{display:none\}/);
});

test('320 图片识别登录状态用 balance，避免「别）」孤字成行', () => {
  assert.match(app, /html body \.imgimp-login-state\{text-wrap:balance\}/);
  /* 同一轮 320 收口：公式标题不劈词、三角形不横溢、浅色文本框不像默认控件、
     答题顶栏工具命中区 44×44、题号胶囊放得下完整英文。 */
  const ui = readFileSync(resolve(ROOT, 'app-ui.js'), 'utf8');
  assert.match(ui, /bb-title-short/);
  assert.match(app, /@media\(max-width:360px\)\{[\s\S]*?\.bb-title-full,\.bb-ref-en\{display:none\}[\s\S]*?\.bb-ref-triangles \.bb-fig\{width:108px;height:82px\}/);
  /* 中文标签在 120px 标签列里会被逐字拆开（「直角三 / 角形」「长 / 方体」）；
     keep-all 让中文整词换行，英文仍在空格处断。 */
  assert.match(app, /\.bb-formula-label\{[^}]*word-break:keep-all/);
  /* 320–400 弹窗内容宽 238–284，两个 132px 三角形加 40px 间距放不下，
     第二个图右缘被裁。改成容器分宽 + 最大 132，间距 16。 */
  assert.match(app, /@media\(max-width:400px\)\{[\s\S]*?\.bb-ref-triangles>div\{flex:1 1 0;[\s\S]*?max-width:132px[\s\S]*?\.bb-ref-triangles \.bb-fig\{width:100%;max-width:132px;height:auto\}/);
  assert.match(app, /#imgimpText \{[^}]*background:var\(--paper\);[^}]*border:1px solid var\(--line\);[^}]*border-radius:8px;/);
  assert.match(app, /@media\(max-width:900px\)\{[\s\S]*?\.exam-context-tool\{[^}]*width:auto!important;min-width:44px!important;height:44px!important/);
  assert.match(app, /#btnQuestionNav\{[^}]*max-width:42vw/);
});

test('320 图片识别结果行文字列不小于 112px，标签/状态不折行', () => {
  assert.match(app, /@media\(max-width:360px\)\{[\s\S]*?\.imgimp-row\{grid-template-columns:48px minmax\(0,1fr\)!important;gap:8px!important;padding:8px!important\}/);
  assert.match(app, /\.imgimp-thumb img\{width:48px!important;max-height:88px!important\}/);
});

test('暗色图片识别两个输入框的 placeholder 提到 #a8a8ad', () => {
  assert.match(app, /html\[data-theme="dark"\] #imgimpText::placeholder,[\s\S]*?html\[data-theme="dark"\] #imgimpSearch::placeholder\{color:#a8a8ad!important;opacity:1\}/);
});

test('邮箱验证码提示按分号拆成两行，不再劈开「小时」或「垃圾箱」', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '验证码就在邮件正文里，有效期 1 小时；')"));
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '收不到先去垃圾箱翻一下。')"));
  assert.match(app, /\.td-acct-note \.td-acct-note-line\{display:block\}/);
});

test('邮箱链接登录提示同样按分号拆两行，390 不再「垃圾/箱」断开', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '邮件里的按钮只能用一次，几分钟内有效；')"));
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '收不到就去垃圾箱翻一下。')"));
});

test('重置密码提示按三句分行，320 不再只剩「密码。」孤行', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '重置链接只发到邮箱。')"));
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '手机号账号没有短信重置；')"));
  assert.ok(acct.includes("el('span', 'td-acct-note-line', '如果还处于登录状态，请在设置里改密码。')"));
});

test('账户错误条使用 balance，320 长错误不再只剩「改密码。」孤行', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes('margin-bottom:12px;line-height:1.5;text-wrap:balance'));
});

test('模考记录空态说明使用 balance，320 不再只剩「这里。」三个字', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('html body .hist-empty .he-d{text-wrap:balance}'));
  /* 这页不只放模考：单元抽查的成绩、错题也在同一条时间线里。标题只写「模考记录」，
     和空态「还没有模考或抽查记录」自相矛盾。 */
  const histHtml = readFileSync(resolve(ROOT, 'history.html'), 'utf8');
  assert.match(histHtml, /<h1>模考与抽查记录<\/h1>/, '标题仍只写「模考记录」，列表却混排单元抽查');
  assert.match(histHtml, /<title>SAT Math · 模考与抽查记录<\/title>/, '浏览器标题还停在「模考记录」');
  assert.match(histHtml, /<meta name="description" content="SAT Math 模考与抽查记录：/, '页面描述还停在「模考记录」');
  const i18n = readFileSync(resolve(ROOT, 'i18n.js'), 'utf8');
  assert.match(i18n, /'模考与抽查记录': 'Test & Quiz History'/, '新标题没有英文映射，英文界面会露中文');
});

test('账号模块的验证码健康探测不再调用未定义的 relayBase', () => {
  const cloud = readFileSync(resolve(ROOT, 'supa-cloud.js'), 'utf8');
  assert.ok(!cloud.includes('relayBase()'), '未定义的 relayBase() 会让整个账号模块初始化崩溃');
  assert.ok(cloud.includes('otpCode === true'), '验证码入口仍要受 otpCode 开关约束');
});

test('账号面板在 568px 矮屏改用 dvh，注册表单底部不再切掉「返回登录」', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes('max-height:calc(100dvh - 40px)'));
});

test('568px 矮屏压缩账号面板留白，英文注册底部不再被切掉', () => {
  const acct = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(acct.includes('@media(max-height:640px)'));
  assert.ok(acct.includes('.td-acct-input{padding:7px 9px}'));
  assert.ok(acct.includes('@media(max-height:640px) and (max-width:340px)'));
});

test('320×568 模考开场 Start 按钮完整落在视口内', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('body.exam-page:has(#stage-intro.active) .mock-entry{padding-top:8px!important}'));
});

test('320×568 错题空态主按钮完整落在首屏', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('body.shell-wrong .empty-panel{padding-top:32px!important}'));
  assert.ok(css.includes('body.shell-wrong .empty-panel .empty-art{width:90px!important'));
});

test('320×568 英文记录空态主按钮完整落在首屏', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('html body.shell-history .hist-list>.hist-empty{padding:14px 20px!important}'));
  assert.ok(css.includes('html body.shell-history .hist-list>.hist-empty .empty-art{width:82px!important'));
});

test('320×568 英文错题空态主按钮完整落在首屏', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('html[lang="en"] body.shell-wrong .empty-panel{padding-top:8px!important}'));
  assert.ok(css.includes('html[lang="en"] body.shell-wrong .empty-panel .empty-art{display:none!important}'));
});

test('320 设置项标签与控件纵向排列，不被挤成窄列', () => {
  const src = readFileSync(resolve(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(src.includes('.td-set-row{flex-direction:column;align-items:flex-start;gap:8px}'));
  assert.ok(src.includes('.td-set-row>div:first-child{width:100%}'));
});

test('320 成绩报告副标题按日期与状态分块，不在短语中间断行', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  const src = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');
  assert.ok(css.includes('html body .res-sub-sep{display:none!important}'));
  assert.ok(css.includes('html body .res-sub-state{display:block}'));
  assert.ok(src.includes("dateSpan.className = 'res-sub-date'"));
  assert.ok(src.includes("stateSpan.className = 'res-sub-state'"));
});

test('375/390 交卷确认按钮等宽竖排，矮屏卡片不顶出视口', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('@media(max-width:400px){'));
  assert.ok(css.includes('@media(max-height:640px) and (min-width:361px) and (max-width:399px){'));
  assert.ok(css.includes('html body.exam-page #stage-submit .exam-submit-main{margin-top:16px!important;padding-bottom:20px!important}'));
});

test('320 模考原始分与自适应路径分块，不把 easier 甩成孤词', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  const src = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');
  assert.ok(css.includes('html body .res-path-sep{display:none!important}'));
  assert.ok(css.includes('html body .res-path-adaptive{display:block}'));
  assert.ok(src.includes("rawSpan.className = 'res-path-raw'"));
  assert.ok(src.includes("adaptiveSpan.className = 'res-path-adaptive'"));
});

test('320 成绩报告多答案药丸按内容增高，标签与答案不拆行', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  const src = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');
  assert.ok(css.includes('html body .rev-chip{height:auto!important;min-height:30px!important;flex-shrink:0!important;padding:0 9px!important;gap:6px!important}'));
  assert.ok(css.includes('html body .rev-chip-label,html body .rev-chip i{white-space:nowrap}'));
  assert.ok(src.includes('<span class="rev-chip-label">'));
});

test('320/390 成绩页单元薄弱行名字整行、进度条与计数不重叠', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('@media (max-width:700px){\n  html body.exam-page #stage-result .kp-row{display:flex!important'));
  assert.ok(css.includes('html body.exam-page #stage-result .kp-row{display:flex!important;flex-wrap:wrap!important;gap:6px 10px!important}'));
  assert.ok(css.includes('html body.exam-page #stage-result .kp-row>.nm{flex:0 0 100%!important;width:100%!important}'));
  assert.ok(css.includes('html body.exam-page #stage-result .kp-row>.pct{flex:0 0 auto!important;width:auto!important;min-width:0!important}'));
});

test('桌面成绩页 Wrong 计数列放宽并禁止拆行', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('grid-template-columns:minmax(0,1fr) 168px 84px!important'));
  assert.ok(css.includes('grid-template-columns:minmax(0,1fr) 100px 84px!important'));
  assert.ok(css.includes('.kp-row .pct{font-size:12px!important;color:#5b6678!important;text-align:right!important;white-space:nowrap!important'));
});

test('320 分数标签与多答案胶囊收进 214px 内容列', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('#stage-result #resScoreLabel{font-size:11.5px!important}'));
  assert.ok(css.includes('html body .rev-chip{height:auto!important;min-height:30px!important;flex-shrink:0!important;padding:0 9px!important;gap:6px!important}'));
});

test('320 结果页两枚答案胶囊统一竖排', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.ok(css.includes('html body .rev-ans{flex-direction:column!important;align-items:flex-start!important;gap:6px!important}'));
});
test('901–1100 成绩页头部：标题与按钮上下排，副标题不再被按钮挤断', () => {
  const css = norm(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'));
  assert.match(css, /@media \(min-width:901px\) and \(max-width:1100px\)\{[\s\S]{0,320}#stage-result \.exam-stage-head\{flex-direction:column!important\}/,
    '缺少 901–1100 成绩页头部堆叠规则');
  assert.match(css, /#stage-result \.exam-stage-head \.exam-button-row\{flex-direction:row!important;margin-top:14px!important\}/,
    '动作按钮应回横排并带 14px 间距');
});

test('手机答题页：撤全站导航，只留考试上下文条', () => {
  /* 答题时页面上只能有一条顶栏（本次考试的上下文），否则手机上两条挤压 100px+。
     判据锁在「答题态隐藏 #appnav」这条根规则上，而不是各页零散补丁。 */
  const block = app.slice(app.indexOf('答题/复查/交卷/开场说明这些「考试态」页面不挂站点导航'));
  assert.ok(block.length > 0, '缺「考试态隐藏站点导航」规则块');
  assert.match(block, /body\.exam-page:has\(#stage-answer:not\(\[hidden\]\)\) #appnav/);
  assert.match(block, /body\.exam-page:has\(#stage-review:not\(\[hidden\]\)\) #appnav/);
  assert.match(block, /#appnav\{display:none(?:!important)?\}/, '规则块必须以隐藏 #appnav 收口');
  assert.ok(!app.includes('.site-rail'), 'styles.css 里不该再有 site-rail');
  assert.match(readFileSync(resolve(ROOT, 'exam.html'), 'utf8'), /class="exam-mobile-exit"/);
});

test('复查/交卷入口收进题目菜单底部，答题工具条不再挂 Review/Submit', () => {
  const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');
  assert.match(html, /<footer class="drill-nav-footer">[\s\S]*?id="btnReview"/, '复查按钮必须在题目菜单 footer 内');
  assert.match(app, /#btnSubmit\{display:none!important\}/, '交卷按钮不挂答题工具条');
  assert.match(app, /\.drill-nav-footer/, '题目菜单底部保留复查入口槽位');
  /* 题号多到超出面板 max-height 时，footer 会被 overflow 裁掉一截：
     320×568 实测按钮下沿 544 > 面板底 534，半个「Review & Submit」看不见。
     底部留白抽成变量，footer 吸底并吃掉这圈留白，滚题号时按钮始终完整。 */
  assert.match(app, /\.drill-nav-panel\{--qnav-pad-b:26px;[^}]*padding:24px 26px var\(--qnav-pad-b\)/,
    '题号面板底部留白没抽成 --qnav-pad-b，吸底操作条贴不到底边');
  const qnavFoot = app.match(/\.drill-nav-panel \.drill-nav-footer\{([^}]*)\}/);
  assert.ok(qnavFoot, '缺少题号面板操作条的吸底规则');
  assert.match(qnavFoot[1], /position:sticky/, '操作条没有吸底，题号超出时下沿会被面板裁掉');
  assert.match(qnavFoot[1], /bottom:calc\(-1 \* var\(--qnav-pad-b\)\)/, '吸底偏移没吃掉底部留白，按钮会悬空');
  assert.match(qnavFoot[1], /margin-bottom:calc\(-1 \* var\(--qnav-pad-b\)\)/, '缺负外边距，面板会凭空高出一截');
  assert.match(qnavFoot[1], /background:inherit/, '吸底条没遮住滚上来的题号，数字会压在按钮上');
  assert.match(qnavFoot[1], /z-index:2/, '吸底条被题号盖住，点不到');
  assert.match(app, /\.drill-nav-panel\{--qnav-pad-b:22px;padding:20px 16px var\(--qnav-pad-b\)\}/,
    '窄屏面板改成 20/16/22 内边距时没同步 --qnav-pad-b');
  /* 复查页正文已经把 22 个题号全铺出来了，右上角再挂一颗「题目菜单」只是把同一份网格
     再弹一层；删掉它，少一个按钮、少一层重复。 */
  assert.ok(html.indexOf('btnReviewNav') < 0, '复查页又挂了一个和页内题号网格重复的「题目菜单」按钮');
  assert.match(html, /id="revBody"/, '复查页内嵌题号网格被误删');
  assert.ok(examjs.indexOf('btnReviewNav') < 0, 'exam.js 仍绑定已删按钮，初始化会抛 TypeError');
});

test('模考开场补「开始前 30 秒」，桌面下半屏不再整块空着', () => {
  const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');
  assert.match(html, /class="exam-preflight"/);
  assert.match(html, /草稿纸和笔/);
  assert.match(html, /进度会自动保存/);
  assert.match(app, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:12px/);
});

test('模考卡只留两个数字，模块进度改成状态签', () => {
  assert.match(examjs, /questions \/ module/);
  assert.match(examjs, /minutes \/ module/);
  assert.match(examjs, /quiz-module-state/);
  /* 2026-12-02：原断言 /quiz-fact.*共 2 模块/ 会把新增的 quiz-facts-break 前缀
     当成 quiz-fact，误报成「第三个大数字」。按完整 class 名判，别用前缀。 */
  assert.ok(!/quiz-fact"[\s\S]{0,220}共 2 模块/.test(examjs), '模块进度不再伪装成第三个大数字');
  assert.match(app, /\.quiz-module-state\{\s*display:inline-flex!important/);
});

test('错题空态把图片导入收进卡里，0 条时外面工具栏不悬空', () => {
  const wrong = readFileSync(resolve(ROOT, 'wrong-page.js'), 'utf8');
  assert.match(wrong, /wrong-import-link[^>]*data-open-import/);
  assert.match(wrong, /is-hidden-empty/);
  assert.match(app, /body\.shell-wrong \.wrong-toolbar\.is-hidden-empty\{display:none!important\}/);
});

test('错题与记录空态不再共用同一张文档图标', () => {
  const wrong = readFileSync(resolve(ROOT, 'wrong-page.js'), 'utf8');
  const hist = readFileSync(resolve(ROOT, 'history-page.js'), 'utf8');
  // 错题空态是「文档 + 红叉」，记录空态是时钟：两者不能用同一张插画。
  assert.match(wrong, /<svg class="empty-art"[\s\S]{0,600}?stroke="#d98b8b"/, '错题空态应是带叉的文档');
  assert.ok(!hist.includes('stroke="#d98b8b"'), '记录页不该复用错题的叉号');
  assert.match(hist, /<circle cx="54" cy="44" r="25"/, '记录页空态仍是时钟');
});

test('答题态隐藏站点设置入口，不夹在做题工具条里', () => {
  assert.match(app, /\.exam-toolbar-actions \.ctx-settings[^{]*\{[^}]*display:none!important/,
    '答题工具条里的设置钮必须隐藏');
});

test('320 侧栏顶栏五个短标签保持一行，不把「记录」挤到第二行', () => {
  assert.match(app, /@media \(max-width:340px\)\{\s*\/\*[\s\S]*?\*\/\s*(?:body \.appbar\.side-rail|\.side-rail) \.rail-nav\{gap:0\}/);
  assert.match(app, /@media \(max-width:340px\)\{[\s\S]*?\.side-rail \.rail-nav a\{padding:8px 4px\}/);
});

test('320–360 顶栏收品牌位换回意见箱入口，五项 44px 导航不被挤掉', () => {
  /* 品牌位只占宽度，不提供额外导航；361–420 已经收起，320–360 也应收起，
     否则同一台手机上 360→361 只差 1px，意见箱会突然出现。 */
  assert.match(app, /@media \(max-width:360px\)\{[\s\S]*?body \.appbar\.side-rail \.side-rail-head\{display:none(?:!important)?\}/,
    '320–360 仍留着品牌位，意见箱没有宽度可放');
  assert.match(app, /@media \(max-width:360px\)\{[\s\S]*?\.appbar-fb\{display:inline-flex(?:!important)?\}/,
    '320–360 又把意见箱入口藏回设置里');
  assert.doesNotMatch(app, /@media\(max-width:360px\)\{\.appbar-fb\{display:none\}\}/,
    '旧的 320 隐藏规则还在，会覆盖恢复后的入口');
  assert.match(app, /@media \(max-width:360px\)\{[\s\S]*?body \.appbar\.side-rail \.appbar-actions\{gap:4px(?:!important)?\}/,
    '两颗右侧按钮间距没收，320 会横向溢出');
  const narrow = app.slice(app.indexOf('@media (max-width:310px)'));
  assert.match(narrow, /\.appbar-fb\{display:none\}/,
    '280–310 又硬塞意见箱，会把「记录」压到齿轮下面');
});

test('361–420 顶栏让出品牌位，五项导航保持 44px 触控区且不被齿轮压住', () => {
  assert.match(app, /@media \(min-width:361px\) and \(max-width:420px\)\{[\s\S]*?body \.appbar\.side-rail \.side-rail-head\{display:none\}/);
  assert.match(app, /@media\(min-width:361px\) and \(max-width:375px\)\{[\s\S]*?body \.appbar\.side-rail \.rail-nav\{gap:0\}/);
  assert.match(app, /@media\(min-width:361px\) and \(max-width:375px\)\{[\s\S]*?body \.appbar\.side-rail \.rail-nav a\{min-width:44px\}/);
  assert.match(app, /@media\(min-width:481px\) and \(max-width:1199px\)\{[\s\S]*?html body \.tile-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important\}/);
  assert.match(app, /@media\(max-width:480px\)\{[\s\S]*?html body \.tile-grid\{grid-template-columns:1fr!important\}/);
});

test('窄屏错题页筛选与导入按钮保持 44px 触控目标', () => {
  assert.match(app, /body\.shell-wrong \.filter-btn\{min-height:44px!important\}/);
  assert.match(app, /body\.shell-wrong \.wrong-toolbar \.btn\{height:44px!important;min-height:44px!important\}/);
  assert.match(app, /body\.shell-wrong \.empty-panel\.wrong-empty \.empty-actions \.btn\{min-height:44px!important\}/);
});
test('窄屏错题页文字操作也保持 44px 触控高度', () => {
  assert.match(app, /body\.shell-wrong \.link-btn\{min-height:44px;display:inline-flex;align-items:center\}/);
});

test('图片导入拖拽区在手机上明确可点击，且空态不叠第二块导入 UI', () => {
  assert.match(app, /\.imgimp-drop\{[^}]*cursor:pointer/, '可点击的拖拽区没有手型光标');
  assert.match(app, /body\.shell-wrong:has\(#imgImportPanel:not\(\[hidden\]\)\) \.empty-panel\.wrong-empty\{display:none\}/,
    '导入面板展开后空态卡还留着第二套导入入口');
});
