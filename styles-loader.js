/* styles-loader.js — 无内联 onload 的异步样式启用器
   为什么要有它：styles.css 用 media="print" 先让首屏骨架立即绘制，加载完再切成 all。
   旧写法靠 <link> 的 onload/onerror 内联属性；CSP 加 script-src-attr 'none' 后，
   这类内联事件属性会被浏览器直接拦掉，页面会一直停在打印样式。
   这里只接管 media 与异常放行；td-preload 的正片放行仍交给 boot-skeleton / exam.js，
   避免样式一到就把骨架后面的正文提前露出来，重新引入 CLS。 */
(function () {
  'use strict';
  /* 样式是否真的生效：boot-skeleton / exam.js 只有拿到这个信号才撤首屏门控。
     慢网下 CSS 比业务脚本晚到，提前放行会让整页先以无样式排版出现，
     样式一到再整体重排，实测 CLS 0.25~0.85。 */
  window.__TD_STYLES_READY = false;
  function markReady() {
    if (window.__TD_STYLES_READY === true) return;
    window.__TD_STYLES_READY = true;
    try { window.dispatchEvent(new CustomEvent('td:styles-ready')); } catch (e) { }
  }
  function show(link) {
    try { link.media = 'all'; } catch (e) {}
    /* 样式真正生效的时刻要广播：骨架只靠 DOM mutation 判断正文就绪，
       而媒体切换不产生 mutation，弱网下会漏掉，骨架就一直捂着正文。 */
    try { document.dispatchEvent(new Event('td:style-ready')); } catch (e) { }
  }
  function fail(link) {
    show(link);
    /* CSS 404/断网时不能把整页锁到 8 秒超时；先撤门控让人看到可读内容。
       HTML 内联的深色底会让默认黑字变成黑压黑，CSS 既然确定失败就退回白底黑字。 */
    try {
      document.documentElement.classList.add('td-style-failed');
      document.documentElement.style.background = '#fff';
      if (document.body) {
        document.body.style.background = '#fff';
        document.body.style.color = '#111';
      }
    } catch (e) {}
    try { document.documentElement.classList.remove('td-preload'); } catch (e) {}
  }
  function sheetReady(link) {
    try { return !!(link.sheet && link.sheet.cssRules && link.sheet.cssRules.length > 0); } catch (e) { return false; }
  }
  function bind(link) {
    if (sheetReady(link)) { show(link); markReady(); return; }
    link.addEventListener('load', function () { show(link); markReady(); }, { once: true });
    link.addEventListener('error', function () {
      /* CSS 彻底失败时不能再等：标记成失败，门控放行，至少让内容可读。 */
      window.__TD_STYLES_READY = 'failed';
      try { window.dispatchEvent(new CustomEvent('td:styles-ready')); } catch (e) { }
      fail(link);
    }, { once: true });
  }
  var links = document.querySelectorAll('link[data-td-async-style]');
  for (var i = 0; i < links.length; i++) bind(links[i]);
  /* 网络异常时也不要把页面永久锁在打印样式。样式表对象存在但 0 条规则，
     说明请求已经失败（部分浏览器仍给一个空 sheet）；这时直接走可读兜底，
     不能把一个无样式的黑底页面放出来。还没拿到 sheet 的继续等 load/error。 */
  setTimeout(function () {
    for (var j = 0; j < links.length; j++) {
      if (sheetReady(links[j])) { show(links[j]); markReady(); continue; }
      var empty = false;
      try { empty = !!(links[j].sheet && links[j].sheet.cssRules && links[j].sheet.cssRules.length === 0); } catch (e) { empty = true; }
      if (empty) {
        window.__TD_STYLES_READY = 'failed';
        try { window.dispatchEvent(new CustomEvent('td:styles-ready')); } catch (e) { }
        fail(links[j]);
      }
    }
  }, 4000);
})();
