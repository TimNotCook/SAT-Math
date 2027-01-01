/* test/en-copy-coverage.test.js — 英文界面文案覆盖率守卫
 *
 * 2026-11-28 真事：英文界面本来「看起来干净」，是因为当时本地没有数据。
 * 一旦有错题 / 交过一次讲义，结果页与错题页整页中文（显示 12 道 · 含历史错题、
 * 第 5 题、你的答案、错题（6）、3 / 9 题答对…），因为这些串是 JS 里拼出来的，
 * i18n 只能逐节点翻译静态文本，拼串里的变量和中文混在一起永远匹配不到。
 *
 * 这些页面靠 TT(zh,en) / isEn() 就地分词。这里锁住那几处 keywords，
 * 免得后续补丁把硬编码中文又写回来。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(resolve(ROOT, f), 'utf8');

test('错题页：计数/卡片/答案标签按界面语言出', () => {
  const s = read('wrong-page.js');
  assert.ok(s.includes('function TT(zh,en){return isEn()?en:zh;}'), 'wrong-page.js 缺 TT 选择器');
  for (const frag of [
    "TT('全部错题','All mistakes')",
    "TT('你的答案','Your answer')",
    "TT('正确答案','Correct answer')",
    "TT('薄弱点：','Weak spot: ')",
    /* 2026-12 恢复只读查看：「查看本题」跳只读视图（看题干/选项/自己的答案，改不了）。 */
    "TT('查看本题','View question')",
    "TT(' 道',' missed')",
    "TT('题目数据没有加载成功','Question data could not load')",
    "TT('还没有错题记录','No mistakes logged yet')",
    "TT('开始题目练习','Start practice')",
  ]) assert.ok(s.includes(frag), '错题页丢了英文分支：' + frag);
  assert.ok(!s.includes("textContent='显示 '+rows.length+' 道"), '计数文案又变回硬编码中文');
  assert.ok(s.includes('function reviewTip(u)'), '薄弱点复习建议又只留中文');
  assert.ok(s.includes("esc(u.cn)+'<span>'") === false, '单元标题又绕过 unitName 印中文');
  assert.ok(!/alert\(/.test(s), '错题页又用原生 alert 打断用户');
});

test('讲义结果页：结果/题答对/错题/答案标签按界面语言出', () => {
  const s = read('jiangyi-page.js');
  assert.ok(s.includes('function TT(zh, en) { return isEn() ? en : zh; }'), 'jiangyi-page.js 缺 TT');
  for (const frag of [
    "TT(' · 结果', ' · Results')",
    "TT(' 题答对', ' correct')",
    "'Missed (' + wrong.length + ')'",
    "TT('本节全对。', 'All correct in this section.')",
    "TT('先选一个小节再交', 'Pick a section before submitting')",
  ]) assert.ok(s.includes(frag), '讲义结果页丢了英文分支：' + frag);
});

test('题库胶囊：整条按语言重写，且不依赖 HTML 里的额外节点', () => {
  const s = read('exam.js');
  assert.match(read('exam.html'), /id="bankPill"/, 'exam.html 缺题库胶囊宿主，paintBankPill 会静默空转');
  assert.ok(s.includes('function paintBankPill()'), 'exam.js 缺 paintBankPill');
  /* 补丁机制会把 exam.html 来回覆盖成旧结构，所以胶囊必须自建 innerHTML 才自愈；
     只要出现对 bankQW / bankPillUnit 的外部依赖，就说明又退回了「靠 HTML 结构」的写法。 */
  assert.ok(s.includes("pill.innerHTML = (en ? 'Bank ' : '题库 ')"), '题库胶囊没按语言重建整条');
  assert.ok(s.includes("pill.setAttribute('aria-label'"), '题库胶囊缺少读屏可理解的完整说明');
  assert.ok(s.includes('the section draws a subset.'), '英文读屏说明没讲清“只抽一部分”');
  assert.ok(s.includes('本节只抽取其中一部分。'), '中文读屏说明没讲清“只抽一部分”');
  assert.ok(!s.includes("$('bankQW')"), '题库胶囊又依赖 exam.html 里的 bankQW 节点');
  assert.ok(!s.includes("$('bankPillUnit')"), '题库胶囊又依赖 exam.html 里的 bankPillUnit 节点');
});

