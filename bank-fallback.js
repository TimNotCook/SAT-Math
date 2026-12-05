/* 题库分片的兜底：必需的单元完整题没到货，就把整册补上。
 *
 * 排在 bank-loader.js 写出的所有分片之后，所以它执行时前面那些外部脚本
 * 一定已经跑完：__TD_BANK_FULL 是 uN.js 自己记的账，缺哪个单元一目了然。
 * 什么情况下会缺：直接打开仓库里的 HTML（data/bank/ 只在构建产物里）、
 * 或者某个分片被弱网掐断。这两种情况宁可多下一份整册，也不能让页面白屏。
 */
(function () {
  var v = window.__TD_BANK_V || '';
  function miss(need, done) {
    for (var i = 0; i < need.length; i++) if (done.indexOf(need[i]) < 0) return true;
    return false;
  }
  if (miss(window.__TD_BANK_NEED || [], window.__TD_BANK_FULL || [])) {
    document.write('<scr' + 'ipt src="data/questions.js?v=' + v + '"><\/scr' + 'ipt>');
  }
  if (miss(window.__TD_TEXT_NEED || [], window.__TD_TEXT_UNITS || [])) {
    document.write('<scr' + 'ipt src="data/text.js?v=' + v + '"><\/scr' + 'ipt>');
  }
  if (miss(window.__TD_FIG_NEED || [], window.__TD_FIG_UNITS || [])) {
    document.write('<scr' + 'ipt src="data/figures.js?v=' + v + '"><\/scr' + 'ipt>');
  }
})();
