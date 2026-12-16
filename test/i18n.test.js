// 中英切换的行为契约：同一句在 zh ↔ en 之间来回切、
// 带数字/带数据的拼装句靠模式翻、账户「关于」页整句直出。
// 全部走真实模块或真实源码函数，不再比对源码里的字符串。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const i18n = require(path.join(ROOT, 'i18n.js'));
const accountSrc = h.readText(ROOT, 'cloud-account.js');

/* force() 是模块级状态、没有「清空」接口，所以每个要验它的小用例
   都重新 require 一份干净模块，避免污染同文件其它用例。 */
function freshI18n() {
  const mod = path.join(ROOT, 'i18n.js');
  delete require.cache[require.resolve(mod)];
  const fresh = require(mod);
  i18nForceCache.push(fresh);
  return fresh;
}
const i18nForceCache = [];

test('核心界面词都有英文：导航、按钮、设置、模考', () => {
  const must = {
    '题目练习': 'Practice',
    '单元抽查': 'Unit Quiz',
    '错题回顾': 'Wrong Answers',
    '模考': 'Practice Test',
    '设置': 'Settings',
    '上一题': 'Previous',
    '下一题': 'Next',
    '检查作答': 'Check your work',
    '已标记': 'Marked',
    '未作答': 'Unanswered',
    '交卷': 'Submit',
    '图片识别导入': 'Import from image',
    '题目配图': 'Figure for the question',
    '用文字导入': 'Import from text',
    '在题库里找': 'Find in the bank',
    '重试失败项': 'Retry failed items',
    '登录 WorkBuddy': 'Sign in with WorkBuddy',
    '原始分': 'Raw score',
    '自适应路径': 'Adaptive path',
    '暂无补强建议。': 'No focused review suggestions yet.',
    '查看本题': 'View question',
    '继续练习本板块': 'Continue this topic',
    '返回板块列表': 'Back to topics',
    '语言': 'Language',
    '主题': 'Theme',
    '账户': 'Account',
    '外观': 'Appearance',
    '错题数': 'Wrong answers',
    '正确率': 'Accuracy',
    '意见': 'Feedback',
    '意见箱': 'Feedback',
  };
  for (const zh of Object.keys(must)) assert.equal(i18n.t(zh), must[zh], zh);
});

test('小节名 / 单元名 / 状态词在整句里也能翻（词块替换）', () => {
  assert.equal(i18n.t('1.1 线性方程与函数图像'), '1.1 Linear Equations and Graphs');
  assert.equal(i18n.t('Unit 1 · 代数核心'), 'Unit 1 · Heart of Algebra');
  assert.equal(i18n.t('单元 1 · 代数核心'), 'Unit 1 · Heart of Algebra');
  assert.equal(i18n.t('单元 4 · 几何与三角'), 'Unit 4 · Geometry & Trigonometry');
  assert.equal(i18n.t('Unit 2 · 专项练习'), 'Unit 2 · Targeted Practice');
  assert.equal(i18n.t('Topic 20 · 模型与散点图'), 'Topic 20 · Models and Scatterplots');
  assert.equal(i18n.t('未开始'), 'Not started');
  assert.equal(i18n.t('进行中'), 'In progress');
  assert.equal(i18n.t('继续上次练习 · 2.7.T20 Topic 20 · 模型与散点图 第 3 题'),
    'Resume · 2.7.T20 Topic 20 · Models and Scatterplots Question 3');
  // 认不出来的中文保持原样，不乱翻
  assert.equal(i18n.t('期末复习'), '期末复习');
  // 纯英文/数学串不经过词块替换
  assert.equal(i18n.t('What is the value of x?'), 'What is the value of x?');
});

test('带数字的句子按模式翻，不依赖每个调用点改代码', () => {
  assert.equal(i18n.t('第 3 题'), 'Question 3');
  assert.equal(i18n.t('还有 5 题未作答，交卷后按错误计入成绩。'),
    '5 unanswered; they count as wrong after you submit.');
  assert.equal(i18n.t('剩余 5 分钟。'), '5 minutes left.');
  assert.equal(i18n.t('答对 18 题'), '18 correct');
  assert.equal(i18n.t('5 道'), '5 questions');
});

