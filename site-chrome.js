/* TD SAT Math · 站点身份层（页脚 + 公告）
 *
 * 为什么单独一个文件：六个页面的结构各写各的，页脚如果逐页手画，早晚出现
 * 「这页有、那页没有」的半成品感；公告也一样，出了事故没有统一下发入口。
 *
 * 做法：只依赖同源资源，跑在所有业务脚本之后，往 body 追加一条细页脚；
 * 公告从 notice.json 读（active=false 就不显示），这样不用改 HTML 就能发通知。
 */
(function () {
  'use strict';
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
  /* 法务/文档页不走 i18n.js（页面本身是 doc-zh / doc-en 双语），
     标题却会固定成中英并排。用页面上的 meta 给英文模式一个干净标题。 */
  function applyTitle() {
    try {
      var m = document.querySelector('meta[name="td-title-en"]');
      if (m && isEn() && m.content) document.title = m.content;
    } catch (e) {}
  }

  function syncDocLang() {
    try {
      var pref = localStorage.getItem('tdsat_lang');
      /* 模考从第一帧就是英文，i18n.get() 会强制返回 en；不能再按本机语言偏好
         把 <html lang> 改回 zh-CN，否则读屏器会用中文声调念整页英文。 */
      var active = null;
      try {
        if (window.TDI18n && typeof window.TDI18n.get === 'function') active = window.TDI18n.get();
      } catch (e) {}
      var lang = (active === 'en' || active === 'zh') ? active : pref;
      if (lang !== 'en' && lang !== 'zh') return;
      document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'zh-CN');
      document.documentElement.setAttribute('data-lang', lang);
    } catch (e) {}
  }
  window.addEventListener('td-lang-change', function () {
    syncDocLang();
    /* 页脚/跳过链接是后注入的，i18n 就地换文本时不会碰到它们；
       不重建会一半英文一半中文。 */
    var f = document.getElementById('tdSiteFoot');
    if (f) { f.remove(); footer(); }
    var s = document.getElementById('tdSkip');
    if (s) { s.remove(); ensureSkip(); }
  });

  applyTitle();
  /* 法务页没有加载 theme.js：这里补两件它在业务页做的事，
     但仍用同一个 data-theme 和同一个 SW 注册入口。 */
  function syncThemeColor() {
    try {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (!meta) return;
      meta.setAttribute('content', document.documentElement.getAttribute('data-theme') === 'light' ? '#f5f7fa' : '#0a0a0c');
    } catch (e) {}
  }
  syncThemeColor();
  if (!window.TDGetTheme && 'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    try {
      navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(function () {});
    } catch (e) {}
  }

  window.addEventListener('td-lang-change', applyTitle);
  var YEAR = new Date().getFullYear();

  function footer() {
    if (document.getElementById('tdSiteFoot')) return;
    /* 模考页不注入站点页脚：整屏考场里出现「关于本站 · 隐私说明 · 使用条款」，
       既出戏，也会让页脚上方那半截背景左白右灰。 */
    if (document.body && document.body.classList.contains('is-mock')) return;
    var f = document.createElement('footer');
    f.id = 'tdSiteFoot';
    f.className = 'td-site-foot';
    f.innerHTML =
      '<div class="tdf-inner">' +
        '<div class="tdf-brand">SAT Math</div>' +
        '<nav class="tdf-links" aria-label="' + T('站点信息', 'Site information') + '">' +
          '<a href="about.html">' + T('关于本站', 'About') + '</a>' +
          '<a href="privacy.html">' + T('隐私说明', 'Privacy') + '</a>' +
          '<a href="terms.html">' + T('使用条款', 'Terms') + '</a>' +
          '<a href="licenses.html">' + T('许可与声明', 'Licenses') + '</a>' +
          /* 用真链接而不是按钮：法务/静态页不加载 feedback-box.js，按钮会变成死控件；
             装了反馈脚本的页面由 feedback-box.js 拦截点击改成站内面板，没装则正常去 Issues。 */
          '<a href="https://github.com/TimNotCook/SAT-Math/issues" target="_blank" rel="noopener noreferrer" data-td-feedback-open="1">' + T('反馈', 'Feedback') + '</a>' +
        '</nav>' +
        '<div class="tdf-legal">© ' + YEAR + ' SAT Math. ' +
          T('独立练习工具，与 College Board 无隶属关系，也不代表 College Board 的命题或评分。',
            'Independent practice tool. Not affiliated with or endorsed by College Board, and it does not represent its questions or scoring.') +
        '</div>' +
      '</div>';
    /* 先藏再挂：如果先 append 再设 visibility，浏览器会先按可见页脚排一次版，
       紧接着又因为隐藏重排；移动端这一进一出就是一段可观测的长任务。 */
    f.style.visibility = 'hidden';
    document.body.appendChild(f);
    var revealed = false, settleTimer = null;
    function reveal() {
      if (revealed) return;
      revealed = true;
      f.style.visibility = '';
    }
    function settle() {
      if (revealed) return;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(reveal, 1200);
    }
    try {
      if (window.PerformanceObserver) {
        new PerformanceObserver(function (list) {
          if (list.getEntries().some(function (e) { return !e.hadRecentInput; })) settle();
        }).observe({ type: 'layout-shift', buffered: true });
      }
    } catch (e) { }
    settle();
    setTimeout(reveal, 8000);
  }

  function notice() {
    /* 原来这里直接读未定义的 EN，notice.json 一旦 active=true 就抛
       ReferenceError，公告静默消失；语言运行时可变，所以每次重新取。 */
    fetch('notice.json?cb=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (n) {
        if (!n || !n.active) return;
        /* 模考是整屏考场：公告条会把它顶下去，破坏原版考试的真实版面；
           出考场后刷新/回列表仍会看到公告。URL 也看一眼，避免 exam.js
           还没打上 is-mock 时抢跑。 */
        if ((document.body && document.body.classList.contains('is-mock')) ||
            /(?:^|[?&])mode=mock(?:&|$)/.test(location.search)) return;
        var EN = isEn();
        var text = EN ? (n.en || n.zh) : n.zh;
        if (!text) return;
        if (document.getElementById('tdSiteNotice')) return;
        var bar = document.createElement('div');
        bar.id = 'tdSiteNotice';
        bar.className = 'td-notice' + (n.level === 'warn' ? ' is-warn' : '');
        var span = document.createElement('span');
        span.textContent = text;
        bar.appendChild(span);
        if (n.href) {
          /* notice.json 是运维可改内容，不能把 javascript:/data: 直接塞进 href；
             http(s) 与站内相对链接才允许渲染。 */
          var safeHref = '';
          try {
            var parsed = new URL(String(n.href), location.href);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') safeHref = String(n.href);
          } catch (e) { }
          if (safeHref) {
            var a = document.createElement('a');
            a.href = safeHref;
            a.textContent = EN ? 'Details' : '查看详情';
            if (/^https?:/.test(safeHref)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
            bar.appendChild(a);
          }
        }
        /* 05-008：已关闭的公告按内容指纹持久化，刷新后同一条不再复弹；
           内容或链接变了视为新公告，仍然展示。 */
        var fingerprint = (text + '|' + (n.href || '') + '|' + (n.level || '')).slice(0, 512);
        var dismissKey = 'td:notice-dismissed:v1';
        try {
          if (window.localStorage && localStorage.getItem(dismissKey) === fingerprint) return;
        } catch (e) { }
        var x = document.createElement('button');
        x.type = 'button';
        x.className = 'td-notice-x';
        x.setAttribute('aria-label', T('关闭', 'Dismiss'));
        x.textContent = '×';
        x.addEventListener('click', function () {
          try { localStorage.setItem(dismissKey, fingerprint); } catch (e) { }
          bar.remove();
        });
        bar.appendChild(x);
        document.body.insertBefore(bar, document.body.firstChild);
      })
      .catch(function () { /* 公告读不到就什么都不做，不能让页面报错 */ });
  }

  /* 跳过链接必须指向“此刻真正可见”的 main。
     之前用 querySelector('main:not([hidden])') 会选中藏在 hidden 模板里的
     嵌套 main（高度 0），drill/jiangyi 的跳过链接实际跳到一个看不见的节点；
     页面切换视图后目标也不会更新。这里按可见尺寸挑，并跟随 hidden 变化重算。 */
  var skipSeq = 0, skipRaf = 0;
  function visibleMain() {
    var mains = document.querySelectorAll('main');
    for (var i = 0; i < mains.length; i++) {
      var m = mains[i];
      if (m.hidden || m.closest('[hidden]')) continue;
      var r = m.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) return m;
    }
    return null;
  }
  /* 只按 hidden 状态挑 main，不读 getBoundingClientRect：
     读尺寸会强制整页同步排版，页脚刚挂上时这一下就是 200ms+ 的长任务。
     跳转点击时再算真实可见尺寸，目标仍然准确。 */
  function likelyMain() {
    var mains = document.querySelectorAll('main');
    for (var i = 0; i < mains.length; i++) {
      var m = mains[i];
      if (!m.hidden && !m.closest('[hidden]')) return m;
    }
    return null;
  }
  function ensureSkip() {
    var a = document.getElementById('tdSkip');
    if (!a) {
      a = document.createElement('a');
      a.id = 'tdSkip';
      a.className = 'td-skip';
      /* 首帧兜底：`styles.css` 是 media=print 异步切换，样式到位前 `.td-skip`
         没有 translateY(-180%)，会以 129×44 的白药丸横在导航前三项上，
         手指点「练习/抽查/错题」命中的其实是它。弱网实测样式晚到 1.5s 以上，
         这条内联样式保证任何时刻它都在屏幕外；focus 时清掉、blur 后再挂回。 */
      a.style.cssText = 'position:fixed;left:12px;top:12px;transform:translateY(-180%)';
      a.addEventListener('focus', function () { a.style.transform = 'none'; });
      a.addEventListener('blur', function () { a.style.transform = 'translateY(-180%)'; });
      a.addEventListener('click', function (ev) {
        var main = visibleMain();
        if (!main) return;
        ev.preventDefault();
        if (!main.id) main.id = 'td-skip-target-' + (++skipSeq);
        main.setAttribute('tabindex', '-1');
        try { main.focus({ preventScroll: true }); } catch (e) { main.focus(); }
        main.scrollIntoView({ block: 'start' });
        if (history.replaceState) history.replaceState(null, '', '#' + main.id);
        else location.hash = main.id;
      });
      document.body.insertBefore(a, document.body.firstChild);
    }
    var main = likelyMain();
    if (!main) { a.hidden = true; return; }
    a.hidden = false;
    if (!main.id) main.id = 'td-skip-target-' + (++skipSeq);
    a.href = '#' + main.id;
    a.textContent = T('跳到主要内容', 'Skip to content');
  }
  function skipWatch() {
    if (skipRaf) return;
    skipRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () {
      skipRaf = 0;
      ensureSkip();
    });
  }

  /* 页脚等正文就绪再挂：业务脚本还在加载时，视图是 hidden 的，
     页脚会被顶到页面中段，看起来像“排版坏了”。 */
  function boot() {
    syncDocLang();
    /* 页脚吸底的前提是 body 是 flex 列（styles.css 里 body.site-shell 那组规则）。
       以前只有 drill/wrong 的 HTML 手写了这个类，about/terms/404 没有，
       于是同样一条页脚在这几页会悬在屏幕中段。类由注入方自己加，页面不用记。 */
    if (document.body && !document.body.classList.contains('is-mock')) {
      document.body.classList.add('site-shell');
    }
    ensureSkip();
    if (window.MutationObserver) {
      try {
        new MutationObserver(skipWatch).observe(document.body, {
          subtree: true, attributes: true, attributeFilter: ['hidden']
        });
      } catch (e) { }
    }
    var done = false;
    function once() { if (done) return; done = true; footer(); ensureSkip(); }
    /* 法务/404 这类静态页没有 data-td-app，等不到 td:apps-ready；
       要是还硬等 2.5 秒，页脚会先消失再突然出现。没有应用脚本就立刻挂。 */
    if (!document.querySelector('script[data-td-app]')) once();
    document.addEventListener('td:apps-ready', once, { once: true });
    setTimeout(once, 2500);
    /* 公告不挡首题：notice.json 带 cb 参数每次都走网络，放到首屏后 3s 再取 */
    setTimeout(notice, 3000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
  /* 打印兜底：页面里给 body/选项铺深底的规则带 :has(#id) 且是 !important，
     CSS 同层压不稳（实测选项会变成深底深字，比不改更糟）。内联 !important
     是无敌层，所以整页白纸化、隐藏导航与工具条全部在这里做，打完原样还原。 */
  var PRINT_HIDE = '.appbar,.drill-context,.drill-questionbar,.drill-footer,#fbPanel,#offlineChip,.td-acct-btn,.appbar-exit,.crossout-toggle';
  var PRINT_PAPER = '.drill-question,.drill-choice,.drill-choice-row,.wrong-card,.drill-card,article.drill-question,.empty-panel,.drill-section-row';
  var touched = [];
  function mark(el) {
    if (el.dataset.printInk === '1') return;
    el.dataset.printInk = '1';
    touched.push([el, el.getAttribute('style')]);
  }
  function printInk(on) {
    var i;
    if (on) {
      var h = document.documentElement, b = document.body;
      if (!b) return;
      mark(h); mark(b);
      h.style.setProperty('background', '#fff', 'important');
      b.style.setProperty('background', '#fff', 'important');
      b.style.setProperty('background-image', 'none', 'important');
      b.style.setProperty('color', '#111', 'important');
      var hide = document.querySelectorAll(PRINT_HIDE);
      for (i = 0; i < hide.length; i++) { mark(hide[i]); hide[i].style.setProperty('display', 'none', 'important'); }
      var letters = document.querySelectorAll('.drill-choice-letter');
      for (i = 0; i < letters.length; i++) {
        mark(letters[i]);
        letters[i].style.setProperty('background', '#fff', 'important');
        letters[i].style.setProperty('color', '#111', 'important');
        letters[i].style.setProperty('border-color', '#9aa6b6', 'important');
      }
      var paper = document.querySelectorAll(PRINT_PAPER);
      for (i = 0; i < paper.length; i++) {
        mark(paper[i]);
        paper[i].style.setProperty('background', '#fff', 'important');
        paper[i].style.setProperty('background-image', 'none', 'important');
        paper[i].style.setProperty('color', '#111', 'important');
        paper[i].style.setProperty('box-shadow', 'none', 'important');
        paper[i].style.setProperty('border', '1px solid #b9c2cf', 'important');
        var kids = paper[i].querySelectorAll('*');
        for (var k = 0; k < kids.length; k++) { mark(kids[k]); kids[k].style.setProperty('color', '#111', 'important'); }
      }
    } else {
      while (touched.length) {
        var pair = touched.pop(), el = pair[0];
        if (pair[1] === null) el.removeAttribute('style');
        else el.setAttribute('style', pair[1]);
        delete el.dataset.printInk;
      }
    }
  }
  try {
    window.addEventListener('beforeprint', function () { printInk(true); });
    window.addEventListener('afterprint', function () { printInk(false); });
    if (window.matchMedia) {
      var mq = window.matchMedia('print');
      var onMq = function (e) { printInk(!!e.matches); };
      if (mq.addEventListener) mq.addEventListener('change', onMq);
      else if (mq.addListener) mq.addListener(onMq);
    }
  } catch (ePrint) {}


  /* =====================================================================
     TDAnsShell — 答题态按「真实可见高度」适配（drill / exam 共用）
     解决三类「下一题不见了 / 看不到题」：
       1) iOS 键盘弹出或 Safari 底部工具栏遮挡：100dvh 是布局视口高，不会跟着键盘缩。
          这里用 visualViewport 实时写入 --ans-vh（可见高）和 --ans-oy（顶部偏移），
          body 高度改成 --ans-vh，底栏自然抬到遮挡物上沿。
       2) 竖向空间不够时（横屏、键盘弹起）加 .ans-compact / .ans-cramped，压缩顶部两条
          工具栏的留白，把高度让给题目；底栏按钮尺寸不动（保持 44px 点击面）。
       3) 老浏览器不认 :has() 时 flex 链会断；本模块直接给 body 挂 .ans-shell，
          CSS 用普通 class 选择器接管纵向 flex 壳。
     ===================================================================== */
  var ansActive = false, ansTimer = 0, ansLastC = null, ansLastR = null, ansRaf = 0;
  function ansReadVV() {
    var vv = window.visualViewport;
    var h = vv && vv.height ? vv.height : (window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 800);
    var oy = vv && typeof vv.offsetTop === 'number' ? vv.offsetTop : 0;
    if (h < 200) h = 200;
    if (oy < 0) oy = 0;
    return { h: h, oy: oy, scale: (vv && vv.scale) || 1 };
  }
  function ansEnsureField() {
    if (!ansActive) return;
    var el = document.activeElement;
    if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
    var main = el.closest ? (el.closest('.drill-main') || el.closest('.exam-main')) : null;
    if (!main) return;
    var m = ansReadVV();
    if (m.scale > 1.05) return;
    var mr = main.getBoundingClientRect(), r = el.getBoundingClientRect();
    var bottom = Math.min(mr.bottom, m.h) - 12;
    if (r.bottom > bottom) main.scrollTop += Math.ceil(r.bottom - bottom);
    else if (r.top < mr.top + 8) main.scrollTop -= Math.ceil((mr.top + 8) - r.top);
  }
  function ansApply() {
    if (ansTimer) { clearTimeout(ansTimer); ansTimer = 0; }
    if (!ansActive || !document.body) return;
    var m = ansReadVV(), b = document.body;
    var z = 1;
    try {
      var rawZ = window.getComputedStyle(document.documentElement).getPropertyValue('--td-font-zoom');
      var pz = parseFloat(rawZ);
      if (pz > 0.3 && pz < 3) z = pz;
    } catch (eZ) {}
    b.style.setProperty('--ans-vh', Math.round(m.h / z) + 'px');
    b.style.setProperty('--ans-oy', Math.round(m.oy / z) + 'px');
    var cramped = m.h < 440, compact = m.h < 640;
    /* 紧凑档要把顶栏压低，但本来就矮的顶栏（抽查页只有 46px）不该被撑高：
       取"原有高度"和"目标高度"里小的那个，压过一次之后量到的就是压低值，结果稳定。 */
    var ctxTarget = cramped ? 52 : 64;
    var ctxEl = document.querySelector('.drill-context');
    var ctxNow = ctxEl ? Math.round(ctxEl.getBoundingClientRect().height) : 0;
    if (ctxNow > 0 && ctxNow < ctxTarget) ctxTarget = ctxNow;
    var tier = cramped ? 'cramped' : (compact ? 'compact' : 'normal');
    b.style.setProperty('--ctx-h', ctxTarget + 'px');
    var changed = (compact !== ansLastC || cramped !== ansLastR);
    if (compact !== ansLastC) { ansLastC = compact; b.classList.toggle('ans-compact', compact); }
    if (cramped !== ansLastR) { ansLastR = cramped; b.classList.toggle('ans-cramped', cramped); }
    if (changed && typeof window.__tdFaceApplyMetrics === 'function') {
      try { window.__tdFaceApplyMetrics(); } catch (eF) {}
    }
    return tier;
  }
  /* setActive 与视图 MutationObserver 往往在同一帧里先后触发；以前每次都立刻
     运行 ansApply，会连续强制两次整页布局（iPad 上首题多花 70~100ms）。
     合并到下一帧只跑一次。 */
  function ansQueue() {
    if (ansRaf || !ansActive) return;
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    ansRaf = raf(function () { ansRaf = 0; ansApply(); });
  }
  function ansSchedule() {
    if (ansTimer || !ansActive) return;
    ansTimer = setTimeout(function () { ansTimer = 0; ansQueue(); }, 24);
  }
  function ansSyncFromDom() {
    var qv = document.getElementById('questionView'), st = document.getElementById('stage-answer');
    var on = qv ? !qv.hidden : !!(st && !st.hidden);
    /* 把「答题视图可见」落成一个 body class，替代 CSS 里 131 条
       body:has(#questionView:not([hidden]))：WebKit 对 :has 的样式失效追踪很重，
       iPad 上每次切题/改 class 都要重新核对整棵 DOM。 */
    try { if (qv && document.body) document.body.classList.toggle('td-q-open', !qv.hidden); } catch (eQ) { }
    window.TDAnsShell.setActive(on);
  }
  window.TDAnsShell = {
    setActive: function (on) {
      on = !!on;
      var b = document.body;
      if (!b) return;
      if (on === ansActive) { if (on) ansQueue(); return; }
      ansActive = on;
      b.classList.toggle('ans-shell', on);
      if (on) {
        ansLastC = null; ansLastR = null;
        ansQueue();
      } else {
        if (ansTimer) { clearTimeout(ansTimer); ansTimer = 0; }
        ansLastC = null; ansLastR = null;
        b.classList.remove('ans-compact', 'ans-cramped');
        b.style.removeProperty('--ans-vh');
        b.style.removeProperty('--ans-oy');
        b.style.removeProperty('--ctx-h');
      }
    },
    sync: ansApply
  };
  (function ansBind() {
    window.addEventListener('resize', ansSchedule);
    window.addEventListener('orientationchange', function () { setTimeout(ansSchedule, 120); });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', ansSchedule);
      window.visualViewport.addEventListener('scroll', ansSchedule);
    }
    document.addEventListener('focusin', function (e) {
      if (!ansActive) return;
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) {
        ansSchedule();
        setTimeout(function () { ansApply(); ansEnsureField(); }, 340);
      }
    });
    document.addEventListener('focusout', function () { if (ansActive) setTimeout(ansSchedule, 160); });
    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () { ansSyncFromDom(); });
      function watch() {
        var nodes = [document.getElementById('questionView'), document.getElementById('stage-answer')];
        for (var i = 0; i < nodes.length; i++) if (nodes[i]) mo.observe(nodes[i], { attributes: true, attributeFilter: ['hidden'] });
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { watch(); ansSyncFromDom(); });
      else { watch(); ansSyncFromDom(); }
    } else if (document.readyState !== 'loading') {
      ansSyncFromDom();
    }
  })();

})(window);

