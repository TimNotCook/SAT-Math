/* 全站导航回归：五项（题目练习 / 单元抽查 / 错题回顾 / 模考 / 模考记录）
   必须在讲义页、练习页、错题页、抽查页都能点到，且侧栏与顶部导航同字面、同顺序。
   讲义复习不再有独立导航入口（并入题目练习 landing 第三 tab），jiangyi.html 仍可达。
   首页已删，品牌与入口一律直指 drill，不许再拿 index.html 当落地页。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FIVE = ['drill.html', 'exam.html?mode=quiz&unit=1', 'wrong.html', 'exam.html?mode=mock', 'history.html'];
const LABELS = ['题目练习', '单元抽查', '错题回顾', '模考', '模考记录'];
/* 讲义复习没有独立入口：它是 drill 的第三 tab，导航只留五项。 */
const SIX = ['drill.html', 'exam.html?mode=quiz&unit=1', 'wrong.html', 'exam.html?mode=mock', 'history.html'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('空首页已删：站点根只剩一跳，所有访问（含 OAuth 回调）直接进题目练习', () => {
  const s = read('index.html');
  assert.ok(s.includes("location.replace('drill.html' + location.search + location.hash)"),
    '根地址必须无条件跳到 drill.html，并把查询串/hash 带过去');
  assert.match(s, /DOMContentLoaded[\s\S]*?setTimeout\(function \(\) \{[\s\S]*?location\.replace[\s\S]*?\}, 30\)/,
    '根地址要等 body 的加载态先画出来再跳转');
  assert.ok(!s.includes('home-hero'), '空首页 hero 文案已删除');
  assert.ok(s.includes('href="drill.html"'), '无脚本时也要能手动进题目练习');
  /* 2026-12-05：根页只是跳转壳。跳转前渲染不到业务 UI，别再白下 363KB
     styles.css 和 feedback/site-chrome/boot-skeleton；这些由 drill.html 负责。 */
  assert.ok(!s.includes('styles.css?v='), '根页又挂了 styles.css，首屏会白下几百 KB');
  assert.ok(!s.includes('feedback-box.js'), '根页又加载了意见箱脚本');
  assert.ok(!s.includes('site-chrome.js'), '根页又加载了站点页脚脚本');
  assert.match(s, /<main class="td-enter" role="status" aria-live="polite">/, '根页缺少加载态容器');
  assert.match(s, /class="td-enter-bar"/, '根页缺少加载进度条');
});

test('五个内容页都挂同一份顶部导航：site-nav.js 注入 #appnav，页面里不再有第二套侧栏', () => {
  /* 2026-12-04：左侧 216px 的 .site-rail 删除，全站只保留顶部一条导航。
     判据是「容器 + 唯一脚本」，不是页面里写死几个 <a>——写死就是第二份真相。 */
  ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'].forEach(f => {
    const s = read(f);
    assert.ok(s.includes('id="appnav"'), f + ' 缺 #appnav 容器，导航不会出现');
    assert.ok(s.includes('site-nav.js'), f + ' 未加载 site-nav.js');
    assert.ok(!s.includes('site-rail'), f + ' 仍在用左栏 site-rail（同一批链接会出现两遍）');
  });
});

