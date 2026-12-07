/* 模考首页文案回归：题数/时长必须来自官方配置（exam-core.OFFICIAL），
   不许再手写「22 题 · 35 分钟」这类只描述单个模块的硬编码。
   2026-11-26 实测：FULL MOCK 实为 2 模块 × 22 题 / 70 分钟，首页卡片却写 22 题 35 分钟。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('模考首页不再硬编码单一模块的题数/时长', () => {
  const html = read('exam.html');
  assert.ok(!html.includes('22 题 · 35 分钟'), 'exam.html 不得再出现「22 题 · 35 分钟」');
  assert.ok(!html.includes('exam-card-sub'), '重复的卡片小字已删除');
});

test('模考说明与参数行从 OFFICIAL 配置取值', () => {
  const js = read('exam.js');
  assert.ok(/O\.questionsPerModule/.test(js), '题数必须读 O.questionsPerModule');
  assert.ok(/O\.secondsPerModule\s*\/\s*60/.test(js), '分钟数必须由 O.secondsPerModule 换算');
  assert.ok(!/'<span>22 Questions<\/span>/.test(js), '不得写死 22 Questions');
});

test('记录页：未交卷模考不得标成「全卷 22 题」', () => {
  const js = read('history-page.js');
  /* 站点口径已改为「计时模考」，标题跟着改，但语义不变：
     未交卷只到第一模块，不能写全卷题数。中英标题都要有分支。 */
  assert.match(js, /abandonedRecord\(rec\)\) return en \? 'Timed practice test · Not submitted' : '计时模考 · 未交卷';/,
    '未交卷/作废的模考只到第一模块，标题必须写未交卷而不是全卷题数');
});

