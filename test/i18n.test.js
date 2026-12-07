// 中英切换的基本契约：字典能翻、数字句能按模式翻、偏好能存取，
// 并且五个页面都在 theme.js 之后加载 i18n.js。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const i18n = require(path.join(ROOT, 'i18n.js'));

test('核心界面词都有英文：导航、按钮、设置、模考', () => {
  const must = {
    '真题练习': 'Practice',
    '单元抽查': 'Unit Quiz',
    '错题回顾': 'Wrong Answers',
    '模考': 'Mock Test',
    '设置': 'Settings',
    '上一题': 'Previous',
    '下一题': 'Next',
    '检查作答': 'Check your work',
    '已标记': 'Marked',
    '未作答': 'Unanswered',
    '交卷': 'Submit',
    '图片识别导入': 'Import from image',
    '用文字导入': 'Import from text',
    '在题库里找': 'Find in the bank',
    '重试失败项': 'Retry failed items',
    '登录 WorkBuddy': 'Sign in with WorkBuddy',
    '原始分': 'Raw score',
    '自适应路径': 'Adaptive path',
    '暂无补强建议。': 'No focused review suggestions yet.',
    '错题记录只增不改：导入仅追加记录，不修改、不删除任何已有错题与作答。': 'Wrong answers only grow: imports only append records; nothing you already answered is modified or deleted.',
    '前往': 'Go',
    '敲几个词或数字，比如 4x 或 slope': 'Search keywords, e.g. 4x',
    '查看本题': 'View question',
    '继续练习本板块': 'Continue this section',
    '返回板块列表': 'Back to sections',
    '语言': 'Language',
    '主题': 'Theme',
    '账户': 'Account',
    '外观': 'Appearance',
    '错题数': 'Wrong answers',
    '正确率': 'Accuracy',
    '意见': 'Feedback',
    '意见箱': 'Feedback',
  };
  for (const zh of Object.keys(must)) assert.strictEqual(i18n.t(zh), must[zh], zh);
});


test('小节名 / 单元名 / 状态词在整句里也能翻（词块替换）', () => {
  assert.strictEqual(i18n.t('1.1 线性方程与函数图像'), '1.1 Linear Equations and Graphs');
  assert.strictEqual(i18n.t('Unit 1 · 代数核心'), 'Unit 1 · Heart of Algebra');
  assert.strictEqual(i18n.t('单元 1 · 代数核心'), 'Unit 1 · Heart of Algebra');
  assert.strictEqual(i18n.t('单元 4 · 几何与三角'), 'Unit 4 · Geometry & Trigonometry');
  assert.strictEqual(i18n.t('Unit 2 · 专项练习'), 'Unit 2 · Targeted Practice');
  assert.strictEqual(i18n.t('Topic 20 · 模型与散点图'), 'Topic 20 · Models and Scatterplots');
  assert.strictEqual(i18n.t('未开始'), 'Not started');
  assert.strictEqual(i18n.t('进行中'), 'In progress');
  assert.strictEqual(i18n.t('继续上次练习 · 2.7.T20 Topic 20 · 模型与散点图 第 3 题'),
    'Resume · 2.7.T20 Topic 20 · Models and Scatterplots Question 3');
  // 认不出来的中文保持原样，不乱翻
  assert.strictEqual(i18n.t('期末复习'), '期末复习');
  // 纯英文/数学串不经过词块替换
  assert.strictEqual(i18n.t('What is the value of x?'), 'What is the value of x?');
});

test('带数字的句子按模式翻，不依赖每个调用点改代码', () => {
  assert.strictEqual(i18n.t('第 3 题'), 'Question 3');
  assert.strictEqual(i18n.t('还有 5 题未作答，交卷后按错误计入成绩。'),
    '5 unanswered; they count as wrong after you submit.');
  assert.strictEqual(i18n.t('剩余 5 分钟。'), '5 minutes left.');
  assert.strictEqual(i18n.t('答对 18 题'), '18 correct');
  assert.strictEqual(i18n.t('5 道'), '5 questions');
});

test('翻不出来的中文原样返回，不会把英文再翻一遍', () => {
  const unknown = '某个还没录进字典的句子';
  assert.strictEqual(i18n.t(unknown), unknown);
  assert.strictEqual(i18n.t('Settings'), 'Settings');
});