test('翻不出来的中文原样返回，不会把英文再翻一遍', () => {
  const unknown = '某个还没录进字典的句子';
  assert.equal(i18n.t(unknown), unknown);
  assert.equal(i18n.t('Settings'), 'Settings');
  assert.equal(i18n.t(null), null);
  assert.equal(i18n.t(''), '');
  assert.equal(i18n.t('3/4'), '3/4');
});

test('语言偏好存 tdsat_lang，默认中文；force 只影响当前页、不写偏好', () => {
  const store = {};
  const prev = global.localStorage;
  global.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  const local = freshI18n();
  try {
    assert.equal(local.get(), 'zh');
    assert.equal(local.set('en'), 'en');
    assert.equal(store.tdsat_lang, 'en');
    assert.equal(local.get(), 'en');
    assert.equal(local.set('zh'), 'zh');
    assert.equal(local.get(), 'zh');

    /* 模考那种「只这一页强制英文」不能留下偏好，否则整站被改语言 */
    assert.equal(local.force('en'), 'en');
    assert.equal(local.get(), 'en');
    assert.equal(store.tdsat_lang, 'zh', 'force 把用户偏好写坏了');
    assert.equal(local.t('计时尚未开始'), 'Clock not started');
    assert.equal(local.force('zh'), 'zh');
    assert.equal(local.get(), 'zh');
  } finally {
    if (prev === undefined) delete global.localStorage; else global.localStorage = prev;
  }
});

test('「关于」页整句按语言出，且不印题库题量', () => {
  function runAbout(lang) {
    const nodes = [];
    function makeNode(tag, cls, text) {
      const node = {
        tag, cls, text, children: [], style: {}, href: null,
        appendChild(child) { this.children.push(child); return child; },
        setAttribute() {}, addEventListener() {},
      };
      nodes.push(node);
      return node;
    }
    const ui = { body: makeNode('div', 'body', '') };
    const ctx = h.runSource([
      'var window = globalThis;',
      h.balancedBlock(accountSrc, 'function langEn() {'),
      h.balancedBlock(accountSrc, 'function renderAboutTab() {'),
      'globalThis.renderAboutTab = renderAboutTab;',
    ].join('\n'), {
      ui,
      el: makeNode,
      closePanel: () => {},
      setStatus: () => {},
      setTimeout: () => {},
      navigator: {},
      TDI18n: { get: () => lang },
      TD_ERRLOG: null,
      TD_LOAD_APP: null,
    }, 'about-tab.js');
    ctx.renderAboutTab();
    const texts = [];
    const links = [];
    (function walk(node) {
      if (node.text) texts.push(String(node.text));
      if (node.tag === 'a' && node.href) links.push(node.href);
      (node.children || []).forEach(walk);
    })(ui.body);
    return { texts, links, all: texts.join(' | ') };
  }

  const en = runAbout('en');
  assert.doesNotMatch(en.all, /[\u4e00-\u9fff]/, `英文界面还漏中文：${en.all}`);
  assert.match(en.all, /Not affiliated with or endorsed by College Board/);
  assert.doesNotMatch(en.all, /题库/, '关于页还在印题库题量');

  const zh = runAbout('zh');
  assert.match(zh.all, /与 College Board 无隶属关系/);
  assert.ok(zh.texts.includes('隐私说明'));
  /* 做题页整屏无站点页脚，设置「关于」必须自己给法务入口 */
  for (const href of ['about.html', 'privacy.html', 'terms.html', 'licenses.html']) {
    assert.ok(en.links.includes(href) && zh.links.includes(href), `关于页缺少 ${href} 入口`);
  }
});

test('英文模式下没设昵称时显示 Student，不是中文「同学」', () => {
  const block = h.balancedBlock(accountSrc, 'function defaultNick() {');
  const run = (sandbox) => h.runSource([
    h.lineContaining(accountSrc, 'var DEFAULT_NICK ='),
    block,
    'globalThis.defaultNick = defaultNick;',
  ].join('\n'), sandbox, 'default-nick.js').defaultNick();

  assert.equal(run({ window: { TDI18n: { get: () => 'en' } } }), 'Student');
  assert.equal(run({ window: { TDI18n: { get: () => 'zh' } } }), '同学');
  assert.equal(run({ window: {} }), '同学', 'i18n 未加载时应退回中文默认昵称');
});

