/* 作答归属戳（原 owner-tag.js，2026-11-30 并入本文件：四页都加载 grade-core.js，
 * 合并后错题归属判定与判分同在一条被所有页面保证加载的链上，避免再往四份 HTML 里插脚本行）。
 *
 *
 * 事故面（Tim 2026-11-30：「错题记录，记录了很多，不是我的错题，很多其他用户都说了」）：
 * 错题本是按题 id 汇总的，只要本机存档里有记录就出卡。而这台设备上的存档
 * 没有账号边界——甲做过错题、乙在同一台机器登录后，甲的记录照样算进乙的错题本。
 * 用户除了逐条点「不是我的错题」之外没有任何办法，这是产品缺陷。
 *
 * 解法：每条作答/错题台账/模考结果记一个 o（owner）字段。
 *   - 写入时打上当时的账号（未登录是 guest）。
 *   - 错题本只收「自己的」：owner 为空或等于当前账号才算。
 *   - 旧数据没有 o：首启把当时的账号记成设备归属（tdsat_owner_device_v1），
 *     据此判定；登录成功时 adopt() 把空/guest 的记录认领给该账号
 *     （同一个人先游客后登录，不该把自己的题算成别人的）。
 *   - 换账号后，上一个账号的记录带的是它的 o → 自动不计入，无需用户手动清。
 *
 * 只做标记与判定，一个字节的业务数据都不改：成绩、作答内容、题库都不动。
 */
