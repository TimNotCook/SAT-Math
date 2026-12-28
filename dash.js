/* TD 仪表盘排版层（非做题页 Anki 风仪表盘；仅在 body.ui-anki 激活时渲染，做题页零 DOM）。
   侧栏：大指标 hero + 两列导航 + 快捷入口 + 掌握圆环 + 近 14 天柱图；练习落地页：把板块磁贴
   重排成 DECK 式清单（板块 / 进度 / 已做 / 错题 / 题数）+ 底部两张统计卡。只读数据、不改业务脚本。 */
(function () {
  'use strict';
  var doc = document, win = window;
  var raf = 0;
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

  /* ---------- 数据（只读 localStorage / TD_APP，不写任何业务状态） ---------- */
  function parseJSON(k, fb) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? fb : v; } catch (e) { return fb; }
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dayKey(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function startOfDay(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function flag(v) { return v === true || String(v).trim().toLowerCase() === 'true' ? true : (v === false || String(v).trim().toLowerCase() === 'false' ? false : null); }

  function collect() {
    var secs = null;
    try { if (win.TD_APP && win.TD_APP.state && win.TD_APP.state.sections) secs = win.TD_APP.state.sections; } catch (e) { }
    if (!secs || !Object.keys(secs).length) {
      var raw = parseJSON('tdsat_app_v1', {});
      secs = (raw && raw.sections && typeof raw.sections === 'object') ? raw.sections : {};
    }
    var answered = 0, correct = 0, wrong = 0, fixed = 0, byDay = {};
    Object.keys(secs).forEach(function (id) {
      var s = secs[id]; if (!s || typeof s !== 'object') return;
      var ans = s.answers || {}, wl = s.wrongLog || {};
      if (!ans || typeof ans !== 'object') return;
      Object.keys(ans).forEach(function (qid) {
        var a = ans[qid]; if (!a || typeof a !== 'object') return;
        if (a.v == null || String(a.v).trim() === '') return;
        answered++;
        var c = flag(a.correct);
        var inLog = wl && Object.prototype.hasOwnProperty.call(wl, qid);
        if (c === true) { if (inLog) fixed++; else correct++; }
        else if (c === false) wrong++;
        var ts = Number(a.ts);
        if (isFinite(ts) && ts > 0) { var k = dayKey(ts); byDay[k] = (byDay[k] || 0) + 1; }
      });
    });
    var results = parseJSON('tdsat_exam_suite_results_v1', []);
    if (!Array.isArray(results)) results = [];
    var valid = [];
    results.forEach(function (r) {
      if (!r || typeof r !== 'object' || r.void) return;
      var ts = Number(r.date);
      if (!isFinite(ts) || ts <= 0) return;
      valid.push(r);
      var k = dayKey(ts); byDay[k] = (byDay[k] || 0) + 1;
    });
    valid.sort(function (a, b) { return Number(a.date) - Number(b.date); });
    var now = Date.now(), today = startOfDay(now), todayKey = dayKey(today);
    var todayCount = byDay[todayKey] || 0;
    var streak = 0, d = today;
    if (!byDay[dayKey(d)]) d -= 86400000;
    while (byDay[dayKey(d)] > 0) { streak++; d -= 86400000; }
    return { secs: secs, answered: answered, correct: correct, wrong: wrong, fixed: fixed, byDay: byDay, todayCount: todayCount, streak: streak, results: valid };
  }

  /* ---------- 侧栏：hero + 快捷入口 + 掌握圆环 + 近 14 天柱图 ---------- */
  var QUICK = [
    { key: 'special', zh: '专项训练', en: 'Targeted', href: 'drill.html?board=special', tone: 'q-blue', ico: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>' },
    { key: 'jiangyi', zh: '讲义复习', en: 'Lecture', href: 'drill.html?board=jiangyi', tone: 'q-green', ico: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 18.5V5.5"/><path d="M8 7.5h8M8 11h5"/>' },
    { key: 'about', zh: '关于本站', en: 'About', href: 'about.html', tone: 'q-orange', ico: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".8" fill="currentColor" stroke="none"/>' },
    { key: 'feedback', zh: '意见箱', en: 'Feedback', href: 'https://github.com/TimNotCook/SAT-Math/issues', fb: 1, tone: 'q-pink', ico: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>' }
  ];
  var ringSegs = [];

  function quickHtml() {
    return QUICK.map(function (q) {
      var attrs = ' href="' + q.href + '"' + (q.fb ? ' target="_blank" rel="noopener noreferrer" data-td-feedback-open="1"' : '');
      return '<a class="dk-quick-a ' + q.tone + '"' + attrs + '>' +
        '<span class="dk-quick-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + q.ico + '</svg></span>' +
        '<span>' + T(q.zh, q.en) + '</span></a>';
    }).join('');
  }

  function ringHtml(D) {
    var C = 2 * Math.PI * 46;
    var segs = [
      { n: D.correct, cls: 'dk-arc-ok' },
      { n: D.fixed, cls: 'dk-arc-fix' },
      { n: D.wrong, cls: 'dk-arc-bad' }
    ];
    var total = D.answered || 0, off = 0, arcs = '';
    if (total > 0) {
      segs.forEach(function (s) {
        if (!s.n) return;
        var len = C * s.n / total;
        arcs += '<circle class="dk-arc ' + s.cls + '" cx="60" cy="60" r="46" fill="none" stroke-width="12" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 60 60)"/>';
        off += len;
      });
    }
    var legend = [
      { label: T('答对', 'Correct'), cls: 'dk-dot-ok', n: D.correct },
      { label: T('已订正', 'Fixed'), cls: 'dk-dot-fix', n: D.fixed },
      { label: T('错题', 'Mistakes'), cls: 'dk-dot-bad', n: D.wrong }
    ].map(function (x) {
      return '<div class="dk-lg"><i class="' + x.cls + '"></i><span>' + x.label + '</span><b>' + x.n + '</b></div>';
    }).join('');
    return '<div class="dk-rings">' +
      '<div class="dk-ring-wrap"><svg class="dk-ring" viewBox="0 0 120 120" aria-hidden="true">' +
      '<circle cx="60" cy="60" r="46" fill="none" stroke="var(--ak-track)" stroke-width="12"/>' + arcs + '</svg>' +
      '<div class="dk-ring-center"><b>' + total + '</b></div></div>' +
      '<div class="dk-legend">' + legend + '</div></div>';
  }

  function barsHtml(D) {
    var days = [], max = 1, today = startOfDay(Date.now());
    for (var i = 13; i >= 0; i--) {
      var k = dayKey(today - i * 86400000), n = D.byDay[k] || 0;
      days.push(n); if (n > max) max = n;
    }
    var bars = days.map(function (n) {
      var h = n > 0 ? Math.max(5, Math.round(n / max * 34)) : 2;
      return '<i class="' + (n > 0 ? 'on' : '') + '" style="height:' + h + 'px" title="' + n + '"></i>';
    }).join('');
    return '<div class="dk-bars" aria-hidden="true">' + bars + '</div>' +
      '<div class="dk-bars-x"><span>' + T('14 天前', '14 days ago') + '</span><span>' + T('今天', 'today') + '</span></div>';
  }

  function railSync(D) {
    var inner = $('#appnav .appbar-inner');
    if (!inner) return;
    var hero = inner.querySelector('.rail-hero');
    if (!hero) {
      hero = doc.createElement('div');
      hero.className = 'rail-hero';
      var head = inner.querySelector('.side-rail-head');
      if (head && head.parentNode) head.parentNode.insertBefore(hero, head.nextSibling);
      else inner.insertBefore(hero, inner.firstChild);
    }
    var heroSig = [isEn() ? 'en' : 'zh', D.answered].join('|');
    if (hero.getAttribute('data-sig') !== heroSig) {
      hero.setAttribute('data-sig', heroSig);
      hero.setAttribute('data-hero-lang', isEn() ? 'en' : 'zh');
      hero.innerHTML = '<div class="rail-hero-kicker">' + T('累计练习', 'TOTAL REVIEWED') + '</div>' +
        '<div class="rail-hero-row"><span class="rail-hero-num">' + D.answered + '</span><span class="rail-hero-unit">' + T('题', 'questions') + '</span></div>';
    }
    var extra = inner.querySelector('.dk-rail-extra');
    if (!extra) {
      extra = doc.createElement('div');
      extra.className = 'dk-rail-extra';
      var nav = inner.querySelector('.rail-nav');
      if (nav && nav.parentNode) nav.parentNode.insertBefore(extra, nav.nextSibling);
      else inner.appendChild(extra);
    }
    var extraSig = [isEn() ? 'en' : 'zh', D.answered, D.correct, D.fixed, D.wrong, D.streak, D.todayCount,
      Object.keys(D.byDay).map(function (k) { return k + ':' + D.byDay[k]; }).join(',')].join('|');
    if (extra.getAttribute('data-sig') !== extraSig) {
      extra.setAttribute('data-sig', extraSig);
      extra.innerHTML =
        '<div class="dk-rail-sec"><div class="dk-sec-h">' + T('快捷入口', 'READY TO GO') + '</div><div class="dk-quick">' + quickHtml() + '</div></div>' +
        '<div class="dk-rail-sec"><div class="dk-sec-h">' + T('掌握情况', 'ACTIVE CARDS') + '</div>' + ringHtml(D) + '</div>' +
        '<div class="dk-rail-sec dk-rail-prog"><div class="dk-sec-h"><span>' + T('进度', 'PROGRESS') + '</span><em>' + T(D.streak + ' 天连续', D.streak + ' day streak') + '</em></div>' + barsHtml(D) + '</div>';
    }
  }

  /* ---------- 练习落地页：DECK 式清单 + 统计卡 ---------- */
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

  function shortDate(ts) {
    var d = new Date(ts);
    return isEn() ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function scoreChart(D) {
    var X = win.TDExplain;
    var pts = [];
    D.results.forEach(function (r) {
      var s = X && X.scaledOf ? X.scaledOf(r) : (r.estimate && Number(r.estimate.scaled));
      if (isFinite(s) && s > 0) pts.push({ ts: Number(r.date), v: s });
    });
    var last = pts.length ? pts[pts.length - 1] : null;
    var big = last ? String(last.v) : '—';
    var W = 620, H = 150, baseY = 132, topY = 16;
    var vals = pts.slice(-10);
    var line = '', area = '', dots = '';
    if (vals.length) {
      var coords = vals.map(function (p, i) {
        var x = vals.length === 1 ? 40 : 20 + i * ((W - 40) / (vals.length - 1));
        var v = Math.max(200, Math.min(800, p.v));
        var y = baseY - (v - 200) / 600 * (baseY - topY);
        return [x, y];
      });
      line = coords.map(function (c, i) { return (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' ');
      area = line + ' L' + coords[coords.length - 1][0].toFixed(1) + ' ' + baseY + ' L' + coords[0][0].toFixed(1) + ' ' + baseY + ' Z';
      dots = coords.map(function (c) { return '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="3.2" fill="#33aebf"/>'; }).join('');
    } else {
      line = 'M 20 ' + baseY + ' L ' + (W - 20) + ' ' + baseY;
      area = line + ' L ' + (W - 20) + ' ' + baseY + ' L 20 ' + baseY + ' Z';
    }
    var l1 = vals.length ? shortDate(vals[0].ts) : shortDate(Date.now() - 6 * 86400000);
    var l2 = vals.length ? shortDate(vals[vals.length - 1].ts) : shortDate(Date.now());
    return '<div class="dk-card dk-card-chart">' +
      '<div class="dk-card-h"><span class="dk-card-kicker">' + T('模考成绩', 'TEST SCORES') + '</span>' +
      '<span class="dk-card-big"><b>' + big + '</b><small>' + (last ? T('最近一次', 'latest') : T('暂无记录', 'no tests yet')) + '</small></span></div>' +
      '<svg class="dk-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<defs><linearGradient id="dkArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#33aebf" stop-opacity=".22"/><stop offset="1" stop-color="#33aebf" stop-opacity="0"/></linearGradient></defs>' +
      '<line x1="20" y1="40" x2="' + (W - 20) + '" y2="40" stroke="var(--ak-grid)" stroke-width="1" stroke-dasharray="5 5"/>' +
      '<line x1="20" y1="86" x2="' + (W - 20) + '" y2="86" stroke="var(--ak-grid)" stroke-width="1" stroke-dasharray="5 5"/>' +
      '<line x1="20" y1="' + baseY + '" x2="' + (W - 20) + '" y2="' + baseY + '" stroke="var(--ak-axis)" stroke-width="1"/>' +
      '<path d="' + area + '" fill="url(#dkArea)"/>' +
      '<path d="' + line + '" fill="none" stroke="#33aebf" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' + dots + '</svg>' +
      '<div class="dk-chart-x"><span>' + l1 + '</span><span>' + l2 + '</span></div></div>';
  }

  function heatmap(D) {
    var today = startOfDay(Date.now());
    // Monday-start week, 53 columns ending with the week containing today.
    var dow = (new Date(today).getDay() + 6) % 7; // Mon=0..Sun=6
    var start = today - dow * 86400000 - 52 * 7 * 86400000;
    var cells = '', months = '', prevMon = -1, MON = T('1月', 'Jan') ? (isEn() ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] : ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']) : [];
    for (var col = 0; col < 53; col++) {
      var mon = start + col * 7 * 86400000;
      var m = new Date(mon).getMonth();
      var lbl = '';
      if (col === 0) lbl = MON[m];
      else if (m !== prevMon) lbl = MON[m];
      prevMon = m;
      months += '<span class="dk-hm-m">' + lbl + '</span>';
      for (var r = 0; r < 7; r++) {
        var ts = mon + r * 86400000;
        if (ts > today + 86400000) { cells += '<i class="dk-hm-c is-future"></i>'; continue; }
        var n = D.byDay[dayKey(ts)] || 0;
        var lv = n === 0 ? 0 : (n < 3 ? 1 : (n < 6 ? 2 : (n < 10 ? 3 : 4)));
        cells += '<i class="dk-hm-c lv' + lv + '"></i>';
      }
    }
    var wk = ['', T('一', 'Mon'), '', T('三', 'Wed'), '', T('五', 'Fri'), ''].map(function (s) { return '<span>' + s + '</span>'; }).join('');
    return '<div class="dk-card dk-card-heat">' +
      '<div class="dk-card-h"><span class="dk-card-kicker">' + T('练习活跃度', 'REVIEW ACTIVITY') + '</span>' +
      '<span class="dk-card-meta"><b>' + D.todayCount + '</b> ' + T('今日', 'Today') + ' · <b>' + D.streak + '</b> ' + T('天连续', 'day streak') + ' · ' + T('共 <b>' + D.answered + '</b> 题', '<b>' + D.answered + '</b> answered') + '</span></div>' +
      '<div class="dk-hm-wrap"><div class="dk-hm-wk">' + wk + '</div><div class="dk-hm-body"><div class="dk-hm-months">' + months + '</div><div class="dk-hm-grid">' + cells + '</div></div></div></div>';
  }

  function drillSig(board, panel, D, lang) {
    var resume = $('#resumeSlot .drill-resume');
    return [lang, board, panel, resume ? resume.getAttribute('href') : '', D.answered, D.correct, D.wrong, D.fixed,
      Object.keys(D.byDay).length, D.results.length, (D.results.length ? D.results[D.results.length - 1].date : '')].join('§');
  }

  function buildDrill(D) {
    var view = document.getElementById('selectView');
    if (!view) return;
    var inner = view.querySelector('.drill-select-inner');
    var boardNav = document.getElementById('boardNav');
    var panel = document.getElementById('boardPanel');
    if (!inner || !boardNav || !panel) return;
    var activeEl = boardNav.querySelector('.entry-tile.on');
    var board = activeEl ? activeEl.getAttribute('data-board') : 'unit';
    var lang = isEn() ? 'en' : 'zh';
    var sig = drillSig(board, panel.innerHTML, D, lang);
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

    /* 原面板顶部的提示条（离线未下载 / 题库降级说明）不能丢：原样搬到清单上方 */
    var notices = '';
    Array.prototype.forEach.call(panel.children, function (ch) {
      if (ch.classList && ch.classList.contains('tile-group')) return;
      notices += '<div class="dk-notice" role="status">' + ch.innerHTML + '</div>';
    });
    var groups = '', rowsN = 0, answeredN = 0, totalN = 0;
    $$('.tile-group', panel).forEach(function (g) {
      var gh = g.querySelector('.drill-group-h');
      var head = gh ? gh.textContent : '';
      var tiles = $$('.tile-section', g);
      var gTotal = 0, gAns = 0, rows = '';
      tiles.forEach(function (t) {
        var a = t.tagName === 'A';
        var href = a ? t.getAttribute('href') : '';
        var codeEl = t.querySelector('.tile-code'), nameEl = t.querySelector('.tile-name');
        var code = codeEl ? codeEl.textContent : '', name = nameEl ? nameEl.textContent : '';
        var stEl = t.querySelector('.tile-state');
        var stTxt = stEl ? stEl.textContent : '';
        var empty = t.getAttribute('data-empty') === '1';
        var st = (!empty && href) ? statsFor(href) : null;
        var pct = st ? st.percent : 0;
        if (st) { gTotal += st.total; gAns += st.answered; answeredN += st.answered; totalN += st.total; }
        rowsN++;
        var cls = 'dk-row' + (a ? '' : ' is-empty') + (t.classList.contains('is-done') ? ' is-done' : (t.classList.contains('is-active') ? ' is-active' : ''));
        /* 原始磁贴上的状态徽标（已完成 / 课外完成 / 进行中 / 待录入）照搬，信息不丢 */
        var tagTxt = stTxt || (empty ? T('待录入', 'Pending') : '');
        var tag = tagTxt ? '<span class="dk-tag">' + esc(tagTxt) + '</span>' : '';
        var extraAttr = (a && t.getAttribute('data-result') === '1' ? ' data-result="1"' : '') +
          (t.getAttribute('data-sec') ? ' data-sec="' + esc(t.getAttribute('data-sec')) + '"' : '');
        var statHtml = st
          ? '<span class="dk-prog"><span class="dk-track"><i style="width:' + pct + '%"></i></span><span class="dk-pct">' + (pct > 0 ? pct + '%' : '') + '</span></span>' +
            '<span class="dk-num dk-num-done">' + (st.answered > 0 ? st.answered : '') + '</span>' +
            '<span class="dk-num dk-num-wrong' + (st.wrong ? ' has' : '') + '">' + (st.wrong > 0 ? st.wrong : '') + '</span>' +
            '<span class="dk-num dk-num-total">' + st.total + '</span>'
          : '<span class="dk-prog"><span class="dk-track"><i style="width:0%"></i></span><span class="dk-pct"></span></span><span class="dk-num dk-num-done"></span><span class="dk-num dk-num-wrong"></span><span class="dk-num dk-num-total">—</span>';
        var innerHtml = '<span class="dk-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.2"/><path d="M9 8.5h6M9 12h6M9 15.5h3.5"/></svg></span>' +
          '<span class="dk-main"><b class="dk-code">' + esc(code) + '</b><span class="dk-name">' + esc(name) + '</span>' + tag + '</span>' + statHtml;
        var attrs = a ? ' href="' + esc(href) + '"' + extraAttr : ' aria-disabled="true"';
        rows += '<' + (a ? 'a' : 'div') + ' class="' + cls + '"' + attrs + '>' + innerHtml + '</' + (a ? 'a' : 'div') + '>';
      });
      var meta = tiles.length ? ('<span class="dk-group-meta">' + T(tiles.length + ' 个板块', tiles.length + ' sections') + (gTotal ? ' · ' + T('已做 ', 'done ') + gAns + ' / ' + gTotal : '') + '</span>') : '';
      groups += '<section class="dk-group"><h2 class="dk-group-h"><span>' + esc(head) + '</span>' + meta + '</h2>' + (rows || '<div class="dk-group-empty">' + (g.querySelector('.empty') ? g.querySelector('.empty').innerHTML : '') + '</div>') + '</section>';
    });

    var resumeHtml = resumeHref ? '<a class="dk-resume" href="' + esc(resumeHref) + '"><span class="dk-resume-k">' + T('上次练到', 'Last') + '</span><span class="dk-resume-t">' + esc(resumeTxt) + '</span></a>' : '';
    root.innerHTML =
      '<div class="dk-head"><h1 class="dk-title" id="dkTitle">' + esc(title) + '</h1><div class="dk-tabs" role="tablist" aria-label="' + T('练习类型', 'Practice boards') + '">' + tabs + '</div></div>' +
      notices + resumeHtml +
      '<div class="dk-thead" aria-hidden="true"><span class="dk-th-ic"></span><span class="dk-th-main">' + T('板块', 'SECTION') + '</span><span class="dk-th-prog">' + T('进度', 'PROGRESS') + '</span><span class="dk-th-num dk-th-done">' + T('已做', 'DONE') + '</span><span class="dk-th-num dk-th-wrong">' + T('错题', 'MISSED') + '</span><span class="dk-th-num dk-th-total">' + T('题数', 'TOTAL') + '</span></div>' +
      '<div class="dk-groups">' + groups + '</div>' +
      '<div class="dk-cards">' + scoreChart(D) + heatmap(D) + '</div>';
    root.setAttribute('data-sig', sig);
    view.classList.add('dk-on');

    // tab clicks → 原隐藏按钮（drill.js 自己重画列表）
    $$('.dk-tab', root).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var k = btn.getAttribute('data-dk-board');
        var orig = boardNav.querySelector('.entry-tile[data-board="' + k + '"]');
        if (orig) orig.click();
      });
    });
    // 题目卡片内点击不进隐藏旧面板：新行本身就是 <a href> 直达。
  }

  /* ---------- 总入口 ---------- */
  function teardown() {
    $$('.dk-root, .dk-rail-extra, .rail-hero').forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    var v = document.getElementById('selectView');
    if (v) v.classList.remove('dk-on');
  }

  function sync(ankiOn) {
    try {
      if (!doc.body) return;
      if (!ankiOn) { teardown(); return; }
      var D = collect();
      railSync(D);
      if (doc.body.classList.contains('shell-drill')) {
        var sv = document.getElementById('selectView');
        if (sv && !sv.hidden) buildDrill(D);
      }
    } catch (e) { }
  }

  win.TD_DASH = { sync: sync, teardown: teardown, _collect: collect };
})();
