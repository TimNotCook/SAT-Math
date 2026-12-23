/* TD SAT Math · 首屏骨架
 *
 * 真事：弱网 + 747KB 题库，练习页/模考页会白屏十几到二十几秒，连“在加载”都不说。
 * 白屏比报错更糟：用户以为网站坏了，直接关掉。
 *
 * 这个文件只做一件事：业务脚本就绪前，给一块安静的骨架（品牌名 + 三条微光条），
 * 收到 td:apps-ready 或页面自己出现内容就撤；超时还没好，改成明确的等待提示 + 重载按钮。
 */
(function () {
  'use strict';
  /* 模考开场：静态标题/说明已经在 HTML 里，exam.html 在题库下载前就会用
     内联脚本放行这一屏并撤掉骨架；本文件晚到时不要再把它装回去。 */
  if (window.__TD_STATIC_INTRO_RELEASED) {
    var early = document.getElementById('tdBootSkeleton');
    if (early && early.parentNode) early.parentNode.removeChild(early);
    return;
  }
  /* 2026-12-05 实测：这个文件自己是 defer，DOM 解析完才执行；4G+弱机下
     DOMContentLoaded 要 9s，骨架也就在 9s 才出现——等于没救白屏。
     现在 5 个业务页把「底色 + 一行字」的极简骨架直接内联进 <body>，本文件
     负责接管升级（补完整卡片、定时器、超时重载）。内联版不存在时仍走原路创建。 */
  var hardFail = 0, failedSrc = [];
  document.addEventListener('error', function (e) {
    var t = e && e.target;
    if (t && t.tagName === 'SCRIPT') { hardFail++; if (t.src) failedSrc.push(t.src); }
  }, true);
  var el = document.getElementById('tdBootSkeleton');
  var preset = !!el;
  var MIN_SHOW = 350;     // 太快出现会闪一下，反而像故障
  var GIVE_UP = 16000;    // 超过这个时间还没内容，说明不是慢，是坏了

  /* 骨架要跟页面说同一种话：记录页别再写「正在载入题目」。
     英文偏好必须在下载题库之前就生效；这里不依赖 i18n.js（它可能还没到）。 */
  var en = false;
  try {
    var lang = localStorage.getItem('tdsat_lang') || document.documentElement.lang || '';
    en = /^en/i.test(lang);
  } catch (e) { }
  function T(zh, txt) { return en ? txt : zh; }
  var path = (location.pathname || '').toLowerCase();
  var label = path.indexOf('history') >= 0 ? T('正在载入记录…', 'Loading history…')
    : path.indexOf('wrong') >= 0 ? T('正在载入错题本…', 'Loading missed questions…')
    : path.indexOf('jiangyi') >= 0 ? T('正在载入讲义…', 'Loading lecture review…')
    : path.indexOf('exam') >= 0 ? T('正在载入试卷…', 'Loading test…')
    : path.indexOf('drill') >= 0 ? T('正在载入题库…', 'Loading question bank…')
    : T('正在载入…', 'Loading…');
  /* 骨架色跟主题走：默认主题是 dark。模考页 #105 之后也是深色卷面，
     不能再按 path 特判成浅色，否则慢网先闪白骨架再进黑页。 */
  var dark = true;
  try {
    var saved = localStorage.getItem('tdsat_theme');
    if (saved === 'light' || saved === 'dark') dark = saved === 'dark';
  } catch (e) { }
  var PAL = dark ? { bg: '#0a0a0c', fg: '#e8e8ea' } : { bg: '#f7f9fc', fg: '#1a2d5a' };
  if (!el) {
    el = document.createElement('div');
    el.id = 'tdBootSkeleton';
  }
  el.setAttribute('aria-live', 'polite');
  /* 先读视口宽度，再改骨架 DOM。放在 innerHTML / el.style 之后读会触发
     浏览器强制同步回流；移动端实测这一段约 56ms。 */
  var mob = window.innerWidth <= 640;
  /* 兜底样式写在元素上：iPad 上 app.css 没下下来/被缓存坏响应时，
     class 样式全失效会只剩一片白；这里至少保证骨架背景和文字可见。 */
  el.style.cssText = 'position:fixed;inset:0;z-index:var(--z-boot,100);display:flex;align-items:center;justify-content:center;' +
    'background:' + PAL.bg + ';color:' + PAL.fg + ';font:14px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;padding:24px;';
  el.innerHTML =
    '<div class="tdbs-card">' +
      '<h1 class="tdbs-brand">SAT Math</h1>' +
      '<div class="tdbs-title"></div>' +
      '<div class="tdbs-line w1"></div>' +
      '<div class="tdbs-line w2"></div>' +
      '<div class="tdbs-panel"></div>' +
      '<div class="tdbs-hint">' + label + '</div>' +
      '<div class="tdbs-slow" hidden>' +
        T('<p>网络比平时慢，内容还没到。</p>', '<p>This is taking longer than usual.</p>') +
        '<div class="tdbs-acts">' +
          '<button type="button" class="tdbs-btn primary" id="tdbsReload">' + T('重新加载', 'Reload') + '</button>' +
          '<button type="button" class="tdbs-btn" id="tdbsWait">' + T('继续等待', 'Keep waiting') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  /* 骨架在 CSS 到位前也要占最终尺寸，而且必须自己带底色/骨架条颜色。
     2026-12-06 慢网实测：styles.css 还没到时 .tdbs-card/.tdbs-line 全透明，
     整块骨架退化成“SAT Math + 正在载入题库”一行字，正是要消灭的长时间裸加载。
     这里把暗/浅两套颜色都写成内联值，CSS 到位后只是接管动画，不再决定看不看得见。 */
  (function sizeSkeletonCard() {
    var card = el.querySelector('.tdbs-card');
    if (!card) return;
    var sk = dark ? {
      card: '#1c1c1e', border: 'rgba(255,255,255,.12)', line: '#2c2c2e',
      lineHi: '#3a3a3c', brand: '#f5f5f7', hint: '#a1a1a6',
      shadow: '0 14px 44px rgba(0,0,0,.45)'
    } : {
      card: '#fff', border: '#e7ecf4', line: '#e8edf5',
      lineHi: '#f3f6fa', brand: '#1a2d5a', hint: '#667085',
      shadow: '0 14px 44px rgba(15,42,82,.07)'
    };
    card.style.cssText = 'box-sizing:border-box;width:min(430px,88vw);padding:34px 30px;border-radius:18px;' +
      'background:' + sk.card + ';border:1px solid ' + sk.border + ';box-shadow:' + sk.shadow;
    var brand = card.querySelector('.tdbs-brand');
    if (brand) brand.style.cssText = 'font-size:19px;font-weight:800;line-height:1.3;letter-spacing:.01em;' +
      'margin:0 0 3px;color:' + sk.brand;
    var title = card.querySelector('.tdbs-title');
    if (title) title.style.cssText = 'width:' + (mob ? 110 : 142) + 'px;height:' + (mob ? 22 : 26) + 'px;' +
      'margin:0 0 ' + (mob ? 12 : 18) + 'px;border-radius:7px;background:' + sk.line;
    Array.prototype.forEach.call(card.querySelectorAll('.tdbs-line'), function (line) {
      line.style.cssText = 'height:' + (mob ? 10 : 12) + 'px;margin:' + (mob ? 8 : 10) + 'px 0;' +
        'border-radius:8px;background:linear-gradient(90deg,' + sk.line + ' 25%,' + sk.lineHi + ' 37%,' + sk.line + ' 63%)';
    });
    var panel = card.querySelector('.tdbs-panel');
    if (panel) panel.style.cssText = 'height:' + (mob ? 92 : 118) + 'px;margin:' + (mob ? 12 : 16) + 'px 0 4px;' +
      'border:1px solid ' + sk.border + ';border-radius:12px;background:' + sk.card;
    var hint = card.querySelector('.tdbs-hint');
    if (hint) hint.style.cssText = 'margin-top:20px;color:' + sk.hint + ';font-size:13px;line-height:1.7';
  })();

  /* 反馈：打开题会莫名其妙卡在「正在载入…」，退出重进又好了。
     卡住的多半是旧缓存/半截加载，不是用户能诊断的东西——别让他自己重进，
     这里到点自动重载一次；第二次还卡才把「重新加载 / 继续等待」摆出来。 */
  var RETRY_KEY = 'tdsat_boot_retry_v1';
  var shown = !!preset, timer = null, slowTimer = null, retryTimer = null, mo = null, moClass = null;
  if (preset) el.style.display = '';
  function show() {
    if (shown) return;
    /* 解析还没走到 <body> 时 document.body 是 null（弱网下 head 里的 CSP/连接
       会卡住解析），这时不能放弃，隔 200ms 再试，直到有 body 可挂。 */
    /* body 还没解析出来时挂到 <html> 上：position:fixed 不依赖 body，
       这样 head 里的阻塞脚本还没跑完，用户也已经能看到“在加载”。 */
    var host = document.body || document.documentElement;
    if (!host) { setTimeout(show, 200); return; }
    shown = true;
    host.appendChild(el);
  }
  function hide() {
    shown = false;
    if (timer) clearTimeout(timer), timer = null;
    if (slowTimer) clearTimeout(slowTimer), slowTimer = null;
    if (retryTimer) clearTimeout(retryTimer), retryTimer = null;
    try { sessionStorage.removeItem(RETRY_KEY); } catch (e) { }   /* 正常打开了，下次还允许自动重载 */
    if (el.parentNode) el.parentNode.removeChild(el);
    /* 骨架撤掉后立刻解绑全文档观察器：原来一直挂在 documentElement 上，
       之后每次打字、计时器跳动、草稿/公式重绘都白跑回调并制造 MutationRecord。 */
    if (mo) { try { mo.disconnect(); } catch (e1) { } mo = null; }
    if (moClass) { try { moClass.disconnect(); } catch (e2) { } moClass = null; }
  }
  function fallback() {
    /* 重载按钮一直存在于骨架 DOM 里，只是 [hidden]。以前这里拿
       “按钮是否存在”当“是否已经显示过”，结果 16 秒兜底永远不执行，
       慢网用户只看到一行“正在载入”卡死；必须按 .tdbs-slow 的 hidden 判断。 */
    var slow = el.querySelector('.tdbs-slow');
    if (!slow || !slow.hidden) return;
    slow.hidden = false;
    var offline = false;
    try { offline = navigator.onLine === false; } catch (e) { }
    if (offline || hardFail >= 2) {
      var p = slow.querySelector('p');
      if (p) p.textContent = T('这一页的内容没下载到本机（当前离线或网络不通）。连上网络后打开一次，之后断网也能看。',
        'This page is not saved on this device yet — you are offline or the network is down. Open it once online and it will work offline.');
      var rel = document.getElementById('tdbsReload');
      if (rel) {
        var back = document.createElement('a');
        back.id = 'tdbsBackDrill';
        back.className = 'tdbs-btn primary';
        back.href = 'drill.html';
        back.textContent = T('回到练习', 'Back to Practice');
        rel.parentNode.insertBefore(back, rel);
        rel.textContent = T('重试', 'Retry');
      }
    }
    var b = document.getElementById('tdbsReload'), w = document.getElementById('tdbsWait');
    if (b && !b.dataset.tdbsBound) {
      b.dataset.tdbsBound = '1';
      b.addEventListener('click', function () { location.reload(); });
    }
    if (w && !w.dataset.tdbsBound) {
      w.dataset.tdbsBound = '1';
      w.addEventListener('click', function () { slow.hidden = true; });
    }
  }

  /* 还在下载的脚本/样式有几个。用来区分两种「一直转」：
     A) 弱网、题库 700KB 还没下完 —— reload 会把已下的进度全丢掉，越修越慢；
     B) 文件都到齐了、应用自己卡死 —— 这种才该自动重载。
     有资源在飞就只延长观察，不 reload。 */
  function stillDownloading() {
    var els = document.querySelectorAll('script[src],link[rel="stylesheet"]');
    if (!els.length) return false;
    var done = {};
    try {
      performance.getEntriesByType('resource').forEach(function (r) {
        if (r.responseEnd > 0) done[r.name] = 1;
      });
    } catch (e) { }
    for (var i = 0; i < els.length; i++) {
      var u = els[i].src || els[i].href;
      if (u && !done[u]) return true;
    }
    return false;
  }

  /* 只补下载「触发过 error 事件」的脚本，最多 3 个。别顺手重插所有 script：
     正常在飞的脚本被插第二次会重复执行，等于把应用跑两遍。 */
  function softRetry() {
    if (!failedSrc.length) return;
    var seen = {}, n = 0;
    failedSrc.slice().forEach(function (u) {
      if (n >= 3 || seen[u]) return;
      seen[u] = 1; n++;
      var s = document.createElement('script');
      s.src = u + (u.indexOf('?') < 0 ? '?' : '&') + 'r=' + Date.now();
      s.async = false;
      try { (document.head || document.documentElement).appendChild(s); } catch (e) { }
    });
  }

  timer = setTimeout(show, MIN_SHOW);
  /* 极端快缓存：脚本执行时正文已经在了，不会再有 DOM 变化来触发 observer。 */
  setTimeout(function () { if (contentReady()) hide(); }, MIN_SHOW + 100);
  var retryTries = 0;
  retryTimer = setTimeout(function checkStall() {
    if (!shown) return;
    var first = true;
    try { first = !sessionStorage.getItem(RETRY_KEY); } catch (e) { }
    if (!first) return;
    /* 资源还在下：等它，最多再等 4 轮（≈20s）；到点仍没下完说明网太差，
       不抢跑，把「重新加载 / 继续等待」留给用户。 */
    if (stillDownloading()) {
      if (retryTries < 4) { retryTries++; retryTimer = setTimeout(checkStall, 5000); }
      return;
    }
    var offlineNow = false;
    try { offlineNow = navigator.onLine === false; } catch (e) { }
    if (offlineNow || hardFail >= 2) { fallback(); return; }
    /* 2026-12-07：这里原先到点直接 location.reload()，弱网冷加载会「自己闪一下」——
       用户正看着骨架、或已经在草稿板上写了两笔，整页被重载抹掉，而且重载本身
       再吃一遍 1.5s 的文档延迟。改成两步：
         1) 先软重试：只补下载「确实报错」的脚本（带 ?r= 绕缓存），不动已渲染内容；
            报错的脚本重新插入是安全的，正常加载的脚本一个都不碰，不会重复执行。
         2) 2 秒内正文还没出来，把「重新加载 / 继续等待」交给用户点，
            页面不再自作主张刷新。 */
    try { sessionStorage.setItem(RETRY_KEY, '1'); } catch (e) { }
    var hintEl = el.querySelector('.tdbs-hint');
    if (hintEl) hintEl.textContent = T('加载有点慢，正在补下没到的那部分…', 'Still loading — refetching what did not arrive…');
    softRetry();
    setTimeout(function () {
      if (!shown) return;
      var h = el.querySelector('.tdbs-hint');
      if (h) h.textContent = T('这一页还没加载完。点「重新加载」再试一次，或者继续等。',
        'This page has not finished loading. Reload to try again, or keep waiting.');
      fallback();
    }, 2000);
  }, 9000);
  slowTimer = setTimeout(function () { if (shown) fallback(); }, GIVE_UP);

  /* 2026-12-02：td:apps-ready 只是「脚本挂上了」，题库还没解析完；原先一听这个事件
     就撤骨架，线上出现「骨架没了、正文还没来、只剩一行裸文字正在载入题库…」的中间态。
     现在只认「正文视图真的有字」，由下面的 MutationObserver 统一裁决。 */
  /* 兜底：有些页面不走 big-store（比如直接打开静态页），内容一出现也撤 */
  /* 模考页用 html.td-preload 把正文整体藏起来，等题库到位再一次性显出来。
     这期间 main 的静态文字仍然能被 innerText 读到，不能据此撤骨架，否则
     慢网下会出现「骨架没了、正文还被 td-preload 藏着」的纯黑屏。 */
  function contentReady() {
    if (!shown) return false;
    /* 样式没生效前绝不放行：否则整页先按无样式排版（零 margin、单列），
       CSS 一到再重排，慢网实测 CLS 高达 0.85。styles-loader 会广播就绪。 */
    if (window.__TD_STYLES_READY === false) return false;
    var gated = document.documentElement.classList.contains('td-preload');
    /* 模考页的门控由 renderIntro 撤，骨架必须等它；练习/错题/记录/讲义
       没有自己的撤除点，正文一有字就由这里连门控一起撤，避免页脚先露出来
       再被正文推走（Lighthouse CLS）。 */
    if (gated && path.indexOf('exam') >= 0) return false;
    /* 练习页的「讲义复习」板先画 4 条降级磁贴，112KB 数据到齐后还会重画；
       那时撤门控，页脚会先露出来再被整块讲义列表推走。等数据落位再放行。 */
    if (gated && path.indexOf('drill') >= 0) {
      try {
        if (new URLSearchParams(location.search).get('board') === 'jiangyi') {
          var jyReady = !!(window.TD_JY && document.querySelector('#boardPanel .tile-group'));
          var jyFailed = document.body && document.body.getAttribute('data-jy-fallback') === '1';
          if (!jyReady && !jyFailed) return false;
        }
      } catch (e) { }
    }
    /* 练习页有多个并列主视图，未激活的兄弟视图里还嵌着 <main>；
       只看 main:not([hidden]) 会命中隐藏父级里的子 main，骨架提前撤掉，
       然后从板块列表整体跳到答题页（实测 CLS 0.62）。这里只认真正激活的视图。 */
    /* 错题页的 h1、工具栏、页脚都是静态的，main.textContent 会提前超过 30 字，
       骨架先撤、#wrongList 还是空的，首帧只剩标题和空白卡。等 render() 落位。 */
    if (path.indexOf('wrong') >= 0) {
      if (!document.body || !document.body.classList.contains('wrong-ready')) return false;
      if (!document.querySelector('#wrongList .wrong-empty,#wrongList .wrong-card,#wrongList .wrong-unit')) return false;
    }
    if (path.indexOf('drill') >= 0) {
      var ids = ['questionView', 'resultView', 'checkView', 'selectView', 'specialView'];
      var active = null;
      for (var vi = 0; vi < ids.length; vi++) {
        var v = document.getElementById(ids[vi]);
        /* 门控期间 body * 是 visibility:hidden，innerText 会返回空；必须用 textContent，
           否则练习页会永远等不到放行，骨架卡死。 */
        if (v && !v.hidden && (v.textContent || '').trim().length > 30) { active = v; break; }
      }
      if (!active) return false;
    } else {
      /* 其他页面：导航栏、页脚这些静态骨架很早就有了，拿整页文字判断会误判；
         只认祖先链上没有 hidden 的 main。 */
      var mains = document.querySelectorAll('main');
      var hasVisibleMain = false;
      for (var mi = 0; mi < mains.length; mi++) {
        var n = mains[mi], hiddenUp = false;
        for (var a = n; a; a = a.parentElement) { if (a.hidden) { hiddenUp = true; break; } }
        if (!hiddenUp && (n.textContent || '').trim().length > 30) { hasVisibleMain = true; break; }
      }
      if (!hasVisibleMain) return false;
    }
    /* 3G 实测：styles.css 走 media=print 异步加载，样式未生效就撤门控，正文
       会以「无样式块」露一下（#appnav 53→123→53、drill 一次 0.22 CLS）。 */
    if (gated) {
      var styleOk = true;
      try {
        var ln = document.querySelector('link[data-td-async-style]');
        styleOk = !(ln && ln.media === 'print');
      } catch (e) { styleOk = true; }
      if (!styleOk) return false;
    }
    if (gated) document.documentElement.classList.remove('td-preload');
    return true;
  }
  /* 样式就绪本身不一定改 DOM；单独监听，避免正文早到却被门控永远锁住。 */
  try { window.addEventListener('td:styles-ready', function () { if (contentReady()) hide(); }); } catch (e) { }
  mo = new MutationObserver(function () { if (contentReady()) hide(); });
  try { mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true }); } catch (e) { }
  /* td-preload 是 class 变化，不属于 childList；单独盯 html 的 class，
     模考内容真正放出来后立刻撤骨架。 */
  try {
    document.addEventListener('td:style-ready', function () { if (contentReady()) hide(); });
  } catch (e) { }
  moClass = new MutationObserver(function () { if (contentReady()) hide(); });
  try { moClass.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); } catch (e) { }
})(window);
