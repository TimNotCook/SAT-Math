/* 云端同步的「安静档 + 加速档 + 清道夫」
   1) 那条暗红大横幅（#tdCloudFail）网络一抖就弹、占满整条底边，很吵：
      CSS 级永久隐藏 + 出现即从 DOM 撤掉，一张都不露、不占位。
   2) 原来的自动备份要等 25 秒防抖；这里改成每 3 秒查一次。
      backupNow 内部有指纹比对，答案没变不会真发请求，所以不会刷爆接口。
   3) 首答就立刻建匿名账号（原来要等 5 秒 + 首屏 12 秒）。
      anonBoot 自带 30 分钟失败退避，重复调用不会狂刷注册。
   4) 静音还包含：旧版「当前还没有云端账号」大条，以及页面标题上的「⚠ 未同步」。
   5) 自动腾空间：快照只留 3 个、已删的钉子清掉、超大日志清空、空间吃紧时删影子副本。
      全程不用用户动手。
   6) 自动登录回去：本机有钥匙但会话掉了，2 秒内静默登回，不用用户手动。 */
(function () {
  'use strict';
  if (window.__tdPolish) return;
  window.__tdPolish = 1;

  var FAIL_ID = 'tdCloudFail';

  /* 永久静音：不等脚本去摘，直接让这两个元素从渲染层面消失。 */
  try {
    var qs = document.createElement('style');
    qs.id = 'tdQuietCss';
    qs.textContent = '#tdCloudFail,#tdCloudHint{display:none!important;visibility:hidden!important;height:0!important;overflow:hidden!important}';
    (document.head || document.documentElement).appendChild(qs);
  } catch (e) { }
  try {
    setInterval(function () {
      try {
        if (document.title.indexOf('⚠ 未同步') === 0) document.title = document.title.replace(/^⚠ 未同步 · /, '');
      } catch (e) { }
    }, 2000);
  } catch (e) { }

  function hasAccount() {
    try {
      var st = JSON.parse(localStorage.getItem('tdsat_anon_state_v1') || '{}') || {};
      if (st && st.ok) return true;
      var a = JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null');
      if (a && a.access) return true;
    } catch (e) { }
    return false;
  }

  /* 旧版那条深蓝大条：「当前还没有云端账号…」。
     账号已经建好的话它就是纯误报，直接撤掉（做题页没有 keycard，没人清它）。 */
  function clearHint() {
    var h = document.getElementById('tdCloudHint');
    if (!h) return;
    if (hasAccount()) { try { h.parentNode && h.parentNode.removeChild(h); } catch (e) { } }
  }

  function quiet() {
    try { clearHint(); } catch (e) { }
    var n = document.getElementById(FAIL_ID);
    if (!n) return;
    try { n.parentNode && n.parentNode.removeChild(n); } catch (e) { }
  }

  setTimeout(function () { try { clearHint(); } catch (e) { } }, 3000);

  /* 自动腾空间：只清「可重建 / 已没用」的副本，主状态和答案一个不动。 */
  function tidy() {
    var keys = [], i;
    try { for (i = 0; i < localStorage.length; i += 1) keys.push(localStorage.key(i)); } catch (e) { return; }
    /* 时间点快照：只留最近 3 个（原来 10 个，单份几十 KB，最容易把 5MB 吃满） */
    var snaps = keys.filter(function (k) { return k && k.indexOf('tdsat_snap_') === 0; }).sort();
    while (snaps.length > 3) { try { localStorage.removeItem(snaps.shift()); } catch (e) { } }
    /* 已标记删除的单题钉子 */
    keys.forEach(function (k) {
      if (k && k.indexOf('tdpin_') === 0) {
        try { if (localStorage.getItem(k) === '#DEL#') localStorage.removeItem(k); } catch (e) { }
      }
    });
    /* 答案日志过大就清（答案本身在主状态里，日志只是审计） */
    try {
      if ((localStorage.getItem('tdsat_ans_journal_v1') || '').length > 120000) localStorage.removeItem('tdsat_ans_journal_v1');
    } catch (e) { }
    /* 空间真吃紧（>75%）才动影子副本，不碰存档槽、不碰云端上一版 */
    try {
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(function (est) {
          var q = Number(est && est.quota) || 0, u = Number(est && est.usage) || 0;
          if (q && u / q > 0.75) {
            try { localStorage.removeItem('tdsat_ans_shadow_v1'); } catch (e) { }
            try { localStorage.removeItem('tdsat_ans_cloud_state_v1'); } catch (e) { }
          }
          try { window.__tdTidyAt = Date.now(); } catch (e) { }
        }).catch(function () { });
      }
    } catch (e) { }
  }
  setTimeout(function () { try { tidy(); } catch (e) { } }, 5000);
  try { setInterval(function () { try { tidy(); } catch (e) { } }, 6 * 3600 * 1000); } catch (e) { }

  try {
    var mo = new MutationObserver(function () { try { quiet(); } catch (e) { } });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { }

  /* 加速：3 秒一查；没账号就不打扰接口 */
  setInterval(function () {
    try {
      if (!hasAccount()) return;
      var A = window.TD_ANSWER_CLOUD;
      if (A && A.backupNow) A.backupNow('auto');
    } catch (e) { }
  }, 3000);

  /* 首答即建号：最多跑一次；anonBoot 内部有退避与去重 */
  var kicked = false;
  var boot = setInterval(function () {
    try {
      if (kicked) { clearInterval(boot); return; }
      var A = window.TD_ANSWER_CLOUD;
      if (!A || !A.anonBoot) return;
      var st = A.anonState ? A.anonState() : {};
      if (st && st.ok) { kicked = true; clearInterval(boot); return; }
      var n = 0;
      try { n = (window.TD_APP && TD_APP.countAnswers) ? TD_APP.countAnswers(TD_APP.state) : 0; } catch (e) { n = 0; }
      if (!n) return;
      kicked = true;
      clearInterval(boot);
      A.anonBoot();
    } catch (e) { }
  }, 1500);

  /* 自动登录回去：本机存着匿名钥匙、但会话掉了（换浏览器 / 浏览器更新 / 清过会话），
     不要等用户去找账号——每 2 秒试一次，最多 5 次，anonBoot 内部会用钥匙静默登录。 */
  (function autoLogin() {
    function hasSess() {
      try {
        var a = JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null');
        if (!a || !a.access) return false;
        var exp = Number(a.expiresAt) || 0;
        return !exp || exp > Date.now() - 60000;
      } catch (e) { return false; }
    }
    function keyAcc() {
      try {
        var a = JSON.parse(localStorage.getItem('tdsat_anon_acct_v1') || 'null');
        return a && a.email && a.pass ? a : null;
      } catch (e) { return null; }
    }
    var tries = 0;
    var t = setInterval(function () {
      try {
        if (hasSess()) { clearInterval(t); return; }
        if (!keyAcc()) { clearInterval(t); return; }
        var A = window.TD_ANSWER_CLOUD;
        if (!A || !A.anonBoot) return;
        tries += 1;
        if (tries > 5) { clearInterval(t); return; }
        A.anonBoot();
      } catch (e) { }
    }, 2000);
  })();
})();
