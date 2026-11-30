/* 草稿云端存储（WorkBuddy Cloud Storage）
   目标：草稿图默认存云端，换设备也能取回，AI 诊断读的也是云端那份；本机只保留
   一条元数据指针和「没登录/断网」时的待上传队列，上传成功立刻删掉本地图。
   路径固定 users/<uid>/satmath/drafts/<qid>__<ts>__<n>__<pts>__<bbox>__<src>.<ext>，
   手写图是 .jpg；打字草稿是 .json（存原始文本，AI 不再做 OCR）。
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
  var SDK_LOCAL = 'vendor/cloud/workbuddy-cloud-sdk.js';
  var SDK_CDN = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@0.1.4/lib/index.global.js';
  var SDK_SRI = 'sha384-6yxnkOdsYedUWX/Z+ulluqqMcfvl4EimVdKA7jFGD8P8a6yUWNPqK+du0PSKiGWJ';

  var cloud = null, sdkLoading = null, sessionPromise = null, sessionAt = 0, refreshing = null;
  var timers = {}, flushing = false;

  function readObj(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' ? v : {}; }
    catch (e) { return {}; }
  }
  function writeObj(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val || {})); return true; } catch (e) { return false; }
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
      '__' + (meta.source === 'upload' ? 'u' : (meta.source === 'typed' || meta.kind === 'text' ? 't' : 's')) +
      (meta.kind === 'text' || meta.source === 'typed' ? '.json' : '.jpg');
  }
  function parseName(name) {
    var raw = String(name || ''), ext = /\.json$/i.test(raw) ? 'json' : 'jpg';
    var base = raw.replace(/\.(jpg|json)$/i, '');
    var p = base.split('__');
    if (p.length < 6) return null;
    var qid = ''; try { qid = decodeURIComponent(p[0]); } catch (e) { qid = p[0]; }
    var b = String(p[4] || '').split('-').map(function (x) { return Number(x) || 0; });
    var src = p[5] === 'u' ? 'upload' : (p[5] === 't' || ext === 'json' ? 'typed' : 'snapshot');
    return { id: qid, ts: Number(p[1]) || 0, n: Number(p[2]) || 0, pts: Number(p[3]) || 0,
      bbox: b.length === 4 ? b : [0, 0, 0, 0], source: src, kind: src === 'typed' ? 'text' : 'image',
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
    var triedCdn = false;
    function inject(src, local) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      if (!local) { s.integrity = SDK_SRI; s.crossOrigin = 'anonymous'; }
      s.onload = function () {
        if (window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud) make();
        else if (local) inject(SDK_CDN, false);
        else finish(false);
      };
      s.onerror = function () {
        if (local && !triedCdn) { triedCdn = true; inject(SDK_CDN, false); }
        else finish(false);
      };
      document.head.appendChild(s);
    }
    inject(SDK_LOCAL, true);
    setTimeout(function () { if (!cloud && !settled) finish(false); }, 9000);
  }

  function sessionUser(s) {
    var d = s && (s.data || s);
    if (d && d.session) d = d.session;
    if (!d && s && s.session) d = s.session;
    var u = d && (d.user || d);
    return (u && (u.id || u.uid || u.userId || u.sub)) ? u : null;
  }
  function ensureSession() {
    /* token 过期后别拿旧 Promise 一直撞 401：5 分钟后重查一次会话 */
    if (sessionPromise && Date.now() - sessionAt < 300000) return sessionPromise;
    if (sessionPromise && Date.now() - sessionAt >= 300000) sessionPromise = null;
    sessionPromise = new Promise(function (resolve) {
      loadSdk(function (ok) {
        if (!ok) { resolve(null); return; }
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
  function downloadText(path) {
    return Promise.resolve(bucket().download(path)).then(function (r) {
      if (r && r.error) throw r.error;
      var blob = r && r.data;
      if (!blob) throw new Error('云端草稿不存在');
      if (typeof blob.text === 'function') return blob.text();
      return blob.arrayBuffer().then(function (buf) { return new TextDecoder().decode(buf); });
    });
  }
  function textBlob(text) { return new Blob([String(text || '')], { type: 'application/json' }); }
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
    return { id: x.id, ts: x.ts, n: x.n, pts: x.pts, bbox: x.bbox, source: x.source,
      kind: x.kind || (x.source === 'typed' ? 'text' : 'image'), cloud: !!x.path, path: x.path || '' };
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
  function putOutbox(qid, data, meta) {
    var ob = readOutbox();
    ob[qid] = { data: data, meta: meta };
    /* 未登录时本地只是待上传队列：留 20 题，别把 localStorage 撑爆 */
    var ids = Object.keys(ob).sort(function (a, b) {
      return Number(ob[a].meta && ob[a].meta.ts || 0) - Number(ob[b].meta && ob[b].meta.ts || 0);
    });
    while (ids.length > MAX_OUTBOX) delete ob[ids.shift()];
    return writeOutbox(ob);
  }
  function dropOutbox(qid) { var ob = readOutbox(); delete ob[qid]; writeOutbox(ob); }
  function clearLocalLegacy(qid) {
    try {
      localStorage.removeItem('tdsat_draft_v1_' + qid);
      var a = JSON.parse(localStorage.getItem('tdsat_draft_index_v1') || '[]');
      if (Array.isArray(a)) localStorage.setItem('tdsat_draft_index_v1', JSON.stringify(a.filter(function (x) { return x && x.id !== qid; })));
    } catch (e) { }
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
      var isText = meta.kind === 'text' || meta.source === 'typed';
      return Promise.resolve(bucket().upload(path, isText ? textBlob(item.data) : dataBlob(item.data),
        { upsert: true, contentType: isText ? 'application/json' : 'image/jpeg' })).then(function (r) {
        if (r && r.error) throw r.error;
        /* 上传期间可能又落了一笔更新的草稿：只删本次这一版，别把新图从队列里抹掉 */
        var cur = readOutbox()[qid];
        if (!cur || Number(cur.meta && cur.meta.ts || 0) <= Number(meta.ts || 0)) dropOutbox(qid);
        clearLocalLegacy(qid);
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
  function flush(only) {
    if (flushing) return Promise.resolve(false);
    var ob = readOutbox(), ids = only && only.length ? only : Object.keys(ob);
    if (!ids.length) return Promise.resolve(true);
    flushing = true;
    var chain = Promise.resolve(true);
    ids.forEach(function (qid) { chain = chain.then(function () { return uploadOne(qid).catch(function () { return null; }); }); });
    return chain.then(function () { flushing = false; return true; }, function () { flushing = false; return false; });
  }

  /* 对外 API：put/get/remove/list/sync/meta/status/signIn/flush */
  var API = {
    put: function (qid, data, meta, opts) {
      if (!qid || !data) return Promise.resolve(null);
      meta = meta || { id: qid, ts: Date.now(), n: 0, pts: 0, bbox: [0, 0, 0, 0] };
      meta.id = qid;
      if (!putOutbox(qid, data, meta)) {
        return Promise.resolve({ pending: true, error: new Error('本机草稿队列已满，登录云端后会自动同步'), meta: meta });
      }
      clearAiCache(qid);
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
      var local = ob && ob.data ? { data: ob.data, meta: ob.meta, kind: (ob.meta && ob.meta.kind) || 'image', pending: true } : null;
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
          var kind = x.kind || (meta && meta.kind) || (String(x.name || meta.path || '').slice(-5) === '.json' ? 'text' : 'image');
          var load = kind === 'text' ? downloadText : downloadData;
          return load(x.path).then(function (data) { return { data: data, meta: metaOf(meta), kind: kind, pending: false }; });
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
    putText: function (qid, text, meta, opts) {
      text = String(text == null ? '' : text).replace(/\r\n?/g, '\n').slice(0, 12000);
      if (!qid) return Promise.resolve(null);
      meta = Object.assign({}, meta || {}, { id: qid, kind: 'text', source: 'typed', bbox: [0, 0, 0, 0] });
      if (!meta.ts) meta.ts = Date.now();
      meta.n = meta.n || text.split('\n').filter(function (x) { return x.trim(); }).length;
      meta.pts = meta.pts || text.length;
      if (!putOutbox(qid, text, meta)) {
        return Promise.resolve({ pending: true, error: new Error('本机草稿队列已满，登录云端后会自动同步'), meta: meta });
      }
      clearAiCache(qid);
      if (opts && opts.force) {
        if (timers[qid]) { clearTimeout(timers[qid]); delete timers[qid]; }
        return uploadOne(qid).then(function (path) { return { pending: !path, path: path || '', meta: meta }; },
          function (e) { return { pending: true, error: e, meta: meta }; });
      }
      schedule(qid, false);
      return Promise.resolve({ pending: true, meta: meta });
    },
    remove: function (qid) {
      addDel(qid);
      dropOutbox(qid); dropIndex(qid); clearLocalLegacy(qid); clearAiCache(qid);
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
  function clearAiCache(qid) { try { localStorage.removeItem('tdsat_draft_ai_v1_' + qid); } catch (e) { } }

  window.TD_DRAFT_CLOUD = API;
})();
