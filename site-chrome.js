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
    try {
      if (window.TDI18n && typeof window.TDI18n.get === 'function') return TDI18n.get() === 'en';
    } catch (e) {}
    try {
      var lang = localStorage.getItem('tdsat_lang') || (document.documentElement.getAttribute('lang') || '').toLowerCase();
      return /^en/.test(lang);
    } catch (e) { return false; }
  }
  function T(zh, en) { return isEn() ? en : zh; }

  /* 模考页没有站点页脚，开场页补一行法律/反馈入口。 */
  function legalRow() {
    /* 只有模考页没有站点页脚（site-chrome 主动跳过），才需要这行补救入口；
       单元抽查页有完整页脚，别重复摆一份。用 query 判断，不依赖业务脚本
       延迟添加的 is-mock 类，避免 site-chrome 先跑时误判。 */
    if (new URLSearchParams(location.search).get('mode') !== 'mock') return;
    var intro = document.querySelector('#stage-intro .exam-start-main');
    if (!intro || intro.querySelector('.exam-legal-row')) return;
    var row = document.createElement('p');
    row.className = 'exam-legal-row';
    row.innerHTML =
      '<button type="button" class="exam-legal-link" id="btnExamFeedback" data-td-feedback-open="1">' + T('意见反馈', 'Feedback') + '</button>' +
      '<a href="privacy.html" target="_blank" rel="noopener noreferrer">' + T('隐私说明', 'Privacy') + '</a>' +
      '<a href="terms.html" target="_blank" rel="noopener noreferrer">' + T('使用条款', 'Terms') + '</a>' +
      '<a href="licenses.html" target="_blank" rel="noopener noreferrer">' + T('开源许可', 'Licenses') + '</a>';
    intro.appendChild(row);
    var fb = row.querySelector('#btnExamFeedback');
    if (fb) {
      fb.addEventListener('click', function () {
        if (window.TDFeedback && typeof window.TDFeedback.open === 'function') {
          window.TDFeedback.open();
          return;
        }
        window.open('https://github.com/TimNotCook/SAT-Math/issues', '_blank', 'noopener,noreferrer');
      });
    }
  }
  window.addEventListener('td-lang-change', function () {
    var old = document.querySelector('.exam-legal-row');
    if (old) old.remove();
    legalRow();
    /* 页脚/跳过链接是后注入的，i18n 就地换文本时不会碰到它们；
       不重建会一半英文一半中文。 */
    var f = document.getElementById('tdSiteFoot');
    if (f) { f.remove(); footer(); }
    var s = document.getElementById('tdSkip');
    if (s) { s.remove(); skip(); }
  });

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
          '<a href="licenses.html">' + T('开源许可', 'Licenses') + '</a>' +
          '<span class="tdf-br" aria-hidden="true"></span>' +
          '<a href="https://github.com/TimNotCook/SAT-Math" target="_blank" rel="noopener noreferrer">GitHub</a>' +
          '<a href="https://github.com/TimNotCook/SAT-Math/issues" target="_blank" rel="noopener noreferrer">' + T('反馈', 'Feedback') + '</a>' +
        '</nav>' +
        '<div class="tdf-legal">© ' + YEAR + ' SAT Math. ' +
          T('独立练习工具，与 College Board 无隶属关系，也不代表其官方命题。',
            'Independent practice tool. Not affiliated with or endorsed by College Board.') +
        '</div>' +
      '</div>';
    document.body.appendChild(f);
  }

  function notice() {
    /* 原来这里直接读未定义的 EN，notice.json 一旦 active=true 就抛
       ReferenceError，公告静默消失；语言运行时可变，所以每次重新取。 */
    fetch('notice.json?cb=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (n) {
        if (!n || !n.active) return;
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
          var a = document.createElement('a');
          a.href = n.href;
          a.textContent = EN ? 'Details' : '查看详情';
          if (/^https?:/.test(n.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
          bar.appendChild(a);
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

  function skip() {
    if (document.getElementById('tdSkip')) return;
    var main = document.querySelector('main:not([hidden])');
    if (!main) return;
    if (!main.id) main.id = 'main-content';
    var a = document.createElement('a');
    a.id = 'tdSkip';
    a.className = 'td-skip';
    a.href = '#' + main.id;
    a.textContent = T('跳到主要内容', 'Skip to content');
    document.body.insertBefore(a, document.body.firstChild);
  }

  /* 页脚等正文就绪再挂：业务脚本还在加载时，视图是 hidden 的，
     页脚会被顶到页面中段，看起来像“排版坏了”。 */
  function boot() {
    /* 页脚吸底的前提是 body 是 flex 列（styles.css 里 body.site-shell 那组规则）。
       以前只有 drill/wrong 的 HTML 手写了这个类，about/terms/404 没有，
       于是同样一条页脚在这几页会悬在屏幕中段。类由注入方自己加，页面不用记。 */
    if (document.body && !document.body.classList.contains('is-mock')) {
      document.body.classList.add('site-shell');
    }
    skip();
    setTimeout(skip, 2500);
    legalRow();
    var done = false;
    function once() { if (done) return; done = true; footer(); }
    /* 法务/404 这类静态页没有 data-td-app，等不到 td:apps-ready；
       要是还硬等 2.5 秒，页脚会先消失再突然出现。没有应用脚本就立刻挂。 */
    if (!document.querySelector('script[data-td-app]')) once();
    document.addEventListener('td:apps-ready', once, { once: true });
    setTimeout(once, 2500);
    notice();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})(window);
