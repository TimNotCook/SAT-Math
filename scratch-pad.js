/* 草稿板 · GoodNotes 风（v4 · 书写引擎升级）
   - 电子笔与鼠标都能写（桌面浏览器只有鼠标）；手指只点按钮、翻页
   - 无白雾、无模糊；书写模式全屏可画（含选项区）
   - 「移动」手形：拖动平移页面（网页放大后也能挪），轻点把点击透传给选项/翻页
   - 滚动时笔迹按 scrollY 补偿，始终钉在原来那道题上
   - 丝滑书写：getCoalescedEvents 高频采样 + 一笔画中间点平滑 + rAF 节流
   - 钢笔可调 3 档粗细（细/中/粗），压感笔锋（支持压力的设备自动生效，轻写细、重写粗）
   - 荧光笔 3 档粗细、整笔橡皮、撤销重做、按题保存
   - 关闭时画布不拦截页面事件；WebKit 手掌在屏时 stylus TouchEvent 兜底
   用法：ScratchPad.attach(按钮元素)；页面无需其他改动。 */
(function (global) {
  var PAD = null;

  /* 草稿键必须按账号隔离：登录 A 写的笔迹，B 登录后不能读到。
     TD_OWNER 在 grade-core.js 里定义；页面没加载它时退回裸键（测试/离线兜底）。 */
  function dkey(base) {
    try { return global.TD_OWNER && TD_OWNER.draftKey ? TD_OWNER.draftKey(base) : base; }
    catch (e) { return base; }
  }
  function dSuffix() {
    try { return global.TD_OWNER && TD_OWNER.scopeSuffix ? TD_OWNER.scopeSuffix() : ''; }
    catch (e) { return ''; }
  }
  /* 草稿有变动：让云端草稿包重打并触发自动保存（cloud-account.js 提供 TDDraftPack）。 */
  function notifyDraftPack() {
    try { if (global.TDDraftPack && TDDraftPack.touch) TDDraftPack.touch(); } catch (e) { }
  }

  var PENS = ['#1f2328', '#2f5bd7', '#d43d3d'];
  var MARKERS = ['#ffe14d', '#ff9ec4', '#8fe08f'];
  /* 钢笔三档粗细（CSS 像素）；荧光笔三档 */
  var PEN_WIDTHS = [2.2, 4.2, 6.2];
  var MARKER_WIDTHS = [12, 20, 30];
  /* 橡皮三档（CSS 像素）。像素级擦除，宽度就是擦掉的直径。 */
  var ERASER_WIDTHS = [14, 22, 34];
  var SIZE_DOTS = [4, 7, 10];

  function svg(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }
  var ICONS = {
    pen: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    marker: svg('<path d="M10 10l7-7 4 4-7 7"/><path d="M9 11l-4.5 4.5V19h3.5L13 14"/><path d="M5 18h13"/>'),
    eraser: svg('<path d="M4 15l7-7 7 7-4 4H8z"/><path d="M9 21h11"/><path d="M11 12l4 4"/>'),
    undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>'),
    redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/>'),
    hand: svg('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6.5a1.5 1.5 0 0 1 3 0v7.5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2.2-3.4a1.5 1.5 0 0 1 2.4-1.8L8 14"/>')
  };

  function secNode() {
    return document.getElementById('footerSection') || document.getElementById('currentSection');
  }
  function qNumText() {
    var n = document.getElementById('qNumber') || document.getElementById('qNum');
    var stem = document.getElementById('qStem');
    var num = n ? n.textContent.replace(/\s+/g, '').trim() : '';
    if (!num && stem) num = stem.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
    return num;
  }
  /* 旧键 = <界面上的板块显示名>#<题号>。显示名会跟着语言变（中文「1.2 一元线性
     方程求解」、英文「1.2 Solving Linear Equations」），所以这类键只用来「认领」：
     读到就搬进语言无关的新键，老键原样留档、不删 —— 万一认领错了（同号不同板块），
     学生换回原来那种语言仍然看得到自己的笔迹。 */
  function legacyKeys() {
    var num = qNumText();
    if (!num) return [];
    var sec = secNode(), out = [];
    var shown = sec ? sec.textContent.replace(/\s+/g, ' ').trim() : '';
    if (shown) out.push(shown + '#' + num);
    try {
      var id = sec && sec.getAttribute ? sec.getAttribute('data-sec') : '';
      /* 板块中文名永远查得到（SECTION_CN 存的是中文原文，界面上那行只是被
         i18n 翻译过），所以英文界面下也能把「中文时期写的」老草稿认回来。 */
      var zh = id && window.TD_APP && TD_APP.sectionLabel ? TD_APP.sectionLabel(id) : '';
      if (zh && zh !== shown) out.push(zh + '#' + num);
    } catch (e) { }
    return out;
  }
  function currentKey() {
    var qid = (window.TD_CURRENT_QID || '').replace(/\s+/g, '');
    /* 题目 id（U1-01 / TD-12-01）不随语言变：用它当键，切中英文之后同一份笔迹
       仍然对得上。以前拿「翻译过的板块名」当键，一换语言就换键，草稿看起来丢了。 */
    if (qid) return 'q:' + qid;
    var num = qNumText();
    if (!num) return '';
    var sec = secNode();
    var stem = '';
    if (sec) {
      var attr = sec.getAttribute ? sec.getAttribute('data-sec') : '';
      if (attr) stem = attr;
      else {
        var t = sec.textContent.replace(/\s+/g, ' ').trim();
        /* 显示名以板块编号开头（1.2 / 4.5.TD / L1），取编号这一段，语言无关。 */
        var m = t.match(/^(\d[\d.]*[0-9A-Za-z.]*)\s/);
        stem = m ? m[1] : t;
      }
    }
    return stem + '#' + num;
  }

  function create() {
    var layer, canvas, ctx, toolbar, hint, base, bctx;
    var live, lctx;              // 当前笔画的「已定稿段」离屏层（分段渲染用）
    var tailAnchor = 0;          // 已固化进 live 的点索引
    var TAIL_MAX = 34, TAIL_OVERLAP = 6;   // 每帧最多重算 34 点；每段重叠 6 点防接缝
    var lastRenderMs = 0, renderCount = 0; // 渲染耗时取样，供 debug() 与性能验收用
    var open = false, hand = false, active = null;
    var padAnchor = null;   /* 打开前的焦点位置，关闭时还回去（键盘 / 读屏不迷路） */
    var tool = 'pen';
    var ink = { pen: PENS[0], marker: MARKERS[0] };
    var MOCK = /[?&]mode=mock/.test(location.search);   // 模考屏一律英文（Bluebook 原样）
    /* 抽查/模考的作答屏也是 Bluebook 英文；练习页（drill.html）跟随界面语言。
       原来 drill 页被硬编码成英文，中文界面里草稿板冒出 Clear / Done，
       和中文工具条「公式参考 / 退出 / 作答自动保存」并排就是中英混排（2026-11-28 巡检发现）。 */
    var EXAM_SCREEN = /\/exam\.html/.test(location.pathname);
    var langEn = false;
    try { langEn = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); } catch (e) {}
    var EN = MOCK || EXAM_SCREEN || langEn;
    /* 语言可以在页面不重载的情况下切到英文；模块是懒加载的，不能把首次
       语言状态焊死，否则切换后新出现的提示、工具名仍按中文出。 */
    function langIsEn() {
      try { if (global.TDI18n && global.TDI18n.get) return global.TDI18n.get() === 'en'; } catch (e) { }
      return EN;
    }
    var T = function (zh, en) { return langIsEn() ? en : zh; };
    var TOOL = function (zh, en) { return langIsEn() ? en : zh; };
    var widthIdx = { pen: 1, marker: 1, eraser: 1 };      // 默认中档
    var store = {}, key = '', undoStack = [], redoStack = [];
    /* 桌面端把网页放大后，草稿层不能把背景锁死：滚动时画布内容要跟着页面走，
       否则笔迹会和题干错位（以前 body.scratch-on 直接 overflow:hidden，页面
       一点都动不了，这就是「缩放后不能移动」）。baseScroll 是当前重绘基准。
       注意：做题页（drill/exam）真正滚动的是 .drill-main / .exam-main，不是 window
       ——body 被 height:100dvh + overflow:hidden 钉死，只看 window.scrollY 永远是 0。 */
    var baseScroll = 0, scrollRaf = 0, scrollStopTimer = 0;
    var scrollHost = null, scrollHostAt = 0;   // 缓存的滚动容器
    var self, timer = null;
    var penPointerAt = 0;          // 最近一次电子笔 PointerEvent 时间戳
    var penWarnAt = 0;             // 「请用电子笔」提示的节流时间
    var touchSessions = {};        // 兜底：touch.identifier -> 会话
    var lastSmoothed = null;       // 一笔画平滑滤波状态
    var rafQueued = false;         // rAF 节流标记
    var dpr = 1;

    layer = document.createElement('div');
    layer.className = 'mist-layer';
    layer.id = 'tdScratchLayer';
    /* 全屏草稿层要明确告诉读屏：这是模态对话框，不是普通画布。
       只做焦点闭环不够，NVDA/VoiceOver 仍会把背后的答题区当成可读上下文。 */
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', T('草稿板', 'Scratchpad'));
    layer.innerHTML =
      '<div class="mist-toolbar">' +
        '<div class="mist-row mist-row-draw">' +
        '<button type="button" data-tool="pen" class="on" aria-pressed="true" aria-label="' + T('钢笔', 'Pen') + '" title="' + T('钢笔', 'Pen') + '">' + ICONS.pen + '</button>' +
        '<button type="button" data-tool="marker" aria-pressed="false" aria-label="' + T('荧光笔', 'Highlighter') + '" title="' + T('荧光笔', 'Highlighter') + '">' + ICONS.marker + '</button>' +
        '<button type="button" data-tool="eraser" aria-pressed="false" aria-label="' + T('橡皮（擦除笔迹）', 'Eraser') + '" title="' + T('橡皮（擦除笔迹）', 'Eraser') + '">' + ICONS.eraser + '</button>' +
        '<span class="mist-sep"></span>' +
        '<button type="button" class="mist-sw" data-color="0" aria-pressed="false" aria-label="' + T('颜色 1', 'Color 1') + '" title="' + T('颜色 1', 'Color 1') + '"></button>' +
        '<button type="button" class="mist-sw" data-color="1" aria-pressed="false" aria-label="' + T('颜色 2', 'Color 2') + '" title="' + T('颜色 2', 'Color 2') + '"></button>' +
        '<button type="button" class="mist-sw" data-color="2" aria-pressed="false" aria-label="' + T('颜色 3', 'Color 3') + '" title="' + T('颜色 3', 'Color 3') + '"></button>' +
        '<span class="mist-sep"></span>' +
        '<button type="button" class="mist-size" data-size="0" aria-pressed="false" aria-label="' + T('细', 'Thin') + '" title="' + T('细', 'Thin') + '"></button>' +
        '<button type="button" class="mist-size" data-size="1" aria-pressed="false" aria-label="' + T('中', 'Medium') + '" title="' + T('中', 'Medium') + '"></button>' +
        '<button type="button" class="mist-size" data-size="2" aria-pressed="false" aria-label="' + T('粗', 'Thick') + '" title="' + T('粗', 'Thick') + '"></button>' +
        '</div>' +
        '<div class="mist-row mist-row-act">' +
        '<button type="button" data-undo="1" title="' + T('撤销', 'Undo') + '">' + ICONS.undo + '</button>' +
        '<button type="button" data-redo="1" title="' + T('重做', 'Redo') + '">' + ICONS.redo + '</button>' +
        '<button type="button" data-hand="1" aria-pressed="false" aria-label="' + T('移动：拖动平移页面，轻点可选选项与翻页', 'Move: drag to pan the page, tap to pick options or turn pages') + '" title="' + T('移动：拖动平移页面，轻点可选选项与翻页', 'Move: drag to pan the page, tap to pick options or turn pages') + '">' + ICONS.hand + '</button>' +
        '<span class="mist-sep"></span>' +
        '<button type="button" data-clear="1" class="mist-text" title="' + T('清空本题', 'Clear this question') + '">' + TOOL('清空', 'Clear') + '</button>' +
        '<button type="button" data-done="1" class="mist-text mist-done">' + TOOL('完成', 'Done') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="mist-hint"></div>' +
      '<canvas class="mist-canvas"></canvas>';
    document.body.appendChild(layer);
    canvas = layer.querySelector('.mist-canvas');
    ctx = canvas.getContext('2d');
    /* 双缓冲：已落笔的墨迹烘在离屏 base 上，屏幕上每帧只 drawImage 一次再画
       正在写的这一笔。原来每次 pointermove 都 clearRect + 重绘全部笔画，
       笔迹一多就掉帧——这是「不丝滑」的第一个原因。 */
    base = document.createElement('canvas');
    bctx = base.getContext('2d');
    /* 长笔画不能每帧从头重算轮廓：把「已经画完的段」固化进 live，
       每帧只重算最后 30 来个点，成本与笔长无关。 */
    live = document.createElement('canvas');
    lctx = live.getContext('2d');
    toolbar = layer.querySelector('.mist-toolbar');
    hint = layer.querySelector('.mist-hint');

    /* ---------- 滚动容器：找出「现在真正能滚的那个元素」 ----------
       优先级：文档本身（landing / 讲义 / 错题页）→ 视口内最高的 overflow:auto 容器
       （做题页是 .drill-main）。缓存 1.5s，滚动/翻页时不至于每次事件都全页 getComputedStyle。 */
    function docEl() { return document.scrollingElement || document.documentElement; }
    function findScrollHost() {
      var now = Date.now();
      if (scrollHost && document.contains(scrollHost) && now - scrollHostAt < 1500) return scrollHost;
      var de = docEl();
      var pick = (de.scrollHeight - de.clientHeight > 2) ? de : null;
      if (!pick) {
        var nodes = document.querySelectorAll('main,section,article,div');
        var best = 0;
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (el.clientHeight < 120 || el.clientHeight <= best) continue;
          var cs = getComputedStyle(el);
          if (cs.overflowY !== 'auto' && cs.overflowY !== 'scroll') continue;
          if (el.scrollHeight - el.clientHeight <= 2) continue;
          pick = el; best = el.clientHeight;
        }
      }
      scrollHost = pick || de;
      scrollHostAt = now;
      return scrollHost;
    }
    function scrollPos() {
      var h = findScrollHost();
      return h === docEl() ? (window.scrollY || h.scrollTop || 0) : h.scrollTop;
    }
    function scrollToPos(y) {
      var h = findScrollHost();
      if (h === docEl()) { try { window.scrollTo(0, y); } catch (e) { } }
      else h.scrollTop = y;
    }

    function isPen(e) { return e.pointerType === 'pen'; }
    function isMouse(e) { return e.pointerType === 'mouse'; }
    /* 电子笔和鼠标都能写。桌面浏览器只有 mouse / 触控板，原来的「只认电子笔」
       让电脑版草稿一笔都画不出来，只弹「请用电子笔写」——功能等于废的。
       手指仍然只负责点按钮、翻页：手掌/指腹落屏会留下莫名其妙的线。 */
    function isDraw(e) { return isPen(e) || isMouse(e); }
    function penOnlyHint(e) {
      if (!e || isDraw(e) || hand) return;
      var now = Date.now();
      if (now - penWarnAt < 2500) return;
      penWarnAt = now;
      showHint(T('手指只用来点按钮、翻页；书写请用笔或鼠标', 'Fingers only tap buttons; use a stylus or mouse to write'));
    }

    /* ---------- 两条输入路径共用的笔画操作 ---------- */
    function baseWidth(t, sizeIdx) {
      var arr = t === 'marker' ? MARKER_WIDTHS : (t === 'eraser' ? ERASER_WIDTHS : PEN_WIDTHS);
      return arr[sizeIdx != null ? sizeIdx : 1];
    }
    function idxOf(t) { return t === 'marker' ? 'marker' : (t === 'eraser' ? 'eraser' : 'pen'); }
    function penPressure(e) {
      /* 保留原始 0..1 压力，倍率交给 widthCss 统一决定：
         原来 0.4~1.6 的放大容易让一次接触压出「鼓包」，回弹又细到发虚。 */
      return (e && typeof e.pressure === 'number' && e.pressure > 0) ? e.pressure : 0.5;
    }
    function beginStroke(x, y, p) {
      active = { tool: tool, color: tool === 'marker' ? ink.marker : ink.pen,
                 sizeIdx: widthIdx[idxOf(tool)], pts: [[x, y, p]], sy: scrollPos() };
      lastSmoothed = { x: x, y: y, p: p };
      clearLive();
    }
    function extendStroke(x, y, p) {
      if (!active) return;
      /* 任何滤波都是延迟：低通系数 0.5 时笔尖永远只走到一半，0.7/0.82 也仍然
         落后。真正的跟手是「触点在哪、墨就画到哪」，手抖交给曲线平滑去消化。
         这里只在位移小于 1.2px 时留一点平滑，其余全部 1:1 跟随。
         压力单独做慢平滑，否则细笔会在粗细之间跳。 */
      var px0 = lastSmoothed ? lastSmoothed.x * canvasRect.width : x * canvasRect.width;
      var py0 = lastSmoothed ? lastSmoothed.y * canvasRect.height : y * canvasRect.height;
      var dPx = Math.sqrt((x * canvasRect.width - px0) * (x * canvasRect.width - px0) +
                          (y * canvasRect.height - py0) * (y * canvasRect.height - py0));
      var k = dPx < 1.2 ? 0.9 : 1;
      var fx = lastSmoothed ? lastSmoothed.x + (x - lastSmoothed.x) * k : x;
      var fy = lastSmoothed ? lastSmoothed.y + (y - lastSmoothed.y) * k : y;
      var ps = p;
      if (lastSmoothed && lastSmoothed.p) {
        ps = lastSmoothed.p * 0.85 + p * 0.15;
        ps = Math.max(lastSmoothed.p - 0.09, Math.min(lastSmoothed.p + 0.09, ps));   // 单步限幅，粗细不会突跳
      }
      lastSmoothed = { x: fx, y: fy, p: ps };   // 必须先更新，否则慢速笔画会被"饿死"
      var last = active.pts[active.pts.length - 1];
      var dx = (fx - last[0]) * canvasRect.width, dy = (fy - last[1]) * canvasRect.height;
      if (dx * dx + dy * dy < 0.12) return;   // <0.35px 才丢，慢写一笔一画都留得住
      active.pts.push([fx, fy, ps]);
      scheduleRender();
    }
    function finishStroke() {
      if (active) {
        strokes().push(active);
        undoStack.push({ type: 'add', stroke: active });
        redoStack.length = 0;
        active = null;
        lastSmoothed = null;
      }
      clearLive();
      syncUI();
      rebuild();
      persist();
      scheduleCapture();
    }
    function scheduleRender() {
      if (rafQueued) return;
      rafQueued = true;
      requestAnimationFrame(function () {
        rafQueued = false;
        render();
      });
    }

    /* ---------- 手形模式：抓取式平移 ----------
       桌面把网页放大后，题干比视口长，鼠标没有「手指拖动」这种天然的平移手势，
       滚轮又不一定想到。手形模式下按住画布上下拖 = 页面跟手滚动，松手停住；
       轻点（位移 < 6px）则把点击透传给下面的选项/翻页按钮，等于「让开画布」。 */
    var pan = null;
    function beginPan(e) {
      pan = { id: e.pointerId, y: e.clientY, at: scrollPos(), moved: 0 };
      try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (ex) { }
      canvas.classList.add('grabbing');
    }
    function movePan(e) {
      if (!pan || e.pointerId !== pan.id) return;
      var dy = pan.y - e.clientY;
      if (Math.abs(dy) > pan.moved) pan.moved = Math.abs(dy);
      scrollToPos(pan.at + dy);
    }
    function endPan(e) {
      if (!pan) return;
      var moved = pan.moved, x = e.clientX, y = e.clientY;
      pan = null;
      canvas.classList.remove('grabbing');
      try { if (canvas.releasePointerCapture && e.pointerId != null) canvas.releasePointerCapture(e.pointerId); } catch (ex) { }
      if (moved < 6) tapThrough(x, y);
    }
    function tapThrough(x, y) {
      var prev = canvas.style.pointerEvents;
      canvas.style.pointerEvents = 'none';
      var el = document.elementFromPoint(x, y);
      canvas.style.pointerEvents = prev;
      if (!el || el === canvas) return;
      var hit = el.closest ? (el.closest('button,a,input,select,label,textarea,[role="button"],[data-opt],[data-option]') || el) : el;
      try {
        hit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }));
      } catch (err) { }
    }

    /* ---------- 主路径：Pointer Events（电子笔 / 鼠标） ---------- */
    canvas.addEventListener('pointerdown', function (e) {
      if (!open) return;
      if (hand) { beginPan(e); return; }
      if (!isDraw(e)) { penOnlyHint(e); return; }
      e.preventDefault();
      settleScroll();   /* 刚滚过就落笔时先把残留平移收掉，否则整笔偏离光标 */
      penPointerAt = Date.now();
      try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (ex) { console.warn('指针捕获未生效', ex); }
      /* 橡皮也走同一套笔画采集：每个擦除点落成一条 destination-out 笔画，
         只擦过的地方（不是整笔消失），撤销/重做/持久化都与笔迹同构。 */
      var n0 = surfaceNorm(e.clientX, e.clientY);
      beginStroke(n0[0], n0[1], penPressure(e));
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!open) return;
      if (hand) { movePan(e); return; }
      if (!isDraw(e)) return;
      e.preventDefault();
      penPointerAt = Date.now();
      if (!active) return;
      var evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
      for (var i = 0; i < evs.length; i++) {
        var ev = evs[i];
        var nn = surfaceNorm(ev.clientX, ev.clientY);
        extendStroke(nn[0], nn[1], penPressure(ev));
      }
    });
    canvas.addEventListener('pointerup', function (e) {
      if (!open) return;
      if (hand) { endPan(e); return; }
      if (!isDraw(e)) return;
      e.preventDefault();
      penPointerAt = Date.now();
      finishStroke();
    });
    canvas.addEventListener('pointercancel', function (e) {
      if (hand) { if (pan) { pan = null; canvas.classList.remove('grabbing'); } return; }
      /* 系统抢走指针（来电、手势）时保留已经画出的部分，别整笔丢弃 */
      if (active) finishStroke(); else { active = null; lastSmoothed = null; }
    });
    /* Chrome/Edge 支持原始指针事件，采样率高于 pointermove（合成后按帧合并）；
       有了它笔迹更密、曲线更顺。Safari 没有这个事件，自动忽略。 */
    if ('onpointerrawupdate' in window) {
      canvas.addEventListener('pointerrawupdate', function (e) {
        if (!open || hand || !isDraw(e) || !active) return;
        var nr = surfaceNorm(e.clientX, e.clientY);
        extendStroke(nr[0], nr[1], penPressure(e));
      });
    }

    /* ---------- 兜底路径：WebKit 手掌在屏时电子笔 PointerEvent 被吞
       （WebKit bug 269535），改用 stylus TouchEvent 补画；
       PointerEvent 正常时通过 penPointerAt 去重，绝不重复画 ---------- */
    function stylusTouches(list) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].touchType === 'stylus') out.push(list[i]);
      }
      return out;
    }
    function touchPressure(t) {
      /* 与 penPressure 统一：只交回原始 0..1 的力度，倍率由 widthCss 决定。
         iPad 的 touch.force 波动本来就大，原来再放大到 0.4~1.6 会让笔迹忽粗忽细（鼓包/尖刺）。 */
      return (t && typeof t.force === 'number' && t.force > 0) ? t.force : 0.5;
    }
    canvas.addEventListener('touchstart', function (e) {
      if (!open || hand) return;
      var sts = stylusTouches(e.changedTouches);
      if (!sts.length) return;
      e.preventDefault();
      for (var i = 0; i < sts.length; i++) {
        touchSessions[sts[i].identifier] = { fallback: false, started: Date.now() };
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      if (!open || hand) return;
      var sts = stylusTouches(e.changedTouches);
      if (!sts.length) return;
      e.preventDefault();
      for (var i = 0; i < sts.length; i++) {
        var t = sts[i], s = touchSessions[t.identifier];
        if (!s) { s = { fallback: false, started: Date.now() }; touchSessions[t.identifier] = s; }
        if (Date.now() - penPointerAt < 500) continue;   // PointerEvent 正常，交给主路径
        s.fallback = true;
        if (!active) settleScroll();
        var nt = surfaceNorm(t.clientX, t.clientY);
        if (!active) beginStroke(nt[0], nt[1], touchPressure(t));
        else extendStroke(nt[0], nt[1], touchPressure(t));
      }
    }, { passive: false });
    function handleTouchEnd(e) {
      if (!open || hand) return;
      var sts = stylusTouches(e.changedTouches);
      if (!sts.length) return;
      e.preventDefault();
      for (var i = 0; i < sts.length; i++) {
        var t = sts[i], s = touchSessions[t.identifier];
        var pointerWorking = Date.now() - penPointerAt < 500;
        if (s) delete touchSessions[t.identifier];
        if (pointerWorking) continue;
        if (s && !s.fallback) {
          // 轻点（无 move）且 PointerEvent 被吞：补一个单点笔画（橡皮轻点也补）
          settleScroll();
          var nt2 = surfaceNorm(t.clientX, t.clientY);
          beginStroke(nt2[0], nt2[1], touchPressure(t));
        }
        if (active) finishStroke();
      }
    }
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', function (e) {
      handleTouchEnd(e);
      active = null; lastSmoothed = null;
    }, { passive: false });

    toolbar.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.done) { close(); return; }
      if (b.dataset.clear) { clear(); return; }
      if (b.dataset.undo) { undo(); return; }
      if (b.dataset.redo) { redo(); return; }
      if (b.dataset.hand) { setHand(!hand); return; }
      if (b.dataset.size != null) {
        widthIdx[idxOf(tool)] = +b.dataset.size;
        syncUI();
        return;
      }
      if (b.dataset.color != null) {
        if (tool === 'marker') ink.marker = MARKERS[+b.dataset.color];
        else ink.pen = PENS[+b.dataset.color];
        if (tool === 'eraser') setTool('pen');
        syncUI();
        return;
      }
      if (b.dataset.tool) { setTool(b.dataset.tool); return; }
    });

    /* 关页面/切后台：草稿 PNG 还没到空闲时机的话，这里强制补一张。 */
    window.addEventListener('pagehide', function () {
      if (!open) return;
      try { flushCapture(true); } catch (ePH) { }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'hidden' || !open) return;
      try { flushCapture(true); } catch (eVS) { }
    });

    /* 窗口变化（含浏览器缩放到 125%/150%，那会同时改 innerWidth 与 dpr）后重建画布。 */
    window.addEventListener('resize', function () {
      if (!open) { sizeCanvas(); return; }
      sizeCanvas();
      rebaseStrokes();
      rebuild();
    });

    /* ---------- 滚动跟随（桌面放大后可移动的关键） ----------
       滚动过程中只做一次 CSS 平移，零重绘、跟手不掉帧；
       停手 180ms 后再把笔迹按新基准真正重画一遍，之后继续滚依然对齐。 */
    document.addEventListener('scroll', function () {
      if (!open) return;
      if (!scrollRaf) {
        var tick = function () {
          scrollRaf = 0;
          if (!open || !canvas) return;
          var d = baseScroll - scrollPos();
          canvas.style.transform = d ? 'translateY(' + d + 'px)' : '';
        };
        /* 老 WebKit（iOS 6 之前）没有 requestAnimationFrame，降级成 setTimeout，别整个滚动监听挂掉 */
        scrollRaf = (typeof requestAnimationFrame === 'function') ? requestAnimationFrame(tick) : setTimeout(tick, 16);
      }
      clearTimeout(scrollStopTimer);
      scrollStopTimer = setTimeout(function () {
        if (!open || !canvas) return;
        var p0 = scrollPos();
        if (Math.abs(p0 - baseScroll) < 1) return;
        baseScroll = p0;
        canvas.style.transform = '';
        rebuild();
      }, 180);
    }, true);
    /* 起笔前把「滚动跟随」留下的临时平移一次性落定。
       滚动时画布靠 CSS translateY 临时贴住页面，这时它的视觉位置比
       getBoundingClientRect()（不含 transform）高/低 d 像素。反过来也一样：
       在停手 180ms 的窗口里落笔，新墨按未平移的 rect 归一化后却被画在平移过的
       画布上，整笔就偏出 d 像素（最远能差一整屏），180ms 后重锚定又自己跳回光标下。
       用户看到的是「笔迹离开光标、然后又跳回来」。起笔先同步落定，坐标口径回到一格。 */
    function settleScroll() {
      if (!canvas) return;
      var p0 = scrollPos();
      var moved = Math.abs(p0 - baseScroll) >= 1;
      if (!moved && !canvas.style.transform) return;
      clearTimeout(scrollStopTimer);
      scrollStopTimer = 0;
      if (moved) baseScroll = p0;
      canvas.style.transform = '';
      rebuild();
    }
    /* 草稿层盖住做题页时，滚轮原本落在画布上而不是 .drill-main，页面一像素都不动。
       这里把滚轮转发给真正的滚动容器；Ctrl+滚轮是浏览器缩放，必须放行。 */
    canvas.addEventListener('wheel', function (e) {
      if (!open || e.ctrlKey) return;
      var h = findScrollHost();
      if (!h || h === docEl()) return;
      var max = h.scrollHeight - h.clientHeight;
      if (max <= 0) return;
      var d = e.deltaY;
      if (e.deltaMode === 1) d *= 16; else if (e.deltaMode === 2) d *= h.clientHeight;
      var next = Math.max(0, Math.min(max, h.scrollTop + d));
      if (next === h.scrollTop) return;
      e.preventDefault();
      h.scrollTop = next;
    }, { passive: false });
    document.addEventListener('keydown', function (e) {
      if (!open) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {
        /* 草稿板是全屏 aria-modal 层：Tab 必须在工具条/画布内闭环，
           否则焦点跑到背后的答题按钮，键盘用户看不见也点不到笔。 */
        var list = Array.prototype.filter.call(
          layer.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
          function (n) { return !n.disabled && n.getClientRects().length > 0; }
        );
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1], active = document.activeElement;
        var inside = !!(active && layer.contains(active));
        if (e.shiftKey && (!inside || active === first)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (!inside || active === last)) { e.preventDefault(); first.focus(); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      }
    });

    function strokes() {
      if (!key) return [];
      if (!store[key]) store[key] = [];
      return store[key];
    }

    /* ---------- 持久化：按题落盘 localStorage，刷新/切后台不丢草稿 ----------
       store 仍是内存主存（渲染直接读它），这里只做「落盘」与「载入」。
       key 前缀 tdsat_scratch_<页面>_<题key>，与进度/主题的 tdsat_ 前缀同族，
       且带页面标识，避免 drill 与 exam 同名题号互相覆盖。 */
    var LS_OK = (function () {
      try { var t = '__td_scratch_probe__'; localStorage.setItem(t, '1'); localStorage.removeItem(t); return true; }
      catch (e) { return false; }   // 隐私模式 / 禁用 localStorage：降级为纯内存，不报错
    })();
    function pageTag() {
      var m = location.pathname.match(/([^/]+)\.html/);
      return m ? m[1] : 'page';
    }
    function lsKeyFor(k) {
      return dkey('tdsat_scratch_' + pageTag() + '_' + (k || key));
    }
    function persist(k) {
      if (!LS_OK) return;
      var kk = k || key;
      if (!kk) return;
      var list = store[kk] || [];
      try {
        if (list.length) localStorage.setItem(lsKeyFor(kk), JSON.stringify(list));
        else localStorage.removeItem(lsKeyFor(kk));
      } catch (e) {
        // 不静默吞：配额满/写失败时给可见提示（草稿板开着）或至少留日志
        console.warn('[scratch-pad] 草稿保存失败:', e);
        if (open) showHint('草稿未能保存：本地存储空间不足');
      }
    }
    function loadInto(k) {
      if (!LS_OK) return;
      var kk = k || key;
      if (!kk) return;
      try {
        var raw = localStorage.getItem(lsKeyFor(kk));
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) { store[kk] = arr; return; }
        }
        /* 升级认领：老键是「显示名#题号」存的，这里搬进新键并落盘，之后
           任何语言、任何一次打开都读同一份。 */
        var legs = legacyKeys();
        for (var i = 0; i < legs.length; i++) {
          var lk = legs[i];
          if (lk === kk) continue;
          var lraw = localStorage.getItem(lsKeyFor(lk));
          if (!lraw) continue;
          var larr = JSON.parse(lraw);
          if (!Array.isArray(larr) || !larr.length) continue;
          store[kk] = larr;
          persist(kk);
          return;
        }
      } catch (e) { /* 数据损坏：忽略，按无历史草稿重新开始，不清空用户内存里的新笔画 */ }
    }

    /* ---------- 错题回顾用：把「当时这一刻」的草稿留一张小图 ----------
       草稿本来就按题存在 localStorage，但错题页要跨页显示，且学生只关心
       「我当时写了什么」。这里把画布压成 720 宽以内的小 JPEG，按题目 id
       另存一份；同时记笔画数/覆盖范围，离线也能给出草稿行为提示。 */
    var DRAFT_KEY = 'tdsat_draft_v1_';
    var DRAFT_INDEX = 'tdsat_draft_index_v1';
    var DRAFT_MAX = 40;
    var captureTimer = null, captureQid = '';
    function readDraftIndex() {
      try { var a = JSON.parse(localStorage.getItem(dkey(DRAFT_INDEX))); return Array.isArray(a) ? a : []; }
      catch (e) { return []; }
    }
    function writeDraftIndex(arr) {
      try { localStorage.setItem(dkey(DRAFT_INDEX), JSON.stringify(arr)); } catch (e) { }
    }
    function dropDraft(id) {
      if (!id) return;
      try { localStorage.removeItem(dkey(DRAFT_KEY + id)); } catch (e) { }
      writeDraftIndex(readDraftIndex().filter(function (x) { return x && x.id !== id; }));
      if (window.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD.remove) TD_DRAFT_CLOUD.remove(id);
      notifyDraftPack();
    }
    /* 2026-12-24：草稿图一律先存本机（BigStore 透明门面 → IndexedDB，配额按磁盘算），
       不再要求登录 WorkBuddy 才能保存/上云；换设备要用可在错题卡上「保存照片」带走。 */
    function saveLocalFallback(qid, data, meta) {
      var index = readDraftIndex().filter(function (x) { return x && x.id !== qid; });
      index.push(meta);
      while (index.length > DRAFT_MAX) {
        var old = index.shift();
        try { localStorage.removeItem(dkey(DRAFT_KEY + old.id)); } catch (e) { }
      }
      var write = function () {
        localStorage.setItem(dkey(DRAFT_KEY + qid), data);
        writeDraftIndex(index);
      };
      try { write(); } catch (e) {
        /* 配额满：先扔一半最老的，再试一次；仍失败就放弃这张，别让写草稿把做题卡死 */
        index.slice(0, Math.ceil(index.length / 2)).forEach(function (x) {
          try { localStorage.removeItem(dkey(DRAFT_KEY + x.id)); } catch (e2) { }
        });
        index = index.slice(Math.ceil(index.length / 2));
        try { localStorage.setItem(dkey(DRAFT_KEY + qid), data); writeDraftIndex(index); } catch (e3) { }
      }
      notifyDraftPack();
    }
    /* ---------- 云端草稿图：按矢量笔迹重画，不放大屏幕截图 ----------
       以前是把主画布裁一块再拉伸，字边缘跟着放大一起糊；视觉模型看到的就是
       一团灰边，当然“眼瞎”。这里用原始点坐标在 3–4 倍分辨率上重新盖章：
       线宽按 CSS 像素等比放大，颜色统一压成近黑，荧光笔降到浅灰。
       同一份笔迹，字实际占的像素更多、边缘更实，模型才读得出指数、负号、分数线。 */
    function sharpPath(c, st, W, H) {
      var pts = st.pts;
      if (!pts || !pts.length) return false;
      c.beginPath();
      c.moveTo(pts[0][0] * W, pts[0][1] * H);
      for (var i = 1; i < pts.length - 1; i++) {
        var mx = (pts[i][0] + pts[i + 1][0]) / 2 * W, my = (pts[i][1] + pts[i + 1][1]) / 2 * H;
        c.quadraticCurveTo(pts[i][0] * W, pts[i][1] * H, mx, my);
      }
      var last = pts[pts.length - 1];
      c.lineTo(last[0] * W, last[1] * H);
      return true;
    }
    function paintSharp(c, st, W, H, unit) {
      if (!st || !st.pts || !st.pts.length) return;
      var pts = st.pts, n = pts.length;
      if (st.tool === 'eraser') {
        c.globalCompositeOperation = 'destination-out';
        c.strokeStyle = 'rgba(0,0,0,1)';
        c.lineJoin = 'round'; c.lineCap = 'round';
        c.lineWidth = baseWidth('eraser', st.sizeIdx != null ? st.sizeIdx : 1) * unit;
        if (n === 1) {
          c.beginPath(); c.arc(pts[0][0] * W, pts[0][1] * H, c.lineWidth / 2, 0, Math.PI * 2); c.fillStyle = 'rgba(0,0,0,1)'; c.fill();
        } else if (sharpPath(c, st, W, H)) c.stroke();
        c.globalCompositeOperation = 'source-over';
        return;
      }
      if (st.tool === 'marker') {
        c.globalAlpha = 0.38;
        c.strokeStyle = '#111827';
        c.lineJoin = 'round'; c.lineCap = 'round';
        c.lineWidth = baseWidth('marker', st.sizeIdx != null ? st.sizeIdx : 1) * unit;
        if (n === 1) {
          c.beginPath(); c.arc(pts[0][0] * W, pts[0][1] * H, c.lineWidth / 2, 0, Math.PI * 2); c.fillStyle = '#111827'; c.fill();
        } else if (sharpPath(c, st, W, H)) c.stroke();
        c.globalAlpha = 1;
        return;
      }
      /* 钢笔：与屏幕同一套三点平滑 + 压感半径，但按目标分辨率重新盖圆点 */
      function mid(i) {
        /* 两个点的短笔画没有前后邻居，直接返回原点，否则 pts[-1] 会把坐标算成 NaN */
        if (n < 3) return [pts[Math.max(0, i)][0], pts[Math.max(0, i)][1]];
        var a = pts[i - 1], b = pts[i], d = pts[i + 1];
        return [(a[0] + 2 * b[0] + d[0]) / 4, (a[1] + 2 * b[1] + d[1]) / 4];
      }
      function posAt(i) {
        var p = pts[i];
        if (i <= 0) return [p[0], p[1]];
        if (i >= n - 1) {
          var q = pts[n - 2], m = mid(n - 2);
          return [m[0] + (p[0] - q[0]), m[1] + (p[1] - q[1])];
        }
        return mid(i);
      }
      function radAt(i) {
        var r = widthCss(st, pts[i]) * unit / 2;
        if (i > 0 && i < n - 1) {
          r = (widthCss(st, pts[i - 1]) + 2 * widthCss(st, pts[i]) + widthCss(st, pts[i + 1])) * unit / 8;
        } else if (n >= 2) {
          r = (widthCss(st, pts[Math.max(0, i - 1)]) + widthCss(st, pts[i])) * unit / 4;
        }
        return Math.max(r, 0.9 * unit);
      }
      c.fillStyle = '#111827';
      c.globalAlpha = 1;
      function dot(px, py, r) {
        c.beginPath(); c.arc(px * W, py * H, Math.max(r, 0.9 * unit), 0, Math.PI * 2); c.fill();
      }
      var prev = posAt(0), prevR = radAt(0);
      dot(prev[0], prev[1], prevR);
      for (var i = 1; i < n; i++) {
        var cur = posAt(i), curR = radAt(i);
        var dx = (cur[0] - prev[0]) * W, dy = (cur[1] - prev[1]) * H;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var steps = Math.max(1, Math.ceil(dist / Math.max(0.9, 1.1 * unit)));
        for (var k = 1; k <= steps; k++) {
          var t = k / steps;
          dot(prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t, prevR + (curR - prevR) * t);
        }
        prev = cur; prevR = curR;
      }
    }
    /* 停笔后先把矢量笔迹落盘（很便宜），整页重画 + PNG 压缩（iPad 上很贵）
       拖到更长的空闲或切题/关板/切后台时再做，避免每停一次笔就卡一下。 */
    function saveVecQuick(force) {
      var qid = captureQid || window.TD_CURRENT_QID || '';
      if (!qid || !canvas || !key || !open) return;
      if (!force && window.TD_CURRENT_QID && qid !== window.TD_CURRENT_QID) return;
      var list = strokes();
      if (!list.length) return;
      try { saveVec(qid, list); } catch (e) { console.warn('[scratch-pad] 矢量草稿保存失败:', e); }
    }
    function snapshotNow(force) {
      var qid = captureQid || window.TD_CURRENT_QID || '';
      if (!qid || !canvas || !key || !open) return;
      /* 题目已经翻过去：宁可少存一张，也不能把下一题的画布挂到上一题头上 */
      if (!force && window.TD_CURRENT_QID && qid !== window.TD_CURRENT_QID) return;
      var list = strokes();
      if (!list.length) return;
      try {
        var pts = 0, minX = 1, minY = 1, maxX = 0, maxY = 0;
        list.forEach(function (st) {
          (st.pts || []).forEach(function (p) {
            pts++;
            if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
          });
        });
        /* 先把笔迹按矢量在 3–4 倍分辨率上重画整页，再只裁有墨迹的那一块。
           注意：这里不再 drawImage 主画布——那是把已经栅格化的屏幕图再拉伸，
           字边会糊；重画能保住线宽、压感粗细和指数/负号的小细节。 */
        var vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
        var unit = Math.min(4, Math.sqrt(12000000 / (vw * vh)));
        if (!(unit > 1)) unit = 1;
        var full = document.createElement('canvas');
        full.width = Math.round(vw * unit); full.height = Math.round(vh * unit);
        var fx = full.getContext('2d');
        fx.fillStyle = '#ffffff'; fx.fillRect(0, 0, full.width, full.height);
        list.forEach(function (st) { paintSharp(fx, st, full.width, full.height, unit); });
        var cw0 = Math.max(1, full.width), ch0 = Math.max(1, full.height);
        var px = Math.max(0.08, minX) * cw0, py = Math.max(0.08, minY) * ch0;
        var pw = Math.max(0.16, maxX - minX + 0.16) * cw0, ph = Math.max(0.16, maxY - minY + 0.16) * ch0;
        var sx = Math.max(0, px - cw0 * 0.08), sy = Math.max(0, py - ch0 * 0.08);
        var sw = Math.min(cw0 - sx, pw), sh = Math.min(ch0 - sy, ph);
        if (sw <= 0 || sh <= 0) { sx = 0; sy = 0; sw = cw0; sh = ch0; }
        var sc = Math.min(1200 / sw, 1500 / sh);
        var w = Math.max(1, Math.round(sw * sc)), h = Math.max(1, Math.round(sh * sc));
        var out = document.createElement('canvas'); out.width = w; out.height = h;
        var ox = out.getContext('2d');
        /* JPEG 不支持透明，先铺纸白，否则错题页会是一块黑图 */
        ox.fillStyle = '#ffffff'; ox.fillRect(0, 0, w, h);
        ox.drawImage(full, sx, sy, sw, sh, 0, 0, w, h);
        /* PNG 无损：JPEG 0.82 会在细线周围咬出一圈方块噪点，放大看就是「像素格」。 */
        var data = out.toDataURL('image/png');
        var meta = { id: qid, ts: Date.now(), n: list.length, pts: pts,
          bbox: [Math.round(minX * 100), Math.round(minY * 100), Math.round(maxX * 100), Math.round(maxY * 100)],
          source: 'snapshot' };
        saveVec(qid, list);
        saveLocalFallback(qid, data, meta);
      } catch (e) { console.warn('[scratch-pad] 草稿快照保存失败:', e); }
    }
    function flushCapture(force) {
      if (captureTimer) { clearTimeout(captureTimer); captureTimer = null; }
      snapshotNow(!!force);
    }
    function scheduleCapture() {
      if (!window.TD_CURRENT_QID) return;
      captureQid = window.TD_CURRENT_QID;
      if (captureTimer) clearTimeout(captureTimer);
      /* 停笔 800ms 先存便宜的矢量笔迹；整页 3–4 倍重画 + PNG 压缩
         （1200×1500 的 toDataURL 在 iPad 上很贵）再等 2.8s 真正空闲才跑。
         切题/关草稿板/切后台会 flushCapture(true) 强制把 PNG 也落盘。 */
      captureTimer = setTimeout(function () {
        captureTimer = null;
        saveVecQuick(false);
        captureTimer = setTimeout(function () { captureTimer = null; snapshotNow(false); }, 2800);
      }, 800);
    }
    function draftFor(id) {
      try { return id ? localStorage.getItem(dkey(DRAFT_KEY + id)) || '' : ''; } catch (e) { return ''; }
    }
    function draftMeta(id) {
      /* 本机索引优先：本机补传的照片比旧云端指针更新，不能拿旧元数据盖掉。 */
      var hit = readDraftIndex().filter(function (x) { return x && x.id === id; })[0];
      if (hit) return hit;
      if (window.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD.meta) return TD_DRAFT_CLOUD.meta(id) || null;
      return null;
    }

    function setTool(t) {
      tool = t;
      if (t === 'eraser') setHand(false);
      syncUI();
    }
    function setHand(v) {
      hand = v;
      canvas.classList.toggle('hand', v);
      showHint(v ? T('移动模式：拖动可上下平移页面（放大后也能挪），轻点直接点选项、翻页；再点手型图标回到书写', 'Move mode: drag to pan the page, tap to pick options or turn pages; tap the hand icon again to write') : '');
      syncUI();
    }
    function showHint(text) {
      if (!text) { hint.classList.remove('show'); return; }
      hint.textContent = text;
      hint.classList.add('show');
    }
    function syncUI() {
      if (!toolbar) return;
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-tool]'), function (x) {
        var on = !hand && x.dataset.tool === tool;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-hand]'), function (x) {
        x.classList.toggle('on', hand);
        x.setAttribute('aria-pressed', hand ? 'true' : 'false');
      });
      var palette = tool === 'marker' ? MARKERS : PENS;
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-color]'), function (x) {
        var i = +x.dataset.color;
        var on = !hand && i === palette.indexOf(tool === 'marker' ? ink.marker : ink.pen);
        x.style.background = palette[i];
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-size]'), function (x) {
        var i = +x.dataset.size;
        var on = !hand && i === widthIdx[idxOf(tool)];
        x.style.setProperty('--d', SIZE_DOTS[i] + 'px');
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-undo]'), function (x) { x.disabled = !undoStack.length; });
      Array.prototype.forEach.call(toolbar.querySelectorAll('[data-redo]'), function (x) { x.disabled = !redoStack.length; });
    }

    /* ---------- 渲染：一笔画（midpoint 平滑）+ 压感笔锋 + 像素橡皮 ---------- */
    var canvasRect = { left: 0, top: 0, width: 1, height: 1 };   // 缓存画布位置，避免渲染时反复强制布局
    /* 触点与后备缓冲都以画布自身的边界框为准。字号放大（CSS zoom）时，固定画布的
       绘制框会被浏览器放大，但指针 clientX/Y 仍在未缩放的视口坐标里；若按
       innerWidth 归一化、后备又按 innerWidth 算，墨迹就会被再放大一档，离光标一大段。
       用同一套 rect 同时归一化触点、定后备尺寸，墨就落在触点下面。 */
    function surfaceRect() {
      var r = canvas.getBoundingClientRect();
      return {
        left: r.left || 0, top: r.top || 0,
        width: Math.max(1, r.width || window.innerWidth),
        height: Math.max(1, r.height || window.innerHeight)
      };
    }
    function surfaceNorm(clientX, clientY) {
      var s = canvasRect.width > 1 ? canvasRect : surfaceRect();
      return [(clientX - s.left) / s.width, (clientY - s.top) / s.height];
    }
    function widthCss(st, pt) {
      if (st.tool === 'eraser') return baseWidth('eraser', st.sizeIdx);
      var w = baseWidth(st.tool, st.sizeIdx != null ? st.sizeIdx : 1);
      if (st.tool === 'marker') return w;
      /* 压力只贡献 ±25% 的粗细（原来直接相乘，0.4 倍会细成灰线、1.6 倍会鼓成一坨） */
      var pr = (pt && typeof pt[2] === 'number') ? pt[2] : 0.5;
      return w * (0.72 + pr * 0.55);
    }
    /* 钢笔走「圆点盖章」：沿折线每 ~1.4 物理像素盖一个半径插值的圆。
       左右多边形轮廓在老实现里靠中心差分的法线，采样密集时方向噪声会让边缘抖出毛刺
       （看起来就是「发抖/发虚」）；圆点相互重叠，边缘天然平滑，也不会自交泛灰。 */
    function stampRange(c, st, from, to, extra) {
      var pts = st.pts, n = pts.length;
      from = Math.max(0, from | 0); to = Math.min(n - 1, to | 0);
      if (to < from) return;
      var sx = canvas.width / canvasRect.width, sy = canvas.height / canvasRect.height;
      if (!sx || !sy) return;
      var W = canvas.width, H = canvas.height;

      /* 三点加权平滑（0.25 / 0.5 / 0.25）。采样本身带 ±1px 抖动，直接连折线会在笔迹
         边缘留下微观锯齿（「抖」），遇到单个离群点还会甩出一根「突刺」；加权后抖动
         压到 ±0.25px 以内，离群点也只贡献四分之一。
         末端点不做平滑，而是用「平滑基准 + 原始增量」推进：既压住抖动，又保持跟手。
         平滑只依赖 pts，固化段和尾部重算结果完全相同，不会出现接缝漂移。 */
      function mid(i) {
        /* 两个点的短笔画没有前后邻居，直接返回原点，否则 pts[-1] 会把坐标算成 NaN */
        if (n < 3) return [pts[Math.max(0, i)][0], pts[Math.max(0, i)][1]];
        var a = pts[i - 1], b = pts[i], d = pts[i + 1];
        return [(a[0] + 2 * b[0] + d[0]) / 4, (a[1] + 2 * b[1] + d[1]) / 4];
      }
      function posAt(i) {
        var p = pts[i];
        if (i <= 0) return [p[0], p[1]];
        if (i >= n - 1) {
          var q = pts[n - 2], m = mid(n - 2);
          return [m[0] + (p[0] - q[0]), m[1] + (p[1] - q[1])];
        }
        return mid(i);
      }
      function radAt(i) {
        var r = widthCss(st, pts[i]) * sx / 2;
        if (i > 0 && i < n - 1) {
          r = (widthCss(st, pts[i - 1]) + 2 * widthCss(st, pts[i]) + widthCss(st, pts[i + 1])) * sx / 8;
        } else if (n >= 2) {
          /* 端点与相邻点取平均，收掉起笔/收笔的「鼓包」 */
          r = (widthCss(st, pts[Math.max(0, i - 1)]) + widthCss(st, pts[i])) * sx / 4;
        }
        return Math.max(r, 0.7);
      }

      var pos = [], rad = [];
      for (var q = from; q <= to; q++) { pos.push(posAt(q)); rad.push(radAt(q)); }
      if (extra) {
        pos.push([extra[0], extra[1]]);
        rad.push(rad.length ? rad[rad.length - 1] * 0.92 : 1);
      }
      if (!pos.length) return;
      c.fillStyle = st.color;
      c.globalAlpha = st.tool === 'marker' ? 0.28 : 1;
      function dot(px, py, r) {
        c.beginPath();
        c.arc(px * W, py * H, Math.max(r, 0.7), 0, Math.PI * 2);
        c.fill();
      }
      dot(pos[0][0], pos[0][1], rad[0]);
      for (var i = 1; i < pos.length; i++) {
        var a = pos[i - 1], b = pos[i];
        var dx = (b[0] - a[0]) * W, dy = (b[1] - a[1]) * H;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (!dist) { dot(b[0], b[1], rad[i]); continue; }
        /* 盖章间隔 0.9 物理像素：圆与圆重叠量足够，边缘不会出现「扇贝」缺口 */
        var steps = Math.max(1, Math.ceil(dist / 0.9));
        for (var k = 1; k <= steps; k++) {
          var t = k / steps;
          dot(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, rad[i - 1] + (rad[i] - rad[i - 1]) * t);
        }
      }
      c.globalAlpha = 1;
    }
    function strokeSmoothPath(c, st) {
      var pts = st.pts;
      var sx = canvas.width / canvasRect.width, sy = canvas.height / canvasRect.height;
      if (!sx || !sy) return;
      c.beginPath();
      c.strokeStyle = st.color;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.lineWidth = baseWidth(st.tool, st.sizeIdx != null ? st.sizeIdx : 1) * sx;
      if (pts.length === 1) {
        c.fillStyle = st.color;
        c.globalAlpha = st.tool === 'marker' ? 0.28 : 1;
        c.arc(pts[0][0] * canvas.width, pts[0][1] * canvas.height, baseWidth(st.tool, st.sizeIdx != null ? st.sizeIdx : 1) * sx / 2, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
        return;
      }
      c.globalAlpha = st.tool === 'marker' ? 0.28 : 1;
      c.moveTo(pts[0][0] * canvas.width, pts[0][1] * canvas.height);
      for (var i = 1; i < pts.length - 1; i++) {
        var mx = (pts[i][0] + pts[i + 1][0]) / 2 * canvas.width, my = (pts[i][1] + pts[i + 1][1]) / 2 * canvas.height;
        c.quadraticCurveTo(pts[i][0] * canvas.width, pts[i][1] * canvas.height, mx, my);
      }
      var last = pts[pts.length - 1];
      c.lineTo(last[0] * canvas.width, last[1] * canvas.height);
      c.stroke();
      c.globalAlpha = 1;
    }
    /* 橡皮：像素级擦除（destination-out），不是「点到哪整笔消失」。
       擦过的地方把已画的墨迹扣掉、露出下面页面，路径圆头圆角与手指/笔的轨迹一致。
       擦除笔本身也是一条 stroke，所以撤销、重做、按题落盘全部自动成立。 */
    function strokeErase(c, st) {
      var pts = st.pts;
      var sx = canvas.width / canvasRect.width, sy = canvas.height / canvasRect.height;
      if (!sx || !sy) return;
      var w = baseWidth('eraser', st.sizeIdx) * sx;
      c.globalCompositeOperation = 'destination-out';
      c.strokeStyle = 'rgba(0,0,0,1)';
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.lineWidth = w;
      if (pts.length === 1) {
        c.beginPath();
        c.arc(pts[0][0] * canvas.width, pts[0][1] * canvas.height, w / 2, 0, Math.PI * 2);
        c.fillStyle = 'rgba(0,0,0,1)';
        c.fill();
      } else {
        c.beginPath();
        c.moveTo(pts[0][0] * canvas.width, pts[0][1] * canvas.height);
        for (var i = 1; i < pts.length - 1; i++) {
          var mx = (pts[i][0] + pts[i + 1][0]) / 2 * canvas.width, my = (pts[i][1] + pts[i + 1][1]) / 2 * canvas.height;
          c.quadraticCurveTo(pts[i][0] * canvas.width, pts[i][1] * canvas.height, mx, my);
        }
        var last = pts[pts.length - 1];
        c.lineTo(last[0] * canvas.width, last[1] * canvas.height);
        c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
    }
    function paintOn(c, st) {
      if (!st || !st.pts || !st.pts.length) return;
      if (st.tool === 'eraser') { strokeErase(c, st); return; }
      if (st.tool === 'marker') { strokeSmoothPath(c, st); return; }   // 荧光笔用平滑笔画，保持透明高亮
      stampRange(c, st, 0, st.pts.length - 1, null);                   // 钢笔：变宽度圆点盖章
    }
    /* 滚动补偿：每笔记住落笔时的 window.scrollY，重绘时整体平移
       (st.sy - baseScroll) 像素，笔迹就钉在页面上——网页放大后滚到哪，
       笔迹都还压在原来那道题上，不会跑到别的题去。 */
    function paintShifted(c, st) {
      var dy = (st && typeof st.sy === 'number') ? (st.sy - baseScroll) : 0;
      if (!dy) { paintOn(c, st); return; }
      c.save();
      c.translate(0, dy * dpr);
      paintOn(c, st);
      c.restore();
    }
    function render() {
      if (!ctx) return;
      var t0 = performance.now();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (base.width === canvas.width && base.height === canvas.height) {
        ctx.drawImage(base, 0, 0);
      } else {
        /* base 尺寸还没跟上（首帧/刚改窗口）：直接画一遍，别空屏 */
        var list = strokes();
        for (var i = 0; i < list.length; i++) paintShifted(ctx, list[i]);
      }
      if (active) {
        /* 钢笔分段渲染；荧光笔/橡皮较短，整笔重绘即可（半透明叠加也要求整笔） */
        if (active.tool === 'pen') { anchorLiveTail(active); paintLiveTail(active); }
        else paintOn(ctx, active);
      }
      lastRenderMs = performance.now() - t0;
      renderCount++;
    }
    function clearLive() {
      if (!lctx) return;
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, live.width, live.height);
      tailAnchor = 0;
    }
    function anchorLiveTail(st) {
      var n = st.pts.length;
      if (n - tailAnchor <= TAIL_MAX) return;
      var mid = n - TAIL_OVERLAP;
      if (mid <= tailAnchor) return;
      /* 增量固化：live 里已有前段，只把新跨过的那一段补上，避免长笔画每次都整段重画 */
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      stampRange(lctx, st, Math.max(0, tailAnchor - 1), mid, null);
      tailAnchor = mid;
    }
    function paintLiveTail(st) {
      if (live.width === canvas.width && live.height === canvas.height) ctx.drawImage(live, 0, 0);
      var n = st.pts.length, extra = null;
      if (n >= 3) {
        /* 末端预测：只补 0.35 个点距，而且位移必须落在「不是手抖、也不是甩笔」的区间。
           之前补到 0.6 个点距、上限放到 38px，快笔时笔尾会被甩出一小段尖刺（「突刺」）。 */
        var a = st.pts[n - 2], b = st.pts[n - 1];
        var ddx = b[0] - a[0], ddy = b[1] - a[1];
        var dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist * canvas.width > 4 && dist < 0.012) {
          var px = b[0] + ddx * 0.35, py = b[1] + ddy * 0.35;
          if (px > 0 && px < 1 && py > 0 && py < 1) extra = [px, py, b[2]];
        }
      }
      stampRange(ctx, st, Math.max(0, tailAnchor - 1), n - 1, extra);
    }
    function rebuildBase() {
      if (!bctx) return;
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, base.width, base.height);
      var list = strokes();
      for (var i = 0; i < list.length; i++) paintShifted(bctx, list[i]);
    }
    function rebuild() { rebuildBase(); scheduleRender(); }
    /* 重新锚定：把「当前视口」当作新的笔迹原点。打开草稿、切题、改窗口大小时调用，
       这样历史草稿里的 sy（上次落笔时的滚动位置）不会把笔迹甩到别的题上。 */
    function rebaseStrokes() {
      baseScroll = scrollPos();
      if (canvas) canvas.style.transform = '';
      var list = strokes();
      for (var i = 0; i < list.length; i++) list[i].sy = baseScroll;
    }
    function sizeCanvas() {
      /* 1x 屏（外接显示器/旧设备）按 2 倍渲染再由 CSS 缩回，等同于超采样：
         笔迹边缘会细腻一档，这是「发虚」在低 DPI 屏上的直接解法。3x 设备不降级。
         canvas 是替换元素，inset:0 不会把它拉满，先显式写 style 宽高强制布局，
         再读 rect 拿绘制框（zoom 下 rect 是被放大后的尺寸），后备按 rect 算。 */
      dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
      var cw0 = Math.max(1, window.innerWidth), ch0 = Math.max(1, window.innerHeight);
      canvas.style.width = cw0 + 'px';
      canvas.style.height = ch0 + 'px';
      var r = surfaceRect();
      var cw = Math.max(1, Math.round(r.width)), ch = Math.max(1, Math.round(r.height));
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      /* 离屏 base 与屏幕画布同尺寸同 DPR，drawImage 才能 1:1 拷贝 */
      base.width = canvas.width;
      base.height = canvas.height;
      if (bctx) bctx.setTransform(1, 0, 0, 1, 0, 0);
      live.width = canvas.width;
      live.height = canvas.height;
      clearLive();
      canvasRect = { left: r.left, top: r.top, width: cw, height: ch };
      canvas.style.transform = '';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    function undo() {
      var op = undoStack.pop();
      if (!op) return;
      if (op.type === 'add') {
        var i = strokes().indexOf(op.stroke);
        if (i >= 0) strokes().splice(i, 1);
      } else {
        op.items.slice().reverse().forEach(function (it) { strokes().splice(it.index, 0, it.stroke); });
      }
      redoStack.push(op);
      rebuild(); syncUI();
      persist();
    }
    function redo() {
      var op = redoStack.pop();
      if (!op) return;
      if (op.type === 'add') {
        strokes().push(op.stroke);
      } else {
        op.items.forEach(function (it) {
          var i = strokes().indexOf(it.stroke);
          if (i >= 0) strokes().splice(i, 1);
        });
      }
      undoStack.push(op);
      rebuild(); syncUI();
      persist();
    }
    function clear() {
      if (!key) return;
      store[key] = [];
      dropDraft(window.TD_CURRENT_QID || '');
      /* 老键跟着一起清：否则清空后重新打开，认领逻辑会把旧笔迹又搬回来。 */
      try {
        legacyKeys().forEach(function (lk) { localStorage.removeItem(lsKeyFor(lk)); });
      } catch (eC) { }
      undoStack.length = 0; redoStack.length = 0;
      rebuild(); syncUI();
      persist();
    }
    function watchQuestion() {
      if (timer) return;
      timer = setInterval(function () {
        if (!open) return;
        var k = currentKey();
        if (!k || k === key) return;
        flushCapture(true);              // 画布还是旧题内容，必须强制落这一张再换题
        persist();                       // 切题前先落盘旧题草稿
        key = k;
        captureQid = window.TD_CURRENT_QID || '';
        loadInto();                      // 载入新题已存的历史草稿（若有）
        undoStack.length = 0; redoStack.length = 0;
        rebaseStrokes();
        rebuild(); syncUI();
      }, 300);
    }
    /* 草稿按钮同样声明 aria-haspopup/controls，开合时同步 aria-expanded；
       懒加载会克隆按钮，所以每次都按面板 id 重新找，不缓存节点。 */
    function syncPadExpanded(v) {
      if (window.TD_UI && TD_UI.syncExpanded) { TD_UI.syncExpanded('tdScratchLayer', v); return; }
      var b = document.getElementById('btnScratch');
      if (b) b.setAttribute('aria-expanded', v ? 'true' : 'false');
    }
    function openPad() {
      /* 两件事必须拆开 try：onOther 注册和 announce 任意一个抛错，都会把另一个吞掉，
         表现就是「草稿开了、答题卡没关」——两层全屏叠在一起。 */
      if (window.TD_UI) {
        try { if (!openPad._bound) { TD_UI.onOther('scratch', close); openPad._bound = true; } } catch (e) { }
        try { TD_UI.announce('scratch'); } catch (e2) { }
      }
      try {
        var ae = document.activeElement;
        /* 懒加载时脚本注入会把焦点甩回 body，光记 activeElement 会记成 body，
           关闭后就回不到按钮上。兜底认触发按钮本身。 */
        padAnchor = (ae && ae !== document.body && document.contains(ae)) ? ae : document.getElementById('btnScratch');
      } catch (eA) { padAnchor = document.getElementById('btnScratch'); }
      key = currentKey();
      captureQid = window.TD_CURRENT_QID || '';
      loadInto();                       // 载入该题已保存的草稿（刷新/换设备后恢复）
      scrollHostAt = 0; scrollHost = null;   // 换页/换题后滚动容器可能不是同一个
      sizeCanvas(); rebaseStrokes(); rebuild(); syncUI();
      layer.classList.add('show');
      document.body.classList.add('scratch-on');
      open = true;
      syncPadExpanded(true);
      /* 键盘 / 读屏：焦点必须跟着进层。留在背景上的话，Tab 会在身后的按钮里转，
         层里的笔和工具根本够不到（WCAG 2.4.3）。默认落「钢笔」，最安全。 */
      function focusFirstTool() {
        var b = layer.querySelector('[data-tool="pen"]') || layer.querySelector('button:not([disabled])');
        if (!b) return false;
        try { b.focus({ preventScroll: true }); } catch (eF) { }
        return layer.contains(document.activeElement);
      }
      /* 层刚加 .show 时 visibility 还在过渡，focus() 会静默失败（焦点留在 body）。
         等它真正可见再落焦点，最多追 30 帧；用户已经主动点进层内就停手。 */
      if (!focusFirstTool()) {
        var focusTries = 0;
        (function retryFocus() {
          if (!open || focusTries++ > 30 || layer.contains(document.activeElement)) return;
          if (focusFirstTool()) return;
          requestAnimationFrame(retryFocus);
        })();
      }
      watchQuestion();
      showHint(T('笔或鼠标直接写；圆点调粗细；手型图标拖动可平移页面、轻点可点选项和翻页', 'Write with a stylus or mouse; dots set thickness; the hand icon drags to pan and taps to pick options'));
      setTimeout(function () { if (open && !hand) showHint(''); }, 4000);
      if (self.onChange) self.onChange(true);
    }
    function close() {
      /* 先撤 UI 再做收尾：flushCapture 一旦抛错，面板就永远关不掉。 */
      layer.classList.remove('show');
      document.body.classList.remove('scratch-on');
      open = false;
      syncPadExpanded(false);
      /* 焦点回触发按钮。若此时是别的层抢走了焦点（层互斥广播），就别抢回来。 */
      var actNow = document.activeElement;
      if (padAnchor && document.contains(padAnchor) &&
          (!actNow || actNow === document.body || layer.contains(actNow))) {
        try { padAnchor.focus({ preventScroll: true }); } catch (eR) { }
      }
      padAnchor = null;
      try { flushCapture(true); } catch (eFC) { }
      setHand(false);
      active = null;
      lastSmoothed = null;
      touchSessions = {};
      showHint('');
      persist();                        // 关闭时兜底落盘，保证最后一笔不丢
      if (self.onChange) self.onChange(false);
    }

    self = {
      toggle: function () { open ? close() : openPad(); },
      open: openPad,
      close: close,
      clear: clear,
      isOpen: function () { return open; },
      draftFor: draftFor,
      draftMeta: draftMeta,
      capture: function () { snapshotNow(true); },
      debug: function () {
        return { key: key, keys: Object.keys(store), n: strokes().length, open: open,
                 /* baseScroll：笔迹重绘时的平移基准（画布视觉原点对应的滚动位置），
                    验收脚本据此把归一化坐标还原成屏幕上真实的像素位置。 */
                 baseScroll: baseScroll, scroll: scrollPos(),
                 renderMs: lastRenderMs, renders: renderCount,
                 lastStroke: strokes().length ? strokes()[strokes().length - 1] : null };
      },
      onChange: null
    };
    return self;
  }

  /* ---------- 错题页「矢量回放」：用原始笔迹重画，不再放大 JPEG ----------
     快照 JPEG 只够给 AI/跨设备看；本机回顾要像 GoodNotes 一样边缘干净，
     就得拿笔画数据按任意分辨率重画（线条是曲线 + 圆头，不会出现像素格）。 */
  var VEC_KEY = 'tdsat_draft_vec_v1_', VEC_IDX = 'tdsat_draft_vec_index_v1';
  var vecMem = {}, vecMiss = {};
  var VEC_MAX = 24, VEC_PTS_CAP = 6000;
  function vecIndex() {
    try { var a = JSON.parse(localStorage.getItem(dkey(VEC_IDX))); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function saveVec(qid, list) {
    try {
      var arr = list.map(function (st) {
        var pts = st.pts || [];
        /* 控制体积：超长笔画隔点抽稀，宁可少几个采样点也不能把 localStorage 写爆 */
        var out = [];
        var step = pts.length > 400 ? 2 : 1;
        for (var i = 0; i < pts.length; i += step) {
          var p0 = pts[i];
          out.push([+p0[0].toFixed(4), +p0[1].toFixed(4), +((p0[2] == null ? 0.5 : p0[2])).toFixed(2)]);
        }
        var lastP = pts[pts.length - 1];
        if (lastP && step > 1) out.push([+lastP[0].toFixed(4), +lastP[1].toFixed(4), +((lastP[2] == null ? 0.5 : lastP[2])).toFixed(2)]);
        return { t: st.tool, c: st.color, s: st.sizeIdx, p: out };
      });
      var total = arr.reduce(function (n, x) { return n + x.p.length; }, 0);
      if (total > VEC_PTS_CAP) {
        arr.forEach(function (x) {
          if (x.p.length > 200) x.p = x.p.filter(function (_, i) { return i % 2 === 0; });
        });
      }
      var v = { v: 1, ts: Date.now(), w: window.innerWidth || 1, h: window.innerHeight || 1, strokes: arr };
      vecMem[qid] = v;
      delete vecMiss[qid];
      localStorage.setItem(dkey(VEC_KEY + qid), JSON.stringify(v));
      var idx = vecIndex().filter(function (x) { return x && x.id !== qid; });
      idx.push({ id: qid, ts: v.ts });
      while (idx.length > VEC_MAX) {
        var old = idx.shift();
        try { localStorage.removeItem(dkey(VEC_KEY + old.id)); } catch (e2) { }
        delete vecMem[old.id];
        delete vecMiss[old.id];
      }
      localStorage.setItem(dkey(VEC_IDX), JSON.stringify(idx));
      notifyDraftPack();
    } catch (e) { console.warn('[scratch-pad] 矢量草稿保存失败:', e); }
  }
  function readVec(id) {
    if (!id) return null;
    if (vecMiss[id] && !vecMem[id]) return null;
    if (vecMem[id] && vecMem[id].strokes && vecMem[id].strokes.length) return vecMem[id];
    try {
      var v = JSON.parse(localStorage.getItem(dkey(VEC_KEY + id)) || 'null');
      if (v && v.strokes && v.strokes.length) { v = normalizeVec(v); vecMem[id] = v; return v; }
    } catch (e) { }
    /* 老草稿：只存了 JPEG，但本机 tdsat_scratch_* 里还留着同一份笔迹。
       用快照 meta 的「笔画数 + 覆盖范围」把它对上，直接按矢量回放，不用重画一遍。 */
    try {
      var meta = ScratchPad.draftMeta(id);
      if (!meta || !meta.n || !meta.bbox) return null;
      var best = null;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tdsat_scratch_') !== 0) continue;
        var arr = JSON.parse(localStorage.getItem(k) || 'null');
        if (!Array.isArray(arr) || arr.length !== meta.n) continue;
        var minX = 1, minY = 1, maxX = 0, maxY = 0;
        arr.forEach(function (st) {
          (st.pts || []).forEach(function (q) {
            if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
            if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
          });
        });
        var bb = [Math.round(minX * 100), Math.round(minY * 100), Math.round(maxX * 100), Math.round(maxY * 100)];
        var dist = Math.abs(bb[0] - meta.bbox[0]) + Math.abs(bb[1] - meta.bbox[1]) +
                   Math.abs(bb[2] - meta.bbox[2]) + Math.abs(bb[3] - meta.bbox[3]);
        if (dist > 6) continue;
        if (!best || dist < best.d) best = { d: dist, arr: arr };
      }
      if (best) {
        vecMem[id] = { v: 1, ts: meta.ts || Date.now(), w: window.innerWidth || 1, h: window.innerHeight || 1,
          strokes: best.arr.map(function (st) {
            return { t: st.tool, c: st.color, s: st.sizeIdx,
              p: (st.pts || []).map(function (q) { return [+q[0].toFixed(4), +q[1].toFixed(4), +(q[2] == null ? 0.5 : q[2]).toFixed(2)]; }) };
          }) };
        return vecMem[id];
      }
    } catch (e) { }
    vecMiss[id] = 1;
    return null;
  }
  /* 兼容两种形状：saveVec 存的笔画是 p，旧的 tdsat_scratch_* 是 pts。
     读进来统一成 p，免得渲染端判空后偷偷退回 JPEG。 */
  function normalizeVec(v) {
    try {
      v.strokes = v.strokes.map(function (st) {
        var pts = st.p || st.pts || [];
        return { t: st.t || st.tool, c: st.c || st.color, s: st.s != null ? st.s : st.sizeIdx, p: pts };
      });
    } catch (e) { }
    return v;
  }
  function vecWidth(t, s) {
    var arr = t === 'marker' ? MARKER_WIDTHS : (t === 'eraser' ? ERASER_WIDTHS : PEN_WIDTHS);
    return arr[s != null ? s : 1];
  }
  function paintVec(cv, v) {
    if (!cv || !v || !v.strokes || !v.strokes.length) return false;
    try { return paintVecUnsafe(cv, v); }
    catch (e) { console.warn('[scratch-pad] 矢量重画失败:', e); return false; }
  }
  function paintVecUnsafe(cv, v) {
    var minX = 1, minY = 1, maxX = 0, maxY = 0, any = false;
    v.strokes.forEach(function (st) {
      (st.p || []).forEach(function (q) {
        any = true;
        if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
        if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
      });
    });
    if (!any || !isFinite(minX) || !isFinite(maxX) || maxX <= minX || maxY <= minY) return false;
    var padX = Math.max(0.012, (maxX - minX) * 0.06), padY = Math.max(0.012, (maxY - minY) * 0.06);
    var x0 = Math.max(0, minX - padX), x1 = Math.min(1, maxX + padX);
    var y0 = Math.max(0, minY - padY), y1 = Math.min(1, maxY + padY);
    var vw = v.w || 1, vh = v.h || 1;
    var cwPx = Math.max(1, (x1 - x0) * vw), chPx = Math.max(1, (y1 - y0) * vh);
    var ratio = chPx / cwPx;
    var host = cv.closest ? cv.closest('.draft-shot') : null;
    var card = host && host.closest ? host.closest('.draft-review') : null;
    var expanded = !!(card && card.classList.contains('expanded'));
    var boxW = (host && host.parentElement && host.parentElement.clientWidth) ? host.parentElement.clientWidth - 2 : 520;
    var capH = expanded ? Math.min(620, Math.round((window.innerHeight || 800) * 0.7)) : 150;
    var cw = Math.min(1000, Math.max(180, boxW));
    var chh = cw * ratio;
    if (chh > capH) { chh = capH; cw = capH / ratio; }
    if (!isFinite(cw) || !isFinite(chh) || cw <= 0 || chh <= 0) return false;
    var dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    /* 同一尺寸、同一倍率就没必要重画：Safari 拖拽/缩放时 resize 会连发几十次 */
    var sig = Math.round(cw) + 'x' + Math.round(chh) + '@' + dpr;
    if (cv.dataset && cv.dataset.vecSig === sig && cv.width > 1) return true;
    if (cv.dataset) cv.dataset.vecSig = sig;
    cv.width = Math.max(1, Math.round(cw * dpr));
    cv.height = Math.max(1, Math.round(chh * dpr));
    cv.style.width = Math.round(cw) + 'px';
    cv.style.height = Math.round(chh) + 'px';
    var c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
    var sx = cv.width / ((x1 - x0) * vw), sy = cv.height / ((y1 - y0) * vh);
    var sc = (sx + sy) / 2;
    v.strokes.forEach(function (st) {
      var pts = st.p || [];
      if (!pts.length) return;
      var isEraser = st.t === 'eraser';
      var isMarker = st.t === 'marker';
      c.save();
      c.lineJoin = 'round'; c.lineCap = 'round';
      if (isEraser) {
        c.globalCompositeOperation = 'destination-out';
        c.strokeStyle = 'rgba(0,0,0,1)';
        c.lineWidth = vecWidth('eraser', st.s) * sc;
      } else if (isMarker) {
        c.globalAlpha = 0.38;
        c.strokeStyle = st.c || '#111827';
        c.lineWidth = vecWidth('marker', st.s) * sc;
      } else {
        c.strokeStyle = st.c || '#1f2328';
        c.lineWidth = vecWidth('pen', st.s) * sc * 1.0;
      }
      /* 两点之间用中点二次曲线接起来：折线不会露出尖角，边缘是抗锯齿的曲线 */
      function P(q) { return [ (q[0] - x0) * vw * sx, (q[1] - y0) * vh * sy ]; }
      if (pts.length === 1) {
        var p0 = P(pts[0]);
        c.beginPath();
        if (isEraser) { c.globalCompositeOperation = 'destination-out'; }
        c.arc(p0[0], p0[1], Math.max(0.6, c.lineWidth / 2), 0, Math.PI * 2);
        c.fillStyle = isMarker ? c.strokeStyle : c.strokeStyle;
        if (isEraser) c.fillStyle = 'rgba(0,0,0,1)';
        c.fill();
        c.restore();
        return;
      }
      var prev = P(pts[0]);
      c.beginPath();
      c.moveTo(prev[0], prev[1]);
      for (var i = 1; i < pts.length - 1; i++) {
        var cur = P(pts[i]), nxt = P(pts[i + 1]);
        c.quadraticCurveTo(cur[0], cur[1], (cur[0] + nxt[0]) / 2, (cur[1] + nxt[1]) / 2);
      }
      var last = P(pts[pts.length - 1]);
      c.lineTo(last[0], last[1]);
      c.stroke();
      c.restore();
    });
    return true;
  }

  /* 本机 5MB 配额是共享的：草稿矢量/JPEG、AI 缓存、旧笔迹谁都能把它吃满，
     一旦吃满，答题记录就写不进去（用户看到的就是「做了这么多题没记录」）。
     这个入口只删「可再生」的东西：旧矢量 → 旧草稿图 → 旧 AI 缓存 → 旧笔迹。 */
  window.TD_TrimDrafts = function (keep) {
    /* 0 是合法入参：设置里的「清理本机空间」要求尽量清空，不能悄悄退回 4。 */
    keep = (typeof keep === 'number' && keep >= 0) ? keep : 4;
    try {
      var idx = JSON.parse(localStorage.getItem(dkey(VEC_IDX)) || '[]');
      if (Array.isArray(idx)) {
        while (idx.length > keep) {
          var o = idx.shift();
          try { localStorage.removeItem(dkey(VEC_KEY + (o && o.id))); } catch (e) { }
          if (o && o.id) { delete vecMem[o.id]; delete vecMiss[o.id]; }
        }
        localStorage.setItem(dkey(VEC_IDX), JSON.stringify(idx));
      }
    } catch (e) { }
    try {
      var dIdx = JSON.parse(localStorage.getItem(dkey('tdsat_draft_index_v1')) || '[]');
      if (Array.isArray(dIdx)) {
        while (dIdx.length > keep) {
          var d0 = dIdx.shift();
          if (!d0 || !d0.id) continue;
          try { localStorage.removeItem(dkey('tdsat_draft_v1_' + d0.id)); } catch (e) { }
        }
        localStorage.setItem(dkey('tdsat_draft_index_v1'), JSON.stringify(dIdx));
      }
    } catch (e) { }
    /* 索引外的草稿是「孤儿」：页面已经找不到它，却还占着 5MB 配额。
       用户历史上删过索引/云端回写失败就会留下这种垃圾，必须一起清掉。 */
    try {
      var keepIds = {}, v = JSON.parse(localStorage.getItem(dkey('tdsat_draft_index_v1')) || '[]'),
          w = JSON.parse(localStorage.getItem(dkey(VEC_IDX)) || '[]'), i2, k2;
      if (Array.isArray(v)) v.forEach(function (x) { if (x && x.id) keepIds[x.id] = 1; });
      if (Array.isArray(w)) w.forEach(function (x) { if (x && x.id) keepIds[x.id] = 1; });
      var orphans = [], suffix = dSuffix();
      for (i2 = 0; i2 < localStorage.length; i2++) {
        k2 = localStorage.key(i2) || '';
        /* 只清当前账号的草稿本体；tdsat_draft_index/cloud_idx/outbox/del
           是基础设施键，不能被当孤儿删掉（以前会把云同步队列一起清空）。 */
        if (!/^tdsat_draft_(v1_|vec_v1_)/.test(k2)) continue;
        if (suffix && k2.slice(-suffix.length) !== suffix) continue;
        var base2 = suffix ? k2.slice(0, -suffix.length) : k2;
        var id2 = base2.replace(/^tdsat_draft_(v1_|vec_v1_)/, '');
        if (!keepIds[id2]) orphans.push(k2);
      }
      orphans.forEach(function (k3) { try { localStorage.removeItem(k3); } catch (e) { } });
    } catch (e) { }
    try {
      var sk = [], i, k, sfx = dSuffix();
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i) || '';
        if (k.indexOf('tdsat_scratch_') === 0 && (!sfx || k.slice(-sfx.length) === sfx)) sk.push(k);
      }
      while (sk.length > keep * 2 + 2) { try { localStorage.removeItem(sk.shift()); } catch (e) { } }
    } catch (e) { }
  };
  var ScratchPad = {
    _dbg: function () { return PAD && PAD.debug ? PAD.debug() : null; },
    draftFor: function (id) {
      /* 错题页不打开草稿板，PAD 可能根本没创建；草稿图存在 localStorage 里，直接读 */
      try { return id ? localStorage.getItem(dkey('tdsat_draft_v1_' + id)) || '' : ''; } catch (e) { return ''; }
    },
    draftMeta: function (id) {
      try {
        var hit = (JSON.parse(localStorage.getItem(dkey('tdsat_draft_index_v1'))) || []).filter(function (x) { return x && x.id === id; })[0] || null;
        if (hit) return hit;
      } catch (e) { }
      if (window.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD.meta) return TD_DRAFT_CLOUD.meta(id) || null;
      return null;
    },
    capture: function () { if (PAD && PAD.capture) PAD.capture(); },
    vectorFor: function (id) { return readVec(id); },
    paintDraft: function (cv, v) { return paintVec(cv, v || { strokes: [] }); },
    attach: function (button) {
      if (!button) return null;
      if (!PAD) PAD = create();
      if (button.dataset.scratchBound === '1') return PAD;
      /* 页面自带的旧草稿板会给同一颗按钮绑监听：克隆一份替换，只保留本模块的监听 */
      if (button.dataset.scratchLegacy !== 'off' && button.parentNode) {
        var fresh = button.cloneNode(true);
        fresh.dataset.scratchLegacy = 'off';
        button.parentNode.replaceChild(fresh, button);
        button = fresh;
      }
      button.dataset.scratchBound = '1';
      button.addEventListener('click', function () { PAD.toggle(); });
      /* 草稿入口是 aria-haspopup="dialog" 的弹层触发器，开合语义由
         aria-expanded 表达；再叠一个 aria-pressed 会被读屏播成
         「开关按钮、已按下」，和「已展开」同时出现，语义打架。 */
      return PAD;
    },
    get instance() { return PAD; },
    close: function () { if (PAD) PAD.close(); },
    isOpen: function () { return !!(PAD && PAD.isOpen()); }
  };
  global.ScratchPad = ScratchPad;

  /* 页面里已有「草稿」按钮时自动接管（会克隆按钮，丢掉页面旧草稿板的监听） */
  function autoAttach() {
    /* 模考层（？mode=mock）不开草稿：直接不渲染，避免「禁用但留在 DOM」的半死按钮 */
    if (/[?&]mode=mock/.test(location.search)) return;
    var b = document.getElementById('btnScratch');
    var go = function () { var b2 = document.getElementById('btnScratch'); if (b2 && !ScratchPad.instance) ScratchPad.attach(b2); };
    if (!b || ScratchPad.instance) return;
    /* 草稿图片/笔迹由 big-store 按需回填；等它回来再接管，避免刚打开看到空白草稿。 */
    var hp = (window.TD_BIG && typeof window.TD_BIG.hydrateRegen === 'function') ? window.TD_BIG.hydrateRegen() : null;
    if (hp && typeof hp.then === 'function') hp.then(go, go); else go();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(autoAttach, 0); });
  } else {
    setTimeout(autoAttach, 0);
  }
})(window);
