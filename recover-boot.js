/* TD SAT Math · 启动自动找回（页面无关版）
 *
 * app-core.js 里的 autoHealLostSections 只在 drill / wrong / jiangyi 三页跑；
 * 模考页（exam.html）和记录页（history.html）不加载 app-core，用户如果先打开
 * 这两页，答案要等到进 drill 才会补回来。这个文件是同一套「只补空节」逻辑的
 * 独立小版本，由 big-store 的 data-td-app 机制在仓库就绪后注入。
 *
 * 口径与 app-core 一致：
 *   ① 只看启动那一刻一条答案都没有的板块（emptyOk）；
 *   ② 只补主状态里没有的题，绝不覆盖已有作答；
 *   ③ 来源：本机任意带 sections 的快照、错题本、模考留档；
 *   ④ 补完写盘并弹「已为你找回 N 条作答」。
 */
(function (global) {
  'use strict';
  if (!global || !global.localStorage) return;
  var KEY = 'tdsat_app_v1';

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function parse(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function answerOf(e) { return (e && typeof e === 'object') ? e.v : e; }
  function hasAns(e) {
    var v = answerOf(e);
    return v != null && String(v).trim() !== '';
  }
  function countSec(sec) {
    var a = sec && sec.answers, n = 0;
    if (!a || typeof a !== 'object') return 0;
    Object.keys(a).forEach(function (q) { if (hasAns(a[q])) n++; });
    return n;
  }
  function identOwner(x) {
    var s = String(x == null ? '' : x).trim();
    return (s && s !== 'guest') ? s : '';
  }
  function ownRecord(x) {
    try {
      if (global.TD_OWNER && typeof global.TD_OWNER.mine === 'function') return global.TD_OWNER.mine(x);
      var prof = parse(ls('tdprofile_v1'));
      var me = identOwner(prof && prof.owner);
      var o = identOwner(x && typeof x === 'object' ? (x.o == null ? x.owner : x.o) : '');
      if (o) return o === me;
      var dev = identOwner(ls('tdsat_owner_device_v1'));
      return !dev || dev === me;
    } catch (e) { return true; }
  }
  function secIdOk(id) {
    if (!id) return false;
    var bank = global.TD_BANK;
    if (bank && bank.all && typeof bank.all === 'object') return !!bank.all[id];
    return /^[A-Za-z0-9_-]{1,12}$/.test(id);
  }
  function makeSec() { return { answers: {}, cursor: 0, completed: false, marks: {}, wrongLog: {} }; }

  function run() {
    var D = parse(ls(KEY));
    if (!D || typeof D !== 'object') return 0;
    if (!D.sections || typeof D.sections !== 'object' || Array.isArray(D.sections)) D.sections = {};
    var live = {}, emptyOk = {};
    Object.keys(D.sections).forEach(function (id) {
      live[id] = countSec(D.sections[id]);
      if (!live[id]) emptyOk[id] = true;
    });
    var healed = 0;
    function put(sid, q, v, correct, ts, src) {
      if (!sid || !secIdOk(sid)) return;
      if (!emptyOk[sid]) return;                 // 只补启动时是空的板块
      if (!D.sections[sid]) D.sections[sid] = makeSec();
      var st = D.sections[sid];
      if (st.answers[q] && hasAns(st.answers[q])) return;   // 只补缺，不改已有
      st.answers[q] = { v: String(v), correct: !!correct, ts: Number(ts) || Date.now() };
      if (src) st.answers[q].importSource = src;
      live[sid] = (live[sid] || 0) + 1; healed++;
    }

    /* ① 带 sections 的本机快照
       big-store 的 localStorage 是门面（Proxy），Object.keys 未必枚举得到数据键，
       所以优先用 length / key(i)，再退回 Object.keys。 */
    function allKeys() {
      var out = [], i, n = 0;
      try { n = Number(localStorage.length) || 0; } catch (e) { n = 0; }
      for (i = 0; i < n; i++) {
        try { var k = localStorage.key(i); if (k) out.push(k); } catch (e) { }
      }
      if (!out.length) {
        /* 原生 Storage 上 Object.keys() 枚举的是 getItem/setItem 等方法，
           不是数据键；BigStore 的 Proxy 才可能枚举数据键。过滤掉方法名，
           避免把 getItem 当成一条作答去读。 */
        try {
          var methods = { getItem: 1, setItem: 1, removeItem: 1, clear: 1, key: 1 };
          out = Object.keys(localStorage).filter(function (k) { return !!k && !methods[k]; });
        } catch (e) { out = []; }
      }
      return out;
    }
    try {
      var keys = allKeys();
      keys.forEach(function (k) {
        if (k === KEY) return;
        var raw = ls(k);
        if (!raw || raw.length < 20 || raw.charAt(0) !== '{') return;
        var o = parse(raw);
        if (!o || !ownRecord(o)) return;
        var secs = o.sections;
        if (!secs || typeof secs !== 'object' || Array.isArray(secs)) return;
        Object.keys(secs).forEach(function (id) {
          if (!emptyOk[id]) return;
          var a = secs[id] && secs[id].answers;
          if (!a || typeof a !== 'object' || Array.isArray(a)) return;
          Object.keys(a).forEach(function (q) {
            var e = a[q];
            if (!hasAns(e) || !ownRecord(e)) return;
            put(id, q, answerOf(e), e && typeof e === 'object' && e.correct, e && typeof e === 'object' && e.ts, 'snapshot');
          });
        });
      });
    } catch (e1) { }

    /* ② 错题本：items 带 matchSec / matchId / given */
    try {
      var wb = parse(ls('tdsat_imported_wrong_v1')) || {};
      var items = Array.isArray(wb.items) ? wb.items : [];
      items.forEach(function (x) {
        if (!x || !ownRecord(x)) return;
        put(x.matchSec, String(x.matchId || ''), x.given, false, x.importedAt, 'wrongbook');
      });
    } catch (e2) { }

    /* ③ 模考留档：detail 里 section / id / given */
    try {
      var rs = parse(ls('tdsat_exam_suite_results_v1'));
      if (!Array.isArray(rs)) rs = [];
      rs.forEach(function (r) {
        if (!r || r.void || !ownRecord(r) || !Array.isArray(r.detail)) return;
        r.detail.forEach(function (d) {
          if (!d) return;
          put(d.section, String(d.id || ''), d.given, d.correct, r.date, 'exam');
        });
      });
    } catch (e3) { }

    if (!healed) return 0;
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e4) { /* 写不进就算了，内存里也会被下一份写盘带上 */ }
    try { console.info('[recover-boot] 自动找回 ' + healed + ' 条作答'); } catch (e5) { }
    banner(healed);
    return healed;
  }

  function banner(n) {
    try {
      if (!global.document || !document.body) return;
      if (document.getElementById('tdRecovered')) return;
      var d = document.createElement('div');
      d.id = 'tdRecovered';
      d.setAttribute('role', 'status');
      d.setAttribute('aria-live', 'polite');
      d.setAttribute('aria-atomic', 'true');
      d.style.cssText = 'position:relative;left:auto;right:auto;top:auto;z-index:var(--z-banner,90);background:#14532d;color:#fff;' +
        'margin:12px auto 0;width:calc(100% - 24px);max-width:calc(100vw - 24px);box-sizing:border-box;' +
        'padding:10px 14px;border-radius:10px;font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;' +
        'box-shadow:0 6px 24px rgba(0,0,0,.22)';
      var offline = false;
      try { offline = navigator.onLine === false; } catch (e) {}
      /* 见 app-core.showRecovered：未登录默认会建匿名云档案并备份，关闭留底才只存本机。
         这里跑得早，直接用存储判断，避免云端模块还没就绪时误判。 */
      var signedIn = false, cloudOff = false;
      try {
        signedIn = !!(global.localStorage && localStorage.getItem('tdsat_auth_v1'));
        cloudOff = !!(global.localStorage && localStorage.getItem('tdsat_cloud_off_v1') === '1');
      } catch (e) { }
      var en = false;
      try {
        en = (document.documentElement && /^en\b/.test(document.documentElement.lang || '')) ||
          (global.location && /[?&]mode=mock(?:&|$)/.test(global.location.search)) ||
          (global.localStorage && localStorage.getItem('tdsat_lang') === 'en');
      } catch (e) { }
      var tailEn, tailZh;
      if (signedIn) {
        tailEn = offline ? 'Saved on this device; it will sync when online.' : 'Syncing to the cloud.';
        tailZh = offline ? '已保存在本机，联网后同步云端。' : '正在同步云端。';
      } else if (cloudOff) {
        tailEn = 'Saved on this device only (cloud backup is off).';
        tailZh = '已保存在本机（云端自动留底已关闭）。';
      } else {
        tailEn = offline ? 'Saved on this device; it will auto-back up to your cloud profile when online.'
          : 'Saved on this device; answers are auto-backed up to your cloud profile (turn this off in Settings).';
        tailZh = offline ? '已保存在本机；联网后会自动备份到云端设备档案。'
          : '已保存在本机；作答会自动备份到云端设备档案（可在设置关闭）。';
      }
      d.textContent = en
        ? ('Restored ' + n + (n === 1 ? ' answer. ' : ' answers. ') + tailEn)
        : ('已找回 ' + n + ' 条作答，' + tailZh);
      var btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = '×';
      btn.style.cssText = 'float:right;background:none;border:0;color:#fff;font:inherit;cursor:pointer';
      btn.setAttribute('aria-label', en ? 'Dismiss' : '关闭提示');
      btn.addEventListener('click', function () { d.parentNode && d.parentNode.removeChild(d); });
      d.appendChild(btn);
      /* 这条横幅是「答案刚回来」的确认，不应盖住页面标题。放进正文流里，
         让标题和记录整体下移一行；找不到 main 时才退回 body 顶部。 */
      var main = null;
      try {
        if (typeof document.querySelector === 'function') main = document.querySelector('main') || document.querySelector('.wrap');
      } catch (e) { }
      if (main && main.parentNode && main.parentNode.insertBefore) main.parentNode.insertBefore(d, main);
      else document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { }
  }

  global.TD_RECOVER_BOOT = { run: run, _test: { hasAns: hasAns, countSec: countSec } };
  /* 03-007：必须等 BigStore 把 IDB 键灌进内存门面后再扫；否则 length/key()
     只看到原生小键，自动找回会漏掉主记录，和 recover.html 得出不同结论。 */
  function start() {
    var got = run();
    if (!got) { try { console.debug('[recover-boot] 没有需要找回的作答'); } catch (e) { } }
  }
  try {
    if (global.TD_BIG && typeof global.TD_BIG.ready === 'function') {
      global.TD_BIG.ready().then(start, start);
    } else start();
  } catch (e0) { start(); }
})(window);
