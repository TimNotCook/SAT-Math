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
  /* 模考（mock / official）用全册抽题；没带 unit 的其它页面（错题本、记录页）也要全册。 */
  var all = !unit || mode === 'mock' || mode === 'official';
  var self = document.currentScript;
  var v = (/[?&]v=([0-9a-zA-Z_]+)/.exec((self && self.src) || '') || [])[1] || '';

  function w(src) {
    document.write('<scr' + 'ipt src="' + src + '?v=' + v + '"><\/scr' + 'ipt>');
  }

  var i, need = [], tneed = [], fneed = [];
  w('data/bank/meta.js');
  if (listOnly) {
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
