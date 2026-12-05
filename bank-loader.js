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
 * 练习页的「选板块」首屏只需要目录与统计：此时四个 s 壳就够，不拉四份 u 和 t。
 * 点进具体板块后 URL 带 unit/sec，才按单元拉完整题；这样首屏题库从约 700KB
 * 降到四份统计壳。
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
  /* 错题本/记录页只需要「有记录的那几个单元」的题干与题图：本地存储里
     U1-01 这样的题号已经写明单元，先扫一遍再决定下载哪几份。没有记录时
     连统计壳都不必拉，meta 就够画空态。 */
  var subset = null;
  if (page === 'wrong.html' || page === 'history.html') {
    subset = (function () {
      var hit = {}, any = false, marker = null;
      /* 作答由 big-store 存在 IndexedDB，原生 localStorage 里的数据键在启动后
         会被搬走/清空，所以在 <head> 扫题号对真实用户永远是空的。app-core 在
         每次落盘后维护一枚极小的原生标记键（tdsat_units_v1，big-store 的
         SMALL_EXACT 里登记过，不会被搬进 IDB），这里优先信它。 */
      try { marker = localStorage.getItem('tdsat_units_v1'); } catch (eM) { marker = null; }
      if (marker && marker.indexOf('*') >= 0) return { units: [], all: true };
      try {
        for (var j = 0; j < localStorage.length; j++) {
          var k = localStorage.key(j) || '';
          if (k.indexOf('tdsat_') !== 0) continue;
          var raw = localStorage.getItem(k) || '';
          if (!raw) continue;
          any = true;
          /* 题号里带单元：U1-01、TD-41-02、SP2-07、R03-05、SR-...。
             只认这些真实题库前缀，避免把日期/成绩数字误当题号。 */
          var re = /\b(?:U([1-4])-\d+|TD-([1-4])\d-\d+|SP([1-4])-\d+|R0([24])-\d+|SR-\d+)\b/g, m;
          while ((m = re.exec(raw))) {
            if (m[0].indexOf('SR-') === 0) hit[3] = 1;
            else for (var g = 1; g <= 4; g++) if (m[g]) hit[m[g]] = 1;
          }
        }
      } catch (e) { return { all: true }; }
      /* 直接打开 ?unit=N 的筛选页时，即便本单元暂时没有错题，也要把该单元
         的目录拿下来，筛选器才有这个选项。 */
      if (page === 'wrong.html' && unit >= 1 && unit <= UNITS_TOTAL) hit[unit] = 1;
      if (marker) {
        marker.split(',').forEach(function (x) { var n = parseInt(x, 10); if (n >= 1 && n <= UNITS_TOTAL) hit[n] = 1; });
      }
      var out = [];
      for (var n = 1; n <= UNITS_TOTAL; n++) if (hit[n]) out.push(n);
      /* 有标记就照标记拉；一枚标记都没有说明是老档案（或标记还没机会写），
         一律退回全册——多下几百 KB 只是慢一点，错题本空着才是真丢东西。 */
      if (marker != null) return { units: out, all: false };
      return { units: out, all: !out.length };
    })();
  }
  /* 模考（mock / official）用全册抽题；没带 unit 的其它页面（错题本、记录页）也要全册。 */
  var all = !unit || mode === 'mock' || mode === 'official';
  var self = document.currentScript;
  var v = (/[?&]v=([0-9a-zA-Z_]+)/.exec((self && self.src) || '') || [])[1] || '';

  function w(src) {
    document.write('<scr' + 'ipt src="' + src + '?v=' + v + '"><\/scr' + 'ipt>');
  }

  var i, need = [], tneed = [], fneed = [];
  w('data/bank/meta.js');
  if (subset && subset.all) {
    /* 没有可识别的 U 题号，但确实有记录：退回全册，保证旧记录能显示。 */
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/u' + i + '.js'); need.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/t' + i + '.js'); tneed.push(i); }
    for (i = 1; i <= UNITS_TOTAL; i++) { w('data/bank/f' + i + '.js'); fneed.push(i); }
  } else if (subset) {
    if (!subset.units.length) {
      /* 纯空态：目录/答案都不需要，meta 足够；省掉 300KB 统计壳。 */
    } else {
      /* 只拿有记录的单元：u 带题干/答案，t 带选项文本，f 带题图。
         统计壳没有题干，单独用它会让错题卡变成「题干文字暂缺」。 */
      subset.units.forEach(function (u) {
        w('data/bank/u' + u + '.js'); need.push(u);
        w('data/bank/t' + u + '.js'); tneed.push(u);
        w('data/bank/f' + u + '.js'); fneed.push(u);
      });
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
  w('bank-fallback.js');
})();