/* 设置入口占位齿轮（2026-12-23）：cloud-account.js 267KB 不再跟着首题后的第一拍
   下载；但用户/读屏在列表页、做题页要能立刻看到「设置」入口。这里先挂一颗同款
   .td-acct-btn 齿轮，点击时才按需拉 cloud-account.js 并打开面板；真正模块启动时
   会把这颗占位删除并用完整按钮接管。不自动播放动画、不轮询布局。 */
(function () {
  'use strict';
  try {
    if (window.TD_STUB_GEAR_DONE) return;
    window.TD_STUB_GEAR_DONE = 1;
    /* 只有带账号脚本标签的数据页需要；法务/文档页不显示设置齿轮。 */
    if (!document.querySelector('script[data-td-app][data-td-after]')) return;
    if (window.TD_ACCOUNT) return;
    function enNow() {
      try { if (window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en') return true; } catch (e) { }
      try { return /^en/.test(String(document.documentElement.lang || '').toLowerCase()); } catch (e2) { return false; }
    }
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'td-acct-btn td-acct-icon-btn td-acct-stub ctx-settings';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'td-acct-layer');
    btn.setAttribute('aria-expanded', 'false');
    function paintLabel() {
      var label = enNow() ? 'Settings' : '设置';
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg><span>' + label + '</span>';
      btn.setAttribute('aria-label', label);
      btn.title = label;
    }
    paintLabel();
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (window.TD_ACCOUNT && typeof window.TD_ACCOUNT.open === 'function') {
        try { window.TD_ACCOUNT.open('account'); return; } catch (eO) { }
      }
      if (btn.dataset.tdBusy === '1') return;
      btn.dataset.tdBusy = '1';
      btn.style.opacity = '0.55';
      var start = function () {
        if (typeof window.TD_LOAD_APP !== 'function') { btn.dataset.tdBusy = ''; btn.style.opacity = ''; return; }
        window.TD_LOAD_APP('cloud-account.js').then(function (ok) {
          btn.dataset.tdBusy = '';
          btn.style.opacity = '';
          if (ok && window.TD_ACCOUNT && typeof window.TD_ACCOUNT.open === 'function') {
            try { window.TD_ACCOUNT.open('account'); } catch (eO2) { }
          }
        }, function () { btn.dataset.tdBusy = ''; btn.style.opacity = ''; });
      };
      start();
    });
    function vis(el) {
      /* 不读 getComputedStyle：错题页几千个节点 + 40 万字节 CSS，每读一次都要
         重算样式；旧版每 1.5s 调七八次，在 iPad 上就是每 1.5 秒卡一下。
         getClientRects() 对 [hidden]/display:none/零尺寸都是空数组，一次就够。 */
      if (!el || el.hidden || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      /* 必须同时看宽高：空的 .exam-context-tools 高度为 0，但 getClientRects()
         仍会返回一个零尺寸矩形，把它当可见会把齿轮自己塞进去撑成 44px，
         模考 Directions 页就收不掉这个浮钮。 */
      return r.width > 0 && r.height > 0;
    }
    function host() {
      var mockHead = document.querySelector('.mock-head-actions');
      if (vis(mockHead)) return { node: mockHead, cls: 'mock-head-settings', first: true };
      var examCtxNow = document.querySelector('.exam-context-tools');
      if (examCtxNow && document.body.classList.contains('exam-page') && vis(examCtxNow)) return { node: examCtxNow, cls: 'ctx-settings', first: false };
      var bar = document.querySelector('#appnav .appbar-actions');
      var barHost = bar && bar.parentElement;
      if (barHost && barHost.offsetParent !== null) return { node: bar, cls: 'ctx-settings', first: true };
      if (vis(examCtxNow)) return { node: examCtxNow, cls: 'ctx-settings', first: false };
      var ctx = document.querySelector('.drill-context-right');
      if (vis(ctx)) return { node: ctx, cls: 'ctx-settings', first: true };
      var examTools = document.querySelector('.exam-toolbar-actions');
      if (vis(examTools)) return { node: examTools, cls: 'ctx-settings', first: true };
      var resultActions = document.querySelector('.drill-result-actions');
      if (vis(resultActions)) return { node: resultActions, cls: 'ctx-settings', first: false };
      return null;
    }
    function place() {
      if (window.TD_ACCOUNT || !btn.isConnected && btn.dataset.tdParked !== '1') { /* 模块接管后停止 */ }
      var h = host();
      if (!h) {
        if (document.body && document.body.classList.contains('is-mock')) {
          btn.classList.remove('ctx-settings', 'floating-settings', 'mock-head-settings');
          btn.classList.add('floating-settings', 'mock-corner');
          btn.setAttribute('style', 'position:fixed;top:10px;right:16px;z-index:var(--z-sticky,45);display:flex');
          if (btn.parentNode !== document.body) document.body.appendChild(btn);
          return;
        }
        if (btn.classList.contains('floating-settings')) { return; }
        btn.classList.remove('ctx-settings', 'mock-head-settings');
        btn.classList.add('floating-settings');
        btn.setAttribute('style', 'position:fixed;top:auto;right:12px;bottom:14px;width:44px;min-width:44px;height:44px;padding:0;justify-content:center;z-index:var(--z-sticky,45);background:var(--paper,#fff);border-radius:50%;box-shadow:var(--shadow-3,0 8px 24px rgba(18,35,63,.16))');
        if (btn.parentNode !== document.body) document.body.appendChild(btn);
        return;
      }
      btn.style.display = '';
      if (btn.parentNode !== h.node || btn.classList.contains('floating-settings')) {
        btn.classList.remove('ctx-settings', 'floating-settings', 'mock-head-settings');
        btn.classList.add(h.cls);
        btn.removeAttribute('style');
      } else if (!btn.classList.contains(h.cls)) btn.classList.add(h.cls);
      if (btn.parentNode !== h.node) {
        if (h.node.firstChild) h.node.insertBefore(btn, h.node.firstChild);
        else h.node.appendChild(btn);
      }
    }
    /* 首帧不要同步 place()：脚本解析阶段 DOM 还没完，host() 里任何一次
       getClientRects 都会强制浏览器立刻对整页（错题页 5000+ 节点）做首次
       布局，实测单这一下就 650ms。放到 rAF 里等浏览器自己排完版再量。 */
    var raf = 0;
    function schedule() {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; if (window.TD_ACCOUNT) { stop(); return; } place(); });
    }
    function stopPoll() {
      try { clearInterval(iv); } catch (e2) { }
    }
    function stop() {
      try { mo.disconnect(); } catch (e) { }
      stopPoll();
    }
    window.addEventListener('td:settings-host', schedule);
    window.addEventListener('resize', schedule);
    var mo = new MutationObserver(schedule);
    try { mo.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: false }); } catch (e3) { }
    ['#selectView', '#questionView', '#resultView', '#checkView', '#stage-intro', '#stage-answer', '#stage-review', '#stage-submit', '#stage-result'].forEach(function (sel) {
      var v = document.querySelector(sel);
      if (v) { try { mo.observe(v, { attributes: true, attributeFilter: ['hidden', 'class'] }); } catch (e4) { } }
    });
    /* 只在「还没找到宿主、齿轮在右下角悬浮」时短轮询几次；一旦挂进工具栏
       就停止，之后视图切换由上面的 MutationObserver 负责。不能再每 1.5s
       无条件重算 host()——错题页上那是每 1.5 秒一次几百毫秒的样式重算。 */
    var pollN = 0;
    var iv = setInterval(function () {
      if (window.TD_ACCOUNT || !document.documentElement.contains(btn)) { stop(); return; }
      /* 轮询只负责「还没挂进工具栏」的兜底；停轮询不能连 MutationObserver 一起停，
         否则用户在模考页停留几秒后再进入 Directions，齿轮就再也不会被收掉。 */
      if (!btn.classList.contains('floating-settings') || ++pollN > 4) { stopPoll(); return; }
      schedule();
    }, 1200);
    schedule();
    document.addEventListener('td:apps-ready', schedule);
    document.addEventListener('td:lang-change', paintLabel);
    window.addEventListener('td:lang-change', paintLabel);
  } catch (e) { }
})();

