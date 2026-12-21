/* TD SAT Math · 全站唯一导航（左侧可收起栏）
 *
 * 2026-12-05：顶部横条在宽屏上太散（六项摊在 1200px 中间，视线要来回跳），
 * 改成左侧竖栏——和豆包桌面端一样，能收起成图标条，状态记在 localStorage。
 * 窄屏（<900px）自动退回原来的顶部横条，手机上不多占一列。
 *
 * 只保留一份实现：本文件按当前文件名 + ?mode 算高亮，渲染进 #appnav。
 * 任何页面只要有 <div id="appnav"></div> 加这一行脚本，就得到同一条导航。
 */
(function () {
  'use strict';

  /* short 只在 ≤520 的顶部横条里用：五个中文四字标签在一行放不下。 */
  var ITEMS = [
    { id: 'drill', label: '题目练习', short: '题目', href: 'drill.html', group: '练习' },
    { id: 'quiz', label: '单元抽查', short: '抽查', href: 'exam.html?mode=quiz&unit=1', group: '练习' },
    { id: 'wrong', label: '错题回顾', short: '错题', href: 'wrong.html', group: '练习' },
    { id: 'mock', label: '模考', short: '模考', href: 'exam.html?mode=mock', group: '测试' },
    { id: 'history', label: '记录', short: '记录', href: 'history.html', group: '测试' }
  ];
  /* 语言判定优先认 i18n 的强制语言（官方模考本页强制英文），其次本地偏好 / <html lang>。 */
  function isEn() {
    var w = typeof window !== 'undefined' ? window : globalThis;
    try {
      var i = w.TDI18n;
      if (i && typeof i.get === 'function') return i.get() === 'en';
    } catch (e) { }
    try {
      var ls = w.localStorage && w.localStorage.getItem('tdsat_lang');
      if (ls) return String(ls).toLowerCase().indexOf('en') === 0;
    } catch (e) { }
    try {
      return /^en/.test(String(w.document.documentElement.getAttribute('lang') || '').toLowerCase());
    } catch (e) { return false; }
  }
  function T(zh, en) { return isEn() ? en : zh; }

  /* 侧栏图标：全部内联 SVG，细线描边，收起时只留它。 */
  var ICON = {
    /* 统一 Lucide 线稿：24 网格、细描边，收起时也认得出来。 */
    drill: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>',
    quiz: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    wrong: '<path d="M5 21V4"/><path d="M5 4h13l-2.2 3.6L18 11H5z"/>',
    mock: '<path d="M10 2h4"/><path d="M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>'
  };


  /* 真实页面 id。aria-current 只能用这个；jiangyi 不是 drill 页。 */
  function pageId() {
    var file = String(location.pathname).split('/').pop() || 'drill.html';
    var mode = new URLSearchParams(location.search).get('mode') || '';
    if (/^exam\.html?$/.test(file)) return mode === 'quiz' ? 'quiz' : 'mock';
    var map = { 'drill.html': 'drill', 'jiangyi.html': 'jiangyi', 'wrong.html': 'wrong', 'history.html': 'history' };
    return map[file] || '';
  }

  /* 视觉高亮项。讲义复习是 drill landing 的第三 tab，父级仍显示「真题练习」。 */
  function current() {
    var id = pageId();
    return id === 'jiangyi' ? 'drill' : id;
  }

  function paint(host, active) {
    var actualPage = pageId();
    host.classList.add('appbar', 'side-rail');
    host.setAttribute('role', 'banner');
    host.innerHTML = '<div class="appbar-inner">' +
      '<div class="side-rail-head">' +
        '<a class="brand" href="drill.html"><img class="brand-mark" src="icons/brand-sigma-64.png" width="20" height="20" alt="" aria-hidden="true" decoding="async"><b aria-hidden="true">SAT Math</b><span class="td-sr-only">SAT Math</span></a>' +
        '<button class="side-rail-toggle" type="button" aria-label="' + T('收起侧栏', 'Collapse sidebar') + '">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" ' +
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>' +
        '</button>' +
      '</div>' +
      '<nav class="rail-nav" aria-label="' + T('主要功能', 'Main') + '">' +
      ITEMS.map(function (n, i) {
        var on = n.id === active;
        var isPage = on && n.id === actualPage;
        var head = (i === 0 || ITEMS[i - 1].group !== n.group)
          ? '<div class="rail-group" aria-hidden="true">' + T(n.group, n.group === '练习' ? 'Practice' : 'Tests') + '</div>' : '';
        var full = T(n.label, ({ drill: 'Practice', quiz: 'Unit Quiz', wrong: 'Mistakes', mock: 'Practice Test', history: 'History' })[n.id]);
        var brief = T(n.short, ({ drill: 'Drill', quiz: 'Quiz', wrong: 'Mistakes', mock: 'Test', history: 'History' })[n.id]);
        /* WCAG 2.5.3：可见标签必须出现在可访问名里。手机上只显示 brief，
           而 aria-label 原来只给 full，读屏会念出与屏幕不同的名字。
           full 已包含 brief 的中文不用拼；英文缩写不同才补上。 */
        var aria = full.indexOf(brief) >= 0 ? full : brief + ' — ' + full;
        /* title 只在收起成图标条时才给：展开态本来就看得到全称，再挂 title
           会在 macOS 上弹出一颗白底原生提示，压在导航字上，像两行字叠着。
           展开/收起由下面的 apply() 逐个补/撤 title。 */
        return head + '<a href="' + n.href + '"' + (on ? ' class="on"' + (isPage ? ' aria-current="page"' : '') : '') + ' aria-label="' + aria + '">' +
          '<span class="nav-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
          'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (ICON[n.id] || '') + '</svg></span>' +
          /* 短标签纯视觉，读屏会念成「单元抽查抽查」，隐藏。 */
          '<span class="nav-full">' + full + '</span><span class="nav-short" aria-hidden="true">' + brief + '</span></a>';
      }).join('') +
      '</nav>' +
      '<div class="appbar-actions" id="appbarActions">' +
      /* 顶栏保留一个常驻的小意见箱入口：不是浮层，不压题目；没有加载
         feedback-box.js 的静态页会退化成 GitHub Issues 链接。 */
      '<a class="appbar-fb" href="https://github.com/TimNotCook/SAT-Math/issues" target="_blank" rel="noopener noreferrer" data-td-feedback-open="1" aria-label="' + T('意见箱', 'Feedback') + '" title="' + T('意见箱', 'Feedback') + '">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>' +
        '</svg><span class="td-sr-only">' + T('意见箱', 'Feedback') + '</span></a>' +
      '<a class="appbar-exit" id="btnAppExit" href="drill.html" hidden title="' + T('退出本模块，返回上一个页面', 'Leave this module') + '">' + T('退出', 'Exit') + '</a>' +
      '</div></div>';

    /* 收起状态：默认展开，用户点过就记住。窄屏不参与。 */
    var COLLAPSE_KEY = 'tdsat_rail_collapsed';
    function apply(collapsed) {
      document.body.classList.toggle('rail-collapsed', !!collapsed);
      /* 图标条没有文字，靠 title 提示全称；展开态撤掉，别让原生 tooltip 盖住标签。 */
      Array.prototype.forEach.call(host.querySelectorAll('.rail-nav a'), function (a) {
        var f = a.querySelector('.nav-full');
        a.title = collapsed && f ? f.textContent : '';
      });
      var btn = host.querySelector('.side-rail-toggle');
      if (btn) {
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.setAttribute('aria-label', collapsed ? T('展开侧栏', 'Expand sidebar') : T('收起侧栏', 'Collapse sidebar'));
        btn.title = btn.getAttribute('aria-label');
      }
    }
    var saved = false;
    try { saved = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { }
    document.body.classList.add('has-rail');
    apply(saved);

    var toggle = host.querySelector('.side-rail-toggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = !document.body.classList.contains('rail-collapsed');
        apply(next);
        try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch (e) { }
      });
    }
  }

  function render(forced) {
    var host = document.getElementById('appnav');
    if (!host) return false;
    /* 幂等：exam 页有 3 处会调 render，每次整条重建既白烧又让导航高度抖一下。 */
    var want = forced || current();
    if (!forced && host.dataset.navFor === want && host.childElementCount) return true;
    paint(host, want);
    host.dataset.navFor = want;
    return true;
  }

  window.TD_NAV = { render: render, items: ITEMS, current: current };
  render();
  /* 语言切换只翻文本节点，翻不到 aria-hidden 的手机短标签；导航因此会
     变成「Practice / 抽查」这种半中半英。重画整条导航，让 T() 按新语言
     重新生成 full/short 和可访问名。 */
  try {
    window.addEventListener('td-lang-change', function () { render(true); });
  } catch (e) { }
})();
