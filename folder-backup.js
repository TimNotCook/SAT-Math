/* SAT-Math 本机答案 → 文件夹自动备份
   选一次目录（建议 iCloud Drive / Google Drive / OneDrive 的同步目录），
   之后每次作答变化都写一份 SAT-Math-答案备份.json。
   不依赖 Supabase、不占 localStorage 5MB 配额，断网也能落盘。 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__tdFolderBackupLoaded) return;
  window.__tdFolderBackupLoaded = true;

  var DB_NAME = 'tdsat_folder_db';
  var STORE = 'kv';
  var HANDLE_KEY = 'backupDir';
  var FILE_NAME = 'SAT-Math-答案备份.json';
  var EXCLUDE = { tdsat_auth_v1: 1 };
  var dbp = null;
  var dirHandle = null;
  var lastSig = '';
  var writing = false;
  var chip = null;
  var lastOkAt = 0;

  function openDb() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      try {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      } catch (e) { reject(e); }
    });
    return dbp;
  }
  function dbGet(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }
  function dbSet(key, val) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function collect() {
    var data = {};
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tdsat_') !== 0 || EXCLUDE[k] || k.indexOf('tdsat_snap_') === 0) continue;
        var v = localStorage.getItem(k);
        if (v == null) continue;
        if (v.length > 2000000) continue;
        try { data[k] = JSON.parse(v); } catch (e) { data[k] = v; }
        n++;
      }
    } catch (e) { }
    return { n: n, data: data };
  }
  function signature() {
    var sig = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('tdsat_') !== 0 || EXCLUDE[k] || k.indexOf('tdsat_snap_') === 0) continue;
        var v = localStorage.getItem(k) || '';
        sig.push(k + ':' + v.length);
      }
    } catch (e) { }
    sig.sort();
    return sig.join('|');
  }

  function setChip(text, tone) {
    if (!chip) return;
    chip.textContent = text;
    chip.style.background = tone === 'ok' ? 'rgba(22,101,52,.92)' : tone === 'warn' ? 'rgba(120,53,15,.92)' : 'rgba(30,41,59,.92)';
  }
  function ensureChip() {
    if (chip && chip.parentNode) return;
    chip = document.createElement('button');
    chip.id = 'tdFolderChip';
    chip.type = 'button';
    chip.title = '选一次文件夹，之后自动备份；建议选 iCloud Drive / Google Drive 同步目录';
    chip.style.cssText = 'position:fixed;right:10px;bottom:76px;z-index:9997;border:1px solid rgba(255,255,255,.4);border-radius:999px;background:rgba(30,41,59,.92);color:#fff;font:600 12px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;padding:8px 12px;box-shadow:0 4px 14px rgba(0,0,0,.22);cursor:pointer;max-width:72vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    chip.addEventListener('click', function (e) {
      if (e && e.shiftKey && dirHandle) { pickDir(); return; }
      if (!dirHandle) pickDir();
      else writeNow(true);
    });
    document.body.appendChild(chip);
    refreshChip();
  }
  function refreshChip() {
    if (!dirHandle) {
      setChip('自动备份到文件夹', '');
    } else if (lastOkAt) {
      var d = new Date(lastOkAt);
      setChip('已备份 ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ' · ' + dirHandle.name, 'ok');
    } else {
      setChip('备份目录：' + dirHandle.name, '');
    }
  }

  function supported() {
    return typeof window.showDirectoryPicker === 'function';
  }
  async function verify(handle) {
    if (!handle || !handle.queryPermission) return false;
    var p = await handle.queryPermission({ mode: 'readwrite' });
    return p === 'granted';
  }
  async function pickDir() {
    if (!supported()) {
      alert('当前浏览器不支持文件夹自动备份。请用 Chrome / Edge 打开本站；Safari 可先用“导出本机备份”。');
      return;
    }
    try {
      var h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'tdsat-backup' });
      if (!h) return;
      var p = await h.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { alert('没有拿到写入权限，备份未启用。'); return; }
      dirHandle = h;
      try { await dbSet(HANDLE_KEY, h); } catch (e) { }
      setChip('正在写入…', '');
      await writeNow(true);
      alert('已启用自动备份。之后每次答案变化都会写入：' + FILE_NAME);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn('选择备份文件夹失败', e);
      alert('选择文件夹失败：' + (e && e.message ? e.message : e));
    }
  }

  async function writeNow(force) {
    if (!dirHandle || writing) return false;
    var sig = signature();
    if (!force && sig === lastSig) return true;
    writing = true;
    try {
      if (!(await verify(dirHandle))) {
        refreshChip();
        return false;
      }
      var payload = collect();
      var body = {
        app: 'SAT-Math',
        exportedAt: new Date().toISOString(),
        note: '由 SAT-Math 自动备份；答案在本机生成，不经过云端账号。',
        keys: payload.n,
        data: payload.data
      };
      var fh = await dirHandle.getFileHandle(FILE_NAME, { create: true });
      var w = await fh.createWritable();
      await w.write(new Blob([JSON.stringify(body)], { type: 'application/json' }));
      await w.close();
      lastSig = sig;
      lastOkAt = Date.now();
      refreshChip();
      window.__tdFolderLastBackup = lastOkAt;
      return true;
    } catch (e) {
      console.warn('写备份文件失败', e);
      setChip('备份失败：' + (e && e.name ? e.name : '未知错误'), 'warn');
      return false;
    } finally {
      writing = false;
    }
  }

  function schedule(delay) {
    clearTimeout(schedule.t);
    schedule.t = setTimeout(function () { writeNow(false); }, delay || 2000);
  }
  function tick() {
    if (!dirHandle) return;
    if (signature() !== lastSig) schedule(2000);
  }

  async function init() {
    ensureChip();
    if (!supported()) {
      setChip('文件夹备份需 Chrome / Edge', 'warn');
      return;
    }
    try {
      var h = await dbGet(HANDLE_KEY);
      if (h) {
        dirHandle = h;
        refreshChip();
        if (await verify(h)) writeNow(true);
        else setChip('点此恢复备份目录：' + h.name, '');
      }
    } catch (e) { }
    setInterval(tick, 6000);
    window.addEventListener('online', function () { schedule(3000); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') schedule(1500);
    });
  }

  window.tdsatFolderBackup = {
    choose: pickDir,
    writeNow: function () { return writeNow(true); },
    state: function () { return { dir: dirHandle && dirHandle.name, lastOkAt: lastOkAt }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
