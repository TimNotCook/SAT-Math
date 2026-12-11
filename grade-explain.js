/* TD SAT Math · 成绩「事实」单一出口（grade-explain.js）
   -----------------------------------------------------------------
   事故面（2026-12-09 ~ 12-11，记录页连打 6 个补丁 #892–#897）：

     「这一场到底算不算全对」「有没有逐题明细」「还有几题没保存」这三件事，
     在 exam.js 的成绩页、history-page.js 的记录页里各算了一遍，而且口径不同：

       · total 封顶：记录页用「明细条数优先」，成绩页用「max(明细, 记录值)」
       · correct 坏值时：记录页信明细，成绩页夹到 0..total
       · 未作答：记录页只要 detail 里出现过 given 字段就数，成绩页还要求明细覆盖整卷
       · 同一句结论：成绩页写「本次全部答对，无需补强」，记录页写「本次全部答对。」

     于是每改一处措辞，另一处就自相矛盾：31 / 44 的成绩单宣布全对（#892），
     满明细的记录被报「还有 10 题明细没有保存」（#893），只有汇总的记录显示 0 分（#894）……

   本文件把这些判定收敛成一次：facts() 只算事实，explain() 只挑一句话。
   页面层只负责把 explain() 给的结果画出来，不许再自己写 if 判断措辞。

   约定：本文件不读 DOM、不读 localStorage、不依赖 i18n——传什么语言就出什么文案，
   这样才能在 node 里直接跑行为测试。语言由调用方给（{ en: true }）。
*/
(function (global) {
  'use strict';

  var HAS_OWN = Object.prototype.hasOwnProperty;
  /* 卷长上限：官方模考 44 题，单元抽查最高 30 题（QUIZ_TIERS T3/T4）。
     旧版/云端把 total 写成 999 时，成绩页会印「30 / 999」，正确率被稀释成个位数。 */
  var CAP = { mock: 44, quiz: 30, rawMax: 44 };

  function asObj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function asArr(v) { return Array.isArray(v) ? v : []; }
  /* detail 条目可能是 5 / 'junk'（云端合并、半截导入）：只认对象，
     否则会被渲染成一条 id/答案全是「—」的幽灵错题行。 */
  function isDetail(d) { return !!(d && typeof d === 'object' && !Array.isArray(d)); }

  /* 布尔/1/0/'true'/'false' 混着来（云端旧结构、Python 风格 'True'）：
     只认明确的真值，否则 'false' 会被当成答对，整条错题行从记录里消失。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isRight(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }

  /* 布尔不是数字（Number(true)=1 会算出假的 100%），'' 也不是 0（旧记录
     total='' 会被算成 0 分，而明细里明明有作答），对象/数组一律当坏值。 */
  function num(v) {
    if (v == null || typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  /* 题数/答对数是计数：22.5 会印成「10 / 22.5 题」，小数当坏值，交给明细兜底。 */
  function countNum(v) { var n = num(v); return n != null && n >= 0 && Math.floor(n) === n ? n : null; }
  function numTxt(v) { var n = num(v); return n == null ? '—' : n; }

  /* 原始分/换算分也是整数：旧记录写 3.7 时不能印「原始分 3.7 / 44」。 */
  function intNum(v) { var n = num(v); return n != null && Math.floor(n) === n ? n : null; }
  /* 官方换算分只有 200–800：云端/旧版写进 0、999、555.5 时照单全收会显示
     「999 / 800」还标绿；越界一律当「没有 estimate」，退回正确率。
     原始分上限固定 44（模考和非模考都折算到 44 题），越界夹回 0–44。
     这两条夹取原来在成绩页和记录页各写一份，现在单点。 */
  function scaledOf(record) {
    var n = intNum(asObj(asObj(record).estimate).scaled);
    return n != null && n >= 200 && n <= 800 ? n : null;
  }
  function rawOf(record) {
    var n = intNum(asObj(asObj(record).estimate).raw);
    return n == null ? null : Math.max(0, Math.min(CAP.rawMax, n));
  }

  function modeOf(rec, opts) {
    var fromRec = typeof rec.mode === 'string' ? rec.mode.trim().toLowerCase() : '';
    var fromOpt = opts && typeof opts.mode === 'string' ? opts.mode.trim().toLowerCase() : '';
    /* 记录缺 mode（旧存档/云端合并）时用调用方给的当前卷种兜底，
       否则单元抽查的成绩页会按模考的 44 题口径封顶。 */
    return fromRec || fromOpt;
  }

  /* 只有 given 字段存在时才谈得上「未作答」；老存档没有这个字段，
     把 correct=false 全当答错，与历史口径一致。 */
  function hasGivenField(detail) {
    for (var i = 0; i < detail.length; i++) {
      if (HAS_OWN.call(detail[i], 'given')) return true;
    }
    return false;
  }
  /* 只有分隔符（历史 UI 点确定留下的 ", "）同样算空白，别在记录里印成答错。 */
  function isBlankGiven(given) { return !/[A-Za-z0-9]/.test(String(given == null ? '' : given)); }

  /* 只算事实，不下结论。
     total/correct 是「账」，saved/missing/wrong/blank 是「证据」。
     证据不全时宁可承认不知道（hasScore=false / missing>0），也不把 0 分当答案。 */
  function facts(record, opts) {
    var rec = asObj(record);
    var mode = modeOf(rec, opts);
    var detail = asArr(rec.detail).filter(isDetail);
    var saved = detail.length;

    var rTotal = countNum(rec.total);
    /* 明细是逐题证据：记录写 total 比明细还少，说明 total 被旧版/云端写坏，
       以明细条数为准，否则会印出「答对 20 / 2」这种不可能的分数。 */
    var total = Math.max(saved, rTotal != null && rTotal > 0 ? rTotal : 0);
    if (mode === 'mock' && total > CAP.mock) total = CAP.mock;
    if (mode === 'quiz' && total > CAP.quiz) total = saved ? Math.min(CAP.quiz, saved) : CAP.quiz;

    /* correct=true 但 given 是空串：这条记录自相矛盾（没作答不可能判对）。
       未作答是更硬的事实，按「不对」算，否则会印出「答对 1 / 20」而全卷空白。 */
    var hasGiven = hasGivenField(detail);
    var rightOf = function (d) {
      if (!isRight(d.correct)) return false;
      if (hasGiven && isBlankGiven(d.given)) return false;
      return true;
    };
    var counted = saved ? detail.filter(rightOf).length : null;
    /* 明细条数超过封顶后的卷长（旧版/云端把 45 条塞进 44 题）时，counted 也得跟着封顶，
       否则 correct 缺失会直接采用 counted，印出「答对 45 / 44」。 */
    if (counted != null && total > 0 && counted > total) counted = total;

    var rCorrect = countNum(rec.correct);
    var correct = rCorrect;
    /* correct 缺失、负数或大于 total 都是坏值：有明细就信明细，没明细就夹到 0..total。
       否则会显示 150% 这种不可能的成绩，还标成绿色。 */
    if (correct == null || correct < 0 || correct > total) {
      correct = counted != null ? counted : (correct == null ? 0 : Math.max(0, Math.min(total, correct)));
    }

    /* 既没有明细、也没有一对可用的 total/correct，就不能把「没记录」伪装成 0 分。 */
    var hasScore = saved > 0 || (rTotal != null && rTotal > 0 && rCorrect != null);
    /* 汇总的 correct 是坏值（负数 / 大于卷长 / 不是计数）时，上面已经改用明细重算；
       显式记一笔，好让展示层别再把重算出来的数说成「汇总成绩」。 */
    var correctBad = rCorrect == null ? false : (rCorrect < 0 || rCorrect > total);

    /* 明细覆盖整卷，才敢把「非答对」拆成答错 / 未作答；
       只保存了一半明细时，没保存的那些题在 detail 里根本不存在，
       按空白数会把「没保存」说成「没作答」。 */
    var usable = hasGiven && total > 0 && saved >= total;

    var wrongRows = 0, blanks = 0;
    detail.forEach(function (d) {
      if (rightOf(d)) return;
      if (hasGiven && isBlankGiven(d.given)) blanks++;
      else wrongRows++;
    });
    if (usable) blanks = Math.min(blanks, total);
    /* 首页成绩格（答错 / 未答）只在明细覆盖整卷时敢拆开：明细只存了一半时，
       没保存的那些题在 detail 里根本不存在，按空白数会把「没保存」说成「没作答」。
       明细不全但有汇总时退回旧口径 total-correct，与交卷当页一致。 */
    var wrongShown = usable ? wrongRows : Math.max(0, total - correct);
    var blankShown = usable ? blanks : 0;

    /* 「没保存的明细条数」= 卷长 - 已保存条数。旧实现用 total-correct-blank 估算，
       把已保存的 10 条错题当成丢失，满明细的记录会被误报「还有 10 题没保存」。 */
    var missing = hasScore && total > 0 ? Math.max(0, total - Math.min(saved, total)) : 0;

    var pct = total ? Math.round(correct / total * 100) : 0;
    var summaryPerfect = hasScore && total > 0 && correct >= total;

    /* 结论只在这里分档，页面不许再自己组合条件。 */
    var verdict;
    if (rec.finished === false || rec.abandoned === true) verdict = 'abandoned';
    else if (!saved && !hasScore) verdict = 'unknown';
    else if (!saved) verdict = summaryPerfect ? 'summary-perfect' : 'summary-only';
    else if (!wrongRows && !blanks && missing > 0) verdict = 'detail-partial-clean';
    else if (!wrongRows && !blanks) verdict = 'perfect';
    else if (!wrongRows && blanks > 0 && missing === 0) verdict = 'clean-with-blank';
    else verdict = 'partial';

    return {
      mode: mode, total: total, correct: correct, pct: pct, hasScore: hasScore,
      saved: saved, missing: missing, wrong: wrongRows, blank: blanks,
      wrongShown: wrongShown, blankShown: blankShown,
      usable: usable, hasGiven: hasGiven, summaryPerfect: summaryPerfect,
      correctBad: correctBad, rawCorrect: rCorrect,
      verdict: verdict
    };
  }

  /* 逐题明细区的一句话：只在「没有错题行可列」时用。
     有错题时返回 null，页面照旧渲染错题行——但错的条数必须来自 facts()。 */
  function detailText(f, en) {
    var ZH = {
      perfect: '本次全部答对。',
      blank: '本次没有答错的题（{b} 题未作答）。',
      partialClean: '已保存的逐题明细里没有错题；汇总成绩是答对 {c} / {t}，还有 {m} 题明细没有保存。',
      partialCleanBad: '已保存的逐题明细里没有错题；汇总成绩是坏值（答对 {rc} / {t}），已按明细重算为答对 {c} / {t}，还有 {m} 题明细没有保存。',
      summaryOnly: '这条记录只保留了汇总成绩（答对 {c} / {t}），没有逐题明细。',
      unknown: '这条记录没有保存答对题数和逐题明细。'
    };
    var EN = {
      perfect: 'All correct this time.',
      blank: 'No wrong answers this time ({b} blank).',
      partialClean: 'No wrong answers in the saved detail; the summary says {c} / {t} correct, and {m} row(s) were not saved.',
      partialCleanBad: 'No wrong answers in the saved detail; the summary was a bad value ({rc} / {t} correct), so it was rebuilt from the detail as {c} / {t}, with {m} row(s) not saved.',
      summaryOnly: 'This record only kept the summary ({c} / {t} correct); per-question detail was not saved.',
      unknown: 'No per-question score or detail was saved for this record.'
    };
    var S = en ? EN : ZH;
    var fill = function (s) {
      /* 同一句话里 {t} 可能出现两次，replace 只换第一处，必须全局替换，
         否则页面上会漏出字面量「{t}」。 */
      return s.replace(/\{c\}/g, numTxt(f.correct)).replace(/\{t\}/g, numTxt(f.total))
        .replace(/\{b\}/g, String(f.blank)).replace(/\{m\}/g, String(f.missing))
        .replace(/\{rc\}/g, numTxt(f.rawCorrect));
    };
    if (!f.saved) {
      if (f.summaryPerfect) return S.perfect;
      if (f.hasScore) return fill(S.summaryOnly);
      return S.unknown;
    }
    if (f.wrong > 0) return null;
    if (f.missing > 0) return fill(f.correctBad ? S.partialCleanBad : S.partialClean);
    if (f.blank > 0) return fill(S.blank);
    return S.perfect;
  }

  /* 「应该补哪块」区的一句话：只在没有 report.priority 明细时用。 */
  function adviceText(f, en) {
    var ZH = {
      perfectSummary: '汇总成绩显示全对；这条记录没有保存逐题明细可供复盘。',
      noDetail: '这条记录没有保存逐题明细，无法判断该补哪块。',
      missing: '已保存的明细不全，还有 {m} 题明细没有保存，无法完整判断该补哪块。',
      blank: '还有 {b} 题未作答，按错误计入成绩；先把这卷做完，再看补强建议。',
      jy: '本节错了 {w} 题{bl}，点上面的错题回讲义原题，对着一节内容再做一遍。',
      jyBlank: '、{b} 题未作答',
      none: '暂无补强建议。'
    };
    var EN = {
      perfectSummary: 'The summary shows a perfect score; no per-question detail was saved to review.',
      noDetail: 'No per-question detail was saved, so weak areas cannot be identified.',
      missing: 'The saved detail is incomplete; {m} row(s) were not saved, so weak areas cannot be fully identified.',
      blank: '{b} blanks counted as wrong — finish the set before focusing on weak spots.',
      jy: '{w} question(s) wrong in this section{bl}. Open it above and redo with the lecture notes.',
      jyBlank: ', {b} blank',
      none: 'No focused review suggestions yet.'
    };
    var S = en ? EN : ZH;
    var fill = function (s) {
      return s.replace(/\{b\}/g, String(f.blank)).replace(/\{m\}/g, String(f.missing)).replace(/\{w\}/g, String(f.wrong));
    };
    /* 讲义复习不产生 report.priority，原来永远印「暂无补强建议」，
       可同一张卡上面刚列着错题——前后矛盾。讲义只陈述本节错了几题。 */
    if (f.mode === 'jiangyi' && f.wrong > 0) {
      return fill(S.jy.replace(/\{bl\}/g, f.blank ? fill(S.jyBlank) : ''));
    }
    if (!f.saved) return f.summaryPerfect ? S.perfectSummary : S.noDetail;
    if (f.missing > 0) return fill(S.missing);
    if (f.blank > 0) return fill(S.blank);
    return S.none;
  }

  /* 成绩页「无需补强」的空态：与记录页同一个判断，只是句子短一点。 */
  function emptyPriorityText(f, en) {
    if (!f.hasScore) return en ? 'No score recorded' : '这次没有留下成绩';
    return en ? 'All correct — nothing to prioritize' : '本次全部答对，无需补强';
  }

  /* 一次给出全部：事实 + 三句结论。
     headline 是给卡片/大标题用的短结论，detail/advice 是给区块用的整句。 */
  function explain(record, opts) {
    var en = !!(opts && opts.en);
    var f = facts(record, opts);
    var headline = en
      ? (f.verdict === 'summary-perfect' || f.verdict === 'perfect' ? 'All correct'
        : f.verdict === 'unknown' ? 'No score recorded'
          : f.verdict === 'abandoned' ? 'Unfinished' : 'Completed')
      : (f.verdict === 'summary-perfect' || f.verdict === 'perfect' ? '本次全部答对'
        : f.verdict === 'unknown' ? '没有留下成绩'
          : f.verdict === 'abandoned' ? '未做完' : '已完成');
    return {
      verdict: f.verdict,
      facts: f,
      headline: headline,
      detail: detailText(f, en),
      advice: adviceText(f, en),
      empty: emptyPriorityText(f, en)
    };
  }

  var api = {
    facts: facts, explain: explain, detailText: detailText, adviceText: adviceText,
    emptyPriorityText: emptyPriorityText,
    /* 页面层原来各自实现的一份小工具，收敛到这里，避免第三份口径出现。 */
    num: num, countNum: countNum, intNum: intNum, isRight: isRight, isDetail: isDetail,
    scaledOf: scaledOf, rawOf: rawOf,
    asArr: asArr, asObj: asObj, isBlankGiven: isBlankGiven, CAP: CAP
  };
  global.TDExplain = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);