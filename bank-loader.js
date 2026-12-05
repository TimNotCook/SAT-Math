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
 *   s1..s4.js  —— 统计壳（无题干，够算目录/数量/续做状态）
 *
 * 练习页的「选板块」首屏只需要目录：此时四份 c 目录壳就够，不拉 u/s/t。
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
  var unit = parseInt((/[?&]unit=(\d+)/.exec(q) || [])[1], 10) || 0;
  /* 练习页的板块目录只需要统计壳：没有 unit/sec/i/mode 时是纯选板块首屏。 */
  var page = (location.pathname || '').split('/').pop();
  var focused = !!unit || /[?&](sec|section|i|mode)=/.test(q);
  var listOnly = page === 'drill.html' && !focused;
  /* 模考（mock / official）用全册抽题；没带 unit 的其它页面也要全册。 */
  var all = !unit || mode === 'mock' || mode === 'official';
  var self = document.currentScript;
  var v = (/[?&]v=([0-9a-zA-Z_]+)/.exec((self && self.src) || '') || [])[1] || '';

  function preload(src) {
    var href = src + '?v=' + v;
    var head = document.head || (typeof document.getElementsByTagName === 'function' ? document.getElementsByTagName('head')[0] : null);
    if (!head || typeof document.createElement !== 'function') return;
    var link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.href = href;
    head.appendChild(link);
  }

  function w(src) {
    preload(src);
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

  var i, need = [], tneed = [], fneed = [], bankHintReload = false;
  w('data/bank/meta.js');
  if (page === 'wrong.html') {
    /* 错题页不能只靠同步扫 localStorage 决定拉哪几片：主状态在 IndexedDB
       大仓库里，解析阶段读不到。app-core 每次落盘会另写一份几十字节的
       tdsat_units_hint_v1（原生同步），这里优先按它只拉有错题的单元：
       完整题 u + 文本 t + 题图 f；其它单元用 c 目录壳补 CATALOG。
       没有 hint 的旧存档才退回全册（gzip 约 166KB），保证不会空态。 */
    var hint = null, hasStorage = false, hasNativeRecords = false;
    try {
      hasStorage = !!localStorage;
      hint = JSON.parse(localStorage.getItem('tdsat_units_hint_v1') || 'null');
      if (hint) { try { sessionStorage.removeItem('tdsat_bank_hint_reload'); } catch (eS) { } }
      if (!hint) {
        var recordKey = /^tdsat_(app_v1|progress_save_v1|exam_suite_results_v1|exam_suite_abandoned_v1|imported_wrong_v1|wrong_ignore_v1)$/;
        for (var j = 0; j < localStorage.length; j++) {
          if (recordKey.test(localStorage.key(j) || '')) { hasNativeRecords = true; break; }
        }
      }
    } catch (eHint) { }
    var wrongUnits = hint && Array.isArray(hint.wrong) ? hint.wrong.filter(function (x) {
      return x >= 1 && x <= UNITS_TOTAL;
    }) : [];
    if (hint && Array.isArray(hint.wrong) && !wrongUnits.length) {
      /* 明确没有错题：meta 已够画空态；catalog/统计壳都不必拉。 */
    } else if (wrongUnits.length) {
      wrongUnits.forEach(function (u) {
        w('data/bank/u' + u + '.js'); need.push(u);
        w('data/bank/t' + u + '.js'); tneed.push(u);
        w('data/bank/f' + u + '.js'); fneed.push(u);
      });
      /* 非错题单元只要目录极简字段；u 只给真正有错题的单元，别为侧栏计数搬统计壳。 */
      for (i = 1; i <= UNITS_TOTAL; i++) if (wrongUnits.indexOf(i) < 0) w('data/bank/c' + i + '.js');
    } else if (!hasStorage || hasNativeRecords) {
      /* 没有 hint、但能看到原生记录（旧版/导入）：退回全册，别把卡片变空壳。 */
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/f' + i + '.js'); fneed.push(i); }
    } else {
      /* 原生层连记录键都没有：多半是全新用户，先只拿 meta 画空态。
         app-core 启动后若发现 IndexedDB 里其实有错题，会写 hint 并重载一次。 */
      bankHintReload = true;
    }
  } else if (page === 'history.html') {
    /* 记录页只回放题干和正确答案，u 分片已经够用：t（选项文本）和 f（题图）
       对这张页面没有任何用处，不再跟着下。成绩明细里有 unit 时只拿涉及的
       单元；旧记录没有 unit 才退回全册。记录页自己会对云端晚到的成绩/讲义
       做按需补片，所以这里可以放心按最小集发。 */
    var hp = historyPlan();
    if (hp.all) {
      for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
    } else {
      hp.units.forEach(function (u) { w('data/bank/u' + u + '.js'); need.push(u); });
    }
  } else if (listOnly) {
    /* 目录首屏只要能建 CATALOG 的最小字段；答案/题干等进板块再按 unit 拿。 */
    for (i = 1; i <= UNITS_TOTAL; i++) w('data/bank/c' + i + '.js');
  } else if (all || unit < 1 || unit > UNITS_TOTAL) {
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/f' + i + '.js'); fneed.push(i); }
  } else {
    w('data/bank/u' + unit + '.js');
    need.push(unit);
    for (i = 1; i <= UNITS_TOTAL; i++) if (i !== unit) w('data/bank/s' + i + '.js');
    /* 题干/选项只发当前单元：跨单元展示靠 q.stem 与 TD_TEXT 的兜底，本来就不全。 */
    w('data/bank/t' + unit + '.js');
    tneed.push(unit);
    /* 题图规格同样按单元：exam?unit=3 一份 newsletter 图用不到另外三单元的 SVG。 */
    w('data/bank/f' + unit + '.js');
    fneed.push(unit);
  }
  window.__TD_BANK_NEED = need;
  window.__TD_TEXT_NEED = tneed;
  window.__TD_FIG_NEED = fneed;
  window.__TD_BANK_V = v;
  if (bankHintReload) window.__TD_BANK_HINT_RELOAD = true;
  w('bank-fallback.js');
})();