(function () {
  var PROFILE = 'tdprofile_v1';
  var DEV = 'tdsat_owner_device_v1';
  var STAMP = 'tdsat_owner_stamped_v1';
  var APP = 'tdsat_app_v1';
  var RESULTS = 'tdsat_exam_suite_results_v1';
  var JY = 'tdsat_jiangyi_v1';
  var IMPORT = 'tdsat_imported_wrong_v1';

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function parse(k) {
    try { var o = JSON.parse(read(k) || 'null'); return o && typeof o === 'object' ? o : null; }
    catch (e) { return null; }
  }
  function profileOwner() {
    var p = parse(PROFILE);
    return String((p && p.owner) || 'guest');
  }
  function devOwner() { var d = read(DEV); return d == null ? '' : String(d); }
  function current() { return profileOwner(); }
  /* 一条作答/台账/成绩的归属：优先 o，兼容旧字段 owner。 */
  function of(a) {
    if (!a || typeof a !== 'object') return '';
    var o = a.o == null ? a.owner : a.o;
    return o == null ? '' : String(o);
  }
  /* 'guest' 是「还没登录时的本机占位值」，不是账号身份。以前把它当成普通字符串
     比较：设备首启记下 guest，之后云端匿名账号把 profile.owner 写成 uid，
     guest !== uid，于是所有未登录期间做的题（以及设备戳是 guest 的全部记录）
     都被判成「别人的」——错题本直接变 0 张，成绩页也少数据。
     这里把 guest 统一归一成空串：空的按设备归属判，设备归属也空就算自己的。 */
  function identity(x) {
    var s = String(x == null ? '' : x).trim();
    return (s && s !== 'guest') ? s : '';
  }
  /* 是否算「我的」：没标的按设备归属判；设备归属也没记录时返回 true，
     宁可多显示也别把用户自己的历史藏掉（藏数据比多显示更难被用户接受）。 */
  function mine(a) {
    var me = identity(current());
    var o = identity(of(a));
    if (o) return o === me;
    var d = identity(devOwner());
    if (d) return d === me;
    return true;
  }
  function other(a) { return !mine(a); }

  /* 首启把「这台设备上这批无主数据算谁的」定下来。只写一次标记。 */
  function stampDevice() {
    if (read(STAMP)) return;
    var dev = current();
    write(DEV, dev);
    write(STAMP, '1');
  }

  /* 登录成功后认领：空/guest 的记录属于「就是这台设备的这个人」，改成 uid。
     已经带别的 uid 的记录一律不动（那是上一个账号的，认领会把别人的算成自己的）。 */
  function adopt(uid) {
    uid = String(uid || '');
    if (!uid || uid === 'guest') return 0;
    var n = 0;
    function claim(rec) {
      if (!rec || typeof rec !== 'object') return;
      var o = of(rec);
      if (o && o !== 'guest') return;
      rec.o = uid; n++;
    }
    var app = parse(APP);
    if (app && app.sections && typeof app.sections === 'object') {
      Object.keys(app.sections).forEach(function (sid) {
        var s = app.sections[sid]; if (!s || typeof s !== 'object') return;
        var ans = s.answers || {}, wl = s.wrongLog || {};
        Object.keys(ans).forEach(function (qid) { claim(ans[qid]); });
        Object.keys(wl).forEach(function (qid) { claim(wl[qid]); });
      });
      if (n) write(APP, JSON.stringify(app));
    }
    var res = parse(RESULTS);
    if (Array.isArray(res)) {
      res.forEach(function (r) { claim(r); });
      if (n) write(RESULTS, JSON.stringify(res));
    }
    var jy = parse(JY);
    if (jy && jy.answers && typeof jy.answers === 'object') {
      Object.keys(jy.answers).forEach(function (qid) { claim(jy.answers[qid]); });
    }
    if (jy && n) write(JY, JSON.stringify(jy));
    /* 导入错题也是本机记录：登录时把无主/guest 的条目认领给当前账号，
       否则升级后自己的导入会因设备归属变化而消失。 */
    var imp = parse(IMPORT), ni = 0;
    if (imp && Array.isArray(imp.items)) {
      imp.items.forEach(function (it) { var before = n; claim(it); if (n > before) ni++; });
      if (ni) write(IMPORT, JSON.stringify(imp));
    }
    write(DEV, uid);
    /* 草稿/笔迹也要跟账号走：登录前写在 local 作用域的草稿，属于这台设备
       当前的人，登录成功后搬到该账号；A 退出后 B 登录，B 的 draftKey 不同，
       永远读不到 A 的键。 */
    adoptDraftKeys();
    moveDraftScope('local', uid);
    return n;
  }

  /* ---------- 草稿/笔迹的账号作用域 ----------
     草稿键历史上是全局的（tdsat_draft_v1_<qid> 等），同一台电脑换账号后
     B 会直接读到 A 的草稿和缩略图。这里给所有草稿键加 @o<owner> 后缀：
       - 登录账号：@o<encodeURIComponent(uid)>
       - 未登录/游客：@olocal（设备本机作用域）
     换账号后键名不同，读写天然隔离；旧的无后缀键只迁移一次，归当前账号。 */
  var DRAFT_SCOPE_MARK = 'tdsat_draft_scope_v1';
  var DRAFT_PREFIXES = [
    'tdsat_scratch_', 'tdsat_draft_v1_', 'tdsat_draft_vec_v1_',
    'tdsat_draft_index_v1', 'tdsat_draft_vec_index_v1',
    'tdsat_draft_cloud_idx_v1', 'tdsat_draft_outbox_v1', 'tdsat_draft_del_v1'
  ];
  function scopeId() { return identity(current()) || 'local'; }
  function scopeSuffix() { return '@o' + encodeURIComponent(scopeId()); }
  function draftKey(base) { return String(base == null ? '' : base) + scopeSuffix(); }
  function hasDraftPrefix(k) {
    for (var i = 0; i < DRAFT_PREFIXES.length; i++) {
      if (k.indexOf(DRAFT_PREFIXES[i]) === 0) return true;
    }
    return false;
  }
  function adoptDraftKeys() {
    if (read(DRAFT_SCOPE_MARK)) return 0;
    var keys = [], i;
    try {
      for (i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && hasDraftPrefix(k) && k.indexOf('@o') < 0) keys.push(k);
      }
    } catch (e) { keys = []; }
    var moved = 0;
    keys.forEach(function (k) {
      var v = read(k), target = draftKey(k);
      if (v != null && read(target) == null) { if (write(target, v)) moved++; }
      try { localStorage.removeItem(k); } catch (e2) { }
    });
    write(DRAFT_SCOPE_MARK, '1');
    return moved;
  }
  function moveDraftScope(fromId, toId) {
    fromId = identity(fromId) || 'local';
    toId = identity(toId) || 'local';
    if (fromId === toId) return 0;
    var from = '@o' + encodeURIComponent(fromId);
    var to = '@o' + encodeURIComponent(toId);
    var keys = [], i;
    try {
      for (i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && hasDraftPrefix(k) && k.slice(-from.length) === from) keys.push(k);
      }
    } catch (e) { return 0; }
    var moved = 0;
    keys.forEach(function (k) {
      var base = k.slice(0, -from.length), target = base + to;
      var v = read(k);
      if (v != null && read(target) == null && write(target, v)) moved++;
      try { localStorage.removeItem(k); } catch (e2) { }
    });
    return moved;
  }

  /* 「只保留我的」：把所有不属于当前账号的作答/台账/成绩条目从本机存档里剔掉。
     比逐个点按钮彻底，但也更狠，所以单独提供、由用户明确点击才执行。 */
  function pruneOthers() {
    var removed = 0;
    /* 删之前先原样备份要动的三个键（只留最近一次）：误删还能从本机找回。 */
    write('tdsat_prune_backup_v1', JSON.stringify({ at: Date.now(), app: read(APP), results: read(RESULTS), jy: read(JY) }));
    function drop(obj) {
      Object.keys(obj || {}).forEach(function (k) {
        var v = obj[k];
        if (v && typeof v === 'object' && of(v) && of(v) !== current()) { delete obj[k]; removed++; }
      });
    }
    var app = parse(APP);
    if (app && app.sections) {
      Object.keys(app.sections).forEach(function (sid) {
        var s = app.sections[sid]; if (!s) return;
        drop(s.answers); drop(s.wrongLog);
      });
      write(APP, JSON.stringify(app));
    }
    var res = parse(RESULTS);
    if (Array.isArray(res)) {
      var keep = res.filter(function (r) { return mine(r); });
      removed += res.length - keep.length;
      write(RESULTS, JSON.stringify(keep));
    }
    var jy = parse(JY);
    if (jy && jy.answers) { drop(jy.answers); write(JY, JSON.stringify(jy)); }
    return removed;
  }

  stampDevice();
  /* 旧版无后缀草稿只迁移一次；迁移目标就是此刻登录的账号（未登录则 local）。 */
  adoptDraftKeys();
  window.TD_OWNER = {
    current: current,
    of: of,
    mine: mine,
    other: other,
    adopt: adopt,
    pruneOthers: pruneOthers,
    devOwner: devOwner,
    draftKey: draftKey,
    scopeSuffix: scopeSuffix,
    adoptDraftKeys: adoptDraftKeys,
    moveDraftScope: moveDraftScope,
    KEY: { APP: APP, RESULTS: RESULTS, JY: JY }
  };
})();

