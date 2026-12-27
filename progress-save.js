/* TD SAT Math · explicit progress archive (save / restore)
   ------------------------------------------------------------------
   The app already auto-persists answers in `tdsat_app_v1`. This module adds a
   SEPARATE, user-visible archive slot with three properties the live state
   does not have:

   1. VERSION    – every snapshot carries a schema version + producer id.
   2. INSPECTION – a snapshot is validated before it is ever restored.
   3. NO-CLOBBER – a corrupt / foreign / version-mismatched archive is NEVER
                   overwritten by autosave or manual save, so an existing
                   progress record cannot be silently destroyed.

   Restore merges the snapshot back into the live state newest-answer-wins;
   it never replaces the whole state blob. After a successful restore the
   caller navigates to the archived section/question, so all in-memory state
   is rebuilt from disk on the next page load.
*/
(function () {
  'use strict';
  var A = window.TD_APP;
  if (!A) return;

  var KEY = 'tdsat_progress_save_v1';
  var LIVE = 'tdsat_app_v1';
  var VERSION = 1;
  var PRODUCER = 'tdsat-bluebook';
  /* 旧存档可能把 correct 写成字符串：'false' 是 truthy，不能算答对。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isRightFlag(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  /* 存档摘要只统计真实可恢复的作答：v 是对象/数组时 String() 会得到
     "[object Object]"，旧实现把这种坏记录算成「已答」，恢复后却是空白。 */
  function hasAnswer(a) {
    /* 存档/live 里的 answers[qid] 可能是旧版写下的裸字符串或数字；只读 a.v
       会把它们全算成未作答，摘要显示 0/…，但恢复时又能恢复出来。 */
    if (typeof a === 'string' || (typeof a === 'number' && isFinite(a))) return String(a).trim() !== '';
    if (!a || a.v == null || typeof a.v === 'boolean' || typeof a.v === 'object' || typeof a.v === 'function') return false;
    return String(a.v).trim() !== '';
  }

  function readRaw() {
    try { var s = localStorage.getItem(KEY); return s == null ? null : s; }
    catch (e) { return null; }
  }
  function readLive() {
    try {
      var d = JSON.parse(localStorage.getItem(LIVE) || '{}');
      return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
    } catch (e) { return {}; }
  }
  /* cursor 可能被云端合并/旧版写成对象/数组/NaN：直接 +1 会得到
     "[object Object]1"/NaN，位置写进存档后 inspect 判 corrupt，手动存档从此
     被永久锁死。统一归一成非负整数。 */
  function cursorNum(v) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  /* ---------- inspect: classify the archive into one of four states ------- */
  /* 题库是懒加载的：开机那一瞬 CATALOG 还是空的，这时任何「板块不存在」的判断
     都是假警报——坏档会被误判成救不回来，顶栏永久挂红字、自动存档永久停摆。
     所以只要题库还没就绪，就先报 loading，等题库到了再判。 */
  function appReady() {
    try { return !!(A && A.CATALOG && Object.keys(A.CATALOG).length && A.SECS && A.SECS.length); }
    catch (e) { return false; }
  }
  /* CATALOG 可能是按需加载的：答题深链只带当前单元，记录页只带涉及单元。
     这种情况下「存档里的板块不在这台机器的 CATALOG 里」只说明它来自别的
     板块，不能判坏档；否则开机自修会把别的单元作答当垃圾丢掉。全量目录
     （落地页 / 全册页）才允许做板块存在性与题号上限校验。 */
  function catalogComplete() {
    try {
      if (typeof window !== 'undefined' && window.__TD_CATALOG_FULL === false) return false;
      if (!A || !A.CATALOG || !A.SECS || !A.SECS.length) return false;
      for (var i = 0; i < A.SECS.length; i++) if (!A.CATALOG[A.SECS[i]]) return false;
      return true;
    } catch (e) { return false; }
  }
  /* 存档解析结果按原始串缓存：发一次答案会触发 autosave 的 canWrite + snapshot + 写完校验
     共三次 inspect，每次都解析 60KB 并重建 1200+ 题摘要；缓存后只有存档串真的变了才重算。 */
  var inspRaw = null, inspVal = null;
  function cloneInspect(v) {
    var o = {};
    Object.keys(v).forEach(function (k) { o[k] = v[k]; });
    if (v.position) o.position = { sec: v.position.sec, n: v.position.n };
    if (v.summary) o.summary = {
      total: v.summary.total, answered: v.summary.answered, unanswered: v.summary.unanswered,
      correct: v.summary.correct, percent: v.summary.percent
    };
    return o;
  }
  function inspect() {
    var raw = readRaw();
    if (raw != null && !appReady()) return { status: 'loading' };
    if (raw == null) { inspRaw = null; inspVal = null; return { status: 'absent' }; }
    if (raw === inspRaw && inspVal) return cloneInspect(inspVal);
    var v = inspectRaw(raw);
    inspRaw = raw; inspVal = v;
    return cloneInspect(v);
  }
  function inspectRaw(raw) {
    var d;
    try { d = JSON.parse(raw); }
    catch (e) { return { status: 'corrupt', reason: '存档内容不是有效的 JSON' }; }
    if (!d || typeof d !== 'object' || Array.isArray(d))
      return { status: 'corrupt', reason: '存档结构无效' };
    if (d.producer !== PRODUCER)
      return { status: 'corrupt', reason: '存档来自其他应用' };
    /* version / savedAt / position.n 可能被云端合并或旧版写成数字字符串
       （"1"、"1700…"、"3"）。严格 typeof 会把其实可恢复的存档判 corrupt，
       手动恢复被永久锁死；这里统一转数字并校验，返回值也用归一后的数字。 */
    /* 布尔不是版本/时间：version:true 会被 Number 成合法的 1，
       savedAt:true 变成 1970，坏存档会被误判成可恢复。 */
    if (typeof d.version === 'boolean' || typeof d.savedAt === 'boolean')
      return { status: 'corrupt', reason: '存档版本/时间不是数字' };
    var version = Number(d.version), savedAt = Number(d.savedAt);
    if (!isFinite(version) || !d.savedAt || !isFinite(savedAt) || savedAt <= 0 ||
        !d.position || typeof d.position !== 'object' ||
        !d.sections || typeof d.sections !== 'object' || Array.isArray(d.sections))
      return { status: 'corrupt', reason: '存档缺少必要字段' };
    if (version !== VERSION)
      return { status: 'version-mismatch', found: version, expected: VERSION, savedAt: savedAt };
    var p = d.position;
    /* 旧存档的 position.sec 可能还是迁移前的板块 id（2.6.T17 等）：
       不 resolveSec 会把它判成「板块已不存在」，老存档永远恢复不了。 */
    var psec = p.sec && A.resolveSec ? A.resolveSec(p.sec) : p.sec;
    var knownSec = !!(psec && A.CATALOG && A.CATALOG[psec]);
    /* 目录不全时只校验结构，不校验板块是否存在；否则跨单元存档会被误杀。 */
    if (!psec || (!knownSec && catalogComplete()))
      return { status: 'corrupt', reason: '存档指向的板块已不存在' };
    var pn = Number(p.n);
    if (typeof p.n === 'boolean' || !isFinite(pn) || Math.floor(pn) !== pn || pn < 1)
      return { status: 'corrupt', reason: '存档的题目位置超出范围' };
    if (knownSec && pn > (A.CATALOG[psec].length || 1))
      return { status: 'corrupt', reason: '存档的题目位置超出范围' };

    // summary from the archive itself, not from live state
    /* 旧存档的 section key 可能是迁移前 id：摘要也要先 resolve，否则老存档
       明明能恢复作答，面板却显示「已答 0 / 未答全部」。 */
    var archiveAns = {};
    Object.keys(d.sections).forEach(function (sid) {
      var sidN = A.resolveSec ? A.resolveSec(sid) : sid;
      if (!A.CATALOG[sidN]) return;
      var ans = (d.sections[sid] || {}).answers;
      if (!ans || typeof ans !== 'object' || Array.isArray(ans)) return;
      if (!archiveAns[sidN]) archiveAns[sidN] = {};
      Object.keys(ans).forEach(function (qid) {
        if (!(qid in archiveAns[sidN])) archiveAns[sidN][qid] = ans[qid];
      });
    });
    var total = 0, answered = 0, correct = 0;
    A.SECS.forEach(function (s) {
      var list = A.CATALOG[s] || [], ans = archiveAns[s] || {};
      total += list.length;
      list.forEach(function (q) {
        var a = ans[q.id];
        if (hasAnswer(a)) {
          answered++; if (isRightFlag(a.correct)) correct++;
        }
      });
    });
    return {
      status: 'ok', version: version, savedAt: savedAt,
      position: { sec: psec, n: pn },
      summary: {
        total: total, answered: answered, unanswered: total - answered, correct: correct,
        percent: total ? Math.round(answered / total * 100) : 0
      }
    };
  }

  /* ---------- snapshot: copy live progress into the archive -------------- */
  function snapshot() {
    var live = readLive();
    /* 数组的 typeof 也是 object：sections 是 [] 时会被当成正常容器，
       没有 last 的存档会因为 secs[fallback] 是 undefined 直接 TypeError；
       有 last 时又会把 [] 原样写进存档，JSON 里所有板块全丢。 */
    var secs = live.sections && typeof live.sections === 'object' && !Array.isArray(live.sections) ? live.sections : {};
    Object.keys(secs).forEach(function (sid) {
      var st = secs[sid];
      if (!st || typeof st !== 'object' || Array.isArray(st)) secs[sid] = { answers: {}, marks: {}, cursor: 0 };
      else {
        st.cursor = cursorNum(st.cursor);
        st.submitted = isRightFlag(st.submitted);
        if (!st.answers || typeof st.answers !== 'object' || Array.isArray(st.answers)) st.answers = {};
        if (!st.marks || typeof st.marks !== 'object' || Array.isArray(st.marks)) st.marks = {};
      }
    });
    /* 旧板块 id 可能还留在 last.sec（app-core 的迁移只在页面加载时跑）：
       不先 resolveSec 就判 CATALOG，会把存档位置错落到第一个板块。 */
    var lastSec = live.last && live.last.sec && A.resolveSec ? A.resolveSec(live.last.sec) : (live.last && live.last.sec);
    var last = live.last && lastSec && A.CATALOG[lastSec]
      ? { sec: lastSec, qid: live.last.qid, ts: live.last.ts } : null;
    var pos;
    if (last) {
      var n = cursorNum((A.secState(last.sec, false) || {}).cursor);
      var len = (A.CATALOG[last.sec] || []).length || 1;
      pos = { sec: last.sec, n: Math.max(1, Math.min(len, n + 1)) };
    } else {
      /* No `last` yet (never navigated, or only imported answers). Fall back
         to the first section holding an answer, then the first section at all.
         NEVER write position:null — inspect() would mark the new archive as
         corrupt and every subsequent autosave/manual save would be blocked. */
      var fallback = null, fallbackKey = null;
      for (var sid in secs) {
        if (!Object.prototype.hasOwnProperty.call(secs, sid)) continue;
        /* 旧板块 id 也要先 resolve，否则只有旧板块作答、没有 last 时，
           存档位置会错落到 A.SECS[0]。 */
        var sidN = A.resolveSec ? A.resolveSec(sid) : sid;
        if (!A.CATALOG[sidN]) continue;
        var ans = secs[sid].answers || {};
        if (Object.keys(ans).length) { fallback = sidN; fallbackKey = sid; break; }
        if (!fallback) { fallback = sidN; fallbackKey = sid; }
      }
      if (!fallback) fallback = A.SECS && A.SECS.length ? A.SECS[0] : null;
      if (!fallback) return { status: 'no-progress', reason: '题库尚未就绪，无法创建存档' };
      var fdata = secs[fallbackKey] || {};
      pos = { sec: fallback, n: Math.max(1, Math.min((A.CATALOG[fallback] || []).length || 1, cursorNum(fdata.cursor) + 1)) };
    }

    var total = 0, answered = 0, correct = 0;
    A.SECS.forEach(function (s) {
      var list = A.CATALOG[s] || [], ans = (secs[s] || {}).answers || {};
      total += list.length;
      list.forEach(function (q) {
        var a = ans[q.id];
        if (hasAnswer(a)) {
          answered++; if (isRightFlag(a.correct)) correct++;
        }
      });
    });
    var d = {
      producer: PRODUCER,
      version: VERSION,
      savedAt: Date.now(),
      position: pos,
      sections: secs,
      summary: { total: total, answered: answered, unanswered: total - answered, correct: correct,
        percent: total ? Math.round(answered / total * 100) : 0 }
    };
    var rawOut = JSON.stringify(d);
    localStorage.setItem(KEY, rawOut);
    if (window.TDSync) try { window.TDSync.notify(KEY); } catch (e) { console.warn('同步通知未生效', e); }
    var out = {
      status: 'ok', version: VERSION, savedAt: d.savedAt,
      position: { sec: pos.sec, n: pos.n },
      summary: { total: total, answered: answered, unanswered: total - answered, correct: correct,
        percent: total ? Math.round(answered / total * 100) : 0 }
    };
    inspRaw = rawOut; inspVal = out;
    return cloneInspect(out);
  }

  /* ---------- save guards: never clobber a bad archive ------------------- */
  function canWrite() {
    var st = inspect();
    return st.status === 'absent' || st.status === 'ok';
  }
  var lastErr = '';
  var timer = null;
  function autosave() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      if (!canWrite()) return;           // corrupt / mismatched archive is protected
      try { snapshot(); } catch (e) { console.warn('自动存档失败', e); }
    }, 700);
  }
  function manualSave() {
    if (!canWrite()) {
      return { ok: false, status: inspect().status };
    }
    try {
      var st = snapshot();
      if (st && st.status === 'no-progress') {
        lastErr = st.reason || '暂无可保存的进度';
        return { ok: false, status: 'no-progress', reason: lastErr };
      }
      if (!st || st.status !== 'ok') {
        lastErr = '存档写入后校验未通过：' + ((st && st.status) || '未知');
        return { ok: false, status: st ? st.status : 'write-failed', reason: lastErr };
      }
      lastErr = '';
      return { ok: true, state: st };
    }
    catch (e) {
      lastErr = String(e);
      return { ok: false, status: 'write-failed', reason: lastErr };
    }
  }

  /* ---------- restore: merge newest answers back into live state --------- */
  function restore() {
    var st = inspect();
    if (st.status !== 'ok') return { ok: false, status: st.status };
    var d;
    try { d = JSON.parse(readRaw()); }
    catch (e) { return { ok: false, status: 'corrupt' }; }
    var live = readLive();
    /* typeof [] 也是 object：本机 sections 是数组时，合并结果全挂成数组的自定义属性，
       JSON.stringify 一写就只剩 []，恢复看起来成功、实际整份作答被吞。 */
    if (!live.sections || typeof live.sections !== 'object' || Array.isArray(live.sections)) live.sections = {};

    Object.keys(d.sections).forEach(function (sid) {
      var snap = d.sections[sid] || {};
      /* 旧存档的 section key 可能也是迁移前 id：先归一再合并，别让老存档的
         作答因为「未知板块」被整段丢掉。 */
      var sidN = A.resolveSec ? A.resolveSec(sid) : sid;
      /* 全量目录下未知板块一律忽略；按需加载的页面上它只是还没到，先原样
         合并进本机，等跳到该板块再校验。绝不能因为当前没加载就丢掉恢复的作答。 */
      if (!sidN || sidN === '__proto__' || sidN === 'constructor' || sidN === 'prototype') return;
      if (!A.CATALOG[sidN] && catalogComplete()) return;
      var cur = live.sections[sidN];
      if (!cur || typeof cur !== 'object' || Array.isArray(cur)) cur = { answers: {}, marks: {}, cursor: 0 };
      /* 本机 answers/marks 也可能是字符串（旧版/云端覆盖）：只判 undefined/数组
         会漏掉字符串，恢复合并时 cur.answers[qid]= 直接 TypeError 或静默丢答案。 */
      if (!cur.answers || typeof cur.answers !== 'object' || Array.isArray(cur.answers)) cur.answers = {};
      if (!cur.marks || typeof cur.marks !== 'object' || Array.isArray(cur.marks)) cur.marks = {};

      var sa = snap.answers && typeof snap.answers === 'object' && !Array.isArray(snap.answers) ? snap.answers : {};
      Object.keys(sa).forEach(function (qid) {
        var incoming = sa[qid], existing = cur.answers[qid];
        /* 存档里的 answers[qid] 可能是 null、裸字符串或数字（云端合并/旧版）：
           本机已有作答时 `incoming.ts` 会对 null 直接 TypeError，整次恢复崩掉；
           裸值也按 app-core 的口径恢复成 {v,ts}，别把原始值写进 live。 */
        if (incoming == null || (typeof incoming === 'object' && Array.isArray(incoming))) return;
        if (typeof incoming !== 'object') {
          if (typeof incoming !== 'string' && !(typeof incoming === 'number' && isFinite(incoming))) return;
          incoming = { v: String(incoming), ts: 0 };
        }
        /* 对象条目的 v 也可能是对象/数组：恢复后不重新加载页面时，输入框会直接
           显示 [object Object]。坏值不能归一成空串再写回：存档 ts 为 0 时会
           把本机一条有效的旧作答覆盖成空答案。直接跳过这条坏记录。 */
        if (typeof incoming.v === 'string') { /* ok */ }
        else if (typeof incoming.v === 'number' && isFinite(incoming.v)) incoming.v = String(incoming.v);
        else return;
        incoming.ts = Number.isFinite(Number(incoming.ts)) ? Number(incoming.ts) : 0;
        // newest timestamp wins; equal timestamps are the same record
        if (!existing || (Number(incoming.ts) || 0) >= (Number(existing.ts) || 0))
          cur.answers[qid] = incoming;
      });
      /* 错题台账也要跟着搬：存档里 wrongLog 记着「当初答错的那个答案」，
         恢复只合并 answers 的话，已订正的题会变成「从没错过」——错题本上凭空消失。
         与板块迁移（app-core normalize）同一口径：按 ts 新者优先，只加不删。 */
      var sw = snap.wrongLog && typeof snap.wrongLog === 'object' && !Array.isArray(snap.wrongLog) ? snap.wrongLog : {};
      if (!cur.wrongLog || typeof cur.wrongLog !== 'object' || Array.isArray(cur.wrongLog)) cur.wrongLog = {};
      Object.keys(sw).forEach(function (qid) {
        var wIn = sw[qid], wCur = cur.wrongLog[qid];
        /* wrongLog 条目同样可能是 null/裸值/对象 v：原样写回 live 会让
           错题本把 String({}) 变成「[object Object]」幽灵卡。只收字符串/数字。 */
        var wv = wIn && typeof wIn === 'object' && !Array.isArray(wIn) ? wIn.v : wIn;
        if (typeof wv !== 'string' && !(typeof wv === 'number' && isFinite(wv))) return;
        if (!String(wv).trim()) return;
        wIn = { v: typeof wv === 'number' ? String(wv) : wv,
          ts: Number.isFinite(Number(wIn && wIn.ts)) ? Number(wIn.ts) : 0 };
        if (!wCur || wIn.ts >= (Number(wCur && wCur.ts) || 0)) cur.wrongLog[qid] = wIn;
      });
      var sm = snap.marks && typeof snap.marks === 'object' && !Array.isArray(snap.marks) ? snap.marks : {};
      Object.keys(sm).forEach(function (qid) {
        if (!(qid in cur.marks)) cur.marks[qid] = sm[qid];
      });
      if ((Number(snap.cursor) || 0) > (Number(cur.cursor) || 0)) cur.cursor = Number(snap.cursor) || 0;
      if (isRightFlag(snap.submitted) && !isRightFlag(cur.submitted)) {
        cur.submitted = true;
        if (snap.submittedAt) cur.submittedAt = snap.submittedAt;
      }
      live.sections[sidN] = cur;
    });
    live.last = { sec: st.position.sec, qid: null, ts: Date.now() };
    /* Safari 无痕/配额满/只读存储时 setItem 会抛：旧实现让异常直接冲出
       restore()，调用方的恢复按钮只看到一次未捕获错误，存档还留着但本机
       一个字节没写，用户也不知道是存储不可写。这里变成明确的 write-failed，
       存档原样保留，调用方可提示并让用户导出/换浏览器。 */
    try { localStorage.setItem(LIVE, JSON.stringify(live)); }
    catch (e) { console.warn('恢复存档写入本地存储失败', e); return { ok: false, status: 'write-failed' }; }
    if (window.TDSync) try { window.TDSync.notify(LIVE); } catch (e) { console.warn('同步通知未生效', e); }
    return { ok: true, position: st.position };
  }

  function discard() {
    try { localStorage.removeItem(KEY); return true; }
    catch (e) { return false; }
  }

  /* ---------- repair: 把坏存档就地修好，而不是永久挂「存档异常」 ------ */
  /* 为什么需要：存档只要有一条包装字段坏掉（position 指到不存在的板块、
     云端合并把 version 写成字符串或布尔、sections 变成数组），inspect() 就判
     corrupt，canWrite() 从此 false —— 自动存档再也不写，用户顶栏永久挂一条
     「存档异常 · 自动备份已接管」，而且这一刻起本机就少了第二份备份。
     坏的是外壳，里头 answers/marks/wrongLog 往往完好，所以这里只修外壳：
     板块 id 走 resolveSec、类型归一、位置重算，作答一条不丢；修不了（不是
     自己的存档 / 不是 JSON）就不动它，宁可不修也不覆盖。 */
  var BAD_PREFIX = 'tdsat_progress_save_v1_bad_';
  var REPAIR_LIMIT = 300 * 1024;   /* 坏档留底只留小份，别把配额挤爆 */
  function pruneBadCopies(keep) {
    try {
      var ks = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(BAD_PREFIX) === 0) ks.push(k);
      }
      ks.sort();
      while (ks.length > keep) localStorage.removeItem(ks.shift());
    } catch (e) { }
  }
  function normalizeSection(st) {
    if (!st || typeof st !== 'object' || Array.isArray(st)) st = {};
    var out = {};
    out.answers = st.answers && typeof st.answers === 'object' && !Array.isArray(st.answers) ? st.answers : {};
    out.marks = st.marks && typeof st.marks === 'object' && !Array.isArray(st.marks) ? st.marks : {};
    out.wrongLog = st.wrongLog && typeof st.wrongLog === 'object' && !Array.isArray(st.wrongLog) ? st.wrongLog : {};
    out.cursor = cursorNum(st.cursor);
    out.completed = isRightFlag(st.completed);
    out.submitted = isRightFlag(st.submitted);
    if (st.submittedAt && isFinite(Number(st.submittedAt))) out.submittedAt = Number(st.submittedAt);
    return out;
  }
  function countAnswersIn(secs) {
    var n = 0;
    Object.keys(secs || {}).forEach(function (sid) {
      var a = (secs[sid] || {}).answers || {};
      Object.keys(a).forEach(function (q) { if (hasAnswer(a[q])) n++; });
    });
    return n;
  }
  function repair() {
    var st = inspect();
    if (st.status === 'absent' || st.status === 'ok') return { ok: true, status: st.status, repaired: false };
    /* 题库没就绪就动手，会把「暂时不认识的板块 id」当垃圾丢掉，还可能把
       同一份坏档反复留底好几遍。等就绪再修，一条作答都不丢。 */
    if (!appReady()) return { ok: false, status: 'not-ready', repaired: false };
    /* 目录不全时不要修：会把「暂时没加载」的板块当成已下线，连同作答一起丢。 */
    if (!catalogComplete()) return { ok: false, status: 'not-ready', repaired: false };
    var raw = readRaw();
    if (raw == null) return { ok: true, status: 'absent', repaired: false };
    var d = null;
    try { d = JSON.parse(raw); } catch (e) { d = null; }
    /* 别的应用的存档：不是我们的东西，一个字都不碰。 */
    if (d && d.producer && d.producer !== PRODUCER) return { ok: false, status: 'foreign', repaired: false };
    /* 比本版本还新的存档：可能是新版本写的，降级会丢字段，不修。 */
    if (d && typeof d.version !== 'boolean' && isFinite(Number(d.version)) && Number(d.version) > VERSION) {
      return { ok: false, status: 'newer-version', repaired: false };
    }
    /* 坏档留底：修之前先存一份，配额紧张的机器只留最近两份小档。 */
    try {
      if (raw.length <= REPAIR_LIMIT) {
        localStorage.setItem(BAD_PREFIX + Date.now(), raw);
        pruneBadCopies(2);
      }
    } catch (eBad) { }
    var live = readLive();
    var liveSecs = live.sections && typeof live.sections === 'object' && !Array.isArray(live.sections) ? live.sections : {};
    var oldSecs = d && d.sections && typeof d.sections === 'object' && !Array.isArray(d.sections) ? d.sections : null;
    var fixed = {}, dropped = [];
    if (oldSecs) {
      Object.keys(oldSecs).forEach(function (sid) {
        var sidN = A.resolveSec ? A.resolveSec(sid) : sid;
        if (!A.CATALOG || !A.CATALOG[sidN]) { dropped.push(sid); return; }
        var mine = normalizeSection(oldSecs[sid]);
        var cur = fixed[sidN];
        if (!cur) { fixed[sidN] = mine; return; }
        /* 新旧 id 撞到同一板块：合并不是覆盖。 */
        Object.keys(mine.answers).forEach(function (q) {
          if (!(q in cur.answers) || (Number(mine.answers[q] && mine.answers[q].ts) || 0) >= (Number(cur.answers[q] && cur.answers[q].ts) || 0))
            cur.answers[q] = mine.answers[q];
        });
        Object.keys(mine.marks).forEach(function (q) { if (!(q in cur.marks)) cur.marks[q] = mine.marks[q]; });
        Object.keys(mine.wrongLog).forEach(function (q) { if (!(q in cur.wrongLog)) cur.wrongLog[q] = mine.wrongLog[q]; });
        cur.cursor = Math.max(cur.cursor, mine.cursor);
      });
    }
    /* 存档里一条作答都拾不回来（不是 JSON / sections 是数组）：用本机主状态
       重建外壳——作答本来就在主状态里，存档只是第二份副本。 */
    var fromLive = false;
    if (!countAnswersIn(fixed) && countAnswersIn(liveSecs) > 0) {
      Object.keys(liveSecs).forEach(function (sid) {
        var sidN = A.resolveSec ? A.resolveSec(sid) : sid;
        if (!A.CATALOG || !A.CATALOG[sidN]) return;
        fixed[sidN] = normalizeSection(liveSecs[sid]);
      });
      fromLive = true;
    }
    if (!Object.keys(fixed).length) return { ok: false, status: 'corrupt', repaired: false, reason: '没有可修复的板块' };
    var pos = d && d.position && typeof d.position === 'object' && !Array.isArray(d.position) ? d.position : null;
    var psec = pos && pos.sec && A.resolveSec ? A.resolveSec(pos.sec) : (pos && pos.sec);
    if (!psec || !A.CATALOG || !A.CATALOG[psec]) {
      psec = null;
      Object.keys(fixed).forEach(function (sid) {
        if (psec) return;
        if (Object.keys(fixed[sid].answers || {}).length) psec = sid;
      });
      if (!psec) psec = Object.keys(fixed)[0];
    }
    var len = (A.CATALOG && A.CATALOG[psec] ? A.CATALOG[psec].length : 0) || 1;
    var pn = pos ? Number(pos.n) : 1;
    if (!isFinite(pn) || Math.floor(pn) !== pn || pn < 1 || pn > len) pn = Math.min(len, (fixed[psec].cursor || 0) + 1);
    var savedAt = d && Number(d.savedAt) > 0 && isFinite(Number(d.savedAt)) ? Number(d.savedAt) : Date.now();
    var answered = 0, correct = 0, total = 0;
    if (A.SECS) A.SECS.forEach(function (s) {
      var list = A.CATALOG[s] || [], ans = (fixed[s] || {}).answers || {};
      total += list.length;
      list.forEach(function (q) {
        var a = ans[q.id];
        if (hasAnswer(a)) { answered++; if (isRightFlag(a.correct)) correct++; }
      });
    });
    var out = {
      producer: PRODUCER, version: VERSION, savedAt: savedAt,
      repairedAt: Date.now(), repairedFrom: st.status,
      position: { sec: psec, n: pn }, sections: fixed,
      summary: { total: total, answered: answered, unanswered: total - answered, correct: correct,
        percent: total ? Math.round(answered / total * 100) : 0 }
    };
    try { localStorage.setItem(KEY, JSON.stringify(out)); }
    catch (e) { return { ok: false, status: 'write-failed', repaired: false }; }
    if (window.TDSync) try { window.TDSync.notify(KEY); } catch (e) { }
    var now = inspect();
    if (now.status !== 'ok') return { ok: false, status: now.status, repaired: false };
    return { ok: true, status: 'ok', repaired: true, fromLive: fromLive, answered: answered, dropped: dropped };
  }
  /* 开机自修一次：坏档不会自己好，留着只会让自动存档永久停摆。 */
  var BOOT_TRIES = 0;
  function bootRepair() {
    var st;
    try { st = inspect(); } catch (e) { return null; }
    /* 题库没到就排队等，最多等 60 秒；等到了再修，修完再广播。 */
    if (st.status === 'loading' && BOOT_TRIES < 240) {
      BOOT_TRIES++;
      if (typeof setTimeout === 'function') setTimeout(bootRepair, 250);
      return null;
    }
    if (st.status !== 'corrupt' && st.status !== 'version-mismatch') return null;
    var r;
    try { r = repair(); } catch (e) { return null; }
    try {
      if (window.dispatchEvent && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('td:archive-repaired', { detail: r }));
      }
    } catch (e) { }
    return r;
  }
  if (typeof setTimeout === 'function') setTimeout(bootRepair, 0);

  window.TD_SAVE = {
    inspect: inspect, snapshot: snapshot, autosave: autosave, manualSave: manualSave,
    restore: restore, discard: discard, repair: repair,
    VERSION: VERSION, KEY: KEY
  };
})();
