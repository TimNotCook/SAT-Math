/* styles-loader.js — 无内联 onload 的异步样式启用器
   为什么要有它：styles.css 用 media="print" 先让首屏骨架立即绘制，加载完再切成 all。
   旧写法靠 <link> 的 onload/onerror 内联属性；CSP 加 script-src-attr 'none' 后，
   这类内联事件属性会被浏览器直接拦掉，页面会一直停在打印样式。
   这里只接管 media 与异常放行；td-preload 的正片放行仍交给 boot-skeleton / exam.js，
   避免样式一到就把骨架后面的正文提前露出来，重新引入 CLS。 */
(function () {
  'use strict';
  function show(link) {
    try { link.media = 'all'; } catch (e) {}
    /* 样式真正生效的时刻要广播：骨架只靠 DOM mutation 判断正文就绪，
       而媒体切换不产生 mutation，弱网下会漏掉，骨架就一直捂着正文。 */
    try { document.dispatchEvent(new Event('td:style-ready')); } catch (e) { }
  }
  function fail(link) {
    show(link);
    /* CSS 404/断网时不能把整页锁到 8 秒超时；先撤门控让人看到可读内容。 */
    try { document.documentElement.classList.remove('td-preload'); } catch (e) {}
  }
  function bind(link) {
    if (link.sheet) { show(link); return; }
    link.addEventListener('load', function () { show(link); }, { once: true });
    link.addEventListener('error', function () { fail(link); }, { once: true });
  }
  var links = document.querySelectorAll('link[data-td-async-style]');
  for (var i = 0; i < links.length; i++) bind(links[i]);
  /* 网络异常时也不要把页面永久锁在打印样式；4 秒后只切 media，不抢先撤门控。 */
  setTimeout(function () {
    for (var j = 0; j < links.length; j++) show(links[j]);
  }, 4000);
})();
