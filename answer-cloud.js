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
  var SDK_LOCAL = window.TD_SDK_LOCAL;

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
    /* 只走同源 vendor：CSP 不放行 jsdelivr，CDN 回退是一条永远走不通的死路。 */
    var s = document.createElement('script');
    s.src = SDK_LOCAL; s.async = true;
    s.onload = function () {
      if (window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud) make();
      else finish(false);
    };
    s.onerror = function () { finish(false); };
    document.head.appendChild(s);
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
    /* 用户关掉自动留底后，未登录/匿名会话一律不再上传；真账号同步不受影响。
       三条自动触发（online/pagehide/visibility）都走这里，不能只在 noteSave 拦。 */
    if (reason !== 'manual' && cloudOff() && !realSession()) {
      busy = false;
      return Promise.resolve({ ok: false, off: true });
    }
    return ensureUser().then(function (u) {
      if (!u || !u.id) { busy = false; mark(false, 0, 'needLogin'); armDirtyRetry(); return { ok: false, needLogin: true }; }
      /* 用户刚点「只留本机」时，可能已有一次 12 秒防抖备份排在队列里；
         也可能在匿名建号请求返回之前就关了开关。这里再按账号身份复核一次：
         匿名档案的自动上传一律放弃，已登录本人账号的同步不受影响。 */
      if (reason !== 'manual' && cloudOff() && isAnonUser(u)) {
        busy = false; dirty = false;
        return { ok: false, off: true };
      }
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
    if (cloudOff() && !realSession()) {
      dirty = false;
      if (timer) { clearTimeout(timer); timer = null; }
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      if (dirty) backupNow('auto');
    }, DEBOUNCE);
    /* 答完第一题就排一次建号，比等页面空闲 12 秒更早——
       但只排一次，后续每次保存都调用也不会刷请求。
       用户关掉「云端自动留底」后不再排：这台设备只留本机进度。 */
    try { if (!cloudOff() && !anonState().ok) kickAnon(); } catch (e) { }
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
     做法：页面有作答时，若还没登录，就用 Supabase 的免确认注册建一个匿名账号
     （随机邮箱 + 随机密码，密码只存本机），拿到会话后自动走现有账号同步通道。
     用户自己注册后，同步会把本机状态推到新账号，答案不会因为匿名账号变孤儿。
     节奏：脚本加载 6 秒后先试一次；本机有作答保存时再提前排一次（5 秒）；
     失败按 ANON_RETRY（45 秒）退避，网络类失败约 15 秒后就再试。
     2026-12-08：建号成功会弹一次站内告知（可关闭自动留底），并把开关暴露给设置页；
     关掉之后 noteSave 不再排建号，本机进度照常保存，只是不上云。 */
  var ANON_KEY = 'tdsat_anon_acct_v1';
  var ANON_STATE = 'tdsat_anon_state_v1';
  var CLOUD_OFF_KEY = 'tdsat_cloud_off_v1';
  var ANON_NOTICE_KEY = 'tdsat_anon_notice_v1';
  var ANON_DELAY = 6000;
  /* 「云端自动留底」的用户开关：关掉只影响未登录时的匿名建号与自动上传，
     已登录账号的同步不受影响——那是用户自己的账号，不能因为一个开关静默停掉。 */
  function cloudOff() {
    try { return localStorage.getItem(CLOUD_OFF_KEY) === '1'; } catch (e) { return false; }
  }
  function anonEmail() {
    try {
      var a = JSON.parse(localStorage.getItem(ANON_KEY) || 'null');
      return a && a.email ? String(a.email).toLowerCase() : '';
    } catch (e) { return ''; }
  }
  /* 只拦匿名档案的自动上传：已经登录自己账号的人不能被这个开关静默停掉。 */
  function isAnonUser(u) {
    var em = anonEmail();
    return !!em && !!u && String(u.email || '').toLowerCase() === em;
  }
  function authRecord() {
    try { return JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (e) { return null; }
  }
  /* 当前会话是不是「程序自动建的匿名档案」。不能只看 ANON_KEY：用户后来用真账号
     登录，旧匿名凭据仍留在本机；拿它当依据会把真账号的同步也误停。 */
  function anonOnlySession() {
    try {
      var acc = JSON.parse(localStorage.getItem(ANON_KEY) || 'null');
      var a = authRecord();
      var email = String((a && a.user && a.user.email) || '').toLowerCase();
      return !!(acc && acc.email && email && email === String(acc.email).toLowerCase());
    } catch (e) { return false; }
  }
  /* 真账号（邮箱注册/验证码登录）：关闭自动留底不得影响它。 */
  function realSession() {
    return hasSession() && !anonOnlySession();
  }
  function setCloudOff(on) {
    var persisted = false;
    try {
      if (on) localStorage.setItem(CLOUD_OFF_KEY, '1');
      else localStorage.removeItem(CLOUD_OFF_KEY);
      persisted = cloudOff() === on;
    } catch (e) { persisted = false; }
    /* 本机存储写不进时不能假装关掉了：匿名会话照旧、上传也照旧。 */
    if (!persisted) return cloudOff();
    if (on) {
      /* 关掉时把已排的自动上传取消，避免关完又补传一包。已在途的请求无法撤回，
         但会在上传前再查一次开关。 */
      dirty = false;
      if (timer) { clearTimeout(timer); timer = null; }
      if (dirtyRetry) { clearTimeout(dirtyRetry); dirtyRetry = null; }
      /* 只关 answer-cloud 不够：cloud-account 的档案同步走的是同一条匿名会话。
         退出匿名账号是最干净的停法；凭据留本机，重开还能登录回去。 */
      try {
        var S = window.TDSUPA || window.TDSupa;
        if (anonOnlySession() && S && S.signOut) S.signOut();
      } catch (eO) { }
    } else {
      /* 重新打开：补一次建号/差量上传，不用等下一次保存或下次开页面。
         注意不能只看 anonState().ok：关掉时若把匿名会话 signOut 了，
         state 仍写着 ok，但已经没有 session；只看 state 会永远不补登录，
         用户以为打开了，实际每次备份都报 needLogin。 */
      try { if (!realSession()) kickAnon(); noteSave(); } catch (e) { }
    }
    return cloudOff();
  }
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

  /* 和 drill.js 的 blockingLayerOpen 同一份清单：全站只认这几个「真浮层」，
     宁可漏判也不要多判——把普通卡片当成浮层会让告知永远弹不出来。 */
  function anonNoticeOverlayOpen() {
    try {
      if (document.body && document.body.classList.contains('scratch-on')) return true;
      return !!document.querySelector(
        '#questionNav:not([hidden]),#fbPanel[data-open="1"],' +
        '.td-acct-layer[data-open="1"],.bb-modal-layer:not([hidden]),' +
        '.bb-calc-panel:not([hidden]),#imgImportPanel:not([hidden]),#mwMask:not([hidden])'
      );
    } catch (e) { return false; }
  }

  /* 建匿名账号时的一次性站内告知。
     为什么要有：建号是「用户没点任何按钮」发生的（答题后自动），只在设置页写一行
     不算告知；隐私说明第 226/230 条也承诺了这件事，界面得对得上。
     一次就够：记住 ANON_NOTICE_KEY，之后不再打扰；关掉自动留底也能在这里完成，
     不然用户只能靠 GitHub 私有报告才能停下上传。 */
  function anonNotice() {
    try {
      if (localStorage.getItem(ANON_NOTICE_KEY) === '1') return;
      if (!document || !document.body || !document.createElement) return;
      if (document.getElementById('tdsatAnonNotice')) return;
      /* 叠层只留一层（2026-12-08）：建号可能正好发生在用户开着设置/意见箱/草稿纸时，
         这时再叠一张底部卡片就是两层交互浮层压在一起。等现有浮层关掉再弹，
         最多等 60 秒；等不到就不弹（旗标不写，下次开页面会补一次告知）。 */
      if (anonNoticeOverlayOpen()) {
        var wait = Number(anonNotice.__wait || 0);
        if (wait >= 40) return;
        anonNotice.__wait = wait + 1;
        try { setTimeout(function () { try { anonNotice(); } catch (e) { } }, 1500); } catch (eWait) { }
        return;
      }
      anonNotice.__wait = 0;
      var en = false;
      try {
        if (window.TDI18n && typeof TDI18n.get === 'function') en = TDI18n.get() === 'en';
        else en = /^en/.test(String(localStorage.getItem('tdsat_lang') || ''));
      } catch (eL) { en = false; }
      var box = document.createElement('div');
      box.id = 'tdsatAnonNotice';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      /* 答题页底部有 70px 的固定操作栏（上一题/下一题/题号），卡片直接压上去
         会挡住导航。按底栏实际高度把卡片往上抬，没有底栏就保持 16px。 */
      var lift = 16;
      try {
        var foot = document.querySelector('.drill-footer');
        if (foot) {
          var fr = foot.getBoundingClientRect();
          if (fr.height > 0 && fr.top < window.innerHeight) lift = Math.max(16, Math.round(window.innerHeight - fr.top) + 10);
        }
      } catch (eLift) { }
      box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:' + lift + 'px;z-index:calc(var(--z-float,60) - 1);' +
        'width:min(430px,calc(100vw - 24px));max-width:430px;box-sizing:border-box;padding:12px 14px;border-radius:14px;text-align:left;' +
        'background:rgba(15,23,42,.985);border:1px solid rgba(255,255,255,.14);color:#fff;font:500 13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
        'box-shadow:0 8px 24px rgba(0,0,0,.28)';
      var msg = document.createElement('div');
      msg.textContent = en
        ? 'Answers on this device back up to an anonymous cloud profile. Its email is generated by the app and never receives mail. You can stop this in Settings → Practice, or right here.'
        : '这台设备的作答会自动备份到一个匿名云端档案。邮箱由程序生成、不收也不发信。可在「设置 → 练习」里管理，也可以现在直接停掉。';
      box.appendChild(msg);
      var bar = document.createElement('div');
      bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:10px';
      var btn = function (label, primary) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.style.cssText = 'flex:1 1 auto;min-height:38px;padding:0 12px;border-radius:10px;cursor:pointer;font:600 13px/1 inherit;' +
          (primary ? 'border:1px solid rgba(255,255,255,.34);background:rgba(255,255,255,.14);color:#fff' : 'border:1px solid transparent;background:transparent;color:rgba(255,255,255,.82)');
        return b;
      };
      var offBtn = btn(en ? 'Keep local only' : '只留本机', false);
      var okBtn = btn(en ? 'Got it' : '知道了', true);
      var link = document.createElement('a');
      link.href = 'privacy.html';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = en ? 'Privacy notice' : '隐私说明';
      link.style.cssText = 'flex:1 1 auto;min-height:38px;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.82);font:600 13px/1 inherit;text-decoration:none';
      var close = function () {
        try { localStorage.setItem(ANON_NOTICE_KEY, '1'); } catch (eS) { }
        try { box.remove(); } catch (eR) { if (box.parentNode) box.parentNode.removeChild(box); }
      };
      offBtn.onclick = function () {
        var offNow = setCloudOff(true);
        if (!offNow) {
          msg.textContent = en
            ? 'Couldn’t save this setting: device storage is not writable. Cloud backup is still on; free up space and try again.'
            : '设置没保存：本机存储不可写。云端自动留底仍是开着的，请清出空间后再试。';
          return;
        }
        /* 已经建出来的匿名档案不再续传；本机答案一条不动，需要删档案走隐私说明里的入口。 */
        try {
          msg.textContent = en
            ? 'Automatic cloud backup is off. Your answers stay on this device; you can turn it back on in Settings → Practice.'
            : '已关闭云端自动留底，作答只留在这台设备；想恢复可在「设置 → 练习」里打开。';
          bar.textContent = '';
          var doneBtn = btn(en ? 'OK' : '好', true);
          doneBtn.onclick = close;
          bar.appendChild(doneBtn);
        } catch (eU) { close(); }
        try { localStorage.setItem(ANON_NOTICE_KEY, '1'); } catch (eS2) { }
      };
      okBtn.onclick = close;
      bar.appendChild(offBtn); bar.appendChild(okBtn); bar.appendChild(link);
      box.appendChild(bar);
      document.body.appendChild(box);
    } catch (e) { }
  }

  /* 未登录模考作答数：看所有模式的会话存档，只数真正填过的题。
     空会话（刚点开始、一题没答）不算，避免为了空白卷子建云档案。 */
  function examAnswerCount() {
    var c = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || !/^tdsat_exam_suite_session_v1(?:@|$)/.test(k)) continue;
        var s = null;
        try { s = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { s = null; }
        if (!s || !s.answers || typeof s.answers !== 'object') continue;
        for (var q in s.answers) {
          if (!Object.prototype.hasOwnProperty.call(s.answers, q)) continue;
          var a = s.answers[q];
          if (a && a.v != null && a.v !== '') c++;
        }
      }
    } catch (e) { }
    return c;
  }
  function anonBoot() {
    if (hasSession()) return Promise.resolve({ ok: false, hasAccount: true });
    if (cloudOff()) return Promise.resolve({ ok: false, off: true });
    var S = window.TDSUPA || window.TDSupa;
    if (!S || !S.signUpPassword || !S.signInPassword) return Promise.resolve({ ok: false, noSdk: true });
    var A = window.TD_APP, n = 0;
    try { n = (A && A.countAnswers) ? A.countAnswers(A.state) : 0; } catch (e) { n = 0; }
    /* 模考页没有 TD_APP（作答存在 tdsat_exam_suite_session_v1@<mode>），
       只看练习作答会让模考永远建不了匿名档案、也就不会备份。 */
    if (!n) n = examAnswerCount();
    if (!n) return Promise.resolve({ ok: false, empty: true });
    var st = anonState();
    if (!st.ok && st.at && Date.now() - Number(st.at) < ANON_RETRY) return Promise.resolve({ ok: false, throttled: true });
    var acc = null;
    try { acc = JSON.parse(localStorage.getItem(ANON_KEY) || 'null'); } catch (e) { }
    var p, failMsg = '', isNew = !(acc && acc.email && acc.pass);
    var fail = function (e) {
      failMsg = String((e && (e.code || e.message || e.error_description)) || e || '未知原因').slice(0, 60);
      return false;
    };
    if (acc && acc.email && acc.pass) {
      p = Promise.resolve(S.signInPassword(acc.email, acc.pass)).then(function () { return true; }, fail);
    } else {
      acc = { email: 'anon.' + rnd(14) + '@example.com', pass: 'Td' + rnd(18) + '9x', at: Date.now() };
      /* 只有「新建」这次要告知用户，重新登录本机已有匿名账号不用再弹。 */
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
          if (isNew) { try { anonNotice(); } catch (eN) { } }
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
    anonState: anonState,
    /* 设置页「云端自动留底」开关用：未登录时是否允许自动建匿名档案并上传。 */
    cloudOff: cloudOff,
    setCloudOff: setCloudOff
  };
  hookTriggers();
  try { setTimeout(anonBoot, ANON_DELAY); } catch (e) { }
})();