test('单元练习没有计算器：按钮整颗隐藏，CSS 也不许把 hidden 再撑出来', () => {
  const s = read('drill.js');
  assert.ok(s.includes('calcBtn.hidden = !allow;'), '计算器又跟可见性脱钩（单元练习会漏出按钮）');
  assert.match(s, /function calcAllowedNow\(\) \{\s*return !!\(section && \(A\.isSpecialSection\(section\) \|\| A\.isTopicSection\(section\)\)\);/, '单元练习又冒出计算器：只有专项训练/微专题才允许');
  assert.ok(!s.includes('calcUnit'), '单元练习计算器偏好又回来了');
  const css = read('styles.css');
  assert.ok(css.includes('html body.bb-answering.drill-page .exam-context-tools>button:not([hidden]),'), '工具簇 >button 规则会把 [hidden] 的计算器又 display:flex 出来');
  assert.ok(css.includes('html body.bb-answering.drill-page .exam-context-tool:not([hidden]){all:unset!important'), '.exam-context-tool 规则会把 [hidden] 的计算器又撑出来');
  const ex = read('exam.js');
  assert.match(ex, /calcBtn\.hidden = name !== 'answer' \|\| !calcAllowedInMode\(\)/, '单元抽查没收起计算器');
  assert.match(ex, /function calcAllowedInMode\(\) \{ return MODE === 'mock'; \}/, '只有官方模考才有计算器');
  /* 2027-01-01 Tim：做题页（含单元练习）不能有设置齿轮；入口在 更多 → 设置。 */
  assert.ok(css.includes('html body.bb-answering.drill-page .exam-context-tools .td-acct-btn.ctx-settings{display:none}'), '做题页设置齿轮又显示出来了');
  assert.match(s, /function hideAnswerGear\(\) \{\s*if \(!answerOn\(\)\) return;/, 'hideAnswerGear 还只看专项训练：单元练习会把齿轮放出来');
  assert.match(s, /function pinGearOut\(g\) \{\s*var apply = function \(\) \{\s*if \(!answerOn\(\)\) return;/, 'pinGearOut 还只认 special-drill');
});

test('官方模考恒英文；抽查标题/日期/题号位置跟界面语言出', () => {
  const s = read('exam.js');
  assert.match(s, /const MODE_NAME_EN = /, '缺英文模式名');
  /* 官方模考（mock）对齐 Bluebook 真考，整套流程界面恒英文；其余模式（抽查）
     仍跟用户选的界面语言。 */
  assert.match(s, /const EN_LANG = \(\) => MODE === 'mock' \|\| !!\(window\.TDI18n/, '官方模考未恒英文，或其余模式未跟界面语言');
  assert.ok(s.includes("toLocaleString(EN ? 'en-US' : 'zh-CN')"), '成绩页日期又只认 OFFICIAL');
  assert.match(s, /EN_LANG\(\) \? \('Question ' \+ pos \+ ' of ' \+ total\)/, '做题页题号又变成只认 OFFICIAL');
  /* 只读提示行（drill.js setReadonlyChrome）以前写死中文，英文模式只剩 i18n 词块把
     「已锁定」换成 Locked，屏幕上出现「只读回顾 · Locked」中英混排。
     2026-12-21：题面那条黄底告示条收成一行浅灰小字，重做入口移到成绩页，两边都要出英文。 */
  const drill = read('drill.js');
  const entry = drill.slice(drill.indexOf('function paintReadonlyEntry'), drill.indexOf('function paintReadonlyEntry') + 800);
  assert.match(entry, /EN_LANG\(\) \? 'Submitted · View results' : '已交卷 · 查看结果'/, '只读成绩入口没按语言分支');
  assert.ok(drill.indexOf('drillReadonlyBar') < 0, '题面又挂回顶部只读告示条：交卷状态只许落在底部胶囊上');
  const practice = drill.slice(drill.indexOf('function paintPracticeLink'), drill.indexOf('function paintPracticeLink') + 700);
  assert.match(practice, /EN_LANG\(\) \? 'Start over this section' : '重新作答本节'/, '成绩页「重新作答本节」没有英文分支');
  assert.match(practice, /EN_LANG\(\) \? 'Continue this topic' : '继续练习本板块'/, '成绩页「继续练习本板块」没有英文分支');
  const i18n = read('i18n.js');
  for (const [zh, en] of [['已交卷 · 查看结果', 'Submitted · View results'], ['重新作答本节', 'Start over this section'], ['继续练习本板块', 'Continue this topic']]) {
    assert.ok(i18n.includes(`'${zh}': '${en}'`), `i18n 字典缺「${zh}」整句英文，旧文本会留中英混排`);
  }
});

test('记录页时间跟界面语言走，别在英文界面印中文日期格式', () => {
  const s = read('history-page.js');
  assert.ok(s.includes("isEn() ? 'en-US' : 'zh-CN'"), '记录页时间没跟界面语言走');
  assert.ok(!s.includes("toLocaleString('zh-CN'"), '记录页把 zh-CN 又写死了');
});

test('窄屏排版：成绩页 meta 可折行、320 主标题不折成两行', () => {
  const css = read('styles.css');
  assert.ok(/@media \(max-width:430px\)\{[\s\S]{0,200}\.rev-meta\{white-space:normal/.test(css), '窄屏成绩页 meta 又被写回 nowrap');
  assert.ok(/@media \(max-width:360px\)\{[\s\S]{0,160}site-shell h1\{font-size:26px/.test(css), '320 主标题字号守卫丢了');
});

test('错题导入面板：没有失败项时不预先宣告失败，也不再摆技术术语', () => {
  const html = read('wrong.html');
  assert.ok(/id="imgimpFailHint" hidden/.test(html), '失败提示又变成常显');
  assert.ok(/id="btnImgRetry"[^>]*hidden/.test(html), '重试按钮又变成常显');
  const js = read('image-import.js');
  assert.ok(js.includes('function syncFailBar'), '缺 syncFailBar：失败区块显隐不受控');
  assert.ok(js.includes('把截图拖进来，认得出就自动进错题本。'), '导入空态又被写回长篇说明');
  assert.ok(!js.includes("' · 双模型一致'"), '又把「双模型一致」摆给用户看');
  assert.ok(!js.includes("' · 数字校验 '"), '行内又印「数字校验」');
  assert.ok(!js.includes('离线识别'), '本地 OCR 已移除，状态行不能再写回离线识别');
  assert.ok(js.includes('图片识别需登录'), '云端账号状态行没有说明图片识别需要登录');
  assert.ok(js.includes('WorkBuddy Cloud：未登录'), '图片导入状态行没有点名 WorkBuddy Cloud 账号');
});

test('导入面板不再摆系统说明书与内核诊断行', () => {
  const html = read('wrong.html');
  assert.ok(/id="imgimpDiag"[^>]*hidden/.test(html), '内核诊断行又显示出来了');
  assert.ok(!html.includes('两种用法：'), '「两种用法」说明段又写回来了');
  assert.ok(!html.includes('首次要下载约 7MB'), '7MB 下载说明又写回来了');
  assert.ok(!/错题记录只增不改/.test(html), '工具条上的「只增不改」说明又回来了');
});

test('记录页：错题不印内部题号、只列前 4 条、建议不带长串 id 与「每题 N 秒」', () => {
  const js = read('history-page.js');
  assert.ok(!js.includes('class="hist-wrong-id"'), '记录页又把内部题号（TD-xx）印出来了');
  assert.ok(js.includes('wrong.slice(0, 4)'), '错题列表又全量铺开');
  assert.ok(js.includes('hist-more'), '缺「还有 N 条」的出口');
  assert.ok(!js.includes('txt(p.action)'), '补强建议又拼回 Drill this skill 长句');
  assert.ok(!js.includes("ids.join(', ')"), '又拼回「(missed: TD-…）」题号串');
  assert.ok(js.includes('function trimReason'), '缺时间噪音剥离');
  assert.ok(js.includes('function fmtStamp'), '卡头日期没走短格式');
  assert.ok(/Question\\s\*\\d\+/.test(js) || js.includes('Question\\\\s'), '知识点名里的「· Question N」没剥掉');
});

test('板块标题永不出 undefined：旧编号 2.6 也报得出名字', () => {
  const core = read('app-core.js');
  assert.ok(/function sectionLabel\(s\)/.test(core), '找不到 sectionLabel');
  assert.ok(core.includes("'Section ' + s"), '缺中性兜底，缺名字时会拼出 undefined');
  assert.ok(/list\[0\]\[?.*section/.test(core) || core.includes('list[0] && list[0].section'), '缺按首题 section 找回真名的逻辑');
  assert.ok(core.includes("\\d\\.\\d\\.T"), '专项板块 id（2.7.T23）没去编号');
});

test('成绩页/做题页 body 不能因为 :has() 变成 flex 横排（会整页横向溢出）', () => {
  const css = read('styles.css');
  assert.ok(!/body\.site-shell:has\(#(questionView|resultView)[^)]*\)\s*\{/.test(css),
    'body 又被 :has() 挂上 {display:flex}，做题/成绩页在手机上会横向铺开');
  assert.ok(!/body\.site-shell:has\(#resultView[^\n]*\) #appnav\{display:block/.test(css),
    '成绩页又把顶部导航拉回来，和侧栏重复一遍同样的链接');
});

test('「改进方向：」前缀不能写死中文：英文界面要换成 How to improve', () => {
  const css = read('styles.css');
  assert.ok(css.includes('html[data-lang=\"en\"] .cause-box .fix::before'), '缺英文前缀');
  const wp = read('wrong-page.js');
  assert.ok(!wp.includes("' 改进方向：'"), '错题页又自己拼了一遍中文前缀');
});

test('记录页剥时间噪音的正则要吃下「平均用时 N 秒」', () => {
  const js = read('history-page.js');
  assert.ok(/平均\(每题\|每道\|用时\)/.test(js), '正则只认「平均每 N 秒」，认不出「平均用时」');
});

test('成绩页未作答的填空不能拿 q.value 冒充「你的答案」，长小数要收窄', () => {
  const js = read('drill.js');
  const fn = js.slice(js.indexOf('function answerLabel'), js.indexOf('function allRegularSections'));
  assert.ok(!fn.includes('v = q.value'), '又问答题回填了 q.value，未作答会被显示成一个十几位小数');
  assert.ok(js.includes('function tidyNum'), '长小数没格式化');
  assert.ok(js.includes('\\.\\d{6,}'), '格式化只认特定小数位数');
});

test('答题选项组/单元标签/设置入口：aria 与提示走 i18n，不靠中文 aria-label 定位', () => {
  const ex = read('exam.js'), dr = read('drill.js');
  /* 2026-12-07 真事：英文界面 9 页 CJK 扫描是 0，但那只扫可见文本。
     选项组的 aria-label、单元 tab 的 aria-label 都是 JS 拼出来的中文，
     屏幕阅读器在英文界面照读「答案选项」；drill.js 更用
     button[aria-label="设置"] 去点设置齿轮，英文下 aria-label 是 Settings，
     查询落空 → 云端登录失效时点不动设置，只弹一句 toast。 */
  assert.ok(ex.includes("T('答案选项', 'Answer choices')"), 'exam 选项组 aria 又写死中文');
  assert.ok(ex.includes("T('选择单元', 'Choose a unit')"), 'exam 单元 tab aria 又写死中文');
  assert.ok(ex.includes("T('道题', ' questions')"), '专项卡题量又写死「道题」');
  assert.ok(!ex.includes('role="radiogroup" aria-label="答案选项"'), 'exam 又出现裸中文 radiogroup label');
  assert.ok(dr.includes('function AT(zh, en)'), 'drill.js 缺 aria 文案选择器 AT');
  assert.ok(dr.includes("AT('答案选项', 'Answer choices')"), 'drill 选项组 aria 又写死中文');
  assert.ok(dr.includes("document.querySelector('.td-acct-btn.ctx-settings')"),
    '设置齿轮又只用中文 aria-label 定位');
  /* 允许留中文 aria-label 兜底，但同一行必须先试类名：只有兜底没有类名 = 退回老写法。 */
  for (const line of dr.split('\n')) {
    if (line.includes('button[aria-label="设置"]')) {
      assert.ok(line.includes('.td-acct-btn.ctx-settings'), 'drill.js 又回到只按中文 aria-label 找设置按钮');
    }
  }
});

test('计算器 title 跟语言切换；允许时才给「打开计算器」', () => {
  const s = read('drill.js');
  assert.ok(s.includes("? 'Open calculator' : '打开计算器'"), '计算器 title 没跟语言切换');
  assert.ok(!s.includes("window.TD_ACCOUNT.open('practice')"), '未开启时的「点灰按钮跳设置」拦截又回来了');
});