test('app-core 不再自己拼导航：TD_APP.nav 只转发给 site-nav.js', () => {
  const core = read('app-core.js');
  assert.ok(!/innerHTML = '<header class="appbar">/.test(core), 'app-core 里又有第二份导航 innerHTML');
  assert.match(core, /window\.TD_NAV\.render\(active\)/, 'TD_APP.nav 必须转发给 TD_NAV.render');
  /* 真跑一遍：空 DOM 下调 nav() 不能抛错（各页在题库未就绪时也会调）。 */
  const store = {};
  const sandbox = {
    console,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: { getElementById: () => null, body: { classList: { add() {}, remove() {} } }, addEventListener() {} },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js'].forEach(f =>
    vm.runInContext(read(f), sandbox));
  assert.doesNotThrow(() => sandbox.window.TD_APP.nav('drill'));
});

test('五项导航的 href 只在 site-nav.js 里出现一次（唯一真相）', () => {
  const nav = read('site-nav.js');
  SIX.forEach(href => assert.ok(nav.includes("href: '" + href + "'"), 'site-nav 缺少 ' + href));
  const core = read('app-core.js');
  SIX.forEach(href => assert.ok(!core.includes("href: '" + href + "'"), 'app-core 仍有第二份入口 ' + href));
  ['drill.html', 'wrong.html'].forEach(f => {
    assert.ok(read(f).includes('site-nav.js'), f + ' 未加载 site-nav.js（导航不会出现）');
  });
  /* exam.html 不再自己画一条 appbar：页内硬编码只会造出第二条顶栏。 */
  const exam = read('exam.html');
  assert.ok(!exam.includes('<header class="appbar">'), 'exam.html 不该再手写 appbar');
  assert.ok(exam.includes('id="appnav"'), 'exam.html 必须有 #appnav 容器');
});

test('导航唯一真相是 site-nav.js：五项同字面同顺序，品牌直指 drill.html', () => {
  const nav = read('site-nav.js');
  const ITEMS = [
    ['题目练习', 'drill.html'],
    ['单元抽查', 'exam.html?mode=quiz&unit=1'],
    ['错题回顾', 'wrong.html'],
    ['模考', 'exam.html?mode=mock'],
    ['模考记录', 'history.html'],
  ];
  let at = -1;
  ITEMS.forEach(([label, href]) => {
    const i = nav.indexOf("label: '" + label + "'");
    assert.ok(i > at, 'site-nav.js 导航项缺失或顺序不对：' + label);
    at = i;
    assert.ok(nav.includes("href: '" + href + "'"), 'site-nav.js 缺少入口 ' + href);
  });
  assert.ok(nav.includes("class=\"brand\" href=\"drill.html\""), '品牌必须直指 drill.html');
  assert.ok(!nav.includes("label: '错题本'"), '导航仍用旧名「错题本」');
  assert.ok(!nav.includes("label: '错题回顾'") === false, '导航应使用「错题回顾」');
  assert.ok(!nav.includes("href: 'index.html'"), '导航仍拿 index.html 当落地页');
  assert.ok(!nav.includes("href: 'jiangyi.html'"), '讲义复习不许单独占一项导航：它是练习页的第三 tab');
  /* 页面里不许再写死这套链接：两处链接 = 两套高亮 = 换页时导航跳位。 */
  ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'].forEach(f => {
    assert.ok(!read(f).includes('class="rail-back"'), f + ' 仍有 rail-back 残留');
  });
});

test('验收脚本 tools/verify_nav.mjs 存在并覆盖四页', () => {
  const src = read('tools/verify_nav.mjs');
  ['jiangyi.html', 'drill.html', 'wrong.html'].forEach(p => assert.ok(src.includes(p), 'verify_nav 未覆盖 ' + p));
  assert.ok(src.includes('nav/root·跳转'), 'verify_nav 未断言站点根跳转');
  FIVE.forEach(href => assert.ok(src.includes(href), 'verify_nav 未断言 ' + href));
});

test('云账号模块在全站所有数据页装载（记录页漏装会导致跨设备看不到记录）', () => {
  ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'].forEach(f => {
    const s = read(f);
    ['cloud-config.js', 'supa-cloud.js', 'cloud-account.js'].forEach(m => {
      assert.ok(s.includes(m), f + ' 未加载 ' + m + '：登录/档案合并不会启动');
    });
    /* 账号面板约 140KB，不能回到首题关键路径；必须延迟到首题/样式就绪后。 */
    assert.match(s, /data-td-after="idle"[^>]*src="cloud-account\.js/, f + ' 的账号脚本没有延迟标记');
  });
});

test('讲义页顶部父级只做视觉高亮，不把「真题练习」标成 aria-current 页面', () => {
  const host = {
    dataset: {}, childElementCount: 0, _html: '',
    classList: { add() {}, toggle() {} },
    setAttribute() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; this.childElementCount = 1; }
  };
  const sandbox = {
    location: { pathname: '/jiangyi.html', search: '' },
    document: {
      getElementById(id) { return id === 'appnav' ? host : null; },
      documentElement: { getAttribute() { return 'zh-CN'; } },
      body: { classList: { add() {}, toggle() {}, contains() { return false; } } }
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    URLSearchParams,
    navigator: { language: 'zh' },
    console
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('site-nav.js'), sandbox);

  const drillLink = host._html.match(/<a [^>]*href="drill\.html"[^>]*>/g)
    .find(tag => tag.includes('class="on"'));
  assert.ok(drillLink, '讲义页仍应高亮父级「真题练习」');
  assert.ok(!drillLink.includes('aria-current="page"'),
    '讲义页不是 drill 页，父级不能对读屏自称 current page');
  assert.ok(!host._html.includes('aria-current="page"'),
    '讲义页的 current page 只能由页内「讲义复习」tab 承担');
});
