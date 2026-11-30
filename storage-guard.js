/* TD SAT Math · storage guard
 *
 * localStorage 在同源下通常只有约 5MB。做题进度本身很小，真正会吃满的是：
 *   1) 每份模考成绩里的 report.wrongDetail / report.weakTopics —— 与 detail 重复，
 *      页面从来没读过，40 份记录能白占近 1MB；
 *   2) 登录同步基线 tdprofile_base_v1 —— 又整份复制一次 tdsat_*；
 *   3) 草稿 JPEG / 矢量 / AI 缓存 —— 可再生成，优先级最低。
 *
 * 这个模块只做无损压缩和缓存释放：先删派生字段，再删可再生成草稿，最后才
 * 缩旧模考记录 / 丢同步基线。任何一步失败都不抛给页面，绝不把正在做的题卡死。
 */
(function () {
  'use strict';
  var RESULTS_KEY = 'tdsat_exam_suite_results_v1';
  var BASE_KEY = 'tdprofile_base_v1';
  var MB = 1024 * 1024;

  function usage() {
    /* BigStore 启用后，大块数据在 IndexedDB，不受 5MB 限制；这里只算原生
       localStorage 里的小键，避免把几十 MB 的草稿算成「配额爆了」而误删历史。 */
    try {
      if (window.TD_BIG && typeof window.TD_BIG.realUsage === 'function' && window.TD_BIG.enabled()) {
        return window.TD_BIG.realUsage();
      }
    } catch (e) { }
    var total = 0, i, k, v;
    try {
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (!k) continue;
        v = localStorage.getItem(k);
        total += k.length + (v == null ? 0 : v.length);
      }
    } catch (e) { return -1; }
    return total;
  }
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function writeRaw(key, raw) {
    try { localStorage.setItem(key, raw); return true; } catch (e) { return false; }
  }

  /* 一份成绩里未被 UI 使用的派生字段。wrongDetail 是 detail 的错题子集，
     weakTopics 又和 topics 同源；历史页只用 units/topics/priority。 */
  function compactRecord(rec) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
    var changed = false, rep = rec.report;
    if (rep && typeof rep === 'object' && !Array.isArray(rep)) {
      if (Object.prototype.hasOwnProperty.call(rep, 'wrongDetail')) { delete rep.wrongDetail; changed = true; }
      if (Object.prototype.hasOwnProperty.call(rep, 'weakTopics')) { delete rep.weakTopics; changed = true; }
    }
    return changed;
  }
  function compactResults() {
    var before = usage(), arr = readJSON(RESULTS_KEY, null), changed = false;
    if (!Array.isArray(arr)) return 0;
    arr.forEach(function (rec) { if (compactRecord(rec)) changed = true; });
    if (!changed) return 0;
    if (!writeRaw(RESULTS_KEY, JSON.stringify(arr))) return 0;
    var after = usage();
    return Math.max(0, before - after);
  }
  /* 登录基线里的 payload 是「键 → 原始字符串」，同样要把历史成绩压一遍。
     这是纯缓存副本；字段删掉不影响云端原文，下一次同步会写回压缩后的版本。 */
  function compactBase() {
    var before = usage(), base = readJSON(BASE_KEY, null);
    if (!base || typeof base !== 'object' || !base.payload || typeof base.payload !== 'object') return 0;
    var raw = base.payload[RESULTS_KEY], arr, changed = false;
    if (typeof raw === 'string') {
      try { arr = JSON.parse(raw); } catch (e) { arr = null; }
      if (Array.isArray(arr)) {
        arr.forEach(function (rec) { if (compactRecord(rec)) changed = true; });
        if (changed) base.payload[RESULTS_KEY] = JSON.stringify(arr);
      }
    }
    if (!changed) return 0;
    if (!writeRaw(BASE_KEY, JSON.stringify(base))) return 0;
    var after = usage();
    return Math.max(0, before - after);
  }
  function trimResults(keep) {
    keep = Math.max(4, Number(keep) || 10);
    var arr = readJSON(RESULTS_KEY, null), before = usage();
    if (!Array.isArray(arr) || arr.length <= keep) return 0;
    var cut = arr.length - keep;
    if (!writeRaw(RESULTS_KEY, JSON.stringify(arr.slice(cut)))) return 0;
    return Math.max(0, before - usage());
  }
  function trimDrafts(keep) {
    try { if (typeof window.TD_TrimDrafts === 'function') window.TD_TrimDrafts(keep); } catch (e) { }
  }
  function dropBase() {
    try { localStorage.removeItem(BASE_KEY); return true; } catch (e) { return false; }
  }

  /* 返回释放前后的字节估算，供 app-core / exam.js 决定是否重试写入。 */
  function free(keepDrafts, keepResults) {
    var before = usage();
    compactResults();
    compactBase();
    trimDrafts(keepDrafts > 0 ? keepDrafts : 3);
    /* 草稿之外，页面还可能有 AI 分析缓存和旧笔迹；交给 app-core 的紧急清理
       一起收，保持「只动可再生成数据」的边界。 */
    try { if (typeof window.TD_EmergencyClean === 'function') window.TD_EmergencyClean(keepDrafts > 0 ? keepDrafts : 3); } catch (e) { }
    /* 4.0MB 是留给下一次答题的安全线；先压缩、清草稿，仍超才动旧记录。 */
    if (usage() > 4.0 * MB) trimResults(keepResults > 0 ? keepResults : 10);
    /* 同步基线只是缓存：仍写不进时丢它，远比让用户刚做的题只活在内存里安全。
       下一次登录/同步会从云端重建。 */
    if (usage() > 4.35 * MB) dropBase();
    return { before: before, after: usage(), freed: Math.max(0, before - usage()) };
  }
  function audit() {
    return { used: usage(), results: (readJSON(RESULTS_KEY, []) || []).length, base: !!localStorage.getItem(BASE_KEY) };
  }

  window.TD_STORAGE = {
    usage: usage, compactResults: compactResults, compactBase: compactBase,
    trimResults: trimResults, free: free, audit: audit,
    RESULTS_KEY: RESULTS_KEY, BASE_KEY: BASE_KEY
  };

  /* 页面启动先做无损压缩；若压缩动了云端档案内容，通知同步器重新算 hash。 */
  var freed = compactResults() + compactBase();
  if (freed > 0 && typeof setTimeout === 'function') {
    setTimeout(function () {
      try { if (window.TDSync && window.TDSync.notify) window.TDSync.notify(RESULTS_KEY); } catch (e) { }
    }, 0);
  }
})();
