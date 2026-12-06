/* 题库分片的兜底：某个必需分片没到货，就只重试那一片。
 *
 * 排在 bank-loader.js 写出的所有分片之后，所以它执行时前面那些外部脚本
 * 一定已经跑完：__TD_BANK_FULL 是 uN.js 自己记的账，缺哪个单元一目了然。
 *
 * 旧实现缺片时会去补 data/questions.js 整册，但发布版为了省体积根本
 * 不带整册，结果兜底自己 404，弱网下等于没兜底。现在按分片重试，
 * 成功到货的不会重复下载；meta 自己丢了也先补 meta，再补它欠的单元。
 */
(function () {
  var v = window.__TD_BANK_V || '';
  function retry(src) {
    var sep = src.indexOf('?') >= 0 ? '&' : '?';
    document.write('<scr' + 'ipt src="' + src + sep + 'v=' + v + '&retry=' + Date.now() + '"><\/scr' + 'ipt>');
  }
  function missing(need, done, prefix) {
    for (var i = 0; i < need.length; i++) {
      if (done.indexOf(need[i]) < 0) retry('data/bank/' + prefix + need[i] + '.js');
    }
  }
  var bank = window.TD_BANK;
  var metaOk = !!(bank && bank.units && bank.units.length);
  if (window.__TD_JY_NEED && !window.JY_BANK) retry('data/jiangyi.js');
  if (!metaOk) {
    /* 连目录都没到：先补一次 meta。发布版没有整册，补不到时下面会 404；
       但源码直开（data/bank/ 不存在）能靠仓库里的整册恢复，这是开发与
       灾备的最后一根绳子。正常弱网只丢一个分片时走不到这里。 */
    retry('data/bank/meta.js');
    retry('data/questions.js');
    retry('data/text.js');
    retry('data/figures.js');
    return;
  }
  missing(window.__TD_BANK_NEED || [], window.__TD_BANK_FULL || [], 'u');
  missing(window.__TD_TEXT_NEED || [], window.__TD_TEXT_UNITS || [], 't');
  missing(window.__TD_FIG_NEED || [], window.__TD_FIG_UNITS || [], 'f');
})();
