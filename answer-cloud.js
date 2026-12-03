/* 答案云端全量备份（WorkBuddy Cloud Storage + Supabase 匿名兜底）
 *
 * 目的：localStorage 只有 ~5MB，草稿图、模考报告一多就写不下；而且浏览器数据
 * 一清，本机日志/影子/存档槽全没了。这里把「精简答案包」（只含题目 id 与选项，
 * 一份完整作答通常几十 KB）单独存到云端：
 *   users/<uid>/satmath/answers/latest.json          每次答题后覆盖（防抖 25 秒）
 *   users/<uid>/satmath/answers/2026-11-30.json      每天第一份（保留最近 12 天）
 * 与 Supabase 的账号进度是两条独立通道：一条被旧档覆盖，另一条还在；换设备、
 * 清浏览器数据，都能从这里「只补空缺」地恢复，绝不动已有答案。
 *
 * 未登录 / 未授权云端时不报错，只在设置面板里显示「登录后可云端备份」。
 */
(function () {
  'use strict';

  var CFG = window.TD_CLOUD_CONFIG || {};
  var PREFIX = 'satmath/answers/';
  var STATE_KEY = 'tdsat_ans_cloud_state_v1';   // {at, ok, bytes, err}
  var DAY_KEY = 'tdsat_ans_cloud_day_v1';       // 已上传日期
  var LAST_KEY = 'tdsat_ans_cloud_last_v1';     // 上次上传的包指纹（跳过重复）
  var COUNT_KEY = 'tdsat_ans_cloud_count_v1';   // 上次上传的作答条数（防旧档覆盖新档）
  var PULL_KEY = 'tdsat_ans_cloud_pull_v1';     // 恢复时的临时落点
  var KEEP_DAYS = 12;
  var MAX_BYTES = 2 * 1024 * 1024;
  var DEBOUNCE = 25000;
  var SDK_LOCAL = 'vendor/cloud/workbuddy-cloud-sdk.js';
  var SDK_CDN = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@0.1.4/lib/index.global.js';
  var SDK_SRI = 'sha384-6yxnkOdsYedUWX/Z+ulluqqMcfvl4EimVdKA7jFGD8P8a6yUWNPqK+du0PSKiGWJ';

  var cloud = null, sdkLoading = null, sessionPromise = null, sessionAt = 0;
  var timer = null, busy = false, dirty = false, dirtyRetry = null;

  function loadSdk(done) {
    if (cloud) { done(true); return; }
    if (sdkLoading) { sdkLoading.push(done); return; }
    if (!CFG.endpoint || !CFG.publishableKey) { done(false); return; }
    sdkLoading = [done];
    var settled = false;
    function finish(ok) {
      if (settled) return; settled = true;
      var qs = sdkLoading || []; sdkLoading = null;
      qs.forEach(function (fn) { try { fn(ok); } catch (e) { } });
    }
    function make() {
      try {
        cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint, oauthRelayBaseUrl: CFG.oauthRelayBaseUrl, publishableKey: CFG.publishableKey
        });
        finish(!!(cloud && cloud.storage && cloud.auth));
      } catch (e) { finish(false); }
    }
    if (window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud) { make(); return; }
    var triedCdn = false;
    function inject(src, local) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      if (!local) { s.integrity = SDK_SRI; s.crossOrigin = 'anonymous'; }
      s.onload = function () {
        if (window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud) make();
        else if (local) inject(SDK_CDN, false);
        else finish(false);
      };
      s.onerror = function () {
        if (local && !triedCdn) { triedCdn = true; inject(SDK_CDN, false); }
        else finish(false);
      };
      document.head.appendChild(s);
    }
    inject(SDK_LOCAL, true);
    setTimeout(function () { if (!cloud && !settled) finish(false); }, 9000);
  }

  function sessionUser(s) {
    var d = s && (s.data || s);
    if (d && d.session) d = d.session;
    if (!d && s && s.session) d = s.session;
    var u = d && (d.user || d);
    return (u && (u.id || u.uid || u.userId || u.sub)) ? u : null;
  }
  /* 登出/切号后必须立刻失效：旧实现只按 5 分钟时间窗复用 Promise，
     切换账号后 5 分钟内仍拿旧 uid 上传，答案会串到上一个账号（审计 04-003）。 */
  var authWatched = false;
  function resetSession() { sessionPromise = null; sessionAt = 0; }
  try {
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('td:auth-changed', resetSession);
    }
  } catch (eW) { }
  function watchAuth() {
    if (authWatched || !cloud || !cloud.auth || !cloud.auth.onAuthStateChange) return;
    authWatched = true;
    try { cloud.auth.onAuthStateChange(function () { resetSession(); }); } catch (eS) { }
  }
  function ensureUser() {
    if (sessionPromise && Date.now() - sessionAt < 300000) return sessionPromise;
    if (sessionPromise && Date.now() - sessionAt >= 300000) sessionPromise = null;
    sessionPromise = new Promise(function (resolve) {
      loadSdk(function (ok) {
        if (!ok) { resolve(null); return; }
      watchAuth();
        Promise.resolve(cloud.auth.getSession()).then(function (r) {
          var u = sessionUser(r);
          if (u) { resolve(u); return; }
          if (r && r.data && cloud.auth.getUser) {
            Promise.resolve(cloud.auth.getUser()).then(function (r0) {
              resolve(sessionUser(r0) || null);
            }).catch(function () { resolve(null); });
            return;
          }
          resolve(null);
        }).catch(function () { resolve(null); });
      });
    }).then(function (u) {
      if (!u) sessionPromise = null;
      else sessionAt = Date.now();
      return u;
    });
    return sessionPromise;
  }

  function bucket() { return cloud.storage.from('runtime'); }
  function pathOf(uid, name) { return cloud.storage.userPath(uid, PREFIX + name); }
  function folderOf(uid) { return cloud.storage.userPath(uid, PREFIX.replace(/\/$/, '')); }
  function today() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function readState() {
    try { var s = JSON.parse(localStorage.getItem(STATE_KEY) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; }
  }
  function writeState(st) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch (e) { }
  }
  function mark(ok, bytes, err) {
    writeState({ at: Date.now(), ok: !!ok, bytes: Number(bytes) || 0, err: String(err || '') });
    try { window.dispatchEvent(new CustomEvent('td-answer-cloud')); } catch (e) { }
  }

  /* 答案包：只含题目 id 与选项的扁平结构，几十 KB，不带任何图片/草稿 */
  function packText() {
    var p = null;
    try { p = (window.TD_APP && TD_APP.answerPack) ? TD_APP.answerPack() : null; } catch (e) { p = null; }
    if (!p || !p.sec || !Object.keys(p.sec).length) return '';
    var text = JSON.stringify(p);
    return text.length > MAX_BYTES ? '' : text;
  }

  function uploadLatest(uid, text) {
    var path = pathOf(uid, 'latest.json');
    return Promise.resolve(bucket().upload(path, new Blob([text], { type: 'application/json' }), { upsert: true, contentType: 'application/json' }))
      .then(function (r) { if (r && r.error) throw r.error; return true; });
  }

  function uploadDaily(uid, text) {
    var day;
    try { day = localStorage.getItem(DAY_KEY) || ''; } catch (e) { day = ''; }
    var d = today();
    if (day === d) return Promise.resolve(true);
    var path = pathOf(uid, d + '.json');
    return Promise.resolve(bucket().upload(path, new Blob([text], { type: 'application/json' }), { upsert: true, contentType: 'application/json' }))
      .then(function (r) {
        if (r && r.error) throw r.error;
        try { localStorage.setItem(DAY_KEY, d); } catch (e) { }
        return pruneDays(uid);
      });
  }

  /* 只保留最近 KEEP_DAYS 份日期快照：云空间有限，旧的一天一份足够回滚 */
  function pruneDays(uid) {
    return Promise.resolve(bucket().list(folderOf(uid))).then(function (r) {
      var arr = (r && r.data) || [];
      if (!Array.isArray(arr)) return true;
      var names = arr
        .map(function (x) { return String((x && x.name) || ''); })
        .filter(function (n) { return /^\d{4}-\d{2}-\d{2}\.json$/.test(n); })
        .sort();
      var doomed = names.slice(0, Math.max(0, names.length - KEEP_DAYS));
      if (!doomed.length) return true;
      return Promise.resolve(bucket().remove(doomed.map(function (n) { return pathOf(uid, n); })))
        .then(function (r2) { return !(r2 && r2.error); }, function () { return false; });
    }, function () { return true; });
  }

  function packCount(text) {
    try {
      var o = JSON.parse(text), n = 0;
      Object.keys(o.sec || {}).forEach(function (s) { n += Object.keys(o.sec[s] || {}).length; });
      return n;
    } catch (e) { return 0; }
  }

  function fingerprint(text) {
    var i, h = 0;
    for (i = 0; i < text.length; i += 1) { h = (h * 31 + text.charCodeAt(i)) | 0; }
    return String(text.length) + ':' + h;
  }

  function armDirtyRetry() {
    if (dirtyRetry || !dirty) return;
    dirtyRetry = setTimeout(function () {
      dirtyRetry = null;
      if (dirty && !busy) backupNow('dirty');
    }, 1500);
  }
  function backupNow(reason) {
    if (busy) { dirty = true; armDirtyRetry(); return Promise.resolve({ ok: false, busy: true }); }
    var text = packText();
    if (!text) return Promise.resolve({ ok: false, empty: true });
    /* 先把本次要传的内容取走再清 dirty：上传期间用户新答的题会重新把
       dirty 置 true，传完后必须再排一次，不能被本次成功覆盖掉（04-009）。 */
    dirty = false;
    busy = true;
    return ensureUser().then(function (u) {
      if (!u || !u.id) { busy = false; mark(false, 0, 'needLogin'); armDirtyRetry(); return { ok: false, needLogin: true }; }
      var fp = fingerprint(text);
      var prev = '';
      try { prev = localStorage.getItem(LAST_KEY) || ''; } catch (e) { }
      if (prev === fp && reason !== 'manual') { busy = false; return { ok: true, skipped: true }; }
      /* 防回退：这台机器的作答比云端上一次少了一截，多半是换了设备 / 清了缓存 /
         旧标签页还在跑旧状态。这时候传上去等于用少的一份盖掉多的一份。
         自动备份一律不传，只留个状态；用户手动点「立即备份」才允许强覆盖。 */
      var cnt = packCount(text);
      var lastCnt = 0;
      try { lastCnt = Number(localStorage.getItem(COUNT_KEY) || 0); } catch (e) { lastCnt = 0; }
      if (reason !== 'manual' && lastCnt && cnt < lastCnt - 1) {
        busy = false;
        mark(false, 0, 'shrink');
        return { ok: false, shrink: true, count: cnt, last: lastCnt };
      }
      return uploadLatest(u.id, text).then(function () {
        try { localStorage.setItem(LAST_KEY, fp); } catch (e) { }
        try { localStorage.setItem(COUNT_KEY, String(cnt)); } catch (e) { }
        return uploadDaily(u.id, text).then(function () {
          busy = false;
          mark(true, text.length, '');
          armDirtyRetry();
          return { ok: true, bytes: text.length };
        }, function (e2) {
          /* 日快照失败不影响最新包已经存好 */
          busy = false; mark(true, text.length, '');
          armDirtyRetry();
          return { ok: true, bytes: text.length, daily: false };
        });
      }).catch(function (e) {
        busy = false;
        var msg = (e && (e.message || e.error_description || e.statusCode)) || '上传失败';
        mark(false, 0, String(msg).slice(0, 80));
        armDirtyRetry();
        return { ok: false, err: String(msg) };
      });
    });
  }

  function noteSave() {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      if (dirty) backupNow('auto');
    }, DEBOUNCE);
    /* 答完第一题就排一次建号，比等页面空闲 12 秒更早——
       但只排一次，后续每次保存都调用也不会刷请求。 */
    try { if (!anonState().ok) kickAnon(); } catch (e) { }
  }

  /* 从云端 latest 恢复：只补空缺，已有答案一个不动 */
  function restore() {
    return ensureUser().then(function (u) {
      if (!u || !u.id) return { ok: false, needLogin: true };
      var path = pathOf(u.id, 'latest.json');
      return Promise.resolve(bucket().download(path)).then(function (r) {
        if (r && r.error) throw r.error;
        var blob = r && r.data;
        if (!blob) throw new Error('云端没有备份');
        if (typeof blob.text === 'function') return blob.text();
        return new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () { resolve(String(fr.result || '')); };
          fr.onerror = function () { reject(new Error('读取云端备份失败')); };
          fr.readAsText(blob);
        });
      }).then(function (text) {
        var obj;
        try { obj = JSON.parse(text); } catch (e) { return { ok: false, err: '云端备份格式损坏' }; }
        try { localStorage.setItem(PULL_KEY, JSON.stringify(obj)); } catch (e) { return { ok: false, err: '本机存储写不进临时备份' }; }
        var n = 0;
        try { n = (window.TD_APP && TD_APP.recoverFromArchive) ? TD_APP.recoverFromArchive(PULL_KEY) : 0; } catch (e2) { n = 0; }
        try { localStorage.removeItem(PULL_KEY); } catch (e3) { }
        if (n) {
          try { if (window.TD_APP && TD_APP.save) TD_APP.save(); } catch (e4) { }
        }
        return { ok: true, n: n, savedAt: Number(obj && obj.t) || 0 };
      }).catch(function (e) {
        return { ok: false, err: String((e && (e.message || e)) || '云端读取失败').slice(0, 80) };
      });
    });
  }

  function status() {
    var s = readState();
    return { at: Number(s.at) || 0, ok: !!s.ok, bytes: Number(s.bytes) || 0, err: String(s.err || '') };
  }

  /* 除了答题之后的定时备份，再挂三个「容易漏」的时机：
     网络刚恢复、页面要关、切到后台。这三个时刻往往是「刚做完一批题」的边界，
     不补一次，用户关掉页面就只剩本机那份。 */
  function hookTriggers() {
    try {
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('online', function () { backupNow('online'); });
        window.addEventListener('pagehide', function () { backupNow('pagehide'); });
      }
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'hidden') backupNow('hidden');
        });
      }
      /* 打开页面 20 秒后自查：上次备份超过 30 分钟就补一次，
         防止「页面一直开着、只是没再答题」导致备份停在几天前。 */
      setTimeout(function () {
        var s = readState();
        if (!s.at || Date.now() - Number(s.at) > 30 * 60 * 1000) backupNow('boot');
      }, 20000);
    } catch (e) { }
  }

  /* 未登录兜底：自动建一个匿名账号
     场景：绝大多数人不注册，「登录后可备份」就等于一个永远不亮的开关；
     本机 5MB 一满、或者随手清个浏览器数据，答案照样没。
     做法：页面稳定 40 秒后，若还没登录、本机也已经有过作答，就用 Supabase
     的免确认注册建一个匿名账号（随机邮箱 + 随机密码，密码只存本机），
     拿到会话后自动走现有账号同步通道。用户自己注册后，同步会把本机状态
     推到新账号，答案不会因为匿名账号变孤儿。 */
  var ANON_KEY = 'tdsat_anon_acct_v1';
  var ANON_STATE = 'tdsat_anon_state_v1';
  var ANON_DELAY = 6000;
  /* 建号只在“有作答”时发生；失败由 anonBoot 内部按 ANON_RETRY 退避。 */
  var anonKick = null;
  function kickAnon() {
    if (anonKick) return;
    try { anonKick = setTimeout(function () { anonKick = null; anonBoot(); }, 5000); } catch (e) { anonKick = null; }
  }
  /* 失败只退避 5 分钟：一次网络抖动不该让用户整天没有云端账号。 */
  var ANON_RETRY = 45 * 1000;

  function rnd(n) {
    var abc = 'abcdefghijkmnpqrstuvwxyz23456789', s = '', i;
    for (i = 0; i < n; i += 1) s += abc.charAt(Math.floor(Math.random() * abc.length));
    return s;
  }
  function hasSession() {
    try {
      var a = JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null');
      if (!a || !a.access) return false;
      var exp = Number(a.expiresAt) || 0;
      return !exp || exp > Date.now() - 60000;
    } catch (e) { return false; }
  }
  function anonState() {
    try { return JSON.parse(localStorage.getItem(ANON_STATE) || '{}') || {}; } catch (e) { return {}; }
  }

  function anonBoot() {
    if (hasSession()) return Promise.resolve({ ok: false, hasAccount: true });
    var S = window.TDSUPA || window.TDSupa;
    if (!S || !S.signUpPassword || !S.signInPassword) return Promise.resolve({ ok: false, noSdk: true });
    var A = window.TD_APP, n = 0;
    try { n = (A && A.countAnswers) ? A.countAnswers(A.state) : 0; } catch (e) { n = 0; }
    if (!n) return Promise.resolve({ ok: false, empty: true });
    var st = anonState();
    if (!st.ok && st.at && Date.now() - Number(st.at) < ANON_RETRY) return Promise.resolve({ ok: false, throttled: true });
    var acc = null;
    try { acc = JSON.parse(localStorage.getItem(ANON_KEY) || 'null'); } catch (e) { }
    var p, failMsg = '';
    var fail = function (e) {
      failMsg = String((e && (e.code || e.message || e.error_description)) || e || '未知原因').slice(0, 60);
      return false;
    };
    if (acc && acc.email && acc.pass) {
      p = Promise.resolve(S.signInPassword(acc.email, acc.pass)).then(function () { return true; }, fail);
    } else {
      acc = { email: 'anon.' + rnd(14) + '@example.com', pass: 'Td' + rnd(18) + '9x', at: Date.now() };
      p = Promise.resolve(S.signUpPassword(acc.email, acc.pass, '云端备份')).then(function () { return true; }, fail);
    }
    return p.then(function (ok) {
      try {
        if (ok) {
          localStorage.setItem(ANON_KEY, JSON.stringify(acc));
          localStorage.setItem(ANON_STATE, JSON.stringify({ at: Date.now(), ok: true, email: acc.email }));
          /* 建号成功后顺手把「WorkBuddy 通道需登录」的失败状态改写成已备份，
             面板不会再误报“未登录无法备份”。 */
          try { localStorage.setItem('tdsat_ans_cloud_state_v1', JSON.stringify({ at: Date.now(), ok: true, bytes: 0, err: '' })); } catch (e0) { }
          if (window.TDSync && TDSync.notify) TDSync.notify('tdsat_app_v1');
        } else {
          /* 网络抖动（auth/network-request-failed）不该让人等 5 分钟才有下一次机会：
             这类失败把节流起点往前挪，下一次保存后约 15 秒就会重试。 */
          var netFail = /network|timeout|fetch|failed to fetch/i.test(failMsg);
          localStorage.setItem(ANON_STATE, JSON.stringify({
            at: netFail ? Date.now() - ANON_RETRY + 15000 : Date.now(),
            ok: false, err: failMsg
          }));
        }
      } catch (e) { }
      return { ok: ok, err: ok ? '' : failMsg };
    });
  }

  window.TD_ANSWER_CLOUD = {
    session: { ensureUser: ensureUser, reset: resetSession },
    noteSave: noteSave,
    backupNow: backupNow,
    restore: restore,
    status: status,
    PREFIX: PREFIX,
    KEEP_DAYS: KEEP_DAYS,
    hookTriggers: hookTriggers,
    anonBoot: anonBoot,
    anonState: anonState
  };
  hookTriggers();
  try { setTimeout(anonBoot, ANON_DELAY); } catch (e) { }
})();
