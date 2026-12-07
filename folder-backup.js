/* SAT-Math 本机答案 → 文件夹自动备份
   选一次目录（建议 iCloud Drive / Google Drive / OneDrive 的同步目录），
   之后每次作答变化都写一份按账号命名的 SAT-Math-答案备份@<账号>.json。
   不依赖 Supabase、不占 localStorage 5MB 配额，断网也能落盘。 */
(function () {
  'use strict';

  function L(zh, en) {
    try {
      if (window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en') return en;
      if (document.documentElement && document.documentElement.getAttribute('data-lang') === 'en') return en;
    } catch (e) { }
    return zh;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__tdFolderBackupLoaded) return;
  window.__tdFolderBackupLoaded = true;

  var DB_NAME = 'tdsat_folder_db';
  var STORE = 'kv';
  var HANDLE_KEY = 'tdBackupDir';
  /* 旧版把目录句柄存在一个全局键里，A 选过 iCloud 后，B 登录同一浏览器
     会直接继承 A 的目录，把 B 的备份写进 A 的文件、甚至覆盖掉 A 的那份。
     句柄按账号分开存；旧全局键只在“当前账号就是设备主人”时迁移一次。 */
  var LEGACY_HANDLE_KEY = 'backupDir';
  /* 同一个 iCloud/Drive 目录可能被两个账号各选一次；固定文件名会让后选的
     账号直接覆盖前一个账号的备份。文件名带账号标签，目录句柄又按账号分开，
     两层都隔离。旧版无标签文件只允许设备主人迁移读取一次。 */
  var LEGACY_FILE_NAME = 'SAT-Math-答案备份.json';
  /* 只排除凭据与内部状态：登录会话、匿名/游客凭据、云同步缓存、
     设备归属标记、意见箱待发队列、恢复标记、注册闸门和内部快照。
     这些键写进用户选的同步目录，等于把令牌、身份信息或未发出的反馈
     复制到 iCloud / Drive，而且会让备份文件带着一份重复的大 JSON。 */
  var EXCLUDE = {
    tdsat_auth_v1: 1,
    tdsat_ans_journal_v1: 1,
    tdsat_ans_shadow_v1: 1,
    tdsat_cloud_backup_v1: 1,
    tdsat_guest_owner_v1: 1,
    tdsat_owner_device_v1: 1,
    tdsat_recovery_v1: 1,
    /* 邮箱确权等待里存着用户的真实邮箱；备份文件会落进 iCloud/Drive，不能带走。 */
    tdsat_mail_wait_v1: 1,
    tdsat_boot_retry_v1: 1,
    tdsat_write_probe__: 1,
    tdsat_signup_guard_v1: 1,
    tdsat_signup_human_v1: 1,
    /* 设备归属标记、意见箱待发内容和登录提示状态同样不是答题数据；
       它们会带设备 ID 或未发出的反馈原文，不能复制进同步盘。 */
    tdsat_owner_stamped_v1: 1,
    tdsat_fb_queue_v1: 1,
    tdsat_auth_notice_v1: 1,
    /* 单元索引只是从作答重建的派生缓存，不是答案本身；写进同步盘既多一份
       可能带别人计数的副本，也会让导入后的提示与真实记录不一致。 */
    tdsat_units_hint_v1: 1
  };
  /* 自动备份文件会落进 iCloud / Drive，不能把登录会话、匿名凭据和云同步缓存
     一起写进去；以前只排除了 auth，匿名账号的邮箱/口令仍会被打包。
     恢复/回滚/坏档留底是内部历史副本，不是当前作答；写进同步盘会让备份
     随每次恢复翻倍，导入时还会被当成旧记录再合并一遍。 */
  var SKIP_RE = /^tdsat_(snap|anon|ans_cloud)|_(bad|recover_backup|pre_rollback)_/;
  /* 草稿/笔迹是设备上的临时手写层，云端另有一套同步；写进答案备份会让
     文件从几十 KB 涨到几 MB，也会把同设备上一个账号的草图画进下一个人的同步盘。 */
  var DRAFT_RE = /^tdsat_(draft_v1_|draft_vec_v1_|draft_index_v1|draft_vec_index_v1|scratch_)/;
  function skipKey(k){
    if(!k) return true;
    /* 单题钉子是作答本身（tdpin_@@题号），不是内部状态；主状态写失败时
       它是最后一笔答案的唯一副本，必须跟文件夹备份一起走。 */
    if(k.indexOf('tdpin_@@') === 0) return false;
    if (DRAFT_RE.test(k)) return true;
    if(k.indexOf('tdsat_') !== 0 || EXCLUDE[k]) return true;
    return SKIP_RE.test(k);
  }
  var dbp = null;
  var dirHandle = null;
  var lastSig = '';
  var writing = false;
  var chip = null;
  var lastOkAt = 0;
  var lastError = '';
  /* 写盘持续失败时不能每 6 秒重试一次：目录被移动、磁盘满、权限被收回
     都会让 tick 一直看到“答案变了”，旧实现会无限刷写和 console.warn。
     失败后按 30s / 60s / 2min … 最长 30min 退避；用户重新选目录或页面
     重新打开时仍会强制试一次。 */
  var retryAt = 0;
  var failStreak = 0;
  /* 已写入文件的“作答量”基线。页面重新打开、BigStore 还没把答案从 IndexedDB
     读回时，localStorage 里只剩主题/偏好，app 也会自动建一个空壳
     tdsat_app_v1；旧实现会把这个空壳写进备份，把上次的满分答案覆盖掉。
     这里先读一次文件里的作答量，当前作答量更少就绝不覆盖。 */
  var lastGoodCount = null;
  var lastGoodKeys = null;
  function answeredValue(v) {
    if (v == null) return false;
    if (typeof v === 'string') return v.trim() !== '';
    if (typeof v === 'object') return String(v.v == null ? '' : v.v).trim() !== '';
    return true;
  }
  function countState(raw) {
    try {
      var o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (o && typeof o === 'object' && !o.sections && String(o.v == null ? '' : o.v).trim() !== '') return 1;
      var secs = o && o.sections;
      if (!secs || typeof secs !== 'object') return 0;
      var n = 0;
      Object.keys(secs).forEach(function (sid) {
        var s = secs[sid];
        if (!s || !s.answers || typeof s.answers !== 'object') return;
        Object.keys(s.answers).forEach(function (qid) {
          if (answeredValue(s.answers[qid])) n++;
        });
      });
      return n;
    } catch (e) { return 0; }
  }
  function examScore(raw) {
    try {
      if (!raw) return 0;
      var o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(o)) return o.length;
      if (o && typeof o === 'object') return Object.keys(o).length ? 1 : 0;
    } catch (e) { }
    return 0;
  }
  /* 只看作答量，不看主题/偏好/草稿；模考结果单独算一份。 */
  function answerScore(keys) {
    if (!keys || typeof keys !== 'object') return 0;
    var n = Math.max(countState(keys.tdsat_app_v1), countState(keys.tdsat_progress_save_v1), countState(keys.tdsat_state_v1));
    if (!n) n = examScore(keys.tdsat_exam_suite_results_v1);
    return n;
  }
  /* 主状态写盘失败时，可能只剩单题钉子。它必须能把备份从“空壳”里救出来，
     但不能混进 answerScore 的覆盖量：钉子只有最后一题，拿它跟旧备份的
     整卷题量比大小，会让空壳误以为“够多”而盖掉旧答案。 */
  function pinCount(keys) {
    if (!keys || typeof keys !== 'object') return 0;
    var n = 0;
    Object.keys(keys).forEach(function (k) {
      if (k.indexOf('tdpin_@@') !== 0) return;
      var v = keys[k];
      if (typeof v !== 'string') return;
      /* 新钉子带账号归属：#O<owner>#<答案>|<ts>。墓碑也可能是
         #O<owner>#DEL#|<ts>，不能按“开头是不是 #DEL#”漏判。 */
      var body = v;
      if (body.indexOf('#O') === 0) {
        var e = body.indexOf('#', 2);
        if (e >= 2) body = body.slice(e + 1);
      }
      if (body.indexOf('#DEL#') !== 0) n++;
    });
    return n;
  }
  /* 自动备份文件会同步到 iCloud/Drive，也可能被同一台设备的下一个账号
     继续写。collect() 原来直接打包整份 localStorage，A 退出、B 登录后
     A 的答案会跟着 B 的备份文件走。这里用与 TD_OWNER.mine 相同的归属口径
     只保留当前账号的记录；容器对象本身没有 o，不能整块删。 */
  function ownerIdentity(x) {
    var s = String(x == null ? '' : x).trim();
    return (s && s !== 'guest') ? s : '';
  }
  function ownerProfile() {
    try {
      var p = JSON.parse(localStorage.getItem('tdprofile_v1') || 'null');
      return ownerIdentity(p && p.owner);
    } catch (e) { return ''; }
  }
  function ownerDevice() {
    try { return ownerIdentity(localStorage.getItem('tdsat_owner_device_v1')); } catch (e) { return ''; }
  }
  function ownerMine(x) {
    if (!x || typeof x !== 'object') return true;
    var raw = x.o == null ? x.owner : x.o;
    var o = ownerIdentity(raw);
    var me = ownerProfile();
    if (o) return o === me;
    var d = ownerDevice();
    if (d) return d === me;
    return true;
  }
  function ownedRaw(k, raw) {
    var me = ownerProfile();
    if (k.indexOf('tdpin_@@') === 0) {
      var pm = /^#O([^#]*)#/.exec(String(raw || ''));
      if (pm && ownerIdentity(pm[1]) && ownerIdentity(pm[1]) !== me) return undefined;
      return raw;
    }
    var sm = /@o([^@]+)$/.exec(k);
    if (k.indexOf('tdsat_exam_suite_session_v1') === 0 && sm && ownerIdentity(sm[1]) !== me) return undefined;
    function walk(v) {
      if (Array.isArray(v)) {
        var arr = [];
        for (var i = 0; i < v.length; i++) {
          var one = walk(v[i]);
          if (one !== undefined) arr.push(one);
        }
        return arr;
      }
      if (v && typeof v === 'object') {
        var hasOwner = Object.prototype.hasOwnProperty.call(v, 'o') || Object.prototype.hasOwnProperty.call(v, 'owner');
        if (hasOwner && !ownerMine(v)) return undefined;
        var out = {};
        Object.keys(v).forEach(function (key) {
          var one = walk(v[key]);
          if (one !== undefined) out[key] = one;
        });
        return out;
      }
      return v;
    }
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return raw; }
    var filtered = walk(parsed);
    if (filtered === undefined) return undefined;
    try { return JSON.stringify(filtered); } catch (e) { return raw; }
  }
  function ownedKeys(keys) {
    if (!keys || typeof keys !== 'object') return keys;
    var out = {};
    Object.keys(keys).forEach(function (k) {
      var v = ownedRaw(k, keys[k]);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  async function readFileKeys(handle, name) {
    try {
      var fh = await handle.getFileHandle(name);
      var file = await fh.getFile();
      if (!file || !file.size) return null;
      var obj = JSON.parse(await file.text());
      var keys = obj && (obj.keys || obj.data);
      return keys && typeof keys === 'object' && !Array.isArray(keys) ? keys : null;
    } catch (e) { return null; }
  }
  async function readBackupKeys(handle) {
    var keys = await readFileKeys(handle, fileName());
    if (keys) return keys;
    /* 旧文件没有账号标签。只让「当前账号=设备主人」读取，避免 B 在同一个
       目录里把 A 的旧文件当成自己的备份。读到后写新文件，旧文件原样保留。 */
    if (accountTag() === tagOf(ownerDevice() || 'guest')) return readFileKeys(handle, LEGACY_FILE_NAME);
    return null;
  }
  async function ensureGoodCount() {
    if (lastGoodCount !== null) return;
    lastGoodKeys = ownedKeys(await readBackupKeys(dirHandle));
    lastGoodCount = answerScore(lastGoodKeys || {});
  }
  function missingOldKeys(oldKeys, curKeys) {
    if (!oldKeys || !curKeys) return false;
    return Object.keys(oldKeys).some(function (k) {
      return !skipKey(k) && typeof oldKeys[k] === 'string' && !Object.prototype.hasOwnProperty.call(curKeys, k);
    });
  }
  /* 当前状态比旧备份少时（新设备、或清空后只答了几题），不能直接覆盖：
     把旧备份里当前没有的答案补进来，当前答过的题以当前值为准。
     这样既不丢旧备份，也能把新设备的新作答写进去。 */
  function mergeState(curRaw, oldRaw) {
    try {
      var cur = typeof curRaw === 'string' ? JSON.parse(curRaw) : curRaw;
      var old = typeof oldRaw === 'string' ? JSON.parse(oldRaw) : oldRaw;
      if (!cur || !cur.sections || !old || !old.sections) return curRaw;
      Object.keys(old.sections).forEach(function (sid) {
        var os = old.sections[sid], cs = cur.sections[sid];
        if (!os || !os.answers || typeof os.answers !== 'object') return;
        if (!cs || typeof cs !== 'object') { cur.sections[sid] = os; return; }
        if (!cs.answers || typeof cs.answers !== 'object') cs.answers = {};
        Object.keys(os.answers).forEach(function (qid) {
          if (!answeredValue(cs.answers[qid])) cs.answers[qid] = os.answers[qid];
        });
      });
      return JSON.stringify(cur);
    } catch (e) { return curRaw; }
  }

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
  function dbDel(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      });
    }).catch(function () { return false; });
  }

  function collect() {
    /* 和“导出本机备份”保持同一种 keys 结构：值是原始 localStorage 字符串。
       以前这里写的是 { keys: 数字, data: {解析后的 JSON} }，站内“导入本机备份”
       只认 { keys: {键: 字符串} }，于是自动备份出来的文件根本导不回去。 */
    var keys = {};
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (skipKey(k)) continue;
        var v = localStorage.getItem(k);
        if (v == null) continue;
        v = ownedRaw(k, v);
        if (v === undefined) continue;
        /* 不再按 2MB 静默丢弃：localStorage 本身最多 5MB 左右，
           一个大键被跳过会让用户以为备份完整。 */
        keys[k] = v;
        n++;
      }
    } catch (e) { }
    return { n: n, keys: keys };
  }
  function signature() {
    var sig = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (skipKey(k)) continue;
        var v = localStorage.getItem(k) || '';
        /* 不能只比较长度：把答案 3 改成 4、把 A 改成 B，长度一样，
           旧的 tick 就永远不写盘。小值直接比内容，大值用双哈希 + 长度，
           既保证改动能被发现，又不把整份答案复制进每次 6 秒的签名。 */
        sig.push(k + ':' + fingerprint(v));
      }
    } catch (e) { }
    sig.sort();
    return sig.join('|');
  }
  function fingerprint(v) {
    if (v.length <= 16384) return v;
    var h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (var i = 0; i < v.length; i++) {
      var c = v.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ c, 2246822519);
    }
    return v.length + '#' + (h1 >>> 0).toString(36) + '#' + (h2 >>> 0).toString(36);
  }

  var flashTimer = null;
  /* 平时完全不出现在页面上：只有备份真的失败、或已授权的目录失效时才浮一条，
     4 秒自动消失，点一下立刻关掉。成功状态不打扰人。 */
  /* 业务浮层打开时不要再造一条 toast：设置行里会显示错误，其它浮层
     也应该保持只有一层。这里按真实可见状态判断，不能只靠一次广播，
     因为写入失败可能发生在浮层已经打开之后。 */
  function layerOpen() {
    try {
      return !!document.querySelector(
        '.td-acct-layer[data-open="1"], #fbPanel[data-open="1"],' +
        '#imgImportPanel:not([hidden]), #bbModalLayer:not([hidden]),' +
        '#bbCalcPanel:not([hidden]), #tdScratchLayer.show, #mwMask,' +
        /* 题号盘也是全屏浮层；旧清单漏了它，备份失败 chip 会压在题号盘上。 */
        '#questionNav:not([hidden]), .drill-nav-layer:not([hidden]),' +
        /* 考试页的临时 toast 已经在屏幕上时，不再叠第二颗。 */
        '#toast.show'
      );
    } catch (e) { return false; }
  }
  function flash(text, tone, ms) {
    if (layerOpen()) return;
    if (!chip || !chip.parentNode) buildChip();
    if (!chip) return;
    chip.textContent = text;
    chip.style.background = tone === 'ok' ? 'rgba(22,101,52,.92)' : tone === 'warn' ? 'rgba(120,53,15,.92)' : 'rgba(30,41,59,.92)';
    chip.style.display = 'block';
    chip.classList.add('is-on');
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(hideChip, ms || 4000);
  }
  function hideChip() {
    if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
    if (chip) { chip.style.display = 'none'; chip.classList.remove('is-on'); }
  }
  function buildChip() {
    if (chip && chip.parentNode) return true;
    if (typeof document.body === 'undefined' || !document.body) return false;
    chip = document.createElement('button');
    chip.id = 'tdFolderChip';
    chip.type = 'button';
    chip.title = L('点一下关掉', 'Dismiss');
    chip.setAttribute('aria-live', 'polite');
    chip.style.cssText = 'position:fixed;right:10px;bottom:16px;z-index:var(--z-toast,80);border:1px solid rgba(255,255,255,.4);border-radius:999px;background:rgba(120,53,15,.92);color:#fff;font:600 12px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;padding:7px 12px;box-shadow:0 4px 14px rgba(0,0,0,.22);cursor:pointer;max-width:72vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    chip.addEventListener('click', hideChip);
    document.body.appendChild(chip);
    return true;
  }

  function supported() {
    return typeof window.showDirectoryPicker === 'function';
  }
  async function verify(handle) {
    if (!handle || !handle.queryPermission) return false;
    var p = await handle.queryPermission({ mode: 'readwrite' });
    return p === 'granted';
  }
  function tagOf(x) {
    return String(x == null ? '' : x).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'guest';
  }
  function accountTag() { return tagOf(ownerProfile() || 'guest'); }
  function handleKey() { return HANDLE_KEY + '@' + accountTag(); }
  function fileName() { return 'SAT-Math-答案备份@' + accountTag() + '.json'; }
  async function takeLegacyHandle() {
    try {
      var h = await dbGet(LEGACY_HANDLE_KEY);
      if (!h) return null;
      var me = ownerProfile();
      var dev = ownerDevice();
      if (!me || me !== dev) return null;
      await dbSet(handleKey(), h);
      await dbDel(LEGACY_HANDLE_KEY);
      return h;
    } catch (e) { return null; }
  }
  async function pickDir() {
    if (!supported()) {
      lastError = L('当前浏览器不支持文件夹自动备份。请用 Chrome / Edge 打开本站；Safari 可先用“导出本机备份”。', 'This browser does not support automatic folder backup. Open the site in Chrome or Edge; on Safari, use “Export local backup” first.');
      flash(lastError, 'warn', 9000);
      return;
    }
    try {
      var h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'tdsat-backup' });
      if (!h) return;
      var p = await h.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { lastError = L('没有拿到写入权限，备份未启用。', 'Write permission was not granted; backup is off.'); flash(lastError, 'warn', 7000); return; }
      lastError = '';
      dirHandle = h;
      lastGoodCount = null;
      lastGoodKeys = null;
      flash(L('正在写入备份…', 'Writing backup…'), '', 2500);
      var wrote = await writeNow(true);
      if (!wrote) {
        /* 没写成功就不算启用：别把坏目录留在 IndexedDB 里，
           否则下次打开页面又会自动重试同一个失败目录。 */
        dirHandle = null;
        await dbDel(handleKey());
        flash(lastError || L('备份没有写成功，请重试。', 'Backup could not be written; please try again.'), 'warn', 9000);
        return;
      }
      try { await dbSet(handleKey(), h); } catch (e) { }
      flash(L('已启用自动备份。之后每次答案变化都会写入：', 'Automatic backup is on. Every answer change will be written to: ') + fileName(), 'ok', 7000);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn('选择备份文件夹失败', e);
      lastError = L('选择文件夹失败：', 'Could not choose a folder: ') + (e && e.message ? e.message : e);
      flash(lastError, 'warn', 9000);
    }
  }

  async function writeNow(force) {
    if (!dirHandle || writing) return false;
    if (!force && retryAt && Date.now() < retryAt) return false;
    var sig = signature();
    if (!force && sig === lastSig) return true;
    writing = true;
    try {
      if (!(await verify(dirHandle))) {
        lastError = L('备份目录需要重新授权：', 'Backup folder needs permission again: ') + (dirHandle.name || '');
        failStreak++;
        retryAt = Date.now() + Math.min(30000 * Math.pow(2, failStreak - 1), 30 * 60 * 1000);
        flash(lastError, 'warn', 6000);
        return false;
      }
      var payload = collect();
      /* 空备份绝不能覆盖已有文件：用户清空浏览器数据、或页面刚启动尚未
         读到作答时，旧实现会写一份 {keys:{}} 把最后一根救命稻草盖掉。
         没有作答就不写盘，等下一次有答案变化再写。 */
      if (!payload.n) {
        lastSig = sig;
        lastError = '';
        hideChip();
        return true;
      }
      await ensureGoodCount();
      var curCount = answerScore(payload.keys);
      var pinN = pinCount(payload.keys);
      /* 空壳 app（有 sections 但 0 题）同样不算作答；已经写过的备份里有更多
         作答时先合并旧答案，而不是用空壳覆盖。 */
      if (curCount < lastGoodCount || missingOldKeys(lastGoodKeys, payload.keys)) {
        var oldKeys = lastGoodKeys || ownedKeys(await readBackupKeys(dirHandle));
        if (oldKeys) {
          /* 旧备份里的模考记录/旧格式存档等键，当前没加载到也不能丢。 */
          Object.keys(oldKeys).forEach(function (k) {
            if (skipKey(k) || typeof oldKeys[k] !== 'string' || Object.prototype.hasOwnProperty.call(payload.keys, k)) return;
            payload.keys[k] = oldKeys[k];
          });
          if (oldKeys.tdsat_app_v1) payload.keys.tdsat_app_v1 = mergeState(payload.keys.tdsat_app_v1, oldKeys.tdsat_app_v1);
          if (oldKeys.tdsat_progress_save_v1) payload.keys.tdsat_progress_save_v1 = mergeState(payload.keys.tdsat_progress_save_v1, oldKeys.tdsat_progress_save_v1);
          curCount = answerScore(payload.keys);
        }
      }
      /* 有钉子就允许写：它是主状态失败时的唯一副本。但如果旧备份的整卷
         作答量仍比当前多，合并失败时必须放弃，不能让少量钉子盖掉旧整卷。 */
      if (curCount < lastGoodCount || (!curCount && !pinN)) {
        lastSig = sig;
        lastError = '';
        hideChip();
        return true;
      }
      var body = {
        app: 'SAT-Math',
        exportedAt: new Date().toISOString(),
        note: '由 SAT-Math 自动备份；可在设置 → 练习 → 高级里用“导入本机备份”恢复。答案在本机生成，不经过云端账号。',
        keys: payload.keys
      };
      var fh = await dirHandle.getFileHandle(fileName(), { create: true });
      var w = await fh.createWritable();
      await w.write(new Blob([JSON.stringify(body)], { type: 'application/json' }));
      await w.close();
      lastSig = sig;
      lastOkAt = Date.now();
      lastError = '';
      if (typeof curCount === 'number' && curCount > lastGoodCount) lastGoodCount = curCount;
      lastGoodKeys = payload.keys;
      retryAt = 0;
      failStreak = 0;
      hideChip();
      return true;
    } catch (e) {
      console.warn('写备份文件失败', e);
      lastError = L('备份失败：', 'Backup failed: ') + (e && e.name ? e.name : L('未知错误', 'unknown error'));
      failStreak++;
      retryAt = Date.now() + Math.min(30000 * Math.pow(2, failStreak - 1), 30 * 60 * 1000);
      flash(lastError, 'warn');
      return false;
    } finally {
      writing = false;
    }
  }

  function schedule(delay) {
    clearTimeout(schedule.t);
    var wait = delay || 2000;
    if (retryAt && Date.now() < retryAt) wait = Math.max(wait, retryAt - Date.now());
    schedule.t = setTimeout(function () { writeNow(false); }, wait);
  }
  function tick() {
    if (!dirHandle) return;
    if (Date.now() < retryAt) return;
    if (signature() !== lastSig) schedule(2000);
  }

  async function init() {
    if (!supported()) return;

    try {
      var h = await dbGet(handleKey());
      if (!h) h = await takeLegacyHandle();
      if (h) {
        dirHandle = h;
        lastGoodCount = null;
        lastGoodKeys = null;
        if (await verify(h)) { await ensureGoodCount(); writeNow(true); }
        else {
          lastError = L('备份目录需要重新授权：', 'Backup folder needs permission again: ') + h.name;
          flash(lastError, 'warn', 6000);
        }
      }
    } catch (e) { }
    var boundOwner = ownerProfile();
    /* 登录/切号不一定重载页面；在重载前的窗口里立刻停掉上一账号的目录，
       避免 B 的答案被写进 A 的文件夹。 */
    window.addEventListener('td:auth-changed', function () {
      if (ownerProfile() === boundOwner) return;
      boundOwner = ownerProfile();
      dirHandle = null;
      lastSig = '';
      lastGoodCount = null;
      lastGoodKeys = null;
      lastError = '';
      hideChip();
    });
    setInterval(tick, 6000);
    /* 任何业务浮层打开时，先把备份错误 chip 收掉，避免 toast 压到设置/意见箱上。 */
    window.addEventListener('td:one-layer', hideChip);
    function retrySoon(delay) {
      /* 用户回到页面/网络恢复时给一次立即重试机会；失败会重新进入退避，
         不会因为一次 focus 又变回每 6 秒刷。 */
      retryAt = 0;
      schedule(delay);
    }
    window.addEventListener('online', function () { retrySoon(3000); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') retrySoon(1500);
      /* 用户答完题马上切走/锁屏时，2 秒 debounce 可能还没落盘；
         隐藏前强制写一次，避免关标签页丢掉最后一题。 */
      else if (document.visibilityState === 'hidden' && dirHandle) writeNow(true);
    });
    window.addEventListener('pagehide', function () { if (dirHandle) writeNow(true); });
  }

  async function disable() {
    dirHandle = null;
    lastSig = '';
    lastGoodCount = null;
    lastGoodKeys = null;
    lastOkAt = 0;
    lastError = '';
    retryAt = 0;
    failStreak = 0;
    await dbDel(handleKey());
    hideChip();
    flash(L('已关闭文件夹自动备份。', 'Folder auto-backup is off.'), '', 5000);
  }

  window.tdsatFolderBackup = {
    choose: pickDir,
    disable: disable,
    writeNow: function () { return writeNow(true); },
    state: function () { return { dir: dirHandle && dirHandle.name, lastOkAt: lastOkAt, lastError: lastError, supported: supported() }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
