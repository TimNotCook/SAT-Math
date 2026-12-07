/* 题库分片的兜底：某个必需分片没到货，就只重试那一片。
 *
 * 排在 bank-loader.js 写出的所有分片之后，所以它执行时前面那些外部脚本
 * 一定已经跑完：__TD_BANK_FULL 是 uN.js 自己记的账，缺哪个单元一目了然。
 *
 * 发布版为了省体积不带 data/questions.js 整册，兜底只补 data/bank/
 * 下真实存在的分片；成功到货的不会重复下载，meta 自己丢了也先补 meta，
 * 再补它欠的单元。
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
  function prune() { if (window.TD_PRUNE_BANK) window.TD_PRUNE_BANK(); }
  /* retry() 写出的外部脚本要等本脚本返回后才执行；line 23 之后的第一次
     prune() 看不到它们，补片里的退役题会重新混进 BANK.questions。
     在 DOMContentLoaded 再剥一次——此时补片已执行完，而 big-store 注入
     业务脚本也在同一个事件之后，顺手把抽题池恢复成干净数组。 */
  function pruneLater() {
    if (!document || typeof document.addEventListener !== "function") return;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", prune, { once: true });
    } else {
      setTimeout(prune, 0);
    }
  }
  var needBank = window.__TD_BANK_NEED || [];
  var fullBank = window.__TD_BANK_FULL || [];
  var needText = window.__TD_TEXT_NEED || [];
  var fullText = window.__TD_TEXT_UNITS || [];
  var needFig = window.__TD_FIG_NEED || [];
  var fullFig = window.__TD_FIG_UNITS || [];
  if (window.__TD_JY_NEED && !window.JY_BANK) retry('data/jiangyi.js');
  if (!metaOk) {
    /* 源码直开 / 本地冒烟时没有构建产物 data/bank/，仓库里只有整册；
       这条开发兜底只在本地生效，线上不会再去请求发布版不存在的整册。
       线上 meta 丢了：先补 meta，再补依赖它的 u/t/f 分片；document.write
       的顺序保证 u/t/f 排在 meta 后面。 */
    var dev = false;
    try {
      dev = location.protocol === 'file:' || location.hostname === 'localhost' ||
        location.hostname === '127.0.0.1' || location.hostname === '[::1]';
    } catch (eDev) { }
    if (dev) {
      retry('data/questions.js');
      retry('data/text.js');
      retry('data/figures.js');
      prune();
      pruneLater();
      return;
    }
    retry('data/bank/meta.js');
    missing(needBank, fullBank, 'u');
    missing(needText, fullText, 't');
    missing(needFig, fullFig, 'f');
    prune();
    pruneLater();
    return;
  }
  missing(needBank, fullBank, 'u');
  missing(needText, fullText, 't');
  missing(needFig, fullFig, 'f');
  prune();
  pruneLater();
})();
