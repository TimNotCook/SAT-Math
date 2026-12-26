/* TD SAT Math · BigStore（IndexedDB 大仓库 + localStorage 透明门面）
 *
 * 为什么要有它：localStorage 同源只有约 5MB，草稿 JPEG、笔迹、模考历史、
 * 同步基线一多就写不进去。IndexedDB 按磁盘配额算，通常是几百 MB 到几 GB，
 * 足够把这些大块数据搬走。
 *
 * 做法：页面加载时先把 IndexedDB 里的键读进内存，然后把 window.localStorage
 * 换成一个同接口的门面。业务代码继续 localStorage.getItem/setItem，完全不用
 * 改成异步；大键走内存 + IndexedDB，小键（语言、主题等）仍留在原生
 * localStorage，保证主题/i18n 一进页面就能读到。
 *
 * 应用脚本不能在数据读完之前跑，所以本文件同时负责「等仓库就绪后再按原顺序
 * 注入被 data-td-app 标记的脚本」。这样不需要把每个业务模块改成 Promise。
 */
(function (global) {
  'use strict';

  var DB_NAME = 'tdsat_big_v1';
  var STORE = 'kv';
  var META_KEY = '__meta__';
  var VERSION = 1;
  var real = null;
  try { real = global.localStorage; } catch (e) { real = null; }

  /* 默认所有 tdsat_ 数据键都进大仓库——不再靠人工列前缀，免得以后新增
     一个进度/日志键又悄悄回到 5MB。只有启动阶段就要读的小键留在原生
     localStorage（语言、主题、偏好、引导标记），避免主题/i18n 闪一下。 */
  var SMALL_EXACT = {
    'tdsat_lang': 1,
    'tdsat_theme': 1,
    'tdsat_fontsize': 1,
    'tdsat_prefs_v1': 1,
    'tdsat_rail_collapsed': 1,
    'tdsat_boot_retry_v1': 1,
    'tdsat_recovery_opened': 1,
    'tdsat_salv_hint_v1': 1,
    'tdsat_cloud_hint_at': 1,
    'tdsat_offline_interest': 1,
    /* 错题/记录页要在解析阶段就知道该拉哪几个单元的题库分片；
       主状态在 IndexedDB 里读不到，这份几十字节的单元索引必须同步落原生层。 */
    'tdsat_units_hint_v1': 1,
    '__tdsat_write_probe__': 1
  };
  /* 可再生的重物：草稿 JPEG、矢量草稿、笔迹。这些丢了只影响「草稿板」，
     不影响答案与进度；IDB 打不开时坚决不写回 5MB 原生层，
     否则一张手写草稿就能把答题记录挤到写不进去。 */
  var REGEN = /^tdsat_(draft_v1_|draft_vec_v1_|scratch_)/;
  function isRegenerable(k) { return REGEN.test(k || ''); }
  /* 单题钉子是「答完立刻刷新」的最后一道保险：必须同步落在原生
     localStorage，不能像大键一样等 IndexedDB 事务。旧版本把它也吞进
     大仓库，用户刷新时最后一笔仍在异步队列里，钉子等于没钉住。 */
  var PIN_PREFIX = 'tdpin_@@';
  function pinStamp(v) {
    var s = String(v == null ? '' : v), bar = s.lastIndexOf('|');
    return Number(s.slice(bar + 1)) || 0;
  }
  function isBig(k) {
    if (!k) return false;
    if (k.indexOf(PIN_PREFIX) === 0) return false;
    if (SMALL_EXACT[k]) return false;
    /* 不再按前缀挑：同源下任何历史键/第三方键，只要不是上面那几个启动即读的
       小键，一律进 IndexedDB。以前漏一个没列到的键，就会继续占 5MB 配额。 */
    return true;
  }

  /* 这几把键以前没进白名单，被搬进了 IndexedDB；启动时把旧值挪回原生层，
     否则升级后侧栏折叠态会像从没设置过。 */
  var PROMOTED = ['tdsat_rail_collapsed', 'tdsat_rail_collapsed_v1'];

  var mem = Object.create(null);       // 大键的内存副本（页面只读这里）
  var regenLoadedAll = false, regenLoadP = null, regenPrefixP = Object.create(null);
  var regenTouched = Object.create(null); // 本次会话里新写/删过的 REGEN 键，避免按需回填时拿旧值盖掉
  var readyResolve;
  var ready = new Promise(function (res) { readyResolve = res; });
  function finish(v) { bootDone = true; readyResolve(v); }
  var db = null;
  var enabled = false;
  var bootDone = false;
  var queues = Object.create(null);    // 每个键一条写队列，避免后写先落
  var pending = Object.create(null);   // 仓库就绪前的写，等 open 完再补
  var channel = null;

  function tx(mode, fn) {
    return new Promise(function (resolve, reject) {
      if (!db) { reject(new Error('IndexedDB 未打开')); return; }
      var t;
      try { t = db.transaction(STORE, mode); } catch (e) { reject(e); return; }
      var store = t.objectStore(STORE);
      var out;
      try { out = fn(store); } catch (e) { reject(e); return; }
      t.oncomplete = function () { resolve(out); };
      t.onerror = function () { reject(t.error || new Error('IndexedDB 事务失败')); };
      t.onabort = function () { reject(t.error || new Error('IndexedDB 事务中止')); };
    });
  }
  function putOne(k, v) {
    return tx('readwrite', function (s) { s.put({ k: k, v: v == null ? null : String(v) }); });
  }
  function deleteOne(k) {
    return tx('readwrite', function (s) { s.delete(k); });
  }
  /* 写盘失败的记账。配额满 / IDB 事务中止 / 无痕只读时，旧实现只打一行 warn，
     内存里还读得到，用户毫无察觉，一刷新就整份消失。这里把失败留成可查的状态
     并广播事件，界面能据此提示"这次没存上"，而不是让数据静默蒸发。 */
  var writeFail = 0, lastWriteError = '';
  /* 每个键最近一次成功/失败的时间：界面据此判断「刚才那笔到底落盘没有」，
     而不是只看全局失败计数（一次草稿失败不该让答案状态变红）。 */
  var failAt = Object.create(null), okAt = Object.create(null);
  function noteWriteFailure(k, e) {
    writeFail++;
    failAt[String(k)] = Date.now();
    lastWriteError = String((e && (e.name || e.message)) || e || 'write failed');
    try {
      global.TD_BIG.writeFailures = writeFail;
      global.TD_BIG.lastWriteError = lastWriteError;
    } catch (e1) { }
    try {
      global.dispatchEvent(new CustomEvent('td:storage-write-failed', {
        detail: { key: String(k), error: lastWriteError, count: writeFail, at: Date.now() }
      }));
    } catch (e2) { }
    try { console.warn('BigStore 写入失败（数据只在内存里，刷新即丢）', k, lastWriteError); } catch (e3) { }
  }

  function enqueue(k, v) {
    if (!enabled) {
      pending[k] = v;
      if (bootDone) {
        /* IDB 打不开（无痕/被禁用/设备没空间）。答案类照旧退回原生 localStorage，
           能写多少算多少；草稿/笔迹这类可再生数据只留内存，绝不占那 5MB。 */
        if (isRegenerable(k)) return Promise.resolve();
        try {
          if (v == null) real.removeItem(k); else real.setItem(k, v);
          okAt[k] = Date.now();
          delete pending[k];
        } catch (e) { noteWriteFailure(k, e); }
      }
      return Promise.resolve();
    }
    var prev = queues[k] || Promise.resolve();
    queues[k] = prev.then(function () {
      return (v == null ? deleteOne(k) : putOne(k, v)).then(function (r) {
        okAt[k] = Date.now();
        return r;
      });
    }).catch(function (e) {
      /* IDB 写失败（配额/被系统回收/事务中止）时，答案类能塞回原生就塞；
         草稿/笔迹不回退，宁可这块草稿不跨刷新，也不能挤掉答题记录。 */
      if (isRegenerable(k)) return;
      try {
        if (v == null) real.removeItem(k); else real.setItem(k, v);
      } catch (e2) {
        /* 原生也满了：这笔数据只活在内存里，必须让用户知道会丢。 */
        noteWriteFailure(k, e2);
      }
    });
    return queues[k];
  }

  function readAll() {
    return tx('readonly', function (s) {
      return new Promise(function (resolve, reject) {
        var req = s.openCursor(), rows = [];
        req.onsuccess = function () {
          var c = req.result;
          if (!c) { resolve(rows); return; }
          /* 草稿/笔迹大键不读 value：IDB 游标拿到 c.value 就会把这几十 KB~几 MB 的
             字符串整条从磁盘解码进 JS 内存，启动阶段只要不碰它，开页就跟没有一样快。
             真正要用时由 hydrateRegen() 单独取。 */
          if (!REGEN.test(String(c.key || ''))) rows.push({ k: c.key, v: c.value && c.value.v });
          c.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function writeMany(rows) {
    if (!rows.length) return Promise.resolve();
    return tx('readwrite', function (s) {
      rows.forEach(function (r) { s.put({ k: r.k, v: r.v == null ? null : String(r.v) }); });
    });
  }


  function open() {
    return new Promise(function (resolve) {
      /* 隐私模式下访问 window.indexedDB 本身就可能抛 SecurityError；
         Promise executor 里的异常会变成 rejection，调用方没 catch 就是全局未处理。 */
      var idb;
      try { idb = global.indexedDB; } catch (e) { }
      if (!idb) { resolve(false); return; }
      var req;
      try { req = idb.open(DB_NAME, VERSION); } catch (e) { resolve(false); return; }
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'k' });
      };
      req.onsuccess = function () { db = req.result; resolve(true); };
      req.onerror = function () { resolve(false); };
      req.onblocked = function () { resolve(false); };
      setTimeout(function () { if (!db) resolve(false); }, 2500);
    });
  }

  /* 把同一份数据在不同地方的两份副本合起来，优先保留信息更多的那份。
     迁移时只可能遇到「本地旧副本 + IDB 已有副本」，成绩按 date 合并，
     其它大键取更长的字符串（草稿/笔迹越全越长）。 */
  function mergeValue(k, a, b) {
    if (a == null) return b;
    if (b == null) return a;
    if (a === b) return a;
    if (k === 'tdsat_exam_suite_results_v1') {
      try {
        var aa = JSON.parse(a), bb = JSON.parse(b);
        if (Array.isArray(aa) && Array.isArray(bb)) {
          var seen = {}, out = [];
          aa.concat(bb).forEach(function (x) {
            var sig = (x && (x.date || x.ts)) ? 'd:' + (x.date || x.ts) : 'j:' + JSON.stringify(x);
            if (seen[sig]) return;
            seen[sig] = 1; out.push(x);
          });
          out.sort(function (x, y) { return (Number(x && x.date) || 0) - (Number(y && y.date) || 0); });
          if (out.length > 40) out = out.slice(out.length - 40);
          return JSON.stringify(out);
        }
      } catch (e) { }
    }
    /* 作答主状态不能按“谁字符串长”选：原生回退副本可能比 IDB 里的新状态短，
       但里面有几道刚做过的题。按 sections 做只增不减的合并，时间戳新的优先。 */
    if (k === 'tdsat_app_v1' || k === 'tdsat_progress_save_v1') {
      try {
        var sa = JSON.parse(a), sb = JSON.parse(b);
        if (sa && sb && typeof sa === 'object' && typeof sb === 'object') {
          var base = (Number(sb.ts || sb.savedAt || 0) >= Number(sa.ts || sa.savedAt || 0)) ? sb : sa;
          var other = base === sb ? sa : sb;
          base.sections = base.sections && typeof base.sections === 'object' ? base.sections : {};
          Object.keys(other.sections || {}).forEach(function (sid) {
            var os = other.sections[sid];
            if (!os || typeof os !== 'object') return;
            var bs = base.sections[sid];
            if (!bs || typeof bs !== 'object') { base.sections[sid] = os; return; }
            ['answers', 'marks', 'wrongLog'].forEach(function (field) {
              var oa = os[field], ba = bs[field];
              if (!oa || typeof oa !== 'object') return;
              if (!ba || typeof ba !== 'object') { bs[field] = oa; return; }
              Object.keys(oa).forEach(function (qid) {
                if (!(qid in ba)) { ba[qid] = oa[qid]; return; }
                if (field === 'answers') {
                  var ta = Number(oa[qid] && oa[qid].ts) || 0;
                  var tb = Number(ba[qid] && ba[qid].ts) || 0;
                  if (ta > tb) ba[qid] = oa[qid];
                } else if (field === 'wrongLog') {
                  var wa = Number(oa[qid] && (oa[qid].ts || oa[qid].date)) || 0;
                  var wb = Number(ba[qid] && (ba[qid].ts || ba[qid].date)) || 0;
                  if (wa > wb) ba[qid] = oa[qid];
                }
              });
            });
            if ((Number(os.cursor) || 0) > (Number(bs.cursor) || 0)) bs.cursor = os.cursor;
            if (os.submitted && !bs.submitted) { bs.submitted = true; if (os.submittedAt) bs.submittedAt = os.submittedAt; }
            else if (os.submittedAt && (!bs.submittedAt || Number(os.submittedAt) > Number(bs.submittedAt))) bs.submittedAt = os.submittedAt;
          });
          var stamps = [Number(sa.ts || sa.savedAt || 0), Number(sb.ts || sb.savedAt || 0)];
          base.ts = Math.max.apply(null, stamps) || base.ts;
          if (!base.savedAt) base.savedAt = base.ts;
          var lasts = [sa.last, sb.last].filter(function (x) { return x && typeof x === 'object'; });
          if (lasts.length) base.last = lasts.sort(function (x, y) { return (Number(y.ts) || 0) - (Number(x.ts) || 0); })[0];
          return JSON.stringify(base);
        }
      } catch (e) { }
    }
    return String(b).length >= String(a).length ? b : a;
  }

  /* IDB 起不来时，把原生层里历史留下的草稿/笔迹清掉：
     它们本来就是可再生的，留着只会把 5MB 挤满、让答案写不进去。 */
  function purgeRegenerable() {
    var n = 0, del = [];
    try {
      for (var i = 0; i < real.length; i++) {
        var k = real.key(i);
        if (k && isRegenerable(k)) del.push(k);
      }
      del.forEach(function (x) { try { real.removeItem(x); n++; } catch (e) { } });
    } catch (e) { }
    return n;
  }

  function boot() {
    return open().then(function (ok) {
      if (!ok) {
        enabled = false;
        global.TD_BIG.lastError = 'IndexedDB 打不开（隐私模式/配额受限）';
        try { global.TD_BIG.purgedChars = purgeRegenerable(); } catch (e0) { }
        finish(false); return false;
      }
      return readAll().then(function (rows) {
        var map = Object.create(null);
        rows.forEach(function (r) {
          if (r.k === META_KEY) return;
          /* 2026-12-23：草稿 JPEG / 矢量笔迹 / 草稿板笔画（REGEN）动辄几十 KB 到几 MB/条，
             以前每次开页都把全部行读进 JS 字符串驻留内存，iPad 上数据一多就卡到打不开。
             这里启动只跳过它们（仍安稳躺在 IndexedDB），哪个页面真要用草稿时再调
             TD_BIG.hydrateRegen() 按需装入。 */
          if (REGEN.test(String(r.k || ''))) return;
          map[r.k] = r.v;
        });
        var adds = [];
        /* 不管 META 在不在，都把原生里剩下的大键并回来。IDB 写失败时
           enqueue 会回退写原生；如果这里只看 META 就跳过，下一次启动会把
           这份刚救回来的作答当“旧副本”删掉，等于白存。 */
        try {
          for (var i = 0; i < real.length; i++) {
            var k = real.key(i);
            if (!k || !isBig(k)) continue;
            var v = real.getItem(k);
            if (v == null) continue;
            if (REGEN.test(String(k))) {
              /* 漏在原生层的旧草稿/笔迹：搬进 IDB 后从原生层删掉，但同样不驻留内存。 */
              adds.push({ k: k, v: v });
              continue;
            }
            map[k] = map[k] == null ? v : mergeValue(k, map[k], v);
            adds.push({ k: k, v: map[k] });
          }
        } catch (e) { }
        return writeMany(adds.concat([{ k: META_KEY, v: '1' }])).then(function () {
          enabled = true;
          Object.keys(pending).forEach(function (k) { map[k] = pending[k]; });
          pending = Object.create(null);
          /* 成功落进 IDB 后删掉原生副本；没迁移的键保持原样。 */
          try {
            var del = [];
            for (var j = 0; j < real.length; j++) {
              var kk = real.key(j);
              if (kk && isBig(kk)) del.push(kk);
            }
            del.forEach(function (x) { try { real.removeItem(x); } catch (e3) { } });
          } catch (e4) { }
          try {
            PROMOTED.forEach(function (k) {
              if (map[k] == null) return;
              try { if (real.getItem(k) == null) real.setItem(k, map[k]); } catch (e5) { }
              delete map[k];
            });
          } catch (e6) { }
          /* 旧版本把单题钉子当大键吞进了 IDB；把它们搬回原生层并删掉
             旧副本。搬不回去时保留内存副本，getItem 会按时间戳取较新的
             那份，不会让升级本身弄丢用户的最后一笔答案。 */
          try {
            Object.keys(map).forEach(function (k) {
              if (k.indexOf(PIN_PREFIX) !== 0) return;
              var v = map[k];
              if (v == null) { delete map[k]; return; }
              var old = null;
              try { old = real.getItem(k); } catch (e7) { old = null; }
              var nativeNewer = old != null && pinStamp(old) >= pinStamp(v);
              if (!nativeNewer) {
                try { real.setItem(k, v); old = v; } catch (e8) { }
              }
              if (old != null && pinStamp(old) >= pinStamp(v)) {
                delete map[k];
                try { deleteOne(k).catch(function () { }); } catch (e9) { }
              }
            });
          } catch (e10) { }
          mem = map;
          invalidateKeys();
          finish(true);
          /* 请求持久化：浏览器在磁盘紧张时不会优先清掉学习记录和草稿。 */
          try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { }); } catch (e5) { }
          return true;
        });
      });
    }).catch(function (e) {
      try { console.warn('BigStore 启动失败，回退 localStorage', e); } catch (e2) { }
      enabled = false;
      global.TD_BIG.lastError = String(e && e.message || e);
      try { global.TD_BIG.purgedChars = purgeRegenerable(); } catch (e0) { }
      finish(false);
      return false;
    });
  }

  /* ---------- localStorage 门面 ---------- */
  /* 缓存键列表。iPad 上作答多了以后原生层会有几百条单题钉子（tdpin_@@），
     旧 keys() 每次调用都重扫一遍原生 localStorage；而业务里的
     for (i=0; i<localStorage.length; i++) localStorage.key(i) 每次迭代都会
     触发一次 length + 一次 key()，等于每页启动都跑几百×几百次原生 key()，
     4x CPU 实测单页白卡 1~3 秒。键列表只在写入/删除/清空/跨页消息时失效。 */
  var keysMemo = null;
  function invalidateKeys() { keysMemo = null; }
  function keys() {
    if (keysMemo) return keysMemo;
    var out = [], seen = Object.create(null), i, k;
    if (real) {
      try {
        for (i = 0; i < real.length; i++) {
          k = real.key(i);
          if (k && !isBig(k)) { out.push(k); seen[k] = 1; }
        }
      } catch (e) { }
    }
    for (k in mem) {
      if (Object.prototype.hasOwnProperty.call(mem, k) && !seen[k]) out.push(k);
    }
    keysMemo = out;
    return out;
  }
  var shim = {
    getItem: function (k) {
      k = String(k);
      if (k.indexOf(PIN_PREFIX) === 0) {
        var nv = null, mv = Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
        try { nv = real ? real.getItem(k) : null; } catch (ePin) { nv = null; }
        if (nv == null) return mv;
        if (mv == null) return nv;
        return pinStamp(nv) >= pinStamp(mv) ? nv : mv;
      }
      if (isBig(k) && Object.prototype.hasOwnProperty.call(mem, k)) return mem[k];
      try { return real ? real.getItem(k) : null; } catch (e) { return null; }
    },
    setItem: function (k, v) {
      k = String(k); v = String(v); invalidateKeys();
      if (!isBig(k)) {
        try { if (real) real.setItem(k, v); } catch (e) { throw e; }
        if (k.indexOf(PIN_PREFIX) === 0) delete mem[k];
        return;
      }
      mem[k] = v;
      if (REGEN.test(k)) regenTouched[k] = 1;
      if (channel) try { channel.postMessage({ k: k, v: v }); } catch (e) { }
      enqueue(k, v);
    },
    removeItem: function (k) {
      k = String(k); invalidateKeys();
      if (!isBig(k)) {
        try { if (real) real.removeItem(k); } catch (e) { }
        if (k.indexOf(PIN_PREFIX) === 0) delete mem[k];
        return;
      }
      delete mem[k];
      if (REGEN.test(k)) regenTouched[k] = 1;
      if (channel) try { channel.postMessage({ k: k, v: null }); } catch (e) { }
      enqueue(k, null);
    },
    clear: function () {
      invalidateKeys();
      mem = Object.create(null);
      regenTouched = Object.create(null);
      regenLoadedAll = false;
      regenPrefixP = Object.create(null);
      try { if (real) real.clear(); } catch (e) { }
      Object.keys(pending).forEach(function (k) { delete pending[k]; });
      if (db) tx('readwrite', function (s) { s.clear(); }).catch(function () { });
    },
    key: function (i) { var ks = keys(); return i >= 0 && i < ks.length ? ks[i] : null; }
  };
  Object.defineProperty(shim, 'length', { get: function () { return keys().length; } });

  /* 门面方法必须是「不可枚举」的自有属性：Object.keys(localStorage) 只能吐出真实数据键，
     否则备份导出（recover.html）会把 getItem 等 5 个函数当成数据键一起打包。 */
  ['getItem', 'setItem', 'removeItem', 'clear', 'key'].forEach(function (k) {
    try {
      Object.defineProperty(shim, k, { value: shim[k], writable: true, configurable: true, enumerable: false });
    } catch (e) { }
  });

  /* 原生 Storage 的属性枚举是语言级的：Object.keys(localStorage) 能列出所有数据键。
     门面是个普通对象，直接换上去会让 keys() 只剩门面自己的方法（备份导出因此丢掉全部小键）。
     用 Proxy 把 ownKeys / 描述符转发到真实键上，语义对齐原生。 */
  /* 枚举只吐「真的在原生 localStorage 里的小键」：大键住在 IndexedDB，
     备份导出会单独打包，这里不能把内存副本再吐一遍，否则备份体积翻几倍。 */
  function nativeKeys() {
    var out = [], i, k;
    if (!real) return out;
    try {
      for (i = 0; i < real.length; i++) {
        k = real.key(i);
        if (k && !isBig(k)) out.push(k);
      }
    } catch (e) { }
    return out;
  }
  var facade = shim;
  try {
    facade = new Proxy(shim, {
      ownKeys: function () { var ks = nativeKeys(); return ks.indexOf('length') < 0 ? ks.concat(['length']) : ks; },
      getOwnPropertyDescriptor: function (t, k) {
        if (typeof k === 'string' && k !== 'length') {
          var v = real ? real.getItem(k) : null;
          if (v != null) return { value: v, writable: true, enumerable: true, configurable: true };
        }
        return Object.getOwnPropertyDescriptor(t, k);
      }
    });
  } catch (eProxy) { facade = shim; }

  function installShim() {
    var ok = false;
    try {
      Object.defineProperty(global, 'localStorage', { configurable: true, get: function () { return facade; } });
      ok = true;
    } catch (e) { ok = false; }
    if (!ok) {
      /* 个别浏览器不给改 window 属性：给 Storage.prototype 打补丁（只拦 localStorage），
         绝不往 Storage 实例上赋值——那等于真的写一条名叫 getItem 的存储键。 */
      try {
        var proto = global.Storage && global.Storage.prototype;
        if (proto) {
          ['getItem', 'setItem', 'removeItem', 'clear', 'key'].forEach(function (name) {
            var orig = proto[name];
            if (typeof orig !== 'function') return;
            proto[name] = function () {
              if (this === real) return shim[name].apply(null, arguments);
              return orig.apply(this, arguments);
            };
          });
        }
      } catch (e2) { }
    }
    /* 老版本曾经把 5 个函数写成同名存储键，清掉历史残留。 */
    try {
      ['getItem', 'setItem', 'removeItem', 'clear', 'key'].forEach(function (k) {
        var v = real.getItem(k);
        if (v != null && /^\s*function/.test(v)) real.removeItem(k);
      });
    } catch (eJunk) { }
  }

  /* ---------- 等仓库就绪，再按原顺序加载业务脚本 ---------- */
  function patchEventTarget(target) {
    if (!target || !target.addEventListener) return;
    var orig = target.addEventListener;
    target.addEventListener = function (type, fn, opts) {
      /* 数据装载可能晚于 DOMContentLoaded/load；业务脚本这时才注入，
         它注册的这两个启动回调必须补跑一次，否则页面永远停在骨架。 */
      if ((type === 'DOMContentLoaded' || type === 'load') &&
          document.readyState !== 'loading' && typeof fn === 'function') {
        setTimeout(function () {
          try { fn.call(target, new Event(type)); } catch (e) { setTimeout(function () { throw e; }, 0); }
        }, 0);
        return;
      }
      return orig.call(target, type, fn, opts);
    };
  }

  function injectApps() {
    /* 题库 questions.js 747KB，弱网下比业务脚本慢得多。以前注入只看 DOMContentLoaded /
       IndexedDB 就绪，题库没到就把 app-core 插进去：app-core 拿不到 window.TD_BANK，
       TD_APP 永远不赋值，drill.js 立刻判定「题目数据没加载成功」并自动重载 ——
       iPad 上表现就是打开题莫名卡一下、刷新一次才好。
       有题库脚本的页面，先等 TD_BANK 真的挂上再注入；最多等 40 秒，超时也放行，
       由页面自己的错误面板说明情况，不在这里无限等。 */
    var bankTag = document.querySelector('script[src*="data/questions.js"]');
    if (bankTag && typeof window.__tdBankErr === 'undefined') {
      /* 题库脚本明确报错（404/断网）时别干等 40 秒，交给页面错误面板。 */
      window.__tdBankErr = 0;
      bankTag.addEventListener('error', function () { window.__tdBankErr = 1; });
    }
    if (bankTag && !window.__tdBankErr && typeof window.TD_BANK === 'undefined') {
      window.__tdBankWait = (window.__tdBankWait || 0) + 1;
      if (window.__tdBankWait < 800) {
        setTimeout(injectApps, 50);
        return;
      }
      try { console.warn('题库 40 秒仍未就绪，业务脚本继续加载'); } catch (e) { }
    }
    /* 判分模块 grade-core.js 是普通 defer 脚本，业务脚本是这里动态插的。
       网络慢时两者会抢跑：app-core 先执行、window.TDGrade 还不存在，整页就会
       卡在「正在载入题库」并抛 reading 'gridEntry'。先等判分就绪再插业务脚本。 */
    var needGrade = !!document.querySelector('script[src*="grade-core"]');
    if (needGrade && typeof window.TDGrade === 'undefined') {
      window.__tdGradeWait = (window.__tdGradeWait || 0) + 1;
      if (window.__tdGradeWait < 80) {
        setTimeout(injectApps, 50);
        return;
      }
      /* 等了 4 秒还没判分：多半是那一次请求被 CDN 掐了。手动重下一次（带 cache-bust），
         最多两次；仍失败才放行，让 app-core 的兜底逻辑顶着，页面不至于白屏。 */
      var gtag = document.querySelector('script[src*="grade-core"]');
      var retried = window.__tdGradeReload || 0;
      if (gtag && !window.__tdGradeLoading && retried < 2) {
        window.__tdGradeReload = retried + 1;
        window.__tdGradeLoading = 1;
        var s2 = document.createElement('script');
        s2.src = String(gtag.getAttribute('src') || 'grade-core.js').split('?')[0] + '?retry=' + Date.now();
        s2.onload = s2.onerror = function () {
          window.__tdGradeLoading = 0;
          window.__tdGradeWait = 0;
          injectApps();
        };
        (document.head || document.documentElement).appendChild(s2);
        return;
      }
      try { console.error('grade-core.js 未就绪，业务脚本仍继续加载'); } catch (e) { }
    }
    /* data-td-lazy 的脚本（草稿板、图片导入这类「点了才用」的）不参加首波注入：
       页面不点它们就用不上，跟着题库一起在首屏下载纯属白费带宽。
       需要时由 TD_LOAD_APP 插进来（见 lazy-apps.js）。 */
    var tags = Array.prototype.slice.call(document.querySelectorAll('script[data-td-app]:not([data-td-lazy]):not([data-td-after])'));
    /* cloud-account.js 约 240KB，负责设置面板与账号，不是首屏主功能。
       以前把它强行排到最前，导致 drill.js / exam.js 都要等它下载执行完；
       设置齿轮是早了，答题入口反而晚。现在按页面原顺序加载，核心脚本先跑，
       设置入口随后挂出，用户先能答题。 */
    var left = tags.length;
    patchEventTarget(document);
    patchEventTarget(global);
    if (!left) {
      try { global.dispatchEvent(new Event('td:apps-ready')); } catch (e) { }
      loadAfter();
      return;
    }
    /* 业务脚本必须按原顺序执行，但不必一个一个等下载跑完：动态脚本设
       async=false 后浏览器会并行下载、按插入顺序执行。之前串行等 onload，
       十五个脚本在弱机/弱网下要十几秒才轮到 cloud-account.js，模考开场和
       设置入口就先「消失」了。现在一起插入，只等全部跑完再发 apps-ready。 */
    function done() {
      left--;
      if (left > 0) return;
      try { global.dispatchEvent(new Event('td:apps-ready')); } catch (e) { }
      loadAfter();
    }
    tags.forEach(function (tag) {
      var s = document.createElement('script');
      s.src = tag.getAttribute('src');
      s.async = false;
      if (tag.getAttribute('crossorigin')) s.crossOrigin = tag.getAttribute('crossorigin');
      if (tag.getAttribute('integrity')) s.integrity = tag.getAttribute('integrity');
      s.onload = done;
      /* 单个脚本失败只打一行 console，等于把用户丢进黑盒：
         面板只能盲等 60 秒然后说一句“登录暂时不可用”，既不知道是没下下来
         还是下下来但通道没起，也没有任何自救按钮。这里把失败事实登记到
         全局表并广播事件，任何模块都能立刻拿到“谁没加载、什么时候、当时在不在线”。 */
      s.onerror = function () {
        try { console.error('业务脚本加载失败：' + s.src); } catch (e) { }
        try {
          var name = String(s.src || '').split('/').pop().split('?')[0];
          var reg = (global.__TD_LOAD_FAIL = global.__TD_LOAD_FAIL || {});
          reg[name] = { src: String(s.src || ''), at: Date.now(), online: navigator.onLine !== false };
          global.dispatchEvent(new CustomEvent('td:script-failed', { detail: reg[name] }));
        } catch (e) { }
        done();
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  /* 低优先级业务脚本：账号/设置面板约 140KB，首屏一问用不到。
     等题库、判分、答题脚本都跑完，并且首题和 styles.css 都就绪后再拉；
     用户先看到题目，设置齿轮随后挂出，不和首屏抢带宽。
     失败只登记、不阻塞答题；账号面板里的「重新加载」仍可自救。 */
  var afterStarted = false;
  function loadAfter() {
    if (afterStarted) return;
    afterStarted = true;
    var tags = Array.prototype.slice.call(document.querySelectorAll('script[data-td-app][data-td-after]:not([data-td-done])'));
    if (!tags.length) return;
    var injected = false;
    function inject() {
      if (injected) return;
      injected = true;
      var todo = tags.filter(function (t) { return !t.getAttribute('data-td-done'); });
      if (!todo.length) { try { global.dispatchEvent(new Event('td:after-ready')); } catch (e) { } return; }
      var left = todo.length;
      function one() {
        left--;
        if (!left) { try { global.dispatchEvent(new Event('td:after-ready')); } catch (e) { } }
      }
      todo.forEach(function (tag) {
        var s = document.createElement('script');
        s.src = tag.getAttribute('src');
        s.async = true;
        if (tag.getAttribute('crossorigin')) s.crossOrigin = tag.getAttribute('crossorigin');
        if (tag.getAttribute('integrity')) s.integrity = tag.getAttribute('integrity');
        s.onload = one;
        s.onerror = function () {
          try {
            var name = String(s.src || '').split('/').pop().split('?')[0];
            var reg = (global.__TD_LOAD_FAIL = global.__TD_LOAD_FAIL || {});
            reg[name] = { src: String(s.src || ''), at: Date.now(), online: navigator.onLine !== false };
            global.dispatchEvent(new CustomEvent('td:script-failed', { detail: reg[name] }));
            console.warn('延迟业务脚本加载失败：' + name);
          } catch (e) { }
          one();
        };
        (document.head || document.documentElement).appendChild(s);
      });
    }
    /* 账号脚本要等两件事：首题真的画出来（练习页）和 styles.css 生效。
       样式表本身 370KB，弱网下它和账号脚本同时抢带宽，首题就会被拖到
       样式下载完；先把首题和样式让过去，再拉设置入口。 */
    var styleReady = global.__TD_STYLES_READY !== false;
    /* 只有带 sec/i 的练习页才会画题；列表主页虽然有 .drill-question 容器，
       但它一直 hidden，不能等一个永远不会来的首题事件。 */
    var wantsQuestion = /(?:^|[?&])(?:sec|i)=/.test(location.search);
    var firstReady = !(wantsQuestion && document.querySelector('.drill-question')) || !!global.__TD_FIRST_Q_FIRED;
    var armed = false;
    function arm() {
      if (armed || !styleReady || !firstReady) return;
      armed = true;
      var conn = navigator.connection || {};
      var stingy = conn.saveData === true || /(^|-)2g$/.test(String(conn.effectiveType || ''));
      /* 2026-12-23：首题刚画出来就拉 45KB 账号脚本（95ms 解析 + 构建整个设置面板）
         正好撞在用户点选项/下一题的时候。改成首题后至少等 9 秒，再挑浏览器空闲时
         加载；设置入口/登录 pill 点起来时会用 TD_LOAD_APP 立即按需加载并打开。 */
      if (stingy) {
        var onIntent = function () {
          try { ['pointerdown', 'keydown', 'focusin'].forEach(function (ev) { window.removeEventListener(ev, onIntent, true); }); } catch (e) { }
          inject();
        };
        try { ['pointerdown', 'keydown', 'focusin'].forEach(function (ev) { window.addEventListener(ev, onIntent, true); }); } catch (e) { }
        setTimeout(onIntent, 8000);
        return;
      }
      setTimeout(function () {
        if (typeof global.requestIdleCallback === 'function') global.requestIdleCallback(inject, { timeout: 6000 });
        else setTimeout(inject, 6000);
      }, 9000);
    }
    function maybe() { arm(); }
    if (!styleReady) {
      window.addEventListener('td:styles-ready', function () { styleReady = true; maybe(); }, { once: true });
    }
    if (!firstReady) {
      document.addEventListener('td:first-question', function () { firstReady = true; maybe(); }, { once: true });
      setTimeout(function () { firstReady = true; maybe(); }, 1800);
    }
    maybe();
  }

  /* 供账号面板自救：重新插入单个业务脚本（带时间戳绕开旧缓存），
     返回 Promise<boolean>。加载成功就从失败表里抹掉，失败则刷新记录。 */
  function reloadScript(name) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = String(name) + '?r=' + Date.now();
      s.async = false;
      s.onload = function () {
        try {
          if (global.__TD_LOAD_FAIL) delete global.__TD_LOAD_FAIL[String(name)];
        } catch (e) { }
        resolve(true);
      };
      s.onerror = function () {
        try {
          var reg = (global.__TD_LOAD_FAIL = global.__TD_LOAD_FAIL || {});
          reg[String(name)] = { src: s.src, at: Date.now(), online: navigator.onLine !== false };
        } catch (e) { }
        resolve(false);
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }
  try { global.tdReloadScript = reloadScript; } catch (e) { }

  /* 按需加载一个 data-td-lazy 的业务脚本。name 只写文件名（如 'scratch-pad.js'），
     src 里的 ?v= 和路径从页面标签原样取，版本令牌自动跟上。
     同一个脚本只下一次，重复点击复用同一个 Promise。 */
  var lazyCache = {};
  function loadApp(name) {
    if (lazyCache[name]) return lazyCache[name];
    var tag = null, all = document.querySelectorAll('script[data-td-app][data-td-lazy],script[data-td-app][data-td-after]');
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].getAttribute('src') || '').indexOf(name) >= 0) { tag = all[i]; break; }
    }
    if (!tag) return Promise.resolve(false);
    lazyCache[name] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = tag.getAttribute('src');
      s.async = true;
      s.onload = function () { try { tag.setAttribute('data-td-done', '1'); } catch (eD) { } resolve(true); };
      s.onerror = function () {
        delete lazyCache[name];
        try {
          var reg = (global.__TD_LOAD_FAIL = global.__TD_LOAD_FAIL || {});
          reg[name] = { src: s.src, at: Date.now(), online: navigator.onLine !== false };
          global.dispatchEvent(new CustomEvent('td:script-failed', { detail: reg[name] }));
        } catch (e) { }
        resolve(false);
      };
      (document.head || document.documentElement).appendChild(s);
    });
    return lazyCache[name];
  }
  try { global.TD_LOAD_APP = loadApp; } catch (e) { }

  /* 业务脚本原本是 <script type="text/plain" data-td-app>，浏览器预加载扫描器
     会完全忽略它们，必须等 IndexedDB 全量读出 + DOMContentLoaded 之后才开始下载。
     在 GitHub Pages 单请求 TTFB 300~1500ms 的网络里，这一下就平白多出整整一轮
     网络往返（实测冷启动第二波业务脚本在首题前干等 1.5~4 秒）。
     这里在 big-store 一执行就先把它们作为 preload 发出去下载，不执行、不改顺序；
     等仓库与 DOM 就绪后 injectApps 再按原顺序挂 script，直接命中已下载副本。 */
  function preloadApps() {
    try {
      var tags = document.querySelectorAll('script[data-td-app]:not([data-td-lazy]):not([data-td-after])[src]');
      if (!tags.length) return;
      var frag = document.createDocumentFragment(), added = 0;
      for (var i = 0; i < tags.length; i++) {
        var href = tags[i].getAttribute('src') || '';
        if (!href) continue;
        var full = '';
        try { full = new URL(href, location.href).href; } catch (eU) { continue; }
        if (!/^https?:/i.test(full)) continue;
        try { if (document.querySelector('link[rel="preload"][as="script"][href="' + href.replace(/"/g, '') + '"]')) continue; } catch (eQ) { }
        var l = document.createElement('link');
        l.rel = 'preload';
        l.as = 'script';
        l.href = href;
        frag.appendChild(l);
        added++;
      }
      if (added && (document.head || document.documentElement)) {
        (document.head || document.documentElement).appendChild(frag);
      }
    } catch (ePre) { }
  }

  function start() {
    installShim();
    preloadApps();
    try {
      if (global.BroadcastChannel) {
        channel = new BroadcastChannel('tdsat-bigstore');
        channel.onmessage = function (ev) {
          var d = ev && ev.data; if (!d || !d.k || !isBig(d.k)) return;
          if (d.v == null) delete mem[d.k]; else mem[d.k] = String(d.v);
          invalidateKeys();
          try {
            global.dispatchEvent(new StorageEvent('storage', {
              key: d.k, newValue: d.v == null ? null : String(d.v), storageArea: shim
            }));
          } catch (e) { }
        };
      }
    } catch (e) { channel = null; }
    try {
      global.addEventListener('storage', function (ev) {
        if (ev && (ev.storageArea === real || ev.key != null)) invalidateKeys();
      });
    } catch (eSt) { }
    ready.then(function () {
      var go = function () { injectApps(); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
      else go();
    });
  }

  /* 按需把草稿类大键（draft_v1 / draft_vec_v1 / scratch_*）从 IDB 读回内存副本。
     不传参数读全部；传前缀只读匹配的键。只补「内存里还没有、且本次会话没动过」的键，
     不会把刚删除/刚写的新草稿盖回旧值。 */
  function queryRegen(prefix) {
    return tx('readonly', function (st) {
      return new Promise(function (resolve, reject) {
        var out = [], req = st.openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) { resolve(out); return; }
          var k = String(c.key || '');
          if (REGEN.test(k) && (!prefix || k.indexOf(prefix) === 0) && !regenTouched[k]) {
            var rec = c.value;
            if (rec && rec.v != null) out.push({ k: k, v: rec.v });
          }
          c.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function hydrateRegen(prefix) {
    prefix = prefix ? String(prefix) : '';
    if (!enabled || !db) return Promise.resolve(false);
    if (!prefix && regenLoadedAll) return Promise.resolve(true);
    if (!prefix && regenLoadP) return regenLoadP;
    if (prefix && regenPrefixP[prefix]) return regenPrefixP[prefix];
    var run = queryRegen(prefix).then(function (rows) {
      var added = false;
      rows.forEach(function (r) {
        if (!Object.prototype.hasOwnProperty.call(mem, r.k)) { mem[r.k] = r.v; added = true; }
      });
      if (added) invalidateKeys();
      if (!prefix) regenLoadedAll = true;
      try { global.dispatchEvent(new CustomEvent('td:regen-ready', { detail: { prefix: prefix, count: rows.length } })); } catch (e) { }
      return true;
    }).catch(function () { return false; });
    if (!prefix) { regenLoadP = run.then(function (ok) { regenLoadP = null; return ok; }); return regenLoadP; }
    regenPrefixP[prefix] = run.then(function (ok) { delete regenPrefixP[prefix]; return ok; });
    return regenPrefixP[prefix];
  }
  /* 同步判断某个草稿键是否已经装进内存（供垫片 / 调试用）。 */
  function hasResident(k) { return Object.prototype.hasOwnProperty.call(mem, String(k || '')); }

  global.TD_BIG = {
    ready: ready,
    hydrateRegen: hydrateRegen,
    hasResident: hasResident,
    /* 写盘失败记账：0 表示到目前为止每次写入都真的落盘了。 */
    writeFailures: 0,
    lastWriteError: '',
    /* 某键当前是否处于「最近一次写入失败且之后没有成功过」。 */
    writeState: function (k) {
      k = String(k || '');
      return (failAt[k] || 0) > (okAt[k] || 0) ? 'fail' : 'ok';
    },
    isBig: isBig,
    enabled: function () { return enabled; },
    getItem: shim.getItem,
    setItem: shim.setItem,
    removeItem: shim.removeItem,
    flush: function () {
      return Promise.all(Object.keys(queues).map(function (k) { return queues[k]; }));
    },
    realUsage: function () {
      var total = 0;
      try {
        for (var i = 0; i < real.length; i++) {
          var k = real.key(i); if (!k) continue;
          /* IDB 写失败时大键会回退到原生；如果这里还跳过 isBig，配额已经
             爆了 storage-guard 却以为只用了几个小键，就不会清理。 */
          total += k.length + (real.getItem(k) || '').length;
        }
      } catch (e) { return -1; }
      return total;
    },
    stats: function () {
      var big = 0, n = 0;
      Object.keys(mem).forEach(function (k) { big += k.length + String(mem[k] == null ? '' : mem[k]).length; n++; });
      return { enabled: enabled, keys: n, bigChars: big, realChars: global.TD_BIG.realUsage() };
    },
    /* 浏览器给这个站点源的实际配额与占用（含 IndexedDB + CacheStorage），
       设置面板的存储水位用它展示；拿不到就回 null，面板只显示字符估算。 */
    estimate: function () {
      return new Promise(function (resolve) {
        try {
          var nav = global.navigator;
          if (!nav || !nav.storage || typeof nav.storage.estimate !== 'function') { resolve(null); return; }
          nav.storage.estimate().then(function (e) { resolve(e || null); }, function () { resolve(null); });
        } catch (e) { resolve(null); }
      });
    }
  };

  /* 03-012：iPad 切后台/锁屏时页面可能直接被系统回收，排队中的 IDB 事务
     来不及提交。页面生命周期里主动 flush 一次；flush 完成后记录时间与结果，
     下一次启动可以判断“上次隐藏时有没有落完”。这不是同步保证（浏览器不给
     pagehide 等待异步事务），但能把队列从“等下一次写”提前到“现在写”。 */
  function flushOnHide(reason) {
    try {
      var p = global.TD_BIG.flush();
      if (!p || typeof p.then !== 'function') return p;
      return p.then(function () {
        global.TD_BIG.lastFlushAt = Date.now();
        global.TD_BIG.lastFlushOk = true;
        global.TD_BIG.lastFlushReason = reason || '';
      }, function (e) {
        global.TD_BIG.lastFlushAt = Date.now();
        global.TD_BIG.lastFlushOk = false;
        global.TD_BIG.lastFlushError = String(e && e.message || e);
      });
    } catch (e) {
      try { global.TD_BIG.lastFlushError = String(e && e.message || e); } catch (e2) { }
    }
  }
  global.TD_BIG.flushOnHide = flushOnHide;
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('visibilitychange', function () {
      if (global.document.visibilityState === 'hidden') flushOnHide('visibilitychange');
    });
  }
  if (global.addEventListener) {
    global.addEventListener('pagehide', function () { flushOnHide('pagehide'); });
    global.addEventListener('beforeunload', function () { flushOnHide('beforeunload'); });
  }

  boot();
  start();
})(window);
