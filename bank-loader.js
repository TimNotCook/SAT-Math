/* 题库按单元分片加载（首屏只拉需要的题）。
 *
 * 为什么要分：data/questions.js 整册 1307 题、gzip 后 111KB，是首屏最大的一笔。
 * 而「单元抽查 / 练习」一次只用得到一个单元的题，模考也固定在所选单元。
 * 拆开后 exam.html?mode=quiz&unit=3 只需拉 u3（gzip ~34KB）+ 其它单元的统计壳
 * （每份 4-6KB），首屏题库体积砍掉一半以上。
 *
 * 为什么用 document.write：后面所有脚本都是 defer，执行时必须能同步读到
 * window.TD_BANK。document.write 注入的 <script src> 由解析器按顺序执行，
 * 后面的 defer 脚本一定排在它们之后，页面代码一行都不用改。
 *
 * 注意：document.write 写进去的外部脚本不会在「write 返回时」就执行完，
 * 所以要读 meta 里的 units 数量，不能在本文件里读。单元总数在这里写死
 * （UNITS_TOTAL），改题库单元数时同步改这一行和 data/questions.js。
 *
 * 分片由 tools/build_site.py 在构建期从 data/questions.js 生成到 data/bank/：
 *   meta.js    —— units 元信息 + 空 questions
 *   u1..u4.js  —— 各单元完整题（含题干），加载成功会往 __TD_BANK_FULL 记账
 *
 * 练习页的「选板块」首屏只需要目录：此时四份 c 目录壳就够，不拉 u/t。
 * 点进具体板块后 URL 带 unit/sec，才按单元拉完整题；错题页靠 app-core 写的
 * 原生单元索引只拉有错题的单元，记录页按成绩明细只拉涉及的单元，缺的由
 * history-page.js 在运行时补片。
 * bank-fallback.js 排在最后：哪个必需单元的完整题没到货（例如直接打开仓库里的
 * HTML、data/bank/ 根本不存在），它就补一份整册，绝不让页面读到空题库。
 */