test('成绩落盘失败要提示，不能静默当已保存', () => {
  const js = read('exam.js');
  assert.match(js, /const save = \(k, v\) => \{[\s\S]*?return ok;\n  \};/, 'save 没有返回写入成败');
  assert.match(js, /let resultSaved = save\(KEY_RESULTS, all\)/, '成绩保存没有接住返回值');
  assert.match(js, /if \(!resultSaved\) toast\('成绩保存失败/, '成绩写失败没有可见提示');
});

test('答题会话写盘失败不许假装已落盘', () => {
  const js = read('exam.js');
  assert.match(js, /const sessionSaved = save\(KEY_SESSION, out\)/, 'persist 没接住 save 结果');
  assert.match(js, /if \(!sessionSaved\)[\s\S]*?toast\('答题进度保存失败/, '会话写失败没有提示');
  assert.match(js, /if \(!sessionSaved\)[\s\S]*?return false;/, '写失败后仍 adopt 了没落盘的 out');
});

test('模考页：核心脚本没加载完时要有可见兜底，而不是死页', () => {
  const html = read('exam.html');
  assert.match(html, /var hasCatalog = !!\(window\.TD_BANK && window\.TD_BANK\.units && window\.TD_BANK\.units\.length\)/,
    '启动体检必须接受 data/bank/meta.js 的 units 目录');
  assert.match(html, /var needFullBank = !!\(window\.__TD_BANK_NEED && window\.__TD_BANK_NEED\.length\)/,
    '启动体检必须区分「只需要目录」和「必须完整题库」');
  assert.match(html, /var hasBank = hasQuestions \|\| \(hasCatalog && !needFullBank\)/,
    '开场页有目录就应通过，带必需分片的页面仍要求完整题库');
  assert.ok(html.includes('tdsat_boot_retry_v1'), 'load 后必须检查核心脚本是否就绪，并只自动重载一次');
  assert.ok(html.includes('The grader did not load'), '判分脚本缺失时也要给出可见提示');
  assert.ok(html.includes('This page could not finish loading'), '必须给出可见提示');
  assert.ok(html.includes("btn.textContent = 'Reload'"), '按钮必须变成 Reload');
  const js = read('exam.js');
  assert.match(js, /function prefetchBankForStart\(\)/, '缺少开场题库预取函数');
  assert.match(js, /if \(!OFFICIAL \|\| startClicked \|\| resumeStage \|\| \(S && S\.paper && S\.paper\.length\) \|\| !navigator\.onLine\) return;/, '预取必须跳过已开考/恢复态/已有卷面/离线');
  assert.match(js, /if \(conn\.saveData \|\| \/2g\$\/\.test\(conn\.effectiveType \|\| ''\)\) return;/, '省流量/2G 不得预取 900KB 全册');
  assert.match(js, /startBtn\.onpointerdown = prefetchBankForStart;/, '预取必须由按下 Start 触发');
  assert.match(js, /startBtn\.onfocus = prefetchBankForStart;/, '键盘聚焦 Start 也应预取');
  assert.ok(!js.includes('requestIdleCallback(prefetchBankForStart'), '打开开场页不得无条件预取整册');
  assert.match(js, /if \(typeof window\.TD_LOAD_FULL_BANK !== 'function'\) return;/, '题库加载器未就位时不得抛错');
});

test('模考开场页：标题下不放任何说明小字（存档作废 / 恢复进度 / 模块切换都静默）', () => {
  const js = read('exam.js');
  assert.ok(!/The clock kept running while you were away/.test(js), '不得再往开场页塞「计时没停」说明');
  assert.ok(!/已恢复上次进度/.test(js), '单元抽查恢复也不许写说明条');
  assert.ok(!/could not be restored/.test(js), '存档作废不得在页面上提示原因');
  assert.ok(!/function renderSalvage/.test(js), '不得再有未交卷导出面板');
});

test('模考页：Start 在脚本绑好前必须禁用，绑好后与兜底 Reload 都要解禁', () => {
  const html = read('exam.html');
  const js = read('exam.js');
  assert.match(html, /id="btnStart"[^>]*disabled[^>]*aria-busy="true"/, '静态 Start 必须先禁用并标记忙碌，避免第一下点空');
  assert.match(js, /\$\('btnStart'\)\.disabled\s*=\s*false/, '绑定 click 后必须解禁');
  assert.match(js, /removeAttribute\('aria-busy'\)/, '就绪后必须清掉忙碌态');
  assert.match(js, /location\.assign\(url\.href\)/, '抽查切换单元必须整页加载，不能用目录壳建卷');
  assert.match(html, /btn\.textContent = 'Reload'; btn\.disabled = false/, '兜底变 Reload 时必须解禁');
  assert.match(js, /location\.assign\(url\.href\)/, '抽查切换单元必须整页加载，不能用目录壳建卷');
});

/* 模考屏语言：试题区按 Bluebook 全英文，但站点侧栏与设置继续跟用户语言。
   2026-11-29 用户实测：点「模考」整站变英文、设置入口消失；这里锁住修复口径。 */
test('模考屏：试题区英文，站点侧栏保持用户语言且设置入口可见', () => {
  const html = read('exam.html');
  const css = read('styles.css');
  assert.ok(!/function enNav\(/.test(html), '不得再把侧栏五条中文翻成英文');
  assert.ok(!/MutationObserver\(function\(\)\{enChoices\(\);enNav\(\);\}\)/.test(html),
    'enNav 不能挂进 MutationObserver');
  assert.ok(read('site-nav.js').includes("label: '题目练习'"), '导航中文必须保留');
  assert.ok(html.includes('<h1 id="introTitle">模考</h1>'), '模考开场标题要用中文，别像整站被切英文');
  assert.ok(!/body\.exam-page:has\(#stage-intro\.active\) \.td-acct-btn\{display:none/.test(css),
    '模考开场不许再藏设置按钮');
});

/* 模考只切试题文案，不切整页 lang：否则设置面板和读屏会被一起拉成英文。 */
test('模考屏：不再把整页 lang 切成英文', () => {
  const html = read('exam.html');
  assert.ok(html.includes('document.title="SAT Math · 模考"'),
    '模考标签页标题要用中文');
  assert.ok(!/document\.documentElement\.lang="en"/.test(html), '模考模式不得改整页 lang');
  assert.ok(/<title>SAT Math · 抽查与模考<\/title>/.test(html), '抽查模式的中文标题要保留');
  const js = read('exam.js');
  assert.match(js, /return \(EN_LANG\(\) \? UNIT_EN : UNIT_CN\)/, '模考单元名仍要按 EN_LANG 出英文');
});

/* 开场页三个参数（题数 / 时长 / 模块）里，模块那格必须按「当前在第几个模块」显示。
   固定写死 2 Modules 时，模块一已到期、刷新回开始页的人看不出自己已经在模块二，
   点 Start 才发现（11-24 修过一次，渲染迁到 facts 行时又丢了）。 */
test('模考开场页：模块参数按当前模块显示，不再固定写死模块总数', () => {
  const js = read('exam.js');
  assert.ok(!/'\s*\+\s*(?:\(2\)|2)\s*\+\s*'<\/b>Modules<\/span>'/.test(js),
    '模块格不能固定写死 2 Modules');
  assert.ok(/Number\(S\.module\)\s*===\s*2/.test(js), '模块格要按 S.module 取 1 / 2');
  assert.ok(/of 2/.test(js), '文案要能读出「第几个模块，共 2 模块」');
});

test('刷新重进时开始按钮写「继续这卷」，不冒充开新卷', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');
  assert.match(js, /resumeStage\s*\?\s*T\('继续这卷'/, '重进态的按钮文案没改');
  assert.match(js, /T\('开始单元抽查', 'Start unit quiz'\)/, '开始按钮要和标题「开始单元抽查」同词');
  assert.doesNotMatch(js, /开始抽测/, '开始按钮又退回「开始抽测」');
});

test('加载骨架的品牌 h1 在应用接管后必须让位，不能盖住顶栏', () => {
  const html = read('exam.html');
  const js = read('exam.js');
  assert.match(html, /body\.exam-page\.app-ready #tdLoadingHeader\{display:none!important\}/,
    'app-ready 后必须隐藏 #tdLoadingHeader，否则固定定位的标题层会压住导航点击热区');
  assert.match(js, /function showStage\(name\) \{[\s\S]*?classList\.add\('app-ready'\)/,
    'showStage 必须标记 app-ready');
  /* 同一处加载态的两个可见性回归：浅色按钮白底白字、窄屏法务入口只剩一个分隔点。 */
  assert.match(html, /#btnStart::after\{[^}]*color:#12233f/,
    '准备态伪元素必须用固定深色；暗色主题会把 --blue-strong 翻成近白色，压在浅蓝按钮上看不见');
  assert.doesNotMatch(html, /#btnStart::after\{[^}]*color:#fff/,
    '准备态伪元素又写回白色了，浅色按钮会看不见');
  const css = read('styles.css');
  assert.doesNotMatch(html, /\.mock-legal-links\{display:inline-flex/,
    '法务基础样式又写回 exam.html 页内 <style>：它会排在 styles.css 之后，把窄屏 display:flex 覆盖掉');
  assert.match(css, /\.mock-legal-links\{display:inline-flex;flex-wrap:wrap;column-gap:/,
    '法务链接要用可换行的间距排版，不能靠文字里的「·」');
  const base = css.indexOf('.mock-legal-links{display:inline-flex');
  const narrow = css.indexOf('.mock-legal-links{display:flex');
  assert.ok(base >= 0 && narrow > base,
    '≤480 的 display:flex 必须排在基础 inline-flex 之后，否则 320 宽五个 44px 命中区挤成一行');
  assert.doesNotMatch(html, /Feedback<\/a> · /, '法务链接之间不要再塞文字分隔点');
});

test('离线首开题库未缓存时：开场页给可见说明，不永久停在“正在准备”', () => {
  const html = read('exam.html');
  const css = read('styles.css');
  const js = read('exam.js');
  assert.match(html, /id="stage-directions"[^>]*>[\s\S]{0,40}?<div class="exam-directions">/,
    '说明阶段保留 .exam-directions 内容层');
  assert.match(html, /<main class="stage" id="stage-directions"/, '说明阶段必须是顶层 main 地标');
  assert.ok(html.includes('bank-load-failed'), '静态页必须有离线 5 秒兜底');
  assert.match(html, /navigator\.onLine\s*!==\s*false/, '兜底只在离线时触发，不能误伤慢网');
  assert.match(css, /body\.exam-page\.bank-load-failed[\s\S]*?离线资源尚未缓存完整/,
    '兜底态必须把“正在准备…”换成可执行说明');
  assert.match(js, /document\.body\.classList\.add\('bank-load-failed'\)/,
    'exam.js 已加载但题库缺失时也要命中同一条兜底');
  assert.match(js, /TD_BANK\.questions && window\.TD_BANK\.questions\.length/,
    '兜底要按真实题目数判断，不能把只有目录的题库当成已就绪');
  assert.match(js, /MODE === 'quiz' &&[\s\S]{0,260}?TD_BANK\.questions/,
    '空题库必须在 Start 前拦住，不能把用户带进空卷');
  assert.match(js, /navigator\.onLine === false\) document\.body\.classList\.add\('bank-load-failed'\)/,
    '离线空题库要落到可见说明，而不是只弹一条会消失的 toast');
  assert.match(css, /body\.exam-page\.bank-load-failed:not\(\.is-mock\) #introStartCard>\*/,
    '目录已到但题目没到时也要藏掉开始按钮，只留说明');
});

