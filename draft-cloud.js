/* 草稿云端存储（WorkBuddy Cloud Storage）
   2026-12-24 起草稿改为「本机为主」：做题页快照、错题页补传照片都存本机 IndexedDB，
   不再要求登录 WorkBuddy、也不再自动上传。本模块保留旧版云端草稿的读取（已登录
   WorkBuddy 的会话能取回以前的云端副本）与兜底上传能力，供历史数据和清理旧副本用。
   路径固定 users/<uid>/satmath/drafts/<qid>__<ts>__<n>__<pts>__<bbox>__<src>.jpg，
   一个用户一个目录，不写公共桶，也不依赖 Supabase 表结构。 */
(function () {
  'use strict';

  var CFG = window.TD_CLOUD_CONFIG || {};
  var PREFIX = 'satmath/drafts/';
  var IDX_KEY = 'tdsat_draft_cloud_idx_v1';
  var OUT_KEY = 'tdsat_draft_outbox_v1';
  var DEL_KEY = 'tdsat_draft_del_v1';
  var MAX_DRAFTS = 40;
  var MAX_OUTBOX = 20;
  var MAX_OUTBOX_BYTES = 6 * 1024 * 1024;   // 队列总字节水位，不是只看条数
  var MAX_ITEM_BYTES = 2.5 * 1024 * 1024;    // 单张 base64 草稿硬上限
  var SDK_LOCAL = window.TD_SDK_LOCAL;

  var cloud = null, sdkLoading = null, sessionPromise = null, sessionAt = 0, refreshing = null;
  var timers = {}, flushing = false, retryTimer = null, retryDelay = 30000;

  /* 本机索引/待上传队列/待删除队列也必须按账号隔离：A 的待上传队列
     不能被 B 登录后接着传，B 也不能看到 A 的草稿指针。 */
  function dkey(key) {
    try { return window.TD_OWNER && TD_OWNER.draftKey ? TD_OWNER.draftKey(key) : key; }
    catch (e) { return key; }
  }
  function readObj(key) {
    try { var v = JSON.parse(localStorage.getItem(dkey(key)) || '{}'); return v && typeof v === 'object' ? v : {}; }
    catch (e) { return {}; }
  }
  function writeObj(key, val) {
    try { localStorage.setItem(dkey(key), JSON.stringify(val || {})); return true; } catch (e) { return false; }
  }
  function readIndex() { var x = readObj(IDX_KEY); return x && x.entries && typeof x.entries === 'object' ? x.entries : x; }
  function writeIndex(v) { return writeObj(IDX_KEY, { v: 1, entries: v || {} }); }
  function readOutbox() { var x = readObj(OUT_KEY); return x && x.entries && typeof x.entries === 'object' ? x.entries : x; }
  function writeOutbox(v) { return writeObj(OUT_KEY, { v: 1, entries: v || {} }); }
  function readDel() { var x = readObj(DEL_KEY); return x && x.entries && typeof x.entries === 'object' ? x.entries : x; }
  function writeDel(v) { return writeObj(DEL_KEY, { v: 1, entries: v || {} }); }
  function addDel(qid) { var d = readDel(); d[qid] = Date.now(); writeDel(d); }
  function clearDel(qid) { var d = readDel(); delete d[qid]; writeDel(d); }
  function qidName(qid) { return encodeURIComponent(String(qid || '')); }
  function safeFile(qid, meta) {
    var b = (meta && meta.bbox) || [0, 0, 0, 0];
    return qidName(qid) + '__' + Number(meta.ts || Date.now()) + '__' + Number(meta.n || 0) +
      '__' + Number(meta.pts || 0) + '__' + b.map(function (x) { return Math.max(0, Math.min(100, Number(x) || 0)); }).join('-') +
      '__' + (meta.source === 'upload' ? 'u' : 's') + '.jpg';
  }
  function parseName(name) {
    var base = String(name || '').replace(/\.jpg$/, '');
    var p = base.split('__');
    if (p.length < 6) return null;
    var qid = ''; try { qid = decodeURIComponent(p[0]); } catch (e) { qid = p[0]; }
    var b = String(p[4] || '').split('-').map(function (x) { return Number(x) || 0; });
    return { id: qid, ts: Number(p[1]) || 0, n: Number(p[2]) || 0, pts: Number(p[3]) || 0,
      bbox: b.length === 4 ? b : [0, 0, 0, 0], source: p[5] === 'u' ? 'upload' : 'snapshot',
      name: String(name) };
  }
  function sortDesc(a, b) { return (b.ts || 0) - (a.ts || 0); }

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
  /* 同 answer-cloud：会话 Promise 必须随登出/切号立刻失效（审计 04-003）。 */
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
  function ensureSession() {
    /* token 过期后别拿旧 Promise 一直撞 401：5 分钟后重查一次会话 */
    if (sessionPromise && Date.now() - sessionAt < 300000) return sessionPromise;
    if (sessionPromise && Date.now() - sessionAt >= 300000) sessionPromise = null;
    sessionPromise = new Promise(function (resolve) {
      loadSdk(function (ok) {
        if (!ok) { resolve(null); return; }
      watchAuth();
        Promise.resolve(cloud.auth.getSession()).then(function (r) {
          var u = sessionUser(r);
          if (u) { resolve(u); return; }
          /* 个别 SDK 的 getSession 只给会话令牌、不带 user：再问一次 getUser */
          if (r && r.data && cloud.auth.getUser) {
            Promise.resolve(cloud.auth.getUser()).then(function (r0) {
              var u0 = sessionUser(r0);
              if (u0) { resolve(u0); return; }
              resolve(null);
            }).catch(function () { resolve(null); });
            return;
          }
          /* 错题页有 image-import 时由它消费 OAuth 回调，别两个脚本抢同一个 code */
          if (window.TD_IMG_IMPORT || !cloud.auth.handleWorkBuddyCallback) { resolve(null); return; }
          var q = null; try { q = new URLSearchParams(location.search); } catch (e) { }
          if (!(q && q.get('code') && q.get('state'))) { resolve(null); return; }
          Promise.resolve(cloud.auth.handleWorkBuddyCallback()).then(function (r2) {
            var u2 = sessionUser(r2);
            if (u2) {
              try {
                var u = new URL(location.href); ['code', 'state', 'provider', 'provider_id', 'error', 'error_description', 'session_state'].forEach(function (k) { u.searchParams.delete(k); });
                history.replaceState(null, '', u.pathname + u.search + u.hash);
              } catch (e) { }
            }
            resolve(u2 || null);
          }).catch(function () { resolve(null); });
        }).catch(function () { resolve(null); });
      });
    }).then(function (u) {
      if (!u) sessionPromise = null;   /* 未登录不缓存，登录后能立刻重试 */
      else sessionAt = Date.now();
      return u;
    });
    return sessionPromise;
  }

  function bucket() { return cloud.storage.from('runtime'); }
  function storagePath(uid, name) { return cloud.storage.userPath(uid, PREFIX + name); }
  function folderPath(uid) { return cloud.storage.userPath(uid, PREFIX.replace(/\/$/, '')); }

  function listCloud(uid) {
    return Promise.resolve(bucket().list(folderPath(uid))).then(function (r) {
      if (r && r.error) throw r.error;
      var arr = r && r.data; if (!Array.isArray(arr)) return [];
      return arr.map(function (x) { return parseName(x && x.name); }).filter(Boolean).sort(sortDesc)
        .map(function (x) { x.path = storagePath(uid, x.name); return x; });
    });
  }
  function downloadData(path) {
    return Promise.resolve(bucket().download(path)).then(function (r) {
      if (r && r.error) throw r.error;
      var blob = r && r.data;
      if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('云端草稿不是图片');
      return blob.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf), s = '';
        for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + btoa(s);
      });
    });
  }
  function dataBlob(data) {
    var s = String(data || ''), m = /^data:([^;,]+)?(?:;base64)?,/.exec(s);
    var mime = (m && m[1]) || 'image/jpeg';
    var b64 = s.indexOf(',') >= 0 ? s.slice(s.indexOf(',') + 1) : '';
    var bin = atob(b64), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function metaOf(x) {
    if (!x) return null;
    return { id: x.id, ts: x.ts, n: x.n, pts: x.pts, bbox: x.bbox, source: x.source, cloud: !!x.path, path: x.path || '' };
  }
  function localMeta(qid) {
    var o = readOutbox()[qid] || readIndex()[qid];
    return o && o.meta ? o.meta : (o || null);
  }
  function cachedMeta(qid) { return metaOf(localMeta(qid)); }

  function putIndex(qid, path, meta) {
    var ix = readIndex();
    ix[qid] = { path: path, meta: meta };
    writeIndex(ix);
  }
  function dropIndex(qid) { var ix = readIndex(); delete ix[qid]; writeIndex(ix); }
  function byteLen(v) { return String(v == null ? '' : v).length; }
  function outboxBytes(ob) {
    var n = 0;
    Object.keys(ob).forEach(function (k) { n += byteLen(k) + byteLen(ob[k] && ob[k].data) + byteLen(JSON.stringify(ob[k] && ob[k].meta || {})); });
    return n;
  }
  function putOutbox(qid, data, meta) {
    /* 03-006：队列成本是字节不是条数。单张超过硬上限直接拒存（本机矢量副本
       还在，仍能本地回放），总水位超了从最老条目开始淘汰并广播。 */
    if (byteLen(data) > MAX_ITEM_BYTES) {
      try { window.dispatchEvent(new CustomEvent('td-draft-too-large', { detail: { qid: qid, bytes: byteLen(data) } })); } catch (e) { }
      return false;
    }
    var ob = readOutbox();
    ob[qid] = { data: data, meta: meta };
    var ids = Object.keys(ob).sort(function (a, b) {
      return Number(ob[a].meta && ob[a].meta.ts || 0) - Number(ob[b].meta && ob[b].meta.ts || 0);
    });
    var evicted = 0, droppedNew = false;
    /* 04-008：已经上传失败过的条目优先保留，先挤掉还没尝试过的新条目；
       如果整队都是失败条目，就拒绝这张新草稿并明确告知，而不是静默丢旧的。 */
    while (ids.length > MAX_OUTBOX || (Object.keys(ob).length > 1 && outboxBytes(ob) > MAX_OUTBOX_BYTES)) {
      var victim = ids.slice().sort(function (a, b) {
        var fa = Number(ob[a].meta && ob[a].meta.fails || 0);
        var fb = Number(ob[b].meta && ob[b].meta.fails || 0);
        if (fa !== fb) return fa - fb;   // 0 次失败的最先淘汰
        return Number(ob[a].meta && ob[a].meta.ts || 0) - Number(ob[b].meta && ob[b].meta.ts || 0);
      })[0];
      if (!victim) break;
      if (victim === qid) { delete ob[qid]; droppedNew = true; break; }
      delete ob[victim]; ids = ids.filter(function (x) { return x !== victim; }); evicted++;
    }
    var ok = writeOutbox(ob);
    if (evicted) {
      try { window.dispatchEvent(new CustomEvent('td-draft-evicted', { detail: { count: evicted, at: Date.now() } })); } catch (e) { }
    }
    if (droppedNew) {
      try { window.dispatchEvent(new CustomEvent('td-draft-full', { detail: { qid: qid, at: Date.now() } })); } catch (e) { }
      return false;
    }
    return ok;
  }
  function dropOutbox(qid) { var ob = readOutbox(); delete ob[qid]; writeOutbox(ob); }
  /* 一题在本机可能留好几份副本：JPEG 本体、矢量笔画、
     草稿板按题存的 tdsat_scratch_<页>_<题>。JPEG 一旦进了云端，这些副本
     就只是白占那 5MB 配额 —— 云端有原图，本机留指针（index）就够。 */
  function localCopyKeys(qid) {
    var out = [dkey('tdsat_draft_v1_' + qid), dkey('tdsat_draft_vec_v1_' + qid)];
    var sfx = '';
    try { sfx = window.TD_OWNER && TD_OWNER.scopeSuffix ? TD_OWNER.scopeSuffix() : ''; } catch (e0) { }
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf('tdsat_scratch_') !== 0) continue;
        if (sfx && k.slice(-sfx.length) !== sfx) continue;
        var base = sfx ? k.slice(0, -sfx.length) : k;
        if (base.slice(-(qid.length + 1)) === '_' + qid) out.push(k);
      }
    } catch (e) { }
    return out;
  }
  function clearLocalLegacy(qid) {
    try {
      localCopyKeys(qid).forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { } });
      var a = JSON.parse(localStorage.getItem(dkey('tdsat_draft_index_v1')) || '[]');
      if (Array.isArray(a)) localStorage.setItem(dkey('tdsat_draft_index_v1'), JSON.stringify(a.filter(function (x) { return x && x.id !== qid; })));
    } catch (e) { }
  }
  /* 一次性把「已经在云端」的题的本地副本全清掉：不删云端、不删答题记录。
     没登录就直接返回 needLogin，别让用户以为清了其实没清。 */
  function dropLocalCopies() {
    return ensureSession().then(function (u) {
      if (!u) return { needLogin: true, cleared: 0, freed: 0 };
      var ix = readIndex(), ids = Object.keys(ix), cleared = 0, freed = 0;
      ids.forEach(function (id) {
        if (!(ix[id] && ix[id].path)) return;
        localCopyKeys(id).forEach(function (k) {
          try {
            var v = localStorage.getItem(k);
            if (v == null) return;
            freed += v.length; localStorage.removeItem(k); cleared++;
          } catch (e) { }
        });
      });
      return { needLogin: false, drafts: ids.length, cleared: cleared, freed: freed };
    }).catch(function () { return { needLogin: true, cleared: 0, freed: 0 }; });
  }

  function uploadOne(qid) {
    var ob = readOutbox(), item = ob[qid];
    if (!item || !item.data) return Promise.resolve(null);
    var uid = null;
    return ensureSession().then(function (u) {
      if (!u) { var e = new Error('登录后才能把草稿存到云端'); e.error = { code: 'cloud_login_required' }; throw e; }
      uid = u.id || u.uid || u.userId || u.sub;
      var meta = item.meta || { id: qid, ts: Date.now(), n: 0, pts: 0, bbox: [0, 0, 0, 0] };
      var name = safeFile(qid, meta), path = storagePath(uid, name);
      var mime = /^data:image\/png/i.test(String(item.data)) ? 'image/png' : 'image/jpeg';
      return Promise.resolve(bucket().upload(path, dataBlob(item.data), { upsert: true, contentType: mime })).then(function (r) {
        if (r && r.error) throw r.error;
        /* 上传期间可能又落了一笔更新的草稿：只删本次这一版，别把新图从队列里抹掉 */
        var cur = readOutbox()[qid];
        if (!cur || Number(cur.meta && cur.meta.ts || 0) <= Number(meta.ts || 0)) dropOutbox(qid);
        /* 2026-12-24：本机草稿是主副本（不登录也能看），上云只是副本，不再删本机图。 */
        putIndex(qid, path, meta);
        return path;
      });
    }).then(function (path) {
      if (path) {
        trimCloud(uid);
        try { window.dispatchEvent(new CustomEvent('td-draft-cloud', { detail: { qid: qid } })); } catch (e) { }
      }
      return path;
    });
  }
  function trimCloud(uid) {
    if (!uid) return;
    listCloud(uid).then(function (list) {
      var seen = {}, newest = [];
      list.forEach(function (x) {
        if (!seen[x.id]) { seen[x.id] = true; newest.push(x); }
      });
      var old = list.filter(function (x) { return newest.indexOf(x) < 0; });
      /* 每个题目只留最新一张；题目数超过上限再从最老的整题删 */
      var keep = {}, n = 0;
      newest.forEach(function (x) { if (n++ < MAX_DRAFTS) keep[x.id] = true; });
      old = old.concat(newest.filter(function (x) { return !keep[x.id]; }));
      if (old.length) Promise.resolve(bucket().remove(old.map(function (x) { return x.path; }))).catch(function () { });
    }).catch(function () { });
  }
  function schedule(qid, force) {
    if (timers[qid]) { clearTimeout(timers[qid]); delete timers[qid]; }
    var run = function () { delete timers[qid]; flush([qid]); };
    if (force) run();
    else timers[qid] = setTimeout(run, 1200);
  }
  function noteFail(qid, err) {
    var ob = readOutbox();
    if (!ob[qid]) return;
    ob[qid].meta = ob[qid].meta || {};
    ob[qid].meta.fails = Number(ob[qid].meta.fails || 0) + 1;
    ob[qid].meta.lastError = String(err && err.message || err || '').slice(0, 120);
    ob[qid].meta.lastFailAt = Date.now();
    writeOutbox(ob);
  }
  function armRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      ensureSession().then(function (u) {
        if (!u) return;              /* 未登录不空转；登录成功后会走 sync */
        if (Object.keys(readOutbox()).length) return flush();
        retryDelay = 30000;
      }).catch(function () { });
    }, retryDelay);
    /* 连续失败的退避：30s → 60s → 120s，最高 10 分钟，避免弱网时打满。 */
    retryDelay = Math.min(600000, retryDelay * 2);
  }
  function flush(only) {
    if (flushing) return Promise.resolve(false);
    var ob = readOutbox(), ids = only && only.length ? only : Object.keys(ob);
    if (!ids.length) return Promise.resolve(true);
    flushing = true;
    var failed = 0;
    var chain = Promise.resolve(true);
    ids.forEach(function (qid) {
      chain = chain.then(function () {
        return uploadOne(qid).then(function (path) {
          if (!path) { failed++; noteFail(qid, 'empty'); }
        }, function (e) { failed++; noteFail(qid, e); });
      });
    });
    return chain.then(function () {
      flushing = false;
      if (failed || Object.keys(readOutbox()).length > ids.length) armRetry();
      if (!failed) retryDelay = 30000;
      return !failed;
    }, function () { flushing = false; armRetry(); return false; });
  }

  /* 对外 API：put/get/remove/list/sync/meta/status/signIn/flush */
  var API = {
    session: { ensureSession: ensureSession, reset: resetSession },
    put: function (qid, data, meta, opts) {
      if (!qid || !data) return Promise.resolve(null);
      meta = meta || { id: qid, ts: Date.now(), n: 0, pts: 0, bbox: [0, 0, 0, 0] };
      meta.id = qid;
      if (!putOutbox(qid, data, meta) || !readOutbox()[qid]) {
        return Promise.resolve({ pending: true, error: new Error('这张草稿过大或本机队列已满；本机矢量笔迹仍保留'), meta: meta });
      }
      if (opts && opts.force) {
        if (timers[qid]) { clearTimeout(timers[qid]); delete timers[qid]; }
        return uploadOne(qid).then(function (path) {
          return { pending: !path, path: path || '', meta: meta };
        }, function (e) { return { pending: true, error: e, meta: meta }; });
      }
      schedule(qid, false);
      return Promise.resolve({ pending: true, meta: meta });
    },
    get: function (qid, opts) {
      var ob = readOutbox()[qid], ix = readIndex()[qid];
      var local = ob && ob.data ? { data: ob.data, meta: ob.meta, pending: true } : null;
      if (local && (!ix || Number(ob.meta && ob.meta.ts || 0) >= Number(ix.meta && ix.meta.ts || 0))) {
        /* 本地队列比云端指针新：先把这份显示出来，同时后台继续补传 */
        schedule(qid, true);
        return Promise.resolve(local);
      }
      return ensureSession().then(function (u) {
        if (!u) {
          /* 本机还留着上次登录时的云端指针：提示登录，不要误报「没存草稿」 */
          return (ix && ix.meta) ? { data: '', meta: metaOf(ix.meta), pending: false, login: true } : local;
        }
        var uid = u.id || u.uid || u.userId || u.sub;
        function hit(x) {
          var meta = x.meta || x;
          if (!meta.ts && x.ts) meta = x;
          if (x.path && meta && meta.path !== x.path) meta = Object.assign({}, meta, { path: x.path });
          return downloadData(x.path).then(function (data) { return { data: data, meta: metaOf(meta), pending: false }; });
        }
        if (ix && ix.path) {
          return hit({ id: qid, path: ix.path, meta: ix.meta }).catch(function () {
            return refresh(uid).then(function (map) { return map[qid] ? hit(map[qid]) : local; });
          });
        }
        return refresh(uid).then(function (map) { return map[qid] ? hit(map[qid]) : local; });
      }).catch(function (e) {
        if (ix && ix.meta) return { data: '', meta: metaOf(ix.meta), pending: false, error: e };
        return local;
      });
    },
    list: function () {
      return ensureSession().then(function (u) {
        if (!u) return Object.keys(readOutbox()).map(function (id) { return { id: id, meta: readOutbox()[id].meta, pending: true }; });
        var uid = u.id || u.uid || u.userId || u.sub;
        return refresh(uid).then(function (map) { return Object.keys(map).map(function (id) { return map[id]; }); });
      });
    },
    remove: function (qid) {
      addDel(qid);
      dropOutbox(qid); dropIndex(qid); clearLocalLegacy(qid);
      return ensureSession().then(function (u) {
        if (!u) return true;   /* 先隐藏；下次登录 refresh 会补删云端对象 */
        var uid = u.id || u.uid || u.userId || u.sub;
        return listCloud(uid).then(function (list) {
          var hit = list.filter(function (x) { return x.id === qid; }).map(function (x) { return x.path; });
          return hit.length ? bucket().remove(hit) : null;
        }).then(function (r) {
          if (!(r && r.error)) clearDel(qid);
          return true;
        });
      }).then(function () { try { window.dispatchEvent(new CustomEvent('td-draft-cloud', { detail: { qid: qid } })); } catch (e) { } return true; })
        .catch(function () { return false; });
    },
    sync: function () {
      return ensureSession().then(function (u) {
        if (!u) return false;
        var uid = u.id || u.uid || u.userId || u.sub;
        return refresh(uid).then(function () { return flush(); }).then(function () { return true; });
      }).catch(function () { return false; });
    },
    meta: cachedMeta,
    /* 同步查询：这道题在本机待传队列里还有图吗 / 在云端有旧副本吗。
       错题页先用它决定要不要去问云端，没登录 WorkBuddy 时完全不发请求、不弹登录。 */
    pending: function (qid) { var o = readOutbox()[qid]; return !!(o && o.data); },
    cloudCopy: function (qid) { var ix = readIndex(); return !!(ix && ix[qid] && ix[qid].path); },
    /* 把旧版留在待传队列里的图取出来（取完即从队列删除），交给本机草稿库收编。 */
    takeOutbox: function (qid) {
      var ob = readOutbox(), o = ob[qid];
      if (!o) return null;
      delete ob[qid]; writeOutbox(ob);
      return o.data ? { data: o.data, meta: o.meta || null } : null;
    },
    dropOutbox: dropOutbox,
    status: function () { return { pending: Object.keys(readOutbox()).length, signedIn: !!sessionPromise }; },
    signIn: function () {
      loadSdk(function (ok) {
        if (!ok || !cloud.auth || !cloud.auth.signInWithOAuth) return;
        Promise.resolve(cloud.auth.signInWithOAuth({ provider: 'workbuddy', redirectTo: location.origin + location.pathname })).then(function (r) {
          var url = r && r.data && r.data.url;
          if (url) location.assign(url);
        }).catch(function () { });
      });
    },
    flush: function () { return flush(); },
    dropLocalCopies: dropLocalCopies,
    _prefix: PREFIX, _test: { parseName: parseName, safeFile: safeFile }
  };
  function refresh(uid) {
    if (refreshing) return refreshing;
    refreshing = listCloud(uid).then(function (list) {
      var ix = readIndex(), map = {}, dels = readDel(), doomed = [], kept = [];
      /* 已删但当时没登录：过期的云端对象绝不能再出现在错题卡上，重新联网后补删 */
      list.forEach(function (x) {
        if (dels[x.id]) { doomed.push(x.path); return; }
        kept.push(x);
        if (!map[x.id]) {
          map[x.id] = x;
          ix[x.id] = { path: x.path, meta: x };   /* 同一题多版本时只认最新，别被后面的旧文件覆盖 */
        }
      });
      Object.keys(ix).forEach(function (qid) {
        if (!kept.some(function (x) { return x.id === qid; })) delete ix[qid];
      });
      writeIndex(ix);
      Object.keys(map).forEach(function (id) { map[id] = metaOf(map[id]); });
      if (doomed.length) {
        Promise.resolve(bucket().remove(doomed)).then(function (r) {
          if (!(r && r.error)) Object.keys(dels).forEach(clearDel);
        }).catch(function () { });
      }
      return map;
    }).then(function (m) { refreshing = null; return m; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  window.TD_DRAFT_CLOUD = API;
})();
