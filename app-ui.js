/* TD SAT Math · Bluebook-style practice tool layer.
   Independently maintained; not affiliated with or endorsed by College Board.
   Directions are functional test instructions; no invented formulas and no
   translated hints. Desmos is mounted only when a caller asks for it. */
(function () {
  'use strict';
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function uiEn() {
    try { return !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); }
    catch (e) { return false; }
  }

  /* ------------------------------------------------------------------
     DIRECTIONS — 自写英文文案（2026-12-13）
     这里曾经是逐字抄 Bluebook 屏幕上的原文。答题规则本身是「格式事实」，
     可以照着说，但不能把别人的界面文案整段搬过来：现在全部改写为自己的
     句子，含义与判分实现一致（5/6 格、分数换小数、小数放不下就截断或
     在该位四舍五入、混合数化假分数、不许带符号）。
     改动这段必须同步 test/grading.test.js 的 sameBox 口径与 grade-core.js。
     ------------------------------------------------------------------ */
  var DIRECTIONS = [
    'This module tests a range of math skills.',
    'You may use a calculator on every question. The formula sheet, the calculator and these directions stay open for the whole module.',
    'Unless a question says otherwise:',
    'Every variable and expression stands for a real number.',
    'Any figure is drawn to scale.',
    'Every figure lies in a single plane.',
    'For a function f, the domain is every real number x for which f(x) is real.',
    'Multiple choice: work the problem, then pick one choice. Exactly one choice is right on each question.',
    'Student-produced response: work the problem, then type the answer following the entry rules below.',
    'If more than one value would be correct, type just one of them.',
    'A positive answer has room for 5 characters; a negative answer has room for 6, counting the minus sign.',
    'If a fraction will not fit, type its decimal form instead.',
    'If a decimal will not fit, keep the digits the box has room for — cut the rest off or round at that last digit.',
    'A mixed number such as 3 1/2 has to be typed as an improper fraction (7/2) or as a decimal (3.5).',
    'Do not type a percent sign, a comma or a dollar sign.'
  ];

  function directionsHTML() {
    var bullets = [3, 4, 5, 6, 9, 10, 11, 12, 13, 14];
    var body = '<div class="bb-directions">' +
      '<p>' + esc(DIRECTIONS[0]) + '</p>' +
      '<p>' + esc(DIRECTIONS[1]) + '</p>' +
      '<p>' + esc(DIRECTIONS[2]) + '</p>' +
      '<ul>' + bullets.slice(0, 4).map(function (i) { return '<li>' + esc(DIRECTIONS[i]) + '</li>'; }).join('') + '</ul>' +
      '<p>' + esc(DIRECTIONS[7]) + '</p>' +
      '<p>' + esc(DIRECTIONS[8]) + '</p>' +
      '<ul>' + bullets.slice(4).map(function (i) { return '<li>' + esc(DIRECTIONS[i]) + '</li>'; }).join('') + '</ul>' +
      '<h3 class="bb-dir-examples">EXAMPLES</h3>' +
      '<table class="bb-examples"><thead><tr><th>Answer</th><th>Acceptable ways to enter answer</th>' +
      '<th>Unacceptable: will NOT receive credit</th></tr></thead><tbody>' +
      '<tr><td>3.5</td><td>3.5&nbsp;&nbsp;3.50&nbsp;&nbsp;7/2</td><td>31/2&nbsp;&nbsp;3 1/2</td></tr>' +
      '<tr><td>⅔</td><td>2/3&nbsp;&nbsp;.6666&nbsp;&nbsp;.6667<br>0.666&nbsp;&nbsp;0.667</td><td>.66&nbsp;&nbsp;0.66&nbsp;&nbsp;0.67&nbsp;&nbsp;.67</td></tr>' +
      '<tr><td>–⅓</td><td>–1/3&nbsp;&nbsp;–.3333&nbsp;&nbsp;–0.333</td><td>–.33&nbsp;&nbsp;–0.33</td></tr>' +
      '</tbody></table></div>';
    return body;
  }

  /* ------------------------------------------------------------------
     REFERENCE SHEET — exact formulas and stated facts from Bluebook
     ------------------------------------------------------------------ */
  /* 角度标签必须贴在各自的顶点内侧：原来 60°/30° 都飘在斜边上方的空白里，
     读数时对不上是哪个角（图是直角在左下、上顶点≈55°、右顶点≈35°）。 */
  var TRI30 = '<svg viewBox="0 0 110 84" class="bb-fig" aria-label="30-60-90 triangle"><path d="M6 76 L6 8 L104 76 Z" fill="none" stroke="#1f2937" stroke-width="1.4"/>' +
    '<text x="23" y="34" font-size="11" fill="#1f2937">60°</text><text x="72" y="70" font-size="11" fill="#1f2937">30°</text>' +
    '<text x="46" y="84" font-size="12" fill="#1f2937">x√3</text><text x="0" y="46" font-size="12" fill="#1f2937">x</text>' +
    '<text x="50" y="30" font-size="12" fill="#1f2937" transform="rotate(36 50 30)">2x</text>' +
    '<path d="M6 68 L14 76 L6 76 Z" fill="none" stroke="#1f2937" stroke-width="1"/></svg>';
  var TRI45 = '<svg viewBox="0 0 110 84" class="bb-fig" aria-label="45-45-90 triangle"><path d="M6 76 L6 8 L74 76 Z" fill="none" stroke="#1f2937" stroke-width="1.4"/>' +
    '<text x="22" y="34" font-size="11" fill="#1f2937">45°</text><text x="46" y="70" font-size="11" fill="#1f2937">45°</text>' +
    '<text x="30" y="84" font-size="12" fill="#1f2937">s</text><text x="0" y="46" font-size="12" fill="#1f2937">s</text>' +
    '<text x="50" y="40" font-size="12" fill="#1f2937" transform="rotate(43 50 40)">s√2</text>' +
    '<path d="M6 68 L14 76 L6 76 Z" fill="none" stroke="#1f2937" stroke-width="1"/></svg>';

  function formula(label, expr) {
    return '<div class="bb-formula"><span class="bb-formula-label">' + esc(label) + '</span>' +
      '<span class="bb-formula-expr">' + expr + '</span></div>';
  }
  function referenceHTML() {
    var en = uiEn();
    /* 公式本身用 College Board 的写法不动；图注用“英文原名 + 中文”，
       中文界面里的标题/分组/说明再给中文，避免整页像另一个英文产品。 */
    var L = en ? {
      circle: 'Circle', rectangle: 'Rectangle', triangle: 'Triangle',
      right: 'Right triangle', prism: 'Rectangular prism', cylinder: 'Cylinder',
      sphere: 'Sphere', cone: 'Cone', pyramid: 'Pyramid',
      special: 'Special Right Triangles',
      f1: 'The number of degrees of arc in a circle is 360.',
      f2: 'The number of radians of arc in a circle is 2π.',
      f3: 'The sum of the measures in degrees of the angles of a triangle is 180.'
    } : {
      circle: 'Circle 圆', rectangle: 'Rectangle 矩形', triangle: 'Triangle 三角形',
      right: 'Right triangle 直角三角形', prism: 'Rectangular prism 长方体',
      cylinder: 'Cylinder 圆柱', sphere: 'Sphere 球', cone: 'Cone 圆锥',
      pyramid: 'Pyramid 棱锥', special: '<span class="bb-ref-en">Special Right Triangles </span>特殊直角三角形',
      f1: '圆一周的度数为 360。',
      f2: '圆一周的弧度数为 2π。',
      f3: '三角形内角和为 180°。'
    };
    return '<div class="bb-refsheet">' +
      '<div class="bb-ref-grid">' +
      formula(L.circle, 'A = πr<sup>2</sup>&nbsp;&nbsp;&nbsp;C = 2πr') +
      formula(L.rectangle, 'A = ℓw') +
      formula(L.triangle, 'A = ½bh') +
      formula(L.right, 'c<sup>2</sup> = a<sup>2</sup> + b<sup>2</sup>') +
      formula(L.prism, 'V = ℓwh') +
      formula(L.cylinder, 'V = πr<sup>2</sup>h') +
      formula(L.sphere, 'V = <sup>4</sup>⁄<sub>3</sub>πr<sup>3</sup>') +
      formula(L.cone, 'V = <sup>1</sup>⁄<sub>3</sub>πr<sup>2</sup>h') +
      formula(L.pyramid, 'V = <sup>1</sup>⁄<sub>3</sub>ℓwh') +
      '</div>' +
      '<h3 class="bb-ref-title">' + L.special + '</h3>' +
      '<div class="bb-ref-triangles"><div>' + TRI30 + '</div><div>' + TRI45 + '</div></div>' +
      '<div class="bb-ref-facts">' +
      '<p>' + L.f1 + '</p>' +
      '<p>' + L.f2 + '</p>' +
      '<p>' + L.f3 + '</p>' +
      '</div></div>';
  }

  /* ------------------------------------------------------------------
     Bluebook-style modal (Directions / Reference)
     ------------------------------------------------------------------ */
  var modal = null;
  var modalAnchor = null;
  /* 浮层触发器（Directions / Reference / Calculator / 题号盘 / 草稿板）都带
     aria-haspopup="dialog"，读屏据此报「按钮，弹出对话框」，但光有 haspopup
     不会告诉用户当前是开是关。打开/关闭时把同一面板的所有触发器一起同步，
     这样从「更多」或页脚题号钮任一入口打开题号盘，两处状态都一致。 */
  /* 浮层脚本是懒加载的：初始 HTML 里写 aria-controls="bbModalLayer"
     时目标还不存在，属于无效 IDREF。等 ensureModal/ensureCalculator/草稿层
     真正创建后，再由这里给触发按钮补上关联，再同步 aria-expanded。 */
  var CONTROL_IDS = {
    bbModalLayer: ['btnReference', 'btnDirections', 'btnIntroDirections'],
    bbCalcPanel: ['btnCalculator'],
    tdScratchLayer: ['btnScratch']
  };
  function syncExpanded(panelId, open) {
    if (!panelId) return;
    try {
      var ids = CONTROL_IDS[panelId] || [];
      for (var k = 0; k < ids.length; k++) {
        var trigger = document.getElementById(ids[k]);
        if (trigger && !trigger.getAttribute('aria-controls')) {
          trigger.setAttribute('aria-controls', panelId);
        }
      }
      var nodes = document.querySelectorAll('[aria-controls]');
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.getAttribute('aria-controls') !== panelId) continue;
        if (!n.hasAttribute('aria-haspopup')) continue;
        n.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    } catch (e) { }
  }
  function focusables(root) {
    try {
      return Array.prototype.slice.call(root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(function (el) {
        return !el.disabled && el.offsetParent !== null;
      });
    } catch (e) { return []; }
  }
  function ensureModal() {
    if (modal) return modal;
    var layer = document.createElement('div');
    layer.className = 'bb-modal-layer';
    layer.id = 'bbModalLayer';
    layer.hidden = true;
    layer.innerHTML = '<div class="bb-modal-backdrop" data-bb-close></div>' +
      '<section class="bb-modal" role="dialog" aria-modal="true" aria-labelledby="bbModalTitle">' +
      '<header class="bb-modal-head"><h2 id="bbModalTitle">Directions</h2>' +
      '<button type="button" class="bb-modal-close" data-bb-close aria-label="Close">Close</button></header>' +
      '<div class="bb-modal-body" id="bbModalBody" tabindex="0" role="region"></div></section>';
    document.body.appendChild(layer);
    layer.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-bb-close') || e.target.closest('[data-bb-close]')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (layer.hidden) return;
      if (e.key === 'Escape') { closeModal(); return; }
      if (e.key !== 'Tab') return;
      var list = focusables(layer);
      if (!list.length) { e.preventDefault(); return; }
      var first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    modal = layer;
    return layer;
  }
  function openModal(kind) {
    announce(kind);
    var layer = ensureModal(), body = layer.querySelector('#bbModalBody');
    var en = uiEn();
    var titleEl = layer.querySelector('#bbModalTitle');
    if (kind === 'ref') {
      /* 320px 下英文前缀会把标题挤成「公式参 / 考」两行；中文窄屏只留中文标题。 */
      titleEl.innerHTML = en ? 'Reference Sheet'
        : '<span class="bb-title-full">Reference Sheet · 公式参考</span><span class="bb-title-short">公式参考</span>';
    } else {
      titleEl.textContent = 'DIRECTIONS';
    }
    body.setAttribute('aria-label', kind === 'ref'
      ? (en ? 'Reference Sheet' : '公式参考')
      : (en ? 'Directions' : '考试说明'));
    body.innerHTML = kind === 'ref' ? referenceHTML() : directionsHTML();
    body.scrollTop = 0;
    try { modalAnchor = document.activeElement; } catch (e) { modalAnchor = null; }
    syncExpanded('bbModalLayer', true);
    layer.hidden = false;
    document.body.classList.add('bb-modal-open');
    var btn = layer.querySelector('.bb-modal-close');
    if (btn) {
      btn.textContent = en ? 'Close' : '关闭';
      btn.setAttribute('aria-label', en ? 'Close' : '关闭');
      btn.focus();
    }
  }
  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove('bb-modal-open');
    if (modalAnchor && typeof modalAnchor.focus === 'function') {
      try { modalAnchor.focus(); } catch (e) { }
    }
    syncExpanded('bbModalLayer', false);
    modalAnchor = null;
  }

  /* ------------------------------------------------------------------
     Embedded Desmos — the College Board testing build, floating panel.
     Only mounted for the caller that opts in (mock exam).
     ------------------------------------------------------------------ */
  var DESMOS = {
    graphing: 'https://www.desmos.com/testing/collegeboard/graphing?lang=en',
    scientific: 'https://www.desmos.com/testing/collegeboard/scientific?lang=en'
  };
  var calcPanel = null;
  var calcAnchor = null;
  /* 离线备用计算器：不是 College Board 官方 Desmos，只在练习/抽查断网时兜底。
     四则运算用状态机算，不碰 eval，CSP 不需要放宽。 */
  function localPadHTML(en) {
    var keys = [
      { k: 'C', t: 'C', c: 'fn', a: en ? 'Clear' : '清空' },
      { k: 'sign', t: '±', c: 'fn', a: en ? 'Change sign' : '正负号' },
      { k: 'back', t: '⌫', c: 'fn', a: en ? 'Backspace' : '退格' },
      { k: '/', t: '÷', c: 'op', a: en ? 'Divide' : '除以' },
      { k: '7', t: '7' }, { k: '8', t: '8' }, { k: '9', t: '9' },
      { k: '*', t: '×', c: 'op', a: en ? 'Multiply' : '乘以' },
      { k: '4', t: '4' }, { k: '5', t: '5' }, { k: '6', t: '6' },
      { k: '-', t: '−', c: 'op', a: en ? 'Subtract' : '减去' },
      { k: '1', t: '1' }, { k: '2', t: '2' }, { k: '3', t: '3' },
      { k: '+', t: '+', c: 'op', a: en ? 'Add' : '加上' },
      { k: '0', t: '0', c: 'wide' }, { k: '.', t: '.', a: en ? 'Decimal point' : '小数点' },
      { k: '=', t: '=', c: 'eq', a: en ? 'Equals' : '等于' }
    ];
    return '<div class="bb-calc-local" id="bbCalcLocal" tabindex="-1" hidden>' +
      '<div class="bb-calc-local-head"><strong>' + (en ? 'Backup calculator' : '备用计算器') + '</strong>' +
      '<span>' + (en ? 'not official Desmos' : '非官方 Desmos') + '</span>' +
      '<button type="button" class="bb-calc-local-retry" id="bbCalcLocalRetry">' + (en ? 'Try Desmos' : '重试加载 Desmos') + '</button></div>' +
      '<div class="bb-calc-local-expr" id="bbCalcLocalExpr"></div>' +
      '<output class="bb-calc-local-out" id="bbCalcLocalOut" aria-live="polite">0</output>' +
      '<div class="bb-calc-local-pad" role="group" aria-label="' + (en ? 'Backup calculator keys' : '备用计算器按键') + '">' +
      keys.map(function (x) {
        return '<button type="button" data-ck="' + x.k + '" class="' + (x.c || '') + '"' +
          (x.a ? ' aria-label="' + x.a + '"' : '') + '>' + x.t + '</button>';
      }).join('') +
      '</div></div>';
  }
  function ensureCalculator() {
    if (calcPanel) return calcPanel;
    var p = document.createElement('section');
    p.className = 'bb-calc-panel';
    p.id = 'bbCalcPanel';
    p.dataset.mode = 'graphing';
    p.hidden = true;
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-modal', 'true');
    var calcEn = false;
    try { calcEn = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); } catch (e) {}
    p.setAttribute('aria-label', calcEn ? 'Calculator' : '计算器');
    p.innerHTML = '<header class="bb-calc-head">' +
      '<div class="bb-calc-tabs"><button type="button" data-calc="graphing" class="on" aria-pressed="true">' + (calcEn ? 'Graphing' : '绘图') + '</button>' +
      '<button type="button" data-calc="scientific" aria-pressed="false">' + (calcEn ? 'Scientific' : '科学') + '</button></div>' +
      '<button type="button" class="bb-calc-collapse" data-calc-collapse aria-expanded="false" aria-label="' + (calcEn ? 'Expand calculator' : '展开计算器') + '">' + (calcEn ? 'Expand' : '展开') + '</button>' +
      '<button type="button" class="bb-calc-close" data-calc-close aria-label="' + (calcEn ? 'Close calculator' : '关闭计算器') + '">' + (calcEn ? 'Close' : '关闭') + '</button></header>' +
      '<div class="bb-calc-body" id="bbCalcBody"><iframe id="bbDesmosFrame" title="' + (calcEn ? 'Desmos Calculator' : 'Desmos 计算器') + '" allowfullscreen referrerpolicy="no-referrer"></iframe>' +
      '<div class="bb-calc-loading" id="bbCalcLoading" role="status" aria-live="polite">' +
      '<span class="bb-calc-spinner" aria-hidden="true"></span>' +
      '<span class="bb-calc-loading-text" id="bbCalcLoadingText">' + (calcEn ? 'Loading calculator…' : '正在加载计算器…') + '</span>' +
      '<button type="button" class="bb-calc-retry" id="bbCalcRetry" hidden>' + (calcEn ? 'Retry' : '重试') + '</button>' +
      '<button type="button" class="bb-calc-retry" id="bbCalcFallback" hidden>' + (calcEn ? 'Use backup calculator' : '用备用计算器') + '</button>' +
      '</div>' + localPadHTML(calcEn) + '</div>' +
      '<div class="bb-calc-grip" aria-hidden="true"></div>';
    document.body.appendChild(p);
    document.addEventListener('keydown', function (e) {
      if (p.hidden) return;
      if (e.key === 'Escape') { closeCalculator(); return; }
      if (e.key !== 'Tab') return;
      var list = focusables(p);
      if (!list.length) return;
      var first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    var frame = p.querySelector('#bbDesmosFrame');
    var loading = p.querySelector('#bbCalcLoading');
    var loadingText = p.querySelector('#bbCalcLoadingText');
    var retry = p.querySelector('#bbCalcRetry');
    var local = p.querySelector('#bbCalcLocal');
    var localOut = p.querySelector('#bbCalcLocalOut');
    var localExpr = p.querySelector('#bbCalcLocalExpr');
    var lc = { cur: '0', acc: null, op: null, fresh: true, expr: '' };
    var calcTimer = 0;
    function lcSym(op) { return op === '*' ? '×' : op === '/' ? '÷' : op === '-' ? '−' : '+'; }
    function lcFmt(n) {
      if (!isFinite(n)) return 'Error';
      var x = Math.round(n * 1e10) / 1e10;
      if (Object.is(x, -0)) x = 0;
      var t = String(x);
      if (t.length > 14) t = String(Number(n.toPrecision(12)));
      return t;
    }
    function lcRender() {
      if (localOut) localOut.textContent = lc.cur;
      if (localExpr) localExpr.textContent = lc.expr || '';
    }
    function lcReset() { lc = { cur: '0', acc: null, op: null, fresh: true, expr: '' }; lcRender(); }
    function lcCalc(a, b, op) {
      var x = Number(a), y = Number(b);
      if (!isFinite(x) || !isFinite(y)) return NaN;
      return op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : y;
    }
    function lcDigit(d) {
      if (lc.cur === 'Error' || lc.fresh) { lc.cur = d === '.' ? '0.' : d; lc.fresh = false; }
      else if (d === '.') { if (lc.cur.indexOf('.') < 0) lc.cur += '.'; }
      else if (lc.cur.replace(/[^0-9]/g, '').length < 12) lc.cur += d;
      lc.expr = ''; lcRender();
    }
    function lcOp(op) {
      if (lc.cur === 'Error') return;
      if (lc.op && !lc.fresh) lc.cur = lcFmt(lcCalc(lc.acc, lc.cur, lc.op));
      lc.acc = lc.cur; lc.op = op; lc.fresh = true;
      lc.expr = lc.acc + ' ' + lcSym(op) + ' '; lcRender();
    }
    function lcEquals() {
      if (!lc.op) return;
      var a = lc.acc, b = lc.cur, op = lc.op;
      lc.expr = a + ' ' + lcSym(op) + ' ' + b + ' =';
      lc.cur = lcFmt(lcCalc(a, b, op));
      lc.acc = null; lc.op = null; lc.fresh = true; lcRender();
    }
    function lcPress(k) {
      if (/^[0-9.]$/.test(k)) { lcDigit(k); return; }
      if (k === 'C') { lcReset(); return; }
      if (k === 'back') {
        if (lc.cur === 'Error' || lc.fresh) return;
        lc.cur = lc.cur.slice(0, -1) || '0';
        if (lc.cur === '-') lc.cur = '0';
        lc.expr = ''; lcRender(); return;
      }
      /* 只翻符号，不算「新的一次输入」：5 ± 3 应该接着变 -53，而不是被 3 顶掉。
         刚出结果时 lc.fresh 本来就是 true，符号键不需要碰它。 */
      if (k === 'sign') { lc.cur = lcFmt(-Number(lc.cur)); lcRender(); return; }
      if (k === '=') { lcEquals(); return; }
      if (k === '+' || k === '-' || k === '*' || k === '/') lcOp(k);
    }
    /* 备用计算器只有 19 个按钮：桌面用户想算 123×4 得连点，或者 Tab 十几下。
       面板里直接敲数字和运算符就能算，跟系统计算器一致。焦点在某个按键上时
       Enter/空格 交给按钮自己，避免一次回车算两遍。 */
    p.addEventListener('keydown', function (e) {
      if (local.hidden) return;
      var t = e.target;
      if (t && t.tagName && /^(INPUT|TEXTAREA)$/.test(t.tagName)) return;
      var onButton = !!(t && t.closest && t.closest('button'));
      if (onButton && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) return;
      var k = '';
      if (/^[0-9]$/.test(e.key)) k = e.key;
      else if (e.key === '.' || e.key === ',') k = '.';
      else if (e.key === '+') k = '+';
      else if (e.key === '-' || e.key === '\u2212') k = '-';
      else if (e.key === '*' || e.key === '\u00d7') k = '*';
      else if (e.key === '/' || e.key === '\u00f7') k = '/';
      else if (e.key === '=' || e.key === 'Enter') k = '=';
      else if (e.key === 'Backspace') k = 'back';
      else if (e.key === 'Delete') k = 'C';
      else if (e.key === 'n' || e.key === 'N') k = 'sign';
      if (!k) return;
      e.preventDefault();
      lcPress(k);
    });
    p.querySelector('.bb-calc-local-pad').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ck]');
      if (!b) return;
      lcPress(b.dataset.ck);
      /* 鼠标点完把焦点还给容器：否则焦点停在这个按键上，接着敲键盘时回车会再按一次它 */
      if (e.detail > 0) { try { local.focus(); } catch (err) { } }
    });
    /* 离线判定不能只看 navigator.onLine：Wi-Fi 连着但没外网时它仍是 true，
       上一版就因此把本地计算器永远挡在门外，只剩一块空白 iframe。
       探活必须绕过 Service Worker：sw.js 只拦截 GET，所以用 HEAD。
       收到任何 HTTP 响应（200/304/404/405 都算）说明网络通；网络错误或超时才算离线。
       不能用 GET version.json —— 离线时 SW 会把缓存的旧版本当 200 回给你。 */
    function probeOnline(timeoutMs, cb) {
      if (navigator.onLine === false) { try { cb(false); } catch (e) { } return; }
      var done = false, ctl = null, timer = 0;
      function finish(v) { if (done) return; done = true; clearTimeout(timer); try { cb(!!v); } catch (e) { } }
      timer = setTimeout(function () { try { ctl && ctl.abort(); } catch (e) { } finish(false); }, timeoutMs);
      try { if (typeof AbortController !== 'undefined') ctl = new AbortController(); } catch (e) { ctl = null; }
      var opts = { method: 'HEAD', cache: 'no-store' };
      if (ctl) opts.signal = ctl.signal;
      try {
        fetch('version.json', opts).then(function (r) { finish(!!r && r.status > 0); })
          .catch(function () { finish(false); });
      } catch (e) { finish(false); }
    }
    /* 打开/切换计算器都走这里：先探活，离线直接给本地四则兜底（模考除外）。
       只有探活通过的那次加载才允许把 iframe 标成 ready。 */
    /* 已经确认这个网络加载不了 Desmos（失败态出现过）后，别让用户每开一次计算器
       都重新失败一次、再点一次「用备用计算器」。只有他主动点重试才重新连。 */
    var desmosDown = false;
    function loadDesmos(active, force, manualRetry) {
      if (manualRetry) desmosDown = false;
      if (desmosDown && localAllowed()) { showLocalCalc(); return; }
      if (!force && frame.dataset.ready === '1' && frame.src && frame.src !== 'about:blank') {
        hideLocalCalc(); hideCalcLoading(); return;
      }
      hideLocalCalc();
      frame.dataset.ready = '';
      frame.dataset.pending = '';
      showCalcLoading();
      probeOnline(4000, function (ok) {
        if (!ok) { frame.src = 'about:blank'; showCalcOffline(); return; }
        frame.dataset.pending = '1';
        navStartAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        frame.src = DESMOS[active] + (DESMOS[active].indexOf('?') >= 0 ? '&' : '?') + '_r=' + Date.now();
      });
    }
    p._loadDesmos = loadDesmos;
    var fallbackBtn = p.querySelector('#bbCalcFallback');
    if (fallbackBtn) fallbackBtn.addEventListener('click', function () {
      if (!localAllowed()) return;
      frame.dataset.ready = '';
      showLocalCalc();
    });
    var localRetry = p.querySelector('#bbCalcLocalRetry');
    if (localRetry) localRetry.addEventListener('click', function () {
      var active = p.querySelector('[data-calc].on').dataset.calc;
      loadDesmos(active, true, true);
    });
    function localAllowed() { return !(document.body && document.body.classList.contains('is-mock')); }
    function showLocalCalc() {
      clearTimeout(calcTimer);
      frame.hidden = true;
      frame.src = 'about:blank';
      frame.dataset.ready = '';
      loading.hidden = true;
      local.hidden = false;
      lcReset();
      /* 面板打开时焦点原本落在「关闭」上，桌面用户敲完算式按回车会直接关掉计算器。
         把焦点交给容器本身：回车走键盘计算（=），Tab 再进按键。 */
      try { local.focus(); } catch (e) { }
    }
    function hideLocalCalc() {
      if (!local) return;
      local.hidden = true;
      frame.hidden = false;
    }
    /* Desmos 域名被墙 / 代理拦掉时，探活（HEAD 同源）会通过，iframe 里却是浏览器错误页。
       跨域 iframe 读不到内容，能拿到的判据只有「load 来得太快」：错误页通常在上百毫秒内
       直接 fire load，真 Desmos 要拉完整套应用，没有这么快的。据此给出明确失败态，
       练习/抽查可一键切到备用计算器，不再是一块永远空白的面板。 */
    var navStartAt = 0;
    var FAST_LOAD_MS = 400;
    function showCalcFailed() {
      desmosDown = true;
      clearTimeout(calcTimer);
      frame.hidden = false;
      local.hidden = true;
      loading.hidden = false;
      loading.classList.add('is-error');
      loading.querySelector('.bb-calc-spinner').hidden = true;
      loadingText.textContent = calcEn
        ? 'Desmos didn\'t load — the network or a proxy may be blocking desmos.com.'
        : 'Desmos 没能加载出来 —— 可能被网络或代理拦住了。';
      retry.hidden = false;
      retry.textContent = calcEn ? 'Retry' : '重试';
      if (fallbackBtn) {
        fallbackBtn.hidden = !localAllowed();
        fallbackBtn.textContent = calcEn ? 'Use backup calculator' : '用备用计算器';
      }
      var closeBtn = p.querySelector('[data-calc-close]');
      if (closeBtn) { try { closeBtn.focus(); } catch (e) { } }
    }
    function showCalcLoading() {
      hideLocalCalc();
      clearTimeout(calcTimer);
      loading.hidden = false;
      loading.classList.remove('is-error');
      loading.querySelector('.bb-calc-spinner').hidden = false;
      retry.hidden = true;
      retry.textContent = calcEn ? 'Retry' : '重试';
      if (fallbackBtn) fallbackBtn.hidden = true;
      loadingText.textContent = calcEn ? 'Loading calculator…' : '正在加载计算器…';
      calcTimer = setTimeout(function () {
        if (frame.dataset.ready === '1') return;
        /* 12 秒还没 load（DNS 卡住/连接挂起）也走同一个失败态，别让转圈圈一直转。 */
        showCalcFailed();
      }, 12000);
    }
    function hideCalcLoading() {
      clearTimeout(calcTimer);
      loading.hidden = true;
    }
    /* Desmos 是第三方在线页面，断网时不可能凭空可用。以前只会转圈 12 秒，
       用户以为按钮坏了；现在立刻说清「要联网」并保留重试，草稿板不受影响。 */
    function showCalcOffline() {
      if (localAllowed()) { showLocalCalc(); return; }
      clearTimeout(calcTimer);
      loading.hidden = false;
      loading.classList.add('is-error');
      loading.querySelector('.bb-calc-spinner').hidden = true;
      loadingText.textContent = calcEn
        ? 'The calculator needs the internet to load Desmos. The scratch pad still works offline.'
        : '计算器需要联网加载 Desmos；离线时草稿仍可正常使用。';
      retry.hidden = false;
      retry.textContent = calcEn ? 'Retry when online' : '联网后重试';
    }
    p._hideLocalCalc = hideLocalCalc;
    p._showCalcOffline = showCalcOffline;
    /* 官方两档：Compact（默认紧凑）↔ Expand（约五分之三屏宽）。切档时清掉
       自由缩放留下的内联宽高，让预设几何接管；手柄拖过的尺寸记 manual。 */
    function setCalcExpanded(on) {
      p.dataset.expanded = on ? '1' : '0';
      p.dataset.manual = '';
      p.style.width = '';
      p.style.height = '';
      var btn = p.querySelector('[data-calc-collapse]');
      if (btn) {
        btn.setAttribute('aria-expanded', on ? 'true' : 'false');
        btn.setAttribute('aria-label', on
          ? (calcEn ? 'Collapse calculator' : '收起计算器')
          : (calcEn ? 'Expand calculator' : '展开计算器'));
        btn.textContent = on ? (calcEn ? 'Collapse' : '收起') : (calcEn ? 'Expand' : '展开');
      }
      syncCalcWidth();
    }
    p._setCalcExpanded = setCalcExpanded;
    frame.addEventListener('load', function () {
      if (!frame.src || frame.src === 'about:blank') return;
      /* 断网时 iframe 的错误页也会触发 load：只有探活通过、由我们主动发起的
         那次加载才算法成功，否则空白面板会被标成 ready、提示也永久藏掉。 */
      if (frame.dataset.pending !== '1') return;
      frame.dataset.pending = '';
      var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (navStartAt && now - navStartAt < FAST_LOAD_MS) { showCalcFailed(); return; }
      frame.dataset.ready = '1';
      hideCalcLoading();
    });
    retry.addEventListener('click', function () {
      var active = p.querySelector('[data-calc].on').dataset.calc;
      loadDesmos(active, true, true);
    });
    p._showCalcLoading = showCalcLoading;
    p.querySelector('[data-calc-close]').addEventListener('click', function () {
      closeCalculator();
    });
    p.querySelector('[data-calc-collapse]').addEventListener('click', function () {
      setCalcExpanded(p.dataset.expanded !== '1');
    });
    p.querySelectorAll('[data-calc]').forEach(function (b) {
      b.addEventListener('click', function () {
        p.querySelectorAll('[data-calc]').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        p.dataset.mode = b.dataset.calc;
        syncCalcWidth();
        loadDesmos(b.dataset.calc, true);
      });
    });
    /* Bluebook 允许把计算器拖到屏幕任意位置、拖右下角改大小。
       触屏上的两个坑：①setPointerCapture 在 Safari / 部分触屏驱动上会失败，
       一旦失败 pointermove 就派发到别的元素，拖拽当场死掉；②触摸被浏览器
       当成滚动/长按时会发 pointercancel，没有收尾的话 drag 状态永远留着，
       下一次移动就把面板甩到屏幕外。
       所以 move/up 一律挂 document，capture 只当加速不当依赖，cancel 一定收尾。 */
    var head = p.querySelector('.bb-calc-head');
    var grip = p.querySelector('.bb-calc-grip');
    var drag = null;      // { dx, dy, id }
    var resize = null;    // { startW, startH, sx, sy, id }
    function activePoint(e) {
      if (!e) return false;
      if (!drag && !resize) return false;
      var id = drag ? drag.id : resize.id;
      return id == null || e.pointerId == null || e.pointerId === id;
    }
    function applyDrag(e) {
      if (!drag || !activePoint(e)) return;
      p.style.left = Math.max(0, Math.min(window.innerWidth - 120, e.clientX - drag.dx)) + 'px';
      p.style.top = Math.max(0, Math.min(window.innerHeight - 60, e.clientY - drag.dy)) + 'px';
      p.style.right = 'auto';
    }
    function applyResize(e) {
      if (!resize || !activePoint(e)) return;
      var w = Math.max(280, Math.min(window.innerWidth - 8, resize.startW + e.clientX - resize.sx));
      var h = Math.max(220, Math.min(window.innerHeight - 8, resize.startH + e.clientY - resize.sy));
      p.dataset.manual = '1';
      p.style.width = w + 'px';
      p.style.height = h + 'px';
      syncCalcWidth();
    }
    function endPointer() {
      drag = null; resize = null;
      /* 拖完立刻把 Desmos 的触摸还回去，否则计算器整块点不动。 */
      var f = p.querySelector('iframe');
      if (f) f.style.pointerEvents = '';
    }
    /* 拖拽时把 iframe 的指针事件关掉：iframe 是独立文档，指针滑进去之后
       pointermove/pointerup 都在 iframe 内部，父页面永远收不到——capture 一旦失败，
       拖到一半就断在 iframe 边界上。关掉 iframe 的 pointer-events，事件就留在父文档。 */
    function shieldFrame() {
      var f = p.querySelector('iframe');
      if (f) f.style.pointerEvents = 'none';
    }
    /* 触摸序列被系统接管时指针就不再属于我们了：此时不能只等 pointerup。 */
    document.addEventListener('pointermove', function (e) {
      if (!activePoint(e)) return;
      applyDrag(e);
      applyResize(e);
    }, { passive: false });
    document.addEventListener('pointerup', endPointer);
    document.addEventListener('pointercancel', endPointer);
    window.addEventListener('blur', endPointer);

    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      if (e.button != null && e.button !== 0 && e.pointerType !== 'touch') return;
      var r = p.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
      resize = null;
      shieldFrame();
      /* 触摸必须挡掉默认行为：否则长按弹菜单、或先被判定成滚动直接发 pointercancel。 */
      if (e.pointerType === 'touch' && e.cancelable) { try { e.preventDefault(); } catch (err) { } }
      try { head.setPointerCapture(e.pointerId); } catch (err) { /* 失败也能靠 document 监听继续拖 */ }
    });
    grip.addEventListener('pointerdown', function (e) {
      if (e.cancelable) { try { e.preventDefault(); } catch (err) { } }
      e.stopPropagation();
      var r = p.getBoundingClientRect();
      resize = { startW: r.width, startH: r.height, sx: e.clientX, sy: e.clientY, id: e.pointerId };
      drag = null;
      shieldFrame();
      try { grip.setPointerCapture(e.pointerId); } catch (err) { }
    });
    // Bluebook 允许拖拽右下角手柄调整计算器窗口大小。
    window.addEventListener('resize', syncCalcWidth);
    if (typeof ResizeObserver !== 'undefined') { new ResizeObserver(syncCalcWidth).observe(p); }
    calcPanel = p;
    return p;
  }
  function syncCalcWidth() {
    if (!calcPanel) return;
    try {
      document.body.style.setProperty('--bb-calc-width', Math.round(calcPanel.getBoundingClientRect().width) + 'px');
    } catch (e) { }
  }
  function closeCalculator() {
    var p = calcPanel;
    if (!p) return;
    p.hidden = true;
    syncExpanded('bbCalcPanel', false);
    document.body.classList.remove('bb-calc-open');
    try { document.body.style.removeProperty('--bb-calc-width'); } catch (e) { }
    if (calcAnchor && typeof calcAnchor.focus === 'function') {
      try { calcAnchor.focus(); } catch (e) { }
    }
    calcAnchor = null;
  }
  function openCalculator() {
    var p = ensureCalculator();
    /* 工具栏按钮再次点击即关闭（切换），避免打开后只能找看不见的 Close。 */
    if (!p.hidden) { closeCalculator(); return; }
    try { calcAnchor = document.activeElement; } catch (e) { calcAnchor = null; }
    announce('calc');
    p.hidden = false;
    p._setCalcExpanded(false);
    syncExpanded('bbCalcPanel', true);
    document.body.classList.add('bb-calc-open');
    syncCalcWidth();
    var active = p.querySelector('[data-calc].on').dataset.calc;
    p.dataset.mode = active;
    if (p._loadDesmos) p._loadDesmos(active, false);
    var closeBtn = p.querySelector('[data-calc-close]');
    if (closeBtn) { try { closeBtn.focus(); } catch (e) { } }
  }

  /* Bind the official toolbar buttons. `allowCalculator` is strictly per mode. */
  function bindTools(cfg) {
    var ref = document.getElementById(cfg.reference || 'btnReference');
    var dir = document.getElementById(cfg.directions || 'btnDirections');
    var calc = document.getElementById(cfg.calculator || 'btnCalculator');
    if (ref) ref.addEventListener('click', function () { openModal('ref'); });
    if (dir) dir.addEventListener('click', function () { openModal('dir'); });
    if (calc) {
      if (cfg.allowCalculator) calc.addEventListener('click', openCalculator);
      else calc.hidden = true;
    }
  }

  /* ---------- 单一浮层（只允许留一层） ----------
     题号盘 / 草稿 / 公式参考 / 计算器 / 意见箱曾经可以同时开着，
     小屏上就是几层卡片压在一起。现在打开任意一层前先广播一次，
     其余层收到不同 id 就自行关闭——任何时刻最多一层浮层。 */
  /* 2026-12-05：这里原来和设置/意见箱/图片导入用了两套不同的事件名，
     两套事件互相听不见，计算器和意见箱能同时叠在屏幕上。
     统一成一个事件名，任何一层打开都先把其余层关掉。 */
  var LAYER_EVT = 'td:one-layer';
  function announce(id) {
    /* 统一挂在 window 上：设置/意见箱/图片导入的监听都在 window，且
       document.dispatchEvent 默认不冒泡，挂在 document 上它们永远收不到。 */
    try { window.dispatchEvent(new CustomEvent(LAYER_EVT, { detail: { id: id } })); } catch (e) { }
  }
  function layerId(e) {
    var d = e && e.detail;
    return d && typeof d === 'object' ? d.id : d;
  }
  function onOther(id, closeSelf) {
    window.addEventListener(LAYER_EVT, function (e) {
      var other = layerId(e);
      if (!other || other === id) return;
      try { closeSelf(); } catch (err) { }
    });
  }

  window.TD_UI = {
    esc: esc,
    directionsHTML: directionsHTML,
    referenceHTML: referenceHTML,
    openModal: openModal,
    closeModal: closeModal,
    openCalculator: openCalculator,
    announce: announce,
    onOther: onOther,
    syncExpanded: syncExpanded,
    bindTools: bindTools
  };

  onOther('ref', closeModal);
  onOther('dir', closeModal);
  onOther('calc', closeCalculator);
  /* 反方向也要关：浮层先开着公式/说明时，再打开题号盘、草稿、
     意见箱、账号、图片导入或错题讲解，旧实现只有它们来关别人，
     自己却不听事件，结果两层一起留在屏幕上。 */
  onOther('nav', closeModal);
  onOther('scratch', closeModal);
  onOther('fb', closeModal);
  onOther('account', closeModal);
  onOther('imgimport', closeModal);
  onOther('manual', closeModal);
})();
