/* TD SAT Math · Unit practice
   First screen is a short selection page. Questions only appear after a section
   is chosen. Practice mode never mounts Desmos. */
(function () {
  'use strict';
  var A = window.TD_APP, U = window.TD_UI;
  /* 云端/旧版可能把 submitted 写成字符串 'false'：truthy 会让练习页直接跳成绩页。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isTrueFlag(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  /* 加载失败兜底：题库或核心脚本缺失时给出明确的"刷新重试"横幅，
     绝不让页面停留在静默空白（所有视图保持 hidden）。 */
  var LOAD_RETRY_KEY = 'tdsat_load_retry_v1';
  function fatalLoadError() {
    /* 反馈：加载不出来，退出重进就好 —— 那是整页重载赌赢了一次竞态。
       这里直接替用户做一次自动重载，第二次还失败才出说明面板。 */
    try {
      if (!sessionStorage.getItem(LOAD_RETRY_KEY)) {
        sessionStorage.setItem(LOAD_RETRY_KEY, '1');
        setTimeout(function () { location.reload(); }, 500);
        return;
      }
    } catch (e) { }
    try {
      ['selectView', 'specialView', 'questionView', 'resultView'].forEach(function (id) {
        var e = document.getElementById(id); if (e) e.hidden = true;
      });
      var b = document.createElement('div');
      b.setAttribute('style', 'max-width:640px;margin:56px auto 0;padding:18px 22px;border:1px solid #e2e2e4;' +
        'border-radius:12px;font:14px/1.8 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#1d1d1f;background:#fff');
      var enMsg = false;
      try { enMsg = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); } catch (e) {}
      b.innerHTML = enMsg
        ? '<b style="font-size:15px">Question data did not load</b><br>' +
        'Check your connection, then <a href="drill.html" style="color:#1d4ed8;font-weight:700">reload</a>; ' +
        'force-refresh (Cmd+Shift+R) if it persists. If you are offline, complete the pack on the ' +
        '<a href="offline.html" style="color:#1d4ed8;font-weight:700">Offline page</a>.'
        : '<b style="font-size:15px">题目数据没有加载成功</b><br>' +
        '通常是网络中断或浏览器缓存了旧资源导致的。请先' +
        '<a href="drill.html" style="color:#1d4ed8;font-weight:700">刷新页面</a>重试；' +
        '若仍失败，请强制刷新（Mac：Cmd+Shift+R）清掉旧缓存后再试。' +
        '如果现在没网，可以到<a href="offline.html" style="color:#1d4ed8;font-weight:700">离线页</a>补全离线包。';
      document.body.insertBefore(b, document.body.firstChild);
    } catch (e) {}
  }
  if (!A || !U) { fatalLoadError(); return; }
  var esc = A.esc;
  /* 动态生成的 aria-label / 提示文案要走 i18n，否则英文界面下屏幕阅读器仍读中文。
     i18n.js 可能还没加载完（drill 首屏早于 i18n-en），取不到就退回中文，不阻塞。 */
  function AT(zh, en) {
    /* i18n.t(s) 只收一个中文串做字典翻译，第二参数会被丢掉 —— 传 (zh,en) 一直等于只传中文，
       英文界面下的 aria-label / toast 因此长期是中文。这里直接按界面语言选边；
       i18n.js 没加载完时看 <html data-lang/lang>，仍取不到再退回中文，不阻塞。 */
    try {
      var i18n = window.TDI18n;
      if (i18n && i18n.get) return (i18n.get() === 'en' && en) ? en : zh;
      var dl = document.documentElement.getAttribute('data-lang') || document.documentElement.lang || '';
      if (en && dl.indexOf('en') === 0) return en;
    } catch (e) {}
    return zh;
  }
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var resultSec = params.get('result') === '1' ? params.get('sec') : null;
  var inResultView = !!(resultSec && A.CATALOG[resultSec]);
  var inQuestionView = !inResultView && !!(params.get('sec') && A.CATALOG[params.get('sec')]);
  /* 错题本「订正本题」：整节已交卷，只放开这一题。 */
  var fixMode = params.get('fix') === '1';
  var fixToastShown = false;
  var PAGE_TITLE = 'SAT Math · 题目练习';

  var els = {
    selectView: $('selectView'), specialView: $('specialView'),
    questionView: $('questionView'), resultView: $('resultView'), checkView: $('checkView'),
    stageAnswer: $('stage-answer'),
    boardNav: $('boardNav'), boardPanel: $('boardPanel'),
    specialUnitPicker: $('specialUnitPicker'),
    specialList: $('specialList'), specialResumeSlot: $('specialResumeSlot'),
    resultTitle: $('resultTitle'), resultLead: $('resultLead'),
    resultAccuracy: $('resultAccuracy'), resultFraction: $('resultFraction'),
    resultRight: $('resultRight'), resultWrong: $('resultWrong'),
    resultBlank: $('resultBlank'), resultTotal: $('resultTotal'), resultMarked: $('resultMarked'),
    resultNotice: $('resultNotice'), resultNoticeText: $('resultNoticeText'),
    resultMissStrip: $('resultMissStrip'), resultMissLead: $('resultMissLead'), resultMissLinks: $('resultMissLinks'),
    resultList: $('resultList'), resultPracticeLink: $('resultPracticeLink'),
    resumeSlot: $('resumeSlot'),
    currentSection: $('currentSection'), save: $('saveStatus'), saveA11y: $('saveStatusA11y'),
    number: $('qNumber'), mark: $('btnMark'), markLabel: $('markLabel'),
    question: $('question'), stem: $('qStem'), answers: $('answerArea'),
    footerSection: $('footerSection'), position: $('questionPosition'),
    positionButton: $('btnQuestionNav'), previous: $('btnPrevious'), next: $('btnNext'),
    nav: $('questionNav'), navTitle: $('questionNavTitle'), grid: $('questionGrid'), finish: $('btnFinish'),
    checkKicker: $('checkKicker'), checkTitle: $('checkTitle'), checkLead: $('checkLead'),
    checkAnswered: $('checkAnswered'), checkUnanswered: $('checkUnanswered'), checkMarked: $('checkMarked'),
    checkGrid: $('checkGrid'), checkBack: $('btnCheckBack'), checkSubmit: $('btnCheckSubmit'),
    /* 专项训练官考面：上下文条 / 工具容器 / 时钟组 / 隐藏计时 */
    faceCtx: $('specialContext'), faceTools: $('specialTools'), faceSection: $('specialSection'),
    faceClockGroup: $('specialClockGroup'),
    clock: $('drillClock'), scratch: $('btnScratch'), reference: $('btnReference'),
    calculator: $('btnCalculator')
  };
  var RIGHT_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var WRONG_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  var BLANK_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
  var section = null, questions = [], index = 0, navOpener = null, selectedUnit = 1;

  function resultUrl(sec) {
    return 'drill.html?unit=' + A.UNIT_OF(sec) + '&sec=' + encodeURIComponent(sec) + '&result=1';
  }
  function boardUrl(sec) {
    if (sec && (A.isTopicSection(sec) || (A.isSpecialSection && A.isSpecialSection(sec)))) {
      return 'drill.html?board=special&unit=' + A.UNIT_OF(sec);
    }
    return 'drill.html?board=unit&unit=' + A.UNIT_OF(sec);
  }
  /* Shared "退出" control in the top bar. Hidden on the module landing page
     (there is nothing to exit to), visible everywhere deeper inside. */
  function setExit(href, show) {
    var b = document.getElementById('btnAppExit');
    if (!b) return;
    b.hidden = !show;
    if (href) b.href = href;
  }
  /* =====================================================================
     专项训练 = 官考做题面
     排查结论（2026-12-20）：官考答题态的皮肤是 styles.css 里 788 条以
     body.exam-page 作作用域写成的规则；把作用域改成 :is(.exam-page,.special-face)
     后，专项答题态只要满足三件事就「整页同一张皮」：
       ① body 上有 special-face；
       ② 有 #stage-answer（官方皮肤的 :has 钩子）—— drill.html 里已静态包好；
       ③ 上下文条结构照抄官考（退出 / 板块名 / 计时 / 工具）。
     所以这里只做状态开关与节点搬家：计算器 / 公式参考 / 草稿三个按钮整颗搬到官考
     工具条里，监听器跟着节点走，不复制一份逻辑；计时器搬进官考时钟组，倒计时仍由
     clockPaint 写同一个 #clockText（借官考的 id 规则拿 32px）。
     ===================================================================== */
  var faceOn = false, clockHome = null, faceBuilt = null, faceDetached = [];
  /* ============================================================
     「示范皮」增量层：作答反馈 / 每题耗时 / 做题轨迹 / 更多菜单
     和 Bluebook 顶底栏共用同一套 .exam-context 骨架，进答题视图即生效（普通单元 + 专项）。
     官考规矩：答题时不透露对错——反馈行在作答态是中性配色（无 ✓✗ / 无正确答案 / 无平均正确率）、
     题号盘作答态不亮对错；对错只在交卷后的只读回顾（isReadonly）里出现。
     注：不提供「显示答案」——真考（Bluebook）答题时看不到正确答案，专项训练做题面也不给。
     ============================================================ */
  var TRACK_KEY = 'tdsat_qtrack_v1';   /* { qid: {n, ok, secSum} } 跨次累计的平均耗时/正确率 */
  var trackCache = null;
  /* 旧版「显示答案」开关已下线；清掉本机残留的开关值，免得老用户留在 localStorage 里被回读。 */
  try { if (window.localStorage) localStorage.removeItem('tdsat_showans'); } catch (eSA) { }
  var sess = {};      /* qid -> {t:首次作答题内秒数, ok:最近判定, v:最近键入值} 仅本次会话 */
  var trail = {};     /* qid -> [{at, kind, val}] 本次会话的操作时间线 */
  var qShownAt = 0;   /* 当前题第一次显示的时间戳，用来算耗时 */
  var ansShownQid = ''; /* 上一次「进入本题」记到哪题，避免重复 render 重复记 */
  var FB_ICON_OK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var FB_ICON_NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  var UI_DOTS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

  function loadTrack() {
    if (trackCache) return trackCache;
    var o = {};
    try { o = JSON.parse(localStorage.getItem(TRACK_KEY) || '{}') || {}; } catch (eTrk) { o = {}; }
    if (!o || typeof o !== 'object') o = {};
    trackCache = o;
    return o;
  }
  function saveTrack() {
    try { localStorage.setItem(TRACK_KEY, JSON.stringify(loadTrack())); } catch (eTrk) { }
  }
  /* A.isCorrect 有时可能拿不到判分器（null）：那就当没判，不写统计也不标对错。 */
  function isRightAnswer(q, v) {
    try {
      if (!A.isCorrect) return null;
      var r = A.isCorrect(q, v);
      return r === true || r === false ? r : null;
    } catch (eJ) { return null; }
  }
  function ansText(q, v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '—';
    if (q && q.type === 'mcq') return s.toUpperCase();
    return tidyNum(s);
  }
  function pushTrail(qid, kind, val) {
    if (!qid) return;
    var arr = trail[qid] || (trail[qid] = []);
    arr.push({ at: Date.now(), kind: kind, val: val == null ? '' : String(val) });
    if (arr.length > 60) arr.shift();
  }
  /* 作答一落盘就记一笔：第一次作答记耗时并计入 averages；改选只改正误；清空不撤统计。 */
  function noteAnswer(q, nextVal) {
    if (!q) return;
    var qid = q.id, cur = String(nextVal == null ? '' : nextVal).trim();
    var s = sess[qid];
    if (!cur) {
      if (s && s.v) pushTrail(qid, 'clear', s.v);
      if (s) { s.v = ''; s.ok = null; }
      return;
    }
    pushTrail(qid, (s && s.v) ? 'change' : 'pick', cur);
    var right = isRightAnswer(q, cur);
    var t = loadTrack()[qid] || (loadTrack()[qid] = { n: 0, ok: 0, secSum: 0 });
    if (!s) {
      s = sess[qid] = { t: null, ok: null, v: '' };
      var sec = qShownAt ? Math.max(0, Math.round((Date.now() - qShownAt) / 1000)) : 0;
      s.t = sec;
      t.n = (t.n || 0) + 1;
      t.secSum = (t.secSum || 0) + sec;
      if (right !== null) t.ok = (t.ok || 0) + (right ? 1 : 0);
      saveTrack();
    } else if (right !== null && s.ok !== right) {
      if (s.ok !== null) { t.ok = Math.max(0, (t.ok || 0) + (right ? 1 : -1)); saveTrack(); }
    }
    s.v = cur;
    if (right !== null) s.ok = right;
  }
  /* 作答反馈行（官考规矩：答题时不透露对错）：
     作答态只给「我的答案 + 耗时 / 平均耗时 + 做题轨迹」——中性配色、无 ✓✗ 图标、
     不给「正确答案」、不给「平均正确率」；交卷后的只读回顾（isReadonly）才亮对错。 */
  function paintFeedback() {
    var box = $('ansFeedback');
    if (!box) return;
    var q = currentQuestion();
    if (!q || !section) { box.hidden = true; return; }
    var st = stateFor(section, false), a = st && st.answers ? st.answers[q.id] : null;
    var v = a && a.v != null ? String(a.v).trim() : '';
    if (!v) { box.hidden = true; return; }
    var en = EN_LANG();
    var readonly = isReadonly();
    var right = readonly ? isRightAnswer(q, v) : null;
    var l1 = [];
    if (v) {
      l1.push((en ? 'My answer: ' : '我的答案：') + ansText(q, v));
      /* 作答中只报自己选了什么，不显示耗时/平均耗时（2026-12-27 Tim：
         “为什么刚刚答完就有 Time，不是考完才有吗？”）。交卷后的只读回顾才亮时间与对错。 */
      if (readonly) {
        var s = sess[q.id];
        var secTxt = (s && s.t != null) ? (s.t + (en ? 's' : '秒')) : '—';
        l1.push((en ? 'Time: ' : '耗时：') + secTxt);
        if (right === false) l1.push((en ? 'Correct answer: ' : '正确答案：') + ansText(q, q.answer));
      }
    }
    var l2 = '';
    if (readonly) {
      var t = loadTrack()[q.id];
      if (t && t.n) {
        l2 = (en ? 'Avg time: ' : '平均耗时：') + (t.secSum / t.n).toFixed(1) + (en ? 's' : '秒') +
          '　' + (en ? 'Avg accuracy: ' : '平均正确率：') + (t.ok / t.n * 100).toFixed(2) + '%';
      } else {
        l2 = en ? 'Avg time: no history on this device yet' : '平均耗时：这题在本机还没有历史记录';
      }
    }
    var icon = (readonly && v)
      ? '<span class="ans-fb-icon" aria-hidden="true">' + (right === true ? FB_ICON_OK : (right === false ? FB_ICON_NO : '·')) + '</span>'
      : '';
    box.className = 'ans-feedback' + ((readonly && v) ? (right === true ? ' is-right' : (right === false ? ' is-wrong' : '')) : '');
    box.innerHTML =
      '<div class="ans-fb-main">' + icon +
        '<div class="ans-fb-text">' +
          '<div class="ans-fb-l1">' + esc(l1.join('　')) + '</div>' +
          (l2 ? '<div class="ans-fb-l2">' + esc(l2) + '</div>' : '') +
        '</div>' +
        '<button type="button" class="ans-trail-btn" data-ans-trail="1">' + (en ? 'Work trail' : '做题轨迹') + '</button>' +
      '</div>';
    box.hidden = false;
  }
  function trailLabel(e) {
    var en = EN_LANG(), v = e.val && e.val.length <= 4 ? e.val.toUpperCase() : e.val;
    switch (e.kind) {
      case 'enter': return en ? 'Opened this question' : '进入本题';
      case 'pick': return (en ? 'Selected ' : '选择 ') + v;
      case 'change': return (en ? 'Changed to ' : '改选 ') + v;
      case 'clear': return en ? 'Cleared the answer' : '清空答案';
      case 'mark': return en ? 'Marked for review' : '标记本题';
      case 'unmark': return en ? 'Removed the mark' : '取消标记';
      default: return e.kind;
    }
  }
  function renderTrail(q) {
    var list = $('ansTrailList'), title = $('ansTrailTitle');
    var en = EN_LANG();
    if (title) title.textContent = (en ? 'Work trail · Question ' : '做题轨迹 · 第 ') + (index + 1) + (en ? '' : ' 题');
    if (!list) return;
    var arr = trail[q.id] || [];
    if (!arr.length) {
      list.innerHTML = '<li class="ans-trail-empty">' + (en ? 'No moves recorded for this question yet.' : '这道题还没有操作记录') + '</li>';
      return;
    }
    list.innerHTML = arr.map(function (e) {
      var d = new Date(e.at || Date.now());
      var hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
      return '<li class="ans-trail-item ans-trail-' + esc(e.kind) + '"><span class="ans-trail-t">' + hh + '</span><span class="ans-trail-k">' + esc(trailLabel(e)) + '</span></li>';
    }).join('');
  }
  function openTrail() {
    var q = currentQuestion(), layer = $('ansTrailLayer');
    if (!q || !layer) return;
    renderTrail(q);
    layer.hidden = false;
    try { if (window.TD_UI) { TD_UI.onOther('trail', closeTrail); TD_UI.announce('trail'); } } catch (eTr) { }
    var c = layer.querySelector('.ans-sheet-close');
    if (c) { try { c.focus(); } catch (eF) { } }
  }
  function closeTrail(restoreFocus) {
    var layer = $('ansTrailLayer');
    if (!layer || layer.hidden) return;
    layer.hidden = true;
    if (restoreFocus !== false) {
      var b = document.querySelector('[data-ans-trail]');
      if (b) { try { b.focus(); } catch (eF) { } }
    }
  }
  function refreshAnsUser() {
    var node = $('ansUser');
    if (!node) return;
    var name = '';
    try {
      if (window.TD_ACCOUNT && typeof window.TD_ACCOUNT.name === 'function') name = String(window.TD_ACCOUNT.name() || '').trim();
    } catch (eU) { name = ''; }
    /* 登录了就显示昵称；没有账号时给一个能点去登录的入口，不再写「本机用户」这种无名占位。 */
    var signin = !name;
    if (signin) name = FACE_EN() ? 'Sign in' : '登录';
    node.textContent = name;
    node.title = signin ? AT('点击登录 / 注册，答题记录随账号同步', 'Sign in to sync your progress') : name;
    node.classList.toggle('ans-user-signin', signin);
    if (signin) { node.setAttribute('role', 'button'); node.tabIndex = 0; }
    else { node.removeAttribute('role'); node.removeAttribute('tabindex'); }
  }
  /* 账号/设置脚本现在延后加载；用户主动点设置时直接从页面里的
     data-td-after 标签按需拉取，加载完立刻打开对应面板，不等后台空闲。 */
  function openAccountPanel(tab, failMsg) {
    tab = tab || 'account';
    if (window.TD_ACCOUNT && typeof window.TD_ACCOUNT.open === 'function') {
      try { window.TD_ACCOUNT.open(tab); return true; } catch (eOA) { }
    }
    if (typeof window.TD_LOAD_APP === 'function') {
      window.TD_LOAD_APP('cloud-account.js').then(function (ok) {
        if (ok && window.TD_ACCOUNT && typeof window.TD_ACCOUNT.open === 'function') {
          try { window.TD_ACCOUNT.open(tab); return; } catch (eOB) { }
        }
        if (failMsg) { try { drillToast(typeof failMsg === 'function' ? failMsg() : failMsg); } catch (eOT) { } }
      }, function () {
        if (failMsg) { try { drillToast(typeof failMsg === 'function' ? failMsg() : failMsg); } catch (eOT2) { } }
      });
      return true;
    }
    return false;
  }
  function syncAnsChrome() {
    /* #1049：顶栏药丸删掉后这里只负责刷新账号头像那一小块。 */
    refreshAnsUser();
  }
  function toggleMoreMenu(force) {
    var menu = $('ansMoreMenu'), btn = $('ansMore');
    if (!menu || !btn) return;
    var open = typeof force === 'boolean' ? force : menu.hidden;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }
  function onMoreMenuPick(act) {
    toggleMoreMenu(false);
    if (act === 'scratch') { if (els.scratch) { try { if (faceBuilt && faceBuilt.moreBtn) faceBuilt.moreBtn.focus({ preventScroll: true }); els.scratch.click(); } catch (eSc) { } } return; }
    if (act === 'fullscreen') { toggleAnsFullscreen(); return; }
    if (act === 'help') { try { if (window.TD_UI && TD_UI.openModal) TD_UI.openModal('dir'); } catch (eM) { } return; }
    if (act === 'settings') {
      /* 不再去点顶栏那颗在答题页被隐藏的齿轮（草稿板打开时还会被遮住），
         直接走账号模块的公开入口，全屏/草稿开启时也能打开设置。 */
      if (window.TD_ACCOUNT && typeof window.TD_ACCOUNT.open === 'function') {
        try { window.TD_ACCOUNT.open('account'); return; } catch (eSet) { }
      }
      var gear = document.querySelector('.drill-context-right .td-acct-btn.ctx-settings');
      if (gear) { gear.click(); return; }
      if (openAccountPanel('account', AT('设置暂不可用：账号模块未加载', 'Settings unavailable: account module not loaded'))) return;
      drillToast(AT('设置暂不可用：账号模块未加载', 'Settings unavailable: account module not loaded'));
      return;
    }
    if (act === 'exit') { exitSection(); return; }
  }
  /* 专项/微专题有「交卷」概念：整套全部作答后点 Exit / Save and Exit 视为交卷，
     回列表显示已完成，之后只能看成绩、不能再进去改答案（2026-12-27 Tim 反馈）。
     没做完则照旧保存退出，回列表仍可继续。 */
  function isTimedSpecial(sec) {
    if (!sec) return false;
    try { return !!(A.isSpecialSection && A.isSpecialSection(sec)) || !!(A.isTopicSection && A.isTopicSection(sec)); } catch (e) { return false; }
  }
  function allAnsweredIn(sec) {
    var st = stateFor(sec, false), qs = A.CATALOG[sec] || [];
    if (!st || !qs.length) return false;
    return qs.every(function (q) { var a = st.answers[q.id]; return !!(a && String(a.v).trim() !== ''); });
  }
  function exitSection() {
    if (section && isTimedSpecial(section) && !isReadonly() && !fixMode && allAnsweredIn(section)) {
      submitSection();
      return;
    }
    gotoAfterFlush(boardUrl(section));
  }
  /* 全屏：优先调浏览器 Fullscreen API（iPad/桌面浏览器支持时真正隐去浏览器外框），
     同时无论 API 是否可用都把做题列放宽到 1320（原来固定 1040）并记住状态；
     再点一次退出。iPad Safari 不支持元素全屏时，仍是可用的宽屏模式。 */
  var ansWideOn = false;
  function ansWideEls() {
    return [].slice.call(document.querySelectorAll(
      '#questionView .exam-context, #questionView .drill-questionbar-inner, #questionView article#question.drill-question, #questionView .drill-footer-inner'));
  }
  function applyAnsWide(on) {
    ansWideOn = !!on;
    document.body.classList.toggle('ans-fullscreen', ansWideOn);
    ansWideEls().forEach(function (el) {
      var props = ['width', 'max-width'];
      if (!ansWideOn) { props.forEach(function (k) { el.style.removeProperty(k); }); return; }
      var w = window.innerWidth <= 640 ? 'calc(100% - 24px)' : 'min(1320px, calc(100% - 48px))';
      el.style.setProperty('width', w, 'important');
      el.style.setProperty('max-width', w, 'important');
    });
    var item = document.querySelector('#ansMoreMenu [data-ans-menu="fullscreen"]');
    if (item) {
      item.setAttribute('aria-pressed', String(ansWideOn));
      item.textContent = (EN_LANG() ? (ansWideOn ? 'Exit full screen' : 'Full screen') : (ansWideOn ? '退出全屏' : '全屏'));
    }
  }
  function nativeFullscreenEl() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
  }
  function toggleAnsFullscreen() {
    if (ansWideOn) {
      applyAnsWide(false);
      try {
        if (nativeFullscreenEl()) {
          var exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
          if (exitFn) { var pr = exitFn.call(document); if (pr && pr.catch) pr.catch(function () { }); }
        }
      } catch (e) { }
      return;
    }
    applyAnsWide(true);
    try {
      var root = document.documentElement;
      var req = root.requestFullscreen || root.webkitRequestFullscreen || root.msRequestFullscreen;
      if (req && !nativeFullscreenEl()) {
        var r = req.call(root);
        if (r && r.catch) r.catch(function () { /* API 被拒：保留宽屏模式 */ });
      }
    } catch (e2) { }
  }
  /* 用户按 Esc/浏览器手势退出原生全屏时，同步把宽屏列收回去。 */
  function onFullscreenChange() {
    if (!nativeFullscreenEl() && ansWideOn) applyAnsWide(false);
    else if (faceBuilt) { try { faceApplyMetrics(); } catch (e) { } }
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  /* 字号五档的显示名：标准 → 大 → 特大 → 超大 → 巨大（Tim 说特大还不够大，补了后两档） */
  function FS_LABEL(t) {
    if (t === 'lg') return AT('大', 'Large');
    if (t === 'xl') return AT('特大', 'Extra large');
    if (t === 'xxl') return AT('超大', 'Extra extra large');
    if (t === 'xxxl') return AT('巨大', 'Huge');
    return AT('标准', 'Standard');
  }
  function syncFontBtn() {
    var b = $('ansFontBtn');
    if (!b) return;
    var cur = 'std';
    try { cur = (window.TDGetFontSize && window.TDGetFontSize()) || 'std'; } catch (eFs) { }
    var name = FS_LABEL(cur);
    b.setAttribute('aria-label', AT('切换字号（当前：', 'Change text size (current: ') + name + AT('）', ')'));
    b.title = AT('字号：', 'Text size: ') + name;
    b.setAttribute('data-size', cur);
  }
  function bindAnsExtras() {
    var fb = $('ansFontBtn');
    if (fb && !fb.dataset.bound) {
      fb.dataset.bound = '1';
      fb.addEventListener('click', function () {
        var cur = 'std';
        try { cur = (window.TDGetFontSize && window.TDGetFontSize()) || 'std'; } catch (eFs) { }
        var order = ['std', 'lg', 'xl', 'xxl', 'xxxl'];
        var at = order.indexOf(cur);
        var next = order[(at < 0 ? 0 : at + 1) % order.length];
        if (window.TDSetFontSize) { try { window.TDSetFontSize(next); } catch (eS) { } }
        syncFontBtn();
        drillToast(AT('字号已切换：', 'Text size: ') + FS_LABEL(next));
      });
    }
    syncFontBtn();
    var box = $('ansFeedback');
    if (box && !box.dataset.bound) {
      box.dataset.bound = '1';
      box.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('[data-ans-trail]')) openTrail();
      });
    }
    var layer = $('ansTrailLayer');
    if (layer && !layer.dataset.bound) {
      layer.dataset.bound = '1';
      layer.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('[data-trail-close]')) closeTrail(true);
      });
    }
  }
  window.addEventListener('td:auth-changed', function () { try { refreshAnsUser(); } catch (eU) { } });
  (function () {
    var u = $('ansUser');
    if (!u || u.dataset.bound) return;
    u.dataset.bound = '1';
    var openAcct = function () {
      if (!u.classList.contains('ans-user-signin')) return;
      openAccountPanel('account', AT('设置暂不可用：账号模块未加载', 'Settings unavailable: account module not loaded'));
    };
    u.addEventListener('click', openAcct);
    u.addEventListener('keydown', function (evK) { if (evK.key === 'Enter' || evK.key === ' ') { evK.preventDefault(); openAcct(); } });
  })();

  /* 官考上下文条就在原 .drill-context 上长出来：官方那套皮肤按 .exam-context 写的，
     加类名即换皮；再按需插入官考结构（退出 / Direction / 单元板块药丸 / 时钟组 / 新工具），
     退出时整颗拆掉，不留「隐藏但还在」的半死节点。 */
  /* 视口宽度必须缓存：答题页 DOM 刚改完时读 window.innerWidth 会强制浏览器
     立刻做整页布局，实测首题在 6x 降速下多花 200ms+，还会连带把后面的
     faceApplyMetrics/ansApply 拖成多次重排。resize 时再刷新。 */
  var faceWinW = 1024;
  try { faceWinW = window.innerWidth || 1024; } catch (eW0) { }
  function faceBuildBar() {
    var bar = document.querySelector('#questionView > .drill-context');
    if (!bar) return null;
    if (faceBuilt) return faceBuilt;
    var inner = bar.querySelector('.drill-context-inner');
    var right = bar.querySelector('.drill-context-right');
    var left = bar.querySelector('.drill-context-left');
    if (!inner || !left) return null;
    var en = EN_LANG();
    /* ① ← 退出 */
    var exit = document.createElement('a');
    exit.className = 'exam-mobile-exit';
    exit.id = 'specialExit';
    exit.href = boardUrl(section);
    exit.setAttribute('aria-label', AT('退出本次答题，返回板块列表', 'Exit and back to the section list'));
    exit.textContent = en ? '← Exit' : '← 退出';
    /* 做完所有题点退出 = 交卷，避免回列表还显示「进行中」让人进去改答案。 */
    exit.addEventListener('click', function (ev) {
      if (section && isTimedSpecial(section) && !isReadonly() && !fixMode && allAnsweredIn(section)) {
        ev.preventDefault();
        submitSection();
      }
    });
    left.insertBefore(exit, left.firstChild);
    left.classList.add('exam-context-left');
    /* ② Direction ⌄ —— 点开官考 Directions 弹层 */
    var dirBtn = document.createElement('button');
    dirBtn.type = 'button';
    dirBtn.id = 'btnDirections';
    dirBtn.className = 'ans-direction';
    dirBtn.setAttribute('aria-haspopup', 'dialog');
    dirBtn.setAttribute('aria-expanded', 'false');
    /* 箭头只由样式表 #btnDirections::after 画一颗；这里再插 UI_CARET 会变成两个 ⌄ */
    dirBtn.innerHTML = '<span>' + (en ? 'Direction' : '答题说明') + '</span>';
    dirBtn.addEventListener('click', function () { try { if (window.TD_UI && TD_UI.openModal) TD_UI.openModal('dir'); } catch (eD) { } });
    left.appendChild(dirBtn);
    /* ③ 中段不再放控件：#1049 删掉了原来那两颗「单元 N ⌄ / 1.1 ⌄」药丸 ——
       看着像下拉，其实只是 <a href> 跳回选择页，与左侧「退出」完全重叠
       （退出已 gotoAfterFlush(boardUrl(section))，专项答完还会自动交卷），
       当前板块名左侧 #currentSection 已经写着，只重复信息还误导点击。
       ④ 时钟组（专项才有内容，其余板块整组 hidden） */
    var clockGroup = document.createElement('div');
    clockGroup.className = 'exam-clock-group';
    clockGroup.id = 'specialClockGroup';
    clockGroup.hidden = true;
    inner.insertBefore(clockGroup, right || null);
    /* ⑤ 右侧工具组：原 .drill-context-right 直接当 host（云账号齿轮自己会找进来） */
    if (!right) {
      right = document.createElement('div');
      right.className = 'drill-context-right';
      inner.appendChild(right);
    }
    right.classList.add('exam-context-tools');
    right.id = 'specialTools';
    var link = right.querySelector('.drill-context-link');
    var qtools = document.querySelector('#questionView .drill-question-tools');
    var fbbtn = bar.querySelector('.drill-fb-btn');
    faceDetached = [];
    [link, fbbtn, qtools].forEach(function (n) {
      if (!n || !n.parentNode) return;
      faceDetached.push({ node: n, parent: n.parentNode, next: n.nextSibling });
      n.parentNode.removeChild(n);
    });
    /* ⑥ 三颗老工具按钮：草稿 → 计算器 → 公式参考（外加更多菜单） */
    [els.scratch, els.calculator, els.reference].forEach(function (b) {
      if (!b) return;
      b.classList.add('exam-tool-link', 'exam-context-tool');
      var lab = b.querySelector('span');
      if (lab) {
        if (!lab.dataset.orig) lab.dataset.orig = lab.textContent;
        var key = b === els.scratch ? 'scratch' : (b === els.calculator ? 'calculator' : 'reference');
        lab.textContent = en ? ({ scratch: 'Scratch', calculator: 'Calculator', reference: 'Reference' })[key]
          : ({ scratch: '草稿', calculator: '计算器', reference: '公式参考' })[key];
      }
    });
    if (els.scratch) els.scratch.hidden = false;
    /* 更多菜单 */
    var moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.id = 'ansMore';
    moreBtn.className = 'ans-tool exam-context-tool';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', 'false');
    moreBtn.setAttribute('aria-controls', 'ansMoreMenu');
    moreBtn.setAttribute('aria-label', en ? 'More options' : '更多');
    moreBtn.title = en ? 'More' : '更多';
    moreBtn.innerHTML = UI_DOTS + '<span>' + (en ? 'More' : '更多') + '</span>';
    var menu = document.createElement('div');
    menu.id = 'ansMoreMenu';
    menu.className = 'ans-more-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    menu.innerHTML =
      '<button type="button" class="ans-menu-item" role="menuitem" data-ans-menu="scratch">' + (en ? 'Scratch' : '草稿') + '</button>' +
      '<button type="button" class="ans-menu-item" role="menuitem" data-ans-menu="fullscreen" aria-pressed="false">' + (en ? 'Full screen' : '全屏') + '</button>' +
      '<button type="button" class="ans-menu-item" role="menuitem" data-ans-menu="help">' + (en ? 'Help' : '使用说明') + '</button>' +
      '<button type="button" class="ans-menu-item" role="menuitem" data-ans-menu="settings">' + (en ? 'Settings' : '设置') + '</button>' +
      '<button type="button" class="ans-menu-item" role="menuitem" data-ans-menu="feedback" data-td-feedback-open="1">' + (en ? 'Send feedback' : '意见反馈') + '</button>' +
      '<button type="button" class="ans-menu-item ans-menu-exit" role="menuitem" data-ans-menu="exit">' + (en ? 'Save and Exit' : '保存并退出') + '</button>';
    menu.addEventListener('click', function (ev) {
      var it = ev.target && ev.target.closest ? ev.target.closest('[data-ans-menu]') : null;
      if (it) { onMoreMenuPick(it.getAttribute('data-ans-menu')); }
      else if (ev.target && ev.target.closest && ev.target.closest('[data-td-feedback-open]')) { toggleMoreMenu(false); }
    });
    moreBtn.addEventListener('click', function (ev) { ev.stopPropagation(); toggleMoreMenu(); });
    /* 工具顺序：草稿、计算器、公式参考、更多（不再有「显示答案」） */
    var saveNode = right.querySelector('#saveStatus');
    var saveA11y = right.querySelector('#saveStatusA11y');
    [els.scratch, els.calculator, els.reference, moreBtn].forEach(function (b) {
      if (b) right.insertBefore(b, saveNode || null);
    });
    right.appendChild(menu);
    if (saveA11y && saveA11y.parentNode !== right) right.appendChild(saveA11y);
    /* 时钟搬进时钟组（专项显示，普通单元隐藏） */
    if (els.clock) {
      if (!clockHome) clockHome = els.clock.parentNode;
      clockGroup.appendChild(els.clock);
      els.clock.classList.add('exam-clock');
      els.clock.classList.remove('drill-clock');
    }
    var hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.id = 'btnHideClock';
    hideBtn.className = 'hideOrShowBtn';
    hideBtn.textContent = en ? 'Hide' : '隐藏';
    hideBtn.setAttribute('aria-label', en ? 'Hide timer' : '隐藏计时');
    hideBtn.setAttribute('aria-pressed', 'false');
    hideBtn.addEventListener('click', function () {
      var hidden = clockGroup.classList.toggle('clock-hidden');
      hideBtn.textContent = en ? (hidden ? 'Show' : 'Hide') : (hidden ? '显示' : '隐藏');
      hideBtn.setAttribute('aria-label', en ? (hidden ? 'Show timer' : 'Hide timer') : (hidden ? '显示计时' : '隐藏计时'));
      hideBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    });
    clockGroup.appendChild(hideBtn);
    bar.classList.add('exam-context', 'face-on');
    inner.classList.add('exam-context-inner');
    if (els.currentSection) {
      els.currentSection.classList.add('drill-context-title');
      els.currentSection.dataset.faceDisplay = els.currentSection.getAttribute('style') || '';
      els.currentSection.style.setProperty('display', faceWinW > 640 ? 'block' : 'none', 'important');
      els.currentSection.style.setProperty('white-space', 'nowrap', 'important');
      els.currentSection.style.setProperty('overflow', 'hidden', 'important');
      els.currentSection.style.setProperty('text-overflow', 'ellipsis', 'important');
      var room = Math.max(120, Math.min(520, faceWinW - 300));
      els.currentSection.style.setProperty('max-width', room + 'px', 'important');
    }
    faceBuilt = { bar: bar, inner: inner, exit: exit, dirBtn: dirBtn, clockGroup: clockGroup, hideBtn: hideBtn, tools: right, moreBtn: moreBtn, menu: menu, left: left };
    bindAnsExtras();
    faceApplyMetrics();
    syncDirectionBtn();
    return faceBuilt;
  }
  function faceTeardownBar() {
    if (!faceBuilt) return;
    var f = faceBuilt;
    faceDetached.forEach(function (d) {
      try { d.parent.insertBefore(d.node, d.next); } catch (eTd) { d.parent.appendChild(d.node); }
    });
    faceDetached = [];
    var home = document.querySelector('#questionView .drill-question-tools');
    [els.calculator, els.reference, els.scratch].forEach(function (b) {
      if (!b) return;
      b.classList.remove('exam-tool-link', 'exam-context-tool');
      var lab = b.querySelector('span');
      if (lab && lab.dataset.orig) { lab.textContent = lab.dataset.orig; delete lab.dataset.orig; }
      if (home) home.appendChild(b);
    });
    if (els.clock && clockHome) {
      clockHome.appendChild(els.clock);
      els.clock.classList.remove('exam-clock');
      els.clock.classList.add('drill-clock');
    }
    [f.exit, f.dirBtn, f.clockGroup, f.hideBtn, f.moreBtn, f.menu].forEach(function (n) {
      if (n && n.parentNode) n.parentNode.removeChild(n);
    });
    if (f.tools) { f.tools.classList.remove('exam-context-tools'); f.tools.removeAttribute('id'); }
    faceClearMetrics();
    f.bar.classList.remove('exam-context', 'face-on');
    var inner2 = f.bar.querySelector('.drill-context-inner');
    if (inner2) inner2.classList.remove('exam-context-inner');
    if (els.currentSection) {
      els.currentSection.classList.remove('drill-context-title');
      ['display', 'white-space', 'overflow', 'text-overflow', 'max-width'].forEach(function (k) {
        els.currentSection.style.removeProperty(k);
      });
      var back = els.currentSection.dataset.faceDisplay;
      delete els.currentSection.dataset.faceDisplay;
      if (back) els.currentSection.setAttribute('style', back);
      else els.currentSection.removeAttribute('style');
    }
    faceBuilt = null;
  }
  /* 官考答题条的尺寸：宽屏 122px（内容 92 + 蓝带 30），窄屏 116px（92 + 24）。 */
  function faceApplyMetrics() {
    if (!faceBuilt) return;
    var bar = faceBuilt.bar, inner = faceBuilt.inner || bar.querySelector('.drill-context-inner');
    var ansCramped = document.body.classList.contains('ans-cramped');
    var ansCompact = ansCramped || document.body.classList.contains('ans-compact');
    /* 官方 Bluebook：82px 浅蓝顶栏 + 30px 藏青 PRACTICE TEST 带（共 112px）；手机 auto 两行。 */
    var sp = document.body.classList.contains('special-drill');
    /* 窄屏一律 auto：两行网格（板块名 / 计时器）必须让顶栏按内容长高，
       否则 56px 硬高会把计时器顶出顶栏、压到题号条上。 */
    var narrowHdr = window.matchMedia('(max-width:640px)').matches;
    var pairs = (ansCramped || ansCompact || narrowHdr) ? [[bar, 'auto'], [inner, 'auto']] : [[bar, '76px'], [inner, '76px']];
    /* 手机（≤640）顶栏是 auto 两行，藏青 PRACTICE TEST 带却仍是「贴底 30px 绝对定位」：
       不替它留出这 30px，蓝带就盖在「退出 / 板块名 / 工具」这一行上（390 实测重叠）。
       宽屏靠 112px = 82 + 30 显式写死，所以只有 auto 这一支要补 padding-bottom。 */
    var bandOn = narrowHdr && !sp && !(ansCramped || ansCompact);   /* 只有会画那条蓝带时才留位 */
    if (bar) {
      if (bandOn) bar.style.setProperty('padding-bottom', '30px', 'important');
      else bar.style.removeProperty('padding-bottom');
    }
    /* 手机第一行只有「退出 + 板块名」的宽度，第三个「答题说明」挤进来会被裁成半个字；
       窄屏不摆它，说明仍可从 更多 → 使用说明 打开（与专项同口径）。
       分栏页（左边已常驻 directions 栏）也由同一个开关收起，两边别各改各的。 */
    syncDirectionBtn();
    faceApplyLeftLayout();
    pairs.forEach(function (kv) {
      var el = kv[0];
      if (!el) return;
      el.style.setProperty('height', kv[1], 'important');
      el.style.setProperty('min-height', kv[1], 'important');
    });
    /* 官考浅色顶栏不是纯白：mock 态那条用 var(--ex-tint,#e7eef8)，专项不是 mock
       拿不到；样式表里 .drill-context 的纯白底带 force 级，改它要涨 !important 预算，
       所以同一个表达式 inline 进来，深浅主题各自解析，退出清干净。 */
    bar.style.setProperty('background', '#e6eef8', 'important');
    bar.style.setProperty('border-bottom', '0', 'important');
    /* 板块名宽窄都显示：宽屏在左段，窄屏占顶栏第一行；跟着 resize 一起换显示与可用宽度。 */
    if (els.currentSection) {
      els.currentSection.style.setProperty('display', 'block', 'important');
      els.currentSection.style.setProperty('max-width', faceTitleRoom() + 'px', 'important');
    }
  }
  function faceApplyLeftLayout() {
    if (!faceBuilt || !faceBuilt.left) return;
    var narrow = window.matchMedia('(max-width:640px)').matches;
    var L = faceBuilt.left;
    L.style.setProperty('display', 'flex', 'important');
    L.style.setProperty('flex-direction', narrow ? 'row' : 'column', 'important');
    L.style.setProperty('align-items', narrow ? 'center' : 'flex-start', 'important');
    L.style.setProperty('justify-content', narrow ? 'flex-start' : 'center', 'important');
    L.style.setProperty('gap', narrow ? '8px' : '5px', 'important');
    L.style.setProperty('min-width', '0', 'important');
  }
  function faceTitleRoom() {
    /* 宽屏「退出 + 板块名 | 计时 | 工具」三段；窄屏第一行是「退出 + 板块名」通栏，留出两侧边距即可。 */
    return faceWinW <= 640
      ? Math.max(120, faceWinW - 120)
      : Math.max(120, Math.min(520, faceWinW - 300));
  }
  var faceOfficial = false;   /* 专项/微专题官考面：顶上说明键一律不摆 */
  window.__tdFaceApplyMetrics = faceApplyMetrics;
  function faceClearMetrics() {
    if (!faceBuilt) return;
    [faceBuilt.bar, faceBuilt.inner || faceBuilt.bar.querySelector('.drill-context-inner')].forEach(function (el) {
      if (!el) return;
      el.style.removeProperty('height');
      el.style.removeProperty('min-height');
    });
    faceBuilt.bar.style.removeProperty('background');
    faceBuilt.bar.style.removeProperty('padding-bottom');
  }
  var faceClockGroupOn = null;
  function faceClockGroupShow() {
    if (!faceBuilt) return;
    var on = !!els.clock && !els.clock.hidden;
    if (faceClockGroupOn === on) return;
    faceClockGroupOn = on;
    faceBuilt.clockGroup.hidden = !on;
    try {
      if (on) faceBuilt.clockGroup.style.removeProperty('display');
      else faceBuilt.clockGroup.style.setProperty('display', 'none', 'important');
    } catch (eD) { }
  }
  window.addEventListener('resize', function () {
    try { faceWinW = window.innerWidth || faceWinW; } catch (eW1) { }
    if (faceBuilt) faceApplyMetrics();
  });
  /* on = 当前是否停在答题视图。答题面（普通单元 + 专项）统一换「示范皮」；
     专项/微专题仍额外挂 special-face / exam-page（官考整页肤色），普通单元不挂。 */
  /* 做题页（单元练习 + 专项）把「设置」齿轮收起来：它只通往账号/保存设置，做题时既不参与答题又占工具位，
     同一入口在 更多 → 设置（未登录直达登录面板）。账号模块会 removeAttribute('style') 重排齿轮，
     所以盯住 style 属性，被擦就立刻补回去（同一帧内，看不到闪）。 */
  function answerOn() {
    return !!(els.questionView && !els.questionView.hidden);
  }
  var gearWatchers = [];
  function pinGearOut(g) {
    var apply = function () {
      if (!answerOn()) return;
      if (g.style.display !== 'none') g.style.setProperty('display', 'none', 'important');
    };
    apply();
    try {
      var mo = new MutationObserver(apply);
      mo.observe(g, { attributes: true, attributeFilter: ['style'] });
      gearWatchers.push(mo);
    } catch (eGm) { }
  }
  function hideAnswerGear() {
    if (!answerOn()) return;
    /* 专项卷面的「本机自动保存 · 云端未备份」也不上考卷面：真考没有存档提示、这句还是中文，
       存档细节在 更多 → 设置 里看。这里走 inline important，免得再占样式表的 !important 预算。 */
    if (document.body.classList.contains('special-drill')) {
      var sv = document.getElementById('saveStatus');
      if (sv && sv.getAttribute('data-face-hidden') !== '1') {
        sv.setAttribute('data-face-hidden', '1');
        sv.style.setProperty('display', 'none', 'important');
      }
    }
    Array.prototype.forEach.call(document.querySelectorAll('.exam-context-tools .td-acct-btn.ctx-settings, .drill-context-right .td-acct-btn.ctx-settings'), function (g) {
      if (g.getAttribute('data-gear-hidden') === '1') return;
      g.setAttribute('data-gear-hidden', '1');
      pinGearOut(g);
    });
  }
  function unhideAnswerGear() {
    gearWatchers.forEach(function (mo) { try { mo.disconnect(); } catch (eGd) { } });
    gearWatchers = [];
    Array.prototype.forEach.call(document.querySelectorAll('[data-gear-hidden="1"]'), function (g) {
      g.removeAttribute('data-gear-hidden');
      g.style.removeProperty('display');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-face-hidden="1"]'), function (n) {
      n.removeAttribute('data-face-hidden');
      n.style.removeProperty('display');
    });
  }
  [0, 400, 1200, 2600].forEach(function (ms) { setTimeout(function () { try { hideAnswerGear(); } catch (eGt) { } }, ms); });
  /* 齿轮是账号模块后插进来的，插入时间不定（实测有 4s 后才出现的）。盯住工具条本身的增删，
     新节点一进来就重新收一遍，比猜时间点可靠。 */
  try {
    var toolsHome = document.querySelector('.drill-context-right.exam-context-tools, #specialTools, .drill-context-right');
    if (toolsHome) {
      new MutationObserver(function () { try { hideAnswerGear(); } catch (eGc) { } })
        .observe(toolsHome, { childList: true, subtree: true });
    }
  } catch (eGw) { }
  window.addEventListener('td:auth-changed', function () { try { hideAnswerGear(); } catch (eGh) { } });

  /* 官考答题条的文案（退出 / Directions / 草稿·计算器·公式参考 / 更多 / 菜单项 / 底栏用户名）
     统一按 FACE_EN() 重写：建条发生在 section 落定之前，那时还不知道是不是专项。 */
  function faceRelabel() {
    if (!faceBuilt) return;
    var en = FACE_EN();
    var f = faceBuilt;
    if (f.exit) f.exit.textContent = en ? '← Exit' : '← 退出';
    /* 退出胶囊和板块名同一行：这层在部分断点是 display:block/column，胶囊会压到标题上 */
    faceApplyLeftLayout();
    if (f.hideBtn) {
      var clockHidden = f.clockGroup && f.clockGroup.classList.contains('clock-hidden');
      f.hideBtn.textContent = en ? (clockHidden ? 'Show' : 'Hide') : (clockHidden ? '显示' : '隐藏');
      f.hideBtn.setAttribute('aria-pressed', clockHidden ? 'true' : 'false');
    }
    var dsp = f.dirBtn && f.dirBtn.querySelector('span');
    if (dsp) dsp.textContent = en ? 'Direction' : '答题说明';
    [[els.scratch, '草稿', 'Scratch'], [els.calculator, '计算器', 'Calculator'], [els.reference, '公式参考', 'Reference']].forEach(function (t) {
      var b = t[0];
      if (!b) return;
      var lab = b.querySelector('span');
      if (lab) lab.textContent = en ? t[2] : t[1];
      b.setAttribute('aria-label', en ? t[2] : t[1]);
      b.title = en ? t[2] : t[1];
    });
    var msp = f.moreBtn && f.moreBtn.querySelector('span');
    if (msp) msp.textContent = en ? 'More' : '更多';
    if (f.moreBtn) { f.moreBtn.setAttribute('aria-label', en ? 'More options' : '更多'); f.moreBtn.title = en ? 'More' : '更多'; }
    /* 题号弹层图例写死在 HTML 里；这里按序换文案，中英都要写（以前只写英文，
       从英文切回中文会整条图例卡在英文）。2026-12-28 加了 已答/答对/答错 三项。 */
    var legend = en
      ? { current: 'Current', unanswered: 'Unanswered', marked: 'For Review', ok: 'Correct', no: 'Incorrect' }
      : { current: '当前', unanswered: '未答', marked: '标记', ok: '答对', no: '答错' };
    var items = document.querySelectorAll('.drill-nav-legend .drill-nav-legend-item');
    Array.prototype.forEach.call(items, function (it) {
      var key = it.getAttribute('data-lg');
      if (!key || !legend[key]) return;
      Array.prototype.forEach.call(it.childNodes, function (n) {
        if (n.nodeType === 3 && n.textContent.trim()) n.textContent = legend[key];
      });
    });
    var menuText = {
      scratch: en ? 'Scratch' : '草稿',
      fullscreen: en ? (document.body.classList.contains('ans-fullscreen') ? 'Exit full screen' : 'Full screen') : (document.body.classList.contains('ans-fullscreen') ? '退出全屏' : '全屏'),
      help: en ? 'Help' : '使用说明',
      settings: en ? 'Settings' : '设置',
      feedback: en ? 'Send feedback' : '意见反馈',
      exit: en ? 'Save and Exit' : '保存并退出'
    };
    Array.prototype.forEach.call(document.querySelectorAll('#ansMoreMenu [data-ans-menu]'), function (it) {
      var t = menuText[it.getAttribute('data-ans-menu')];
      if (t) it.textContent = t;
    });
    hideAnswerGear();
    refreshAnsUser();
  }
  function applySpecialFace(on) {
    on = !!on;
    if (on && !faceBuilt) faceBuildBar();
    if (!on && !faceBuilt) { document.body.classList.remove('special-face', 'exam-page', 'bb-answering'); faceOn = false; return; }
    var official = on && !!section && (A.isSpecialSection(section) || A.isTopicSection(section));
    /* 专项/微专题答题时顶栏只留「退出 / 板块名 / 计时 / 工具」：答题说明
       与标题重复，退出已经能回列表（说明仍可从 更多 → 使用说明 打开），一律不显示。
       深链首屏里 faceBuildBar 早于 section 落定，条是按「非专项」建出来的，
       所以这里按最终 section 校正，而不是只在建条时判断。 */
    faceOfficial = !!official;
    if (official && faceBuilt) {
      /* 同一时刻 section 才落定；退出链接若已按 undefined 拼过，这里补回正确板块 */
      if (faceBuilt.exit) faceBuilt.exit.href = boardUrl(section);
    }
    document.body.classList.toggle('special-drill', official);
    if (!official) unhideAnswerGear();
    faceRelabel();
    if (on === faceOn) {
      if (on && faceBuilt) {
        faceBuilt.bar.classList.add('exam-context', 'face-on');
        var inr = faceBuilt.bar.querySelector('.drill-context-inner');
        if (inr) inr.classList.add('exam-context-inner');
        if (els.currentSection) els.currentSection.style.setProperty('display', 'block', 'important');
        faceApplyMetrics();
        faceClockGroupShow();
        syncAnsChrome();
      }
      document.body.classList.toggle('bb-answering', on && !!els.questionView && !els.questionView.hidden);
      return;
    }
    faceOn = on;
    document.body.classList.toggle('special-face', official);
    document.body.classList.toggle('exam-page', official);
    document.body.classList.toggle('bb-answering', on);
    if (!on) { faceTeardownBar(); return; }
    faceClockGroupShow();
    syncAnsChrome();
  }

  function showView(which) {
    if (which !== 'question') clockPause();
    /* 专项训练（1.7.T1 这类）答题态整页换成官考做题面；单元练习保持原样。 */
    /* 专项训练整块（3.6.T* 那批 topic 章 + 其他 T 章）共用同一套做题面：
       页面里这些板块原来是两种模板，Tim 直接指出「有些有有些没有」。 */
    els.selectView.hidden = which !== 'select';
    els.specialView.hidden = which !== 'special';
    els.questionView.hidden = which !== 'question';
    /* 官考皮肤按 #stage-answer:not([hidden]) 认「答题态」，这层得跟着 questionView 一起开关，
       否则回列表/首页时整页仍被当成答题态（暗色下整页会被刷成白纸）。 */
    if (els.stageAnswer) {
      els.stageAnswer.hidden = which !== 'question';
      els.stageAnswer.classList.toggle('active', which === 'question');
    }
    els.resultView.hidden = which !== 'result';
    els.checkView.hidden = which !== 'check';
    /* 皮肤开关必须等 questionView.hidden 落定后再算（#991 的老 bug：先算再 toggle，
       直链首屏读到的还是 hidden=true，bb-answering 永远加不上）。答题视图 = 统一示范皮；
       专项/微专题在 applySpecialFace 里还会额外挂 special-face / exam-page。 */
    applySpecialFace(which === 'question' && !!els.questionView && !els.questionView.hidden);
    /* 首帧深链占位类用完即弃；答题态由 CSS :has 接管，回列表则恢复 216px。 */
    document.body.classList.remove('deep-question');
    if (window.TDAnsShell) window.TDAnsShell.setActive(which === 'question');
  }
  function fmt(s) { return window.TD_FIG ? window.TD_FIG.fmtMath(s) : esc(s); }
  function upMml(el){try{if(el&&window.TD_FIG&&window.TD_FIG.upgradeMath)window.TD_FIG.upgradeMath(el)}catch(e){}}
  /* 成绩页「你的答案 / 正确答案」共用的显示函数。
     以前填空题没作答时会拿题目的 q.value（一个给评分用的近似小数）冒充学生的答案，
     屏幕上就出现「Your answer −0.5555555555555556」这种谁也认不出的东西，
     学生还以为自己填过。没作答就是没作答，显示破折号。 */
  function tidyNum(s) {
    if (!/^-?\d+\.\d{6,}$/.test(s)) return s;
    var n = parseFloat(s);
    if (!isFinite(n)) return s;
    return Math.abs(n) < 1 ? n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }
  function answerLabel(q, v) {
    if (v == null || String(v).trim() === '') return '—';
    var t = textFor(q), ch = (t.choices || {})[String(v).trim().toUpperCase()];
    if (q.type === 'mcq') return String(v).trim().toUpperCase() + (ch ? ' · ' + ch : '');
    return tidyNum(String(v).trim());
  }

  /* ---------------- selection page ---------------- */
  function allRegularSections() {
    var out = [];
    A.UNITS.forEach(function (u) { out = out.concat(A.unitSections(u.id)); });
    return out;
  }
  function allSpecialSections() {
    return (A.specialSections() || []).concat(A.topicSections() || []);
  }
  function specialUnits() {
    var have = {}, list = [];
    allSpecialSections().forEach(function (s) { var u = A.UNIT_OF(s); if (!have[u]) { have[u] = 1; list.push(u); } });
    return list.sort(function (x, y) { return x - y; });
  }
  function groupStats(secs) {
    var t = 0, a = 0, done = 0;
    secs.forEach(function (s) { var x = A.stats(s); t += x.total; a += x.answered; if (x.completed) done++; });
    return { total: t, answered: a, sections: secs.length, completedSections: done };
  }
  function renderPicker(container, units, active, onPick, statFn) {
    container.innerHTML = units.map(function (u) {
      return '<button type="button" class="drill-unit-button' + (u === active ? ' on' : '') +
        '" data-unit="' + u + '"><b>' + (document.documentElement.getAttribute('data-lang') !== 'en' ? '单元 ' : 'Unit ') + u + '</b><span>' + esc(A.unit(u).cn || '') + '</span></button>';
    }).join('');
    container.querySelectorAll('[data-unit]').forEach(function (b) {
      b.addEventListener('click', function () { onPick(+b.dataset.unit); });
    });
  }
  /* ---- 小节磁贴：编号（左上淡灰）+ 名称（垂直居中）+ 右下角状态点 ---- */
  function tileTier(total) {
    if (total >= 20) return 'tile-lg';
    if (total >= 10) return 'tile-md';
    return 'tile-sm';
  }
  function stateLabel(state){
    return state === 'is-done' ? '已完成' : state === 'is-active' ? '进行中' : '未开始';
  }
  /* 交卷锁定（2026-12 需求）：做完的板块一律不能再改答案。
     但查看保留——结果页「查看本题」、错题页链接可以进作答视图，
     进入后是只读模式：选项/填空不可点、标记禁用、没有交卷按钮。 */
  function secSubmitted(sec) {
    try { var st = A.secState(sec, false) || {}; return isTrueFlag(st.submitted); } catch (e) { return false; }
  }
  function isReadonly() { return secSubmitted(section) && !fixMode; }
  /* 别的标签页里已经交卷，本页内存还是旧的：
     只查内存的话，交卷前就开着的旧标签能把答案改在已交卷的板块上（成绩能被改高）。
     每次落笔前问一次磁盘，最多 1.2 秒一次，发现已交卷就整页重载成只读视图。 */
  var lockCheckAt = 0, lockCheckP = null;
  function diskSubmitted(sec) {
    try {
      if (!window.TD_BIG || typeof TD_BIG.getItem !== 'function') return Promise.resolve(false);
      return TD_BIG.getItem('tdsat_app_v1').then(function (raw) {
        var st = raw ? JSON.parse(raw) : null;
        var s = st && st.sections && st.sections[sec];
        return !!(s && isTrueFlag(s.submitted));
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  /* 同步闸门：界面立刻响应，磁盘里的“别的标签已交卷”检查放后台跑；
     真正的写盘锁由 A.setAnswer 里同步的 secStateDisk(submitted) 兜底，数据不会被改。
     以前每个选项/每个键入字符都 await 一次 IndexedDB 读，iPad 上输入发粘。 */
  function lockGuardSync() {
    if (isReadonly()) {
      try { setReadonlyChrome(true); applyReadonlyAnswers(); } catch (eUI) { }
      return true;
    }
    lockedElsewhere();
    return false;
  }
  function lockedElsewhere() {
    /* 内存里已经判成只读（多半是别的标签刚交卷、广播把状态带过来了）：
       把人点不动的 UI 也立刻补上，别留一个「没反应」的作答区。 */
    if (isReadonly()) {
      try { setReadonlyChrome(true); applyReadonlyAnswers(); } catch (eUI) { }
      return Promise.resolve(true);
    }
    var now = Date.now();
    if (lockCheckP) {
      if (now - lockCheckAt < 1200) return lockCheckP;
      /* 已经确认锁死过一次就不再反复问盘，直接按锁住处理。 */
      if (lockCheckP.__locked) return Promise.resolve(true);
    }
    lockCheckAt = now;
    lockCheckP = diskSubmitted(section).then(function (sub) {
      if (sub) {
        lockCheckP.__locked = true;
        try { setReadonlyChrome(true); applyReadonlyAnswers(); } catch (eUI2) { }
        try { toast(document.documentElement.getAttribute('data-lang') === 'en' ? 'This section was submitted in another tab. Reloading…' : '这一节已在另一个标签页交卷，正在刷新…'); } catch (eT) { }
        setTimeout(function () { location.reload(); }, 60);
        return true;
      }
      return false;
    });
    return lockCheckP;
  }
  /* 站内确认弹窗（替代原生 confirm）：沿用答题页 Directions 的 .bb-modal 外观，
     遮罩 + 卡片 + 取消/确认两个按钮；Esc/点遮罩 = 取消，焦点先落在「取消」。 */
  function tdConfirm(title, bodyText, okText, cancelText) {
    return new Promise(function (resolve) {
      var layer = document.createElement('div');
      layer.className = 'bb-modal-layer td-confirm-layer';
      layer.innerHTML = '<div class="bb-modal-backdrop" data-cf-cancel></div>' +
        '<section class="bb-modal td-confirm" role="alertdialog" aria-modal="true" aria-labelledby="tdCfTitle" aria-describedby="tdCfBody">' +
        '<header class="bb-modal-head"><h2 id="tdCfTitle"></h2></header>' +
        '<div class="td-confirm-body" id="tdCfBody"></div>' +
        '<div class="td-confirm-foot"><button type="button" class="td-confirm-cancel"></button><button type="button" class="td-confirm-ok"></button></div>' +
        '</section>';
      layer.querySelector('#tdCfTitle').textContent = title;
      layer.querySelector('#tdCfBody').textContent = bodyText;
      var cancelBtn = layer.querySelector('.td-confirm-cancel');
      var okBtn = layer.querySelector('.td-confirm-ok');
      cancelBtn.textContent = cancelText;
      okBtn.textContent = okText;
      var prevFocus = null;
      try { prevFocus = document.activeElement; } catch (e) { }
      function done(val) {
        document.removeEventListener('keydown', onKey, true);
        if (layer.parentNode) layer.parentNode.removeChild(layer);
        try { document.body.classList.remove('bb-modal-open'); } catch (e) { }
        if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) { } }
        resolve(val);
      }
      function onKey(ev) {
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false); }
        else if (ev.key === 'Tab') {
          var a = document.activeElement;
          if (ev.shiftKey && a === cancelBtn) { ev.preventDefault(); okBtn.focus(); }
          else if (!ev.shiftKey && a === okBtn) { ev.preventDefault(); cancelBtn.focus(); }
        }
      }
      layer.addEventListener('click', function (ev) {
        var t = ev.target;
        if (t === layer || (t && t.closest && t.closest('[data-cf-cancel]'))) { done(false); return; }
        if (t && t.closest && t.closest('.td-confirm-ok')) done(true);
        else if (t && t.closest && t.closest('.td-confirm-cancel')) done(false);
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(layer);
      try { document.body.classList.add('bb-modal-open'); } catch (e) { }
      cancelBtn.focus();
    });
  }

  var REDO_UNDO_KEY = 'tdsat_redo_undo_v1';
  var REDO_UNDO_MS = 30000;

  function redoSection(secArg) {
    var target = secArg || section;
    if (!target) return;
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    tdConfirm(
      en ? 'Redo this section?' : '重新作答这一节？',
      en ? 'Current answers and marks in this section will be cleared. Mistake history stays. You can undo for 30 seconds.'
        : '本节当前答案和标记会清空；历史错题记录保留。清空后 30 秒内还能点「撤销」恢复。',
      en ? 'Clear & redo' : '清空并重做',
      en ? 'Cancel' : '取消'
    ).then(function (yes) {
      var sec = target;
      if (!yes || !sec) return;
      var st = A.secState(sec, true);
      /* 先留一份快照：清空后页面刷新到本节第 1 题，底部撤销条凭它恢复。 */
      try {
        sessionStorage.setItem(REDO_UNDO_KEY, JSON.stringify({
          sec: sec, ts: Date.now(), answers: st.answers || {}, marks: st.marks || {},
          submitted: st.submitted, submittedAt: st.submittedAt, cursor: st.cursor || 0,
          redoAt: st.redoAt || 0
        }));
      } catch (e) { }
      st.answers = {};
      st.marks = {};
      st.submitted = false;
      /* 清空时间点：日志/存档的「只补不减」恢复要认这条线，别把刚清掉的答案补回来。 */
      st.redoAt = Date.now();
      delete st.submittedAt;
      st.cursor = 0;
      clockClearSection(sec);
      if (!saveDrill()) {
        try { sessionStorage.removeItem(REDO_UNDO_KEY); } catch (e) { }
        drillToast(en ? 'Could not reset this section. Free some browser storage and try again.' : '重新作答没有保存成功：先清理一点浏览器存储，再试。');
        return;
      }
      if (window.TD_SAVE) window.TD_SAVE.manualSave();
      gotoAfterFlush(A.secUrl(sec, 1) + '&fresh=' + Date.now());
    });
  }

  /* 清空后 30 秒内：底部给一条「撤销」提示条，点一下把清空前的答案/标记原样恢复。 */
  function showRedoUndo() {
    var p = new URLSearchParams(location.search);
    if (!p.get('fresh')) return;
    var snap = null;
    try { snap = JSON.parse(sessionStorage.getItem(REDO_UNDO_KEY) || 'null'); } catch (e) { snap = null; }
    if (!snap || !snap.sec || snap.sec !== section) return;
    var left = REDO_UNDO_MS - (Date.now() - (Number(snap.ts) || 0));
    if (left <= 0) { try { sessionStorage.removeItem(REDO_UNDO_KEY); } catch (e) { } return; }
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    var bar = document.createElement('div');
    bar.className = 'td-undo-bar';
    bar.setAttribute('role', 'status');
    var txt = document.createElement('span');
    txt.textContent = en ? 'This section was just cleared.' : '本节刚刚被清空。';
    var undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'td-undo-btn';
    undo.textContent = en ? 'Undo' : '撤销';
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'td-undo-x';
    x.setAttribute('aria-label', en ? 'Dismiss' : '关闭');
    x.textContent = '✕';
    bar.appendChild(txt); bar.appendChild(undo); bar.appendChild(x);
    document.body.appendChild(bar);
    var timer = 0;
    function hide() {
      if (bar.parentNode) bar.parentNode.removeChild(bar);
      clearTimeout(timer);
      try { sessionStorage.removeItem(REDO_UNDO_KEY); } catch (e) { }
    }
    timer = setTimeout(hide, left);
    x.addEventListener('click', hide);
    undo.addEventListener('click', function () {
      var sec = section;
      var st = A.secState(sec, true);
      st.answers = snap.answers || {};
      st.marks = snap.marks || {};
      st.submitted = !!snap.submitted;
      if (snap.submittedAt != null) st.submittedAt = snap.submittedAt; else delete st.submittedAt;
      if (snap.redoAt) st.redoAt = Number(snap.redoAt) || 0; else delete st.redoAt;
      st.cursor = Number(snap.cursor) || 0;
      if (saveDrill()) {
        try { sessionStorage.removeItem(REDO_UNDO_KEY); } catch (e) { }
        if (window.TD_SAVE) window.TD_SAVE.manualSave();
        gotoAfterFlush(A.secUrl(sec, Math.max(1, (Number(snap.cursor) || 0) + 1)));
      }
    });
  }

  /* 成绩页底部那个「继续练习本板块」：本板块已交卷时点进去只会落到只读题面，
     等于死路；这种情况下直接当「重新作答本节」用，重做入口就不用挤在题面上了。 */
  function paintPracticeLink(sec) {
    var a = els.resultPracticeLink;
    if (!a) return;
    if (sec && secSubmitted(sec)) {
      a.href = '#'; a.dataset.redo = '1'; a.dataset.sec = sec;
      a.textContent = EN_LANG() ? 'Start over this section' : '重新作答本节';
    } else {
      a.href = sec ? A.secUrl(sec, 1) : 'drill.html';
      delete a.dataset.redo;
      a.textContent = EN_LANG() ? 'Continue this topic' : '继续练习本板块';
    }
  }

  /* 交卷后题面上不加任何横条：以前那条黄底告示「只读回顾 · 已锁定」压在题干上方，
     用户嫌丑，改淡成一行小字仍然只是把丑东西变小。现在整条删掉，
     状态与出口都落到用户本来就盯着的地方——底部题号胶囊：
     只读时它从「第 3 / 25 题」变成「已交卷 · 查看结果」，点它直接进成绩页；
     成绩页里再给「重新作答本节」。题面因此和正常作答一模一样，零多余零件。 */
  function setReadonlyChrome(on) {
    var view = els.questionView || document.getElementById('questionView');
    if (!view) return;
    view.classList.toggle('q-readonly', !!on);
    /* 底部胶囊的只读样式挂在 body 上：这里不能用 :has()（会新增 WebKit 兼容指纹），
       class 老 Safari 也吃得下。 */
    try { document.body.classList.toggle('q-readonly-mode', !!on); } catch (eB) { }
    if (els.positionButton) {
      if (on) els.positionButton.dataset.readonly = '1';
      else delete els.positionButton.dataset.readonly;
    }
    paintReadonlyEntry();
    /* 只读进出会让顶栏「计时 + 隐藏」那颗胶囊该不该在场发生变化，顺手刷一次。 */
    try { faceClockGroupShow(); } catch (eC) { }
  }
  /* 底部胶囊文案：只读时换成成绩入口。applyQuestion 每次也会调一次，
     两边共用，避免换题时被题号覆盖回去。 */
  function paintReadonlyEntry() {
    if (!els.position) return;
    if (isReadonly()) {
      els.position.textContent = EN_LANG() ? 'Submitted · View results' : '已交卷 · 查看结果';
      els.position.setAttribute('data-short', EN_LANG() ? 'Results' : '查看结果');
      if (els.positionButton) {
        els.positionButton.setAttribute('aria-label', EN_LANG()
          ? 'Section submitted. Open results.'
          : '本节已交卷，打开成绩');
      }
    }
  }

  /* 只读模式下把作答区的选项/填空框禁用——数据层 setAnswer 锁是双保险。
     划掉（.crossout-toggle）只是草稿标记：不改答案、不进判分、不写 answers，
     交卷后仍允许来回切换（错题回顾点「查看本题」进来也能把误划的选项取消）。 */
  function applyReadonlyAnswers() {
    if (!isReadonly()) return;
    Array.prototype.forEach.call(els.answers.querySelectorAll('button, input'), function (el) {
      if (el.classList && el.classList.contains('crossout-toggle')) return;
      el.disabled = true;
      el.setAttribute('aria-disabled', 'true');
    });
  }
  /* 卡片左上角那个编号：4.5.TD 是练习册版的内部 id，直接印出来像乱码，
     用户认的号就是 4.5。其它（1.1、L2）保持原样。 */
  function codeOf(s) {
    var m = String(s || '').match(/^((?:\d+)\.\d+)\.TD$/i);
    return m ? m[1] : String(s || '');
  }
  function sectionTile(s) {
    var st = A.stats(s);
    var saved = A.secState(s, false) || {};
    var done = isTrueFlag(saved.submitted);
    /* 课外完成：学生用本站之前已经在纸上做完，只标完成、不录假答案。
       磁贴要和真做完区分开，否则「已完成」会让人以为系统里有逐题记录。 */
    var preDone = !!st.preDone && !done;
    var state = (done || preDone) ? 'is-done' : (st.answered ? 'is-active' : 'is-new');
    var tier = tileTier(st.total);
    var name = A.SECTION_CN[s] || s;
    /* 4.5.TD 的目录名本身写成「4.5 圆（练习册）」，卡片左上又已经单独印 4.5，
       不剥前缀就会看到「4.5 / 4.5 圆（练习册）」两遍。只剥与 code 完全相同的前缀。 */
    var cd = codeOf(s);
    if (cd && name.indexOf(cd + ' ') === 0) name = name.slice(cd.length + 1);
    if (!st.total) {
      return '<div class="tile-section drill-section-row ' + tier + ' is-empty" data-empty="1" aria-disabled="true">' +
        '<span class="tile-code">' + esc(codeOf(s)) + '</span>' +
        '<span class="tile-name">' + esc(name) + '</span>' +
        '<span class="tile-empty-badge">待录入</span></div>';
    }
    var href = done ? resultUrl(s) : A.secUrl(s, cursorIndex(saved) + 1);
    return '<a class="tile-section drill-section-row ' + tier + ' ' + state + '" href="' + href + '"' +
      (done ? ' data-result="1"' : '') + '>' +
      '<span class="tile-code">' + esc(codeOf(s)) + '</span>' +
      '<span class="tile-name">' + esc(name) + '</span>' +
      (state === 'is-new' ? '' : '<span class="tile-state ' + state + '">' +
        (preDone ? '课外完成' : stateLabel(state)) + '</span>') + '</a>';
  }
  function rowsHtml(ids) {
    return ids.map(sectionTile).join('');
  }
  var activeBoard = 'unit';
  var ENTRY_TITLES = [
    { key: 'unit', title: '单元练习' },
    { key: 'special', title: '专项训练' },
    { key: 'jiangyi', title: '讲义复习' }
  ];
  var ENTRY_ARROW = '<svg class="entry-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  function entryTile(item) {
    return '<button type="button" class="entry-tile' + (activeBoard === item.key ? ' on' : '') +
      '" data-board="' + item.key + '">' +
      '<b>' + esc(item.title) + '</b>' + ENTRY_ARROW + '</button>';
  }
  /* 讲义数据（112KB）原来是首屏就下：做题页只用它的磁贴，却让每次进入
     都多背一个数据文件。现在改成点「讲义复习」时才拉，先出四条降级磁贴，
     数据到齐再重画；失败也留在降级态，不阻塞做题。 */
  var jyLoading = false;
  function drillAssetV() {
    var s = document.querySelector('script[src*="drill.js"]');
    var m = s && s.src.match(/[?&]v=([^&]+)/);
    return m ? m[1] : '';
  }
  function loadJiangyi(onReady) {
    if (window.TD_JY) { onReady(); return; }
    if (jyLoading) return;
    jyLoading = true;
    var v = drillAssetV(), files = ['data/jiangyi.js', 'data/jiangyi_figures.js', 'jiangyi-core.js'], i = 0;
    (function next() {
      if (i >= files.length) { onReady(); return; }
      var s = document.createElement('script');
      s.src = files[i++] + (v ? '?v=' + v : '');
      s.onload = next;
      s.onerror = function () { jyLoading = false; document.body.setAttribute('data-jy-fallback', '1'); };
      document.head.appendChild(s);
    })();
  }

  /* 讲义数据未就绪时的降级：四条直达磁贴，跳转路径不变。 */
  function jiangyiFallbackTiles() {
    return [1, 2, 3, 4].map(function (n) {
      return '<a class="tile-section drill-section-row tile-sm is-new" href="jiangyi.html?b=JY' + n + '&i=1">' +
        '<span class="tile-code">JY' + n + '</span>' +
        '<span class="tile-name">讲义 JY' + n + '</span></a>';
    }).join('');
  }
  function jiangyiTiles() {
    var J = window.TD_JY;
    if (!J || !J.boards || !J.boardStats) return jiangyiFallbackTiles();
    var html = '';
    J.boards().forEach(function (b) {
      var st = J.boardStats(b.id);
      if (!st || !st.dataReady) return;
      var rows = J.sectionsOf(b.id).map(function (sec) {
        var ss = J.stats(b.id, sec);
        if (!ss.total) {
          return '<div class="tile-section drill-section-row tile-sm is-empty" data-empty="1" aria-disabled="true">' +
            '<span class="tile-code">' + esc(sec) + '</span>' +
            '<span class="tile-name">' + esc(ss.cn || '未命名小节') + '</span>' +
            '<span class="tile-empty-badge">待录入</span></div>';
        }
        var cur = (J.state.last && J.state.last.board === b.id && J.state.last.section === sec)
          ? (J.state.last.i + 1) : 1;
        var submitted = J.submittedOf ? J.submittedOf(sec) : false;
        var state = submitted ? 'is-done' : (ss.answered ? 'is-active' : 'is-new');
        var tier = tileTier(ss.total);
        return '<a class="tile-section drill-section-row ' + tier + ' ' + state + '" href="jiangyi.html?b=' + b.id +
          '&s=' + encodeURIComponent(sec) + '&i=' + cur + '">' +
          '<span class="tile-code">' + esc(sec) + '</span>' +
          '<span class="tile-name">' + esc(ss.cn || sec) + '</span>' +
          (state === 'is-new' ? '' : '<span class="tile-state ' + state + '">' + stateLabel(state) + '</span>') + '</a>';
      }).join('');
      var g = J.groupStats(b.id);
      if (g && g.total) {
        rows += '<a class="tile-section drill-section-row tile-sm is-new" href="jiangyi.html?b=' + b.id +
          '&s=' + encodeURIComponent(g.key) + '&i=1">' +
          '<span class="tile-code">' + esc(g.key) + '</span>' +
          '<span class="tile-name">' + esc(g.label) + '</span></a>';
      }
      html += '<div class="tile-group"><h2 class="drill-group-h">' + esc(b.cn || b.en) + '</h2><div class="tile-grid">' + rows + '</div></div>';
    });
    return html;
  }
  function groupTiles(secs, units, topicMode) {
    var html = '';
    units.forEach(function (u) {
      var members = secs.filter(function (s) {
        return A.UNIT_OF(s) === u && !A.isLegacy(s);
      });
      if (!members.length) {
        if (!topicMode) html += missingUnitGroupHtml(u);
        return;
      }
      /* 中文界面原来跟着写「Unit 1 · 代数核心」，一半英文一半中文；
         英文界面仍旧写 Unit（单元名由词块表换成英文）。 */
      var headCN = document.documentElement.getAttribute('data-lang') !== 'en';
      var head = (headCN ? '单元 ' : 'Unit ') + u + ' · ' + (A.unit(u).cn || '');
      if (topicMode) {
        var gn = A.specialGroupNode ? A.specialGroupNode(u) : null;
        /* 群组节点自己带着「单元 N · 专项练习」/「Unit N · …」前缀；
           这里再补一次单元号，英文界面会叠成
           「Unit 2 · 单元 2 · Targeted Practice」。先剥掉前缀，只留组名。 */
        var groupName = gn && gn.cn
          ? String(gn.cn).replace(/^(?:Unit|单元)\s*\d+\s*·\s*/i, '')
          : '';
        head = (headCN ? '单元 ' : 'Unit ') + u + ' · ' + (groupName || '专项练习');
      }
      html += '<div class="tile-group"><h2 class="drill-group-h">' + esc(head) + '</h2><div class="tile-grid">' + rowsHtml(members) + '</div></div>';
    });
    var legacy = secs.filter(function (s) { return A.isLegacy(s); });
    if (legacy.length) html += '<div class="tile-group"><h2 class="drill-group-h">精编原题组</h2><div class="tile-grid">' + rowsHtml(legacy) + '</div></div>';
    return html;
  }
  function missingUnitGroupHtml(u) {
    /* 离线深链只带当前单元的分片，失败时目录壳里会缺这一整个单元。
       在原单元顺序里留占位分组，别让用户以为 Unit 1 被删了。
       不要用 navigator.onLine 做闸门：连着 Wi-Fi 却没有外网时它照样是 true，
       单元就会从列表里静默消失。缺分片是事实，直接如实说明并给出路。 */
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    var id = typeof u === 'object' ? u.id : u;
    var head = (en ? 'Unit ' : '单元 ') + id + ' · ' + (A.unit(id).cn || '');
    var msg = en
      ? 'This unit is not saved on this device yet. Reconnect and open it once, or complete the pack on the <a href="offline.html">Offline page</a>.'
      : '该单元题库还没下载到本机。联网后打开一次；或到<a href="offline.html">离线页</a>补全离线包。';
    return '<div class="tile-group"><h2 class="drill-group-h">' + esc(head) + '</h2>' +
      '<div class="empty" role="status">' + msg + '</div></div>';
  }
  function renderLanding(active) {
    activeBoard = active || 'unit';
    var reg = allRegularSections(), sp = allSpecialSections();
    els.boardNav.innerHTML = ENTRY_TITLES.map(entryTile).join('');
    var panelHtml;
    if (activeBoard === 'special') panelHtml = groupTiles(sp, specialUnits(), true);
    else if (activeBoard === 'jiangyi') {
      panelHtml = jiangyiTiles();
      if (!window.TD_JY) {
        loadJiangyi(function () {
          if (activeBoard === 'jiangyi') renderLanding('jiangyi');
        });
      }
    }
    else panelHtml = groupTiles(reg, A.UNITS.map(function (u) { return u.id; }));
    els.boardPanel.innerHTML = panelHtml || bankFailNotice();
    els.boardNav.querySelectorAll('[data-board]').forEach(function (b) {
      b.addEventListener('click', function () {
        activeBoard = b.dataset.board;
        var url = new URL(location.href);
        url.searchParams.set('board', activeBoard);
        history.replaceState(null, '', url.href);
        renderLanding(activeBoard);
      });
    });
    renderResume();
    var boardLabel = activeBoard === 'special' ? '专项训练' : activeBoard === 'jiangyi' ? '讲义复习' : '题目练习';
    var boardTitle = document.getElementById('boardTitle');
    if (boardTitle) boardTitle.textContent = boardLabel;
    setExit(null, false);
    document.title = 'SAT Math · ' + boardLabel;
    showView('select');
  }
  function emptyNotice(msg) {
    return '<div class="empty">' + esc(msg) + '</div>';
  }
  /* 题库没到本机时，别只说「请刷新页面重试」：连着 Wi-Fi 却没外网时
     navigator.onLine 仍是 true，刷新一万次也是同一句话，用户没有任何出路。
     这里给两条真能走通的路——刷新一次，或去离线页把离线包补全。 */
  function bankFailNotice() {
    var en = false;
    try { en = document.documentElement.getAttribute('data-lang') === 'en'; } catch (e) {}
    var offline = false;
    try { offline = navigator.onLine === false; } catch (e) {}
    var lead = en
      ? (offline ? 'You are offline and this section is not saved on this device yet. '
                 : 'The section list did not load. ')
      : (offline ? '当前离线，这个板块的题库还没下载到本机。'
                 : '板块列表没有加载成功。');
    var tail = en
      ? 'Refresh once after you are back online, or open the <a href="offline.html">Offline page</a> to complete the offline pack.'
      : '联网后刷新一次；或者到<a href="offline.html">离线页</a>把离线包补全后再试。';
    return '<div class="empty" role="status">' + lead + tail + '</div>';
  }
  function renderSpecialView() {
    var units = specialUnits();
    if (units.indexOf(selectedUnit) < 0) selectedUnit = units[0] || 1;
    renderPicker(els.specialUnitPicker, units, selectedUnit,
      function (u) { selectedUnit = u; renderSpecialView(); },
      function (u) { return groupStats(allSpecialSections().filter(function (s) { return A.UNIT_OF(s) === u; })); });
    var specialRows = allSpecialSections().filter(function (s) { return A.UNIT_OF(s) === selectedUnit; });
    els.specialList.innerHTML = specialRows.length
      ? rowsHtml(specialRows)
      : (units.length
        ? emptyNotice('该单元暂无可选的专项板块。')
        : bankFailNotice());
    var last = A.state.last && A.CATALOG[A.state.last.sec] &&
      (A.isTopicSection(A.state.last.sec) || A.isSpecialSection(A.state.last.sec)) ? A.state.last.sec : null;
    els.specialResumeSlot.innerHTML = last
      ? '<a class="drill-resume" href="' + A.secUrl(last, cursorIndex(A.secState(last, false)) + 1) + '">' +
        '<span class="resume-kicker">继续上次练习</span><span class="resume-sep"> · </span>' +
        '<span class="resume-detail">' + esc(A.sectionLabel(last)) + '</span></a>'
      : '';
    setExit('drill.html', true);
    document.title = PAGE_TITLE + ' · ' + AT('专项训练', 'Targeted Practice') + ' · U' + selectedUnit + ' ' + (A.unit(selectedUnit).cn || '');
    showView('special');
    window.scrollTo(0, 0);
  }

  /* ---------------- section result ---------------- */
  /* Grade with the CURRENT bank, never with a cached verdict: the answer key
     was rebuilt from the workbook, so old localStorage `correct` flags can be
     stale. wrong.html already collects answers with correct === false, so the
     mistakes are in the wrong-answer book automatically once graded here. */
  function gradeSection(sec) {
    /* Grade from the CURRENT disk value, not the in-memory snapshot.
       A stale snapshot (background tab / throttled storage event / fast
       navigation) used to show a fully answered board as all-unanswered. */
    var diskSt = A.secStateDisk(sec);
    var st = diskSt || A.secState(sec, true), list = A.CATALOG[sec] || [];
    // Rebuild the in-memory section from disk so a later save() cannot replay
    // a stale empty copy back over the real answers.
    if (diskSt && A.state && A.state.sections) A.state.sections[sec] = diskSt;
    var rows = list.map(function (q, n) {
      var a = st.answers[q.id], given = a ? a.v : '';
      var answered = !!a && String(given).trim() !== '';
      var correct = answered ? A.isCorrect(q, given) : false;
      if (answered) A.refreshVerdict(sec, q.id, given);
      return { n: n + 1, q: q, given: given, answered: answered, correct: correct, marked: !!(st.marks && st.marks[q.id]) };
    });
    return rows;
  }
  /* resultNoRecord —— 带着 ?result=1&sec=… 进来、但本机根本没有这次练习的任何记录
     （换了设备、清过缓存、从旧书签/别人分享的链接进）时，不能把整卷当成「全部未作答」
     算出一张 0% 的成绩单——那看起来像是考砸了，实际是记录不在本机。
     这种情况明确说明并给回头路。只有「开过卷、只是没答」才走正常 0% 统计。 */
  function setResultTab(t) {
    t = t || document.querySelector('#resultTabs [data-dtab="all"]');
    document.querySelectorAll('#resultTabs [data-dtab]').forEach(function (x) {
      x.classList.toggle('on', x === t);
      x.setAttribute('aria-pressed', x === t);
    });
    $('resultView').classList.toggle('only-wrong', t.dataset.dtab === 'wrong');
    $('resultView').classList.toggle('only-marked', t.dataset.dtab === 'marked');
  }
  function renderResultNoRecord(sec, en) {
    setResultTab();
    els.resultTitle.textContent = A.sectionLabel(sec) + ' · ' + (en ? 'Topic result' : '板块结果');
    els.resultLead.textContent = en
      ? 'No record of this practice on this device — it may have been cleared, or done on another device.'
      : '这台设备上没有这次练习的记录（可能换过设备或清过缓存），所以没有成绩可看。';
    els.resultAccuracy.textContent = '—';
    els.resultFraction.textContent = en ? 'No record' : '无记录';
    els.resultRight.textContent = '—';
    els.resultWrong.textContent = '—';
    els.resultBlank.textContent = '—';
    els.resultTotal.textContent = '—';
    if (els.resultMarked) els.resultMarked.textContent = '—';
    var mkStrip0 = $('resultMarkStrip');
    if (mkStrip0) mkStrip0.hidden = true;
    els.resultNotice.hidden = true;
    if (els.resultMissStrip) els.resultMissStrip.hidden = true;
    if (els.resultMissLead) els.resultMissLead.innerHTML = '';
    if (els.resultMissLinks) els.resultMissLinks.innerHTML = '';
    var noRecAll = $('tabCountAll'), noRecWrong = $('tabCountWrong');
    if (noRecAll) noRecAll.textContent = '';
    if (noRecWrong) noRecWrong.textContent = '';
    els.resultList.innerHTML = '<div class="empty-panel"><p>' +
      (en ? 'You can start this section from question 1.' : '可以从第 1 题重新做一遍这一节。') +
      '</p></div>';
    paintPracticeLink(sec);
    var resultTabsN = $('resultTabs');
    if (resultTabsN) resultTabsN.hidden = true;
    var backN = document.querySelector('#resultView .drill-result-actions .btn.primary');
    if (backN) backN.href = boardUrl(sec);
    setExit(boardUrl(sec), true);
    document.title = PAGE_TITLE + ' · ' + (en ? 'No record' : '无记录') + ' · ' + A.sectionLabel(sec);
    showView('result');
    window.scrollTo(0, 0);
  }
  function hasResultRecord(st) {
    if (!st) return false;
    var answers = st.answers || {};
    return Object.keys(answers).some(function (qid) {
      var a = answers[qid]; return !!(a && String(a.v == null ? '' : a.v).trim());
    }) ||
      Object.keys(st.marks || {}).length > 0 ||
      Object.keys(st.wrongLog || {}).length > 0 ||
      isTrueFlag(st.submitted) ||
      Number(st.cursor) > 0;
  }
  function renderResult(sec) {
    setResultTab();
    var en0 = document.documentElement.getAttribute('data-lang') === 'en';
    /* 有对象不等于有记录：未开始的板块可能被建过空壳 {answers:{},cursor:0}，
       只查对象会把空壳算成 0% 成绩单；纯空壳走无记录。 */
    var saved0 = A.secState(sec, false);
    if (!hasResultRecord(saved0)) { renderResultNoRecord(sec, en0); return; }
    var rows = gradeSection(sec), total = rows.length;
    var right = rows.filter(function (r) { return r.correct; }).length;
    var wrong = rows.filter(function (r) { return r.answered && !r.correct; }).length;
    var blank = total - right - wrong;
    var pct = total ? Math.round(right / total * 100) : 0;

    /* 英文模式下结果页别整段中文：标题、分数句、错题提示都按界面语言出。 */
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    els.resultTitle.textContent = A.sectionLabel(sec) + ' · ' + (en ? 'Topic result' : '板块结果');
    els.resultLead.textContent = '';
    els.resultAccuracy.textContent = pct + '%';
    els.resultFraction.textContent = en ? 'Correct ' + right + ' / ' + total : '答对 ' + right + ' / ' + total + ' 题';
    els.resultRight.textContent = String(right);
    els.resultWrong.textContent = String(wrong);
    els.resultBlank.textContent = String(blank);
    els.resultTotal.textContent = String(total);
    els.resultNotice.hidden = wrong === 0;
    els.resultNoticeText.textContent = wrong
      ? (en ? wrong + (wrong === 1 ? ' missed question' : ' missed questions') + ' added to Wrong Answers.' : wrong + ' 道错题已加入错题回顾。')
      : (en ? 'No missed questions in this section.' : '本板块没有错题。');

    /* 错题速查（2026-12-16 反馈）：错了几题、错在第几题直接摆在逐题结果上方，
       点题号滚到那张卡片；tab 也带上计数，不用一屏屏翻着找哪题红。 */
    var wrongRows = rows.filter(function (r) { return r.answered && !r.correct; });
    var tabAllN = $('tabCountAll'), tabWrongN = $('tabCountWrong');
    if (tabAllN) tabAllN.textContent = String(total);
    if (tabWrongN) tabWrongN.textContent = String(wrong);
    var markedRows = rows.filter(function (r) { return r.marked; });
    if (els.resultMarked) els.resultMarked.textContent = String(markedRows.length);
    var markStrip = $('resultMarkStrip'), markLead = $('resultMarkLead'), markLinks = $('resultMarkLinks');
    if (markStrip) {
      if (markedRows.length) {
        markStrip.hidden = false;
        if (markLead) markLead.innerHTML = en
          ? 'Marked for review: <b>' + markedRows.length + '</b> · tap a number to jump there'
          : '本次标记 <b>' + markedRows.length + '</b> 题 · 点题号直接跳到该题';
        if (markLinks) markLinks.innerHTML = markedRows.map(function (r) {
          return '<button type="button" class="drill-miss-chip drill-mark-chip" data-goto="resRow-' + r.n + '" aria-label="' +
            esc(en ? 'Jump to marked question ' + r.n : '跳到已标记的第 ' + r.n + ' 题') + '">' +
            (en ? 'Q' + r.n : '第 ' + r.n + ' 题') + '</button>';
        }).join('');
      } else {
        markStrip.hidden = true;
        if (markLead) markLead.innerHTML = '';
        if (markLinks) markLinks.innerHTML = '';
      }
    }
    var missStrip = els.resultMissStrip || $('resultMissStrip');
    if (missStrip) {
      if (wrong > 0) {
        missStrip.hidden = false;
        if (els.resultMissLead) els.resultMissLead.innerHTML = en
          ? 'Missed <b>' + wrong + '</b> in this section · tap a number to jump there'
          : '本板块错 <b>' + wrong + '</b> 题 · 点题号直接跳到该题';
        if (els.resultMissLinks) els.resultMissLinks.innerHTML = wrongRows.map(function (r) {
          return '<button type="button" class="drill-miss-chip" data-goto="resRow-' + r.n + '" aria-label="' +
            esc(en ? 'Jump to question ' + r.n : '跳到第 ' + r.n + ' 题') + '">' +
            (en ? 'Q' + r.n : '第 ' + r.n + ' 题') + '</button>';
        }).join('');
      } else {
        missStrip.hidden = true;
        if (els.resultMissLead) els.resultMissLead.innerHTML = '';
        if (els.resultMissLinks) els.resultMissLinks.innerHTML = '';
      }
    }

    els.resultList.innerHTML = rows.map(function (r) {
      var state = !r.answered ? 'blank' : (r.correct ? 'right' : 'wrong');
      var icon = state === 'right' ? RIGHT_ICON : (state === 'wrong' ? WRONG_ICON : BLANK_ICON);
      var label = state === 'right' ? (en ? 'Correct' : '正确') : (state === 'wrong' ? (en ? 'Incorrect' : '错误') : (en ? 'Unanswered' : '未作答'));
      var stem = ((window.TD_TEXT || {})[r.q.id] || {}).stem || r.q.stem || '';
      stem = String(stem).replace(/\s+/g, ' ').trim();
      /* 成绩页整页是中文界面，题干却是英文；不标 lang 时读屏会用中文音读英文题。
         只有确实含英文字母且没有汉字时才标 en，中文题干保持原样。 */
      var stemLang = /[A-Za-z]/.test(stem) && !/[\u3400-\u9fff]/.test(stem) ? ' lang="en"' : '';
      var crossed = window.TD_CROSSOUT ? window.TD_CROSSOUT.list(r.q.id) : [];
      var causeHtml = '';
      if (state === 'wrong' && window.TD_ANALYSIS) {
        var a = window.TD_ANALYSIS.analyze(r.q, r.given, textFor(r.q));
        causeHtml = '<div class="cause-box"><b>' + (en ? 'Why · ' : '错因 · ') + esc(a.title) + '</b><p>' + esc(a.cause) +
          '</p><p class="fix">' + esc(a.fix) + '</p></div>';
      }
      return '<article class="drill-result-row is-' + state + (r.marked ? ' is-marked' : '') + '"' +
        ' id="resRow-' + r.n + '" tabindex="-1"' + '>' +
        '<div class="drill-result-row-head"><span class="drill-result-num">' + (en ? 'Question ' + r.n : '第 ' + r.n + ' 题') + '</span>' +
        (r.marked ? '<span class="res-mark-badge">' + (en ? 'Marked' : '已标记') + '</span>' : '') +
        '<span class="drill-result-state">' + icon + label + '</span></div>' +
        '<p class="drill-result-stem"' + stemLang + ' title="' + esc(stem) + '">' + fmt(stem) + '</p>' +
        '<div class="drill-result-answers"><div><span>' + (en ? 'Your answer' : '你的答案') + '</span><b>' +
        fmt(answerLabel(r.q, r.given)) + '</b></div><div><span>' + (en ? 'Correct answer' : '正确答案') + '</span><b>' +
        fmt(answerLabel(r.q, r.q.answer)) + '</b></div></div>' +
        (crossed.length ? '<div class="tiny muted crossout-note">' + (en ? 'Crossed out: ' + crossed.join(', ') : '划掉：' + crossed.join('、')) + '</div>' : '') +
        causeHtml +
        /* 只读查看（2026-12 恢复）：跳进本题只能看题干/选项/自己的答案，改不了。 */
        '<a class="drill-result-jump" href="' + esc(A.secUrl(sec, r.n)) + '" aria-label="' +
          esc(en ? 'Question ' + r.n + ' · View question' : '第 ' + r.n + ' 题 · 查看本题') + '">' +
          (en ? 'View question' : '查看本题') + '</a>' +
        '</article>';
    }).join('');
    try{if(window.TD_FIG&&window.TD_FIG.upgradeMath)window.TD_FIG.upgradeMath(els.resultList)}catch(e){}
    paintPracticeLink(sec);
    /* 只看错题开关：本板块没有错题时整组隐藏，避免切过去只剩空白。 */
    var tabCountMarkedN = $('tabCountMarked');
    if (tabCountMarkedN) tabCountMarkedN.textContent = markedRows.length ? String(markedRows.length) : '';
    var tabWrongB = $('tabWrong'), tabMarkedB = $('tabMarked');
    if (tabWrongB) tabWrongB.hidden = wrong === 0;
    if (tabMarkedB) tabMarkedB.hidden = markedRows.length === 0;
    var resultTabs = $('resultTabs');
    if (resultTabs) resultTabs.hidden = wrong === 0 && markedRows.length === 0;
    var back = document.querySelector('#resultView .drill-result-actions .btn.primary');
    if (back) back.href = boardUrl(sec);
    setExit(boardUrl(sec), true);
    document.title = PAGE_TITLE + ' · 成绩 · ' + A.sectionLabel(sec);
    showView('result');
    window.scrollTo(0, 0);
  }
  /* 交卷前的检查页。以前「完成本板块并查看结果」直接写 submitted 再跳成绩页，
     没有回头补答的机会；现在先进 Check your work，确认后再提交。 */
  var checkReturnIndex = 0;
  function openCheck() {
    if (!section) return;
    checkReturnIndex = index;
    closeNavigator(false);
    renderCheck();
    showView('check');
    window.scrollTo(0, 0);
    if (els.checkTitle) els.checkTitle.focus({ preventScroll: true });
  }
  function renderCheck() {
    if (!section) return;
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    var st = stateFor(section, false);
    var answered = 0, marked = 0;
    questions.forEach(function (q) {
      var a = st.answers[q.id];
      if (a && String(a.v).trim() !== '') answered++;
      if (st.marks[q.id]) marked++;
    });
    var unanswered = questions.length - answered;
    els.checkKicker.textContent = secLabelText(section) + ' · ' + (en ? 'Review' : '检查');
    els.checkTitle.textContent = en ? 'Check your work' : '检查你的作答';
    els.checkLead.textContent = unanswered
      ? (en
        ? 'You have ' + unanswered + ' unanswered ' + (unanswered === 1 ? 'question' : 'questions') +
          '. Select a question number to go back, or submit this section when you are ready.'
        : '还有 ' + unanswered + ' 道题未答。点题号可以回去补答，确认后再提交本板块。')
      : (en
        ? 'All questions are answered. Select a question number to review, or submit this section.'
        : '所有题目都已作答。点题号可以回看，确认后再提交本板块。');
    els.checkAnswered.textContent = answered + ' / ' + questions.length;
    els.checkUnanswered.textContent = String(unanswered);
    els.checkMarked.textContent = String(marked);
    els.checkGrid.innerHTML = questions.map(function (q, n) {
      var a = st.answers[q.id];
      var isAnswered = !!(a && String(a.v).trim() !== '');
      var isMarked = !!st.marks[q.id];
      var label = (en ? 'Question ' : '第 ') + (n + 1) +
        (en ? ', ' + (isAnswered ? 'answered' : 'unanswered') : ' 题，' + (isAnswered ? '已答' : '未答')) +
        (isMarked ? (en ? ', flagged' : '，已标记') : '');
      return '<button type="button" class="' + (isAnswered ? 'is-answered' : '') +
        (isMarked ? ' is-marked' : '') + '" data-index="' + n + '" aria-label="' + esc(label) + '">' +
        (n + 1) + '</button>';
    }).join('');
    els.checkBack.textContent = en ? 'Go back' : '返回题目';
    els.checkSubmit.textContent = en ? 'Submit section' : '提交本板块';
  }
  function returnToQuestion(n) {
    var target = Math.max(0, Math.min(questions.length - 1, Number(n) || 0));
    applyQuestion(section, target, true, true);
    showView('question');
  }
  /* 写盘队列没落地就跳走，等于把这一笔赌在浏览器肯不肯给事务收尾上：
     成绩页读回旧状态，再把旧状态存一遍，交卷/重做都会静默失效。统一走这里。 */
  function gotoAfterFlush(url) {
    var go = function () { location.href = url; };
    if (window.TD_BIG && typeof TD_BIG.flush === 'function') {
      TD_BIG.flush().then(go).catch(go);
    } else { go(); }
  }
  function submitSection() {
    if (!section) return;
    var st = A.secState(section, true);
    st.submitted = true;
    st.submittedAt = Date.now();
    if (!saveDrill()) {
      /* 交卷标记没落盘就跳成绩页，新页面会读回旧存档：这一节看起来没交，
         用户以为白做。留在检查页，等存储恢复后再点一次提交。 */
      st.submitted = false;
      delete st.submittedAt;
      drillToast(document.documentElement.getAttribute('data-lang') === 'en'
        ? 'Could not save this submission. Clear some browser storage, then submit again.'
        : '交卷没有保存成功。先清理一点浏览器存储，再点一次提交。');
      return;
    }
    if (window.TD_SAVE) window.TD_SAVE.manualSave();
    gotoAfterFlush(resultUrl(section));
  }
  function renderResume() {
    var last = A.state.last && A.CATALOG[A.state.last.sec] ? A.state.last.sec : null;
    if (!last) { els.resumeSlot.innerHTML = ''; return; }
    var st = A.secState(last, false) || { cursor: 0 };
    /* 已交卷的板块不再给「继续上次练习」：继续就是回去改答案。 */
    if (isTrueFlag(st.submitted)) { els.resumeSlot.innerHTML = ''; return; }
    var cur = cursorIndex(st);
    els.resumeSlot.innerHTML = '<a class="drill-resume" href="' + A.secUrl(last, cur + 1) + '">' +
      '<span class="resume-kicker">继续上次练习</span><span class="resume-sep"> · </span>' +
      '<span class="resume-detail">' + esc(A.sectionLabel(last)) + ' <span class="resume-qn">第 ' + (cur + 1) + ' 题</span></span></a>';
  }
  /* 空小节禁用态：误点只弹轻提示，绝不进做题页。 */
  function drillToast(msg) {
    var t = document.getElementById('toast');
    /* 旧页面没有 #toast，drillToast 以前直接 return：禁用计算器点了没反应，
       “去设置开启”的提示根本不存在。没有就临时建一个，别让提示功能靠运气。 */
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      t.style.cssText = 'position:fixed;left:50%;top:auto;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%) translateY(8px);max-width:min(92vw,520px);padding:10px 14px;border-radius:10px;background:rgba(15,35,63,.94);color:#fff;font-size:13px;line-height:1.5;z-index:var(--z-toast,80);opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    t.style.opacity = '1';
    t.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(drillToast._t);
    drillToast._t = setTimeout(function () {
      t.classList.remove('show');
      t.style.opacity = '0';
      t.style.transform = 'translateX(-50%) translateY(8px)';
    }, 2600);
  }
  /* A.save() 现在会明确返回写盘成败：练习页不能像以前一样当作永远成功。
     写失败时内存还在（app-core 已保留），但刷新会丢；提示一次，交卷时更要
     停下来让用户先清理存储，不能直接跳到读旧盘的成绩页。 */
  var drillSaveWarned = false;
  var saveStatusInit = false;
  var savePaintKey = '';
  function saveDrill() {
    var ok = A.save();
    if (!ok && !drillSaveWarned) {
      drillSaveWarned = true;
      drillToast(AT('进度保存失败：本地存储不可写，刷新后可能丢失', 'Could not save progress: browser storage is not writable, so refreshing may lose it.'));
    }
    if (ok) drillSaveWarned = false;
    return ok;
  }
  /* ---------------- question view ---------------- */
  function currentQuestion() { return questions[index] || null; }

  /* ---- 整套专项训练总计时（Tim 2026-12-18 定稿）----
     规则：只作用于专项训练（X.Y.Tn）。一套专项训练的总时限 = 本套题目总数 × 2 分钟，
     整套只有一只倒计时：起表后跨题连续走，不按题重置，也不因答完某题停表。
     到总时限停止整套作答（所有题都关闭），刷新不白送时间、重做才归零重开。
     为什么只给专项训练：单元练习是学知识的地方，掐表只会让人放弃思考；
     专项训练练的是考场节奏，按整套总量掐表才像真实考试。
     计时数据只在本机，不进云端整包 —— 它是辅助读数，不是作答记录。 */
  var CLOCK_UNIT_MS = 120 * 1000;
  var CLOCK_START_KEY = 'tdsat_drill_clock_v2';
  var CLOCK_OUT_KEY = 'tdsat_drill_timeout_v2';
  /* 计时按「冻结的累计用时」存：退出做题页就停表，离开期间墙上时间不计入；
     重新进入从冻结点继续，而不是按某个绝对起算时刻一直累计。 */
  var clockTimer = null, clockCur = null;

  /* 只有专项训练（X.Y.Tn）计时。A.isSpecialSection 是唯一口径，别再另写一套正则。 */
  /* 整套计时跟着「专项训练」这个板块走：3.6.T* 那批 topic 章原来被落下，
     同一块板块里有的带倒计时有的不带，Tim 说「不要有些有有些没有」。 */
  function clockTimed(sec) {
    return !!(sec && ((A.isSpecialSection && A.isSpecialSection(sec)) ||
      (A.isTopicSection && A.isTopicSection(sec))));
  }
  function clockRead(key) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function clockWrite(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { }
  }
  /* 一套题的总时限：本套题目总数 × 2 分钟。没有题目就不出表。 */
  function clockLimitMs(sec) {
    var list = (sec && A.CATALOG) ? A.CATALOG[sec] : null;
    var n = list ? list.length : 0;
    return n > 0 ? n * CLOCK_UNIT_MS : 0;
  }
  function clockCount(sec) {
    var list = (sec && A.CATALOG) ? A.CATALOG[sec] : null;
    return list ? list.length : 0;
  }
  /* 只显示剩余时间，到点封顶 0:00 —— 不再出现 +0:23 那种「超时还在走」。 */
  function clockFmt(leftMs) {
    var left = leftMs > 0 ? leftMs : 0;
    var sec = Math.ceil(left / 1000);
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  function clockAnswered(sec, qid) {
    var st = A.secState(sec, false);
    var a = st && st.answers && st.answers[qid];
    return !!(a && a.v != null && String(a.v).trim() !== '');
  }
  /* 累计用时和到点标记都绑定「某一轮作答」（st.redoAt）：重做会把 redoAt 推到新时间，
     旧记录即使因异步写盘没删干净也认不出来，重做一定从整套总时限重新开始。 */
  function clockRun(sec) {
    var st = sec ? A.secState(sec, false) : null;
    return (st && +st.redoAt) || 0;
  }
  function clockStarts() {
    var all = clockRead(CLOCK_START_KEY);
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  }
  /* 读出本套已冻结的累计用时（毫秒）；轮次对不上、或旧版 startAt 形状都按 0 起算。 */
  function clockLoadElapsed(sec) {
    var one = clockStarts()[sec];
    if (!one || typeof one !== 'object') return 0;
    if ((+one.run || 0) !== clockRun(sec)) return 0;
    if (typeof one.elapsed === 'number' && isFinite(one.elapsed)) return Math.max(0, one.elapsed);
    return 0;
  }
  function clockSaveElapsed(sec, elapsed) {
    var all = clockStarts();
    all[sec] = { elapsed: Math.max(0, elapsed), run: clockRun(sec) };
    clockWrite(CLOCK_START_KEY, all);
  }
  function clockOuts() {
    var all = clockRead(CLOCK_OUT_KEY);
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  }
  /* 到点标记是整套级的：一套时间用完，这套里所有题都停止作答。 */
  function clockOut(sec) {
    var v = sec ? clockOuts()[sec] : null;
    if (!v) return false;
    var run = clockRun(sec);
    if (typeof v === 'object') return (+v.run || 0) === run;
    return run === 0;   /* 旧格式（值为 1）：只有从没重做过的那一轮才算数 */
  }
  /* 顺手清掉上一轮留下的、已经不作数的标记，别让存储里堆垃圾。 */
  function clockSweep(sec) {
    if (!sec) return;
    var all = clockOuts(), one = all[sec], run = clockRun(sec), hit = false, k;
    if (!one || typeof one !== 'object') return;
    if (!('run' in one) && !('at' in one)) {
      for (k in one) {
        if (!Object.prototype.hasOwnProperty.call(one, k)) continue;
        var v = one[k], r = (v && typeof v === 'object') ? (+v.run || 0) : 0;
        if (r !== run) { delete one[k]; hit = true; }
      }
      if (!Object.keys(one).length) { delete all[sec]; hit = true; }
    } else if ((+one.run || 0) !== run) {
      delete all[sec]; hit = true;
    }
    if (hit) clockWrite(CLOCK_OUT_KEY, all);
  }
  function clockMarkOut(sec) {
    var all = clockOuts();
    all[sec] = { at: Date.now(), run: clockRun(sec) };
    clockWrite(CLOCK_OUT_KEY, all);
  }
  /* 重新作答：答案清了，整套的累计用时和到点标记也必须一起清，
     否则重做第一题就卡在上一轮的 0:00 锁里。顺手清掉旧版逐题计时的残留键。 */
  function clockClearSection(sec) {
    if (!sec) return;
    /* 重做/恢复时间先停掉进行中的这一段，否则离开页面时 pagehide 会把旧用时按新 run 写回去。 */
    if (clockCur && clockCur.sec === sec) clockStop();
    var starts = clockStarts();
    if (starts[sec]) { delete starts[sec]; clockWrite(CLOCK_START_KEY, starts); }
    var outs = clockOuts();
    if (outs[sec]) { delete outs[sec]; clockWrite(CLOCK_OUT_KEY, outs); }
    try {
      ['tdsat_drill_clock_v1', 'tdsat_drill_times_v1'].forEach(function (k) {
        var v = clockRead(k);
        if (v && typeof v === 'object' && v.sec === sec) localStorage.removeItem(k);
        else if (v && typeof v === 'object' && v[sec]) { delete v[sec]; localStorage.setItem(k, JSON.stringify(v)); }
      });
      var oldOut = clockRead('tdsat_drill_timeout_v1');
      if (oldOut && typeof oldOut === 'object' && oldOut[sec]) {
        delete oldOut[sec]; localStorage.setItem('tdsat_drill_timeout_v1', JSON.stringify(oldOut));
      }
    } catch (e) { }
  }
  function clockSay(msg) {
    var box = $('drillClockA11y');
    if (box) box.textContent = msg;
  }
  function clockPaint(sec, elapsed, done) {
    var box = $('drillClock'), out = $('clockText');
    if (!box || !out) return;
    var limit = clockLimitMs(sec);
    if (!limit) { clockHide(); return; }
    var left = limit - elapsed;
    if (!(left > 0)) left = 0;
    var over = elapsed >= limit, n = clockCount(sec), total = clockFmt(limit);
    box.hidden = false;
    out.textContent = clockFmt(left);
    box.classList.toggle('is-warn', !done && !over && left <= 30000);
    box.classList.toggle('is-over', over);
    box.classList.toggle('is-done', !!done && !over);
    box.setAttribute('aria-label', EN_LANG()
      ? (over ? 'Time is up for this drill set; answers are closed' : 'Time left in this drill set ' + clockFmt(left))
      : (over ? '本套专项训练已超时，已停止作答' : '本套专项训练剩余 ' + clockFmt(left)));
    box.title = EN_LANG()
      ? 'Special drill: ' + n + ' questions × 2:00 = ' + total + ' total, then answers close'
      : '专项训练：共 ' + n + ' 题 × 2 分钟 = 总时限 ' + total + '，到点停止作答';
    faceClockGroupShow();
  }
  /* 静态剩余：用冻结的累计用时画表，不启动计时器。 */
  function clockPaintStatic(sec) {
    var limit = clockLimitMs(sec);
    if (!limit) { clockHide(); return; }
    clockPaint(sec, clockLoadElapsed(sec), true);
  }
  function clockHide() {
    var box = $('drillClock');
    if (box) {
      if (!box.hidden) box.hidden = true;
      if (box.classList.length || box.getAttribute('style')) { box.classList.remove('is-warn', 'is-over', 'is-done'); }
    }
    faceClockGroupShow();
  }
  function clockStop() {
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    clockCur = null;
  }
  /* 当前累计用时：之前冻结的部分 + 进行中这一段。 */
  function clockElapsedNow() {
    if (!clockCur) return 0;
    return clockCur.elapsed + (Date.now() - clockCur.startedAt);
  }
  /* 退出做题页：把进行中这一段并入累计用时并落盘，再停表；离开期间不再计时。 */
  function clockPause() {
    if (!clockCur) return;
    var elapsed = clockElapsedNow();
    var sec = clockCur.sec;
    clockStop();
    /* 磁盘里同一轮的累计用时若更靠后（另一标签页走得更远/刚写入的新值），
       绝不能用本页较旧的计时把它倒拨回去；只取更大值。 */
    var prior = clockLoadElapsed(sec);
    if (prior > elapsed) elapsed = prior;
    clockSaveElapsed(sec, elapsed);
  }
  /* 到点：整套关上。保留已经写下的答案，只禁用之后的作答。 */
  function clockExpire() {
    if (!clockCur) return;
    var cur = clockCur;
    var elapsed = clockElapsedNow();
    clockStop();
    clockMarkOut(cur.sec);
    clockSaveElapsed(cur.sec, elapsed);
    if (cur.sec !== section) return;
    clockPaint(cur.sec, clockLimitMs(cur.sec), false);
    clockSay(EN_LANG()
      ? 'Time is up for this drill set. Answers are closed.'
      : '本套专项训练时间到了，已停止作答。');
    applyTimeoutLock();
    try { if (!els.nav.hidden) renderNavigator(); } catch (e) { }
  }
  /* 整套倒计时在做题页内一直走：答完当前题、换题都不重置；退出做题页才暂停，到点关门。 */
  function clockTick() {
    if (!clockCur) return;
    var sec = clockCur.sec, limit = clockLimitMs(sec);
    var elapsed = clockElapsedNow();
    if (!limit) { clockHide(); return; }
    if (elapsed >= limit) { clockExpire(); return; }
    var q = currentQuestion();
    var answered = !!(q && sec === section && clockAnswered(sec, q.id));
    clockPaint(sec, elapsed, answered);
    /* 每秒把累计用时落盘：中途退出/刷新都从这个冻结点接着算。 */
    clockSaveElapsed(sec, elapsed);
    if (!clockCur.warn30 && limit - elapsed <= 30000) {
      clockCur.warn30 = 1;
      clockSay(EN_LANG() ? '30 seconds left in this drill set.' : '本套专项训练还剩 30 秒，到点会停止作答。');
    }
  }
  /* 进题不重置：同一轮里跨题共享同一只整套倒计时；退出再进从冻结的累计用时接着算。
     非专项训练、订正模式、只读态都不出表。 */
  function clockEnter(sec, idx) {
    clockStop();
    var q = questions[idx] || null;
    var limit = clockLimitMs(sec);
    /* 单元练习根本不计时：不进 clockSweep（它会读盘 JSON.parse 时钟状态），
       也不反复给已隐藏的计时块写 display:none，避免每次作答/切题无谓重算样式。 */
    if (!q || fixMode || !clockTimed(sec) || !limit) { clockHide(); return; }
    clockSweep(sec);
    /* 已交卷回看：时间不再走，但「还剩多少」是他要看的，
       所以直接按冻结的累计用时画出静态剩余，别再整块藏起来。 */
    if (isReadonly()) { clockPaintStatic(sec); return; }
    if (clockOut(sec)) {
      clockPaint(sec, limit, false);
      applyTimeoutLock();
      return;
    }
    /* 从上次退出时冻结的累计用时接着走，不重新从总时限起算。 */
    var elapsed = clockLoadElapsed(sec);
    if (elapsed >= limit) {
      clockMarkOut(sec);
      clockPaint(sec, limit, false);
      clockSay(EN_LANG() ? 'Time was already up for this drill set.' : '本套专项训练上次就已经到点，已停止作答。');
      applyTimeoutLock();
      return;
    }
    clockCur = { sec: sec, elapsed: elapsed, startedAt: Date.now() };
    clockPaint(sec, elapsed, clockAnswered(sec, q.id));
    clockTimer = setInterval(clockTick, 1000);
  }
  /* 答案改动之后对一次表：整套表本来就在走，只需要保证它没被停掉。 */
  function clockRefresh() {
    if (!section || fixMode || isReadonly()) return;
    var q = currentQuestion();
    if (!q) return;
    if (clockCur) {
      if (!clockOut(section) && !clockTimer) clockTimer = setInterval(clockTick, 1000);
      clockTick();
      return;
    }
    if (!clockOut(section)) clockEnter(section, index);
  }
  /* 这套题还让不让写：整套到点（含此刻已经过点、等不到下一次 tick）就不让。
     订正模式（回头看错题）不受限 —— 那不是在做新题。 */
  function clockBlocked() {
    if (fixMode || !clockTimed(section)) return false;
    if (clockOut(section)) return true;
    var limit = clockLimitMs(section);
    if (!limit) return false;
    var elapsed = clockCur ? clockElapsedNow() : clockLoadElapsed(section);
    if (elapsed >= limit) {
      if (clockCur) clockExpire();
      else {
        clockMarkOut(section);
        clockPaint(section, limit, false);
        applyTimeoutLock();
      }
      return true;
    }
    return false;
  }
  /* 恢复时间（保留答案）：只清本套的计时与到点标记，不动已写答案、不动 redoAt。
     旧逻辑在退出做题页后仍走字扣掉的时间，点这里把本套时间回满、解开锁定接着做。 */
  function restoreTime(sec) {
    sec = sec || section;
    if (!sec || !clockTimed(sec)) return;
    clockClearSection(sec);
    clockStop();
    if (sec === section) {
      render();
      clockEnter(sec, index);
      try { if (!els.nav.hidden) renderNavigator(); } catch (e) { }
    }
    clockSay(EN_LANG()
      ? 'Time restored to full limit. Your answers are kept.'
      : '本套专项训练时间已恢复，答案已保留，继续作答。');
    drillToast(AT('时间已恢复（答案保留），接着做就行', 'Time restored — your answers are kept.'));
  }
  /* 到总时限后的可见状态：选项/输入框禁用，并在题面上方说清是「整套时间用完了」。 */
  function timeoutNote(sec) {
    var p = document.createElement('p');
    p.className = 'drill-timeout-note';
    p.setAttribute('role', 'status');
    var n = clockCount(sec), total = clockFmt(clockLimitMs(sec));
    var span = document.createElement('span');
    span.textContent = AT('本套专项训练共 ' + n + ' 题，总时限 ' + total + '（每题 2 分钟），时间已用完并停止作答。',
      'This drill set has ' + n + ' questions and a total limit of ' + total + ' (2 minutes each). Time is up, so answers are closed.');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'drill-time-restore';
    btn.textContent = AT('恢复时间（保留答案）', 'Restore time (keep answers)');
    btn.addEventListener('click', function () { restoreTime(sec); });
    p.appendChild(span);
    p.appendChild(document.createElement('br'));
    p.appendChild(btn);
    return p;
  }
  function applyTimeoutLock() {
    if (fixMode) return false;
    var q = currentQuestion();
    if (!q || !clockOut(section)) return false;
    /* 只禁作答控件（选项按钮 + 填空输入）；不能把提示条里的「恢复时间」按钮也一并禁掉。 */
    Array.prototype.forEach.call(els.answers.querySelectorAll('.drill-choice, input'), function (el) {
      el.disabled = true;
      el.setAttribute('aria-disabled', 'true');
    });
    var box = els.answers.querySelector('.drill-choices');
    if (box) box.classList.add('is-locked');
    if (!els.answers.querySelector('.drill-timeout-note')) {
      els.answers.insertBefore(timeoutNote(section), els.answers.firstChild);
    }
    Array.prototype.forEach.call(els.answers.querySelectorAll('.drill-time-restore'), function (el) {
      el.disabled = false;
      el.removeAttribute('aria-disabled');
    });
    return true;
  }
  /* 后台标签页的 setInterval 会被节流到分钟级：回前台先补一次，别让读数停在旧值。 */
  document.addEventListener('visibilitychange', function () { if (!document.hidden) clockTick(); });
  /* 直接关页/点链接退出时 showView 不会跑，以前要等下一次 1 秒 tick 才落盘，
     急着退出（或 Safari 后台节流）就会丢掉最后一段甚至整段计时，再进来像被重置。
     离开页面前同步把进行中的一段冻进 tdsat_drill_clock_v2；bfcache 返回时接着走。 */
  function clockPersistNow() {
    try { if (clockCur) clockPause(); } catch (eCP) { }
  }
  window.addEventListener('pagehide', clockPersistNow);
  window.addEventListener('beforeunload', clockPersistNow);
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    if (section && els.questionView && !els.questionView.hidden && !fixMode && !isReadonly() && clockTimed(section)) {
      try { clockEnter(section, index); } catch (ePS) { }
    }
  });

  function textFor(q) { return (window.TD_TEXT || {})[q.id] || {}; }
  function stateFor(sec, create) { return A.secState(sec, create) || { answers: {}, marks: {}, cursor: 0 }; }
  /* 云端/旧版可能把 cursor 写成 1.5：直接塞进数组下标会得到 undefined，
     练习页打开就是空白。游标只认有限数，先向下取整再夹到 0..len-1。 */
  function cursorIndex(st) {
    var n = Number(st && st.cursor);
    return isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  function readLocation() {
    var p = new URLSearchParams(location.search);
    var requested = p.get('sec');
    var sec = A.CATALOG[requested] ? requested : A.SECS[0];
    var list = A.CATALOG[sec], raw = p.get('i'), i;
    if (raw == null) {
      var saved = stateFor(sec, false);
      i = Math.min(list.length - 1, cursorIndex(saved));
    } else {
      i = parseInt(raw, 10);
      i = isFinite(i) ? Math.max(1, Math.min(list.length, i)) - 1 : 0;
    }
    return { sec: sec, index: i };
  }
  function canonicalUrl() {
    var url = new URL(location.href);
    url.searchParams.set('unit', A.UNIT_OF(section));
    url.searchParams.set('sec', section);
    url.searchParams.set('i', String(index + 1));
    return url.href;
  }
  function syncHistory(replace) {
    var href = canonicalUrl();
    try {
      history[replace ? 'replaceState' : 'pushState']({ sec: section, index: index }, '', href);
      return true;
    } catch (e) {
      if (!replace) { location.href = href; return false; }
      return true;
    }
  }

  /* 计算器可见性：只有专项训练/微专题（官方考试形态）才有计算器；
     单元练习一律不出现（2027-01-01 Tim：单元练习里面不能有计算器）。 */
  function calcAllowedNow() {
    return !!(section && (A.isSpecialSection(section) || A.isTopicSection(section)));
  }
  function applyCalcVisibility() {
    if (!section) return;
    var calcBtn = $('btnCalculator');
    if (!calcBtn) return;
    var allow = calcAllowedNow();
    /* 单元练习不出现计算器：不是灰按钮、不是提示文案，是整个不显示。
       只有专项训练 / 微专题（官方本来就有计算器）才露出来。 */
    calcBtn.hidden = !allow;
    calcBtn.removeAttribute('aria-disabled');
    if (calcBtn.classList) calcBtn.classList.remove('is-disabled');
    if (!allow) {
      /* 面板开着时把设置关掉，浮层必须跟着消失，不能留一层挡住题目。 */
      if (U && typeof U.closeCalculator === 'function') {
        try { U.closeCalculator(); } catch (e) { console.warn('关闭计算器失败', e); }
      }
      calcBtn.removeAttribute('aria-label');
      calcBtn.title = '';
      return;
    }
    var calcEn = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en');
    calcBtn.removeAttribute('aria-label');
    calcBtn.title = calcEn ? 'Open calculator' : '打开计算器';
  }

  function applyQuestion(nextSection, nextIndex, replace, focusQuestion) {
    if (!A.CATALOG[nextSection] || !A.CATALOG[nextSection].length) return;
    section = nextSection;
    applyCalcVisibility();
    questions = A.CATALOG[section];
    index = Math.max(0, Math.min(questions.length - 1, nextIndex));
    if (!syncHistory(replace)) return;
    /* 切题只写一次盘：cursor 与 last 同一次 mutation 落盘，不再 setCursor 后 A.save() 双写整包。 */
    A.setCursor(section, index, { sec: section, qid: currentQuestion().id, ts: Date.now() });
    if (bigWriteFailed() && !drillSaveWarned) {
      drillSaveWarned = true;
      drillToast(AT('进度保存失败：本地存储不可写，刷新后可能丢失', 'Could not save progress: browser storage is not writable, so refreshing may lose it.'));
    }
    if (window.TD_SAVE) window.TD_SAVE.autosave();
    setReadonlyChrome(isReadonly());
    var shownQ = questions[index];
    if (shownQ && ansShownQid !== shownQ.id) {
      ansShownQid = shownQ.id;
      qShownAt = Date.now();
      pushTrail(shownQ.id, 'enter', '');
    }
    render();
    clockEnter(section, index);
    if (focusQuestion) {
      window.scrollTo(0, 0);
      var scroller = els.question.closest('.drill-main');
      if (scroller) scroller.scrollTop = 0;
      els.question.focus({ preventScroll: true });
    }
  }
  /* 渲染闸门：四个选项都没有文字 / 矢量图 / 裁图时，不再画四个空按钮，
     直接给一条显式「选项缺失」，避免学生对着空壳乱点（数据侧必须进白名单）。 */
  function choiceMarkup(q, choices, current) {
    var text = textFor(q);
    var figList = text.figure || [];
    var resolver = window.TD_CHOICE_FIGURES;
    var items = ['A', 'B', 'C', 'D'].map(function (letter) {
      var txt = (choices[letter] || '').trim();
      var hit = resolver ? resolver.resolve(q, letter, { text: text }) : null;
      if (hit && hit.source === 'legacy' && txt) hit = null; /* 旧通路保持「有文字先用文字」 */
      var isFig = figList.indexOf(letter) >= 0;
      return {
        letter: letter, txt: txt, isFig: isFig, hit: hit,
        visual: !!(hit && (hit.kind === 'image' || hit.kind === 'vector'))
      };
    });
    if (!items.some(function (it) { return it.txt || it.visual; })) {
      return '<div class="drill-choices" role="group" aria-label="' + AT('答案选项', 'Answer choices') + '" data-choices="missing">' +
        '<p class="drill-choice-missing" style="padding:14px 16px;border:1px dashed var(--line);border-radius:10px;color:var(--sub);margin:0">' +
        '选项缺失：这道题的选项在原书里无法识别，本题暂不可作答。</p></div>';
    }
    var html = '<div class="drill-choices" role="group" aria-label="' + AT('答案选项', 'Answer choices') + '">';
    items.forEach(function (it) {
      var letter = it.letter, selected = current === letter;
      var inner, cls;
      /* 选项图已经把自己的图形信息写进 SVG 的可访问名；再用“选项 A”覆盖，
         读屏就只会听到四个一模一样的按钮。只给裁图选项保留兜底名。 */
      var aria = it.visual && !it.txt && !(it.hit && it.hit.graph)
        ? ' aria-label="' + AT('选项 ' + letter, 'Choice ' + letter) + '"' : '';
      if (it.txt && !(it.hit && it.hit.source === 'field')) {
        inner = window.TD_FIG ? (window.TD_FIG.fmtChoice || window.TD_FIG.fmtMath)(it.txt, q.id) : esc(it.txt);
        cls = '';
      } else if (it.hit && it.visual) {
        inner = it.hit.html;
        cls = it.hit.cls;
      } else if (it.hit && it.hit.kind === 'missing') {
        inner = it.hit.html;
        cls = it.hit.cls;
      } else {
        inner = '<span class="drill-choice-placeholder">图形或公式选项</span>';
        cls = it.isFig ? ' is-figure is-missing' : '';
      }
      html += '<div class="drill-choice-row" data-choice="' + letter + '">' +
        '<button type="button" class="drill-choice' + cls + (it.visual ? ' is-image-option' : '') + (selected ? ' is-selected' : '') +
        '" data-choice="' + letter + '"' + (it.txt && !it.visual ? ' lang="en"' : '') + aria + ' aria-pressed="' + selected +
        '"><span class="drill-choice-letter">' + letter + '</span>' +
        '<span class="drill-choice-text">' + inner + '</span>' +
        '</button>' +
        (window.TD_CROSSOUT ? window.TD_CROSSOUT.buttonHtml(letter, window.TD_CROSSOUT.has(q.id, letter), false) : '') +
        '</div>';
    });
    /* 四个选项都是小表格时按原书摆成两列（A/C 上排、B/D 下排）：每格各一张表 → 共 4 个 */
    if ((html.match(/td-choice-table/g) || []).length >= 4) {
      var stackTbl = (window.TD_CHOICE_TABLE_STACK || {})[q.id];
      html = html.replace('<div class="drill-choices"', '<div class="drill-choices is-table-choices' +
        (stackTbl ? ' is-table-choices-stacked' : '') + '"');
    }
    return html + '</div>';
  }

  /* ---- 草稿板：薄雾层上自由涂画，答案区保持可直接填写（仅练习页，不含模考） ---- */

  /* 草稿纸 65KB 不进首屏：第一次点「草稿」才注入 scratch-pad.js，加载完交给它接管
     （attach 会克隆按钮并自己绑监听，所以这里只需要处理第一次）。 */
  (function bindScratchLazy() {
    var btn = document.getElementById('btnScratch');
    if (!btn) return;
    function assetVer() {
      var s = document.querySelector('script[src*="drill.js?"]');
      var m = s && s.src.match(/[?&]v=([0-9a-zA-Z]+)/);
      return m ? m[1] : '';
    }
    btn.addEventListener('click', function () {
      if (window.ScratchPad && window.ScratchPad.attach) {
        window.ScratchPad.attach(btn);
        if (window.ScratchPad.instance) window.ScratchPad.instance.open();
        return;
      }
      var s = document.createElement('script');
      var v = assetVer();
      s.src = 'scratch-pad.js' + (v ? '?v=' + v : '');
      s.onload = function () {
        var open = function () {
          try { window.ScratchPad.attach(btn); window.ScratchPad.instance.open(); } catch (e) { }
        };
        /* 草稿图片/笔迹改成就地按需读（big-store hydrateRegen），读完再打开。 */
        var hp = (window.TD_BIG && typeof window.TD_BIG.hydrateRegen === 'function') ? window.TD_BIG.hydrateRegen() : null;
        if (hp && typeof hp.then === 'function') hp.then(open, open); else open();
      };
      s.onerror = function () { try { drillToast(AT('草稿纸加载失败，检查网络后重试', 'Sketch pad did not load. Check your connection and try again.')); } catch (e) { } };
      document.head.appendChild(s);
    });
  })();

  function renderAnswers() {
    var q = currentQuestion(), text = textFor(q), st = stateFor(section, false);
    window.TD_CURRENT_QID = q.id;   /* 草稿快照按题目 id 归档，错题页才能对上 */
    var answer = st.answers[q.id], current = answer ? answer.v : '';
    els.answers.innerHTML = '';
    if (q.type === 'mcq') {
      els.answers.innerHTML = choiceMarkup(q, text.choices || {}, current);
      Array.prototype.forEach.call(els.answers.querySelectorAll('.drill-choice'), function (button) {
        button.addEventListener('click', function () { toggleChoice(button.dataset.choice); });
      });
      if (window.TD_CROSSOUT) window.TD_CROSSOUT.bind(els.answers, q.id, false);
      appendLineToggle(els.answers, q);
      return;
    }
    /* 官方两空 grid-in：原页就是两处下划线。判分层（grade-core 的 dualCorrect）
       早就按「第一空, 第二空」解析，但练习页原来只画一个框——题库真有双空题时
       学生根本填不全，必判错且无提示。这里补成两个框，存的就是 "a, b"。 */
    if (q.values && q.values.length > 1) {
      var parts0 = String(current).split(/[,;]/);
      els.answers.innerHTML = '<div class="drill-gridin drill-grid-multi">' +
        q.values.map(function (_, i) {
          var lbl = i === 0 ? '第一空' : (i === 1 ? '第二空' : '第 ' + (i + 1) + ' 空');
          return '<label for="gridAnswer' + i + '">' + lbl + '</label>' +
            '<input id="gridAnswer' + i + '" data-box="' + i + '" type="text" value="' + esc((parts0[i] || '').trim()) + '"' +
            ' autocomplete="off" spellcheck="false" inputmode="decimal" maxlength="6">';
        }).join('') + '<p class="drill-input-warn" id="gridWarn" hidden></p></div>';
      var multi = Array.prototype.slice.call(els.answers.querySelectorAll('.drill-grid-multi input'));
      /* 手机数字键盘没有负号和斜杠：每个空都补两个键（见 grid-keys.js）。 */
      multi.forEach(function (n) { if (window.TDGridKeys) window.TDGridKeys.attach(n); });
      var warnM = $('gridWarn');
      var capBox = function (v) {
        var neg = v.charAt(0) === '-' ? '-' : '';
        var body = neg ? v.slice(1) : v;
        return neg + body.replace(/[^0-9./]/g, '').slice(0, 5);
      };
      var commitMulti = function () {
        var v = multi.map(function (n) { return n.value.trim(); })
          .filter(function (x) { return x !== ''; }).join(', ');
        if (lockGuardSync()) return;
        /* 敲键阶段只存草稿，不判错、不进错题台账（见 commitLiveAnswer）。 */
        queueLiveAnswer(section, q.id, v, fixMode);
        var bad = multi.some(function (n) { var s = n.value.trim(); return s && !/^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/.test(s); });
        warnM.hidden = !bad;
        warnM.textContent = bad ? '每一空只能写数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位' : '';
        multi.forEach(function (n) { n.classList.toggle('is-invalid', bad && !!n.value.trim()); });
        /* 输入阶段只排 800ms 防抖提交，不在这里第二次整包 A.save()；commitLiveAnswer 落盘后刷状态。 */
      };
      multi.forEach(function (n) {
        n.addEventListener('input', function (event) {
          var v = capBox(event.target.value);
          if (v !== event.target.value) event.target.value = v;
          commitMulti();
        });
      });
      multi.forEach(function (n) { n.addEventListener('blur', commitLiveAnswer); });
      appendLineToggle(els.answers, q);
      return;
    }
    els.answers.innerHTML = '<div class="drill-gridin">' +
      '<div class="spr-box-wrap"><input id="gridAnswer" aria-label="输入答案" type="text" value="' + esc(current) + '" autocomplete="off" spellcheck="false" inputmode="decimal" maxlength="6"></div>' +
      '<p class="drill-input-warn" id="gridWarn" hidden></p>' +
      '<div class="spr-preview" aria-hidden="true"><span class="spr-preview-label">' + (FACE_EN() ? 'Answer Preview:' : '答案预览：') + '</span><span class="spr-preview-val"></span></div></div>';
    var gridInput = $('gridAnswer'), gridWarn = $('gridWarn');
    if (gridInput && window.TDGridKeys) window.TDGridKeys.attach(gridInput);
    /* 官方卷面在框下方同一行给 Answer Preview:，3/4 这类分式当场排成竖分式。
       纯展示，判分仍只认 gridInput 的原始字符串。 */
    function paintPreview() {
      var box = els.answers.querySelector('.spr-preview-val');
      if (!box || !gridInput) return;
      var s = String(gridInput.value || '').trim();
      if (!s || s === '-' || s.charAt(s.length - 1) === '/') { box.textContent = s; return; }
      try { box.innerHTML = window.TD_FIG ? window.TD_FIG.fmtMath(s) : esc(s); } catch (e) { box.textContent = s; }
    }
    /* 直接限制：负号不计入长度，正文最多 5 个字符；非法字符当场剔除 */
    function capGrid(v) {
      var neg = v.charAt(0) === '-' ? '-' : '';
      var body = neg ? v.slice(1) : v;
      body = body.replace(/[^0-9./]/g, '').slice(0, 5);
      return neg + body;
    }
    function refreshGridFeedback() {
      var s = gridInput.value.trim();
      var warn = '';
      if (s && /[^0-9./\-]/.test(s)) warn = '只能输入数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位';
      else if (s && !/^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/.test(s)) warn = '格式无效：可写小数（如 0.75）或分数（如 3/4）';
      gridWarn.hidden = !warn;
      gridWarn.textContent = warn;
      gridInput.classList.toggle('is-invalid', !!warn);
    }
    gridInput.addEventListener('input', function (event) {
      var raw = event.target.value;
      var v = capGrid(raw);
      if (v !== raw) event.target.value = v;
      paintPreview();
      if (lockGuardSync()) return;
      queueLiveAnswer(section, q.id, v.trim(), fixMode);
      refreshGridFeedback();
      /* 5 格截断/剔字不能静默：输入框里看到的是自己打的，存进去的却少了几个字符，
         学生只会在判分时发现「明明写对了却算错」。没有格式错误时补一条说明。 */
      if (v !== raw && gridWarn.hidden) {
        gridWarn.hidden = false;
        gridWarn.textContent = '答题卡只有 5 格（负号单独占一格），多出来的字符没有记进去；% $ 逗号这类符号也不能输入';
        gridInput.classList.add('is-invalid');
      }
    });
    if (gridInput) gridInput.addEventListener('blur', commitLiveAnswer);
    refreshGridFeedback();
    paintPreview();
    appendLineToggle(els.answers, q);
  }
  function toggleChoice(letter) {
    if (lockGuardSync()) return; /* 交卷锁定：只读模式 / 别的标签已交卷都不改答案 */
    if (clockBlocked()) return;         /* 专项训练到点：这题已经关了，点什么都不记 */
    var q = currentQuestion(), st = stateFor(section, false);
    var answer = st.answers[q.id], current = answer ? answer.v : '';
    var picked = current === letter ? '' : letter;
    A.setAnswer(section, q.id, picked, fixMode ? { fix: 1 } : null);
    noteAnswer(q, picked);
    afterPersisted();
    Array.prototype.forEach.call(els.answers.querySelectorAll('.drill-choice'), function (button) {
      var selected = button.dataset.choice === picked;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    try { paintFeedback(); } catch (ePF) { }
    if (!els.nav.hidden) renderNavigator();
  }
  /* 保存状态不能只写「自动保存」：那可能是本机，也可能是云端，用户分不清。
     这里读 answer-cloud 的真实最近一次备份结果，本机/云端分开说；云端没备份
     或失败时给琥珀点，别拿绿点兜底。 */
  function clockOf(ts) {
    var d = new Date(Number(ts) || 0);
    if (!d.getTime()) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function cloudInfo() {
    try {
      if (navigator.onLine === false) {
        return { kind: 'offline', hint: '当前离线：答案只在本机，联网后会自动补备份。' };
      }
      var A = window.TD_ANSWER_CLOUD;
      var st = (A && typeof A.status === 'function') ? A.status() : null;
      if (!st || !st.at) {
        return { kind: 'pending', hint: '本机已保存；云端还没有备份记录，登录或联网后会自动补。' };
      }
      if (st.ok) {
        return { kind: 'ok', hint: '本机已保存；云端最近备份：' + clockOf(st.at) + '。' };
      }
      /* WorkBuddy 那条通道要豆包登录，但本机自动开的云端账号可能一直在正常同步。
         只看到 needLogin 就报“失败”，会让用户以为答案没备上；先看本机账号是否活着。 */
      if (st.err === 'needLogin') {
        var anon = null;
        try { anon = (A && typeof A.anonState === 'function') ? A.anonState() : null; } catch (eAnon) { anon = null; }
        if (anon && anon.ok) return { kind: 'ok', hint: '本机已保存；本机云端账号最近备份：' + clockOf(st.at) + '。' };
        return { kind: 'auth', hint: '本机已保存；云端登录已失效，需要重新登录后才会继续备份。' };
      }
      return { kind: 'warn', hint: '本机已保存；云端备份失败：' + (st.err || '未知原因') + '，稍后会自动重试。' };
    } catch (e) {
      return { kind: 'pending', hint: '本机已保存；云端状态暂时读不到。' };
    }
  }
  /* 官考答题面（专项/微专题）照官方卷面一律英文：站点可以是中文，但做题面不掺中文标签
     （Back / Next / Answer Preview / Mark for Review…）。special-drill 由 applySpecialFace 挂。 */
  function FACE_EN(){return true}  // 2026-12-31：做题页 chrome 一律英文
  /* 官考答题面（专项/微专题）照官方卷面一律英文：SAT 是英文考试，这一面不该出现中文标签
     （题号盘 检查作答、恢复时间回满、上一题/下一题…）。special-drill 由 applySpecialFace 挂。 */
  function EN_LANG() {
    try {
      if (document.documentElement.getAttribute('data-lang') === 'en') return true;
      return document.body.classList.contains('special-drill');
    } catch (e) { return false; }
  }

  /* 板块名在题库里只有中文（「Topic 5 · 线性不等式」）。官考面要给英文，就只能自己带一张表；
     表里没有的板块退回「Topic N」，绝不把中文露在英文卷面上。 */
  var TOPIC_EN = {
    '1.7.T1': 'Topic 1 · Systems of Linear Equations',
    '1.7.T2': 'Topic 2 · Linear Equations in One Variable',
    '1.7.T3': 'Topic 3 · Points, Lines and Desmos',
    '1.7.T4': 'Topic 4 · Linear Relationships',
    '1.7.T5': 'Topic 5 · Linear Inequalities',
    '2.6.T17': 'Topic 17 · Ratios, Rates and Unit Conversion',
    '2.7.T17': 'Topic 17 · Ratios, Rates and Unit Conversion',
    '2.6.T18': 'Topic 18 · Percentages',
    '2.7.T18': 'Topic 18 · Percentages',
    '2.7.T19': 'Topic 19 · Distributions, Center and Spread',
    '2.7.T20': 'Topic 20 · Models and Scatterplots',
    '2.7.T21': 'Topic 21 · Probability and Conditional Probability',
    '2.7.T22': 'Topic 22 · Sample Inference and Margin of Error',
    '2.7.T23': 'Topic 23 · Evaluating Statistical Claims',
    '3.6.T6': 'Topic 6 · Quadratic Functions and Modeling',
    '3.6.T7': 'Topic 7 · Polynomials and Factors',
    '3.6.T8': 'Topic 8 · Rational and Radical Expressions',
    '3.6.T9': 'Topic 9 · Exponents and Radicals',
    '3.6.T10': 'Topic 10 · Equations and Inequalities in Context',
    '3.6.T11': 'Topic 11 · Function Notation and Graphs',
    '3.6.T12': 'Topic 12 · Quadratic Equations and the Discriminant',
    '3.6.T13': 'Topic 13 · Nonlinear Models',
    '3.6.T14': 'Topic 14 · Function Graphs',
    '3.6.T15': 'Topic 15 · Absolute Value',
    '3.6.T16': 'Topic 16 · Transforming Function Expressions',
    '4.5.T24': 'Topic 24 · Area and Volume',
    '4.5.T25': 'Topic 25 · Geometry Review',
    '4.5.T26': 'Topic 26 · Right Triangles and Trigonometry',
    '4.5.T27': 'Topic 27 · Circles'
  };
  function secLabelText(s) {
    var raw = A.sectionLabel ? String(A.sectionLabel(s) || '') : String(s || '');
    if (!EN_LANG() || !s) return raw;
    if (TOPIC_EN[s]) return TOPIC_EN[s];
    /* 中文尾巴剥掉，只留「Topic N」这种中性英文，宁可少信息也不混中文 */
    return raw.replace(/\s*·\s*[^A-Za-z]+$/, '') || raw;
  }
  var saveBase = '本机自动保存';
  var saveBaseTitle = '每次作答都会自动写入本机，刷新或退出不会丢。';
  var saveBusy = false;
  var drillSaveWarned = false;
  var gearKind = 'pending', gearError = false, gearTimer = null, gearTries = 0;
  function syncGearSaveLabel(kind, isError) {
    gearKind = kind;
    gearError = isError;
    var gear = document.querySelector('.drill-context-right .td-acct-btn.ctx-settings');
    if (!gear) return false;
    var en = EN_LANG();
    var cloudText = isError ? (en ? 'local save error' : '本机存档异常')
      : kind === 'ok' ? (en ? 'answers backed up to cloud' : '答案已上云')
        : kind === 'pending' ? (en ? 'answers local only' : '答案仅本机')
          : kind === 'auth' ? (en ? 'cloud sign-in needed' : '云端需登录')
            : kind === 'warn' ? (en ? 'cloud sync failed' : '云端同步失败')
              : (en ? 'offline, local only' : '离线仅本机');
    var label = (en ? 'Settings' : '设置') + (en ? ': ' : '：') + cloudText;
    gear.setAttribute('aria-label', label);
    gear.title = label;
    return true;
  }
  function scheduleGearSaveLabel() {
    gearTries = 0;
    if (gearTimer) { clearTimeout(gearTimer); gearTimer = null; }
    function tick() {
      if (syncGearSaveLabel(gearKind, gearError) || gearTries++ >= 30) { gearTimer = null; return; }
      gearTimer = setTimeout(tick, 100);
    }
    tick();
  }
  try { window.addEventListener('td:settings-host', scheduleGearSaveLabel); } catch (e) { }
  function paintSaveState(base, title, isError) {
    if (!els.save) return;
    var c = isError ? { kind: 'local', hint: '' } : cloudInfo();
    var narrow = false;
    try { narrow = window.matchMedia('(max-width:640px)').matches; } catch (e) { }
    var shown = base;
    /* 390 宽顶栏只给保存状态约 170px。完整句子会被截成「云端待同...」，
       手机上把本机那半句压到「已存 14:32」，云端只留「待同步」。 */
    if (narrow) {
      if (base.indexOf('存档异常') >= 0 || base.indexOf('保存失败') >= 0) {
        shown = base;
      } else if (c.kind === 'pending' || c.kind === 'auth') {
        shown = '仅本机';
      } else if (c.kind === 'warn') {
        shown = '已存';
      } else {
        var hm = (base.match(/\d{1,2}:\d{2}/) || [''])[0];
        shown = hm ? ('已存 ' + hm) : '已存';
      }
    }
    var suffix = '';
    if (!isError) {
      /* 以前 pending / warn 都写“待同步”，看起来像在慢慢上传，其实是两种不同处境：
         pending=云端还没有任何备份记录（多半是没登录），warn=备份真的失败了。 */
      if (c.kind === 'pending') suffix = narrow ? ' · 未上云' : ' · 云端未备份';
      else if (c.kind === 'auth') suffix = narrow ? ' · 需登录' : ' · 云端需登录';
      else if (c.kind === 'warn') suffix = narrow ? ' · 同步失败' : ' · 云端同步失败';
      else if (c.kind === 'offline') suffix = narrow ? ' · 离线' : ' · 离线仅本机';
    }
    var action = '';
    if (!isError && c.kind === 'pending') action = ' 点此打开设置，登录后自动备份。';
    else if (!isError && c.kind === 'auth') action = ' 点此打开设置，重新登录云端账号。';
    else if (!isError && c.kind === 'warn') action = ' 点此立即重试云端备份。';
    /* 英文模式：这条状态是页面上唯一常驻中文（词典翻不了「已存 14:32」这种
       带时间的动态串），直接按语言出词。 */
    if (EN_LANG()) {
      var hm = (shown.match(/\d{1,2}:\d{2}/) || [''])[0];
      var isErr = base.indexOf('存档异常') >= 0 || base.indexOf('保存失败') >= 0;
      if (narrow) {
        shown = isErr ? 'Save error'
          : (c.kind === 'pending' || c.kind === 'auth') ? 'Local only'
            : c.kind === 'warn' ? 'Saved'
              : (hm ? 'Saved ' + hm : 'Saved');
        suffix = '';
      } else {
        shown = isErr ? 'Save error' : (hm ? 'Saved ' + hm : 'Saved locally');
        suffix = ({
          pending: ' · not backed up',
          auth: ' · cloud sign-in needed',
          warn: ' · cloud sync failed',
          offline: ' · offline, local only'
        })[c.kind] || '';
      }
      action = c.kind === 'pending' ? ' Open settings to sign in for backup.'
        : c.kind === 'auth' ? ' Open settings to sign in again.'
          : c.kind === 'warn' ? ' Retry cloud backup now.' : '';
      var t0 = (c.hint || '').match(/\d{1,2}:\d{2}/);
      title = isError
        ? (base.indexOf('保存失败') >= 0
          ? 'Answers could not be written to this device — free some space or export a backup.'
          : 'Local save is in an unusual format; answers still go to the local backup — export a copy first.')
        : 'Answers save to this device as you work — refreshing or leaving will not lose them.';
      if (!isError && c.kind === 'ok') title += ' Last cloud backup: ' + (t0 ? t0[0] : '—') + '.';
      else if (c.kind === 'pending') title += ' No cloud backup yet — it will back up after you sign in.';
      else if (c.kind === 'auth') title += ' Cloud sign-in expired — sign in again to resume backup.';
      else if (c.kind === 'warn') title += ' Cloud backup failed; it will retry automatically.';
      else if (c.kind === 'offline') title += ' Offline: answers stay here and back up when you are online.';
    }
    var finalTitle = title + (EN_LANG() || !c.hint ? '' : ' ' + c.hint) + action;
    var finalLabel = shown + suffix + (EN_LANG() ? '. ' : '。') + title + (EN_LANG() || !c.hint ? '' : ' ' + c.hint) + action;
    /* 同一分钟里连续答题，保存状态条的文字/属性完全没变：别每答一题都重写
       顶栏 DOM 触发整页样式重算。 */
    var paintKey = finalLabel + '|' + finalTitle + '|' + c.kind + '|' + (isError ? '1' : '0');
    if (paintKey === savePaintKey) return;
    savePaintKey = paintKey;
    els.save.textContent = shown + suffix;
    els.save.title = finalTitle;
    /* WCAG 2.5.3 label-in-name：可访问名必须以按钮上的可见文案开头。
       原来把详细说明放在最前面，axe 在桌面练习页报 label-content-name-mismatch；
       读屏用户按“已存 14:32”找按钮时也对不上。 */
    els.save.setAttribute('aria-label', finalLabel);
    els.save.setAttribute('data-cloud', c.kind);
    /* 顶栏齿轮上的保存指示灯只认 body 上的类：ok / err（CSS 不再用 :has 探测子节点） */
    document.body.classList.toggle('save-ok', c.kind === 'ok');
    document.body.classList.toggle('save-err', c.kind !== 'ok');
    /* 手机顶栏把 #saveStatus 隐藏成 display:none，读屏用户就完全听不到保存结果。
       单独放一个视觉隐藏的 polite 状态区；桌面重复播报反而吵，因此只在窄屏写入。 */
    if (els.saveA11y) {
      els.saveA11y.textContent = narrow ? (els.save.getAttribute('aria-label') || (shown + suffix)) : '';
    }
    /* 手机 390 把保存状态文字藏起来，只剩设置键上的颜色点。颜色本身不能
       作为唯一的信息载体；把同一状态并进设置键的可访问名，读屏用户也能知道
       答案到底在不在云端。可见文案「设置 / Settings」仍在最前面，满足
       WCAG 2.5.3 label-in-name。 */
    syncGearSaveLabel(c.kind, isError);
    scheduleGearSaveLabel();
  }
  /* BigStore 的写盘是异步的：setItem 先成功返回，IndexedDB 事务失败后才知道。
     所以不能在点击那一刻就宣布「已保存」；失败事件到达时把顶栏改成失败态，
     下一次真正落盘成功再让刷新逻辑改回来。 */
  function bigWriteFailed() {
    try { return !!(window.TD_BIG && TD_BIG.writeState && TD_BIG.writeState('tdsat_app_v1') === 'fail'); } catch (e) { return false; }
  }
  function paintStorageWriteFailed() {
    var narrow = false;
    try { narrow = window.matchMedia('(max-width:640px)').matches; } catch (e) { }
    saveBase = narrow ? '保存失败' : '保存失败：本地存储不可写';
    saveBaseTitle = '答案未能写入本机，请检查浏览器存储空间。';
    paintSaveState(saveBase, saveBaseTitle, true);
    if (els.save) els.save.classList.add('is-error');
  }
  function retryCloud() {
    if (saveBusy || !els.save) return;
    if (els.save.classList.contains('is-error')) {
      drillToast(AT('本机存储写入失败：先清理一点空间或导出本机备份，再试。', 'Could not write to this device. Free some space or export a local backup, then try again.'));
      return;
    }
    var c = cloudInfo();
    if (c.kind === 'ok' || c.kind === 'offline') return;
    if (c.kind === 'auth') {
      if (openAccountPanel('account', AT('云端登录已失效，请到设置里重新登录。', 'Cloud sign-in expired. Sign in again from Settings.'))) return;
      /* 英文界面下设置按钮的 aria-label 是 “Settings”，按中文文案查会落空；
         优先用类名定位，中文 aria-label 只作兜底。 */
      var authGear = document.querySelector('.td-acct-btn.ctx-settings') || document.querySelector('button[aria-label="设置"]');
      if (authGear) { authGear.click(); return; }
      drillToast(AT('云端登录已失效，请到设置里重新登录。', 'Cloud sign-in expired. Sign in again from Settings.'));
      return;
    }
    if (c.kind === 'pending') {
      /* 没登录/还没备份时，直接开设置里的账户页，比让用户自己找齿轮快。 */
      if (openAccountPanel('account', AT('登录后会自动开启云端备份。', 'Cloud backup turns on automatically after you sign in.'))) return;
      var gear = document.querySelector('.td-acct-btn.ctx-settings') || document.querySelector('button[aria-label="设置"]');
      if (gear) { gear.click(); return; }
      drillToast(AT('登录后会自动开启云端备份。', 'Cloud backup turns on automatically after you sign in.'));
      return;
    }
    var A = window.TD_ANSWER_CLOUD;
    if (!A || typeof A.backupNow !== 'function') {
      drillToast(AT('云端模块还没加载完，稍后再点一次。', 'The cloud module has not finished loading. Tap again in a moment.'));
      return;
    }
    saveBusy = true;
    els.save.textContent = EN_LANG() ? 'Retrying cloud…' : '正在重试云端…';
    els.save.title = EN_LANG() ? 'Pushing this device’s answers to the cloud.' : '正在把本机答案补传到云端。';
    var done = function () {
      saveBusy = false;
      paintSaveState(saveBase, saveBaseTitle, false);
    };
    try {
      var p = A.backupNow('manual');
      if (p && typeof p.then === 'function') p.then(done, done);
      else setTimeout(done, 1200);
    } catch (e) {
      saveBusy = false;
      paintSaveState(saveBase, saveBaseTitle, false);
      drillToast(AT('云端重试失败：', 'Cloud retry failed: ') + (e && e.message ? e.message : AT('未知原因', 'unknown reason')));
    }
  }
  /* 落盘后的状态条刷新：写盘已经由 A.setAnswer / A.toggleMark / mutating 接口完成，
     这里不再第二次 A.save()（一次点选双写整包是卡顿主因）。 */
  function paintSavedResult(ok) {
    var narrow = (function () { try { return window.matchMedia('(max-width:640px)').matches; } catch (e) { return false; } })();
    var now = new Date();
    var hm = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
    saveBase = ok ? ('本机已保存 ' + hm) : (narrow ? '保存失败' : '保存失败：本地存储不可写');
    saveBaseTitle = ok ? ('答案已保存（' + hm + '），刷新或退出不会丢。') : '答案未能写入本机，请检查浏览器存储空间。';
    paintSaveState(saveBase, saveBaseTitle, !ok);
    els.save.classList.toggle('is-error', !ok);
    if (window.TD_SAVE) window.TD_SAVE.autosave();
    try { clockRefresh(); } catch (eClock) { }
    if (fixMode && ok && !fixToastShown) {
      fixToastShown = true;
      drillToast(AT('已记录订正：回错题本这道会标「已在练习中订正」', 'Correction saved: this question will show as “corrected in practice” in Wrong Answers.'));
    }
  }
  function afterPersisted() {
    paintSavedResult(!bigWriteFailed());
  }
  function setSaved() {
    /* A.save() 现在返回真实写入结果：配额满/无痕下不能再无条件写「已保存」，
       否则用户刷新后答案没了，还会以为落盘成功。走 saveDrill 复用失败提示。 */
    var ok = saveDrill();
    if (bigWriteFailed()) ok = false;
    /* 失败时 paintSavedResult 会显示「保存失败：本地存储不可写」。 */
    paintSavedResult(ok);
  }
  function refreshSaveStatus() {
    if (bigWriteFailed()) { paintStorageWriteFailed(); return; }
    if (!window.TD_SAVE) {
      /* TD_SAVE 是后加载的：这里不能直接 return，否则首屏会一直停在 HTML 的
         「自动保存」，用户看不出到底是本机还是云端。先把本机口径画上。 */
      saveBase = '本机自动保存';
      saveBaseTitle = '每次作答都会自动写入本机，刷新或退出不会丢。';
      paintSaveState(saveBase, saveBaseTitle, false);
      return;
    }
    var st = window.TD_SAVE.inspect();
    if (st.status === 'ok') {
      saveBase = '本机自动保存';
      saveBaseTitle = '每次作答都会自动写入本机，刷新或退出不会丢。';
      paintSaveState(saveBase, saveBaseTitle, false);
    } else if (st.status === 'corrupt' || st.status === 'version-mismatch') {
      /* 2026-12-11：原来先画红字再自修，于是每次坏档都会先闪一下「存档异常」，
         修好又变回绿的——Tim 那张「绿点 + 存档异常」的截图就是这么来的。
         顺序倒过来：先修，修好了直接出绿，只有真修不动才报红。 */
      var rep = null;
      try { rep = window.TD_SAVE.repair(); } catch (eRep) { rep = null; }
      if (rep && rep.ok && rep.repaired) {
        saveBase = '本机自动保存';
        saveBaseTitle = '本机存档已修复，自动保存已恢复。';
        paintSaveState(saveBase, saveBaseTitle, false);
        if (typeof drillToast === 'function') {
          drillToast(AT('本机存档已修复' + (rep.answered ? '，' + rep.answered + ' 题作答还在' : '') + '；自动保存已恢复', 'Local save repaired' + (rep.answered ? ', ' + rep.answered + ' answers kept' : '') + '; autosave is working again.'));
        }
        /* 修好了就到此为止：再往下画一次红色会把刚恢复的绿字又盖回去。 */
        return;
      }
      /* 题库还没就绪（懒加载）时先别报红：等题库到了，开机自修会重跑并广播
         td:archive-repaired，那时这里会被重新画一次。 */
      if (rep && rep.status === 'not-ready') {
        saveBase = '本机自动保存';
        saveBaseTitle = '正在检查本机存档；题库就绪后会自动校正。';
        paintSaveState(saveBase, saveBaseTitle, false);
        return;
      }
      /* 真修不动才报红：这时候才有必要让用户导出备份。 */
      saveBase = '存档异常';
      saveBaseTitle = '本机存档格式异常；答案仍会写入本机备份，建议先导出本机备份。';
      paintSaveState(saveBase, saveBaseTitle, true);
    } else {
      saveBase = '本机自动保存';
      saveBaseTitle = '每次作答都会自动写入本机，刷新或退出不会丢。';
      paintSaveState(saveBase, saveBaseTitle, false);
    }
  }
  /* progress-save 在开机时就把坏档修好了（那时候顶栏还没画）：修完要重画一次，
     否则页面会一直停在 HTML 里的「自动保存」，用户以为没修。 */
  try {
    window.addEventListener('td:storage-write-failed', function (ev) {
      var k = String((ev && ev.detail && ev.detail.key) || '');
      /* 草稿/笔迹写失败只影响手写层，不能把「答案已保存」也拉红。 */
      if (k !== 'tdsat_app_v1' && k !== 'tdsat_progress_save_v1') return;
      paintStorageWriteFailed();
    });
  } catch (e) { }
  window.addEventListener('td:archive-repaired', function (ev) {
    var d = ev && ev.detail;
    if (!d || !d.repaired) return;
    try { refreshSaveStatus(); } catch (e) { }
  });
  function updateMark() {
    /* hidden 属性会被工具条 display:flex 覆盖（按钮照样显示），必须用 style.display */
    els.mark.style.display = isReadonly() ? 'none' : '';
    var marked = !!stateFor(section, false).marks[currentQuestion().id];
    els.mark.setAttribute('aria-pressed', String(marked));
    var en = FACE_EN();
    els.mark.title = marked ? (en ? 'Unmark question' : '取消标记') : (en ? 'Mark for Review' : '标记本题');
    els.mark.setAttribute('aria-label', marked ? (en ? 'Unmark question' : '取消标记') : (en ? 'Mark for Review' : '标记本题'));
    els.markLabel.textContent = en ? 'Mark for Review' : (marked ? '已标记' : '标记');
  }
  /* A section is one self-contained block: navigation stays inside it and the
     last question leads to the result page instead of bleeding into the next
     section. No correctness is shown while answering. */
  function relativeTarget(direction) {
    var en = FACE_EN();
    if (direction < 0) {
      if (index > 0) return { sec: section, index: index - 1, label: en ? 'Back' : '上一题' };
      return null;
    }
    if (index < questions.length - 1) return { sec: section, index: index + 1, label: en ? 'Next' : '下一题' };
    return { finish: true, label: en ? 'Check your work' : '检查作答' };
  }
  function updateFooter() {
    /* 先把答题面定下来（专项要挂 special-drill），文案才知道该走英文还是中文 */
    applySpecialFace(!!section && !!els.questionView && !els.questionView.hidden);
    var en = FACE_EN();
    var previous = relativeTarget(-1), next = relativeTarget(1);
    var boardLink = document.querySelector('#questionView .drill-context-link');
    if (boardLink) boardLink.href = boardUrl(section);
    setExit(boardUrl(section), true);
    els.footerSection.textContent = secLabelText(section);
    els.currentSection.textContent = secLabelText(section);
    /* 草稿键不能拿这行翻译后的文字当键：切中英文会变成另一个键，学生的笔迹
       看起来就丢了。这里把板块编号留在 data-sec 上，草稿板优先读它。 */
    try {
      els.footerSection.setAttribute('data-sec', section);
      els.currentSection.setAttribute('data-sec', section);
    } catch (eSec) { }
    faceClockGroupShow();
    syncAnsChrome();
    els.position.textContent = en
      ? 'Question ' + (index + 1) + ' of ' + questions.length
      : '第 ' + (index + 1) + ' / ' + questions.length + ' 题';
    els.position.setAttribute('data-short', (index + 1) + ' / ' + questions.length);
    els.positionButton.setAttribute('aria-label', en
      ? 'Question navigator: ' + (index + 1) + ' of ' + questions.length
      : '题目导航：第 ' + (index + 1) + ' / ' + questions.length + ' 题');
    /* 已交卷的板块：底部胶囊不再报题号，改为成绩入口（写在题号之后，免得被覆盖）。 */
    paintReadonlyEntry();
    els.number.textContent = String(index + 1);
    /* 板块内标题带板块名（页签/分享卡能看出在哪一板块）；题号不进标题，
       逐题改标题会让标题栏闪。 */
    var curQ = questions[index];
    var unitCn = curQ && A.unit ? (A.unit(curQ.unit) || {}).cn : '';
    document.title = PAGE_TITLE + (unitCn ? ' · U' + curQ.unit + ' ' + unitCn : '') + ' · ' + secLabelText(section);
    [els.previous, els.next].forEach(function (button, n) {
      var target = n ? next : previous;
      var label = target ? target.label : (n ? (en ? 'Next' : '下一题') : (en ? 'Back' : '上一题'));
      button.disabled = !target;
      button.dataset.sec = target && !target.finish ? target.sec : '';
      button.dataset.index = target && !target.finish ? String(target.index) : '';
      button.dataset.finish = target && target.finish ? '1' : '';
      button.querySelector('.drill-nav-label').textContent = label;
      /* 最后一题的「下一题」实际上会进入检查页；只改可见文字不改
         aria-label，读屏仍报 Next。两边必须同时改。 */
      button.setAttribute('aria-label', label);
    });
  }
  /* 2026-12-11：输入框每敲一个字符就 setAnswer，于是「1」这个中间态被当场判错、
     写进错题台账，人最后填的 1.732 反而没记上（Tim 的原话：录的是我第一次填的）。
     现在敲键只落「草稿」（opts.live：存答案、不判错、不写台账），停手 800ms 或
     失焦/换题时再提交一次正式的判分。 */
  var liveTimer = null, livePend = null;
  function commitLiveAnswer() {
    if (!livePend) return;
    var p = livePend;
    livePend = null;
    if (p && clockOut(p.sec)) { if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; } return; }
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
    A.setAnswer(p.sec, p.qid, p.v, p.fix ? { fix: 1 } : null);
    var lq = (A.CATALOG[p.sec] || []).filter(function (it) { return it.id === p.qid; })[0];
    if (lq) { noteAnswer(lq, p.v); if (p.sec === section) { try { paintFeedback(); } catch (eP) { } } }
    if (!els.nav.hidden) { try { renderNavigator(); } catch (eN) { } }
    if (p.sec === section) { try { afterPersisted(); } catch (eSaveUi) { } }
  }
  function queueLiveAnswer(sec, qid, v, fix) {
    if (clockBlocked()) return;   /* 到点关题后，输入框里打的东西一律不落盘 */
    livePend = { sec: sec, qid: qid, v: v, fix: fix };
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(commitLiveAnswer, 800);
  }
  try {
    window.addEventListener('beforeunload', commitLiveAnswer);
    document.addEventListener('visibilitychange', function () { if (document.hidden) commitLiveAnswer(); });
  } catch (eLive) { }

  var SPR_DIR_HTML = '<div class="pgy-dir-content">' +
    '<b class="pgy-dir-title">Student-produced response directions</b>' +
    '<ul class="pgy-dir-list">' +
    '<li>If you find <strong>more than one correct answer</strong>, enter only one answer.</li>' +
    '<li>You can enter up to 5 characters for a <strong>positive</strong> answer and up to 6 characters (including the negative sign) for a <strong>negative</strong> answer.</li>' +
    '<li>If your answer is a <strong>fraction</strong> that doesn&#39;t fit in the provided space, enter the decimal equivalent.</li>' +
    '<li>If your answer is a <strong>decimal</strong> that doesn&#39;t fit in the provided space, enter it by truncating or rounding at the fourth digit.</li>' +
    '<li>If your answer is a <strong>mixed number</strong> (such as <span class="pgy-mixed"><span>3</span><span class="pgy-frac"><span>1</span><span>2</span></span></span>), enter it as an improper fraction (7/2) or its decimal equivalent (3.5).</li>' +
    '<li>Don&#39;t enter <strong>symbols</strong> such as a percent sign, comma, or dollar sign.</li>' +
    '</ul>' +
    '<img class="pgy-dir-example" src="icons/spr-directions-example.png" alt="Examples of acceptable and unacceptable student-produced responses">' +
    '</div>';
  /* 填空题（student-produced response）按蒲公英 NSAT 参考页：左 50% 常驻答题说明，
     5px 拖拽分隔条，右栏题号带/题干/输入框；选择题没有左栏，正文按 70% 流式居中。 */
  /* 2027-01-01 Tim：分隔条可拖到底、两栏跟着变（列宽由 calcPush 按 --pgy-cols 算）。 */
  window.__tdSplitRatio = 0.5;
  function bindSplitDrag(st) {
    var div = st.querySelector('.pgy-split-divider');
    if (!div || div.dataset.dragBound) return;
    div.dataset.dragBound = '1';
    var drag = null, push = function () { try { TD_UI.refreshCalcPush(); } catch (eS) { } };
    function set(L) { var b = st.__splitBase || 0; if (b > 0) { window.__tdSplitRatio = Math.max(0, Math.min(1, L / b)); push(); } }
    div.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      drag = { x: e.clientX, l: st.__splitL || 0 };
      try { div.setPointerCapture(e.pointerId); } catch (eP) { }
      e.preventDefault();
      document.body.classList.add('pgy-split-dragging');
    });
    div.addEventListener('pointermove', function (e) { if (drag) set(drag.l + e.clientX - drag.x); });
    function end(e) { if (!drag) return; drag = null; try { div.releasePointerCapture(e.pointerId); } catch (eP) { } document.body.classList.remove('pgy-split-dragging'); }
    div.addEventListener('pointerup', end);
    div.addEventListener('pointercancel', end);
  }
  /* 有左 directions 栏（分栏）就收起左上角 Direction；选择题保留，窄屏收起。 */
  function syncDirectionBtn() {
    var b = document.getElementById('btnDirections');
    if (!b) return;
    var st = document.getElementById('stage-answer'), narrow = false;
    try { narrow = !!(window.matchMedia && window.matchMedia('(max-width:640px)').matches); } catch (e) { }
    if ((st && st.classList.contains('pgy-split')) || narrow) b.style.setProperty('display', 'none', 'important');
    else b.style.removeProperty('display');
  }
  function syncGridSplit(q) {
    var stage = document.getElementById('stage-answer');
    if (!stage) return;
    var numeric = !!(q && q.type !== 'mcq') && !isReadonly() && !fixMode;
    var wide = true;
    try { wide = !window.matchMedia || window.matchMedia('(min-width: 641px)').matches; } catch (eW) { }
    var on = numeric && wide;
    if (on) {
      if (!stage.querySelector('.pgy-split-dir')) {
        var aside = document.createElement('aside');
        aside.className = 'pgy-split-dir';
        aside.setAttribute('aria-label', 'Student-produced response directions');
        aside.innerHTML = SPR_DIR_HTML;
        var div = document.createElement('div');
        div.className = 'pgy-split-divider';
        div.setAttribute('aria-hidden', 'true');
        div.innerHTML = '<span class="pgy-split-grip"></span>';
        stage.insertBefore(div, stage.firstChild);
        stage.insertBefore(aside, div);
      }
      stage.classList.add('pgy-split');
      bindSplitDrag(stage);
    } else {
      stage.classList.remove('pgy-split');
    }
    try { TD_UI.refreshCalcPush(); } catch (eC) { }
    syncDirectionBtn();
  }
  try {
    window.addEventListener('resize', function () {
      try { syncGridSplit(currentQuestion()); } catch (eR) { }
    });
  } catch (eRs) { }
  function render() {
    commitLiveAnswer();
    var q = currentQuestion(), text = textFor(q);
    var stemRaw = (text.stem || q.stem || '题干文字暂缺。').trim() || '题干文字暂缺。';
    els.stem.innerHTML = window.TD_FIG ? (window.TD_FIG.stemHTML ? window.TD_FIG.stemHTML(stemRaw) : window.TD_FIG.fmtMath(stemRaw)) : esc(stemRaw);
    updateFooter(); renderAnswers(); applyReadonlyAnswers(); applyTimeoutLock(); updateMark(); syncGridSplit(q);
    try{if(window.TD_UI&&window.TD_UI.refreshCalcPush)window.TD_UI.refreshCalcPush()}catch(eCP){}
    /* 存档状态在开机/题库就绪时检查一次即可；切题不再每页解析整份存档 + 重画顶栏。 */
    if (!saveStatusInit || !window.TD_SAVE) { refreshSaveStatus(); if (window.TD_SAVE) saveStatusInit = true; }
    insertFigure(q); // geometry figure block (inserted before #answerArea)
    paintFeedback();
    upMml(els.question);
    if (!window.__TD_FIRST_Q_FIRED) {
      window.__TD_FIRST_Q_FIRED = 1;
      /* 等首题真的画到屏幕上再叫账号脚本；在 render 里同步发事件，
         浏览器还没布局，账号下载会继续和首题的图/选项抢带宽。 */
      var ping = function () { try { document.dispatchEvent(new Event('td:first-question')); } catch (eFirst) { } };
      if (window.requestAnimationFrame) window.requestAnimationFrame(function () { setTimeout(ping, 0); });
      else setTimeout(ping, 0);
    }
  }
  function insertFigure(q) {
    var old = els.question.querySelectorAll('.td-figure, .td-figure-pair');
    old.forEach(function (n) { n.remove(); });
    if (!window.TD_FIG) return;
    var fig = window.TD_FIG.showFigure(q);
    if (!fig) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = fig;
    /* 同 exam.js：题干说 “shown above” 时图要落在文字上方，不能一律塞到选项前。 */
    var figAbove = /shown\s+(?:above|in\s+the\s+(?:table|graph|figure|chart|scatterplot|bar\s+(?:graph|chart))\s+above)|^\s*Note:\s*Figure not drawn to scale\./i.test(q.stem || '');
    els.question.insertBefore(wrap.firstChild, figAbove ? els.stem : els.answers);
  }
  function appendLineToggle(area, q) {
    if (!window.TD_FIG || !window.TD_FIG.hasLine(q)) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'td-line-toggle';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = '查看图形答案 · Show graph answer';
    var box = document.createElement('div');
    box.className = 'td-lineanswer';
    box.hidden = true;
    area.appendChild(btn);
    area.appendChild(box);
    btn.addEventListener('click', function () {
      var open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open && !box.dataset.filled) {
        box.innerHTML = window.TD_FIG.lineAnswer(q);
        box.dataset.filled = '1';
      }
    });
  }
  function renderNavigator() {
    var st = stateFor(section, false);
    var en = EN_LANG();
    /* 2027-01-01 Tim：题号盘标题要和页面左上角的板块名一字不差，别再挂 “ Questions”。 */
    els.navTitle.textContent = secLabelText(section);
    /* 题号盘开着时重绘（比如答完一题刷新已答态）会把旧按钮整体换掉：
       先记住焦点在第几题，重建后放回同一颗按钮，别让键盘焦点掉回 body。 */
    var focusedIdx = -1;
    try {
      var ae = document.activeElement;
      if (ae && els.grid.contains(ae) && ae.dataset && ae.dataset.index != null) focusedIdx = Number(ae.dataset.index);
    } catch (e) { }
    /* 2026-12-28 Tim 推翻 12-27 的做法：做题过程中题号盘不许透露对错（答错的格子
       标红等于边做边报分），一律只显示「已答=蓝 / 未答=虚线 / 标记=旗 / 当前=定位点」，
       与官方 Bluebook 一致；交卷后进入只读回顾时，才在同一个题号盘里标红/绿。 */
    var readonly = isReadonly();
    var correctMap = {};
    if (readonly) {
      gradeSection(section).forEach(function (r) { correctMap[r.q.id] = r.correct; });
    }
    els.grid.innerHTML = questions.map(function (item, n) {
      var ans = st.answers[item.id];
      var answered = ans && String(ans.v).trim() !== '';
      var marked = !!st.marks[item.id], current = n === index;
      var wrong = readonly && answered && correctMap[item.id] === false;
      var right = readonly && answered && correctMap[item.id] === true;
      var label = en
        ? ('Question ' + (n + 1) + ', ' + (answered ? 'answered' : 'unanswered') +
          (wrong ? ', incorrect' : (right ? ', correct' : '')) + (marked ? ', marked' : '') + (current ? ', current question' : ''))
        : ('第 ' + (n + 1) + ' 题，' + (answered ? '已答' : '未答') +
          (wrong ? '，答错' : (right ? '，答对' : '')) + (marked ? '，已标记' : '') + (current ? '，当前题' : ''));
      return '<button type="button" class="' + (answered ? 'is-answered' : '') + (right ? ' is-correct' : '') +
        (marked ? ' is-marked' : '') +
        (wrong ? ' is-wrong' : '') + (current ? ' is-current' : '') + '" data-index="' + n + '" aria-label="' + esc(label) + '"' +
        (current ? ' aria-current="step"' : '') + '>' + (n + 1) + '</button>';
    }).join('');
    if (focusedIdx >= 0 && focusedIdx < questions.length) {
      var fbtn = els.grid.querySelector('button[data-index="' + focusedIdx + '"]');
      if (fbtn) { try { fbtn.focus(); } catch (eF) { } }
    }
    /* 「完成并查看结果」是错的承诺：点它只进检查页，不交卷。而且第 1 题还没答时
       摆一个大按钮，只会让人误以为可以提前结束。改成「检查作答」，至少答过一题才露。 */
    if (els.finish) {
      var answeredCount = 0;
      questions.forEach(function (q) {
        var a = st.answers[q.id];
        if (a && String(a.v).trim() !== '') answeredCount++;
      });
      /* 做题中：答过一题才露「检查作答」；交卷后：最底一颗直接通往本板块成绩。 */
      els.finish.hidden = fixMode || (!isReadonly() && answeredCount === 0);
      els.finish.textContent = isReadonly()
        ? (en ? 'View results' : '查看本板块成绩')
        : (en ? 'Go to Review Page' : '检查作答');
      els.finish.title = isReadonly()
        ? (en ? 'Open this section\'s results' : '打开本板块成绩')
        : (en ? 'Opens the review page; it does not submit the section.' : '打开检查页，不会直接交卷。');
      var finishFoot = els.finish.parentNode;
      if (finishFoot) finishFoot.hidden = els.finish.hidden;
    }
    /* 随时可把本套时间回满（保留答案）：放在题号盘面板底部、不占官考顶栏；
       到点锁死时题面上方提示条里另有一颗直达按钮。 */
    /* 图例跟着可见语义走：做题中只有 当前/未答/标记/已答，交卷后才多出 答对/答错，
       否则图例里写着「答错」做题时却看不到红格，等于自己打脸。 */
    var lgOk = document.getElementById('navLegendOk'), lgNo = document.getElementById('navLegendNo');
    if (lgOk) lgOk.hidden = !isReadonly();
    if (lgNo) lgNo.hidden = !isReadonly();
    var panel = document.querySelector('.drill-nav-panel');
    if (panel) {
      var tbtn = document.getElementById('drillTimeRestorePanel');
      if (!tbtn) {
        tbtn = document.createElement('button');
        tbtn.type = 'button';
        tbtn.id = 'drillTimeRestorePanel';
        tbtn.className = 'drill-time-restore-panel';
        tbtn.addEventListener('click', function () {
          restoreTime(section);
          try { closeNavigator(false); } catch (eC) { }
        });
      }
      if (clockTimed(section) && !isReadonly() && !fixMode) {
        tbtn.textContent = en ? 'Restore time to full (keep answers)' : '恢复时间回满（保留答案）';
        tbtn.title = en
          ? 'Reset this drill set clock to full limit without clearing answers.'
          : '把本套剩余时间恢复成整套总时限并重新计时；已写的答案全部保留';
        if (!tbtn.parentNode) panel.appendChild(tbtn);
        tbtn.hidden = false;
      } else if (tbtn.parentNode) {
        tbtn.parentNode.removeChild(tbtn);
      }
    }
  }
  function openNavigator() {
    /* 2026-12-28 Tim：交卷后「再在这里显示」对错。只读回顾里照样开题号盘——
       这一盘此刻就是成绩速览（红=答错、绿=答对、旗=标记），盘底换成「查看成绩」。 */
    /* 只允许一层浮层：开题号盘先广播，草稿/参考/计算器收到会自己关掉。 */
    if (window.TD_UI) {
      try {
        if (!openNavigator._bound) {
          TD_UI.onOther('nav', function () { closeNavigator(false); });
          openNavigator._bound = true;
        }
      } catch (e) { }
      try { TD_UI.announce('nav'); } catch (e2) { }
    }
    navOpener = document.activeElement;
    renderNavigator();
    /* 只读回顾里检查按钮没有意义；按钮的可见性统一由 renderNavigator() 决定，
       这里不再二次覆盖，否则第 1 题未作答时会被重新露出来。 */
    els.nav.hidden = false;
    if (window.TD_UI && TD_UI.syncExpanded) TD_UI.syncExpanded('questionNav', true);
    document.body.classList.add('drill-nav-open');
    try { window.TD_SYNC_UI && window.TD_SYNC_UI(); } catch (eSync1) { }
    var current = els.grid.querySelector('.is-current') || els.grid.querySelector('button');
    if (current) current.focus();
  }
  function closeNavigator(restoreFocus) {
    els.nav.hidden = true;
    if (window.TD_UI && TD_UI.syncExpanded) TD_UI.syncExpanded('questionNav', false);
    document.body.classList.remove('drill-nav-open');
    try { window.TD_SYNC_UI && window.TD_SYNC_UI(); } catch (eSync2) { }
    if (restoreFocus && navOpener) navOpener.focus();
  }

  /* ---------------- wiring ---------------- */
  els.previous.addEventListener('click', function () {
    if (!els.previous.disabled) applyQuestion(els.previous.dataset.sec, parseInt(els.previous.dataset.index, 10), false, true);
  });
  els.next.addEventListener('click', function () {
    if (els.next.disabled) return;
    if (els.next.dataset.finish === '1') { if (!isReadonly()) openCheck(); return; }
    applyQuestion(els.next.dataset.sec, parseInt(els.next.dataset.index, 10), false, true);
  });
  els.checkBack.addEventListener('click', function () { returnToQuestion(checkReturnIndex); });
  els.checkSubmit.addEventListener('click', submitSection);
  /* 成绩页的「重新作答本节」（paintPracticeLink 在已交卷时把链接改成这个身份）。 */
  if (els.resultPracticeLink) {
    els.resultPracticeLink.addEventListener('click', function (e) {
      if (this.dataset.redo !== '1') return;
      e.preventDefault();
      redoSection(this.dataset.sec || section);
    });
  }
  /* 只看错题：切 tab 只切显隐（CSS 收掉对/未答行），不重新渲染整页。 */
  document.querySelectorAll('#resultTabs [data-dtab]').forEach(function (t) {
    t.addEventListener('click', function () { setResultTab(t); });
  });
  /* 错题速查条：点「第 N 题」直接滚到那张错题卡并短暂描边，不切 tab。 */
  var drillTargetTimer = 0;
  var resultViewEl = $('resultView');
  if (resultViewEl) {
    resultViewEl.addEventListener('click', function (event) {
      var chip = event.target.closest && event.target.closest('.drill-miss-chip[data-goto]');
      if (!chip) return;
      var row = document.getElementById(chip.getAttribute('data-goto'));
      if (!row) return;
      document.querySelectorAll('.drill-result-row.is-target').forEach(function (n) { n.classList.remove('is-target'); });
      row.classList.add('is-target');
      try { row.focus({ preventScroll: true }); } catch (e) { try { row.focus(); } catch (e2) {} }
      try { row.scrollIntoView({ block: 'center' }); } catch (e) { row.scrollIntoView(); }
      clearTimeout(drillTargetTimer);
      drillTargetTimer = setTimeout(function () { row.classList.remove('is-target'); }, 2000);
    });
  }
  els.checkGrid.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-index]');
    if (!button) return;
    returnToQuestion(parseInt(button.dataset.index, 10));
  });
  els.positionButton.addEventListener('click', openNavigator);
  els.nav.addEventListener('click', function (event) {
    /* 点叉时 event.target 是按钮里的 svg/path，不是按钮本身；
       必须向上找 [data-nav-close]，否则叉看起来完全没反应。 */
    if (event.target.closest && event.target.closest('[data-nav-close]')) { closeNavigator(true); return; }
    if (event.target === els.nav) closeNavigator(true);
    /* 底部「检查作答」以前压根没绑点击。 */
    if (event.target.closest && event.target.closest('#btnFinish')) {
      if (fixMode) return;
      if (isReadonly() && section) { location.href = resultUrl(section); return; }
      openCheck(); return;
    }
  });
  els.grid.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-index]');
    if (!button) return;
    closeNavigator(false);
    applyQuestion(section, parseInt(button.dataset.index, 10), false, true);
  });
  /* 题号盘是 aria-modal 浮层，Tab 必须留在盘内。之前只在打开时聚焦一次，
     之后 Tab 会直接跳回页面顶部的“跳到主要内容”，读屏用户找不到题号网格。 */
  function navFocusables() {
    return Array.prototype.filter.call(
      els.nav.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.disabled && n.getClientRects().length > 0; }
    );
  }
  function trapNavTab(event) {
    var list = navFocusables();
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1], active = document.activeElement;
    var inside = !!(active && els.nav.contains(active));
    if (event.shiftKey && (!inside || active === first)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (!inside || active === last)) { event.preventDefault(); first.focus(); }
  }
  /* 设置/意见箱/公式/计算器/图片导入/草稿板打开时，页面被遮罩挡住，
     但 Shift+1..4 仍会落到这里的全局 keydown：用户看不见题目，却能
     把某个选项悄悄划掉并写进 localStorage。任何浮层在场就先关掉快捷键，
     关闭浮层后按键才重新生效。 */
  function blockingLayerOpen() {
    try {
      if (document.body.classList.contains('scratch-on')) return true;
      return !!document.querySelector(
        '#questionNav:not([hidden]),#fbPanel[data-open="1"],' +
        '.td-acct-layer[data-open="1"],.bb-modal-layer:not([hidden]),' +
        '.bb-calc-panel:not([hidden]),#imgImportPanel:not([hidden]),#mwMask:not([hidden]),' +
        '#ansTrailLayer:not([hidden]),#ansMoreMenu:not([hidden])'
      );
    } catch (e) { return false; }
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      var trailLayer = document.getElementById('ansTrailLayer');
      if (trailLayer && !trailLayer.hidden) { event.preventDefault(); closeTrail(true); return; }
      var moreMenu = document.getElementById('ansMoreMenu');
      if (moreMenu && !moreMenu.hidden) { event.preventDefault(); toggleMoreMenu(false); var mb = document.getElementById('ansMore'); if (mb) try { mb.focus(); } catch (eMb) { } return; }
    }
    if (event.key === 'Escape' && !els.nav.hidden) { event.preventDefault(); closeNavigator(true); return; }
    if (event.key === 'Tab' && !els.nav.hidden) { trapNavTab(event); return; }
    if (event.repeat || els.questionView.hidden || !section || !questions.length) return;
    /* 交卷后的只读模式也放行 Shift+1..4：划掉只是草稿标记，不改答案、不影响判分。 */
    var letter = window.TD_CROSSOUT && window.TD_CROSSOUT.keyLetter(event);
    if (!letter || window.TD_CROSSOUT.isEditableTarget(event.target) || (window.ScratchPad && window.ScratchPad.isOpen())) return;
    if (blockingLayerOpen()) return;
    var q = currentQuestion();
    if (!q || q.type !== 'mcq') return;
    var row = els.answers.querySelector('.drill-choice-row[data-choice="' + letter + '"]');
    if (!row) return;
    event.preventDefault();
    window.TD_CROSSOUT.toggleRow(row, q.id, letter);
  });
  els.mark.addEventListener('click', function () {
    if (isReadonly()) return; /* 交卷锁定：只读模式不能改标记 */
    var mq = currentQuestion();
    A.toggleMark(section, mq.id);
    pushTrail(mq.id, stateFor(section, false).marks[mq.id] ? 'mark' : 'unmark', '');
    afterPersisted(); updateMark();
    if (!els.nav.hidden) renderNavigator();
  });
  function offlineBankNotice() {
    /* 首次只打开板块列表就断网，深链所需的 uN/tN/fN 分片本来不在首装包里。
       以前会静默停在列表，用户以为点错了；这里给一条可执行的说明，不伪造题目。 */
    if (!els.boardPanel || navigator.onLine !== false) return;
    var en = document.documentElement.getAttribute('data-lang') === 'en';
    var msg = en
      ? 'You are offline and this section is not saved on this device yet. Reconnect and open it once, or download the complete pack from the <a href="offline.html">Offline page</a>.'
      : '当前离线，这个板块的题库还没下载到本机。联网后打开一次即可，或先到<a href="offline.html">离线页</a>补全离线包。';
    els.boardPanel.insertAdjacentHTML('afterbegin', '<div class="empty" role="status">' + msg + '</div>');
  }
  function routeFromUrl() {
    var p = new URLSearchParams(location.search);
    if (p.get('result') === '1' && A.CATALOG[p.get('sec')]) { renderResult(p.get('sec')); return; }
    if (p.get('board') === 'special' || p.get('board') === 'jiangyi') { renderLanding(p.get('board')); return; }
    if (p.get('topic') === '1' || p.get('special') === '1') {
      selectedUnit = parseInt(p.get('unit'), 10) ||
        (p.get('topic') === '1' ? 3 : (p.get('special') === '1' ? 1 : 0));
      renderSpecialView(); return;
    }
    if (p.get('board') === 'unit' || (p.get('unit') && !p.get('sec'))) {
      renderLanding('unit'); return;
    }
    if (!p.get('sec') || !A.CATALOG[p.get('sec')]) {
      renderLanding();
      if (p.get('sec')) offlineBankNotice();
      return;
    }
    var target = readLocation();
    /* 已交卷的板块进只读查看模式（2026-12 需求恢复）：能看题和自己的答案，不能改。 */
    showView('question');
    applyQuestion(target.sec, target.index, true, true);
  }
  window.addEventListener('popstate', function () {
    try { routeFromUrl(); } catch (e) { fatalLoadError(); }
  });

  /* Back/forward cache must not leave a stale view on the main page.
     注意：board=special / board=unit 的 URL 实际渲染的是落地页(selectView)，
     bfcache 恢复时必须回到落地页并重新渲染（刷新板块统计）；
     旧映射把 board=special 指到从未渲染过的 specialView，导致返回键后出现
     "专项训练空列表"的空骨架页（2026-11-23 修复）。 */
  /* 别处交卷后，大仓库会广播这次写盘并触发一个 storage 事件：
     立刻把本页刷成只读，不用等人点选项才发现。 */
  window.addEventListener('storage', function (event) {
    var key = event && (event.key || '');
    if (!key || key !== 'tdsat_app_v1' || !section) return;
    if (secSubmitted(section) || (event.newValue && event.newValue.indexOf('"submitted"') === -1)) return;
    try {
      var st = event.newValue ? JSON.parse(event.newValue) : null;
      var s2 = st && st.sections && st.sections[section];
      if (s2 && isTrueFlag(s2.submitted) && !fixMode) location.reload();
    } catch (eS) { }
  });
  /* 切回这个标签页时先自查一次：另一个标签已经交卷就刷成只读，别等人点了才反应。 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !section || !A.CATALOG[section]) return;
    lockedElsewhere();
  });
  window.addEventListener('focus', function () {
    if (!section || !A.CATALOG[section]) return;
    lockedElsewhere();
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    var p = new URLSearchParams(location.search);
    if (p.get('result') === '1' && A.CATALOG[p.get('sec')]) { showView('result'); return; }
    if (p.get('topic') === '1' || p.get('special') === '1') { showView('special'); return; }
    if (p.get('board') === 'special' || p.get('board') === 'unit' || (p.get('unit') && !p.get('sec'))) {
      renderLanding(p.get('board') === 'special' ? 'special' : 'unit');
      return;
    }
    if (p.get('sec') && A.CATALOG[p.get('sec')]) { showView('question'); return; }
    showView('select');
  });

  /* 「更多」菜单点到外面/别处就收回去（菜单项自己 stopPropagation 处理）。 */
  document.addEventListener('click', function (ev) {
    var menu = document.getElementById('ansMoreMenu');
    if (!menu || menu.hidden) return;
    var t = ev.target;
    if (t && t.closest && (t.closest('#ansMoreMenu') || t.closest('#ansMore'))) return;
    toggleMoreMenu(false);
  });
  /* 空小节（0 题）禁用态：点击只弹提示，不进做题页。 */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('[data-empty]')) {
      drillToast(AT('本节题目尚未录入，先在题库里补题', 'This section has no questions yet. Add them to the question bank first.'));
    }
  });
  if (U && typeof U.bindTools === 'function') {
    U.bindTools({ reference: 'btnReference', calculator: 'btnCalculator', allowCalculator: true });
  } else { console.warn('app-ui 未加载，练习页工具按钮暂不可用'); }
  /* 计算器按钮的显示完全交给 applyCalcVisibility()：设置没开就 hidden，
     没有「灰按钮点一下跳设置」那条中间态（2026-12-29 Tim 要求）。
     允许时点击直接由 app-ui 的 openCalculator 接管，这里不再拦事件。 */
  applyCalcVisibility();
  try {
    window.addEventListener('td:prefs', function () { applyCalcVisibility(); });
  } catch (e) { console.warn('监听计算器偏好失败', e); }
  /* Manual "save / restore" buttons were removed: every answer is auto-saved
     to disk (and the desktop shell mirrors it every 5s). No user action needed. */
  if (els.save) {
    els.save.addEventListener('click', retryCloud);
    els.save.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); retryCloud(); }
    });
  }
  try {
    setInterval(function () {
      if (!els.save || els.save.classList.contains('is-error')) return;
      paintSaveState(saveBase, saveBaseTitle, false);
    }, 20000);
    window.addEventListener('online', function () { paintSaveState(saveBase, saveBaseTitle, false); });
    window.addEventListener('offline', function () { paintSaveState(saveBase, saveBaseTitle, false); });
    /* 保存状态是常驻中文长句，i18n 的字典翻不了「已存 14:32」这种动态串；
       paintSaveState 本身有英文分支，语言切过去后必须重画一次。 */
    window.addEventListener('td-lang-change', function () {
      paintSaveState(saveBase, saveBaseTitle, !!(els.save && els.save.classList.contains('is-error')));
    });
    var saveResizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(saveResizeTimer);
      saveResizeTimer = setTimeout(function () { paintSaveState(saveBase, saveBaseTitle, false); }, 120);
    });
  } catch (e) { console.warn('云端保存状态监听失败', e); }

  try { sessionStorage.removeItem(LOAD_RETRY_KEY); } catch (e) { }
  A.nav('drill');
  try { if (!inResultView && inQuestionView) showRedoUndo(); } catch (e) { console.warn('显示撤销条失败', e); }

  try {
    if (inResultView) {
      renderResult(resultSec);
    } else if (inQuestionView) {
      var initial = readLocation();
      /* 已交卷的板块进只读查看模式（URL 直开/后退键也一致）：能看不能改。 */
      showView('question');
      applyQuestion(initial.sec, initial.index, true, false);
    } else {
      routeFromUrl();
    }
  } catch (e) { fatalLoadError(); }
})();
