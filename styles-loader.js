/* 异步样式启用器：styles.css 先以 media="print" 画骨架，加载后切 all。
   CSP 禁止内联 onload，这里接管 media 与失败兜底；骨架放行仍由 boot-skeleton/exam.js 控制。 */
(function () {
  'use strict';
  /* 样式就绪信号；提前放行会让无样式排版先出现，造成 CLS。 */
  window.__TD_STYLES_READY = false;
  var root = document.documentElement, body = document.body, cls = root.classList;
  function signal(state) {
    window.__TD_STYLES_READY = state;
    try { window.dispatchEvent(new CustomEvent('td:styles-ready')); } catch (e) { }
  }
  function markReady() {
    if (window.__TD_STYLES_READY === true) return;
    /* 4 秒兜底可能先写过白底黑字；CSS 晚到后必须把这些兜底痕迹撤掉，
       否则主题和版式会一直停在“加载失败”的样子。 */
    try {
      cls.remove('td-style-failed');
      root.style.background = '';
      body.style.background = '';
      body.style.color = '';
    } catch (e) {}
    signal(true);
  }
  function show(link) {
    try { link.media = 'all'; } catch (e) {}
    /* 媒体切换不产生 DOM mutation，广播给骨架判断正文就绪。 */
    try { document.dispatchEvent(new Event('td:style-ready')); } catch (e) { }
  }
  /* 一次网络抖动不该让整站永久失样式：带新 query 重取同一份 CSS（只补一次）。
     失败先放行可读内容，重试成功后 markReady 会撤掉兜底色，用户不必手动刷新。 */
  function retry(link) {
    try {
      var n = link.getAttribute('data-r'), h = link.getAttribute('href');
      if (n || !h) return;
      link.setAttribute('data-r', '1');
      link.setAttribute('href', h + (h.indexOf('?') < 0 ? '?' : '&') + 'r=' + Date.now());
      bind(link);
    } catch (e) { }
  }
  function fail(link) {
    signal('failed');
    show(link);
    /* 兜底色必须跟当前主题一致：暗色默认（站点默认 dark）时刷白底就是一次白闪，
       弱网下 4 秒兜底正好赶在样式到站前后，白闪尤为明显。 */
    try {
      var dark = (root.getAttribute ? root.getAttribute('data-theme') !== 'light' : false);
      cls.add('td-style-failed');
      root.style.background = dark ? '#0a0a0c' : '#fff';
      body.style.background = dark ? '#0a0a0c' : '#fff';
      body.style.color = dark ? '#e8e8ee' : '#111';
    } catch (e) {}
    try { cls.remove('td-preload'); } catch (e) {}
    retry(link);
  }
  function sheetReady(link) {
    try { return !!(link.sheet && link.sheet.cssRules && link.sheet.cssRules.length > 0); } catch (e) { return false; }
  }
  function bind(link) {
    if (sheetReady(link)) { show(link); markReady(); return; }
    link.addEventListener('load', function () { show(link); markReady(); }, { once: true });
    link.addEventListener('error', function () {
      /* CSS 彻底失败：标记失败，门控放行，至少让内容可读。 */
      fail(link);
    }, { once: true });
  }
  var links = document.querySelectorAll('link[data-td-async-style]');
  for (var i = 0; i < links.length; i++) bind(links[i]);
  /* 4 秒后仍拿不到可读 sheet：先给可读兜底；若 CSS 稍后到，markReady 会撤掉兜底。 */
  setTimeout(function () {
    for (var j = 0; j < links.length; j++) {
      if (sheetReady(links[j])) { show(links[j]); markReady(); }
      else fail(links[j]);
    }
  }, 4000);
})();
