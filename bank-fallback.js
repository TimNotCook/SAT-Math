/* 题库分片的兜底：必需的单元完整题没到货，就按单元补拉，而不是写一份
 * 发布版里根本不存在的整册 data/questions.js（旧实现直接 404，等于没兜底）。
 *
 * 排在 bank-loader.js 写出的所有分片之后，所以它执行时前面那些外部脚本
 * 一定已经跑完：__TD_BANK_FULL 是 uN.js 自己记的账，缺哪个单元一目了然。
 * 什么情况下会缺：某个分片被弱网掐断、CDN 边缘节点返回半截、或直接打开
 * 仓库 HTML（data/bank/ 只在构建产物里）。这里只重试缺的那几片；成片
 * 已经到货就不重复下载，弱网下也不会把整册再搬一遍。
 */
(function () {
  var v = window.__TD_BANK_V || '';
  var total = window.__TD_UNITS_TOTAL || 4;
  function miss(need, done) {
    for (var i = 0; i < need.length; i++) if (done.indexOf(need[i]) < 0) return true;
    return false;
  }
  function retry(src) {
    var sep = src.indexOf('?') >= 0 ? '&' : '?';
    document.write('<scr' + 'ipt src="' + src + sep + 'v=' + v + '&retry=' + Date.now() + '"><\/scr' + 'ipt>');
  }
  var bank = window.TD_BANK;
  var metaOk = !!(bank && bank.units && bank.units.length);
  if (!metaOk) {
    /* meta 自己都没到：构建产物仍保留源整册三件（不删，见 build_site.py），
       直接补整册；直接打开源码 HTML 时也能靠它们恢复，不会白屏。 */
    retry('data/questions.js');
    retry('data/text.js');
    retry('data/figures.js');
    return;
  }
  var need = window.__TD_BANK_NEED || [];
  var full = window.__TD_BANK_FULL || [];
  for (var j = 0; j < need.length; j++) {
    if (full.indexOf(need[j]) < 0) retry('data/bank/u' + need[j] + '.js');
  }
  var tneed = window.__TD_TEXT_NEED || [];
  var tfull = window.__TD_TEXT_UNITS || [];
  for (var k = 0; k < tneed.length; k++) {
    if (tfull.indexOf(tneed[k]) < 0) retry('data/bank/t' + tneed[k] + '.js');
  }
  var fneed = window.__TD_FIG_NEED || [];
  var ffull = window.__TD_FIG_UNITS || [];
  for (var m = 0; m < fneed.length; m++) {
    if (ffull.indexOf(fneed[m]) < 0) retry('data/bank/f' + fneed[m] + '.js');
  }
})();