/* UI 状态镜像（2026-12-23）：styles.css 里原有 200+ 条 :has() 选择器（body:has(#stage-answer...)、
   body:has(.bb-modal-layer...) 等）。Chromium 上代价不明显，但 WebKit/iPad Safari 会为每条 :has
   维护失效集合，DOM 一改（切题、开关浮层、点选项）就大面积重算样式，实测就是「卡死」的主嫌。
   这里用一份极轻的状态同步把可见性/开关状态投影成 body/html 上的类，CSS 改成普通类选择器；
   仅在 rAF 里合并执行一次，不读布局、不触发重排。 */
(function () {
  'use strict';
  try {
    var body = document.body, html = document.documentElement;
    if (!body || !html || window.TD_UI_STATE_BOUND) return;
    window.TD_UI_STATE_BOUND = 1;
    var BODY_MAP = [
      ['stage-answer-open', '#stage-answer:not([hidden])'],
      ['stage-answer-active', '#stage-answer.active'],
      ['stage-intro-open', '#stage-intro:not([hidden])'],
      ['stage-intro-active', '#stage-intro.active'],
      ['stage-review-open', '#stage-review:not([hidden])'],
      ['stage-review-active', '#stage-review.active'],
      ['stage-submit-open', '#stage-submit:not([hidden])'],
      ['stage-submit-active', '#stage-submit.active'],
      ['stage-directions-open', '#stage-directions:not([hidden])'],
      ['result-open', '#resultView:not([hidden])'],
      ['jy-quiz-open', '#jyQuiz:not([hidden])'],
      ['img-import-open', '#imgImportPanel:not([hidden])'],
      ['acct-layer-open', '.td-acct-layer[data-open="1"]'],
      ['qnav-open', '#questionNav:not([hidden])'],
      ['bb-modal-open', '.bb-modal-layer:not([hidden])'],
      ['calc-panel-open', '.bb-calc-panel:not([hidden])'],
      ['mw-mask-open', '#mwMask'],
      ['fb-panel-open', '#fbPanel[data-open="1"]'],
      ['toast-show', '#toast.show'],
      ['save-cloud-ok', '#saveStatus[data-cloud="ok"]'],
      ['save-error', '#saveStatus.is-error'],
      ['folder-chip-on', '#tdFolderChip.is-on'],
      ['has-salvage', '#tdNoticeHost > #tdSalvage'],
      ['has-storage-unsaved', '#tdNoticeHost > #tdStorageUnsaved'],
      ['has-drill-footer', '.drill-footer'],
      ['q-readonly', '#questionView.q-readonly']
    ];
    var HTML_MAP = [
      ['has-exam-page', 'exam-page'],
      ['has-shell-drill', 'shell-drill'],
      ['has-shell-history', 'shell-history'],
      ['has-jy-page', 'jy-page'],
      ['has-shell-wrong', 'shell-wrong']
    ];
    function toggle(el, cls, on) {
      if (!el) return;
      var has = el.classList.contains(cls);
      if (on && !has) el.classList.add(cls);
      else if (!on && has) el.classList.remove(cls);
    }
    /* 仪表盘排版层（dash.js）按需加载：做题/考试进行态不下载，落地页与侧栏才取。
     版本查询串直接沿用 site-chrome.js 自身的 ?v=，随发布一起换哈希。 */
  var dashSelf = (document.currentScript && document.currentScript.src) || '';
  var dashUrl = dashSelf ? dashSelf.replace(/site-chrome\.js(\?[^#]*)?$/, 'dash.js$1') : 'dash.js';
  var dashFail = 0, dashLoading = false;
  function dashSync(ankiOn) {
    if (!ankiOn) {
      if (window.TD_DASH && window.TD_DASH.teardown) { try { window.TD_DASH.teardown(); } catch (eTd) { } }
      return;
    }
    if (window.TD_DASH && window.TD_DASH.sync) { try { window.TD_DASH.sync(true); } catch (eSync) { } return; }
    if (dashLoading || dashFail > 2) return;
    dashLoading = true;
    var el = document.createElement('script');
    el.src = dashUrl; el.async = true;
    el.onload = function () { dashLoading = false; if (window.TD_DASH && window.TD_DASH.sync) { try { window.TD_DASH.sync(true); } catch (eS2) { } } };
    el.onerror = function () { dashLoading = false; dashFail++; };
    (document.head || document.documentElement).appendChild(el);
  }
  function sync() {
      var i, n;
      for (i = 0; i < BODY_MAP.length; i++) {
        var hit = false;
        try { hit = !!document.querySelector(BODY_MAP[i][1]); } catch (e) { hit = false; }
        toggle(body, BODY_MAP[i][0], hit);
      }
      for (i = 0; i < HTML_MAP.length; i++) toggle(html, HTML_MAP[i][0], body.classList.contains(HTML_MAP[i][1]));
      toggle(html, 'has-stage-intro-active', body.classList.contains('stage-intro-active'));
      /* 非做题页统一 Anki 白底仪表盘皮肤（做题/检查/directions/review/submit/讲义答题一律摘掉）。
         只看各舞台 hidden 属性，不读布局；由同一 rAF 合并执行。 */
      var ankiSkin = false, stEl = null;
      if (body.classList.contains('shell-history') || body.classList.contains('shell-wrong')) {
        ankiSkin = true;
      } else if (body.classList.contains('jy-page')) {
        stEl = document.getElementById('jyQuiz');
        ankiSkin = !stEl || stEl.hidden;
      } else if (body.classList.contains('exam-page')) {
        var introEl = document.getElementById('stage-intro');
        var resEl = document.getElementById('stage-result');
        ankiSkin = (!!introEl && !introEl.hidden) || (!!resEl && !resEl.hidden);
      } else if (body.classList.contains('shell-drill')) {
        var qEl = document.getElementById('questionView');
        var cEl = document.getElementById('checkView');
        ankiSkin = (!qEl || qEl.hidden) && (!cEl || cEl.hidden);
      }
      toggle(body, 'ui-anki', ankiSkin);
      toggle(html, 'td-anki', ankiSkin);
      /* 非做题页仪表盘排版层（侧栏 hero / 快捷入口 / 圆环 / 柱图，练习落地页 DECK 清单）：
         只在皮肤激活时渲染，做题页与原生 DOM 完全一致。 */
      try { dashSync(ankiSkin); } catch (eDash) { }
      /* 结果页面板是否包含各分区，以及分区标题后是否紧跟成绩网格 */
      var panels = document.querySelectorAll('.exam-panel');
      for (i = 0; i < panels.length; i++) {
        var p = panels[i];
        toggle(p, 'has-res-topics', !!p.querySelector('#resTopics'));
        toggle(p, 'has-res-types', !!p.querySelector('#resTypes'));
        toggle(p, 'has-res-units', !!p.querySelector('#resUnits'));
      }
      var rgrids = document.querySelectorAll('.res-grid');
      for (i = 0; i < rgrids.length; i++) toggle(rgrids[i], 'has-res-topics', !!rgrids[i].querySelector('#resTopics'));
      var titles = document.querySelectorAll('.exam-section-title');
      for (i = 0; i < titles.length; i++) {
        var nx = titles[i].nextElementSibling;
        toggle(titles[i], 'has-next-res-grid', !!(nx && nx.classList && nx.classList.contains('res-grid')));
      }
      /* 四行纯文字选项（不含图片选项）：原来用 :has(> row:nth-child(4)):not(:has(...)) */
      var grps = document.querySelectorAll('.drill-choices');
      for (i = 0; i < grps.length; i++) {
        var g = grps[i], rows = 0, hasText = false;
        for (n = 0; n < g.children.length; n++) {
          var ch = g.children[n];
          if (!ch.classList || !ch.classList.contains('drill-choice-row')) continue;
          rows++;
          if (ch.querySelector('.drill-choice:not(.is-image-option)')) hasText = true;
        }
        toggle(g, 'is-four-plain', rows >= 4 && !hasText);
      }
      var rws = document.querySelectorAll('.drill-choice-row');
      for (i = 0; i < rws.length; i++) toggle(rws[i], 'has-image-option', !!rws[i].querySelector('.drill-choice.is-image-option'));
      var grows = document.querySelectorAll('.td-grid-input-row');
      for (i = 0; i < grows.length; i++) {
        toggle(grows[i], 'has-disabled-input', !!grows[i].querySelector('input:disabled'));
        toggle(grows[i], 'has-readonly-input', !!grows[i].querySelector('input[readonly]'));
      }
      var acts = document.querySelectorAll('.appbar-actions');
      for (i = 0; i < acts.length; i++) {
        var empty = false;
        try { empty = !!acts[i].querySelector(':scope > .appbar-exit[hidden]') && !acts[i].querySelector(':scope > .td-acct-btn'); } catch (e2) { empty = false; }
        toggle(acts[i], 'is-empty-actions', empty);
      }
    }
    var raf = 0;
    function schedule() {
      if (raf) return;
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(function () { raf = 0; sync(); });
      else { raf = setTimeout(function () { raf = 0; sync(); }, 40); }
    }
    sync();
    /* 供需要「改完状态立刻生效」的交互路径同步调用（如关题号盘后马上把焦点还给刚才那颗按钮；
       等下一帧 rAF 时按钮还处在隐藏样式里，focus() 会落空）。 */
    try { window.TD_SYNC_UI = sync; } catch (eS) { }
    var mo = new MutationObserver(schedule);
    mo.observe(body, { attributes: true, attributeFilter: ['hidden', 'class', 'data-open', 'data-cloud', 'id'], childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', sync);
    window.addEventListener('td:settings-host', schedule);
    /* 选项/分区一次性渲染完后下一帧再兜一次，保证新节点状态跟上 */
    setTimeout(schedule, 0);
  } catch (e) { }
})();
