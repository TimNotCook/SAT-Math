(function() {
  var UNITS_TOTAL = 4;
  var q = location.search || "";
  var mode = (/[?&]mode=([^&]*)/.exec(q) || [])[1] || "";
  var secRaw = (/[?&](?:sec|section)=([^&]*)/.exec(q) || [])[1] || "";
  var secUnit = 0;
  try {
    var sm = /^(\d+)(?:\.|$)/.exec(decodeURIComponent(secRaw.replace(/\+/g, " ")));
    if (sm) secUnit = parseInt(sm[1], 10) || 0;
  } catch (eSec) {}
  var unitParam = parseInt((/[?&]unit=(\d+)/.exec(q) || [])[1], 10) || 0;
  var unit = secUnit || unitParam;
  if (!unit && mode === "quiz") unit = 1;
  var page = (location.pathname || "").split("/").pop();
  var focused = !!unit || /[?&](sec|section|i|mode)=/.test(q);
  var questionOnly = page === "drill.html" && !!secRaw && !/[?&](board|topic|special)=/.test(q);
  try {
    window.__TD_CATALOG_FULL = false;
  } catch (eFlag) {}
  var listOnly = page === "drill.html" && !focused;
  /* 只有「当前账号自己的」存档才值得为它预载全量题库。以前看到任意
     tdsat_exam_suite_session_v1… 就加载 1.5MB 全册，换账号后别人的旧卷
     会让新账号白下一次全册。这里用和 grade-core 同一套归属口径：
     带 o 的按 o，没标的按设备归属；guest 归一到空。 */
  function identOwner(x) {
    var s = String(x == null ? "" : x).trim();
    return (s && s !== "guest") ? s : "";
  }
  function ownerOf() {
    var me = identOwner(""), dev = identOwner("");
    try {
      var prof = JSON.parse(localStorage.getItem("tdprofile_v1") || "null");
      me = identOwner(prof && prof.owner);
      dev = identOwner(localStorage.getItem("tdsat_owner_device_v1"));
    } catch (eProf) {}
    return { me: me, dev: dev };
  }
  function recordMine(rec) {
    if (!rec || typeof rec !== "object") return false;
    var who = ownerOf();
    var o = identOwner(rec.o == null ? rec.owner : rec.o);
    if (o) return o === who.me;
    return !who.dev || who.dev === who.me;
  }
  function sessionMine(key) {
    var who = ownerOf();
    var scoped = /^tdsat_exam_suite_session_v1(?:@[^@]*)?@o([^@]*)$/.exec(key);
    if (scoped) {
      try { return identOwner(decodeURIComponent(scoped[1])) === who.me; } catch (eDec) { return false; }
    }
    var rec = null;
    try { rec = JSON.parse(localStorage.getItem(key) || "null"); } catch (eRec) { return false; }
    return recordMine(rec);
  }
  var examSaved = false;
  try {
    for (var sk = 0; sk < localStorage.length; sk++) {
      var key = localStorage.key(sk) || "";
      if ((key === "tdsat_exam_suite_live_v1" || /^tdsat_exam_suite_session_v1(?:@|$)/.test(key)) && sessionMine(key)) {
        examSaved = true;
        break;
      }
    }
  } catch (eSaved) {}
  var examIntro = page === "exam.html" && (!mode || mode === "mock" || mode === "official") && !examSaved && !/[?&]resume=1(?:&|$)/.test(q);
  var all = !unit || mode === "mock" || mode === "official";
  var self = document.currentScript;
  var v = (/[?&]v=([0-9a-zA-Z_]+)/.exec(self && self.src || "") || [])[1] || "";
  function w(src) {
    document.write("<scr" + 'ipt src="' + src + "?v=" + v + '"></scr' + "ipt>");
  }
  /* 一次写完一组 script 标签。浏览器仍按顺序执行，但预加载扫描器能同时
     发现后面几个分片，弱网下不用等上一个下载完才发下一个请求。 */
  function wAll(list) {
    if (!list || !list.length) return;
    var tags = "";
    for (var wi = 0; wi < list.length; wi++) {
      tags += "<scr" + 'ipt src="' + list[wi] + "?v=" + v + '"></scr' + "ipt>";
    }
    document.write(tags);
  }
  function historyPlan() {
    var units = [], all = false;
    try {
      var raw = localStorage.getItem("tdsat_exam_suite_results_v1");
      if (!raw) return {
        units: units,
        all: false
      };
      var rows = JSON.parse(raw);
      if (!Array.isArray(rows)) return {
        units: units,
        all: true
      };
      var seen = {};
      for (var j = 0; j < rows.length; j++) {
        var rec = rows[j];
        if (!rec || typeof rec !== "object" || Array.isArray(rec)) return {
          units: units,
          all: true
        };
        if (String(rec.mode || "").toLowerCase() === "jiangyi") continue;
        var detail = rec.detail;
        if (!Array.isArray(detail) || !detail.length) return {
          units: units,
          all: true
        };
        for (var k = 0; k < detail.length; k++) {
          var d = detail[k];
          if (!d || typeof d !== "object") return {
            units: units,
            all: true
          };
          var u = parseInt(d.unit, 10);
          if (!(u >= 1 && u <= UNITS_TOTAL)) return {
            units: units,
            all: true
          };
          if (!seen[u]) {
            seen[u] = 1;
            units.push(u);
          }
        }
      }
    } catch (e) {
      return {
        units: [],
        all: true
      };
    }
    return {
      units: units,
      all: all
    };
  }
  function loadFullBank() {
    if (window.__TD_FULL_BANK_PROMISE) return window.__TD_FULL_BANK_PROMISE;
    var files = [], hasBank = window.__TD_BANK_FULL || [], hasText = window.__TD_TEXT_UNITS || [], hasFig = window.__TD_FIG_UNITS || [];
    for (var n = 1; n <= UNITS_TOTAL; n++) {
      if (hasBank.indexOf(n) < 0) files.push("data/bank/u" + n + ".js");
      if (hasText.indexOf(n) < 0) files.push("data/bank/t" + n + ".js");
      if (hasFig.indexOf(n) < 0) files.push("data/bank/f" + n + ".js");
    }
    function one(src) {
      return new Promise((function(resolve, reject) {
        var el = document.createElement("script");
        var done = false;
        var timer = setTimeout((function() {
          if (done) return;
          done = true;
          try {
            el.remove();
          } catch (e) {}
          reject(new Error("题库分片加载超时：" + src));
        }), 12e3);
        el.src = src + "?v=" + v;
        el.async = false;
        el.onload = function() {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(true);
        };
        el.onerror = function() {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(new Error("题库分片加载失败：" + src));
        };
        (document.head || document.documentElement).appendChild(el);
      }));
    }
    var p = files.length ? Promise.all(files.map(one)) : Promise.resolve(true);
    p = p.then((function() {
      var arr = window.TD_BANK && window.TD_BANK.questions;
      if (!arr || !arr.length) throw new Error("题库为空");
      var seen = {};
      for (var k = arr.length - 1; k >= 0; k--) {
        var id = arr[k] && arr[k].id;
        if (id && seen[id]) arr.splice(k, 1); else if (id) seen[id] = 1;
      }
      pruneRetired();
      return true;
    }));
    window.__TD_FULL_BANK_PROMISE = p.catch((function(err) {
      window.__TD_FULL_BANK_PROMISE = null;
      throw err;
    }));
    return window.__TD_FULL_BANK_PROMISE;
  }
  window.TD_LOAD_FULL_BANK = loadFullBank;
  /* 发布分片保留了 retired / mergedInto 记录（旧节迁移与别名还要用），
     但抽题池只能有活题：去重后再按裁定剔除。BANK.all 保留全量副本，
     app-core 靠它反推旧节；BANK.questions 只留能练的题。 */
  function pruneRetired() {
    var B = window.TD_BANK;
    if (!B || !Array.isArray(B.questions)) return;
    var arr = B.questions;
    if (!Array.isArray(B.all) || B.all === arr) B.all = arr.slice();
    else {
      var seen = {}, i;
      for (i = 0; i < B.all.length; i++) if (B.all[i] && B.all[i].id) seen[B.all[i].id] = 1;
      for (i = 0; i < arr.length; i++) {
        var q = arr[i];
        if (!q || !q.id || seen[q.id]) continue;
        B.all.push(q);
        seen[q.id] = 1;
      }
    }
    var active = [];
    for (var k = 0; k < arr.length; k++) {
      if (arr[k] && !arr[k].retired && !arr[k].mergedInto) active.push(arr[k]);
    }
    B.questions = active;
  }
  window.TD_PRUNE_BANK = pruneRetired;
  function hintFromAppState() {
    var raw, st, sec;
    try {
      raw = localStorage.getItem("tdsat_app_v1");
      st = raw && JSON.parse(raw);
    } catch (e) {
      return null;
    }
    sec = st && st.sections;
    if (!sec || typeof sec !== "object" || Array.isArray(sec)) return null;
    var out = {}, unknown = false;
    function unitOf(qid) {
      var m = /^U([1-4])-/i.exec(qid) || /^TD-([1-4])\d?-/i.exec(qid) || /^SP([1-4])-/i.exec(qid) || /^L([1-4])-/i.exec(qid);
      return m ? Number(m[1]) : 0;
    }
    function bad(v) {
      return v === false || v === 0 || String(v).toLowerCase() === "false";
    }
    Object.keys(sec).forEach((function(k) {
      var x = sec[k] || {}, a = x.answers || {}, w = x.wrongLog || {};
      Object.keys(w).forEach((function(qid) {
        var u = unitOf(qid);
        if (u) out[u] = 1; else unknown = true;
      }));
      Object.keys(a).forEach((function(qid) {
        if (!bad(a[qid] && a[qid].correct)) return;
        var u = unitOf(qid);
        if (u) out[u] = 1; else unknown = true;
      }));
    }));
    if (unknown) return null;
    var units = Object.keys(out).map(Number);
    return {
      v: 1,
      wrong: units,
      answered: units,
      jy: 0
    };
  }
  var i, need = [], tneed = [], fneed = [], bankHintReload = false, jyNeed = false;
  w("data/bank/meta.js");
  if (page === "wrong.html") {
    var hint = null, hasStorage = false, hasNativeRecords = false, importedOnly = false;
    var importedUnits = [], importedJy = false, nativeJy = false;
    try {
      hasStorage = !!localStorage;
      hint = JSON.parse(localStorage.getItem("tdsat_units_hint_v1") || "null");
      if (hint) {
        try {
          sessionStorage.removeItem("tdsat_bank_hint_reload");
        } catch (eS) {}
      }
      nativeJy = !!localStorage.getItem("tdsat_jiangyi_v1");
      if (!hint) {
        var recordKey = /^tdsat_(app_v1|progress_save_v1|exam_suite_results_v1|exam_suite_abandoned_v1|imported_wrong_v1|wrong_ignore_v1)$/;
        var hasOtherRecords = false, hasImported = false;
        for (var j = 0; j < localStorage.length; j++) {
          var rk = localStorage.key(j) || "";
          if (!recordKey.test(rk)) continue;
          hasNativeRecords = true;
          if (rk === "tdsat_imported_wrong_v1") {
            try {
              var preRaw = JSON.parse(localStorage.getItem(rk) || "null");
              var preItems = preRaw && (Array.isArray(preRaw) ? preRaw : preRaw.items);
              hasImported = (Array.isArray(preItems) ? preItems : []).some(recordMine);
            } catch (ePre) { hasImported = false; }
          } else hasOtherRecords = true;
        }
        if (hasImported && !hasOtherRecords) {
          importedOnly = true;
          try {
            var impRaw = JSON.parse(localStorage.getItem("tdsat_imported_wrong_v1") || "null");
            var impItems = impRaw && (Array.isArray(impRaw) ? impRaw : impRaw.items);
            (Array.isArray(impItems) ? impItems : []).forEach((function(it) {
              if (!recordMine(it)) return;
              var mid = String(it.matchId || it.id || "");
              if (/^JY/i.test(mid)) importedJy = true;
              var um = /^U([1-4])-/i.exec(mid) || /^TD-([1-4])\d?-/i.exec(mid) || /^SP([1-4])-/i.exec(mid);
              var u = um ? Number(um[1]) : 0;
              if (!u && it.matchSec) {
                var sm = /(?:L|Unit|单元)\s*([1-4])/i.exec(String(it.matchSec));
                if (sm) u = Number(sm[1]);
              }
              if (u >= 1 && u <= UNITS_TOTAL && importedUnits.indexOf(u) < 0) importedUnits.push(u);
            }));
          } catch (eImp) {}
          importedUnits.sort((function(a, b) {
            return a - b;
          }));
        }
      }
      if (!hint && !nativeJy && !localStorage.getItem("tdsat_imported_wrong_v1")) {
        var dh = hintFromAppState();
        if (dh) hint = dh;
      }
    } catch (eHint) {}
    var wrongUnits = hint && Array.isArray(hint.wrong) ? hint.wrong.filter((function(x) {
      return x >= 1 && x <= UNITS_TOTAL;
    })) : [];
    if (hint && Array.isArray(hint.wrong) && !wrongUnits.length) {
      jyNeed = !!hint.jy;
    } else if (wrongUnits.length) {
      jyNeed = !!hint.jy;
      var wrongBatch = [], wrongCatalog = [];
      wrongUnits.forEach((function(u) {
        wrongBatch.push("data/bank/u" + u + ".js");
        need.push(u);
        wrongBatch.push("data/bank/t" + u + ".js");
        tneed.push(u);
        wrongBatch.push("data/bank/f" + u + ".js");
        fneed.push(u);
      }));
      for (i = 1; i <= UNITS_TOTAL; i++) if (wrongUnits.indexOf(i) < 0) wrongCatalog.push("data/bank/c" + i + ".js");
      wAll(wrongBatch);
      wAll(wrongCatalog);
    } else if (importedOnly) {
      jyNeed = importedJy || nativeJy;
      var importedBatch = [];
      importedUnits.forEach((function(u) {
        importedBatch.push("data/bank/u" + u + ".js");
        need.push(u);
        importedBatch.push("data/bank/t" + u + ".js");
        tneed.push(u);
        importedBatch.push("data/bank/f" + u + ".js");
        fneed.push(u);
      }));
      wAll(importedBatch);
    } else if (!hasStorage || hasNativeRecords) {
      jyNeed = nativeJy;
      var fullWrongBatch = [];
      for (i = 1; i <= UNITS_TOTAL; i++) {
        fullWrongBatch.push("data/bank/u" + i + ".js");
        need.push(i);
      }
      for (i = 1; i <= UNITS_TOTAL; i++) {
        fullWrongBatch.push("data/bank/t" + i + ".js");
        tneed.push(i);
      }
      for (i = 1; i <= UNITS_TOTAL; i++) {
        fullWrongBatch.push("data/bank/f" + i + ".js");
        fneed.push(i);
      }
      wAll(fullWrongBatch);
      try {
        window.__TD_CATALOG_FULL = true;
      } catch (eFlag2) {}
    } else {
      bankHintReload = true;
    }
  } else if (page === "history.html") {
    var hp = historyPlan();
    var historyBatch = [];
    if (hp.all) {
      for (i = 1; i <= UNITS_TOTAL; i++) {
        historyBatch.push("data/bank/u" + i + ".js");
        need.push(i);
      }
    } else {
      hp.units.forEach((function(u) {
        historyBatch.push("data/bank/u" + u + ".js");
        need.push(u);
      }));
    }
    /* 记录跨几个单元时也一次性写出，别让 u2 等 u1 下完才发请求。 */
    wAll(historyBatch);
  } else if (listOnly) {
    var listBatch = [];
    for (i = 1; i <= UNITS_TOTAL; i++) listBatch.push("data/bank/c" + i + ".js");
    wAll(listBatch);
    try {
      window.__TD_CATALOG_FULL = true;
    } catch (eFlag3) {}
  } else if (examIntro) {} else if (all || unit < 1 || unit > UNITS_TOTAL) {
    var allBatch = [];
    for (i = 1; i <= UNITS_TOTAL; i++) {
      allBatch.push("data/bank/u" + i + ".js");
      need.push(i);
    }
    for (i = 1; i <= UNITS_TOTAL; i++) {
      allBatch.push("data/bank/t" + i + ".js");
      tneed.push(i);
    }
    for (i = 1; i <= UNITS_TOTAL; i++) {
      allBatch.push("data/bank/f" + i + ".js");
      fneed.push(i);
    }
    wAll(allBatch);
    try {
      window.__TD_CATALOG_FULL = true;
    } catch (eFlag4) {}
  } else {
    /* u/t/f 三片互不依赖，和其余单元的目录一起一次性写出；以前依次 w()
       会让 t/f 等 u 下载执行完才发请求，首题在弱网下被这三跳拖慢。 */
    var focusBatch = ["data/bank/u" + unit + ".js"];
    need.push(unit);
    if (mode !== "quiz" && !questionOnly) {
      for (i = 1; i <= UNITS_TOTAL; i++) if (i !== unit) focusBatch.push("data/bank/c" + i + ".js");
      try {
        window.__TD_CATALOG_FULL = true;
      } catch (eFlag5) {}
    }
    focusBatch.push("data/bank/t" + unit + ".js");
    focusBatch.push("data/bank/f" + unit + ".js");
    tneed.push(unit);
    fneed.push(unit);
    wAll(focusBatch);
  }
  if (jyNeed) {
    w("data/jiangyi.js");
    window.__TD_JY_NEED = true;
  }
  window.__TD_BANK_NEED = need;
  window.__TD_TEXT_NEED = tneed;
  window.__TD_FIG_NEED = fneed;
  window.__TD_BANK_HINT_RELOAD = bankHintReload;
  window.__TD_BANK_V = v;
  w("bank-fallback.js");
})();