/* grade-core.js — 判分唯一实现（练习 app-core.js 与模考 exam-core.js 共用）。
 *
 * 历史：这两个 core 曾各持一份手工同步的拷贝（"Keep in sync" 注释形同虚设），
 * 容差分母基准一度分叉（1% 频带基于学生答案而非标准答案）。2026-11 合一到本文件，
 * 由 HTML 在两个 core 之前加载，经 window.TDGrade 暴露。
 *
 * 语义依据（与 test/grading.test.js 回归测试对齐；口径 = College Board
 * SAT Test Directions «Student-Produced Responses»，2026-12 起 100% 对齐）：
 *   acceptedValues(q).some(a => sameExact(a, x) || sameBox(a, entry))
 *   a = 题库标准答案；entry = 学生输入原文（已过答题卡格位校验）。
 *   官方没有「1% 容差」这条规则：要么精确相等，要么是标准答案在
 *   「填满格子」精度上的截断/四舍五入。所以 152 输 153 判错。
 */
(function () {
  'use strict';

  /* Grid-in entry & grading — College Board / Bluebook official rules.
     · rejects % $ , letters or spaces; box capacity 5 chars (6 with minus)
     · improper fractions allowed (3 1/2 must be typed 7/2, "31/2" = 31 halves)
     · a repeating decimal must FILL the box: 2/3 accepts .6666/.6667/
       0.666/0.667 but NOT .66/.67. Exact short decimals (3.5, .0625)
       are fine as-is. If more than one answer works, enter any one. */
  function gridEntry(raw) {
    if (raw == null) return null;
    /* 学生从 PDF/截图复制、或在 Mac/iOS 上打出来的减号常是 U+2212「−」或
       en/em dash「–」「—」，还有零宽字符与不换行空格。这些看上去就是负号，
       直接拿正则挡掉会让「答对了却判错」。先归一成 ASCII '-' 再进格规则。 */
    var s = String(raw).replace(/[\u00a0\u200b\u200c\u200d\ufeff]/g, '').trim()
      .replace(/[\u2212\u2013\u2014]/g, '-');
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/.test(s)) return null; // no % $ , letters or spaces
    /* 答题卡是 5 格（负数 6 格）。本站输入是单个文本框、maxlength 6，学生常多打
       一个尾随 0（"176.00" 共 6 字符）：数值完全等价，却因为超格被判错。
       先在「带小数点」的情况下剥掉尾随 0（"176.00"→"176."→"176"）再复查，
       数值不变、不影响官方 5 格语义；"123456" 这种真超格仍然拒绝。 */
    var max = s.charAt(0) === '-' ? 6 : 5;
    if (s.length > max) {
      if (s.indexOf('.') >= 0) {
        var trimmed = s.replace(/0+$/, '').replace(/\.$/, '');
        if (trimmed !== s && trimmed.length > 0) s = trimmed;
      }
      /* 「0.0625」比官方写法「.0625」多一个前导 0：数值一样，别判错。 */
      if (s.length > max) {
        var noLead = s.replace(/^(-?)0(\.\d+)$/, '$1$2');
        if (noLead !== s) s = noLead;
      }
      if (s.length > max) return null;
    }
    return s;
  }

  function parseNum(s) {
    if (s == null) return null;
    var t = String(s).trim().replace(/[−–]/g, '-');
    var f = /^(-?\d+)\/(\d+)$/.exec(t);
    if (f && +f[2] !== 0) return +f[1] / +f[2];
    if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(t) && isFinite(+t)) return +t;
    return null;
  }

  /* Leniency for the ANSWER KEY only: it may list equivalent forms
     (".0625, 1/16") or alternatives ("2 or 8"); the value field is numeric.
     value 也可能是一串等价形式（"59/9 | 6.555 | 6.556"、"-192 or -204"），
     必须逐个解析，否则整串 parseNum 失败会让这道题任何输入都判错。 */
  function acceptedValues(q) {
    var out = [];
    function add(v) { if (v != null && isFinite(v) && out.indexOf(v) < 0) out.push(v); }
    String(q.value == null ? '' : q.value).split(/[,;|]|\bor\b/i)
      .forEach(function (p) { add(parseNum(String(p).trim())); });
    String(q.answer == null ? '' : q.answer).split(/[,;|]|\bor\b/i)
      .forEach(function (p) { add(parseNum(String(p).trim())); });
    return out;
  }

  function sameExact(a, b) { return a != null && b != null && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)); }

  /* ---- 官方口径（College Board SAT Test Directions, Student-Produced
     Responses）----
     · 正数 5 格、负数 6 格（负号占一格）；
     · 答案要「填满格子」：2/3 认 2/3、.6666、.6667、0.666、0.667，
       不认 .66、.67、.666（没填满 5 格就被判错，官方例子逐条如此）；
     · 小数放不下时「truncate or round at the fourth digit」；
     · 官方**没有** 1% 容差。旧 sameTol 允许 152→153、3500→3507 判对，
       属于自造规则，已删除。 */
  function boxCapacity(entry) { return entry.charAt(0) === '-' ? 6 : 5; }

  /* 这一串输入还能不能再往小数末尾补一位？补不了才算「填满格子」。 */
  function isFullPrecision(entry) {
    var neg = entry.charAt(0) === '-';
    var body = neg ? entry.slice(1) : entry;
    var dot = body.indexOf('.');
    var intLen = dot < 0 ? body.length : dot;
    var room = boxCapacity(entry) - (neg ? 1 : 0) - intLen - 1;   // 小数点也占一格
    if (room <= 0) return true;                       // 整数没有小数位可打
    var d = dot < 0 ? 0 : body.length - dot - 1;
    return d >= room;
  }

  /* 标准答案 a 在「第 d 位小数」上的截断值与四舍五入值。 */
  function truncAt(a, d) {
    var p = Math.pow(10, d);
    var scaled = a * p;
    var eps = 1e-9 * Math.max(1, Math.abs(scaled));   // 吃 IEEE-754 抖动
    var t = (scaled >= 0 ? Math.floor(scaled + eps) : Math.ceil(scaled - eps)) / p;
    return t;
  }

  /* 官方判等：精确相等（见 sameExact）之外，只接受
     「位数填满格子」且等于标准答案在该位数上的截断或四舍五入。 */
  function sameBox(a, entry) {
    if (a == null || entry == null) return false;
    var x0 = parseNum(entry);
    if (sameExact(a, x0)) return true;                // 精确相等（3.50 / 7/2 / .0625）
    if (!isFullPrecision(entry)) return false;        // 没填满 = 官方明说不认
    var x = x0;
    if (x == null) return false;
    var dot = entry.indexOf('.');
    var d = dot < 0 ? 0 : entry.length - dot - 1;     // 整数位：按 0 位小数舍入
    if (d > 12) return false;
    return sameExact(truncAt(a, d), x) || sameExact(Number(a.toFixed(d)), x);
  }

  /* Multi-box grid-in (official SAT two-blank items). `values` holds one key per
     box; the student's entry travels as "第一空, 第二空" in the single v field.
     Both boxes must be right — College Board awards no partial credit here. */
  function dualCorrect(q, v) {
    var parts = String(v).split(/[,;]/).map(function (p) { return p.trim(); });
    if (parts.length !== q.values.length) return false;
    return q.values.every(function (key, i) {
      var entry = gridEntry(parts[i]);
      if (entry == null) return false;
      var x = parseNum(entry);
      if (x == null) return false;
      var c = acceptedValues({ value: key });
      return c.some(function (a) { return sameExact(a, x) || sameBox(a, entry); });
    });
  }

  function isCorrect(q, v) {
    if (v == null || String(v).trim() === '') return false;
    /* 题型必须以 q.type 为准，不能靠“答案长得像 A/B/C/D”反推。
       旧兜底会把 {type:"grid", answer:"A"} 当选择题，输入字母 A 直接判对；
       反过来 {type:"mcq", answer:""} 又会被当填空。未知类型一律不判对，
       让脏数据在扫描里暴露，而不是静默给出两套结论。 */
    var type = String(q.type || '').trim().toLowerCase();
    if (/^mcq/i.test(type))
      return String(v).trim().toUpperCase() === String(q.answer == null ? '' : q.answer).trim().toUpperCase();
    if (type !== 'grid') return false;
    if (q.values && q.values.length > 1) return dualCorrect(q, v);
    var entry = gridEntry(v);
    if (entry == null) return false;
    var x = parseNum(entry);
    if (x == null) return false;
    /* 只认官方口径：精确相等，或「填满格子」精度上的截断/四舍五入。
       任何形式的百分比容差都不认——152 输 153、3500 输 3507 一律判错。 */
    return acceptedValues(q).some(function (a) { return sameExact(a, x) || sameBox(a, entry); });
  }

  window.TDGrade = {
    gridEntry: gridEntry, parseNum: parseNum, acceptedValues: acceptedValues,
    sameExact: sameExact, sameBox: sameBox, isFullPrecision: isFullPrecision,
    isCorrect: isCorrect, dualCorrect: dualCorrect
  };
})();
