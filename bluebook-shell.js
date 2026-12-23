/* TD SAT Math · test-day layout
   Presentation-only layer: lays the existing DOM out like a timed-test screen
   (header + tool labels). It reproduces no particular product's screen — the
   cues it follows (header row, tool row, clock, answer card) are generic
   conventions of timed tests. No answer/grading logic.
   Runs on drill.html and exam.html; only touches the active answering state. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* 界面语言：只有「官方模考」和「英文界面」才把工具条强制成 Bluebook 英文。
     练习页在中文界面里若也强制英文，就会出现「Reference / 退出 / 作答自动保存」
     这种中英混排（2026-11-28 巡检发现）。 */
  function langEn() {
    try { return !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); } catch (e) { return false; }
  }
  function officialMock() { return /[?&]mode=mock(&|$|\b)/.test(location.search); }
  function forceEn() { return officialMock() || langEn(); }

  /* 题号导航必须高于答案区（答案区 z-index:var(--z-panel,65)），否则选项卡片会盖住弹层；
     仍低于草稿画布(70)与草稿工具栏(71)，不会挡住书写工具。 */
  function injectNavLayer() {
    var ID = 'td-nav-layer-fix';
    if (document.getElementById(ID)) return;
    var st = document.createElement('style');
    st.id = ID;
    st.textContent = '#questionNav{z-index:var(--z-drawer,68)!important}';
    document.head.appendChild(st);
  }

  function isDrillQuestion() {
    /* 只看视图是否可见：直接打开 /drill.html?unit=… 恢复上次作答时 URL 没有 sec，
       旧条件会让顶栏不套 Bluebook 工具簇，设置齿轮只能浮在题目上压住选项。 */
    var q = $('questionView');
    return !!(q && !q.hidden);
  }
  function isExamQuestion() {
    var s = $('stage-answer');
    return !!(s && !s.hidden);
  }

  var EXIT_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>';

  function setText(el, txt) { if (el) el.textContent = txt; }

  /* 板块名统一排版：只认「编号 · 名称」这一种形状（例：「1.1 · 线性方程与函数图像」）。
     其它文本一律原样返回——官方页签、提示语、含「·」的普通句子都不动，
     免得把 "Estimated SAT Math Score · 200–800" 这类标签也改成空格。 */
  function sectionText(raw) {
    var s = String(raw || '').trim();
    var m = s.match(/^(\d+(?:\.\d+)*)\s*·\s*(\S.*)$/);
    if (!m) return s;
    return (m[1] + ' ' + m[2]).replace(/\s+/g, ' ');
  }

  function dressDrill() {
    var bar = document.querySelector('#questionView .drill-context-inner');
    if (!bar || bar.dataset.bb) return;
    /* 答题面的顶底栏现在由 drill.js 的 faceBuildBar（示范皮）统一装配：
       这里再重建一次 .bb-toolcluster 会把 Direction/药丸/工具组全清掉。 */
    if (document.getElementById('btnDirections')) return;
    bar.dataset.bb = '1';

    var left = bar.querySelector('.drill-context-left');
    if (left) {
      /* 顶栏只留真实板块名；旧的孤立品牌标签（SAT Math / Math）已删除，
         品牌统一由 P1-7 那一项单独做，避免半行英文半行中文并排。 */
      var sec = left.querySelector('#currentSection');
      if (sec) {
        /* 真实板块名由 drill.js 写入，这里只统一排版；不再覆写成通用的
           "Section 2, Module 1: Math"（那是外壳硬编码，丢掉了板块。 */
        setText(sec, sectionText(sec.textContent));
        if (sec.classList) sec.classList.add('exam-context-meta');
      }
    }

    // Practice is untimed — no timer capsule, no PRACTICE TEST band.

    var right = bar.querySelector('.drill-context-right');
    if (right) {
      /* 复用题库页原有的 Reference 按钮，直接搬进工具簇。不能再新建一个：
         旧逻辑把原按钮改名 btnReferenceOld 留在一旁，CSS 的隐藏规则
         只认 #btnReference，于是题面上出现两个 Reference。 */
      var oldRef = $('btnReference');
      var tools = document.createElement('div');
      tools.className = 'bb-toolcluster';
      var exitBtn = document.createElement('button');
      exitBtn.type = 'button';
      exitBtn.className = 'bb-tool';
      exitBtn.id = 'btnBbExit';
      var exitLabel = forceEn() ? 'Exit' : '退出';
      exitBtn.innerHTML = EXIT_ICON + '<span>' + exitLabel + '</span>';
      exitBtn.setAttribute('aria-label', exitLabel);
      exitBtn.title = exitLabel;
      if (oldRef) {
        oldRef.classList.add('bb-tool');
        var icon = oldRef.querySelector('svg');
        if (icon) { icon.setAttribute('width', '15'); icon.setAttribute('height', '15'); }
        tools.appendChild(oldRef);
      }
      tools.appendChild(exitBtn);
      /* 保存状态条（#saveStatus）是 drill.js 开跑时就缓存了引用的节点，
         这里把整格清空会把它一起丢掉：用户再也看不到「作答自动保存」，
         aria-live 的播报也一起消失（2026-11-26 抽查发现）。先摘下来再挂回去。 */
      var saveNode = $('saveStatus');
      /* #saveStatusA11y 存的是同一份保存状态的读屏播报；连同 #saveStatus 一起摘挂，
         否则清空 right 后手机读屏又听不到任何保存结果。 */
      var saveA11yNode = $('saveStatusA11y');
      /* 每题计时表同理：它是 drill.js 启动时就拿到的节点，一次 innerHTML=''
         清空就永久消失，而 drill.js 只在进题时画，不会把它生回来。
         练习页是有计时的（一题 2 分钟），这里连同工具簇一起摘挂。 */
      var clockNode = $('drillClock');
      right.className = 'drill-context-right bb-tools';
      right.innerHTML = '';
      right.appendChild(tools);
      if (clockNode) right.appendChild(clockNode);
      if (saveNode) right.appendChild(saveNode);
      if (saveA11yNode) right.appendChild(saveA11yNode);
      // 退出 = back to the section list (no site nav in test mode)
      exitBtn.addEventListener('click', function () {
        var p = new URLSearchParams(location.search);
        location.href = 'drill.html' + (p.get('unit') ? '?unit=' + encodeURIComponent(p.get('unit')) : '');
      });
    }

    /* 草稿 / 参考表两个静态标签按语言走：中文界面里原来是硬编码的 Scratch / Reference，
       和旁边的「退出 / 作答自动保存」并排就是中英混排。 */
    if (!forceEn()) {
      var sb = $('btnScratch');
      var rs = $('btnReference');
      if (sb) { var sp = sb.querySelector('span'); if (sp) sp.textContent = '草稿'; }
      if (rs) { var rp = rs.querySelector('span'); if (rp) rp.textContent = '公式参考'; }
      var cb = $('btnCalculator');
      if (cb) { var cp = cb.querySelector('span'); if (cp) cp.textContent = '计算器'; }
    }
    setText($('markLabel'), forceEn() ? 'Mark for Review' : '标记');
    dressFooter();
    /* 重建工具簇时会把设置按钮一起清掉；通知账号模块立刻重新停靠，
       否则齿轮会在右下角浮 400ms，窄屏正好压在选项上。 */
    try { window.dispatchEvent(new Event('td:settings-host')); } catch (e) {}
  }

  function dressFooter() {
    // 英文界面/官方模考：drill.js 每次渲染会写回中文，这里持续拉回 Bluebook 英文；
    // 中文界面的练习页则保持 drill.js 的中文，不再整片翻成英文。
    if (!forceEn()) return;
    var ml = $('markLabel');
    var mb = $('btnMark');
    if (ml && (ml.textContent === '标记' || ml.textContent === '已标记')) {
      ml.textContent = (mb && mb.getAttribute('aria-pressed') === 'true') ? 'Marked for Review' : 'Mark for Review';
    }
    /* 英文界面里图标按钮不能只翻可见文字：drill.js 的 updateMark 每次渲染都会把
       aria-label/title 写回中文，屏幕阅读器会在英文页读出「标记本题」。这里
       和可见标签一起拉回英文；中文界面走 drill.js 自己的中文。 */
    if (mb) {
      var marked = mb.getAttribute('aria-pressed') === 'true';
      mb.setAttribute('aria-label', marked ? 'Unmark question' : 'Mark for Review');
      mb.title = marked ? 'Unmark question' : 'Mark for Review';
    }
    var ref = $('btnReference');
    if (ref) { ref.setAttribute('aria-label', 'Reference sheet'); ref.title = 'Reference sheet'; }
    var scratch = $('btnScratch');
    if (scratch) {
      scratch.title = 'Scratch pad: write with a stylus; finger and mouse only click buttons';
    }
    var pos = $('questionPosition');
    if (pos && /^\s*第\s/.test(pos.textContent)) {
      var m = pos.textContent.match(/(\d+)\s*\/\s*(\d+)/);
      if (m) {
        pos.textContent = 'Question ' + m[1] + ' of ' + m[2];
        pos.setAttribute('data-short', m[1] + ' / ' + m[2]);
      }
    }
    Array.prototype.forEach.call(document.querySelectorAll('.drill-page-button .drill-nav-label'), function (n) {
      if (n.textContent === '上一题') n.textContent = 'Back';
      if (n.textContent === '下一题') n.textContent = 'Next';
      if (n.textContent === '完成本板块') n.textContent = 'Submit';
    });
  }

  function dressExam() { dressFooter(); }

  // Keep English labels after the app re-renders them on every question change.
  function watchPosition() {
    var pos = $('questionPosition');
    if (!pos || pos.dataset.bbWatch) return;
    pos.dataset.bbWatch = '1';
    var last = pos.textContent;
    var ob = new MutationObserver(function () {
      if (pos.textContent !== last) { last = pos.textContent; dressFooter(); }
    });
    ob.observe(pos, { childList: true, subtree: true, characterData: true });
  }

  /* 板块名由 drill.js 每次渲染写入，外壳先跑一次可能还读不到；
     这里做一次性观察，写入后立刻把中间的「·」统一掉。只改自己那一格文本。 */
  function watchSection() {
    var sec = $('currentSection');
    if (!sec || sec.dataset.bbWatch) return;
    sec.dataset.bbWatch = '1';
    var last = sec.textContent;
    var ob = new MutationObserver(function () {
      var now = sec.textContent;
      if (now === last) return;
      var fixed = sectionText(now);
      last = fixed;
      if (fixed !== now) sec.textContent = fixed;
    });
    ob.observe(sec, { childList: true, subtree: true, characterData: true });
  }

  function init() {
    injectNavLayer();
    if (isDrillQuestion()) { dressDrill(); watchPosition(); watchSection(); }
    else if (isExamQuestion()) { dressExam(); watchPosition(); }
  }
  /* drill.js 会在 DOMContentLoaded 之后才把 #questionView 从 hidden 里放出来
     （尤其是直接打开 ?unit=… 恢复上次作答），只跑一次 init 会永远套不上工具簇。 */
  try {
    var shellObs = new MutationObserver(function () { try { init(); } catch (e) {} });
    ['questionView', 'stage-intro', 'stage-answer'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) shellObs.observe(n, { attributes: true, attributeFilter: ['hidden', 'class'] });
    });
  } catch (e) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