test('语言偏好存 tdsat_lang，默认中文', () => {
  const store = {};
  global.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  assert.strictEqual(i18n.get(), 'zh');
  assert.strictEqual(i18n.set('en'), 'en');
  assert.strictEqual(store.tdsat_lang, 'en');
  assert.strictEqual(i18n.get(), 'en');
  assert.strictEqual(i18n.set('zh'), 'zh');
  assert.strictEqual(i18n.get(), 'zh');
  delete global.localStorage;
});

test('五个页面都在 theme.js 之后加载 i18n.js', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const theme = html.indexOf('theme.js?v=');
    const i18nAt = html.indexOf('i18n.js?v=');
    assert.ok(theme >= 0, `${f} 缺 theme.js`);
    assert.ok(i18nAt > theme, `${f} 的 i18n.js 应在 theme.js 之后`);
  }
});

test('设置里有「语言」页签，并接到 TDI18n.set', () => {
  const src = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.match(src, /\['language', '语言'\]/);
  assert.match(src, /TDI18n\.set/);
  assert.match(src, /function renderLanguageTab/);
});

test('i18n 支持「只这一页强制英文」，且不写用户偏好', () => {
  const src = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8');
  assert.match(src, /function force\(lang\)/, '缺 force');
  assert.match(src, /force: force/, 'force 没导出');
  const seg = src.slice(src.indexOf('function force(lang)'), src.indexOf('var api ='));
  assert.ok(seg.indexOf('localStorage.setItem') < 0, 'force 不能写 localStorage，否则会把全站语言改掉');
  assert.match(seg, /ensureDict\(/, 'force 英文时必须等 i18n-en.js 整本词典到位，不能先拿词块表硬拼');
});

test('模考页不再强制整站英文，设置入口跟随用户语言', () => {
  const acct = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  const seg = acct.slice(acct.indexOf('function boot()'), acct.indexOf('function boot()') + 700);
  assert.ok(!/TDI18n\.force\('en'\)/.test(seg), 'boot 里还在强制模考整站英文');
  assert.match(acct, /TDI18n\.get\(\) === 'en'/, '设置按钮文字没跟界面语言');
});

test('「关于」页不印题库题量，且整句按语言出', () => {
  const acct = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  const seg = acct.slice(acct.indexOf('function renderAboutTab'), acct.indexOf('function renderBody'));
  assert.ok(seg.indexOf('题库') < 0, '关于页又出现了题库题量');
  assert.match(seg, /langEn\(\)/, '关于页没按语言分支');
  /* 做题页是整屏，站点页脚不出现；设置「关于」必须自己给法务入口。 */
  assert.match(seg, /privacy\.html/, '关于页缺少隐私说明入口');
  assert.match(seg, /terms\.html/, '关于页缺少使用条款入口');
  assert.match(seg, /licenses\.html/, '关于页缺少开源许可入口');
  assert.match(acct, /\.td-acct-legallinks\{display:flex/, '关于页法务链接没有样式');
});


test('英文模式下没设昵称时显示 Student，不是中文「同学」', () => {
  const acc = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.ok(/function defaultNick\(\)/.test(acc), '缺 defaultNick');
  const seg = acc.slice(acc.indexOf('function defaultNick'));
  assert.ok(/TDI18n\.get\(\) === 'en'/.test(seg.slice(0, 300)), '没按界面语言切换默认昵称');
  assert.ok(seg.slice(0, 300).indexOf("return 'Student'") >= 0, '英文默认昵称还不是 Student');
  assert.ok(/n === DEFAULT_NICK/.test(acc) && /return defaultNick\(\)/.test(acc), 'displayName 没把默认「同学」当归未设');
});

test('「第 N / M 题」这类拼接计数在英文模式下要翻（讲义题号/页脚/结果分数）', () => {
  const i18n = require(path.join(ROOT, 'i18n.js'));
  /* 这三处都不是整句字典能覆盖的，靠 PATS 模式翻；漏掉就整条留在中文。 */
  assert.strictEqual(i18n.t('第 1 / 9 题'), 'Question 1 of 9');
  assert.strictEqual(i18n.t('第 3 / 5 空'), 'Blank 3 of 5');
  assert.strictEqual(i18n.t('答对 3 / 5 题'), '3 of 5 correct');
  assert.strictEqual(i18n.t('5 / 9 题答对'), '5 of 9 correct');
  assert.strictEqual(i18n.t('答对 3 / 5 题 · 正确率 60%'), '3 of 5 correct · 60% accuracy');
  /* 讲义面包屑是一整串，' › ' 不参与 ' · ' 拆分，也要单独覆盖 */
  assert.strictEqual(i18n.t('讲义复习 › 单元 1'), 'Lecture Review › Unit 1');
  assert.strictEqual(i18n.t('代数 · 单元 1'), 'Algebra · Unit 1');
  assert.strictEqual(i18n.t('讲义复习 › U1'), 'Lecture Review › Unit 1');
  /* 旧的单题号仍走原来的规则，不能被新规则抢走 */
  assert.strictEqual(i18n.t('第 1 题'), 'Question 1');
  assert.strictEqual(i18n.t('第 3 空'), 'Blank 3');
});

test('英文模式下错题页错因标题与「继续这卷」不能留中文', () => {
  const i18n = require(path.join(ROOT, 'i18n.js'));
  /* .cause-box 首行是「错因 · topic」拼装串，靠 ' · ' 拆分 + 字典翻转 */
  assert.strictEqual(i18n.t('数值判断错误 · 1.1 Linear Equations and Graphs'),
    'Value error · 1.1 Linear Equations and Graphs');
  assert.strictEqual(i18n.t('概念判断错误 · 2.3 Quadratic Functions'),
    'Concept error · 2.3 Quadratic Functions');
  assert.strictEqual(i18n.t('计算或公式应用错误 · 1.2 Solving Linear Equations'),
    'Calculation or formula error · 1.2 Solving Linear Equations');
  /* 题库知识点名是中文时（1.1 x 截距（填空）），错因标题和薄弱点也不能留中文 */
  assert.strictEqual(i18n.t('计算或公式应用错误 · 1.1 x 截距（填空）'),
    'Calculation or formula error · 1.1 x-intercept (fill-in)');
  assert.strictEqual(i18n.t('薄弱点：1.1 x 截距（填空）'),
    'Weak spot: 1.1 x-intercept (fill-in)');
  assert.strictEqual(i18n.t('方程形式判断错误 · 2.1 Exponents'),
    'Equation form error · 2.1 Exponents');
  /* 不带 topic 的固定标题走整串字典 */
  assert.strictEqual(i18n.t('符号判断错误'), 'Sign error');
  assert.strictEqual(i18n.t('未作答 · 时间分配'), 'Unanswered · time management');
  assert.strictEqual(i18n.t('倍数 / 单位换算错误'), 'Multiple / unit conversion error');
  /* 记录页「继续这卷」按钮 */
  assert.strictEqual(i18n.t('继续这卷'), 'Continue this test');
});

test('语言切换后草稿板与保存状态不残留中文', () => {
  const i18n = require(path.join(ROOT, 'i18n.js'));
  assert.strictEqual(i18n.t('橡皮（擦除笔迹）'), 'Eraser');
  assert.strictEqual(i18n.t('请用电子笔写；手指和鼠标只用来点按钮、翻页'),
    'Use the stylus to write; finger and mouse only click buttons');
  assert.strictEqual(i18n.t('草稿未能保存：本地存储空间不足'),
    'Could not save scratch work: this device is out of storage');
  assert.strictEqual(i18n.t('草稿纸加载失败，检查网络后重试'),
    'Scratch pad could not load — check your connection and try again');
  const pad = fs.readFileSync(path.join(ROOT, 'scratch-pad.js'), 'utf8');
  assert.match(pad, /TDI18n\.get\(\) === 'en'/, '草稿模块把首次语言焊死了，切换后新提示仍会出中文');
  const drill = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  assert.match(drill, /addEventListener\('td-lang-change',[\s\S]{0,180}paintSaveState/,
    '语言切换后保存状态没有重画，会一直停在旧语言');
});

test('题号盘英文 aria-label 不能夹中文状态', () => {
  const drill = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  assert.match(drill, /function renderNavigator\(\) \{\s*var st = stateFor\(section, false\);\s*var en = EN_LANG\(\);/,
    'en 必须在生成题号网格前赋值，否则英文界面仍拼出“未答”');
  assert.match(drill, /Question ' \+ \(n \+ 1\) \+ ', ' \+ \(answered \? 'answered' : 'unanswered'\)/);
  assert.doesNotMatch(drill, /Question ' \+ \(n \+ 1\) \+ ', ' \+ \(answered \? '已答'/,
    '英文状态词不能落回中文');
});