test('「第 N / M 题」这类拼接计数在英文模式下要翻（讲义题号/页脚/结果分数）', () => {
  /* 这三处都不是整句字典能覆盖的，靠 PATS 模式翻；漏掉就整条留在中文。 */
  assert.equal(i18n.t('第 1 / 9 题'), 'Question 1 of 9');
  assert.equal(i18n.t('第 3 / 5 空'), 'Blank 3 of 5');
  assert.equal(i18n.t('答对 3 / 5 题'), '3 of 5 correct');
  assert.equal(i18n.t('5 / 9 题答对'), '5 of 9 correct');
  assert.equal(i18n.t('答对 3 / 5 题 · 正确率 60%'), '3 of 5 correct · 60% accuracy');
  /* 讲义面包屑是一整串，' › ' 不参与 ' · ' 拆分，也要单独覆盖 */
  assert.equal(i18n.t('讲义复习 › 单元 1'), 'Lecture Review › Unit 1');
  assert.equal(i18n.t('代数 · 单元 1'), 'Algebra · Unit 1');
  assert.equal(i18n.t('讲义复习 › U1'), 'Lecture Review › Unit 1');
  /* 旧的单题号仍走原来的规则，不能被新规则抢走 */
  assert.equal(i18n.t('第 1 题'), 'Question 1');
  assert.equal(i18n.t('第 3 空'), 'Blank 3');
});

test('英文模式下错题页错因标题与「继续这卷」不能留中文', () => {
  /* .cause-box 首行是「错因 · topic」拼装串，靠 ' · ' 拆分 + 字典翻转 */
  assert.equal(i18n.t('数值判断错误 · 1.1 Linear Equations and Graphs'),
    'Value error · 1.1 Linear Equations and Graphs');
  assert.equal(i18n.t('概念判断错误 · 2.3 Quadratic Functions'),
    'Concept error · 2.3 Quadratic Functions');
  assert.equal(i18n.t('计算或公式应用错误 · 1.2 Solving Linear Equations'),
    'Calculation or formula error · 1.2 Solving Linear Equations');
  /* 题库知识点名是中文时（1.1 x 截距（填空）），错因标题和薄弱点也不能留中文 */
  assert.equal(i18n.t('计算或公式应用错误 · 1.1 x 截距（填空）'),
    'Calculation or formula error · 1.1 x-intercept (fill-in)');
  assert.equal(i18n.t('薄弱点：1.1 x 截距（填空）'), 'Weak spot: 1.1 x-intercept (fill-in)');
  assert.equal(i18n.t('方程形式判断错误 · 2.1 Exponents'),
    'Equation form error · 2.1 Exponents');
  /* 不带 topic 的固定标题走整串字典 */
  assert.equal(i18n.t('符号判断错误'), 'Sign error');
  assert.equal(i18n.t('未作答 · 时间分配'), 'Unanswered · time management');
  assert.equal(i18n.t('倍数 / 单位换算错误'), 'Multiple / unit conversion error');
  /* 记录页「继续这卷」按钮 */
  assert.equal(i18n.t('继续这卷'), 'Continue this test');
});

test('语言切换后草稿板文案与双空答案跟着走', () => {
  assert.equal(i18n.t('橡皮（擦除笔迹）'), 'Eraser');
  assert.equal(i18n.t('请用电子笔写；手指和鼠标只用来点按钮、翻页'),
    'Use the stylus to write; finger and mouse only click buttons');
  assert.equal(i18n.t('草稿未能保存：本地存储空间不足'),
    'Could not save scratch work: this device is out of storage');
  assert.equal(i18n.t('草稿纸加载失败，检查网络后重试'),
    'Scratch pad could not load — check your connection and try again');

  /* 双空答案照抄答案页原文：「第一空 250，第二空 123.5」整串查不到字典 */
  const raw = '第一空 250，第二空 123.5';
  i18n.force('en');
  assert.equal(i18n.ans(raw), 'Blank 1 250, Blank 2 123.5');
  i18n.force('zh');
  assert.equal(i18n.ans(raw), raw);
});
