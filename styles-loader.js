/* styles-loader.js — 无内联 onload 的异步样式启用器
   为什么要有它：styles.css 用 media="print" 先让首屏骨架立即绘制，加载完再切成 all。
   旧写法靠 <link> 的 onload/onerror 内联属性；CSP 加 script-src-attr 'none' 后，
   这类内联事件属性会被浏览器直接拦掉，页面会一直停在打印样式或 td-preload 遮罩。
   这里用同源脚本接管：已经加载完的立即切换，没加载完的监听 load/error；4 秒兜底。 */
(function () {
  'use strict';
  function reveal(link) {
    try { link.media = 'all'; } catch (e) {}
    try { document.documentElement.classList.remove('td-preload'); } catch (e) {}
  }
  function bind(link) {
    if (link.sheet) { reveal(link); return; }
    link.addEventListener('load', function () { reveal(link); }, { once: true });
    /* CSS 404/断网时别让 td-preload 把整页锁到 8 秒超时；先放行骨架下的内容。 */
    link.addEventListener('error', function () { reveal(link); }, { once: true });
  }
  var links = document.querySelectorAll('link[data-td-async-style]');
  for (var i = 0; i < links.length; i++) bind(links[i]);
  /* 网络异常时也不要把页面永久锁在打印样式；4 秒后无条件放行。 */
  setTimeout(function () {
    for (var j = 0; j < links.length; j++) reveal(links[j]);
  }, 4000);
})();