(function () {
  var UNITS_TOTAL = 4;
  var q = location.search || '';
  var mode = (/[?&]mode=([^&]*)/.exec(q) || [])[1] || '';
  /* 2026-12-06：旧深链只带 sec=1.1、不带 unit（早期从收藏夹/分享链接进来），
     以前会把 u1..u4/t1..t4/f1..f4 全拉一遍；单题页实际只用当前单元。
     sec 的首段就是单元号（1.1 / 4.5.T24 都成立）；L1 等旧编号解析失败则仍回全册。 */
  var secRaw = (/[?&](?:sec|section)=([^&]*)/.exec(q) || [])[1] || '';
  var secUnit = 0;
  try {
    var sm = /^(\d+)(?:\.|$)/.exec(decodeURIComponent(secRaw.replace(/\+/g, ' ')));
    if (sm) secUnit = parseInt(sm[1], 10) || 0;
  } catch (eSec) { }
  var unitParam = parseInt((/[?&]unit=(\d+)/.exec(q) || [])[1], 10) || 0;
  /* sec 比 unit 更具体：?unit=1&sec=3.3 这种旧收藏/手改链接里，按 unit 取片会
     拉错册子，题面全变「题干文字暂缺」。有 sec 就以它为准，unit 只作兜底。 */
  var unit = secUnit || unitParam;
  /* 抽查裸链不写 unit 时 exam.js 固定落到 U1；这里也按 U1 取片，别把四册全拉。 */
  if (!unit && mode === 'quiz') unit = 1;
  /* 练习页的板块目录只需要统计壳：没有 unit/sec/i/mode 时是纯选板块首屏。 */
  var page = (location.pathname || '').split('/').pop();
  var focused = !!unit || /[?&](sec|section|i|mode)=/.test(q);
  /* 直接做题（URL 带 sec）只渲染当前板块：其它单元的 c 目录壳
     （合计 ~59KB）在答题页没有任何读者；退出/看成绩都重新导航到
     board=unit，由新页面再拉目录。省掉这 3 个请求，首题更快。
     注意只对 drill.html 生效：错题/记录/模考各有自己的最小集。 */
  var questionOnly = page === 'drill.html' && !!secRaw && !/[?&](board|topic|special)=/.test(q);
  /* 存档校验（progress-save）要知道当前 CATALOG 是不是全量。答题深链只带
     当前单元的 c 壳，别的板块不在内存里并不等于「存档指向的板块已不存在」；
     旧实现把这种情况判成坏档，开机自修还会把别的单元作答当垃圾丢掉。 */
  /* 默认按“目录不全”处理：只有确认全册/全目录都下发的分支才翻成 true。
     存档校验据此避免把尚未加载的板块误判为已下线。 */
  try { window.__TD_CATALOG_FULL = false; } catch (eFlag) { }
  var listOnly = page === 'drill.html' && !focused;
  /* 模考开场页只画规则和按钮，题目在点「开始模考」后才需要。先把这 1.5MB
     题库留到真正开考时再下，首屏只拿 6KB 的 meta。带 resume=1 的深链例外：
     它要直接恢复答题/成绩，必须同步拿全册。 */
  var examSaved = false;
  try {
    for (var sk = 0; sk < localStorage.length; sk++) {
      var key = localStorage.key(sk) || '';
      if (key === 'tdsat_exam_suite_live_v1' || /^tdsat_exam_suite_session_v1(?:@|$)/.test(key)) { examSaved = true; break; }
    }
  } catch (eSaved) { }
  var examIntro = page === 'exam.html' && (!mode || mode === 'mock' || mode === 'official')
    && !examSaved && !/[?&]resume=1(?:&|$)/.test(q);
  /* 模考（mock / official）用全册抽题；没有单元线索的其它页面也要全册。 */
  var all = !unit || mode === 'mock' || mode === 'official';
  var self = document.currentScript;
  var v = (/[?&]v=([0-9a-zA-Z_]+)/.exec((self && self.src) || '') || [])[1] || '';

  function w(src) {
    /* document.write 的 scripts 会按顺序抓取；再插一条同 URL 的 preload
       只会多一个 DOM 节点和一条资源条目，不会让请求更早。 */
    document.write('<scr' + 'ipt src="' + src + '?v=' + v + '"><\/scr' + 'ipt>');
  }

  /* 记录页的成绩明细就在 localStorage，解析阶段能同步读到。只认明确属于
     1–4 单元的明细；老记录没有 unit 字段、或出现无法归类的题号时退回全册，
     宁可多下一份，也不能让记录页的题干空着。 */
  function historyPlan() {
    var units = [], all = false;
    try {
      var raw = localStorage.getItem('tdsat_exam_suite_results_v1');
      if (!raw) return { units: units, all: false };
      var rows = JSON.parse(raw);
      if (!Array.isArray(rows)) return { units: units, all: true };
      var seen = {};
      for (var j = 0; j < rows.length; j++) {
        var rec = rows[j];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return { units: units, all: true };
        if (String(rec.mode || '').toLowerCase() === 'jiangyi') continue;
        var detail = rec.detail;
        if (!Array.isArray(detail) || !detail.length) return { units: units, all: true };
        for (var k = 0; k < detail.length; k++) {
          var d = detail[k];
          if (!d || typeof d !== 'object') return { units: units, all: true };
          var u = parseInt(d.unit, 10);
          if (!(u >= 1 && u <= UNITS_TOTAL)) return { units: units, all: true };
          if (!seen[u]) { seen[u] = 1; units.push(u); }
        }
      }
    } catch (e) { return { units: [], all: true }; }
    return { units: units, all: all };
  }

  /* 模考开考时才拉全册；重复点击返回同一个 Promise，避免下两遍。
     单文件 12 秒超时：弱网卡死时给明确失败，而不是让按钮永远转。 */
  function loadFullBank() {
    if (window.__TD_FULL_BANK_PROMISE) return window.__TD_FULL_BANK_PROMISE;
    var files = [], hasBank = window.__TD_BANK_FULL || [], hasText = window.__TD_TEXT_UNITS || [], hasFig = window.__TD_FIG_UNITS || [];
    for (var n = 1; n <= UNITS_TOTAL; n++) {
      if (hasBank.indexOf(n) < 0) files.push('data/bank/u' + n + '.js');
      if (hasText.indexOf(n) < 0) files.push('data/bank/t' + n + '.js');
      if (hasFig.indexOf(n) < 0) files.push('data/bank/f' + n + '.js');
    }
    function one(src) {
      return new Promise(function (resolve, reject) {
        var el = document.createElement('script');
        var done = false;
        var timer = setTimeout(function () {
          if (done) return; done = true;
          try { el.remove(); } catch (e) {}
          reject(new Error('题库分片加载超时：' + src));
        }, 12000);
        el.src = src + '?v=' + v;
        el.async = false;
        el.onload = function () { if (done) return; done = true; clearTimeout(timer); resolve(true); };
        el.onerror = function () { if (done) return; done = true; clearTimeout(timer); reject(new Error('题库分片加载失败：' + src)); };
        (document.head || document.documentElement).appendChild(el);
      });
    }
    var p = files.length ? Promise.all(files.map(one)) : Promise.resolve(true);
    p = p.then(function () {
      var arr = window.TD_BANK && window.TD_BANK.questions;
      if (!arr || !arr.length) throw new Error('题库为空');
      /* 超时重试可能让同一个 id 进来两次；原地去重，保持 exam.js 手里的数组引用。 */
      var seen = {};
      for (var k = arr.length - 1; k >= 0; k--) {
        var id = arr[k] && arr[k].id;
        if (id && seen[id]) arr.splice(k, 1); else if (id) seen[id] = 1;
      }
      return true;
    });
    window.__TD_FULL_BANK_PROMISE = p.catch(function (err) {
      window.__TD_FULL_BANK_PROMISE = null; /* 失败后可重试 */
      throw err;
    });
    return window.__TD_FULL_BANK_PROMISE;
  }
  window.TD_LOAD_FULL_BANK = loadFullBank;

  /* 错题页没有同步 hint、但主状态还在 localStorage 时，直接从 answers/wrongLog
     的题号推断错题单元。题号无法归到 1–4 单元就返回 null，退回全册，绝不漏卡。 */
  function hintFromAppState() {
    var raw, st, sec;
    try { raw = localStorage.getItem('tdsat_app_v1'); st = raw && JSON.parse(raw); } catch (e) { return null; }
    sec = st && st.sections;
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) return null;
    var out = {}, unknown = false;
    function unitOf(qid) {
      var m = /^U([1-4])-/i.exec(qid) || /^TD-([1-4])\d?-/i.exec(qid)
        || /^SP([1-4])-/i.exec(qid) || /^L([1-4])-/i.exec(qid);
      return m ? Number(m[1]) : 0;
    }
    function bad(v) { return v === false || v === 0 || String(v).toLowerCase() === 'false'; }
    Object.keys(sec).forEach(function (k) {
      var x = sec[k] || {}, a = x.answers || {}, w = x.wrongLog || {};
      Object.keys(w).forEach(function (qid) {
        var u = unitOf(qid); if (u) out[u] = 1; else unknown = true;
      });
      Object.keys(a).forEach(function (qid) {
        if (!bad(a[qid] && a[qid].correct)) return;
        var u = unitOf(qid); if (u) out[u] = 1; else unknown = true;
      });
    });
    if (unknown) return null;
    var units = Object.keys(out).map(Number);
    return { v: 1, wrong: units, answered: units, jy: 0 };
  }

  var i, need = [], tneed = [], fneed = [], bankHintReload = false, jyNeed = false;
  w('data/bank/meta.js');
  if (page === 'wrong.html') {
    /* 错题页优先按 tdsat_units_hint_v1 只拉「真的有错题」的单元。
       这份索引是 big-store 的 SMALL_EXACT 键，永远同步落在原生 localStorage，
       bank-loader 解析时（defer 的 big-store 还没执行）就能读到。
       没有 hint 时先只拿 meta 画空态；app-core 启动后若在 IndexedDB 里
       找到错题，会补写 hint 并重载一次。旧版/导入记录能扫到原生键时直接全量，
       不拿正确性换体积。 */
    var hint = null, hasStorage = false, hasNativeRecords = false, importedOnly = false;
    var importedUnits = [], importedJy = false, nativeJy = false;
    try {
      hasStorage = !!localStorage;
      hint = JSON.parse(localStorage.getItem('tdsat_units_hint_v1') || 'null');
      if (hint) { try { sessionStorage.removeItem('tdsat_bank_hint_reload'); } catch (eS) { } }
      nativeJy = !!localStorage.getItem('tdsat_jiangyi_v1');
      if (!hint) {
        var recordKey = /^tdsat_(app_v1|progress_save_v1|exam_suite_results_v1|exam_suite_abandoned_v1|imported_wrong_v1|wrong_ignore_v1)$/;
        var hasOtherRecords = false, hasImported = false;
        for (var j = 0; j < localStorage.length; j++) {
          var rk = localStorage.key(j) || '';
          if (!recordKey.test(rk)) continue;
          hasNativeRecords = true;
          if (rk === 'tdsat_imported_wrong_v1') hasImported = true;
          else hasOtherRecords = true;
        }
        /* 只导入了错题、还没有任何练习/模考记录时，不该为了 1 道导入题
           把 4 个单元和 110KB 讲义题库全拖下来。先按导入记录里能认出的
           单元取片；认不出的导入题只靠 meta + 导入文本也能画卡。 */
        if (hasImported && !hasOtherRecords) {
          importedOnly = true;
          try {
            var impRaw = JSON.parse(localStorage.getItem('tdsat_imported_wrong_v1') || 'null');
            var impItems = impRaw && (Array.isArray(impRaw) ? impRaw : impRaw.items);
            (Array.isArray(impItems) ? impItems : []).forEach(function (it) {
              if (!it || typeof it !== 'object' || Array.isArray(it)) return;
              var mid = String(it.matchId || it.id || '');
              if (/^JY/i.test(mid)) importedJy = true;
              var um = /^U([1-4])-/i.exec(mid) || /^TD-([1-4])\d?-/i.exec(mid) || /^SP([1-4])-/i.exec(mid);
              var u = um ? Number(um[1]) : 0;
              if (!u && it.matchSec) {
                var sm = /(?:L|Unit|单元)\s*([1-4])/i.exec(String(it.matchSec));
                if (sm) u = Number(sm[1]);
              }
              if (u >= 1 && u <= UNITS_TOTAL && importedUnits.indexOf(u) < 0) importedUnits.push(u);
            });
          } catch (eImp) { }
          importedUnits.sort(function (a, b) { return a - b; });
        }
      }
      /* 没有 hint、也没有导入/讲义这种独立仓库时，主状态能推断就按推断的单元拉。 */
      if (!hint && !nativeJy && !localStorage.getItem('tdsat_imported_wrong_v1')) {
        var dh = hintFromAppState();
        if (dh) hint = dh;
      }
    } catch (eHint) { }
    var wrongUnits = hint && Array.isArray(hint.wrong) ? hint.wrong.filter(function (x) {
      return x >= 1 && x <= UNITS_TOTAL;
    }) : [];
    if (hint && Array.isArray(hint.wrong) && !wrongUnits.length) {
      /* 明确没有错题：meta 已够画空态；catalog/统计壳都不必拉。 */
      jyNeed = !!hint.jy;
    } else if (wrongUnits.length) {
      jyNeed = !!hint.jy;
      wrongUnits.forEach(function (u) {
        w('data/bank/u' + u + '.js'); need.push(u);
        w('data/bank/t' + u + '.js'); tneed.push(u);
        w('data/bank/f' + u + '.js'); fneed.push(u);
      });
      /* 非错题单元只要目录极简字段；u 只给真正有错题的单元。 */
      for (i = 1; i <= UNITS_TOTAL; i++) if (wrongUnits.indexOf(i) < 0) w('data/bank/c' + i + '.js');
    } else if (importedOnly) {
      jyNeed = importedJy || nativeJy;
      importedUnits.forEach(function (u) {
        w('data/bank/u' + u + '.js'); need.push(u);
        w('data/bank/t' + u + '.js'); tneed.push(u);
        w('data/bank/f' + u + '.js'); fneed.push(u);
      });
      /* 导入卡只需要它匹配到的单元；无关单元的 c 目录壳也不拉。 */
    } else if (!hasStorage || hasNativeRecords) {
      jyNeed = nativeJy;
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/f' + i + '.js'); fneed.push(i); }
      try { window.__TD_CATALOG_FULL = true; } catch (eFlag2) { }
    } else {
      bankHintReload = true;
    }
  } else if (page === 'history.html') {
    /* 记录页回放题干和正确答案：u 提供题干，t 提供题干修订版（数据表/补充
       条件常只在 t 里，q.stem 是旧短版）。不带 t 的话，错误卡会出现
       “What is the maximum value of the data set shown?” 却没有数据集的
       情况。f（题图）仍不需要；成绩明细有 unit 时只拿涉及的单元。 */
    var hp = historyPlan();
    if (hp.all) {
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
    } else {
      hp.units.forEach(function (u) {
        w('data/bank/u' + u + '.js'); need.push(u);
        w('data/bank/t' + u + '.js'); tneed.push(u);
      });
    }
  } else if (listOnly) {
    /* 目录首屏只要能建 CATALOG 的最小字段；答案/题干等进板块再按 unit 拿。 */
    for (i = 1; i <= UNITS_TOTAL; i++) w('data/bank/c' + i + '.js');
    try { window.__TD_CATALOG_FULL = true; } catch (eFlag3) { }
  } else if (examIntro) {
    /* 开场页只留 meta；u/t/f 由 exam.js 在「开始模考」时调 TD_LOAD_FULL_BANK 拉。 */
  } else if (all || unit < 1 || unit > UNITS_TOTAL) {
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/f' + i + '.js'); fneed.push(i); }
    try { window.__TD_CATALOG_FULL = true; } catch (eFlag4) { }
  } else {
    w('data/bank/u' + unit + '.js');
    need.push(unit);
    /* 其它单元只负责目录/数量：c 壳就够，不必为目录拉带答案字段的 s 壳。
       单元抽查（?mode=quiz&unit=N）只组当前单元的卷，组卷范围与 tab 也只列当前单元；
       直接做题（带 sec 的 drill 深链）只渲染当前板块，退出会重新导航到落地页。
       这两种页面都不会读其它单元的目录壳（每份 15–28KB），直接不发。 */
    if (mode !== 'quiz' && !questionOnly) {
      for (i = 1; i <= UNITS_TOTAL; i++) if (i !== unit) w('data/bank/c' + i + '.js');
      try { window.__TD_CATALOG_FULL = true; } catch (eFlag5) { }
    }
    /* 题干/选项只发当前单元：跨单元展示靠 q.stem 与 TD_TEXT 的兜底，本来就不全。 */
    w('data/bank/t' + unit + '.js');
    tneed.push(unit);
    /* 题图规格同样按单元：exam?unit=3 一份 newsletter 图用不到另外三单元的 SVG。 */
    w('data/bank/f' + unit + '.js');
    fneed.push(unit);
  }
  /* 讲义错题是另一个题库：没有讲义作答时不要陪错题页下 110KB。
     jy 位由 app-core 写进同一个同步索引；旧索引没有这一位时，
     app-core 会发现缺少讲义题库并重载一次。 */
  if (jyNeed) {
    w('data/jiangyi.js');
    window.__TD_JY_NEED = true;
  }
  window.__TD_BANK_NEED = need;
  window.__TD_TEXT_NEED = tneed;
  window.__TD_FIG_NEED = fneed;
  window.__TD_BANK_HINT_RELOAD = bankHintReload;
  window.__TD_BANK_V = v;
  w('bank-fallback.js');
})();
