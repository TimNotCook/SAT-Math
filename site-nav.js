/* TD SAT Math · 全站唯一导航
 *
 * 为什么单独一个文件：以前每个页面各自画一条导航（drill/wrong 用 app-core 的
 * nav() 渲染进 #appnav，exam 自己在 HTML 里写死一条 header，其余页面靠左侧
 * 216px 的 .site-rail），三条实现、三套高亮逻辑、三种宽度，最后的结果就是
 * 同一批链接在页面上出现两遍、换页时导航还会跳位。
 *
 * 现在只留一份：本文件按当前文件名 + ?mode 算出高亮项，渲染进 #appnav。
 * 任何页面只要有 <div id="appnav"></div> 加这一行脚本，就得到同一条导航；
 * 想把导航加进新页面，不需要懂 app-core。app-core 的 nav() 直接转调这里。
 */
(function () {
  'use strict';

  /* short 只在 ≤520 用：六个中文四字标签在 390 宽的一行里放不下，
     硬塞就是把第四项切掉半个字。两个字不是缩写，是同一个意思的口语版。 */
  var ITEMS = [
    { id: 'drill', label: '真题练习', short: '真题', href: 'drill.html' },
    { id: 'jiangyi', label: '讲义复习', short: '讲义', href: 'jiangyi.html' },
    { id: 'quiz', label: '单元抽查', short: '抽查', href: 'exam.html?mode=quiz&unit=1' },
    { id: 'wrong', label: '错题回顾', short: '错题', href: 'wrong.html' },
    { id: 'mock', label: '模考', short: '模考', href: 'exam.html?mode=mock' },
    { id: 'history', label: '模考记录', short: '记录', href: 'history.html' }
  ];
  var EN = false;
  try { EN = (localStorage.getItem('tdsat_lang') || document.documentElement.getAttribute('lang') || '').toLowerCase().indexOf('en') === 0; } catch (e) { }
  function T(zh, en) { return EN ? en : zh; }

  /* 当前页 → 高亮项。只认文件名，不认“谁调用了我”：同一页被不同入口打开，
     高亮必须一样，否则从错题本点进模考会出现两条同时高亮。 */
  function current() {
    var file = String(location.pathname).split('/').pop() || 'drill.html';
    var mode = new URLSearchParams(location.search).get('mode') || '';
    if (/^exam\.html?$/.test(file)) return mode === 'quiz' ? 'quiz' : 'mock';
    var map = { 'drill.html': 'drill', 'jiangyi.html': 'jiangyi', 'wrong.html': 'wrong', 'history.html': 'history' };
    return map[file] || '';
  }

  function render(forced) {
    var host = document.getElementById('appnav');
    if (!host) return false;
    var active = forced || current();
    host.innerHTML = '<header class="appbar"><div class="appbar-inner">' +
      '<a class="brand" href="drill.html"><b>SAT Math</b></a>' +
      '<nav class="mainnav" aria-label="' + T('主要功能', 'Main') + '">' +
      ITEMS.map(function (n) {
        var on = n.id === active;
        var full = T(n.label, ({ drill: 'Practice', jiangyi: 'Lessons', quiz: 'Unit Quiz', wrong: 'Mistakes', mock: 'Mock Test', history: 'History' })[n.id]);
        var brief = T(n.short, ({ drill: 'Drill', jiangyi: 'Notes', quiz: 'Quiz', wrong: 'Misses', mock: 'Mock', history: 'Log' })[n.id]);
        return '<a href="' + n.href + '"' + (on ? ' class="on" aria-current="page"' : '') + ' aria-label="' + full + '">' +
          '<span class="nav-full">' + full + '</span><span class="nav-short">' + brief + '</span></a>';
      }).join('') +
      '</nav>' +
      '<div class="appbar-actions" id="appbarActions">' +
      '<a class="appbar-exit" id="btnAppExit" href="drill.html" title="' + T('退出本模块，返回上一个页面', 'Leave this module') + '">' + T('退出', 'Exit') + '</a>' +
      '</div></div></header>';
    return true;
  }

  window.TD_NAV = { render: render, items: ITEMS, current: current };
  render();
})();
