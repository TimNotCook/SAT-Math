  function markAllCorrectMany(ids, on) {
    var list = (ids || []).slice();
    /* 一个板块一次落盘，串行：并发写会把上一块的答案冲掉。 */
    return withFullBank(async function () {
      var done = [], failed = [];
      for (var i = 0; i < list.length; i++) {
        var id = list[i];
        var r = await markAllCorrectNow(id, on);
        if (r === null) { failed.push({ id: resolveSec(id), reason: 'no-such-section' }); continue; }
        if (r && r.ok === false) { failed.push({ id: resolveSec(id), missing: r.missing }); continue; }
        done.push(resolveSec(id));
      }
      return { done: done, failed: failed };
    });
  }

/* TD SAT Math · multi-page app shared layer
   Independent per-section state: each 1.1 / 1.2 ... own question set,
   answers, cursor and completion flag. No cross-section state sharing. */
(function () {
  'use strict';

  function L(zh, en) {
    try {
      if (window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en') return en;
      if (document.documentElement && document.documentElement.getAttribute('data-lang') === 'en') return en;
    } catch (e) { }
    return zh;
  }

  /* 刷新前先把 big-store 的 IndexedDB 队列落盘。
     大键 setItem 是异步写：写完立刻 reload 会把还没提交的事务掐掉，
     刷新回来还是旧数据（错题 hint / 作答状态都会这样无声回退）。
     没有 big-store 或 flush 卡住时兜底放行，绝不把用户困在页面上。 */
  function reloadAfterFlush(delay) {
    var fired = false;
    var go = function () {
      if (fired) return;
      fired = true;
      try { location.reload(); } catch (e) { }
    };
    setTimeout(function () {
      var wait = null;
      try { wait = (typeof window !== 'undefined' && window.TD_BIG && TD_BIG.flush) ? TD_BIG.flush() : null; } catch (e) { wait = null; }
      if (wait && typeof wait.then === 'function') {
        wait.then(go, go);
        setTimeout(go, 1800);
      } else {
        go();
      }
    }, delay || 0);
  }

  /* 图形加载失败回退：CSP 的 script-src-attr 'none' 禁止 onerror 内联属性。
     这里用捕获阶段监听 error（error 不冒泡），把破图换成人能读的占位。
     vm 单元测试没有 document，先判环境，别让装配冒烟被浏览器 API 拖死。 */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG' || !img.getAttribute('data-fig-fallback')) return;
      var kind = img.getAttribute('data-fig-fallback');
      var box = document.createElement(kind === 'choice' ? 'span' : 'div');
      box.className = kind === 'choice' ? 'drill-choice-placeholder' : 'td-figure td-figure--missing';
      box.textContent = L('图形暂缺', 'Figure unavailable');
      if (img.parentNode) img.parentNode.replaceChild(box, img);
    }, true);
  }
  /* ---------- 旧构建自检（2026-11-30）----------
     症状：标签页开着不关，内存里一直是几天前的旧题库，结果页拿旧答案把对的判成错
     （SP1-104 官方答案 C→D 已订正，旧构建仍按 C 判 D 错）。
     做法：页面加载后、以及每次回到前台，用 no-store 抓 version.json；
     与页面脚本 ?v= 不一致就刷新一次（60 秒内只刷一次，避免循环）。 */
  (function () {
    try {
      if (typeof document === 'undefined' || typeof fetch !== 'function') return;
      var sc = document.querySelector('script[src*="?v="]');
      if (!sc) return;
      var m = /[?&]v=([^&"]+)/.exec(sc.src);
      if (!m) return;
      var token = m[1];
      var base = sc.src.replace(/[^/]*$/, '');
      var last = 0;
      try { last = Number(sessionStorage.getItem('td_ver_reload_at') || 0); } catch (e) {}
      var busy = false;
      /* 答题视图里绝不因版本自检刷新：用户正在填的答案只在内存里，
         reload 会把它静默抹掉。等做完/离开答题页后下一次 check 再更新。 */
      function inQuiz() {
        try {
          var el = document.querySelector('#questionView, #stage-answer');
          if (!el || document.visibilityState === 'hidden') return false;
          var r = el.getBoundingClientRect();
          return !!(el.offsetParent && r.width > 0 && r.height > 0);
        } catch (e) { return false; }
      }
      function check() {
        if (busy || document.visibilityState === 'hidden') return;
        if (Date.now() - last < 60000) return;
        /* 离线时 version.json 只能是缓存值；拿它跟当前页比会误判成旧版并刷新。 */
        if (navigator.onLine === false) return;
        if (inQuiz()) { setTimeout(check, 15000); return; }
        busy = true;
        fetch(base + 'version.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            busy = false;
            if (!j || !j.v || j.v === token) return;
            /* 本机存储满时作答只活在内存里（writeDisk 写盘失败）。这时候自动刷新
               等于把这些题静默抹掉——宁可晚点更新，也不能吃掉刚做的答案。 */
            if (window.TD_APP && TD_APP.hasPending && TD_APP.hasPending()) {
              setTimeout(check, 15000);
              return;
            }
            try { sessionStorage.setItem('td_ver_reload_at', String(Date.now())); } catch (e) {}
            /* 先告诉 SW「下面这一跳要新版本」，再刷新：否则 reload 又会撞上
               导航的 250ms 预算，网络慢一点就仍旧拿到旧缓存，看起来像没更新。 */
            try {
              var ctl = navigator.serviceWorker && navigator.serviceWorker.controller;
              if (ctl && ctl.postMessage) {
                ctl.postMessage({ type: 'fresh-nav' });
                reloadAfterFlush(120);
                return;
              }
            } catch (eMsg) { }
            reloadAfterFlush();
          })
          .catch(function () { busy = false; });
      }
      setTimeout(check, 8000);
      document.addEventListener('visibilitychange', check);
    } catch (e) {}
  })();

  var BANK = window.TD_BANK;
  /* 题库脚本没加载出来（弱网 / 旧缓存 / 首屏被截断）时直接退出，别注册半个 TD_APP：
     后面的 BANK.all / BANK.questions 会连锁抛 TypeError，把真正的降级文案淹没在控制台里。
     各页都按「window.TD_APP 缺失」走自己的提示（index/drill 的 fatalLoadError、
     wrong 页的题库失败提示），所以这里干净退出即可。 */
  if (!BANK) return;
  var KEY = 'tdsat_app_v1';
  /* 独立的小份答案日志：主状态写盘失败或被旧快照顶掉，启动时据此补回答题。 */
  var JKEY = 'tdsat_ans_journal_v1';
  var URL = new URLSearchParams(location.search);
  /* 同名记录归并表（data/aliases.js）：retired / mergedInto 的题的旧 id 指向 canonical。
     旧板块 URL 与旧保存进度都靠它解析（裁定见 docs/transcribe/bank-rulings.json）。 */
  var ALIAS = window.TD_ALIAS || {};
  /* 生效池（BANK.questions）由 bank-loader 的 pruneRetired() 摘掉 retired / mergedInto；
     别名与旧节反推必须看全量 BANK.all，否则推不出旧板块 → 新板块的映射。 */
  var ALLQ = BANK.all || BANK.questions || [];
  var BY_ID = {};
  ALLQ.forEach(function (q) { BY_ID[q.id] = q; });

  /* ---------- catalog: EVERY question is filed into exactly one independent group.
     Textbook 474 questions -> 20 groups 1.1 ... 4.4 (one section = one independent set).
     Legacy 64 curated questions -> L1 ... L3 in the drill side; L4 is gone:
     Unit 4 那 9 道已迁入讲义复习 JY4「教材原题」子组（练习册 P200–207）。 ---------- */
  var CATALOG = {};
  function fillCatalog() {
  (BANK.questions || []).forEach(function (q) {
    /* retired / mergedInto：已被裁定去重（旧录副本 / 书内重复印），不进任何板块 */
    if (q.retired || q.mergedInto) return;
    /* Unit 4 的 9 道精编原题已移交讲义复习 JY4「教材原题」子组（练习册 P200–207），
       题目练习侧不再注册 L4，也不并进 4.1 / 4.2 的官方题数。其余 L1–L3 保留。 */
    if (q.origin === 'legacy' && q.unit === 4) return;
    var id = q.origin === 'legacy' ? 'L' + q.unit : q.section;
    if (!id) return;
    (CATALOG[id] = CATALOG[id] || []).push(q);
  });
  Object.keys(CATALOG).forEach(function (s) {
    CATALOG[s].sort(function (a, b) {
      return (a.no || 0) - (b.no || 0) || String(a.id).localeCompare(String(b.id));
    });
  });
  }
  var isLegacy = function (s) { return /^L\d+$/.test(s); };
  /* 3.6.T6 ... 3.6.T16 are child sections of the "3.6 专项复习" group.
     They are real independent sections (own answers/cursor/result) but are
     hidden from the top-level board list and shown in a dedicated sub-view. */
  var isTopicSection = function (s) { return /^3\.6\.T\d+$/.test(s); };
  /* Any other X.Y.T<topic> child section lives on the special board:
     1.7.T1..T5 (U1 专项练习), 2.6.T17.. (U2 专项练习, PDF03 Topics),
     4.5.T24.. (U4 专项练习, PDF04 Topics). They are independent boards
     shown in the special-training sub-view, never in the unit board. */
  var isSpecialSection = function (s) { return /^\d+\.\d+\.T\d+$/.test(s) && !isTopicSection(s); };
  function secKey(s) {
    if (isLegacy(s)) return 1000 + parseInt(s.slice(1), 10);
    var p = s.split('.');
    var base = (+p[0] || 0) * 100 + (+p[1] || 0);
    if (p[2]) return base + (parseInt(String(p[2]).replace(/\D/g, ''), 10) || 0) / 100;
    return base;
  }
  /* 声明层里标了 hidden 的节（旧 SP2 板块）：数据保留、入口隐藏，链接仍可由别名解析。 */
  var HIDDEN = {};
  BANK.units.forEach(function (u) {
    (u.sections || []).forEach(function (x) { if (x.hidden) HIDDEN[x.id] = true; });
  });
  var SECS = [];
  /* 目录可以晚建：错题页在「本来没有错题」时连目录壳都不下（省 72KB），
     等用户点「手工记一道错题」再把题库拉下来，这里负责把 CATALOG/SECS
     原地重建（对象/数组引用不变，别处缓存的引用照样有效）。 */
  function buildCatalog() {
    Object.keys(CATALOG).forEach(function (k) { delete CATALOG[k]; });
    fillCatalog();
    SECS.length = 0;
    Object.keys(CATALOG).sort(function (a, b) { return secKey(a) - secKey(b); })
      .filter(function (x) { return !HIDDEN[x]; })
      .forEach(function (x) { SECS.push(x); });
  }
  buildCatalog();
  /* 旧节 → 新节：由 retired 题的 alias 反推，仅当该旧节全部题都归到同一个新节时成立。 */
  var SECTION_ALIAS = {};
  ALLQ.forEach(function (q) {
    if (!q.retired || !q.alias || !q.section) return;
    var t = BY_ID[q.alias];
    if (!t || !t.section) return;
    if (SECTION_ALIAS[q.section] && SECTION_ALIAS[q.section] !== t.section) { SECTION_ALIAS[q.section] = null; return; }
    SECTION_ALIAS[q.section] = t.section;
  });
  Object.keys(SECTION_ALIAS).forEach(function (k) {
    if (!SECTION_ALIAS[k] || SECTION_ALIAS[k] === k) delete SECTION_ALIAS[k];
  });
  function resolveSec(id) {
    var t = SECTION_ALIAS[id];
    return (t && CATALOG[t]) ? t : id;
  }
  /* 老 URL（drill.html?sec=2.6.T17）仍能进门：给旧节挂同一份题目数组，但不进 SECS/板块列表。 */
  Object.keys(SECTION_ALIAS).forEach(function (old) {
    if (CATALOG[old]) return;
    var to = SECTION_ALIAS[old];
    if (CATALOG[to]) CATALOG[old] = CATALOG[to];
  });
  var UNIT_OF = function (s) { return isLegacy(s) ? parseInt(s.slice(1), 10) : parseInt(s, 10); };
  var SECTION_CN = {};
  var SECTION_SUB = {};
  var DECLARED = {};   /* 声明层真正登记过的节 */
  var GROUP = {};      /* 1.7 / 2.7 / 3.6 / 4.5 只是专项训练的群组壳，不是可练板块 */
  BANK.units.forEach(function (u) {
    (u.sections || []).forEach(function (x) {
      DECLARED[x.id] = 1; if (x.isGroup) GROUP[x.id] = 1;
      SECTION_CN[x.id] = x.cn; if (x.sub) SECTION_SUB[x.id] = x.sub;
    });
    /* 2026-12-11：L1/L2/L3 三块磁贴原来共用同一句「单元精编原题组 · 讲义 / 自测卷」，
       并排三张一模一样的卡，看着像没填数据的占位。改用单元自己的名字（代数核心 /
       问题解决与数据分析 / …），和上面的「单元 N · 名字」对得上，也不再绕口。 */
    SECTION_CN['L' + u.id] = u.cn + ' · 讲义 / 自测卷';
  });
  SECS.forEach(function (s) {
    if (!SECTION_CN[s]) SECTION_CN[s] = isLegacy(s) ? '精编原题组' : s;
  });
  var UNITS = BANK.units.slice();
  /* L4 已整体移交讲义复习（JY4 教材原子组），题目练习不再有隐藏板块或重题标记：
     这里既没有 HIDDEN_SECS，也不再改写任何题的 dup 字段。 */
  function unitSections(u) {
    return SECS.filter(function (s) {
      if (UNIT_OF(s) !== u || isTopicSection(s) || isSpecialSection(s)) return false;
      /* L1-L3 是精编原题组，没有声明层节点，但必须保留。 */
      if (isLegacy(s)) return true;
      /* 旧目录分片曾丢掉 retired 字段，把 2.6 / 2.7 的退役题重新塞进 CATALOG。
         这里再兜一层：群组壳与未声明节永远不进单元练习列表。 */
      return !!DECLARED[s] && !GROUP[s];
    });
  }
  function topicSections() { return SECS.filter(isTopicSection); }
  function specialSections() { return SECS.filter(isSpecialSection); }
  /* 专项训练某单元的群组节点（1.7 / 2.7 / 4.5）：只用来取板块主标题与副标题，不参与计数。 */
  function specialGroupNode(u) {
    var secs = specialSections().filter(function (s) { return UNIT_OF(s) === u; });
    if (!secs.length) return null;
    var helper = {};
    secs.forEach(function (s) { helper[s] = true; });
    var uu = unit(u) || {};
    var found = null;
    (uu.sections || []).forEach(function (x) {
      if (found || !x.isGroup) return;
      var has = (uu.sections || []).some(function (y) { return y.parent === x.id && helper[y.id]; });
      if (has) found = x;
    });
    return found;
  }
  function specialGroup() {
    var list = specialSections(), t = 0, a = 0, c = 0, done = 0;
    list.forEach(function (s) {
      var x = stats(s); t += x.total; a += x.answered; c += x.correct;
      if (x.completed) done++;
    });
    return { list: list, total: t, answered: a, correct: c, sections: list.length,
      completedSections: done, percent: t ? Math.round(a / t * 100) : 0 };
  }
  function topicGroup() {
    var list = topicSections(), t = 0, a = 0, c = 0, done = 0;
    list.forEach(function (s) {
      var x = stats(s); t += x.total; a += x.answered; c += x.correct;
      if (x.completed) done++;
    });
    return { list: list, total: t, answered: a, correct: c, sections: list.length,
      completedSections: done, percent: t ? Math.round(a / t * 100) : 0 };
  }

  /* ---------- persistent state ----------
     localStorage is shared by every open tab. Each tab used to take a
     one-time snapshot in S and overwrite the whole key on every write, which
     silently erased answers another tab had just saved. All writes now go
     through a read-modify-write primitive against the CURRENT disk value;
     S (public as TD_APP.state) is only ever synchronized in place, never
     reassigned, so external holders of A.state stay valid. */
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function normalize(st) {
    if (!st || typeof st !== 'object' || Array.isArray(st)) st = {};
    if (!st.sections || typeof st.sections !== 'object' || Array.isArray(st.sections)) st.sections = {};
    if (!('last' in st)) st.last = null;
    /* 旧板块进度迁移：旧节（2.6.T17/2.6.T18/2.6/2.7）的作答按别名并进新节，
       参数（cursor/marks）只搬一份，绝不覆盖新节已有的作答。一次迁完即删旧键。 */
    Object.keys(SECTION_ALIAS).forEach(function (old) {
      var to = SECTION_ALIAS[old], src = st.sections[old];
      if (!src || !CATALOG[to]) return;
      var dst = st.sections[to];
      if (!isPlainObject(dst)) dst = st.sections[to] = { answers: {}, cursor: 0, completed: false, marks: {} };
      if (!isPlainObject(dst.answers)) dst.answers = {};
      if (!isPlainObject(dst.marks)) dst.marks = {};
      if (!isPlainObject(dst.answers)) dst.answers = {};
      if (!isPlainObject(dst.marks)) dst.marks = {};
      /* wrongLog 也可能是字符串/数组：直接给字符串挂属性在 strict mode 会
         TypeError，给数组挂属性 JSON.stringify 时会丢，旧错题台账整批蒸发。 */
      if (!isPlainObject(dst.wrongLog)) dst.wrongLog = {};
      Object.keys(src.answers || {}).forEach(function (qid) {
        var nid = ALIAS[qid] || qid;
        if (src.answers[qid] && !dst.answers[nid]) dst.answers[nid] = src.answers[qid];
      });
      Object.keys(src.marks || {}).forEach(function (qid) {
        var nid = ALIAS[qid] || qid;
        if (src.marks[qid] && !dst.marks[nid]) dst.marks[nid] = src.marks[qid];
      });
      /* wrongLog 必须跟答案一起搬：旧板块键删掉时它不在 answers/marks 里，
         不搬就等于「以前错过的题从没输过」——错题蒸发。 */
      /* dst.wrongLog 可能是字符串/数组（云端合并/旧版）：直接往原始值上挂属性
         在严格模式会 TypeError，整次写盘失败。先归一成普通对象。 */
      if (!isPlainObject(dst.wrongLog)) dst.wrongLog = {};
      Object.keys(isPlainObject(src.wrongLog) ? src.wrongLog : {}).forEach(function (qid) {
        var nid = ALIAS[qid] || qid;
        if (!dst.wrongLog[nid]) dst.wrongLog[nid] = src.wrongLog[qid];
      });
      if ((src.cursor || 0) > (dst.cursor || 0)) dst.cursor = src.cursor;
      delete st.sections[old];
    });
    if (st.last && st.last.sec && SECTION_ALIAS[st.last.sec]) {
      st.last = { sec: SECTION_ALIAS[st.last.sec], qid: ALIAS[st.last.qid] || st.last.qid, ts: st.last.ts };
    }
    /* 同一板块内也可能存着别名 id 的作答/标记/错题（如 TD-15-01 vs U1-12）：
       键不重映射，stats 按 canonical q.id 查就永远少算一份作答，板块看着没做完；
       wrong-page 也永远查不到「已订正」。answers / marks / wrongLog 三张表
       一起按别名归并到 canonical。 */
    Object.keys(st.sections).forEach(function (sec) {
      /* sections 的值可能是 null/字符串/数组（云端合并半截数据）：直接读
         .answers 会在 null 上 TypeError，整页在启动阶段白屏。非普通对象
         留给 secIn 访问时重建。 */
      var rec = st.sections[sec];
      if (!isPlainObject(rec)) return;
      ['answers', 'marks', 'wrongLog'].forEach(function (key) {
        var m = rec[key];
        if (!isPlainObject(m)) return;
        var catIds = {};
        (CATALOG[sec] || []).forEach(function (q) { catIds[q.id] = 1; });
        var out = {};
        Object.keys(m).forEach(function (qid) {
          var nid = ALIAS[qid] || qid;
          /* 目标题不在本板块（canonical 已归并到讲义/别的板块）：保留旧键，
             别把作答改名到一个本板块目录里查不到的题上。 */
          if (nid !== qid && !catIds[nid]) nid = qid;
          /* canonical 自有键已经在档：别名旧答案不得顶替它。 */
          if (nid !== qid && Object.prototype.hasOwnProperty.call(m, nid)) return;
          if (!out[nid]) out[nid] = m[qid];
        });
        rec[key] = out;
      });
    });
    return st;
  }
  /* 归一化后的磁盘态缓存：localStorage 原串没变就直接复用同一份归一化结果。
     原先每次作答/切题都全量扫描 800+ 条作答、每条重建别名映射与目录字典，
     一次点击光 normalize 就吃掉几十毫秒；写盘成功后同一份对象就是新盘面。 */
  var normStateCache = null, normRawCache = null;
  function diskState() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (eRaw) { }
    if (raw === normRawCache && normStateCache) return normStateCache;
    var st;
    try { st = JSON.parse(raw) || {}; } catch (eParse) { st = {}; }
    st = normalize(st);
    normStateCache = st; normRawCache = raw;
    return st;
  }
  var S = {};
  var BASE = '{}';            // last state known to be on disk (serialized)
  var LAST_RAW = null;        // last raw string seen/written for the live key (cheap cross-tab check)

  function adoptState(src) {
    Object.keys(S).forEach(function (k) { delete S[k]; });
    Object.keys(src).forEach(function (k) { S[k] = src[k]; });
  }
  function syncFromDisk(src, raw) {
    adoptState(src);
    BASE = raw != null ? raw : JSON.stringify(S);
  }
  /* 每条作答记归属（谁在这台机器上做的）。见 owner-tag.js：错题本据此只收本人的。 */
  function ownerNow() {
    /* 游客不落 'guest'：这个值不是身份，写进存档后一旦 profile.owner 换成云端匿名 uid，
       读写两侧的字符串比较就会把刚做的题判成「别人的」（错题本空态事故）。
       留空串 = 无归属，按设备归属走。 */
    try {
      var o = (window.TD_OWNER && window.TD_OWNER.current) ? String(window.TD_OWNER.current() || '') : '';
      return o === 'guest' ? '' : o;
    } catch (e) { return ''; }
  }
  /* 自动找回会读本机所有快照/导入错题/模考留档。同一台设备换账号后，
     这些记录里可能混着上一个账号的数据；不按归属过滤就会把 A 的答案
     补进 B 的空板块，甚至在 B 的单元索引里点亮 A 的错题。 */
  function identOwner(x) {
    var s = String(x == null ? '' : x).trim();
    return (s && s !== 'guest') ? s : '';
  }
  function ownRecord(x) {
    try {
      if (window.TD_OWNER && typeof window.TD_OWNER.mine === 'function') return window.TD_OWNER.mine(x);
      var prof = JSON.parse(localStorage.getItem('tdprofile_v1') || 'null');
      var me = identOwner(prof && prof.owner);
      var o = identOwner(x && typeof x === 'object' ? (x.o == null ? x.owner : x.o) : '');
      if (o) return o === me;
      var dev = identOwner(localStorage.getItem('tdsat_owner_device_v1'));
      return !dev || dev === me;
    } catch (e) { return true; }
  }
  function journalSecOf(sec) {
    var a = ((sec || {}).answers) || {}, m = {};
    Object.keys(a).forEach(function (q) {
      var x = a[q];
      /* 作答条目可能是旧版裸值（字符串/数字）：以前只认对象，日志会漏掉
         这批老答案，主状态一旦被云端旧档顶掉就再也补不回来。 */
      if (x == null || typeof x === 'function' || Array.isArray(x)) return;
      if (typeof x !== 'object') { if (String(x).trim()) m[q] = { v: String(x), c: false, t: 0, o: '' }; return; }
      if (!String(x.v == null ? '' : x.v).trim()) return;
      var e = { v: String(x.v), c: !!x.correct, t: Number(x.ts) || 0, o: String(x.o || '') };
      /* 导入错题的标记也要进日志：只补回 v 会丢 importSrc，重试导入时
         被当成「已有真实作答」而拒绝补写。 */
      if (x.importSrc) e.src = String(x.importSrc);
      m[q] = e;
    });
    return m;
  }
  function journalOf(st) {
    var out = {};
    Object.keys((st && st.sections) || {}).forEach(function (id) {
      var m = journalSecOf(st.sections[id]);
      if (Object.keys(m).length) out[id] = m;
    });
    return out;
  }
  /* 单题钉子：每题一格，写进原生 localStorage（不走 IndexedDB 大仓库）。
     为什么单独来一套：主状态是一整包，写它要过 IndexedDB 的异步事务；
     用户答完最后一题立刻刷新/关页面，事务没提交，整包就没落盘——
     手机端最常见的「刚填的答案没了」正是这么来的。一格一条、几十字节、
     同步写、写完就在盘上，刷新也带不走。 */
  var PIN_PREFIX = 'tdpin_@@';
  var PIN_DEAD = '#DEL#';
  var pinCache = null;
  function pinKeys() {
    var ks = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf(PIN_PREFIX) === 0) ks.push(k);
      }
    } catch (e) { }
    return ks;
  }
  function pinInit() {
    if (pinCache) return;
    pinCache = Object.create(null);
    pinKeys().forEach(function (k) {
      try { pinCache[k] = localStorage.getItem(k) || ''; } catch (e) { }
    });
  }
  /* 本机有没有待补回的作答：单题钉子或答案日志至少有一条。两者都没有时，
     启动不必再把全量题库（约 153KB gzip）拉下来，省一次和首屏抢带宽的全册下载。 */
  function hasRecoverableRecords() {
    try { if (pinKeys().length) return true; } catch (e) { }
    try {
      var j = JSON.parse(localStorage.getItem(JKEY) || '{}');
      if (j && typeof j === 'object' && Object.keys(j).length) return true;
    } catch (e) { }
    return false;
  }
  function pinTomb(sid, qid) {
    var k = PIN_PREFIX + sid + '@@' + qid, pack = '#O' + ownerNow() + '#' + PIN_DEAD + '|' + Date.now();
    pinInit();
    pinCache[k] = pack;
    try { localStorage.setItem(k, pack); } catch (e) { }
  }
  /* 只增不删：把当前全部作答钉一遍，值或时间变了才写。 */
  function pinSync(st, onlySids) {
    pinInit();
    var secs = (st && st.sections) || {};
    var sids = Array.isArray(onlySids) ? onlySids : Object.keys(secs);
    sids.forEach(function (sid) {
      var ans = (secs[sid] || {}).answers || {};
      Object.keys(ans).forEach(function (qid) {
        var a = ans[qid], v = a && typeof a === 'object' ? a.v : a;
        if (v == null || !String(v).trim() || !ownRecord(a)) return;
        var k = PIN_PREFIX + sid + '@@' + qid;
        /* 钉子按账号带归属：换号后 B 不能靠 pinMerge 把 A 的答案补回自己的空板块。 */
        var pack = '#O' + ownerNow() + '#' + String(v) + '|' + (Number(a && typeof a === 'object' ? a.ts : 0) || 0);
        if (pinCache[k] === pack) return;
        pinCache[k] = pack;
        try { localStorage.setItem(k, pack); } catch (e) { }
      });
    });
  }
  /* 启动补回发生在 isCorrect 赋值之前（它由 grade-core 在更后面注入）：
     直接调会 TypeError，把整个循环打断、只补回第一条。这里先看有没有可用判分器。 */
  function gradeOf(q, v) {
    try {
      var g = (typeof isCorrect === 'function') ? isCorrect : (window.TDGrade && window.TDGrade.isCorrect);
      return g ? !!g(q, v) : false;
    } catch (e) { return false; }
  }
  /* 找回：主状态缺这条、或主状态那条比钉子更旧，才用钉子；墓碑一律跳过。 */
  function pinMerge() {
    var D = diskState(), n = 0;
    pinKeys().forEach(function (k) {
      var raw = '';
      try { raw = localStorage.getItem(k) || ''; } catch (e) { return; }
      if (!raw) return;
      var body = k.slice(PIN_PREFIX.length), sep = body.indexOf('@@');
      if (sep <= 0) return;
      var sid = body.slice(0, sep), qid = body.slice(sep + 2);
      if (!CATALOG[sid]) return;
      var owner = '', tagged = false;
      if (raw.indexOf('#O') === 0) {
        var oe = raw.indexOf('#', 2);
        if (oe >= 2) { owner = raw.slice(2, oe); raw = raw.slice(oe + 1); tagged = true; }
      }
      /* 没有归属前缀的旧钉子无法判断是谁的：登录账号一律不认，避免 B 在
         A 用过的设备上把 A 的旧答案补进自己；游客仍可按设备归属使用。 */
      if (!tagged && ownerNow()) return;
      if (!ownRecord({ o: owner })) return;
      var bar = raw.lastIndexOf('|');
      var v = bar > 0 ? raw.slice(0, bar) : raw;
      var ts = Number(raw.slice(bar + 1)) || 0;
      if (v === PIN_DEAD || !String(v).trim()) return;
      var st = secIn(D, sid, true);
      var cur = st.answers[qid];
      var has = cur && String((cur && cur.v == null ? '' : cur.v) || '').trim();
      var curTs = Number(cur && cur.ts) || 0;
      if (has && curTs >= ts) return;
      /* 重新作答之后，旧的单题钉子同样不能再补回来（和日志/存档同一条线）。 */
      if (st.redoAt && !(ts > Number(st.redoAt))) return;
      var q = null;
      try { q = (CATALOG[sid] || []).find(function (x) { return x.id === qid; }); } catch (e) { q = null; }
      /* 目录壳没有 answer/type，拿它重判会把真对的答案标成错：
         这里必须换成全量题库里的真身。题库还没就位（分片没下完）时
         宁可这条钉子这轮不补，也不要凭空写一个 correct:false —— 钉子还在，
         下一轮题库到位自会补回来。 */
      q = qFull(q);
      if (!q || (q.answer == null && !q.type)) return;
      st.answers[qid] = { v: String(v), correct: q ? gradeOf(q, v) : false, ts: ts || Date.now() };
      n++;
    });
    if (n) {
      writeDisk(D);
      try { syncFromDisk(D); } catch (eSync) { }
      console.info('已从单题钉子补回 ' + n + ' 条作答');
    }
    return n;
  }

  /* 答案日志按板块缓存序列化片段：作答热路径只重算刚动过的那一节，
     不再每次把 800+ 条作答全部重新构建、重新 stringify。 */
  var journalFrags = null;
  function journalRebuild(st) {
    var frags = Object.create(null);
    Object.keys((st && st.sections) || {}).forEach(function (id) {
      var m = journalSecOf(st.sections[id]);
      if (Object.keys(m).length) frags[id] = JSON.stringify(m);
    });
    return frags;
  }
  function journalSerialize(frags) {
    var out = '{', first = true;
    Object.keys(frags).forEach(function (id) {
      if (!first) out += ','; first = false;
      out += JSON.stringify(id) + ':' + frags[id];
    });
    return out + '}';
  }
  function journalWrite(st, changedSids) {
    try {
      if (!journalFrags) journalFrags = journalRebuild(st);
      else if (Array.isArray(changedSids)) {
        changedSids.forEach(function (id) {
          var m = journalSecOf((st.sections || {})[id]);
          if (Object.keys(m).length) journalFrags[id] = JSON.stringify(m);
          else delete journalFrags[id];
        });
      } else journalFrags = journalRebuild(st);
      localStorage.setItem(JKEY, journalSerialize(journalFrags));
    } catch (e) { journalFrags = null; }
  }
  /* 本机影子快照：主状态被云端旧档整份替换、或被配额写空之后，这里的
     「历史上最全的一份作答」还能把答案捞回来。只存 v/c，体积小、不放草稿。
     规则：作答只增不减——变少时不覆盖（那是覆盖/清空，不是进度），
     所以它永远等于「这台设备上曾经填过的最全一份」。 */
  var SHADOW_KEY = 'tdsat_ans_shadow_v1';
  var shadowAt = 0;
  /* 本机时间点快照：每 10 分钟留一份「当时的全部作答」，只留最近 10 份。
     影子快照解决「被清空」，时间点快照解决「被改坏/被覆盖成旧版本」——
     同一道题答案被写坏时，可以按时间点退回去，而不是只能认最后一份。
     纯文本几十 KB/份，走 IndexedDB 大仓库，不占 5MB 配额。 */
  var SNAP_KEY = 'tdsat_snap_';
  var SNAP_KEEP = 10;
  var SNAP_GAP = 10 * 60 * 1000;
  var snapAt = 0;
  function snapTick(st) {
    var now = Date.now();
    if (now - snapAt < SNAP_GAP) return;
    var cur = shadowOf(st), n = shadowCount(cur);
    if (!n) return;
    snapAt = now;
    var k = SNAP_KEY + now;
    try { localStorage.setItem(k, JSON.stringify({ t: now, sec: cur })); } catch (e) { return; }
    try {
      var ks = [];
      for (var i = 0; i < localStorage.length; i++) {
        var x = localStorage.key(i);
        if (x && x.indexOf(SNAP_KEY) === 0) ks.push(x);
      }
      ks.sort();
      while (ks.length > SNAP_KEEP) { localStorage.removeItem(ks.shift()); }
    } catch (e2) { }
  }
  function snapKeys() {
    var ks = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var x = localStorage.key(i);
        if (x && x.indexOf(SNAP_KEY) === 0) ks.push(x);
      }
    } catch (e) { }
    return ks.sort().reverse();   /* 键名带毫秒时间戳：倒序 = 从新到旧 */
  }
  function shadowSecOf(sec) {
    var a = ((sec || {}).answers) || {}, m = {};
    Object.keys(a).forEach(function (q) {
      var x = a[q], v;
      if (x && typeof x === 'object' && !Array.isArray(x)) {
        v = x.v == null ? '' : String(x.v);
        if (v.trim()) m[q] = { v: v, c: !!x.correct, o: String(x.o || '') };
      } else if (typeof x === 'string' || typeof x === 'number') {
        v = String(x);
        if (v.trim()) m[q] = { v: v, c: false };
      }
    });
    return m;
  }
  function shadowOf(st) {
    var out = {};
    Object.keys((st && st.sections) || {}).forEach(function (id) {
      var m = shadowSecOf(st.sections[id]);
      if (Object.keys(m).length) out[id] = m;
    });
    return out;
  }
  function shadowCount(sh) {
    var n = 0;
    Object.keys((sh && sh.sec) || sh || {}).forEach(function (id) {
      var m = (sh && sh.sec ? sh.sec[id] : sh[id]) || {};
      Object.keys(m).forEach(function (q) { if (m[q]) n++; });
    });
    return n;
  }
  /* 影子快照内存缓存：每次写盘只重算动过的板块，避免 800+ 条作答全量遍历。
     仍以 localStorage 里的原始串为准做轻量校验，云端/其他标签删改后会重读。 */
  var shadowCache, shadowRawCache = null;
  function shadowLoad() {
    var raw = null;
    try { raw = localStorage.getItem(SHADOW_KEY) || 'null'; } catch (e) { raw = 'null'; }
    if (shadowCache !== undefined && raw === shadowRawCache) return shadowCache;
    shadowRawCache = raw;
    try {
      var p = JSON.parse(raw);
      shadowCache = p && p.sec && typeof p.sec === 'object' ? { t: Number(p.t) || 0, sec: p.sec } : null;
    } catch (e2) { shadowCache = null; }
    return shadowCache;
  }
  function shadowWrite(st, changedSids) {
    var prev = shadowLoad(), prevSec = prev ? prev.sec : null;
    var pn = prev ? shadowCount(prevSec) : -1;
    if (Array.isArray(changedSids) && prevSec) {
      var seen = {}, deltas = [], total = pn;
      changedSids.forEach(function (id) {
        if (seen[id]) return; seen[id] = 1;
        var oldM = prevSec[id] || {}, oldN = Object.keys(oldM).length;
        var newM = shadowSecOf((st.sections || {})[id]), newN = Object.keys(newM).length;
        total += newN - oldN;
        deltas.push([id, newM, newN]);
      });
      var nv = total;
      if (!nv) return;
      if (pn >= nv) {
        /* 没变多：八成只是在改同一道题的选项，8 秒内不重复整份重写；
           掉超过 2 条就是被覆盖/被清空，保留旧的那份更全的。 */
        if (pn > nv + 2) return;
        if (Date.now() - shadowAt < 8000) return;
      }
      deltas.forEach(function (d) { if (d[2]) prevSec[d[0]] = d[1]; else delete prevSec[d[0]]; });
      shadowAt = Date.now(); prev.t = shadowAt;
      try {
        var raw = JSON.stringify({ t: shadowAt, sec: prevSec });
        localStorage.setItem(SHADOW_KEY, raw);
        shadowCache = prev; shadowRawCache = raw;
      } catch (e) { shadowCache = undefined; }
      return;
    }
    var cur = shadowOf(st), nv2 = shadowCount(cur);
    /* 空状态（比如练习页刚初始化）绝不写：否则会把已有的、更全的一份盖掉，
       那正是这次要防的事故。 */
    if (!nv2) return;
    if (pn >= nv2) {
      if (pn > nv2 + 2) return;
      if (Date.now() - shadowAt < 8000) return;
    }
    shadowAt = Date.now();
    try {
      var raw2 = JSON.stringify({ t: shadowAt, sec: cur });
      localStorage.setItem(SHADOW_KEY, raw2);
      shadowCache = { t: shadowAt, sec: cur }; shadowRawCache = raw2;
    } catch (e3) { shadowCache = undefined; }
  }
  var UNIT_HINT_KEY = 'tdsat_units_hint_v1';
  function writeUnitHint(st) {
    /* 只存「哪些单元有错题/作答」，不存题号与答案：几十字节，原生同步写，
       错题页解析时就能拿到；主状态仍然走大仓库，不占 5MB。 */
    var wrong = {}, answered = {};
    Object.keys((st && st.sections) || {}).forEach(function (id) {
      var sec = st.sections[id] || {};
      var u = UNIT_OF(id);
      if (!(u >= 1 && u <= UNITS_TOTAL_HINT)) return;
      if (Object.keys(sec.wrongLog || {}).some(function (qid) { return ownRecord(sec.wrongLog[qid]); })) wrong[u] = 1;
      /* 旧版/云端合并可能只有 answers.correct=false 而没有 wrongLog：
         错题页的 collect() 明明能显示，索引却会把这一整个单元漏掉。
         这里以「判过错」为准，不依赖台账有没有同步到位。 */
      if (!wrong[u] && Object.keys(sec.answers || {}).some(function (qid) {
        var a = sec.answers[qid];
        return a && a.correct === false && ownRecord(a);
      })) wrong[u] = 1;
      if (Object.keys(sec.answers || {}).some(function (qid) { return ownRecord(sec.answers[qid]); })) answered[u] = 1;
    });
    /* 导入错题是独立仓库，不在 sections 里：只写进「导入错题」而没有主作答时，
       旧索引会给出 wrong:[]，错题页就只拉 meta，匹配到题库的导入卡会少题干/答案。
       这里把已有导入记录匹配到的单元一并记进 wrong，错题页仍只拉用到的那几片。 */
    try {
      var imported = JSON.parse(localStorage.getItem('tdsat_imported_wrong_v1') || 'null');
      var importedItems = imported && (Array.isArray(imported) ? imported : imported.items);
      (Array.isArray(importedItems) ? importedItems : []).forEach(function (it) {
        if (!it || typeof it !== 'object' || !ownRecord(it)) return;
        var mid = String(it.matchId || it.id || '');
        var m = /^U([1-4])-/i.exec(mid) || /^TD-([1-4])\d?-/i.exec(mid) || /^SP([1-4])-/i.exec(mid);
        var u = m ? Number(m[1]) : (it.matchSec ? UNIT_OF(String(it.matchSec)) : 0);
        if (u >= 1 && u <= UNITS_TOTAL_HINT) wrong[u] = 1;
      });
    } catch (eImport) { }
    /* 讲义错题存在独立 key，错题页曾经无条件下载 110KB 的 data/jiangyi.js。
       只把「有没有待复习的讲义错题」这一位写进同步索引；全对/没作答就跳过整个讲义题库。 */
    var jy = false;
    try {
      var jyState = JSON.parse(localStorage.getItem('tdsat_jiangyi_v1') || 'null');
      var jyAnswers = jyState && jyState.answers;
      if (jyAnswers && typeof jyAnswers === 'object' && !Array.isArray(jyAnswers)) {
        jy = Object.keys(jyAnswers).some(function (qid) {
          var a = jyAnswers[qid];
          return a && (typeof a.v === 'string' || typeof a.v === 'number') && String(a.v).trim() && !isRightFlag(a.correct);
        });
      }
    } catch (eJy) { }
    try {
      /* 并集而非覆盖：模考交卷时写进来的错题单元不在 st.sections 里，
         覆盖式重算会把它抹掉，错题页下次只剩空态（2026-12-06 复现）。
         单元上限只有 4 个，合并的代价封顶就是一次全量。 */
      var prevHint = null;
      try { prevHint = JSON.parse(localStorage.getItem(UNIT_HINT_KEY) || 'null'); } catch (ePrev) { }
      ((prevHint && prevHint.wrong) || []).forEach(function (u) { if (u >= 1 && u <= UNITS_TOTAL_HINT) wrong[u] = 1; });
      var wrongKeys = Object.keys(wrong), answeredKeys = Object.keys(answered);
      localStorage.setItem(UNIT_HINT_KEY, JSON.stringify({
        v: 1, wrong: wrongKeys.map(Number), answered: answeredKeys.map(Number), jy: jy ? 1 : 0, ts: Date.now()
      }));
      /* 错题页在同步层没有 hint 时只拿了 meta；启动后确认真的有错题，
         重载一次让 bank-loader 按 hint 拉完整题。没有错题不重载。
         还有一种更隐蔽的情况：hint 过期（只记了旧错题单元），但当前状态
         又出现了别的单元错题；不补这一拍，页面会少卡。 */
      var loaded = Array.isArray(window.__TD_BANK_NEED) ? window.__TD_BANK_NEED : null;
      var onWrong = /(^|\/)wrong\.html$/.test(location.pathname);
      var missing = loaded && onWrong && wrongKeys.some(function (u) {
        return loaded.indexOf(Number(u)) < 0;
      });
      var jyMissing = onWrong && jy && !window.__TD_JY_NEED;
      if ((window.__TD_BANK_HINT_RELOAD || missing || jyMissing) && (wrongKeys.length || jy)) {
        var RELOAD_KEY = 'tdsat_bank_hint_reload';
        if (sessionStorage.getItem(RELOAD_KEY) !== '1') {
          sessionStorage.setItem(RELOAD_KEY, '1');
          /* hint 是大键（走 IDB 异步队列）：先落盘再重载，否则 bank-loader
             读到的还是旧 hint，错题页缺单元，而本页已经刷新过一次不再重试。 */
          reloadAfterFlush();
        }
      }
    } catch (e) { }
  }
  var UNITS_TOTAL_HINT = 4;
  var LIVE_BAD_PREFIX = 'tdsat_app_v1_bad_';
  var liveBadKept = false;
  function guardCorruptLive() {
    if (liveBadKept) return;
    liveBadKept = true;
    var prev = null;
    try { prev = localStorage.getItem(KEY); } catch (e) { return; }
    if (!prev) return;
    var fine = true;
    try { JSON.parse(prev); } catch (e2) { fine = false; }
    if (fine) return;
    var big = prev.length > 400 * 1024;
    try {
      localStorage.setItem(LIVE_BAD_PREFIX + Date.now(), prev);
      var ks = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LIVE_BAD_PREFIX) === 0) ks.push(k);
      }
      ks.sort();
      var keep = big ? 1 : 2;
      while (ks.length > keep) localStorage.removeItem(ks.shift());
    } catch (e3) { }
    try { console.warn('主状态不是合法 JSON：已留底一份再覆盖，日志/影子仍可补答案'); } catch (e4) { }
  }
  function writeDisk(st, changedSids, noAnswer) {
    /* 先钉单题（同步落盘），再写整包（异步大仓库）：顺序反了就等于把最后一题押在事务上。 */
    if (!noAnswer) {
      if (Array.isArray(changedSids)) { try { pinSync(st, changedSids); } catch (ePin) { } }
      else { try { pinSync(st); } catch (ePin) { } }
    }
    try { guardCorruptLive(); } catch (eGuard) { }
    var prevBase = BASE, ok = true, raw;
    /* 每次落盘前先看水位：接近 5MB 就先做无损压缩/清可再生成缓存。
       以前只在写失败后清草稿，旧模考记录和同步基线照样占着，清完还是写不进。 */
    try {
      if (window.TD_STORAGE && window.TD_STORAGE.usage && window.TD_STORAGE.usage() > 4.1 * 1024 * 1024) {
        window.TD_STORAGE.free(3, 12);
      }
    } catch (eRoom) { }
    /* 先写独立答案日志（体积远小于主状态），再写主状态；主状态万一被配额/旧快照
       搞坏，日志还能在下次启动时补回来。 */
    if (!noAnswer) journalWrite(st, changedSids);
    try {
      raw = JSON.stringify(st);
      localStorage.setItem(KEY, raw);
      /* 极少数浏览器（私密模式/配额临界）setItem 不抛错却没落盘，读回来比对。 */
      if (localStorage.getItem(KEY) !== raw) throw new Error('readback mismatch');
    }
    catch (e) { ok = false; console.warn('保存做题进度失败', e); }
    /* 答题记录写不进去，十有八九是本机存储被草稿图/矢量占满（5MB 上限）。
       先清掉旧草稿腾空间再写一次；还不行就弹提示，别让用户以为题白做了。 */
    if (!ok) {
      /* 一次清一点点常常不够：主状态本身就有体积，别的页面可能正占着配额。
         逐级加码：先压缩旧成绩/基线并清可再生成缓存 → 清草稿 → 全清，
         每档都真的重试一次写盘；绝不碰答题记录、日志、导入错题。 */
      var tries = [
        function () {
          if (window.TD_STORAGE && window.TD_STORAGE.free) window.TD_STORAGE.free(3, 10);
          else if (window.TD_EmergencyClean) window.TD_EmergencyClean(1);
          else if (window.TD_TrimDrafts) window.TD_TrimDrafts(4);
        },
        function () { if (window.TD_TrimDrafts) window.TD_TrimDrafts(2); },
        function () { if (window.TD_TrimDrafts) window.TD_TrimDrafts(0); }
      ];
      for (var ki = 0; ki < tries.length && !ok; ki++) {
        try { tries[ki](); } catch (e2) { }
        try { localStorage.setItem(KEY, JSON.stringify(st)); ok = true; }
        catch (e3) { ok = false; console.warn('清缓存后仍写不进答案', ki, e3); }
      }
      if (!ok) try { storageWarn(undefined, 'danger'); } catch (e4) { }
    }
    if (ok) {
      if (!noAnswer) {
        try { writeUnitHint(st); } catch (eHint) { }
        if (!Array.isArray(changedSids) || changedSids.length) shadowWrite(st, changedSids);
        try { snapTick(st); } catch (eSnap) { }
      }
      try { if (window.TD_ANSWER_CLOUD && TD_ANSWER_CLOUD.noteSave) TD_ANSWER_CLOUD.noteSave(); } catch (eAcs) { }
      if (window.TDSync) try { window.TDSync.notify(KEY); } catch (e) { console.warn('同步通知未生效', e); }
      LAST_RAW = raw;
      normStateCache = st; normRawCache = raw;
      syncFromDisk(st, raw);
    } else {
      /* 写盘失败时不能把 S 重置回旧盘：当前作答只活在内存里，重置等于
         把刚才那题静默抹掉。采用新状态但 BASE 保留上次真正落盘的样子，
         下一次 save() 的差异比较仍会把这批未落盘改动重试写出去。 */
      adoptState(st);
      BASE = prevBase;
      normStateCache = null; normRawCache = null;
    }
    return ok;
  }

  function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function secIn(st, id, create) {
    if (!st.sections[id]) {
      if (create === false) return null;
      st.sections[id] = { answers: {}, cursor: 0, completed: false, marks: {}, wrongLog: {} };
    }
    var s = st.sections[id];
    /* 板块记录本身也可能是字符串/数组（旧版或云端合并）：给原始值挂
       .answers 会在严格模式下直接 TypeError，先把整条记录换成空对象。 */
    if (!isPlainObject(s)) s = st.sections[id] = { answers: {}, cursor: 0, completed: false, marks: {}, wrongLog: {} };
    /* 云端合并/旧版本可能把 answers / marks / wrongLog 写成字符串、数组：
       它们是真值但不是对象，setAnswer 往 answers[qid] 上写会直接 TypeError。
       读路径也统一修成普通对象，宁可丢这一段坏记录，也不能让练习页写不进答案。 */
    if (!isPlainObject(s.answers)) s.answers = {};
    if (!isPlainObject(s.marks)) s.marks = {};
    if (!isPlainObject(s.wrongLog)) s.wrongLog = {};
    /* wrongLog 的值也可能是裸字符串（旧版），或 {v:{x:1}}、null：
       wrong-page 只认对象且 v 是字符串/数字，其它值会被静默忽略，
       旧版「曾经错过」的题就从错题本消失。统一归一，坏值直接删掉。 */
    Object.keys(s.wrongLog).forEach(function (qid) {
      var w = s.wrongLog[qid];
      if (typeof w === 'string' || (typeof w === 'number' && isFinite(w))) {
        w = { v: String(w), ts: 0 };
      } else if (!isPlainObject(w)) {
        delete s.wrongLog[qid]; return;
      }
      if (typeof w.v === 'string') { /* ok */ }
      else if (typeof w.v === 'number' && isFinite(w.v)) w.v = String(w.v);
      else { delete s.wrongLog[qid]; return; }
      if (!String(w.v).trim()) { delete s.wrongLog[qid]; return; }
      w.ts = Number.isFinite(Number(w.ts)) ? Number(w.ts) : 0;
      s.wrongLog[qid] = w;
    });
    /* marks 的值也可能是字符串 'false'：!! 会把它当已标记，题号旁出现星标。 */
    Object.keys(s.marks).forEach(function (qid) { s.marks[qid] = isRightFlag(s.marks[qid]); });
    /* submitted 也可能是字符串 'false'：练习页 !!
       会把它当已交卷，点小节直接跳成绩页。 */
    s.submitted = isRightFlag(s.submitted);
    /* 作答记录本身也可能是字符串/数组，或 {v:{x:1}} 这类对象值：drill 把对象
       直接塞进 input.value 会显示 [object Object]，统计又按「非空」算已作答。
       与 exam parseSession 同一口径：容器坏值重建，v 只留字符串/有限数字。 */
    Object.keys(s.answers).forEach(function (qid) {
      var a = s.answers[qid];
      if (!isPlainObject(a)) {
        s.answers[qid] = { v: typeof a === 'string' || (typeof a === 'number' && isFinite(a)) ? String(a) : '' };
        return;
      }
      if (typeof a.v === 'string') { /* ok */ }
      else if (typeof a.v === 'number' && isFinite(a.v)) a.v = String(a.v);
      else a.v = '';
    });
    /* cursor 是「上次停在第几题」：旧版/云端合并可能是字符串 '3' 或对象。
       drill 直接做 cursor + 1 拼 URL，'3'+1 会变成 31，对象则变成
       [object Object]1——把用户带到不存在的题。这里归一到非负整数。 */
    var cur = Number(s.cursor);
    /* 只挡住 NaN/对象还不够：旧版/云端合并可能留下 cursor=999，练习页的
       「继续上次练习 · 第 1000 题」和 ?i=1000 都会指向不存在的位置，
       真实页面却夹在最后一题，文案与落点对不上。夹到本板块最后一题。 */
    var curMax = Math.max(0, (CATALOG[id] || []).length - 1);
    s.cursor = Number.isFinite(cur) && cur >= 0 ? Math.min(Math.floor(cur), curMax) : 0;
    return s;
  }
  function secState(id, create) {
    id = resolveSec(id);
    if (!CATALOG[id]) return null;
    return secIn(S, id, create);
  }
  /* Read a section straight from the CURRENT disk value, never from the
     in-memory snapshot S. Grading must use this: a stale S (background tab,
     throttled storage event, fast navigation right after answering) used to
     make a fully-answered board appear "all unanswered" on the result page
     even though the answers were safely on disk. */
  function secStateDisk(id) {
    id = resolveSec(id);
    if (!CATALOG[id]) return null;
    var D = diskState();
    return secIn(D, id, false);
  }

  /* Every mutation re-reads the disk, touches only its own section there and
     writes that fresh object back. Sections another tab added meanwhile
     survive; the callback runs on the disk object, not a stale snapshot. */
  function mutateSection(id, fn, noAnswer) {
    id = resolveSec(id);
    if (!CATALOG[id]) return null;
    var D = diskState();
    var st = secIn(D, id);
    var ret = fn(st, D);
    writeDisk(D, [id], !!noAnswer);
    return ret;
  }

  /* External callers (grading, "submitted", "last") mutate objects reachable
     from S in place and then call save(). Replay only the parts that really
     changed locally onto a fresh disk read, so a whole stale snapshot can
     never erase another tab's sections. */
  function save() {
    var disk = diskState(), base;
    try { base = JSON.parse(BASE) || {}; } catch (e) { base = {}; }
    if (JSON.stringify(S.last) !== JSON.stringify(base.last)) disk.last = S.last;
    var changed = [];
    Object.keys(S.sections || {}).forEach(function (id) {
      var local = JSON.stringify(S.sections[id]);
      var was = base.sections ? JSON.stringify(base.sections[id]) : undefined;
      if (local !== was) { disk.sections[id] = S.sections[id]; changed.push(id); }
    });
    return writeDisk(disk, changed);
  }

  syncFromDisk(diskState());
  try { LAST_RAW = localStorage.getItem(KEY); } catch (eLast0) { }
  /* 启动时也补一份单元索引：老用户的主状态已经在 IndexedDB 里，
     第一次打开错题页前没有 hint，只能用全册兜底；这里补上后，
     后续错题页就只拉有记录的单元。 */
  try { writeUnitHint(S); } catch (eHint0) { }
  /* ---------- 答案找回：只加不减 ----------
     所有找回来源都遵循同一条铁律：**只补主状态里没有的答案，绝不覆盖已有作答**。
     覆盖式恢复（云端旧档、旧存档槽）一旦判错时间戳就会把新答案抹掉，而补回式
     合并没有这个风险——多补一条最多是重复，少补一条才是真的丢。 */
  function repairFromJournal() {
    var j;
    try { j = JSON.parse(localStorage.getItem(JKEY) || '{}'); } catch (e) { return 0; }
    if (!j || typeof j !== 'object') return 0;
    var D = diskState(), n = 0;
    Object.keys(j).forEach(function (id) {
      if (!CATALOG[id]) return;
      var m = j[id] || {}, st = secIn(D, id, true);
      Object.keys(m).forEach(function (q) {
        var e = m[q];
        if (!e || !String(e.v == null ? '' : e.v).trim() || !ownRecord(e)) return;
        var cur = st.answers[q];
        if (cur && String(cur.v == null ? '' : cur.v).trim()) return;
        /* 「重新作答」是用户明确清空：比 redoAt 更早的旧作答不许再补回来，
           否则点完重做刷新一次，答案又原样长回去。 */
        if (st.redoAt && !(Number(e.t) > Number(st.redoAt))) return;
        st.answers[q] = { v: String(e.v), correct: !!e.c, ts: Number(e.t) || Date.now() };
        if (e.src) st.answers[q].importSrc = String(e.src);
        if (e.o) st.answers[q].o = String(e.o);
        n++;
      });
    });
    if (n) { writeDisk(D); console.info('已从答案日志补回 ' + n + ' 条作答'); }
    return n;
  }
  /* 存档槽（progress-save.js 写的 tdsat_progress_save_v1）：用户手动存过档、
     后来主状态被覆盖时，这里是最完整的一份。 */
  function recoverFromArchive(key) {
    var raw;
    try { raw = localStorage.getItem(key || 'tdsat_progress_save_v1'); } catch (e) { return 0; }
    if (!raw) return 0;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return 0; }
    if (!d || typeof d !== 'object') return 0;
    /* 两种留档格式都认：
       ① progress-save 的存档槽：{ sections: {...} }
       ② 云端上一版备份：{ savedAt, payload: { 'tdsat_app_v1': '<json>' } } */
    if (d.payload && typeof d.payload === 'object' && !Array.isArray(d.payload)) d = d.payload;
    if (typeof d.tdsat_app_v1 === 'string') {
      try { d = JSON.parse(d.tdsat_app_v1); } catch (e) { return 0; }
    }
    var secs = d && d.sections;
    if ((!secs || typeof secs !== 'object' || Array.isArray(secs)) && d && d.sec && typeof d.sec === 'object') {
      /* 影子快照是扁平格式 {sec:{qid:{v,c}}}：转成 sections 口径再走同一套补回。 */
      var flat = {};
      Object.keys(d.sec).forEach(function (id) { flat[id] = { answers: d.sec[id] }; });
      secs = flat;
    }
    if (!secs || typeof secs !== 'object' || Array.isArray(secs)) return 0;
    var D = diskState(), n = 0;
    Object.keys(secs).forEach(function (id) {
      var sid = resolveSec(id) || id;
      if (!CATALOG[sid]) return;
      var snap = secs[id] || {}, a = snap.answers;
      if (!a || typeof a !== 'object' || Array.isArray(a)) return;
      var st = secIn(D, sid, true);
      Object.keys(a).forEach(function (q) {
        var inc = a[q];
        if (!ownRecord(inc)) return;
        var v = inc;
        if (inc && typeof inc === 'object' && !Array.isArray(inc)) v = inc.v;
        if (typeof v === 'number' && isFinite(v)) v = String(v);
        if (typeof v !== 'string' || !v.trim()) return;
        var cur = st.answers[q];
        if (cur && String(cur.v == null ? '' : cur.v).trim()) return;
        var t = inc && typeof inc === 'object' ? Number(inc.ts) : 0;
        if (st.redoAt && !(t > Number(st.redoAt))) return;
        st.answers[q] = { v: v, correct: !!(inc && typeof inc === 'object' && inc.correct), ts: t || Date.now() };
        var isrc = inc && typeof inc === 'object' ? (inc.src || inc.importSrc) : null;
        if (isrc) st.answers[q].importSrc = String(isrc);
        n++;
      });
    });
    if (n) {
      writeDisk(D);
      /* 只写盘不改内存：用户点完「找回」看到的还是空白，等于白点一次。
         写完盘马上把内存状态对齐，页面立刻能看到补回来的答案。 */
      try { syncFromDisk(D); } catch (eSync) { }
      console.info('已从存档补回 ' + n + ' 条作答');
    }
    return n;
  }
  /* 一键找回：本机日志 → 存档槽 → 云端侧备份（cloud-account.js 每次拉云时留的上一版）。
     返回各来源补回条数，调用方据此提示「已找回 N 条」。 */
  function recoverAll() {
    var s = recoverFromArchive(SHADOW_KEY);
    var a = repairFromJournal();
    var b = recoverFromArchive('tdsat_progress_save_v1');
    var c = recoverFromArchive('tdsat_cloud_backup_v1');
    /* 时间点快照：从新到旧逐份补空缺，停下时已经是「能补齐的最全组合」。 */
    var d = 0;
    snapKeys().forEach(function (k) { d += recoverFromArchive(k); });
    var e = 0;
    try { e = pinMerge(); } catch (ePin) { }
    var total = s + a + b + c + d + e;
    if (total) {
      try { console.info('答案找回：影子 ' + s + ' / 日志 ' + a + ' / 存档 ' + b + ' / 云端备份 ' + c + ' / 时间点 ' + d + ' / 单题 ' + e); } catch (e) { }
      showRecovered(total);
    }
    return { shadow: s, journal: a, archive: b, cloud: c, timing: d, pin: e, total: total };
  }
  /* 主状态里「有效的」作答条数（旧版裸值也算）。 */
  function countAnswers(st) {
    var n = 0;
    Object.keys((st && st.sections) || {}).forEach(function (id) {
      var a = ((st.sections[id] || {}).answers) || {};
      Object.keys(a).forEach(function (q) {
        var x = a[q];
        if (x && typeof x === 'object' && !Array.isArray(x)) { if (String(x.v == null ? '' : x.v).trim()) n++; }
        else if (typeof x === 'string' && x.trim()) n++;
      });
    });
    return n;
  }
  /* 存档槽 / 云端上一版备份里的作答条数（两种格式都能读）。 */
  /* 云端备份用的精简答案包：{v,t,sec:{sid:{qid:{v,c,t,src}}}}。
     不带草稿、不带错题日志，一份完整作答通常几十 KB。 */
  function answerPack() {
    var j = journalOf(S);
    return { v: 1, t: Date.now(), sec: j };
  }
  function backupSummary(key) {
    var raw; try { raw = localStorage.getItem(key); } catch (e) { return 0; }
    if (!raw) return 0;
    var d; try { d = JSON.parse(raw); } catch (e) { return 0; }
    if (d && d.payload && typeof d.payload === 'object') d = d.payload;
    if (d && typeof d.tdsat_app_v1 === 'string') { try { d = JSON.parse(d.tdsat_app_v1); } catch (e) { return 0; } }
    if (d && d.sec && !d.sections) {
      var flat = {};
      Object.keys(d.sec).forEach(function (id) { flat[id] = { answers: d.sec[id] }; });
      d = { sections: flat };
    }
    return d && d.sections ? countAnswers(d) : 0;
  }
  /* 顶部提示统一挂在同一个纵向栈里。以前四条提示各自 position:fixed;top:12px，
     任意两条同时出现就精确重叠：配额满的红条会整块盖住「某个文件没加载」的黄条，
     用户只看见最后画上去的那一条。栈本身只占一层，条目依次往下排，谁都不遮谁。 */
  function noticeHost() {
    var h = document.getElementById('tdNoticeHost');
    if (h) return h;
    h = document.createElement('div');
    h.id = 'tdNoticeHost';
    h.style.cssText = 'position:fixed;left:var(--td-notice-left,12px);right:12px;top:var(--td-notice-top,12px);z-index:var(--z-toast,80);' +
      'display:flex;flex-direction:column;gap:8px;max-height:calc(100vh - var(--td-notice-top,12px) - 12px);overflow:auto;' +
      'pointer-events:none;box-sizing:border-box';
    document.body.appendChild(h);
    return h;
  }
  function mountNotice(d, inline) {
    try {
      /* 找回成功的绿条必须占正文的一行，不能压在页面标题上：它出现时用户刚丢过
         答案，第一眼要看到「错题回顾」和自己的记录，而不是一条盖住标题的横幅。
         其它提示（配额满、缺文件）仍走固定栈，避免打断正在答题的视口。 */
      if (inline) {
        var main = document.querySelector('main') || document.querySelector('.wrap');
        if (main && main.parentNode) {
          d.style.position = 'relative';
          d.style.left = 'auto';
          d.style.right = 'auto';
          d.style.top = 'auto';
          d.style.margin = '12px auto 0';
          d.style.width = 'calc(100% - 24px)';
          d.style.maxWidth = 'calc(100vw - 24px)';
          d.style.boxSizing = 'border-box';
          d.style.pointerEvents = 'auto';
          main.parentNode.insertBefore(d, main);
          return d;
        }
      }
      var h = noticeHost();
      d.style.position = 'static';
      d.style.left = 'auto';
      d.style.right = 'auto';
      d.style.top = 'auto';
      d.style.pointerEvents = 'auto';
      h.appendChild(d);
      syncNoticeSpace();
    } catch (e) { }
    return d;
  }

  function syncNoticeSpace() {
    try {
      var h = noticeHost();
      var s = document.documentElement && document.documentElement.style;
      if (!s) return;
      if (h && h.children && h.children.length) {
        var hh = h.getBoundingClientRect ? h.getBoundingClientRect().height : h.offsetHeight;
        s.setProperty('--td-notice-space', Math.max(0, Math.round(hh || 0)) + 'px');
      } else {
        s.removeProperty('--td-notice-space');
      }
    } catch (e) { }
  }
  /* 启动时发现「本机还有更完整的备份」，不擅自写数据，只摆一条可点的提示：
     换账号登录在同一台设备上也会命中，乱补会把别人（或旧账号）的答案串进来。 */
  function showSalvageHint(n) {
    try {
      if (typeof document === 'undefined' || !document.body || !n) return;
      var old = document.getElementById('tdSalvage');
      if (old) return;
      var d = document.createElement('div');
      d.id = 'tdSalvage';
      d.setAttribute('role', 'status');
      d.setAttribute('aria-live', 'polite');
      d.style.cssText = 'background:#fff;color:#0f2744;' +
        'border:1px solid #dbe6f3;max-width:calc(100vw - 24px);box-sizing:border-box;padding:11px 12px 11px 14px;border-radius:12px;' +
        'font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;box-shadow:0 10px 28px rgba(15,39,68,.16);' +
        'display:flex;align-items:center;gap:10px';
      d.innerHTML = '<span style="flex:1 1 auto">' +
        (L('这台设备上还留着一份更完整的备份，比现在多 ', 'This device has a fuller backup — ')) + n +
        L(' 条作答。', ' more answers.') + '</span>' +
        '<button type="button" class="td-salv-go" style="flex:0 0 auto;background:#2563eb;color:#fff;border:0;border-radius:999px;padding:6px 16px;font:inherit;cursor:pointer;white-space:nowrap">' + L('找回', 'Restore') + '</button>' +
        '<button type="button" class="td-salv-x" style="flex:0 0 auto;background:none;border:0;color:#5b7396;font:inherit;cursor:pointer;padding:0 2px" aria-label="' + L('关闭提示', 'Dismiss') + '">×</button>';
      d.querySelector('.td-salv-x').addEventListener('click', function () { d.parentNode && d.parentNode.removeChild(d); });
      d.querySelector('.td-salv-go').addEventListener('click', function () {
        var r = recoverAll();
        if (r && r.total) { d.parentNode && d.parentNode.removeChild(d); showRecovered(r.total); }
        else {
          d.querySelector('span').textContent = L('没有可补回的作答，现在的进度已经是最全的一份。', 'Nothing to restore — current progress is already the fullest copy.');
          d.querySelector('.td-salv-go').style.display = 'none';
          setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 6000);
        }
      });
      mountNotice(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 30000);
    } catch (e) { /* 提示失败不影响找回 */ }
  }
  /* 顶部一条可关闭的绿色横幅：告诉用户「刚丢的答案已经补回来了」，
     而不是让答案悄悄回来、用户还在怀疑是不是自己没填。 */
  function showRecovered(n) {
    try {
      if (typeof document === 'undefined' || !document.body || !n) return;
      var old = document.getElementById('tdRecovered');
      if (old) old.parentNode.removeChild(old);
      var d = document.createElement('div');
      d.id = 'tdRecovered';
      d.setAttribute('role', 'status');
      d.setAttribute('aria-live', 'polite');
      d.style.cssText = 'font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
      /* 未登录不等于「没上传」：默认会给未登录用户建匿名云档案并备份答案
         （answer-cloud.anonBoot），只有关掉「云端自动留底」才真正只存本机。
         提示必须按实际状态写，既不能把本机保存说成上传，也不能把上传说成本机。 */
      var signedIn = false;
      try { signedIn = !!(window.TDSUPA && window.TDSUPA.user && window.TDSUPA.user()); } catch (e) { }
      var cloudOff = false;
      /* answer-cloud 是 idle 后加载的，横幅可能先跑；存储键才是唯一事实来源。 */
      try { cloudOff = localStorage.getItem('tdsat_cloud_off_v1') === '1'; } catch (e) { }
      if (!cloudOff) {
        try {
          cloudOff = !!(window.TD_ANSWER_CLOUD && window.TD_ANSWER_CLOUD.cloudOff && window.TD_ANSWER_CLOUD.cloudOff());
        } catch (e) { }
      }
      var offline = false;
      try { offline = navigator.onLine === false; } catch (e) {}
      var tail;
      if (signedIn) {
        tail = offline
          ? L('已保存在本机，联网后同步云端。', 'Saved on this device; it will sync when online.')
          : L('正在同步云端。', 'Syncing to the cloud.');
      } else if (cloudOff) {
        tail = L('已保存在本机（云端自动留底已关闭）。', 'Saved on this device only (cloud backup is off).');
      } else {
        tail = offline
          ? L('已保存在本机；联网后会自动备份到云端设备档案。', 'Saved on this device; it will auto-back up to your cloud profile when online.')
          : L('已保存在本机；作答会自动备份到云端设备档案（可在设置关闭）。', 'Saved on this device; answers are auto-backed up to your cloud profile (turn this off in Settings).');
      }
      d.innerHTML = '<span>' + L('已找回 ', 'Restored ') + n + (n === 1 ? L(' 条作答，', ' answer. ') : L(' 条作答，', ' answers. ')) + tail + '</span>' +
        '<button type="button" aria-label="' + L('关闭提示', 'Dismiss') + '">×</button>';
      d.querySelector('button').addEventListener('click', function () { d.parentNode && d.parentNode.removeChild(d); });
      mountNotice(d, true);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { /* 提示失败不影响找回 */ }
  }
  /* 写盘失败提示：配额满/无痕模式下，这笔作答只活在内存里，刷新就没了。
     旧版只往 console 打一行 warn，用户完全不知道，继续做几十题再刷新全丢。
     这里给一条不会自动消失的红条，明确说清"没存上、会丢、怎么办"。 */
  var storageWarnedCount = 0;
  function showStorageUnsaved(detail) {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      /* 同一批失败只提示一次；计数变了说明又丢了一笔，重画一遍。 */
      var count = (detail && detail.count) || 1;
      if (count <= storageWarnedCount) return;
      var old = document.getElementById('tdStorageUnsaved');
      if (old) old.parentNode.removeChild(old);
      var d = document.createElement('div');
      d.id = 'tdStorageUnsaved';
      d.setAttribute('role', 'alert');
      d.style.cssText = 'position:relative;font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;' +
        'background:#fdecea;color:#8a1c12;border:1px solid #e7b4ad;border-radius:8px;' +
        'padding:10px 48px 10px 12px;box-shadow:0 2px 10px rgba(0,0,0,.12)';
      var why = (detail && detail.error) ? (L('（', ' (') + detail.error + L('）', ')')) : '';
      var msg = document.createElement('span');
      var msgB = document.createElement('b');
      msgB.textContent = L('这次改动没能存到本机', 'This change could not be saved on this device');
      msg.appendChild(msgB);
      msg.appendChild(document.createTextNode(why +
        L('：本机存储空间不足或被浏览器限制，现在刷新/关掉页面就会丢失。请先清理空间或用「导出备份」保存，再继续作答。',
          ': storage is full or restricted by the browser. Refreshing or closing the page will lose it. Clear some space or use “Export backup” before continuing.')));
      var x = document.createElement('button');
      x.type = 'button'; x.setAttribute('aria-label', L('关闭提示', 'Dismiss')); x.textContent = '×';
      x.style.cssText = 'position:absolute;top:0;right:0;width:44px;height:44px;border:0;background:transparent;color:inherit;font:18px/1 -apple-system,system-ui,sans-serif;cursor:pointer;border-radius:8px';
      x.addEventListener('click', function () { d.parentNode && d.parentNode.removeChild(d); });
      d.appendChild(msg); d.appendChild(x);
      mountNotice(d);
      storageWarnedCount = count;
    } catch (e) { /* 提示失败也不该挡住答题 */ }
  }
  try {
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('td:storage-write-failed', function (ev) {
        showStorageUnsaved(ev && ev.detail);
      });
    }
  } catch (e6) { }
  /* 资源缺失（离线且没缓存）时 Service Worker 会给一段占位脚本并广播事件；
     页面据此提示"有文件没加载成功"，而不是让功能默默失效、用户以为按钮坏了。 */
  var assetWarned = '';
  function showAssetMissing(detail) {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      var url = (detail && detail.url) || '';
      if (assetWarned === url && document.getElementById('tdAssetMissing')) return;
      assetWarned = url;
      var old = document.getElementById('tdAssetMissing');
      if (old) old.parentNode.removeChild(old);
      var name = url.split('?')[0].split('/').pop() || url;
      var d = document.createElement('div');
      d.id = 'tdAssetMissing';
      d.setAttribute('role', 'alert');
      d.style.cssText = 'font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;' +
        'background:#fff7e6;color:#7a4b00;border:1px solid #f0c98a;border-radius:8px;' +
        'padding:10px 12px;box-shadow:0 2px 10px rgba(0,0,0,.12);display:flex;gap:10px;align-items:center';
      var msg = document.createElement('span');
      msg.style.flex = '1';
      var msgB = document.createElement('b');
      msgB.textContent = name + L(' 没能加载', ' failed to load');
      msg.appendChild(msgB);
      msg.appendChild(document.createTextNode(L('：当前离线且本机没有这一份副本，相关功能暂时不可用。联网后刷新一次即可恢复。',
        ': you are offline and this file is not cached, so the related feature is unavailable. Refresh once you are back online.')));
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.style.cssText = 'flex:none;padding:6px 10px;border-radius:6px;border:1px solid #d9a441;background:#fff;color:#7a4b00;font:inherit';
      retry.textContent = L('重新加载', 'Reload');
      retry.addEventListener('click', function () { try { location.reload(); } catch (e) { } });
      d.appendChild(msg); d.appendChild(retry);
      mountNotice(d);
    } catch (e) { /* 提示失败不影响其它功能 */ }
  }
  try {
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('td:asset-missing', function (ev) { showAssetMissing(ev && ev.detail); });
    }
  } catch (e7) { }
  /* 启动即自动补回：日志是每次写盘同步生成的，语义与主状态一致，补它不会
     「复活」用户已经取消的作答。存档槽/云端备份只在显式 recoverAll() 里用：
     它们是更早的快照，自动跑会把用户后来刻意清掉的答案又翻出来。 */
  try { bootRecover(); } catch (e0) { console.warn('启动找回答案失败', e0); }
  /* 只有「钉子属于本页没加载的单元，而且主状态里确实缺这条作答」才值得拉全量题库。
     以前只要存在任何钉子/日志就拉全册：用户积累了 800+ 条作答后，每次打开单元题
     都把 4 个单元 12 个分片全部下载执行一遍，首屏和交互都被拖垮。 */
  function pendingPinsElsewhere() {
    var need = false;
    pinKeys().forEach(function (k) {
      if (need) return;
      var raw = '';
      try { raw = localStorage.getItem(k) || ''; } catch (e) { return; }
      if (!raw) return;
      var body = k.slice(PIN_PREFIX.length), sep = body.indexOf('@@');
      if (sep <= 0) return;
      var sid = body.slice(0, sep), qid = body.slice(sep + 2);
      var owner = '', tagged = false;
      if (raw.indexOf('#O') === 0) {
        var oe = raw.indexOf('#', 2);
        if (oe >= 2) { owner = raw.slice(2, oe); raw = raw.slice(oe + 1); tagged = true; }
      }
      if (!tagged && ownerNow()) return;
      if (!ownRecord({ o: owner })) return;
      var bar = raw.lastIndexOf('|'), v = bar > 0 ? raw.slice(0, bar) : raw, ts = Number(raw.slice(bar + 1)) || 0;
      if (v === PIN_DEAD || !String(v).trim()) return;
      if (CATALOG[sid]) return; /* 本页已加载：pinMerge 已经处理 */
      var st = secIn(S, sid, true), cur = st.answers && st.answers[qid];
      var has = cur && String((cur && cur.v == null ? '' : cur.v) || '').trim();
      if (has && (Number(cur.ts) || 0) >= ts) return;
      if (st.redoAt && !(ts > Number(st.redoAt))) return;
      need = true;
    });
    return need;
  }
  function bootRecover() {
    var bootPinned = 0;
    try { bootPinned = pinMerge(); } catch (ePin) { }
    var bootRepaired = repairFromJournal();
    if (bootPinned + bootRepaired) showRecovered(bootPinned + bootRepaired);
    /* 启动这一刻题库分片常常还没下完：钉子里的题只有 id、认不出答案键，
       于是 pinMerge 会跳过它们（绝不凭空写一个 correct:false）。全量题库
       一到就再补一次，别让这批作答白等一次刷新。 */
    else if (pendingPinsElsewhere() && typeof window !== 'undefined' && typeof window.TD_LOAD_FULL_BANK === 'function') {
      try {
        window.TD_LOAD_FULL_BANK().then(function () {
          try { var late = pinMerge(); if (late) showRecovered(late); } catch (eLate) { }
        }, function () { });
      } catch (eLoad) { }
    }
    if (!(bootPinned + bootRepaired)) if (typeof setTimeout === 'function') setTimeout(function () {
      try {
        var hinted = 0;
        try { hinted = Number(localStorage.getItem('tdsat_salv_hint_v1') || 0); } catch (e) { }
        if (hinted && Date.now() - hinted < 24 * 3600 * 1000) return;
        var cur = countAnswers(diskState());
        var best = Math.max(backupSummary(SHADOW_KEY), backupSummary('tdsat_progress_save_v1'), backupSummary('tdsat_cloud_backup_v1'));
        if (best > cur + 2) {
          try { localStorage.setItem('tdsat_salv_hint_v1', String(Date.now())); } catch (e) { }
          showSalvageHint(best - cur);
        }
      } catch (e) { }
    }, 1500);
  }
  /* 启动体检前先把「整节被配额吃空」的板块救回来：写盘失败时主状态那一节会
     变成空对象，日志里也只有增量。这里扫一遍本机所有带 sections 的快照，
     只对当前一条答案都没有的板块做只补不减的合并——不覆盖任何已有作答。
     「已经主动清空某一节」的用户可能被翻出旧答案，所以横幅写明来源是本机备份。 */
  (function autoHealLostSections() {
    var D = null, live = {}, snaps = [], i, k, raw, obj;
    var healed = 0;
    try { D = diskState(); } catch (e) { return; }
    function countAns(sec) {
      var a = sec && sec.answers, n = 0;
      if (!a || typeof a !== 'object') return 0;
      Object.keys(a).forEach(function (q) {
        var e = a[q], v = (e && typeof e === 'object') ? e.v : e;
        if (v != null && String(v).trim()) n++;
      });
      return n;
    }
    /* 判定某节是否「本来是空的」只看启动那一刻的答案数：先被错题本补了一条，
       不能因此把后面模考留档里更全的作答挡在外面。 */
    var emptyOk = {};
    Object.keys(D.sections || {}).forEach(function (id) {
      live[id] = countAns(D.sections[id]);
      if (!live[id]) emptyOk[id] = true;
    });
    try {
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (!k || k === KEY || k === JKEY) continue;
        raw = localStorage.getItem(k);
        if (!raw || raw.length < 20 || raw.charAt(0) !== '{') continue;
        try { obj = JSON.parse(raw); } catch (e2) { continue; }
        if (obj && obj.sections && typeof obj.sections === 'object' && !Array.isArray(obj.sections)) snaps.push(obj);
      }
    } catch (e3) { return; }
    snaps.forEach(function (snap) {
      Object.keys(snap.sections).forEach(function (id) {
        var sid = resolveSec(id) || id;
        if (!CATALOG[sid] || (live[sid] > 0 && !emptyOk[sid])) return;
        var inc = snap.sections[id] && snap.sections[id].answers;
        if (!inc || typeof inc !== 'object' || Array.isArray(inc)) return;
        var st = secIn(D, sid, true), got = 0;
        Object.keys(inc).forEach(function (q) {
          var e = inc[q];
          if (!ownRecord(e)) return;
          var v = (e && typeof e === 'object') ? e.v : e;
          if (typeof v === 'number' && isFinite(v)) v = String(v);
          if (typeof v !== 'string' || !v.trim()) return;
          if (st.answers[q] && String(st.answers[q].v == null ? '' : st.answers[q].v).trim()) return;
          st.answers[q] = { v: v, correct: !!(e && typeof e === 'object' && e.correct), ts: (e && typeof e === 'object' && Number(e.ts)) || Date.now() };
          got++;
        });
        if (got) { live[sid] = got; healed += got; }
      });
    });
    /* 第三、四类来源：错题本（matchSec/matchId/given）与模考留档
       （detail 里 section/id/given）。格式不同，按同一口径「只补空节」合入。 */
    try {
      var wb = JSON.parse(localStorage.getItem('tdsat_imported_wrong_v1') || 'null');
      var items = wb && Array.isArray(wb.items) ? wb.items : [];
      items.forEach(function (x) {
        if (!ownRecord(x)) return;
        var sid = resolveSec(x && x.matchSec) || (x && x.matchSec);
        if (!sid || !CATALOG[sid] || (live[sid] > 0 && !emptyOk[sid])) return;
        var q = String((x && x.matchId) || ''), v = x && String(x.given == null ? '' : x.given).trim();
        if (!q || !v) return;
        var st = secIn(D, sid, true);
        if (st.answers[q] && String(st.answers[q].v == null ? '' : st.answers[q].v).trim()) return;
        st.answers[q] = { v: v, correct: false, ts: Number(x.importedAt) || Date.now(), importSrc: 'wrongbook' };
        live[sid] = (live[sid] || 0) + 1; healed++;
      });
    } catch (e6) { }
    try {
      var rs = JSON.parse(localStorage.getItem('tdsat_exam_suite_results_v1') || '[]');
      if (!Array.isArray(rs)) rs = [];
      rs.forEach(function (r) {
        if (!r || r.void || !ownRecord(r) || !Array.isArray(r.detail)) return;
        r.detail.forEach(function (d) {
          var sid = resolveSec(d && d.section) || (d && d.section);
          if (!sid || !CATALOG[sid] || (live[sid] > 0 && !emptyOk[sid])) return;
          var q = String((d && d.id) || ''), v = d && String(d.given == null ? '' : d.given).trim();
          if (!q || !v) return;
          var st = secIn(D, sid, true);
          if (st.answers[q] && String(st.answers[q].v == null ? '' : st.answers[q].v).trim()) return;
          st.answers[q] = { v: v, correct: !!d.correct, ts: Number(r.date) || Date.now(), importSrc: 'exam' };
          live[sid] = (live[sid] || 0) + 1; healed++;
        });
      });
    } catch (e7) { }
    if (healed) {
      try { writeDisk(D); } catch (e4) { }
      try { console.info('自动找回被配额吃掉的作答：' + healed + ' 条'); } catch (e5) { }
      showRecovered(healed);
    }
  })();
  /* 启动体检：占用过高先瘦身，避免下一次答题正好撞在配额上。 */
  if (typeof setTimeout === 'function') setTimeout(function () {
    try {
      var used = 0, k;
      for (var i = 0; i < localStorage.length; i++) { k = localStorage.key(i); used += (localStorage.getItem(k) || '').length; }
      if (used > 3.9 * 1024 * 1024) {
        if (window.TD_STORAGE && window.TD_STORAGE.free) window.TD_STORAGE.free(2, 12);
        else {
          if (window.TD_TrimDrafts) window.TD_TrimDrafts(2);
          if (used > 4.2 * 1024 * 1024 && window.TD_EmergencyClean) window.TD_EmergencyClean(1);
        }
        /* 清完再量一次，只写日志、界面不弹。
           这条「已自动清理」以前每次开页弹一条横幅，iPad 上正好压在单元卡上，
           而它说的并不是用户需要动手的事——真正写不进时才会走 danger 那条红条。 */
        var afterUsed = lsUsed();
        if (afterUsed > 3.9 * 1024 * 1024) {
          try { console.info('本机存储偏满：' + Math.round(afterUsed / 1024) + ' KB，已自动清理可再生成缓存'); } catch (e) { }
        }
      }
    } catch (e) { }
  }, 1200);
  window.addEventListener('storage', function (e) {
    if (e && e.key && e.key !== KEY) return;
    /* 另一个标签页（或云端档案应用）刚把主状态改成更少的一份：先拿本机日志
       把缺的答案补回来，再同步内存，别让这个标签页整页题变成空白。 */
    try { repairFromJournal(); } catch (err) { console.warn('跨标签页补回答题失败', err); }
    syncFromDisk(diskState());
    try { LAST_RAW = localStorage.getItem(KEY); } catch (eLast) { }
  });

  /* 只删可再生的：旧草稿图/矢量、旧笔迹。答题记录、成绩、导入错题
     一概不动。返回释放的大约字符数，给提示用。 */
  window.TD_EmergencyClean = function (keep) {
    var freed = 0, i, k, keys = [];
    function drop(key) {
      try { var n = (localStorage.getItem(key) || '').length; localStorage.removeItem(key); freed += n; } catch (e) { }
    }
    try { if (window.TD_TrimDrafts) window.TD_TrimDrafts(keep > 0 ? keep : 1); } catch (e) { }
    /* 先收集再删：边遍历边 removeItem 会让后面的键前移，漏掉一半。 */
    try {
      var sfx = (window.TD_OWNER && TD_OWNER.scopeSuffix) ? TD_OWNER.scopeSuffix() : '';
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i) || '';
        if (k.indexOf('tdsat_scratch_') !== 0) continue;
        /* 只清当前账号的笔迹：共享设备上不能把另一个账号的草稿当垃圾删掉。 */
        if (sfx && k.slice(-sfx.length) !== sfx) continue;
        keys.push(k);
      }
    } catch (e) { }
    /* 笔迹键按插入顺序，最后 2 个大概率是当前题/刚切的题，留着；其余全清。 */
    keys.slice(0, Math.max(0, keys.length - 2)).forEach(drop);
    return freed;
  };
  /* 本机存储提示分两级：
     danger —— 真的写不进去，答题只在内存里，必须留红条并给一键清理；
     info   —— 启动体检瘦身后仍偏满，只在清不动时出现，同设备 7 天最多一次，
               免得每次开页都横一条挡住内容（iPad 上正好压在单元卡上）。 */
  var STORE_EN = {
    '本机存储已满，刚做的题暂时只存在内存里（先别刷新）。点右边清理旧缓存后会重试保存。':
      'Storage is full — your latest answers are in memory only for now (don’t reload). Tap the button to clear old caches; saving retries right after.',
    '本机存储接近上限，已自动清理旧草稿、分析缓存和较早模考缓存。答题记录不受影响。':
      'Storage is nearly full. Old drafts, analysis cache and earlier mock caches were cleared automatically — your answers are untouched.'
  };
  function lsUsed() {
    var used = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        used += (k || '').length + (localStorage.getItem(k) || '').length;
      }
    } catch (e) { }
    return used;
  }
  function storageWarn(msg, level) {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      var en = false;
      try { en = document.documentElement.getAttribute('lang') === 'en'; } catch (e0) { }
      var danger = level === 'danger';
      /* info 级节流：同一条「已自动清理」7 天内只提示一次。 */
      if (!danger) {
        try {
          var last = Number(localStorage.getItem('tdsat_storewarn_at') || 0);
          if (last && Date.now() - last < 7 * 86400000) return;
          localStorage.setItem('tdsat_storewarn_at', String(Date.now()));
        } catch (e1) { }
      }
      var old = document.getElementById('tdStorageWarn');
      if (old) old.parentNode.removeChild(old);
      /* 页内横幅，不是浮层：以前 fixed 在右下角，iPad 横屏时正好压在单元卡上。
         改成插进内容区顶部的一行提示，页面往下让一行，任何卡片都不会被盖住。 */
      var slot = document.getElementById('tdNoticeSlot');
      if (!slot) {
        slot = document.createElement('div');
        slot.id = 'tdNoticeSlot';
        document.body.insertBefore(slot, document.body.firstChild);
      }
      var d = document.createElement('div');
      d.id = 'tdStorageWarn';
      d.style.cssText = 'position:static;width:auto;max-width:none;margin:0;box-sizing:border-box;' +
        (danger
          ? 'background:#8a1f1f;color:#fff;'
          : 'background:#fff8ea;color:#7a4d00;border-bottom:1px solid #f0dcb6;') +
        'padding:10px 16px;font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;' +
        'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
      var txt = document.createElement('span');
      txt.style.cssText = 'flex:1';
      var zh = msg || (danger
        ? '本机存储已满，刚做的题暂时只存在内存里（先别刷新）。点右边清理旧缓存后会重试保存。'
        : '本机存储接近上限，已自动清理旧草稿、分析缓存和较早模考缓存。答题记录不受影响。');
      txt.textContent = en ? (STORE_EN[zh] || zh) : zh;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = en ? 'Clean up now' : '立即清理空间';
      btn.style.cssText = 'flex:none;border:0;border-radius:8px;padding:7px 10px;font:inherit;font-weight:700;cursor:pointer;' +
        (danger ? 'background:#fff;color:#8a1f1f' : 'background:#7a4d00;color:#fff');
      btn.onclick = function () {
        var freed = 0;
        try { freed = (window.TD_STORAGE && window.TD_STORAGE.free ? window.TD_STORAGE.free(1, 10).freed : window.TD_EmergencyClean(1)) || 0; } catch (e) { }
        var ok = false;
        try { ok = save(); } catch (e2) { ok = false; }
        var kb = Math.max(1, Math.round(freed / 1024));
        if (ok) {
          txt.textContent = en
            ? 'Cleared about ' + kb + ' KB — your answer is saved.'
            : '已清理约 ' + kb + ' KB 缓存，刚做的题已经保存。';
          btn.parentNode && btn.parentNode.removeChild(btn);
          setTimeout(function () { try { d.parentNode && d.parentNode.removeChild(d); } catch (e) { } }, 5000);
        } else {
          txt.textContent = en
            ? 'Cleared about ' + kb + ' KB, but saving still fails. Don’t reload — close other tabs or clear browser data, then try again.'
            : '已清理约 ' + kb + ' KB，但仍写不进。先别刷新；关掉其他页面或清浏览器缓存后再试。';
        }
      };
      d.appendChild(txt); d.appendChild(btn);
      slot.appendChild(d);
      setTimeout(function () { try { d.parentNode && d.parentNode.removeChild(d); } catch (e) { } }, danger ? 20000 : 12000);
    } catch (e) { }
  }
  /* ---------- grading：唯一实现在 grade-core.js（window.TDGrade），本 core 与 exam-core.js 共用 ---------- */
  /* 历史上这里是与 exam-core.js 手工同步的拷贝，容差分母基准曾分叉（2026-11 合一）。 */
  /* 不直接解引用 window.TDGrade：判分脚本偶发晚到/加载失败时，整页不该因此白屏。 */
  var isCorrect = function (q, v) {
        var g = window.TDGrade;
        if (g && g.isCorrect) return g.isCorrect(q, v);
        /* 判分器没到 ≠ 答错。这里必须交回 null（未判分），绝不能 return false：
           旧实现在 grade-core 404 / 弱网晚到时把每一道作答都判成错，
           于是成绩单 0 分、错题台账凭空变长（wrongLog 只增不删，擦都擦不掉）。
           作答文本照常保存，等判分器到位后由 refreshVerdict 重判。 */
        try { console.error('判分模块未加载，本次作答记为未判分（不影响已有成绩）'); } catch (e) { }
        return null;
      };

  /* Re-grade a HISTORIC stored answer against the CURRENT bank answer.
     Verdicts saved at answer time go stale when the answer key is later
     corrected (e.g. T13's 11 fixed answers). The wrong-book must not show
     "your answer A / correct answer A" as a mistake. A record is still wrong
     only if it fails the authoritative grader under today's answer key. */
  function stillWrong(q, given) {
    if (!q) return true;
    var g = given == null ? '' : String(given).trim();
    if (!g) return true;
    return !isCorrect(q, g);
  }
  /* 旧档案/云端合并可能把 correct 存成字符串或 1/0；只认明确真值，避免
     'false' 被 truthy 当成答对。 */
  /* 云端/手工导入可能把布尔写成 Python 风格 'True'/'FALSE'：先 trim+小写。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isRightFlag(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  function isWrongFlag(v) { v = flagKey(v); return v === false || v === 0 || v === 'false' || v === '0'; }
  function computeStats(id, src) {
    id = resolveSec(id);
    var qs = CATALOG[id] || [], st = secIn(src, id, false) || { answers: {}, cursor: 0 };
    var answered = 0, correct = 0;
    qs.forEach(function (q) {
      var a = st.answers[q.id];
      if (a && a.v != null && String(a.v).trim() !== '') {
        answered++;
        if (isRightFlag(a.correct)) correct++;
      }
    });
    /* 课外完成（preDone，2026-12-14）：学生在用本站之前就已经把这套题
       在纸上/别处做完了，没有逐题作答可录。这里只标「已完成」，绝不伪造
       answers —— 正确率分母仍是真实作答数，错题本也不会多出没做过的题。
       只影响「完成度」这一件事：percent / completed 跟着变，accuracy 不变。 */
    var preDone = !!st.preDone;
    return {
      total: qs.length, answered: answered, correct: correct, wrong: answered - correct,
      percent: preDone ? 100 : (qs.length ? Math.round(answered / qs.length * 100) : 0),
      accuracy: answered ? Math.round(correct / answered * 100) : 0,
      completed: qs.length > 0 && (answered === qs.length || preDone),
      preDone: preDone,
      cursor: st.cursor || 0
    };
  }
  function stats(id) { return computeStats(id, S); }
  function setAnswer(id, qid, v, opts) {
    if (!CATALOG[id]) return null;
    var q = (CATALOG[id] || []).find(function (x) { return x.id === qid; });
    if (!q) return null;
    /* 交卷锁定（2026-12 需求）：板块一旦提交，任何入口都不允许再写或清这道题的
       作答——结果页跳转、错题回顾、URL 直开、控制台调用统统到不了写盘那一步。
       这是数据层的最后一道闸，UI 入口在 drill.js / wrong-page.js / jiangyi-page.js
       各自关掉，但就算哪天漏了一个入口，答案也改不掉。 */
    var cur = secIn(S, id, false) || {};
    /* 另一个标签页刚交卷时，本页内存里的 S 还是旧的；但大仓库的跨标签广播
       已经把最新整包写进 mem，localStorage.getItem 读得到。这里再查一次磁盘
       副本，否则交卷前开着的旧标签能改已交卷的答案（成绩还能被改高）。 */
    if (!(opts && opts.fix)) {
      /* 跨标签交卷锁：只有磁盘原文确实变了（别的标签/云端写过）才解析整包；
         本标签刚写过的盘就是 LAST_RAW，S 已是同一份，不再每次点选都 JSON.parse+normalize。 */
      var rawNow = null;
      try { rawNow = localStorage.getItem(KEY); } catch (eRaw) { rawNow = null; }
      if (rawNow && rawNow !== LAST_RAW) {
        var diskCur = null;
        try { diskCur = secStateDisk(id) || null; } catch (eDisk) { diskCur = null; }
        LAST_RAW = rawNow;
        if (diskCur && isRightFlag(diskCur.submitted)) return null;
      }
    }
    /* opts.fix：只有错题本「订正本题」传，别的入口照旧锁死。 */
    if (isRightFlag(cur.submitted) && !(opts && opts.fix)) return null;
    return mutateSection(id, function (st, D) {
      if (v == null || String(v).trim() === '') { delete st.answers[qid]; try { pinTomb(id, qid); } catch (eTomb) { } }
      else {
        var correctNow = isCorrect(q, v);
        /* 错题台账：答错的那一刻落到 st.wrongLog（只增不删），
           之后订正/清空作答都不会把「曾经错过」抹掉，错题回顾据此保留已订正记录。
           correctNow 为 null 表示判分器缺失、这次没判分：不记错题，也不写 correct:false。 */
        if (correctNow === false && !(opts && opts.live)) {
          /* 2026-12-11：原来只写「第一次错的答案」并永不再改，于是
             ① 敲数字时第一个字符就被判错记进去（"1" 落进台账，最后写的 1.732 反而没记）；
             ② 单击 A 又改成 B，台账里永远留着 A。
             现在：输入过程不记账（drill.js 传 opts.live，等停手 800ms 再提交），
             真错的时候以「最后一次错的答案」为准，第一次的那份另存 firstV 备查。 */
          st.wrongLog = st.wrongLog || {};
          var prevW = st.wrongLog[qid];
          var firstV = (prevW && prevW.firstV && String(prevW.firstV).trim()) ? String(prevW.firstV) : String(v);
          var times = (Number(prevW && prevW.n) || 0);
          st.wrongLog[qid] = { v: String(v), firstV: firstV, n: times > 0 ? times : 1, ts: Date.now(), o: ownerNow() };
        }
        st.answers[qid] = { v: String(v), correct: correctNow, ts: Date.now(), o: ownerNow() };
      }
      st.completed = computeStats(id, D).completed;
      D.last = { sec: id, qid: qid, ts: Date.now() };
      return st.answers[qid] || null;
    });
  }
  /* Re-grade a stored answer and persist it via the disk-first mutation path.
     Used by the result page so a verdict refresh never round-trips a stale
     whole-state snapshot. */
  function refreshVerdict(id, qid, given) {
    /* 原条件少一层括号：`!q || !a || 有答案` 一旦 a 不存在就会去写 a.correct，
       TypeError 直接把成绩页打崩。而且空作答时反而跳过了清零，旧的 correct
       会留在记录里。这里拆成显式两步：缺题/缺记录只返回 false，有作答才判分，
       没作答一律记为 false。 */
    return mutateSection(id, function (st) {
      var q = (CATALOG[id] || []).find(function (x) { return x.id === qid; });
      var a = st.answers[qid];
      if (!q || !a) return false;
      var answered = a.v != null && String(a.v).trim() !== '';
      /* 判分器缺失时 isCorrect 返回 null：保留原记录（可能已经是正确答案），
         不要把它改写成一个新的"错"。 */
      var now = answered ? isCorrect(q, a.v) : false;
      if (now === null) return null;
      a.correct = now;
      return a.correct;
    });
  }
  function setCursor(id, i, last) {
    mutateSection(id, function (st, D) {
      st.cursor = i;
      if (last && typeof last === 'object') D.last = { sec: last.sec || id, qid: last.qid || '', ts: last.ts || Date.now() };
    }, true);
  }
  /* 标记/取消「课外完成」。写盘走 mutateSection（磁盘优先），云端同步由
     常规 save→push 链路接管，不需要额外调用。 */
  function markPreDone(id, on) {
    id = resolveSec(id);
    if (!CATALOG[id]) return null;
    return mutateSection(id, function (st, D) {
      if (on) st.preDone = Date.now(); else delete st.preDone;
      st.completed = computeStats(id, D).completed;
      return !!st.preDone;
    });
  }
  /* 把某个板块一次性填成「全对」（2026-12-14，Tim 明确要求）。
     用途：学生在本站之前就把这套题做完了，要的是「进度 + 正确率都按做完算」。
     和 preDone 的区别：preDone 只标完成、不动正确率；这里是真写作答。
     刻意做对的三件事：
       · 每道题都先拿 isCorrect 验收，写进去的字符串必须真能判对，
         不靠"反正没人看"直接塞 correct:true —— 判分口径换了以后不会露馅；
       · 不写 wrongLog：这不是"做错过"，错题本不该多出没做过的题；
       · 每条作答打 seed:1 标记，撤销时只删自己造的，绝不动学生真做过的作答。 */
  function seedForms(q) {
    var out = [];
    var type = String(q.type || '').trim().toLowerCase();
    if (/^mcq/i.test(type)) { out.push(String(q.answer == null ? '' : q.answer).trim()); return out; }
    if (q.values && q.values.length > 1) {
      /* 双空题：单框里按 "第一空, 第二空" 提交。 */
      out.push(q.values.map(function (v) {
        var n = Number(v);
        return Number.isFinite(n) ? String(n) : String(v);
      }).join(', '));
      return out;
    }
    /* 备选同时来自 value 与 answer：有的题 value 只写一个分数，真正能给
       学生抄的短小数挂在 answer 里（例：SP1-027 的 -.3267 / -.327）。 */
    var toks = String(q.value == null ? '' : q.value).split(/[,;|]|\bor\b/i)
      .concat(String(q.answer == null ? '' : q.answer).split(/[,;|]|\bor\b/i));
    toks.forEach(function (raw) {
      var t = String(raw).trim();
      if (!t) return;
      out.push(t);
      var n = null, fr = /^(-?)(\d+)\/(\d+)$/.exec(t);
      if (fr && +fr[3] !== 0) n = (+fr[1].replace('-', '-1') * 0 + (fr[1] === '-' ? -1 : 1) * (+fr[2] / +fr[3]));
      else if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(t)) n = Number(t);
      if (n == null || !Number.isFinite(n)) return;
      for (var d = 4; d >= 0; d--) {
        var s2 = n.toFixed(d);
        out.push(s2, s2.replace(/^0\./, '.'), s2.replace(/^(-?)0\./, '$1.'));
      }
    });
    return out;
  }
  /* 目录壳（CATALOG）在浏览器里只有 id/unit/no/section/origin 这五个字段，
     type/value/answer 躺在全量题库里、还是另一批对象。填全对要读这三样，
     所以这组接口先把全量题库要到手，再按 id 去库里取真身。 */
  var FULL_TRY = null;
  function withFullBank(fn) {
    var ks = Object.keys(CATALOG), probe = null;
    for (var i = 0; i < ks.length; i++) {
      if ((CATALOG[ks[i]] || []).length) { probe = CATALOG[ks[i]][0]; break; }
    }
    var slim = probe && probe.answer == null && probe.type == null;
    if (slim && typeof window.TD_LOAD_FULL_BANK === 'function') {
      if (!FULL_TRY) {
        FULL_TRY = Promise.resolve(window.TD_LOAD_FULL_BANK()).catch(function () { FULL_TRY = null; });
      }
      return FULL_TRY.then(function () { return fn(); });
    }
    return Promise.resolve(fn());
  }
  /* 目录壳 → 全量题。拿不到真身就原样返回，让上层按「凑不出」处理。 */
  function qFull(q) {
    if (!q) return q;
    if (q.answer != null || q.type) return q;
    var hit = BY_ID[q.id];
    if (hit && (hit.answer != null || hit.type)) return hit;
    var pools = [window.TD_BANK, window.__TD_BANK_FULL];
    for (var i = 0; i < pools.length; i++) {
      var B = pools[i];
      if (!B) continue;
      /* 先翻生效池（questions 是真身），再翻 all；壳字段的对象一律跳过 ——
         all 里可能还是那批只有 id/section 的目录壳。 */
      var lists = [B.questions || [], B.all || []];
      for (var l = 0; l < lists.length; l++) {
        var arr = lists[l];
        for (var j = 0; j < arr.length; j++) {
          var x = arr[j];
          if (x && x.id === q.id && (x.answer != null || x.type)) return x;
        }
      }
    }
    return q;
  }

  function markAllCorrectNow(id, on) {
    id = resolveSec(id);
    if (!CATALOG[id]) return null;
    var qs = CATALOG[id] || [];
    if (!qs.length) return null;
    if (!on) {
      /* 撤销只撤自己造的：seed 标记之外的作答（学生真做过的）原样保留。 */
      return mutateSection(id, function (st, D) {
        var removed = 0;
        Object.keys(st.answers || {}).forEach(function (qid) {
          var a = st.answers[qid];
          if (a && a.seed) { delete st.answers[qid]; removed++; }
        });
        if (removed) { delete st.submitted; }
        st.completed = computeStats(id, D).completed;
        return removed;
      });
    }
    /* 先全部算好「能判对的输入」，有任何一道凑不出就整体不写：
       半真半假的记录比不记录更坏。 */
    var plan = [], missing = [];
    qs.forEach(function (q) {
      q = qFull(q);
      var cands = seedForms(q), hit = null;
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (c && isCorrect(q, c) === true) { hit = c; break; }
      }
      if (hit == null) missing.push(q.id); else plan.push({ q: q, v: hit });
    });
    if (missing.length) return { ok: false, missing: missing };
    return mutateSection(id, function (st, D) {
      var ts = Date.now(), o = ownerNow(), kept = 0;
      plan.forEach(function (x) {
        var had = st.answers[x.q.id];
        /* 学生真做过的作答（没有 seed 标记）绝不覆盖：这里只补空缺。 */
        if (had && !had.seed) { kept++; return; }
        st.answers[x.q.id] = { v: x.v, correct: true, ts: ts, o: o, seed: 1 };
      });
      /* 交卷：磁贴才是「已完成」而不是「进行中」，结果页也按交过卷渲染。 */
      st.submitted = true;
      delete st.preDone;
      st.completed = true;
      D.last = { sec: id, qid: plan[plan.length - 1].q.id, ts: ts };
      return { ok: true, filled: plan.length - kept, kept: kept };
    });
  }
  function markAllCorrect(id, on) { return withFullBank(function () { return markAllCorrectNow(id, on); }); }

  function markAllCorrectMany(ids, on) {
    var list = (ids || []).slice();
    return withFullBank(function () {
      var done = [], failed = [];
      list.forEach(function (id) {
        var r = markAllCorrectNow(id, on);
        if (r === null) { failed.push({ id: resolveSec(id), reason: 'no-such-section' }); return; }
        if (r && r.ok === false) { failed.push({ id: resolveSec(id), missing: r.missing }); return; }
        done.push(resolveSec(id));
      });
      return { done: done, failed: failed };
    });
  }
    /* 批量版：给一组板块 id，返回真正改动过的列表（供一次性补录用）。 */
  function markPreDoneMany(ids, on) {
    var out = [];
    (ids || []).forEach(function (id) {
      var r = markPreDone(id, on);
      if (r !== null) out.push(resolveSec(id));
    });
    return out;
  }
  function toggleMark(id, qid) {
    return mutateSection(id, function (st) { st.marks[qid] = !st.marks[qid]; return st.marks[qid]; });
  }
  function unitStats(u) {
    var ids = SECS.filter(function (s) { return UNIT_OF(s) === u; });
    var t = 0, a = 0, c = 0, done = 0;
    ids.forEach(function (s) {
      var x = stats(s); t += x.total; a += x.answered; c += x.correct;
      if (x.completed) done++;
    });
    return { total: t, answered: a, correct: c, sections: ids.length, completedSections: done,
      percent: t ? Math.round(a / t * 100) : 0 };
  }
  function globalStats() {
    var t = 0, a = 0, c = 0, done = 0;
    SECS.forEach(function (s) {
      var x = stats(s); t += x.total; a += x.answered; c += x.correct;
      if (x.completed) done++;
    });
    return { total: t, answered: a, correct: c, sections: SECS.length, completedSections: done,
      percent: t ? Math.round(a / t * 100) : 0,
      accuracy: a ? Math.round(c / a * 100) : 0, bank: (BANK.questions || []).length };
  }
  function wrongList() {
    var out = [];
    SECS.forEach(function (s) {
      var st = secState(s, false);
      if (!st) return;
      CATALOG[s].forEach(function (q) {
        if (q.dup) return;   /* 与教材重复的精编题不进错题本 */
        var a = st.answers[q.id];
        if (a && isWrongFlag(a.correct)) out.push({ sec: s, unit: UNIT_OF(s), q: q, given: a.v });
      });
    });
    return out;
  }

  /* ---------- the whole app has exactly four modules ---------- */
  function nav(active) {
    /* 全站导航只有一处实现：site-nav.js。这里保留旧的调用签名（drill/wrong 仍在调），
       但不再自己拼一份五项导航 —— 两份 innerHTML 抢同一个 #appnav 就是「讲义页少一项」。 */
    if (!window.TD_NAV) return;
    if (active === 'exam') {
      var mode = new URLSearchParams(location.search).get('mode') || '';
      active = mode === 'quiz' ? 'quiz' : 'mock';
    }
    window.TD_NAV.render(active);
  }

  function crumb(parts) {
    return '<div class="crumb">' + parts.map(function (p, i) {
      return (i ? '<span class="sep">›</span>' : '') +
        (p.href ? '<a href="' + p.href + '">' + p.text + '</a>' : '<b>' + p.text + '</b>');
    }).join('') + '</div>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function unit(u) { return UNITS.find(function (x) { return x.id === u; }) || {}; }
  function unitName(u) { var x = unit(u); return 'U' + u + ' · ' + (x.cn || ''); }
  function secUrl(s, i) {
    return 'drill.html?unit=' + UNIT_OF(s) + '&sec=' + encodeURIComponent(s) + (i ? '&i=' + i : '');
  }
  /* 板块名统一为「1.1 线性方程与函数图像」：代码与名称之间用空格，不再用「·」。
     做题页顶栏、页脚、导语、结果标题共用这一个来源，避免同一条板块名在不同位置
     一半带点一半不带。 */
  /* 旧链接（drill.html?sec=2.6）落到的板块可能已被并/改号，SECTION_CN 里没有它的名字，
     以前直接拼成「2.6 undefined」。这里顺着首题的 section 找回真名，找不到就退回中性叫法，
     绝不把 undefined 印到标题上。 */
  function secNameOf(s) {
    var nm = SECTION_CN[s];
    if (nm && nm !== s) return nm;
    var list = CATALOG[s] || [];
    var sid = (list.length && list[0] && list[0].section) || '';
    if (sid && sid !== s && SECTION_CN[sid]) return SECTION_CN[sid];
    return '';
  }
  function sectionLabel(s) {
    var own = SECTION_CN[s];
    var withId = function (id, name) {
      /* 名字自己已经带编号（「Topic 23 · …」「4.5 圆（练习册）」）时不再重复拼 id。 */
      if (/^\d\.\d\.T[\dA-Z]+$/.test(id)) return name;
      if (/^\d[\d.]*\s/.test(name)) return name;
      return id + ' ' + name;
    };
    if (own && own !== s) return withId(s, own);
    /* 旧链接（drill.html?sec=2.6）落到的板块已被并号/改名，SECTION_CN 里查不到名字，
       原来会直接拼成「2.6 undefined」。顺着首题的 section 找回真名，
       再不行就报「Section 2.6」这种中性叫法，绝不让 undefined 露出来。 */
    var list = CATALOG[s] || [];
    var sid = (list.length && list[0] && list[0].section) || '';
    if (sid && sid !== s && SECTION_CN[sid]) return withId(sid, SECTION_CN[sid]);
    return withId(s, 'Section ' + s);
  }

  function groupTag(s) { return isLegacy(s) ? '精编原题组' : '教材板块'; }
  function secHref(s) { return secUrl(s, 1); }
  function unitHref(u) {
    var list = unitSections(u); return list.length ? secUrl(list[0], 1) : 'drill.html';
  }

  window.TD_APP = {
    refreshCatalog: buildCatalog,
    BANK: BANK, CATALOG: CATALOG, SECS: SECS, UNITS: UNITS, SECTION_CN: SECTION_CN, SECTION_SUB: SECTION_SUB,
    UNIT_OF: UNIT_OF, URL: URL, state: S, save: save, secState: secState, stats: stats,
    setAnswer: setAnswer, setCursor: setCursor, toggleMark: toggleMark, isCorrect: isCorrect,
    markPreDone: markPreDone, markPreDoneMany: markPreDoneMany,
    markAllCorrect: markAllCorrect, markAllCorrectMany: markAllCorrectMany,
    stillWrong: stillWrong, refreshVerdict: refreshVerdict,
    unitStats: unitStats, globalStats: globalStats, wrongList: wrongList,
    nav: nav, crumb: crumb, esc: esc, unit: unit, unitName: unitName,
    secUrl: secUrl, sectionLabel: sectionLabel, secNameOf: secNameOf, isLegacy: isLegacy,
    unitSections: unitSections, groupTag: groupTag, secHref: secHref, unitHref: unitHref,
    isTopicSection: isTopicSection, topicSections: topicSections, topicGroup: topicGroup,
    isSpecialSection: isSpecialSection, specialSections: specialSections, specialGroup: specialGroup,
    specialGroupNode: specialGroupNode,
    resolveSec: resolveSec, sectionAliases: SECTION_ALIAS, aliasMap: ALIAS,
    secStateDisk: secStateDisk,
    /* 答案找回接口：云端整份替换、跨标签页覆盖、配额写盘失败之后都由这里兜底。 */
    repairFromJournal: repairFromJournal, recoverFromArchive: recoverFromArchive, recoverAll: recoverAll,
    countAnswers: countAnswers, backupSummary: backupSummary, shadowWrite: shadowWrite, answerPack: answerPack,
    snapKeys: snapKeys,
    clearJournal: function () { journalFrags = null; try { localStorage.removeItem(JKEY); } catch (e) { } },
    hasPending: function () { try { return JSON.stringify(S) !== BASE; } catch (e) { return false; } }
  };
})();
