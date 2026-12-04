/* 全站导航回归（2026-12-04 重构后）
   ------------------------------------------------------------------
   重构前有三套导航：app-core 的 nav() 渲染进 #appnav、exam.html 里手写的
   <header class="appbar">、其余页面靠 216px 宽的 .site-rail 左侧栏。结果是
   同一批链接在一屏出现两遍、换页导航跳位、宽度三种、高亮逻辑两套。

   现在只有一套：site-nav.js 渲染进 #appnav。这套测试就是防止它长回去——
   任何页面都不许再手写导航，也不许再把 .site-rail 请回来。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PAGES = ['drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html'];
const ITEMS = [
  ['drill.html', '真题练习'],
  ['jiangyi.html', '讲义复习'],
  ['exam.html?mode=quiz&unit=1', '单元抽查'],
  ['wrong.html', '错题回顾'],
  ['exam.html?mode=mock', '模考'],
  ['history.html', '模考记录']
];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('空首页已删：站点根只剩一跳，所有访问（含 OAuth 回调）直接进真题练习', () => {
  const s = read('index.html');
  assert.ok(s.includes("location.replace('drill.html' + location.search + location.hash)"),
    '根地址必须无条件跳到 drill.html，并把查询串/hash 带过去');
  assert.ok(!s.includes('home-hero'), '空首页 hero 文案已删除');
  assert.ok(s.includes('href="drill.html"'), '无脚本时也要能手动进真题练习');
});

test('每个数据页只挂一个导航容器：<div id="appnav"> + site-nav.js', () => {
  PAGES.forEach(f => {
    const s = read(f);
    const hosts = s.match(/id="appnav"/g) || [];
    assert.equal(hosts.length, 1, f + ' 必须且只能有一个 #appnav');
    assert.ok(/<script defer src="site-nav\.js\?v=/.test(s), f + ' 未加载 site-nav.js，导航不会出现');
  });
});

test('侧栏已根除：任何页面都不许再有 .site-rail / 手写 appbar', () => {
  PAGES.forEach(f => {
    const s = read(f);
    assert.ok(!s.includes('site-rail'), f + ' 仍在用旧侧栏');
    const headers = (s.match(/<header class="appbar"/g) || []).length;
    assert.equal(headers, 0, f + ' 又手写了一条 appbar，导航必须来自 site-nav.js');
  });
});

test('样式表里不留侧栏规则（否则下一步就会有人把 HTML 也加回去）', () => {
  ['app.css', 'bluebook.css', 'glass.css', 'site-chrome.css'].forEach(f => {
    const css = read(f);
    assert.ok(!/\.site-rail\s*[{,>]/.test(css), f + ' 还留着 .site-rail 选择器');
    assert.ok(!/rail-collapsed/.test(css), f + ' 还留着侧栏折叠态样式');
  });
});

test('导航项是唯一清单：六个入口、固定顺序、全站同一份', () => {
  const nav = read('site-nav.js');
  let at = -1;
  ITEMS.forEach(([href, label]) => {
    const i = nav.indexOf("href: '" + href + "'");
    assert.ok(i > at, 'site-nav.js 缺少或顺序不对：' + label);
    at = i;
    assert.ok(nav.includes("label: '" + label + "'"), 'site-nav.js 缺少文案：' + label);
  });
  const core = read('app-core.js');
  assert.ok(!/href: 'wrong\.html'/.test(core), 'app-core 又在自己拼导航项了，应转调 TD_NAV');
  assert.ok(core.includes('window.TD_NAV'), 'app-core 的 nav() 没有转调 site-nav');
});

test('导航输出属性合法：class 引号闭合、aria-current 是属性、高亮只一项', () => {
  const sandbox = {
    console,
    localStorage: { getItem: () => null, setItem() {} },
    location: { pathname: '/drill.html', search: '' },
    document: {
      documentElement: { getAttribute: () => 'zh-CN' },
      getElementById: () => null
    },
    window: {},
    URLSearchParams
  };
  sandbox.window = sandbox;
  const vm = require('vm');
  vm.createContext(sandbox);
  vm.runInContext(read('site-nav.js'), sandbox);
  const host = { innerHTML: '' };
  sandbox.document.getElementById = () => host;
  sandbox.window.TD_NAV.render('drill');
  assert.match(host.innerHTML, /class="on" aria-current="page"/, '高亮没有同时给出 class 与 aria-current');
  assert.equal((host.innerHTML.match(/aria-current="page"/g) || []).length, 1, '同时高亮了多项');
  assert.ok(!/class="on>/.test(host.innerHTML), 'class 属性引号没闭合');
});

test('答题/考试进行中收起全站导航，开场页不收起', () => {
  const css = read('site-chrome.css');
  assert.match(css, /body:has\(#questionView:not\(\[hidden\]\)\) \.appbar/, '做题中应隐藏顶栏');
  assert.match(css, /#stage-answer\.active/, '考试态判定要用 .active；exam 的 stage 没有 hidden 属性');
  assert.ok(!/stage-answer:not\(\[hidden\]\)[^{]*\.appbar\s*\{/.test(css), '又用 [hidden] 判考试态了');
});

test('验收脚本 tools/verify_nav.mjs 覆盖五页并断言站点根跳转', () => {
  const src = read('tools/verify_nav.mjs');
  PAGES.forEach(p => assert.ok(src.includes(p), 'verify_nav 未覆盖 ' + p));
  assert.ok(src.includes('nav/root·跳转'), 'verify_nav 未断言站点根跳转');
});

test('云账号模块在全站所有数据页装载（记录页漏装会导致跨设备看不到记录）', () => {
  PAGES.forEach(f => {
    const s = read(f);
    ['cloud-config.js', 'supa-cloud.js', 'cloud-account.js'].forEach(m => {
      assert.ok(s.includes(m), f + ' 未加载 ' + m + '：登录/档案合并不会启动');
    });
  });
});
