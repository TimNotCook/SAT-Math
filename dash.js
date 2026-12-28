/* TD 练习名单排版层：把练习落地页的板块磁贴排成安静、宽敞的单列清单。
   只读原面板上的文字与链接，不改业务脚本；侧栏保持原生导航，不再注入任何统计卡片。 */
(function () {
  'use strict';
  var doc = document, win = window;

  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function isEn() {
    try {
      var i = win.TDI18n;
      if (i && typeof i.get === 'function' && i.get() === 'en') return true;
    } catch (e) { }
    try { if ((localStorage.getItem('tdsat_lang') || '').toLowerCase().indexOf('en') === 0) return true; } catch (e) { }
    try {
      var h = doc.documentElement;
      return /^en/.test(String(h.getAttribute('lang') || '').toLowerCase()) || h.getAttribute('data-lang') === 'en';
    } catch (e) { return false; }
  }
  function T(zh, en) { return isEn() ? en : zh; }

  function statsFor(href) {
    try {
      var u = new URL(href, location.href);
      if (/jiangyi\.html$/.test(u.pathname)) {
        var J = win.TD_JY, b = u.searchParams.get('b'), sec = u.searchParams.get('s');
        if (J && b && sec && J.stats) {
          var j = J.stats(b, sec);
          if (j && j.total) return { total: j.total, answered: j.answered, wrong: Math.max(0, j.answered - j.correct), percent: Math.round(j.answered / j.total * 100) };
        }
        return null;
      }
      var A = win.TD_APP, sid = u.searchParams.get('sec');
      if (A && sid && A.stats) {
        var s = A.stats(sid);
        if (s && s.total) return { total: s.total, answered: s.answered, wrong: Math.max(0, s.wrong), percent: s.percent || 0 };
      }
    } catch (e) { }
    return null;
  }

  function drillSig(board, panel, lang) {
    var resume = $('#resumeSlot .drill-resume');
    return [lang, board, panel.innerHTML, resume ? resume.getAttribute('href') : ''].join('§');
  }

  function buildDrill() {
    var view = document.getElementById('selectView');
    if (!view) return;
    var inner = view.querySelector('.drill-select-inner');
    var boardNav = document.getElementById('boardNav');
    var panel = document.getElementById('boardPanel');
    if (!inner || !boardNav || !panel) return;
    var activeEl = boardNav.querySelector('.entry-tile.on');
    var board = activeEl ? activeEl.getAttribute('data-board') : 'unit';
    var lang = isEn() ? 'en' : 'zh';
    var sig = drillSig(board, panel, lang);
    var root = inner.querySelector('.dk-root');
    if (root && root.getAttribute('data-sig') === sig) { view.classList.add('dk-on'); return; }
    if (!root) {
      root = doc.createElement('div');
      root.className = 'dk-root';
      inner.appendChild(root);
    }
    var titleEl = document.getElementById('boardTitle');
    var title = titleEl ? titleEl.textContent : T('题目练习', 'Practice');
    var resumeEl = $('#resumeSlot .drill-resume');
    var resumeHref = resumeEl ? resumeEl.getAttribute('href') : '';
    var resumeTxt = resumeEl ? (resumeEl.textContent || '').replace(/\s+/g, ' ').trim() : '';

    var tabs = $$('.entry-tile', boardNav).map(function (b) {
      var k = b.getAttribute('data-board'), on = k === board;
      return '<button type="button" role="tab" class="dk-tab' + (on ? ' on' : '') + '" data-dk-board="' + esc(k) + '" aria-selected="' + (on ? 'true' : 'false') + '">' + esc((b.querySelector('b') || b).textContent) + '</button>';
    }).join('');

    /* 原面板顶部状态条（离线未下载 / 题库降级）照搬，信息一条不丢。 */
    var notices = '';
    Array.prototype.forEach.call(panel.children, function (ch) {
      if (ch.classList && ch.classList.contains('tile-group')) return;
      notices += '<div class="dk-notice" role="status">' + ch.innerHTML + '</div>';
    });

    var groups = '';
    $$('.tile-group', panel).forEach(function (g) {
      var gh = g.querySelector('.drill-group-h');
      var head = gh ? gh.textContent : '';
      var rows = '';
      $$('.tile-section', g).forEach(function (t) {
        var a = t.tagName === 'A';
        var href = a ? t.getAttribute('href') : '';
        var codeEl = t.querySelector('.tile-code'), nameEl = t.querySelector('.tile-name');
        var code = codeEl ? codeEl.textContent : '', name = nameEl ? nameEl.textContent : '';
        var stEl = t.querySelector('.tile-state');
        var stTxt = stEl ? stEl.textContent : '';
        var empty = t.getAttribute('data-empty') === '1';
        var st = (!empty && href) ? statsFor(href) : null;
        var cls = 'dk-row' + (a ? '' : ' is-empty') + (t.classList.contains('is-done') ? ' is-done' : (t.classList.contains('is-active') ? ' is-active' : ''));
        var tagTxt = stTxt || (empty ? T('待录入', 'Pending') : '');
        var tag = tagTxt ? '<span class="dk-tag">' + esc(tagTxt) + '</span>' : '';
        var statTxt = '';
        if (st) statTxt = st.answered > 0 ? (st.answered + ' / ' + st.total) : T(st.total + ' 题', st.total + ' questions');
        else if (!empty && stTxt) statTxt = '';
        var stat = statTxt ? '<span class="dk-meta">' + esc(statTxt) + '</span>' : '';
        var extraAttr = (a && t.getAttribute('data-result') === '1' ? ' data-result="1"' : '') +
          (t.getAttribute('data-sec') ? ' data-sec="' + esc(t.getAttribute('data-sec')) + '"' : '');
        var innerHtml = '<span class="dk-main"><b class="dk-code">' + esc(code) + '</b><span class="dk-name">' + esc(name) + '</span>' + tag + '</span>' + stat;
        var attrs = a ? ' href="' + esc(href) + '"' + extraAttr : ' aria-disabled="true"';
        rows += '<' + (a ? 'a' : 'div') + ' class="' + cls + '"' + attrs + '>' + innerHtml + '</' + (a ? 'a' : 'div') + '>';
      });
      if (!rows) {
        var e = g.querySelector('.empty');
        rows = '<div class="dk-group-empty">' + (e ? e.innerHTML : '') + '</div>';
      }
      groups += '<section class="dk-group"><h2 class="dk-group-h">' + esc(head) + '</h2>' + rows + '</section>';
    });

    var resumeHtml = resumeHref
      ? '<a class="dk-resume" href="' + esc(resumeHref) + '"><span class="dk-resume-k">' + T('继续上次', 'Continue') + '</span><span class="dk-resume-t">' + esc(resumeTxt) + '</span><span class="dk-resume-arrow" aria-hidden="true">→</span></a>'
      : '';
    root.innerHTML =
      '<div class="dk-head"><h1 class="dk-title" id="dkTitle">' + esc(title) + '</h1><div class="dk-tabs" role="tablist" aria-label="' + T('练习类型', 'Practice boards') + '">' + tabs + '</div></div>' +
      notices + resumeHtml + '<div class="dk-groups">' + groups + '</div>';
    root.setAttribute('data-sig', sig);
    view.classList.add('dk-on');

    $$('.dk-tab', root).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.getAttribute('data-dk-board');
        var orig = boardNav.querySelector('.entry-tile[data-board="' + k + '"]');
        if (orig) orig.click();
      });
    });
  }

  function teardown() {
    $$('.dk-root, .dk-rail-extra, .rail-hero').forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    var v = document.getElementById('selectView');
    if (v) v.classList.remove('dk-on');
  }

  function sync(ankiOn) {
    try {
      if (!doc.body) return;
      if (!ankiOn) { teardown(); return; }
      /* 清掉旧版仪表盘可能残留在 DOM 里的统计块，侧栏只保留导航。 */
      $$('.dk-rail-extra, .rail-hero').forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
      if (doc.body.classList.contains('shell-drill')) {
        var sv = document.getElementById('selectView');
        if (sv && !sv.hidden) buildDrill();
      }
    } catch (e) { }
  }

  win.TD_DASH = { sync: sync, teardown: teardown };
})();
