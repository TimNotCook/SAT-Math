/* TD SAT Math · 模考记录页（history.html）
   ------------------------------------------------------------------
   只读渲染 tdsat_exam_suite_results_v1（已交卷成绩，模考 / 单元抽查 /
   讲义共用一个仓库）与 tdsat_exam_suite_abandoned_v1（未做完存档）。
   不写任何考试状态；「继续这卷」只是跳回 exam.html 让其自身的
   restoreOrIntro 恢复会话。模考答题 / 结果页 UI 一律不动。 */
(function () {
  'use strict';
  var RESULTS = 'tdsat_exam_suite_results_v1';
  var ABANDONED = 'tdsat_exam_suite_abandoned_v1';
  var SESSION = 'tdsat_exam_suite_session_v1';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var BANK = (window.TD_BANK && window.TD_BANK.questions) || [];
  /* 讲义成绩记录存的是 JY1-… 题号，不在 TD_BANK；记录页原来没有加载
     data/jiangyi.js，旧讲义错题行只能印内部题号和「正确 —」。
     现在按需补：只有明细里真出现 JY 题才下载 108KB 的讲义题库，空记录页
     不再为它买单。 */
  var JY_LOADING = false, JY_FAILED = false;
  var UNIT_LOADING = {}, UNIT_FAILED = {}, TEXT_LOADING = {}, TEXT_FAILED = {};
  var ASSET_V = window.__TD_BANK_V || '';

  function loadScript(file, ok, fail) {
    /* 单元测试的 vm 只桩了 document.getElementById；真实浏览器才有 head。
       没有 DOM 时按加载失败处理，别让测试替身把记录页打崩。 */
    if (!document.head || !document.createElement) { try { fail(); } catch (e) { } return; }
    var s = document.createElement('script');
    s.src = file + (ASSET_V ? '?v=' + ASSET_V : '');
    s.onload = function () { try { ok(); } catch (e) { } };
    s.onerror = function () { try { fail(); } catch (e) { } };
    document.head.appendChild(s);
  }
  function ensureJy() {
    if (window.JY_BANK || JY_LOADING || JY_FAILED) return;
    JY_LOADING = true;
    loadScript('data/jiangyi.js', function () {
      JY_LOADING = false;
      if (window.JY_BANK) render(true); else JY_FAILED = true;
    }, function () { JY_LOADING = false; JY_FAILED = true; });
  }
  function unitLoaded(u) {
    var full = window.__TD_BANK_FULL;
    if (Array.isArray(full) && full.indexOf(u) >= 0) return true;
    return BANK.some(function (q) { return q.unit === u && q.stem; });
  }
  function textLoaded(u) {
    var units = window.__TD_TEXT_UNITS;
    return Array.isArray(units) && units.indexOf(u) >= 0;
  }
  /* u 给题目骨架，t 给修订后的完整题干（数据表往往只在 t 里）。两片独立加载：
     只缺 t 时也要补，不能因为 u 已经在 BANK 里就跳过；云端晚到的记录同样走这里。 */
  function ensureUnit(u) {
    if (!(u >= 1 && u <= 4)) return;
    var needBank = !unitLoaded(u) && !UNIT_LOADING[u] && !UNIT_FAILED[u];
    var needText = !textLoaded(u) && !TEXT_LOADING[u] && !TEXT_FAILED[u];
    if (!needBank && !needText) return;
    var pending = 0;
    function done() {
      if (--pending > 0) return;
      render(true);
    }
    if (needBank) {
      pending++;
      UNIT_LOADING[u] = 1;
      loadScript('data/bank/u' + u + '.js', function () {
        UNIT_LOADING[u] = 0; done();
      }, function () { UNIT_LOADING[u] = 0; UNIT_FAILED[u] = 1; done(); });
    }
    if (needText) {
      pending++;
      TEXT_LOADING[u] = 1;
      loadScript('data/bank/t' + u + '.js', function () {
        TEXT_LOADING[u] = 0; done();
      }, function () { TEXT_LOADING[u] = 0; TEXT_FAILED[u] = 1; done(); });
    }
  }
  function unitFromId(id) {
    var m = /^U([1-4])-/.exec(id) || /^TD-([1-4])\d?-/.exec(id) || /^SP([1-4])-/.exec(id);
    return m ? Number(m[1]) : 0;
  }
  function byId(id, unitHint) {
    /* 记录是历史：题可能已经被裁定 retired / mergedInto，BANK.questions 里
       已经没有它，但 BANK.all 仍保留源题。只用活题池会让旧成绩单显示
       「题目暂缺 / 正确 —」，看起来像记录损坏。先查全量，找不到再走当前池。 */
    var b = window.TD_BANK || {};
    var full = Array.isArray(b.all) && b.all.length ? b.all : BANK;
    var q = full.find(function (x) { return x.id === id && x.stem; })
      || full.find(function (x) { return x.id === id; });
    if (!q && full !== BANK) {
      q = BANK.find(function (x) { return x.id === id && x.stem; })
        || BANK.find(function (x) { return x.id === id; });
    }
    if (q) {
      /* 题干可能在 BANK 里是短版，t 分片才是完整版；已找到 q 也要确保 t 到齐。 */
      if (q.unit && !textLoaded(q.unit)) ensureUnit(q.unit);
      return q;
    }
    var jy = window.JY_BANK || [];
    var jq = jy.find(function (x) { return x.id === id; });
    if (jq) return jq;
    if (/^JY\d/i.test(String(id))) ensureJy();
    else {
      var u = parseInt(unitHint, 10);
      if (!(u >= 1 && u <= 4)) u = unitFromId(String(id));
      if (u) ensureUnit(u);
    }
    return null;
  }

  /* 数据指纹：只比长度会漏掉「同条数但内容被云端覆盖」的情况（长度一样、分数变了）。
     整串滚 hash，O(n) 但返回定长，几 KB 的档案每 1.5s 算一次毫无压力。 */
  function fp() {
    /* Safari 无痕/禁用站点数据时，localStorage.getItem 本身会抛 SecurityError。
       这里没包 try 的话，render() 第一行就崩，记录页永远停在占位；
       load() 已有降级，指纹读不到就返回稳定空指纹，让页面照常画空态。 */
    try {
      var sid = '';
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k === SESSION || k.indexOf(SESSION + '@') === 0) sid += k + '=' + String(localStorage.getItem(k) || '') + '\u0001';
      }
      var who = '';
      try { who = window.TD_OWNER && window.TD_OWNER.current ? String(window.TD_OWNER.current() || '') : ''; } catch (eWho) { who = ''; }
      var raw = String(localStorage.getItem(RESULTS) || '') + '\u0001' +
                String(localStorage.getItem(ABANDONED) || '') + '\u0001' + who + '\u0001' + sid;
      var h = 0;
      for (var i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
      return raw.length + ':' + h;
    } catch (e) { return '0:0'; }
  }

  /* 只认数组：这两条键被写成对象（旧版/云端覆盖）时，后面 .filter/.sort 会抛错，
     整个记录页停在占位、永不重画。宁可当空列表也不让页面炸。 */
  /* 成绩记录里的 detail 可能是对象/字符串（云端旧结构、手工导入）：只认数组。 */
  function asArr(v) { return Array.isArray(v) ? v : []; }
  /* 成绩记录是云端合并/旧版本/手工导入的产物：report、estimate 可能是字符串或
     缺字段，里面再嵌一个错误类型就能把整页打崩（第 25 条）。 */
  function asObj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  /* 记录也可能被云端旧结构/手工导入写成对象：对象直接当空，别把
     [object Object] 端到页面；数字字段统一过 num，坏值显示「—」。 */
  function txt(v) {
    /* 布尔不是文案：旧记录把 given/mode 写成 true/false 时，直接 String 会
       渲染成「你的答案 true」。布尔按空值处理。 */
    return v == null || typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean' ? '' : String(v);
  }
  /* 旧版/云端/手工导入可能把模式写成 'MOCK'/'Mock'/'QUIZ'：所有标题、44/30
     封顶、补强报告分支都按小写比较，大小写不一致会让整卷重新印成 999 题。 */
  function modeOf(rec) { return txt(rec && rec.mode).trim().toLowerCase(); }

  /* 英文界面：题库里的出处前缀是硬编码中文（「讲义 p7 #1」），
     记录页回放时不能原样摆出来；只换前缀名词，题号照旧。 */
  function isEn() {
    try {
      if (window.TDI18n && window.TDI18n.get) return window.TDI18n.get() === 'en';
    } catch (e) { }
    /* i18n.js 是 defer，记录页脚本可能先执行；此时 TDI18n 还不存在，直接返回
       false 会让英文界面先画一整页中文动态文案（标题、逐题明细、补强建议），
       等 i18n 的 MutationObserver 补翻译时已经出现「计时Mock Test」这种半截英文。
       语言偏好本来就在 localStorage，先按它渲染，i18n 到位后事件会再重画。 */
    try { return localStorage.getItem('tdsat_lang') === 'en'; } catch (e) { return false; }
  }
  function enSource(v) {
    var s = String(v == null ? '' : v)
      .replace(/^讲义\s*/, 'Lecture ').replace(/^练习册\s*/, 'Book ')
      .replace(/^(?:题目练习|真题练习)\s*/, 'Practice ').replace(/^(?:题目|真题)\s*/, 'Practice ')
      .replace(/^模考\s*/, 'Mock ').replace(/\s*第\s*(\d+)\s*题/g, ' #$1');
    /* 记录里的 topic 常是「1.2 方程组求 2x」这种带小节号的标签。
       整串查词典命中不了，但拆出小节号后，后半截就是词典里的主题名。 */
    if (window.__i18nT) {
      var m = /^(\d+(?:\.\d+)?(?:\.T\d+)?)\s+(.+)$/.exec(s);
      if (m) {
        var tail = window.__i18nT(m[2]);
        if (tail !== m[2] || !/[\u4e00-\u9fff]/.test(tail)) s = m[1] + ' ' + tail;
      } else {
        s = window.__i18nT(s);
      }
    }
    return s;
  }
  /* detail.correct 可能是布尔、1/0、'true'/'false'（云端旧结构）。只认明确的
     真值，否则 'false' 会被当成答对，整条错题行从记录里消失。 */
  /* 云端/手工导入有时把布尔写成 'True'/'FALSE'（Python 风格）：严格小写比较会把
     答对的题当成错题、把未交卷当成已出分。字符串标志先去空白再小写。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isRight(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  function num(v) {
    /* 布尔不是数字：true 会被 Number 成 1，旧记录里 total/correct/elapsed 是布尔时
       会算出假的 100% 或 1 分钟。日期除外，fmtDate 已单独挡 true/false。 */
    if (v == null || typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean') return null;
    /* '' 不是 0：旧记录 total/correct='' 时会被算成 0 分，逐题明细明明有作答。 */
    if (typeof v === 'string' && !v.trim()) return null;
    var n = Number(v); return isFinite(n) ? n : null;
  }
  /* 题数/答对数只能是整数：云端/旧版写成 22.5 时，记录页会印出
     「10 / 22.5 题」。小数当坏值，交给逐题明细兜底，不硬取整。 */
  function countNum(v) { var n = num(v); return n != null && n >= 0 && Math.floor(n) === n ? n : null; }
  /* 原始分/换算分也是整数：旧记录写 3.7 时不能印「原始分 3.7 / 44」。 */
  function intNum(v) { var n = num(v); return n != null && Math.floor(n) === n ? n : null; }
  function numTxt(v) { var n = num(v); return n == null ? '—' : n; }
  function load(k) {
    try { var v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  /* 会话本体在 BigStore/IndexedDB，exam.js 按模式/单元分键存：
     tdsat_exam_suite_session_v1@mock、…@quiz@u1。记录页若只读无后缀旧键，
     每张没做完的卷都会显示「存档已失效」。这里枚举所有会话键，按记录
     的模式/单元挑出对应那一卷；没有记录参数时取最近开考的一卷。
     同时兼容只提供 getItem 的老 WebView/测试桩，并保留 live 卡片兜底。 */
  var LIVE = 'tdsat_exam_suite_live_v1';
  function liveCard() {
    try {
      var v = JSON.parse(localStorage.getItem(LIVE));
      return v && typeof v === 'object' && v.startedAt ? v : null;
    } catch (e) { return null; }
  }
  /* 记录与会话都按账号归属过滤：同一台设备换过账号时，上一个账号的
     模考成绩、未做完卷不能出现在当前账号的记录页里。没有归属模块时
     一律放行（测试桩/旧页面），不能因为缺依赖把全部记录藏掉。 */
  function ownerMine(rec) {
    try {
      return !(window.TD_OWNER && typeof window.TD_OWNER.mine === 'function') || window.TD_OWNER.mine(rec);
    } catch (e) { return true; }
  }
  function readSession(rec) {
    var wantMode = rec ? modeOf(rec) : '';
    var wantUnit = rec ? num(rec.unitId) : null;
    var wantStamp = rec ? num(rec.startedAt) : null;
    var keys = [SESSION, SESSION + '@mock', SESSION + '@quiz'];
    for (var u = 1; u <= 4; u++) {
      keys.push(SESSION + '@quiz@u' + u);
      keys.push(SESSION + '@quiz-u' + u);
    }
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if ((k === SESSION || k.indexOf(SESSION + '@') === 0) && keys.indexOf(k) < 0) keys.push(k);
      }
    } catch (e) { /* 无痕模式可能连 length 都抛；至少还试点名键 */ }
    var best = null, exact = null;
    for (var j = 0; j < keys.length; j++) {
      var s = null;
      try { s = JSON.parse(localStorage.getItem(keys[j])) || null; } catch (e2) { s = null; }
      if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
      if (!ownerMine(s)) continue;
      if (rec) {
        if (modeOf(s) !== wantMode) continue;
        if (wantMode === 'quiz' && wantUnit != null && num(s.unitId) !== wantUnit) continue;
      }
      if (wantStamp != null && num(s.startedAt) === wantStamp) { exact = s; break; }
      if (!best || (num(s.startedAt) || 0) > (num(best.startedAt) || 0)) best = s;
    }
    if (exact) return exact;
    if (best) return best;
    var live = liveCard();
    if (live && ownerMine(live) && (!rec || (wantStamp == null || num(live.startedAt) === wantStamp))) return live;
    return null;
  }
  function fmtDate(t) {
    /* 云端/旧版可能把 Date.now() 存成字符串 '1700...'：new Date('1700...')
       在浏览器里是 Invalid Date，整条记录的时间会显示成「—」。数字字符串
       先转时间戳，ISO 字符串仍交给 Date 自己解析。 */
    /* null / 0 / false 会被 new Date() 当成 1970-01-01，记录页就会出现
       「1970 年交卷」的假时间；缺时间一律显示「—」。 */
    if (t == null || t === '' || t === false || t === true) return '—';
    /* 数组的 toString 是空串，new Date([]) 会变成 1970-01-01；云端合并/旧版
       把日期写成 []/对象时，记录页会出现「1970 年交卷」的假时间。 */
    if (typeof t === 'object' && !(t instanceof Date)) return '—';
    /* 记录时间跟界面语言走：英文界面里冒出「2026/11/28 18:48:10」就是中英混排。
       中文习惯 24 小时制，英文用系统默认的 12 小时制（带 AM/PM）。 */
    var loc = isEn() ? 'en-US' : 'zh-CN';
    var opts = isEn() ? undefined : { hour12: false };
    var n = num(t);
    if (n != null) return n > 0 ? new Date(n).toLocaleString(loc, opts) : '—';
    var d = new Date(t);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString(loc, opts);
  }

  /* 卡片标题旁的日期：只到分钟、不带年份和秒。
     「11/28/2026, 7:16:19 PM」在 320 宽会把 PM 挤到第二行，而年份在记录页几乎没人看。 */
  function fmtStamp(t) {
    /* 0 / false 会被 new Date() 当成 1970-01-01；卡片头会印出「1/1 07:30」
       这种假时间。缺时间一律「—」，与 fmtDate 的口径一致。 */
    if (t == null || t === '' || typeof t === 'object' || t === false || t === true) return '—';
    var loc = isEn() ? 'en-US' : 'zh-CN';
    var n = num(t);
    if (n != null && n <= 0) return '—';
    var d = n != null ? new Date(n) : new Date(t);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString(loc, { month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hour12: !isEn() ? false : true });
  }
  function fmtDur(sec) {
    var n = num(sec);
    if (n == null || n < 0) return '—';
    /* 不到一分钟要按秒显示：整分钟取整会把 17 秒写成「0 min」，
       看起来像没计时。 */
    if (n < 60) return Math.round(n) + (isEn() ? ' sec' : ' 秒');
    var m = Math.floor(n / 60);
    if (m >= 60) return isEn()
      ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
      : Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
    return isEn() ? m + ' min' : m + ' 分';
  }
  var MODE_NAME = { mock: '模考', quiz: '单元抽查', jiangyi: '讲义' };

  /* 旧版/云端合并的记录可能只存 detail，没写 total/correct（或写成 null）：
     旧实现一律按 0 算，成绩条显示 0%，但展开的错题行却是对的。
     能从 detail 数出来就现算，缺字段不再把真实正确率吞成 0。 */
  function scoreParts(rec) {
    var detail = asArr(rec && rec.detail).filter(isDetail);
    var total = countNum(rec && rec.total);
    /* detail 是逐题证据：记录写 total 比 detail 还少，说明 total 被旧版/云端写坏了，
       以 detail 条数为准，别显示「答对 20 / 2」这种不可能的分数。 */
    if (detail.length && (total == null || total <= 0 || total < detail.length)) total = detail.length;
    if (total == null || total <= 0) total = detail.length;
    /* 官方模考整卷只有 44 题：旧版/云端把 total 写成 999 时，记录条会印
       「官方模考 · 全卷 999 题」，正确率也被 999 的分母稀释成个位数。
       有逐题明细时已按明细兜底；没有明细也不能信任超过 44 的题数。 */
    var mode = modeOf(rec);
    if (mode === 'mock' && total > 44) total = 44;
    /* 单元抽查的卷长上限是 30（QUIZ_TIERS T3/T4）。云端/旧版把 total 写成 999 时，
       记录页会印「答对 0 / 999」；有逐题明细就按明细条数，没明细按 30 封顶。 */
    if (mode === 'quiz' && total > 30) total = detail.length ? Math.min(30, detail.length) : 30;
    var counted = detail.length ? detail.filter(function (d) { return isRight(d.correct); }).length : null;
    /* detail 条数超过卷长上限（旧版/云端合并/手工导入）时，total 已经封顶，
       counted 也必须跟着封顶；否则 correct 缺失会直接采用 counted，
       记录页就出现「答对 45 / 44」和 102% 这种不可能的成绩。 */
    if (counted != null && counted > total) counted = Math.min(counted, total);
    var rawCorrect = countNum(rec && rec.correct);
    var correct = rawCorrect;
    /* correct 缺失、负数或大于 total 都是坏值：有逐题明细就按明细数，没有就夹到 0..total。
       否则记录页会显示 150% 这种不可能的成绩，还把它标成绿色。 */
    if (correct == null || correct < 0 || correct > total) {
      correct = counted != null ? counted : (correct == null ? 0 : Math.max(0, Math.min(total, correct)));
    }
    /* 既没有逐题明细，也没有一对可用的 total/correct，就不能把「没记录」
       伪装成 0 分：标题仍可按模考 44 题兜底，但分数条与展开体应显示未知。 */
    var hasScore = detail.length > 0 || (countNum(rec && rec.total) > 0 && rawCorrect != null);
    return { total: total, correct: correct, hasScore: hasScore };
  }

  /* 分数越高越绿、越低越红、中间橙；未做完灰。
     模考用 200–800 分：≥700 绿、≥550 橙、其余红。
     抽查 / 讲义没有换算分，用正确率同阈值（≥85% / ≥60%）。 */
  /* 官方模考换算分只有 200–800。云端/旧版写进 0、999、字符串时照单全收会
     显示「999 / 800」还标绿；超出范围就当没有 estimate，退回正确率。 */
  function scaledOf(rec) {
    var n = intNum(asObj(rec && rec.estimate).scaled);
    return n != null && n >= 200 && n <= 800 ? n : null;
  }
  function grade(rec) {
    if (abandonedRecord(rec)) return 'void';
    var scaled = scaledOf(rec);
    if (modeOf(rec) === 'mock' && scaled != null) {
      return scaled >= 700 ? 'good' : scaled >= 550 ? 'mid' : 'bad';
    }
    var sc = scoreParts(rec), total = sc.total, correct = sc.correct;
    if (!sc.hasScore) return 'void';
    var pct = total ? correct / total : 0;
    return pct >= 0.85 ? 'good' : pct >= 0.6 ? 'mid' : 'bad';
  }
  function scoreLabel(rec) {
    if (abandonedRecord(rec)) return isEn() ? 'Unfinished' : '未做完';
    var scaled = scaledOf(rec);
    if (modeOf(rec) === 'mock' && scaled != null) return scaled + ' / 800';
    var sc = scoreParts(rec);
    if (!sc.hasScore) return '—';
    return Math.round(sc.total ? sc.correct / sc.total * 100 : 0) + '%';
  }
  function titleOf(rec) {
    var mode = modeOf(rec), board = txt(rec.board), section = txt(rec.section), total = scoreParts(rec).total;
    var en = isEn();
    /* 抽查未做完档案只写 unitId（archiveAbandoned），旧记录写 unit：
       只读 unit 会让标题永远只剩「单元抽查」，看不出是哪个单元。 */
    var unit = txt(rec.unit) || txt(rec.unitId);
    if (mode === 'jiangyi') return (en ? 'Lecture Review' : '讲义复习') + (board ? ' · ' + board : '') + (section ? ' · ' + section : '');
    if (mode === 'quiz') {
      if (!unit) return en ? 'Unit Quiz' : '单元抽查';
      /* 「U1」是仓库内部单元号，不该出现在学生眼前。用单元名代替，
         和做题页/成绩页的「单元 1 · 代数核心」保持一致；单元号异常时才退回 Unit N。 */
      var names = {
        1: ['代数核心', 'Heart of Algebra'],
        2: ['问题解决与数据分析', 'Problem Solving & Data Analysis'],
        3: ['高等数学', 'Advanced Math'],
        4: ['几何与三角', 'Geometry & Trigonometry']
      };
      var nm = names[unit];
      return (en ? 'Unit Quiz' : '单元抽查') + (nm ? ' · ' + (en ? nm[1] : nm[0])
        : (en ? ' · Unit ' + unit : ' · ' + unit));
    }
    /* 未交卷的模考只发到第一模块（22 题），写「全卷 22 题」会误导成整卷只有 22 题。 */
    if (abandonedRecord(rec)) return en ? 'Timed practice test · Not submitted' : '计时模考 · 未交卷';
    /* scoreParts 永远返回数字，原来的 `total == null` 兜底是死代码：云端只存
       estimate/report、没有 total/detail 的模考记录会写成「全卷 0 题」。
       官方模考整卷固定 44 题，缺证据时按 44 显示。 */
    return en ? 'Timed practice test · Full test, ' + (total > 0 ? total : 44) + ' questions'
      : '计时模考 · 全卷 ' + (total > 0 ? total : 44) + ' 题';
  }

  /* 副标题只补标题没说的信息：标题里已经有「单元抽查」「官方模考」「讲义」，
     再拼一遍模式名就成了「单元抽查 · 单元抽查」「官方模考 · 模考」。
     日期始终保留；模式名只在标题没提到时才追加。 */
  function subtitleOf(rec) {
    var date = fmtStamp(rec.date), mode = modeOf(rec);
    /* 模考 / 抽查 / 讲义的标题本身已经写明模式，副标题再挂一次
       「Mock Test / Unit Quiz / 讲义」只会重复；英文下「讲义」还会漏翻。
       三种已知模式只留日期，未知模式才补模式名。 */
    if (mode === 'mock' || mode === 'quiz' || mode === 'jiangyi') return date;
    var modeTxt = isEn() ? (txt(rec.mode) || 'Record') : (MODE_NAME[mode] || txt(rec.mode) || '记录');
    return date + ' · ' + modeTxt;
  }

  function isDetail(d) { return !!d && typeof d === 'object' && !Array.isArray(d); }
  /* 2026-12-07：没作答的题不是错题。中途交卷时没碰过的题在 detail 里同样是
     correct=false，只是 given 为空；旧口径把它们一起数进「错题（N）」，
     只答 5 题的抽查会显示「错题（19）」，点进去却只有 3 条真错题。
     老存档没有 given 字段时自动退回旧口径，不会把历史记录里的错题清空。 */
  function blankFilterOf(detail) {
    var arr = asArr(detail).filter(isDetail);
    var hasField = arr.some(function (d) { return Object.prototype.hasOwnProperty.call(d, 'given'); });
    return function (d) {
      /* 只有分隔符（历史 UI 点确定留下的 ", "）同样算空白，别在记录里印成答错。 */
      return hasField && !/[A-Za-z0-9]/.test(String(d.given == null ? '' : d.given));
    };
  }
  function wrongOf(detail) {
    var blank = blankFilterOf(detail);
    return asArr(detail).filter(function (d) { return isDetail(d) && !isRight(d.correct) && !blank(d); });
  }
  function blankCountOf(detail) {
    var blank = blankFilterOf(detail);
    return asArr(detail).filter(function (d) { return isDetail(d) && !isRight(d.correct) && blank(d); }).length;
  }
  /* 第二个参数是整条记录：底部「还有 N 条」要带上本次的单元，
     不然从 U1 的记录跳到错题本还是「全部错题」。 */
  function wrongRows(detail, rec) {
    /* detail 条目也可能是 5 / 'junk'（云端合并、半截导入）：truthy 但不是对象，
       只判 `d && !isRight` 会把它渲染成一条 id/答案全是「—」的幽灵错题行。 */
    var wrong = wrongOf(detail);
    /* 只有汇总、没有逐题明细的记录（旧版本 / 云端合并 / 手工导入）：
       以前这里数出 0 条错题就印「本次全部答对」，同屏却写着「答对 31 / 44」，
       等于对着一张 70% 的成绩单宣布全对。没有证据时只陈述事实。 */
    if (!asArr(detail).filter(isDetail).length) {
      var sc = scoreParts(rec);
      /* 汇总本身说「全对」（correct 已达 total）时不和成绩单打架，沿用「全部答对」；
         汇总说没全对，却因为数不到 detail 而宣布全对，才是那条自相矛盾的文案。 */
      var summaryAllRight = sc.hasScore && sc.total > 0 && sc.correct >= sc.total;
      if (!summaryAllRight) {
        return '<div class="hist-empty">' + (isEn()
          ? (sc.hasScore
            ? 'This record only kept the summary (' + numTxt(sc.correct) + ' / ' + numTxt(sc.total) + ' correct); per-question detail was not saved.'
            : 'No per-question score or detail was saved for this record.')
          : (sc.hasScore
            ? '这条记录只保留了汇总成绩（答对 ' + numTxt(sc.correct) + ' / ' + numTxt(sc.total) + '），没有逐题明细。'
            : '这条记录没有保存答对题数和逐题明细。')) + '</div>';
      }
    }
    if (!wrong.length) {
      var nBlank = blankCountOf(detail);
      var scAll = scoreParts(rec);
      /* 卷长封顶后，detail 里的空题数也可能超过总题数；夹到 0..total，
         免得「44 题卷」数出 45 题未作答。 */
      if (scAll.hasScore && scAll.total > 0) nBlank = Math.min(nBlank, scAll.total);
      /* detail 只覆盖了整卷的一部分（旧版/云端合并/手工导入）时，不能因为
         看见的几行全对就宣布整卷全对：同屏的汇总可能还写着 25 / 30。 */
      var missingWrong = scAll.hasScore && scAll.total > 0 && (scAll.total - scAll.correct) > nBlank;
      if (missingWrong) {
        return '<div class="hist-empty">' + (isEn()
          ? 'No wrong answers in the saved detail; the summary says ' + numTxt(scAll.correct) + ' / ' + numTxt(scAll.total) +
            ' correct, and ' + (scAll.total - scAll.correct - nBlank) + ' row(s) were not saved.'
          : '已保存的逐题明细里没有错题；汇总成绩是答对 ' + numTxt(scAll.correct) + ' / ' + numTxt(scAll.total) +
            '，还有 ' + (scAll.total - scAll.correct - nBlank) + ' 题明细没有保存。') + '</div>';
      }
      return '<div class="hist-empty">' + (nBlank
        ? (isEn() ? 'No wrong answers this time (' + nBlank + ' blank).' : '本次没有答错的题（' + nBlank + ' 题未作答）。')
        : (isEn() ? 'All correct this time.' : '本次全部答对。')) + '</div>';
    }
    /* 320 宽下 19 条错题能铺满两屏多，还把内部题号（TD-13-05）摆在每行最前面。
       只列前 4 条，其余给一条「去错题回顾」的出口；题号一律不露，题干本身就是身份。 */
    var shown = wrong.slice(0, 4), more = wrong.length - shown.length;
    /* 只印错题时，19 道空题在记录里无声消失（显示 0/20、错题 1）。 */
    var nBlank = blankCountOf(detail);
    return '<div class="hist-wrong">' + shown.map(function (d) {
      var did = txt(d.id) || '—', q = byId(did, d.unit) || {};
      /* q.stem 是题库里的短版；t 分片里才有完整题干（例如 2.5 的数据集
         只写在 TD_TEXT 里）。记录页现在会随 u 一起加载 t，优先读它。 */
      var qt = (window.TD_TEXT && window.TD_TEXT[did]) || {};
      var archived = !!(q && (q.retired || q.mergedInto));
      /* 发布版不把退役题的整道题干带进抽题池，但 topic/answer 仍保留。
         旧成绩单至少显示知识点和正确答案，不能一律写成「题目暂缺 / 正确 —」。 */
      var stemRaw = (txt(qt.stem) || txt(q.stem) || txt(d.topic) || txt(q.topic) ||
        (isEn() ? 'Question unavailable' : '题目暂缺')).replace(/\s+/g, ' ').trim();
      if (archived && !txt(qt.stem) && !txt(q.stem)) {
        stemRaw += isEn() ? ' · archived' : ' · 旧题已归档';
      }
      var fullStem = isEn() ? enSource(stemRaw) : stemRaw;
      /* 题目本体没懒加载到、topic 又没进词典时，宁可给英文占位，也不要在
         英文记录页里夹一行中文主题。 */
      if (isEn() && /[\u4e00-\u9fff]/.test(fullStem)) fullStem = 'Question unavailable';
      /* 截断必须带省略号，title 保留全文；直接 slice 会在单词中间断掉（6 mont）。
         90 字在 390 宽会被两行 clamp 二次裁掉，连省略号都看不到，收到 75 字并退到词边界。 */
      var limit = 75, over = fullStem.length > limit, cut = fullStem.slice(0, limit);
      if (fullStem.length > limit) {
        var wordCut = cut.replace(/\s+\S*$/, '');
        cut = (wordCut || cut) + '…';
      }
      var stem = cut;
      /* 37 道填空（SP2 系列）只有 value 没有 answer：存档里 answer 为 null 时
         旧版记录页会印「正确 —」，等于把正确答案吞掉。按 answer → value →
         q.value → q.values 逐级兜底，历史记录也能补出正确答案。 */
      var corr = txt(d.answer) || txt(d.value);
      /* 旧讲义 detail 没有 answer，且讲义题不在 TD_BANK：按题号回查题库
         （含 JY_BANK）补正确答案，MCQ 和 grid 都要补。 */
      if (!corr && q) corr = txt(q.answer) ||
        (q.type === 'grid' ? (txt(q.value) || (Array.isArray(q.values) ? q.values.join(', ') : '')) : '');
      /* 答案串可能是「第一空 250，第二空 123.5」：英文界面走 i18n 的答案标签替换，
         否则记录页会在英文里印中文。 */
      var ansTxt = (window.TDI18n && window.TDI18n.ans) ? window.TDI18n.ans : function (x) { return x; };
      corr = ansTxt(corr);
      /* 只有分隔符的旧 given（", "）在记录里显示成「—」，不要印一串逗号。 */
      var givenTxt = txt(d.given);
      if (!/[A-Za-z0-9]/.test(givenTxt)) givenTxt = '';
      var ans = '你的答案 <b>' + esc(givenTxt || '—') + '</b> · 正确 <i>' + esc(corr || '—') + '</i>';
      /* 桌面能 hover 看 title，手机没有 hover：被截断的题干必须能在原地展开，
         否则 75 字后的条件和数字在记录页永远看不到。 */
      /* 用 span + role=button，而不是原生 <button>：WebKit 不会把
         -webkit-line-clamp 应用到 button 上，手机端会整段展开却仍显示「▾」，
         点一下只换箭头、没有任何内容变化。span 的 clamp 在三家引擎一致。 */
      var stemTag = over
        ? '<span class="hist-wrong-stem hist-stem-expand" role="button" tabindex="0" aria-expanded="false" title="' + esc(fullStem) + '" data-short="' + esc(stem) + '" data-full="' + esc(fullStem) + '">' + esc(stem) + '</span>'
        : '<span class="hist-wrong-stem" title="' + esc(fullStem) + '">' + esc(stem) + '</span>';
      return '<div class="hist-wrong-row">' + stemTag +
        '<span class="hist-wrong-ans">' + ans + '</span></div>';
    }).join('') + (more > 0
      ? '<a class="hist-more" href="wrong.html' + (modeOf(rec) !== 'mock' && num(rec.unit) >= 1 && num(rec.unit) <= 4 ? '?unit=' + num(rec.unit) : '') + '">' + (isEn() ? '+ ' + more + ' more in Wrong Answers' : '还有 ' + more + ' 条，去错题回顾看') + '</a>'
      : '') + (nBlank ? '<div class="hist-empty">' + (isEn() ? nBlank + ' blanks counted as wrong.' : '另有 ' + nBlank + ' 题未作答，按错误计入成绩。') + '</div>' : '') + '</div>';
  }
  /* 「Missed 1 of 1 here, about 1s each.」里的「每题 1 秒」对判断毫无帮助，
     只占宽度；统一剥掉，中英都处理。 */
  function trimReason(r) {
    var raw = String(r || '');
    var out = raw
      .replace(/[,，]?\s*about\s+[\d.]+\s*s\s+each\.?/gi, '.')
      .replace(/[,，、]?\s*平均(每题|每道|用时)\s*[\d.]+\s*秒[。]?/g, '。')
      .replace(/\.\s*\./g, '.')
      .trim();
    /* 整句只有「平均用时 N 秒」时剥完只剩一个句号，那就原样留着 */
    return out.replace(/^[，。、,.\s]+$/, '') ? out : raw;
  }
  /* 模考页为了还原考试态固定用英文，成绩里的补强理由因此也会是英文；
     历史页默认是中文，直接回放就会出现「U3 Advanced Math / Missed 1 of 1」。
     回放时按当前界面语言把已知的英文单元、知识点和两句固定理由收回中文。 */
  var UNIT_CN = {
    'Heart of Algebra': '代数核心',
    'Problem Solving & Data Analysis': '问题解决与数据分析',
    'Advanced Math': '高等数学',
    'Geometry & Trigonometry': '几何与三角'
  };
  function cnName(name) {
    var s = txt(name);
    if (isEn() || !s) return s;
    s = s.replace(/^U([1-4])\s+(.+)$/, function (_, n, rest) {
      return 'U' + n + ' ' + (UNIT_CN[rest] || rest);
    });
    s = Object.keys(UNIT_CN).reduce(function (out, en) {
      return out.split(en).join(UNIT_CN[en]);
    }, s);
    /* 知识点名通常是「1.2 Solving Linear Equations」：优先按小节号回查题库，
       查不到再保留原名，避免把题库里的自定义专题名硬翻错。 */
    var m = /^(\d+(?:\.\d+)?(?:\.T\d+)?)\s+(.+)$/.exec(s);
    if (m && window.TD_BANK && Array.isArray(window.TD_BANK.units)) {
      var sec = null;
      window.TD_BANK.units.some(function (u) {
        return (u.sections || []).some(function (x) {
          if (x.id === m[1]) { sec = x; return true; }
          return false;
        });
      });
      if (sec && sec.cn) return m[1] + ' ' + sec.cn;
    }
    return s;
  }
  function cnReason(reason) {
    var s = txt(reason);
    if (isEn() || !s) return s;
    s = s.replace(/^Missed (\d+) of (\d+) in this unit \((\d+)% wrong\)\.?$/,
      '本单元错 $1/$2 题，错误率 $3%');
    s = s.replace(/^Missed (\d+) of (\d+) here, about (\d+)s each\.?$/,
      '知识点错 $1/$2 题，平均用时 $3 秒');
    s = s.replace(/^Missed (\d+) of (\d+) here\.?$/, '知识点错 $1/$2 题');
    return s;
  }
  /* 成绩按中文界面存档，之后切英文再看记录，补强理由会原样夹中文。
     enReason 只反译 exam-core 的两种句式，不碰知识点名。 */
  function enReason(reason) {
    var s = txt(reason);
    if (!isEn() || !s) return s;
    s = s.replace(/本单元错 (\d+)\/(\d+) 题，错误率 (\d+)%/g, 'Missed $1 of $2 in this unit ($3% wrong).');
    s = s.replace(/知识点错 (\d+)\/(\d+) 题，平均用时 (\d+) 秒/g, 'Missed $1 of $2 here, about $3s each.');
    s = s.replace(/知识点错 (\d+)\/(\d+) 题。?/g, 'Missed $1 of $2 here.');
    return s;
  }
  function prioRows(report) {
    var prio = asArr(asObj(report).priority).filter(isDetail);
    if (!prio.length) return '<div class="hist-empty">' + (isEn() ? 'No extra focus areas this time.' : '暂无补强建议。') + '</div>';
    /* 一份报告里同一知识点可能出现两次（不同题号各推一条），列表会并排印出
       两个一模一样的「1.1 线性方程与函数图像」，看着像页面出 bug。先去重再截 5 条。 */
    var seen = {}, rows = [];
    prio.forEach(function (p) {
      /* 知识点名后面常被上游拼上「· Question 12」/「· 第 12 题」——那是内部题号，
         跟「错几条」没关系，留着只是噪音。 */
      var nm = cnName(txt(p.name)).replace(/\s*[·•]\s*(Question\s*\d+|第\s*\d+\s*题)\s*$/i, '');
      var key = (nm || '—').replace(/\s+/g, ' ').toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      rows.push({ p: p, nm: nm });
    });
    /* 这里原来会跟着印「→ Drill this skill; questions to redo: TD-13-05」和
       「（错题：TD-13-05、TD-12-02…）」——同一串内部题号出现两三遍，句子还长。
       一块只留「补什么」和「为什么」两句，指向哪里由上面的错题卡负责。 */
    return '<div class="hist-prio">' + rows.slice(0, 5).map(function (row) {
      return '<div class="hist-prio-row"><b>' + esc(row.nm || '—') + '</b>' +
        '<small>' + esc(enReason(cnReason(trimReason(txt(row.p.reason))))) + '</small></div>';
    }).join('') + '</div>';
  }

  function sameStamp(a, b) {
    var x = num(a), y = num(b);
    return x != null && y != null && x === y;
  }
  /* 旧存档/云端合并可能把布尔写成字符串：'false' 是 truthy，会把未交卷的卷
     误判成已出分；'true' 又会让还能继续的卷显示「存档已失效」。 */
  function finishedFlag(v) { v = flagKey(v); return v === true || v === 'true' || v === 1 || v === '1'; }
  function unfinishedFlag(v) { v = flagKey(v); return v === false || v === 'false' || v === 0 || v === '0'; }
  /* 作废/中断档案用 void:true 标记，且旧版 salvage 记录根本没写 finished。
     只判 finished===false 会把它当正式成绩：答对 0/22、整卷 22 题全进错题，
     还把「继续这卷」藏掉。void 一律按未做完处理。 */
  function voidFlag(rec) {
    if (!rec) return false;
    var v = flagKey(rec.void);
    return v === true || v === 'true' || v === 1 || v === '1';
  }
  function abandonedRecord(rec) { return voidFlag(rec) || unfinishedFlag(rec && rec.finished); }
  function abandonedBody(rec) {
    var sess = readSession(rec);
    /* startedAt 在旧版/云端合并里可能是字符串；严格 === 会把同一张还能做的卷
       误报成「存档已失效」。按有限数字比较，类型不一致也认。 */
    var resumable = !!(sess && sameStamp(rec.startedAt, sess.startedAt) && !finishedFlag(sess.finished) &&
      modeOf(rec) === modeOf(sess));
    /* 抽查存档按 unit 隔离：链接不带 unit 会落到默认 U1，exam.js 再把
       原 Unit 的存档判成「unit 不匹配」并作废。优先用当前会话的 unit，
       老档案没有 unitId 时退回记录里的。 */
    var resumeUnit = num(sess && sess.unitId);
    if (resumeUnit == null) resumeUnit = num(rec.unitId);
    /* 记录页的「继续这卷」要直接回到答题态；exam.html 收到 resume=1
       会在恢复会话后自动点 Start，不再让用户落到开场页再点第二次。 */
    var resumeHref = 'exam.html?mode=' + esc(modeOf(rec)) + '&resume=1';
    if (modeOf(rec) === 'quiz' && resumeUnit != null) resumeHref += '&unit=' + resumeUnit;
    /* 未做完档案的题数也可能被云端写成 22.5 / 999：走 scoreParts 的整数与
       模考封顶口径，已答数夹在 0..总题数，别印「5 / 22.5」。 */
    var sc = scoreParts(rec);
    var answeredRaw = num(rec.answered);
    var answeredN = answeredRaw == null ? 0 : Math.max(0, Math.floor(answeredRaw));
    if (sc.total > 0) answeredN = Math.min(answeredN, sc.total);
    var en = isEn();
    /* 卡头已经用「未做完 / Unfinished」标了状态，正文不再重复一遍；
       展开后先给已答题数，再给中断时间。 */
    var html = '<div class="hist-kv">' +
      '<span>' + (en ? 'Answered ' : '已答 ') + '<b>' + numTxt(answeredN) + ' / ' + numTxt(sc.total) + '</b></span>' +
      '<span>' + (en ? 'Interrupted ' : '中断时间 ') + '<b>' + fmtDate(rec.date) + '</b></span></div>';
    if (resumable) {
      html += '<div class="hist-continue"><a class="btn primary" href="' + resumeHref + '">继续这卷</a></div>';
    } else {
      html += '<div class="hist-continue" style="color:var(--sub);font-size:12.5px">' + (en ? 'Archive expired (the session was replaced). View only.' : '存档已失效（会话已被覆盖），仅供查看。') + '</div>';
    }
    return html;
  }

  /* 原始分只可能是 0–44（SCALE/estimateScore 都按 44 题折算）。旧记录
     乱写 999 时，记录页会显示「原始分 999 / 44」这种不可能的分。 */
  function rawParts(rec) {
    var n = intNum(asObj(rec && rec.estimate).raw);
    return { raw: n == null ? null : Math.max(0, Math.min(44, n)), max: 44 };
  }

  function resultBody(rec) {
    var est = asObj(rec && rec.estimate);
    var pathKey = txt(est.path).trim().toLowerCase();
    var hasElapsed = num(rec && rec.elapsed) > 0;
    /* 旧记录/云端合并可能只有 scaled/raw、没有 path。原逻辑只要 estimate
       有任意键就印「自适应路径 harder」，把「没记录」硬说成走了更难路径。
       只有明确 easy/hard 才显示，未知就少这一格。 */
    /* 中文记录页不要夹英文 easier/harder：这是给学生看的成绩卡，
       用「较易/较难」；英文界面仍用官方 Bluebook 的 easier/harder。 */
    var pathTxt = /^(easy|easier)$/.test(pathKey) ? (isEn() ? 'easier' : '较易')
      : /^(hard|harder)$/.test(pathKey) ? (isEn() ? 'harder' : '较难') : '';
    var sp = scoreParts(rec);
    var kv = '';
    /* 只有换算分、没有 total/correct/detail 的旧记录：印「答对 0 / 0」
       会让一张 530 / 800 的成绩单看起来像零分零题。没有证据就不占这一格。 */
    if (sp.hasScore) kv += '<span>答对 <b>' + numTxt(sp.correct) + ' / ' + numTxt(sp.total) + '</b></span>';
    /* 讲义复习没有计时；旧抽查记录也可能没有 elapsed。印「用时 — / 0 秒」
       只会让人以为数据丢了，缺时间就干脆不占这一格。 */
    var elapsedCell = modeOf(rec) === 'jiangyi' || !hasElapsed ? '' : '<span>用时 <b>' + fmtDur(rec.elapsed) + '</b></span>';
    if (elapsedCell) kv += elapsedCell;
    if (modeOf(rec) === 'mock' && Object.keys(est).length) {
      var rp = rawParts(rec);
      /* raw 缺失时：有 total/correct 的旧记录仍印「— / 44」提示原始分缺失；
         只有 scaled、连汇总都没有的记录整格不印，免得和 530 打架。 */
      if (rp.raw != null) kv += '<span>原始分 <b>' + esc(numTxt(rp.raw)) + ' / ' + rp.max + '</b></span>';
      else if (sp.hasScore) kv += '<span>原始分 <b>— / ' + rp.max + '</b></span>';
      if (pathTxt) kv += '<span>自适应路径 <b>' + pathTxt + '</b></span>';
    }
    var html = kv ? '<div class="hist-kv">' + kv + '</div>' : '';
    /* 讲义记录以前只能看分数没法回题：小节卡和深链都能进只读回看后，
       这里补一个入口，记录页就能直接回到本节逐题（无 detail 的老记录不给，
       免得点了只弹「逐题记录没找到」）。 */
    if (modeOf(rec) === 'jiangyi' && Array.isArray(rec.detail) && rec.detail.length && txt(rec.board) && txt(rec.section)) {
      html += '<a class="hist-more" href="jiangyi.html?b=' + encodeURIComponent(txt(rec.board)) + '&s=' + encodeURIComponent(txt(rec.section)) + '&i=1">' + (isEn() ? 'Review this section →' : '回看本节 →') + '</a>';
    }
    /* 没有逐题明细时不要立「错题（0）」再宣布全对：那会和上面的 70% 打架。
       标题改成「逐题明细」，正文由 wrongRows 说明哪些信息没有保存。 */
    var hasDetailRows = asArr(rec.detail).filter(isDetail).length > 0;
    html += '<div class="hist-sec">' + (hasDetailRows
      ? (isEn() ? 'Wrong answers (' + wrongOf(rec.detail).length + ')' : '错题（' + wrongOf(rec.detail).length + '）')
      : (isEn() ? 'Per-question detail' : '逐题明细')) + '</div>' + wrongRows(rec.detail, rec);
    var prioHtml = prioRows(rec.report);
    /* 讲义复习不产生 report.priority，这块原来永远印「暂无补强建议」，可同一张
       卡上面刚列着错题，前后矛盾。讲义题没有知识点标签（只有页码），不编造
       「该补哪块」，只把真实情况写清楚并指向上面的错题回看入口。 */
    var hasPrio = asArr(asObj(rec.report).priority).filter(isDetail).length > 0;
    var nBlankHere = blankCountOf(rec.detail);
    if (sp.total > 0) nBlankHere = Math.min(nBlankHere, sp.total);
    /* detail 只覆盖一部分、又没有 report 时，「暂无补强建议」会和上面的
       「还有 5 题明细没有保存」打架。只按已保存的证据说话。 */
    /* 缺的是「没保存的明细条数」，不是「答错的题数」：原来用
       total - correct - blank 估算，把已保存的 10 条错题也当成丢失，
       满明细的记录会被误报「还有 10 题明细没有保存」。 */
    var savedRows = asArr(rec.detail).filter(isDetail).length;
    var missingDetail = sp.hasScore && sp.total > 0 ? Math.max(0, sp.total - Math.min(savedRows, sp.total)) : 0;
    if (modeOf(rec) === 'jiangyi' && !hasPrio) {
      var nWrong = wrongOf(rec.detail).length;
      if (nWrong) prioHtml = '<div class="hist-empty">' + (isEn()
        ? (nWrong + (nWrong > 1 ? ' questions' : ' question') + ' wrong in this section' +
          (nBlankHere ? ', ' + nBlankHere + ' blank' : '') + '. Open it above and redo with the lecture notes.')
        : ('本节错了 ' + nWrong + ' 题' + (nBlankHere ? '、' + nBlankHere + ' 题未作答' : '') +
          '，点上面的错题回讲义原题，对着一节内容再做一遍。')) + '</div>';
    } else if (!hasPrio && !hasDetailRows) {
      /* 没有逐题明细，连哪题错都不知道，不能印「暂无补强建议」让人以为没弱点。
         31/44 的汇总成绩和 530 / 800 的换算分都只是分数，不是错题证据；
         但汇总本身写全对时，也不能反过来印「无法判断」和上面的「全部答对」打架。 */
      var summaryPerfect = sp.hasScore && sp.total > 0 && sp.correct >= sp.total;
      prioHtml = '<div class="hist-empty">' + (summaryPerfect
        ? (isEn()
          ? 'The summary shows a perfect score; no per-question detail was saved to review.'
          : '汇总成绩显示全对；这条记录没有保存逐题明细可供复盘。')
        : (isEn()
          ? 'No per-question detail was saved, so weak areas cannot be identified.'
          : '这条记录没有保存逐题明细，无法判断该补哪块。')) + '</div>';
    } else if (!hasPrio && missingDetail > 0) {
      prioHtml = '<div class="hist-empty">' + (isEn()
        ? ('The saved detail is incomplete; ' + missingDetail + ' row(s) were not saved, so weak areas cannot be fully identified.')
        : ('已保存的明细不全，还有 ' + missingDetail + ' 题明细没有保存，无法完整判断该补哪块。')) + '</div>';
    } else if (!hasPrio && nBlankHere) {
      /* 20 题只答 1 题：补强建议印「暂无」而上方写着 19 题按错误计分，前后打架。 */
      prioHtml = '<div class="hist-empty">' + (isEn()
        ? (nBlankHere + ' blanks counted as wrong — finish the set before focusing on weak spots.')
        : ('还有 ' + nBlankHere + ' 题未作答，按错误计入成绩；先把这卷做完，再看补强建议。')) + '</div>';
    } else if (!hasPrio && hasDetailRows) {
      prioHtml = '<div class="hist-empty">' + (isEn()
        ? 'No focused review suggestions yet.' : '暂无补强建议。') + '</div>';
    }
    html += '<div class="hist-sec">应该补哪块</div>' + prioHtml;
    return html;
  }

  function rowHtml(rec, idx) {
    var g = grade(rec);
    var unfinished = abandonedRecord(rec);
    /* 首条默认展开（CSS 给了 .open），读屏状态必须同步成 true；
       原来固定 false，首条会出现「内容明明展开、按钮却说收起」，点一下还会反过来。 */
    var open = idx === 0;
    var bodyId = 'histBody' + idx;
    var head = '<button type="button" class="hist-bar-head" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + bodyId + '" data-idx="' + idx + '">' +
      '<span class="hist-dot ' + g + '" aria-hidden="true"></span>' +
      '<span class="hist-title">' + esc(titleOf(rec)) +
      '<small>' + esc(subtitleOf(rec)) + '</small></span>' +
      '<span class="hist-score ' + g + '">' + esc(scoreLabel(rec)) + '</span>' +
      '<svg class="hist-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
      '</button>';
    var body = unfinished ? abandonedBody(rec) : resultBody(rec);
    return '<section class="hist-bar' + (open ? ' open' : '') + '">' + head +
      '<div class="hist-body" id="' + bodyId + '">' + body + '</div></section>';
  }

  /* 75 字是字符数，不是显示宽度：中文 40 字在 320 宽已经会被两行 clamp 裁掉，
     但字符数没超 75 就不会生成展开按钮，后半句的题目条件永远看不到。
     渲染后按真实盒子量一遍，把确实被裁掉的 span 原地升级成可展开按钮。 */
  function upgradeClippedStems(box) {
    var nodes = box.querySelectorAll('.hist-wrong-stem:not(.hist-stem-expand)');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) continue;
      /* 同 stemTag：WebKit 对 <button> 的 -webkit-line-clamp 不生效，改用
         span + role=button，保留 tabindex 与键盘激活（下方 keydown 委托）。 */
      var btn = document.createElement('span');
      btn.className = 'hist-wrong-stem hist-stem-expand';
      btn.setAttribute('role', 'button');
      btn.setAttribute('tabindex', '0');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('title', el.getAttribute('title') || '');
      btn.setAttribute('data-full', el.getAttribute('title') || el.textContent || '');
      btn.setAttribute('data-short', el.textContent || '');
      btn.textContent = el.textContent || '';
      el.parentNode.replaceChild(btn, el);
    }
  }

  function render(force) {
    var box = $('histList');
    if (!box) return;   /* 极端时序下 DOM 还没就绪，别抛错让页面停在占位 */
    var sig = fp();
    if (force !== true && box.getAttribute('data-sig') === sig) return;   /* 数据没变就别重建，保住展开状态 */
    box.setAttribute('data-sig', sig);
    /* 两组各自按时间倒序：存档存进去的顺序不一定是时间序，别用 reverse 赌 */
    var byDateDesc = function (a, b) { return (num(b.date) || 0) - (num(a.date) || 0); };
    /* 数组里可能混进数字/字符串（云端合并、手工导入）：它们是 truthy，
       只判 `r && !r.void` 会被渲染成一条日期/分数全是「—」的幽灵记录。
       只认普通对象，数组记录也丢掉。 */
    var isRec = function (r) { return !!r && typeof r === 'object' && !Array.isArray(r); };
    var allResults = (load(RESULTS) || []).filter(isRec);
    var rawResults = allResults.filter(ownerMine);
    var hiddenOthers = allResults.length - rawResults.length;
    var results = rawResults.filter(function (r) { return !voidFlag(r); }).sort(byDateDesc);
    /* 作废前留档（exam.js salvageSession）写进 RESULTS 并打 void:true。
       只把它们从成绩列表过滤会变成「存了但永远看不到」；它们不是成绩，
       但应该按未做完记录显示，否则学生以为那一卷被静默清零。 */
    var salvaged = rawResults.filter(voidFlag);
    var sess = readSession();
    /* 交卷时 clearAbandoned 写盘失败，或旧版留下大写 mode 的档案：当前会话
       已经 finished 且 startedAt 对得上，这条「未做完」其实是刚交的卷。
       不隐藏就会同时出现成绩条和「继续这卷」，看起来像整卷被重复记录。 */
    var finishedNow = sess && finishedFlag(sess.finished);
    var abandonedAll = (load(ABANDONED) || []).filter(function (r) { return isRec(r) && unfinishedFlag(r.finished); });
    var abandonedRaw = abandonedAll.filter(ownerMine);
    hiddenOthers += abandonedAll.length - abandonedRaw.length;
    var abandoned = abandonedRaw.filter(function (r) {
      return !(finishedNow && sameStamp(r.startedAt, sess.startedAt) && modeOf(r) === modeOf(sess));
    });
    /* 只隐藏不删，等下次开新卷把这卷顶掉后它还会冒出来。能写盘就当场补删；
       写盘失败也先隐藏本次渲染，不让同一卷重复出现在眼前。 */
    if (abandoned.length !== abandonedRaw.length) {
      try { save(ABANDONED, abandoned); } catch (e) { console.warn('清理未做完档案失败', e); }
    }
    abandoned = abandoned.concat(salvaged).sort(byDateDesc);
    if (!results.length && !abandoned.length) {
      var en = isEn();
      var emptyTitle = hiddenOthers
        ? (en ? 'Records from other accounts are hidden' : '其他账号的记录已隐藏')
        : (en ? 'No test history yet' : '还没有模考或抽查记录');
      var emptyDesc = hiddenOthers
        ? (en ? 'This device has test history from another signed-in account. Sign in with that account to see it.' : '这台设备上有其他登录账号做过的记录，只会显示当前账号自己的。切回原账号才能看到那些记录。')
        : (en ? 'Finish a mock test or unit quiz, and the score, mistakes and focus report will appear here.' : '做完一次模考或抽查，交卷后成绩、错题和补强报告都会出现在这里。');
      box.innerHTML = '<div class="hist-empty"><svg class="empty-art" width="112" height="96" viewBox="0 0 112 96" fill="none" aria-hidden="true"><circle cx="54" cy="44" r="25" fill="#f4f9ff" stroke="#cfe0f8" stroke-width="1.5"/><path d="M54 30v15l10 6" stroke="#8fb3e8" stroke-width="2" stroke-linecap="round"/><path d="M38 19l-6-6M70 19l6-6" stroke="#cfe0f8" stroke-width="2" stroke-linecap="round"/></svg>' +
        '<div class="he-t">' + emptyTitle + '</div>' +
        '<p class="he-d">' + emptyDesc + '</p>' +
        '<div class="he-actions"><a class="btn primary" href="exam.html?mode=mock">' + (en ? 'Take a mock test' : '去做一次模考') + '</a>' +
        '<a class="btn" href="exam.html?mode=quiz&unit=1">' + (en ? 'Take a unit quiz' : '去做单元抽查') + '</a></div>' +
        '</div>';
      return;
    }
    /* 未做完的排在最上面，之后按时间倒序混排已交卷记录 */
    var items = abandoned.concat(results);
    box.innerHTML = items.map(rowHtml).join('');
    /* 初次同步测量时卡片刚插进 DOM，浏览器可能还没算出 clamp 盒子的高度，
       scrollHeight/clientHeight 都是 0，长中文题干会被判成「没裁」；
       等一帧布局落定再量，默认展开的记录卡才能拿到展开按钮。 */
    upgradeClippedStems(box);
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () {
        if (box.isConnected) upgradeClippedStems(box);
      });
    }
    /* 样式表/字体可能比 defer 脚本晚落定；一帧不够时再补一次，
       只针对仍然挂着展开按钮的记录卡，避免默认展开的长题干永远没有入口。 */
    setTimeout(function () {
      if (box.isConnected) upgradeClippedStems(box);
    }, 300);
    if (hiddenOthers) {
      box.insertAdjacentHTML('beforeend', '<p class="hist-note" role="status">' +
        (isEn() ? hiddenOthers + ' record' + (hiddenOthers === 1 ? '' : 's') + ' from other signed-in accounts on this device ' + (hiddenOthers === 1 ? 'is hidden.' : 'are hidden.')
                : '另有 ' + hiddenOthers + ' 条其他登录账号的记录，已按账号隐藏。') + '</p>');
    }
    var setBar = function (bar, open) {
      bar.classList.toggle('open', open);
      var head = bar.querySelector('.hist-bar-head');
      if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    box.querySelectorAll('.hist-bar-head').forEach(function (head) {
      head.addEventListener('click', function () {
        var bar = head.parentElement;
        var willOpen = !bar.classList.contains('open');
        /* 记录卡是手风琴：一次只展开一条。以前可以同时展开三四条，
           读屏和视觉都会在页面上叠出多层正文，滚动条也被拉得很长。 */
        box.querySelectorAll('.hist-bar.open').forEach(function (other) {
          if (other !== bar) setBar(other, false);
        });
        setBar(bar, willOpen);
        if (willOpen) upgradeClippedStems(bar);
      });
    });
  }
  /* 三路启动：defer 执行时 DOM 通常已就绪，直接渲染；万一 readyState 判断
     或时序意外，DOMContentLoaded / load 再各兜一次（render 自带指纹去重）。 */
  render();
  /* 题干展开用事件委托：记录渲染会重画，不把监听器绑在会消失的节点上。 */
  function toggleStem(btn) {
    var open = btn.getAttribute('aria-expanded') === 'true';
    var full = btn.getAttribute('data-full'), short = btn.getAttribute('data-short');
    if (full && short) btn.textContent = open ? short : full;
    btn.setAttribute('aria-expanded', open ? 'false' : 'true');
  }
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('.hist-stem-expand');
    if (!btn) return;
    toggleStem(btn);
  });
  /* span 不是原生 button，Enter / Space 不会自动触发 click，必须手动补；
     原生 button 走自己的 click，避免同一次按键切换两次。 */
  document.addEventListener('keydown', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('.hist-stem-expand');
    if (!btn || btn.tagName !== 'SPAN') return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      toggleStem(btn);
    }
  });
  document.addEventListener('DOMContentLoaded', render);
  window.addEventListener('load', function () {
    render();
    var box = $('histList');
    if (box) upgradeClippedStems(box);
  });
  /* 旋屏/改窗口宽度后两行 clamp 的容量变了：原本放得下的题干可能被裁，
     重新量一遍，不让后半句在没有提示的情况下消失。 */
  var resizeTimer = 0;
  function remeasureStems() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var box = $('histList');
      if (box) upgradeClippedStems(box);
    }, 200);
  }
  window.addEventListener('resize', remeasureStems);
  /* 设置里的字号偏好改的是 body zoom，会改变题干可用宽度；它不触发 resize。
     紧凑模式只作用于练习页，记录页没有对应布局，这里不监听。等样式落定后
     按 resize 同一条路径补量，避免后半句被裁掉却没有展开按钮。 */
  try {
    if (typeof MutationObserver === 'function') {
      new MutationObserver(remeasureStems).observe(document.documentElement, {
        attributes: true, attributeFilter: ['data-font-scale']
      });
    }
  } catch (e) { }
  /* 语言切换只替换现有文本节点，已经画好的「用时 16 小时 40 分」「题目暂缺」
     是渲染时按旧语言拼出来的，替换文本治不到。重画一遍再补一次翻译，
     让时长单位、缺题占位和未做完状态都跟当前语言一致。 */
  window.addEventListener('td-lang-change', function () {
    render(true);
    if (window.TDI18n && typeof window.TDI18n.apply === 'function') {
      try { window.TDI18n.apply(); } catch (e) { }
    }
  });
  /* BigStore 把大会话放 IndexedDB；defer 执行时 mem 可能还没灌完，
     只读 localStorage 会把「还能继续」误判成失效。等它就绪再重画一次。 */
  if (window.TD_BIG && TD_BIG.ready && typeof TD_BIG.ready.then === 'function') {
    TD_BIG.ready.then(render, function () {});
  }

  /* 云账号模块（cloud-account.js）登录后会把云端档案合并写回 localStorage，
     但那发生在本次脚本之后；轮询比对数据指纹（整串 hash，不是长度），一旦落地就重渲染一次，
     否则新设备打开本页会一直显示空白。60s 后停表，不长期占资源。 */
  (function watchCloudMerge() {
    var last = '';
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var now = fp();
      if (now !== last) { last = now; render(); }
      if (tries >= 40) clearInterval(timer);
    }, 1500);
  })();
})();
