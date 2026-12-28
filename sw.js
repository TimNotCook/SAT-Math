/* TD SAT Math · Service Worker（离线版）
   目标：把整站变成可离线使用的 PWA。
   - install：预缓存核心页面 + 首屏必需脚本/题库；整包在「设置 → 离线」里补全。
   - 导航：network-first，250ms 内没网/太慢就回本机缓存；明确离线直接回缓存，未缓存页给离线导航页。
   - 同源静态资源：stale-while-revalidate；?v= 只用于换版本，不作为缓存键，避免版本号对不上就 miss。
   - version.json：联网时取最新，离线时回缓存；离线绝不因为版本自检把用户刷掉。
   - 不强制 reload 已打开页面；新 SW 只接管，不打断答题。
*/
var VERSION = 'satmath-77711102';
/* 页面里所有资源用 ?v=<hash>，hash 与 SW 版本号的后半段同源。 */
var ASSET_VERSION = VERSION.replace(/^satmath-/, '');
/* 离线/弱网导航最多等网络这么久，超时立即用本地缓存。
   以前是 2.8s：Wi-Fi 连着但没外网时，每翻一页都像“网卡”一样停 3 秒。
   静态题库不需要实时性；1s 内拿不到新部署就先看缓存。
   2026-12-21：原本 250ms 太紧——香港到 GitHub Pages 常年在 300~800ms，
   于是每次导航都吃本机缓存，页面里的 ?v= 也就一直停在旧版本，
   用户明明已经部署过新 UI，看到的还是几天前那套。放回 1s（守卫上限），
   慢网最多多等一次，换来的是「打开就是最新」。 */
var NAV_TIMEOUT = 1000;

/* 单个脚本/数据请求的上限。没有这个上限时，弱网下 fetch 可能一直挂着，
   页面就停在「正在载入题库…」，看起来像死机。 */
var ASSET_TIMEOUT = 4000;
var BASE = self.location.pathname.replace(/\/sw\.js$/, '/');
var MANIFEST = 'offline-manifest.json';
var CORE_PAGES = [
  '', 'index.html', 'drill.html', 'exam.html', 'wrong.html',
  'history.html', 'jiangyi.html', 'recover.html', 'offline.html', 'reset.html',
  /* 法务页很小，但用户从页脚点进来时最不该看到「离线没有副本」；
     放进首装核心页后，断网也能读隐私说明/条款/许可。 */
  'about.html', 'privacy.html', 'terms.html', 'licenses.html', '404.html'
];
/* 首屏离线必需件：题库和做题脚本必须在安装阶段就落地。
   只缓存 HTML 会出现在线能打开、断网却报脚本没下来的假离线。 */
var CORE_ASSETS = [
  'i18n.js', 'boot-skeleton.js', 'error-journal.js', 'theme.js', 'styles-loader.js', 'big-store.js',
  'app-core.js', 'app-ui.js', 'drill.js', 'grade-core.js', 'grid-keys.js', 'storage-guard.js',
  'bank-loader.js', 'bank-fallback.js', 'progress-save.js', 'figures.js',
  'choice-figures.js', 'crossout.js', 'cloud-config.js', 'draft-cloud.js',
  'analysis.js', 'bluebook-shell.js', 'supa-cloud.js', 'answer-cloud.js',
  'exam-core.js', 'grade-explain.js', 'exam.js', 'wrong-page.js', 'history-page.js',
  'jiangyi-core.js', 'jiangyi-page.js', 'recover-boot.js',
  /* folder-backup 是 data-td-lazy，cloud-account 是 data-td-after=idle：
     首装都不预取，等真正需要用/空闲加载时再由 SWR 落缓存。 */
  'site-chrome.js', 'dash.js', 'site-nav.js', 'lazy-apps.js',
  /* 草稿板是练习页/模考页按需注入的脚本；不预缓存就会「在线能用、离线点草稿没反应」。
     65KB 换掉断网不能打草稿，值。 */
  'scratch-pad.js',
  /* 账户壳按需插入的云同步段（14KB）：跟着首装一起躺缓存，断网点得开。 */
  'vendor/cloud/cloud-sync.js',
  'data/aliases.js', 'data/bank/meta.js',
  'data/bank/c1.js', 'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js',
  'data/jiangyi.js', 'data/jiangyi_figures.js',
  'styles.css', 'notice.json', 'favicon.ico', 'icons/favicon-sigma-32-v2.png', 'icons/brand-sigma-64.png', 'icons/apple-180-v2.png',
  'icons/icon-sigma-512.webp', 'icons/icon-sigma-maskable-512.webp', 'fonts/SpaceGrotesk-VF.woff2', 'fonts/OFL.txt'
];
var CORE_MARK = '__offline-core__';

/* 「最后一次已知可用」标记。只有核心页面全部到位、缓存才配被叫作可用包。
   没有这个标记的新桶一律按「半成品」对待：保留上一版、读请求回上一版，
   绝不让用户吃新旧混合体。 */
var LKG_MARK = '__offline-lkg__';

async function bucketMissing(c, list) {
  var missing = [];
  list = list || CORE_PAGES;
  for (var i = 0; i < list.length; i++) {
    var p = list[i] || 'index.html';
    var m = null;
    try { m = await c.match(BASE + p); } catch (e) { m = null; }
    if (!m) missing.push(p);
  }
  return missing;
}

async function markGood(c, note) {
  try {
    var body = String(Date.now()) + '|' + VERSION + '|' + String(note || '');
    await c.put(BASE + LKG_MARK, new Response(body));
  } catch (e) {}
}

/* 某个桶是否为「已知可用」：返回标记时间戳，0 表示没有。 */
async function markTime(name) {
  try {
    var c = await caches.open(name);
    var m = await c.match(BASE + LKG_MARK);
    if (!m) return 0;
    var t = await m.text();
    return Number(String(t).split('|')[0]) || 0;
  } catch (e) { return 0; }
}

/* 读路径统一入口：当前桶通过完整性校验就读它，否则回退到最近一次已知可用的旧桶。
   一页冷加载会有 40+ 个资源请求几乎同时打进 SW；若每次都扫一遍所有缓存桶、
   读一遍各桶的 LKG 标记，iPad 上 CacheStorage 磁盘读取会被放大 40 倍。
   对桶选择结果做 1.5 秒短缓存：只影响「用哪个桶读」，不影响桶里的内容更新。 */
var readBucketMemo = null, readBucketAt = 0;
function openRead() {
  var now = Date.now();
  if (readBucketMemo && now - readBucketAt < 1500) return readBucketMemo;
  readBucketAt = now;
  readBucketMemo = computeReadBucket();
  readBucketMemo.catch(function () { readBucketMemo = null; });
  return readBucketMemo;
}
async function computeReadBucket() {
  var cur = await caches.open(VERSION);
  try { if (await cur.match(BASE + LKG_MARK)) return cur; } catch (e) {}
  try { if (await cur.match(BASE + CORE_MARK)) return cur; } catch (e) {}
  var keys = [];
  try { keys = await caches.keys(); } catch (e) { return cur; }
  var best = null, bestT = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k === VERSION || /^satmath-engine-/.test(k) || !/^satmath(?:-|$)/.test(k)) continue;
    var t = await markTime(k);
    if (t > bestT) { bestT = t; best = k; }
  }
  if (best) { try { return await caches.open(best); } catch (e) {} }
  return cur;
}

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    var c = await caches.open(VERSION);
    var manifestOk = false;
    /* 同一版本重装时，旧 LKG 可能还留在这个桶里；先清掉，等本轮核心页面
       校验通过再重新打标，避免半成品借旧标记冒充完整包。 */
    try { await c.delete(BASE + LKG_MARK); await c.delete(BASE + '__offline-incomplete__'); } catch (e) {}
    /* 新版本安装时先把上一版完整缓存“继承”过来，再用网络逐项覆盖。
       iPad 弱网 / GitHub Pages 刚部署时，79 个文件里只要有一个抓失败，
       旧代码也会 skipWaiting 并在 activate 里删掉旧缓存，离线包就缺页。
       先继承能保证最坏情况下仍是上一版的完整离线包，而不是白屏。 */
    await inheritPrevious(c);
    /* 给当前缓存打个版本时间戳。offline.html / 底部芯片只统计“最新这份缓存”，
       不被上一版的旧 cache 冒充已就绪。 */
    try { await c.put(BASE + '__offline-version__', new Response(VERSION + '|' + Date.now())); } catch (e) {}
    /* 页面逐个抓，不用 addAll：iPad/弱网下某一个页面卡住会让整个 install 一起挂，
      SW 永远不激活。每个请求都有超时，失败的页面留给后续补全。 */
    await mapLimit(CORE_PAGES, 4, function (p) { return cacheOne(c, p); });
    await mapLimit(CORE_ASSETS, 4, function (p) { return cacheOne(c, p); });
    var coreMiss = await bucketMissing(c, CORE_PAGES.concat(CORE_ASSETS));
    if (!coreMiss.length) {
      try { await c.put(BASE + CORE_MARK, new Response(VERSION + '|' + Date.now())); } catch (e) {}
    }
    /* 首装只缓存核心页。整包 79 个文件在 iPad 上会和 747KB 题库抢带宽，
       表现就是“题库一直转、页面白”，也经常下到一半就失败。
       用户打开「设置 → 离线」后，再由 offline.html 按清单补全或下完整包。 */
    // (manifest 全量预缓存已移除；warmOffline 仍按清单补全)
    try {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 5000);
      var res = await fetch(BASE + MANIFEST + '?t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res && res.ok) {
        /* 清单自己入缓存；同时按清单补全整包。只缓存核心页会让第一次离线打开
           停在“正在载入题库”，所以题库和页面脚本必须在安装时就位。 */
        await c.put(BASE + MANIFEST, res.clone());
        manifestOk = true;
        /* 只认清单是否拿得到，不在 install 里把 79 个文件全下一遍：
           那是 4MB+，会和首屏题库/脚本抢带宽，表现就是“打开要等很久”。
           核心页与核心脚本上面已经缓存；其余文件由同源 stale-while-revalidate
           在用户真正打开时落缓存，想要整包的再去「设置 → 离线」补全。 */
      }
    } catch (err) {
      /* 03-017：清单都拿不到时，安装目标本身不明确；不要 skipWaiting 接管，
         否则断网会被一个近乎空的新 SW 接管，比没有 SW 更糟。 */
      try { await c.put(BASE + '__offline-incomplete__', new Response(VERSION + '|manifest-missing')); } catch (e) { }
    }
    /* 装完先自检：核心页面没到齐就不打「已知可用」标记。
       activate 只删有标记的旧桶，所以半成品装上来也毁不掉用户手里那份能用的包；
       读路径 openRead() 会继续回退到上一版。 */
    var miss = await bucketMissing(c);
    if (miss.length) {
      try { await c.put(BASE + '__offline-incomplete__', new Response(VERSION + '|' + miss.join(','))); } catch (e) {}
    }
    if (!manifestOk) return;      /* 03-017：清单缺失不激活半成品 */
    /* 首装只缓存核心页，不能打“完整包”标记：否则 activate 会删掉用户手里
       真正完整的旧离线包。等 warmOffline 把清单全部补完后再 markGood。 */
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    var keys = await caches.keys();
    /* 本地 OCR 已彻底移除；历史用户的 satmath-engine-*（约 5.5MB wasm/语言包）
       必须全部回收，包括旧的 v2 当前桶，否则升级后永久占着空间。 */
    for (var e0 = 0; e0 < keys.length; e0++) {
      if (/^satmath-engine-/.test(keys[e0])) {
        try { await caches.delete(keys[e0]); } catch (eE) { }
      }
    }
    /* 只有当前桶通过完整性校验（有 LKG 标记）才允许删旧桶。
       当前桶是半成品时，旧桶是用户唯一能打开的完整离线包，删了就是白屏。 */
    var curGood = (await markTime(VERSION)) > 0;
    var targets = keys.filter(function (k) {
      return k !== VERSION && !/^satmath-engine-/.test(k) && /^satmath(?:-|$)/.test(k);
    });
    if (!curGood) {
      /* 半成品上岗：最多留一个旧的可用桶当回滚位，其余照删，避免缓存无限膨胀。 */
      var keep = null, keepT = 0;
      for (var i = 0; i < targets.length; i++) {
        var t = await markTime(targets[i]);
        if (t > keepT) { keepT = t; keep = targets[i]; }
      }
      targets = targets.filter(function (k) { return k !== keep; });
    }
    await Promise.all(targets.map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

/* 页面已经判定自己是旧版本、准备刷新时，先打一声招呼：接下来这一小段时间里的
   导航请求多等一会儿网络。没有这个标记，reload 又会撞上 250ms 的预算，
   网络稍慢就还是回旧缓存 —— 于是「刷新了但版本没变」，每分钟重演一次。 */
var FRESH_NAV_MS = 15000;
var freshNavUntil = 0;

self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type === 'fresh-nav') { freshNavUntil = Date.now() + FRESH_NAV_MS; return; }
  if (d.type === 'skip-waiting') { e.waitUntil(self.skipWaiting()); return; }
  if (d.type === 'warm-offline') {
    /* 补全过程中任何异常都要回一条消息，否则 offline.html 的按钮会
       永远停在“正在补全”，用户以为卡死。 */
    e.waitUntil(warmOffline(e.source).catch(function (err) {
      notify(e.source, { type: 'offline-ready', done: 0, total: 0, failed: 1, error: String(err && err.message || err) });
    }));
    return;
  }
  if (d.type === 'cache-page') {
    /* 首访落盘：页面把自己这一屏真正用到的脚本/CSS 交给 SW，按无版本键
       补进当前桶。这样第一次打开后立刻断网刷新，也不会只剩骨架。
       不额外下载整册题库，只缓存已经发生过的请求，体积与首屏一致。 */
    e.waitUntil((async function () {
      var c = await caches.open(VERSION);
      var list = Array.isArray(d.urls) ? d.urls.slice(0, 80) : [];
      var seen = {};
      await mapLimit(list, 4, async function (raw) {
        try {
          var u = new URL(String(raw || ''), self.location.origin);
          if (u.origin !== self.location.origin) return;
          if (u.pathname.indexOf(BASE) !== 0) return;
          if (!/\.(?:js|mjs|css|html)$/i.test(u.pathname) && u.pathname !== BASE) return;
          var key = u.origin + u.pathname;
          if (seen[key]) return;
          seen[key] = 1;
          var have = await c.match(key);
          if (have && have.ok) return;
          var ctrl = new AbortController();
          var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { } }, 8000);
          var res = await fetch(u.href, { cache: 'force-cache', signal: ctrl.signal });
          clearTimeout(timer);
          if (res && res.ok) await c.put(key, res.clone());
        } catch (e) { }
      });
    })());
    return;
  }
  if (d.type === 'cache-status') {
    e.waitUntil((async function () {
      var keys = await caches.keys();
      var c = await caches.open(VERSION);
      var reqs = await c.keys();
      var out = { cache: VERSION, entries: reqs.length, caches: keys };
      if (e.source) e.source.postMessage({ type: 'cache-status', status: out });
    })());
    return;
  }
});

/* 把上一版 satmath-* 缓存里的所有同源响应复制进新缓存（不覆盖已有新文件）。
   这些副本只作为网络抓取失败时的兜底；随后 install 会用新版本逐个覆盖。 */
async function inheritPrevious(c) {
  var keys = [];
  try { keys = await caches.keys(); } catch (e) { return; }
  var olds = keys.filter(function (k) {
    return k !== VERSION && !/^satmath-engine-/.test(k) && /^satmath(?:-|$)/.test(k);
  });
  for (var i = 0; i < olds.length; i++) {
    var oc = null;
    try { oc = await caches.open(olds[i]); } catch (e) { continue; }
    var reqs = [];
    try { reqs = await oc.keys(); } catch (e) { continue; }
    for (var j = 0; j < reqs.length; j++) {
      var req = reqs[j];
      try {
        /* 版本戳/LKG/半成品标记必须按当前桶重新生成：把上一版的 LKG 抄进来，
           会让一个核心页面缺失的新桶被误判为“已知可用”，activate 随即删掉旧完整包，
           离线时就会拿到新旧混合体。 */
        if (String(req.url).indexOf('__offline-version__') >= 0 ||
            String(req.url).indexOf('__offline-incomplete__') >= 0 ||
            String(req.url).indexOf(LKG_MARK) >= 0) continue;
        /* 上一版的 ?v=<旧哈希> 副本在新版里永远不会再被请求，抄过来只会让
           桶从一百条膨胀到几百条、拖慢每次缓存查询。只继承无版本副本，
           版本键由当前版本按需重新缓存。 */
        if (String(req.url).indexOf('?v=') >= 0) continue;
        if (await c.match(req)) continue;
        var res = await oc.match(req);
        if (res && res.ok) await c.put(req, res.clone());
      } catch (e) { /* 单个坏响应不影响整包 */ }
    }
  }
}

function mapLimit(list, limit, fn) {
  var i = 0;
  function next() {
    if (i >= list.length) return Promise.resolve();
    var item = list[i++];
    return Promise.resolve(fn(item)).catch(function () {}).then(next);
  }
  var runners = [];
  for (var n = 0; n < Math.min(limit, list.length); n++) runners.push(next());
  return Promise.all(runners);
}

async function cacheOne(c, path) {
  var rel = String(path || '').replace(/^\.?\//, '').split('?')[0];
  var url = BASE + rel;
  /* 带 ?v= 抓，绕开 GitHub Pages CDN 上同 URL 的旧副本；缓存键仍用无 query 的 url，
     导航回退时才能命中。所有地址都带当前版本号，内容变了 URL 一定变，
     所以这里可以放心 force-cache：首访时 SW 安装能直接复用页面刚下过的
     CSS/JS/题库，而不是用 reload 把同一批文件再下一遍。 */
  var fetchUrl = url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + ASSET_VERSION;
  /* 弱网 / 刚部署时单个资源可能 502 或超时一次；重试一次，别让一页缺失
     把整包判成“已就绪但断网打不开”。 */
  for (var attempt = 0; attempt < 2; attempt++) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 15000);
    try {
      var res = await fetch(fetchUrl, { cache: 'force-cache', signal: ctrl.signal });
      clearTimeout(timer);
      if (res && res.ok) {
        /* 核心件只留无版本副本：?v= 请求在 swr() 里会把它当同版本命中。
           非核心件（按需加载的题库/懒脚本）仍留两份，保证 ?v= 精确命中。
           这样不再给 styles.css、cloud-account.js 这类大文件各存两遍。 */
        await c.put(url, res.clone());
        if (!coreAssetPath(rel)) {
          try { await c.put(url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + ASSET_VERSION, res.clone()); } catch (e) {}
        }
        return true;
      }
    } catch (e) {
      clearTimeout(timer);
    }
    if (attempt === 0) await timeout(400);
  }
  return false;
}

function notify(source, msg) {
  if (source && source.postMessage) {
    try { source.postMessage(msg); return; } catch (e) {}
  }
  self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then(function (cs) {
    cs.forEach(function (c) { try { c.postMessage(msg); } catch (e) {} });
  });
}

/* 用户在 offline.html 点“补全离线包”时，按清单逐个缓存并回报进度。 */
async function warmOffline(source) {
  var list = [];
  /* 先开当前版本缓存：下面拿到清单要写进去，不能等文件循环前才 open。 */
  var c = await caches.open(VERSION);
  try {
    /* 清单请求也要有超时，弱网下 fetch 可能一直挂着，补全按钮就永远不动。 */
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 12000);
    var res = await fetch(BASE + MANIFEST + '?t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (res && res.ok) {
      var copy = res.clone();
      list = await res.json();
      /* 安装阶段清单可能没抓到；补全时既然拿到了，就把它写进缓存。
         否则所有文件都下完了，离线页自己读不到清单，还会显示 0/1。 */
      try { await c.put(BASE + MANIFEST, copy); } catch (e) {}
    }
  } catch (e) {}
  if (!Array.isArray(list)) list = [];
  /* 弱网下清单请求失败时，别把已经缓存的清单扔掉：否则只补 CORE_PAGES 那十页，
     用户看到“补全完成”，离线页却仍是 10/79。 */
  if (!list.length) {
    try {
      var cachedManifest = await caches.match(BASE + MANIFEST);
      if (cachedManifest && cachedManifest.ok) {
        var cmCopy = cachedManifest.clone();
        list = await cachedManifest.json();
        /* 把旧缓存里的清单也复制进当前版本；否则当前版本下完文件仍没有清单。 */
        try { await c.put(BASE + MANIFEST, cmCopy); } catch (e) {}
      }
    } catch (e) {}
  }
  if (!Array.isArray(list)) list = [];
  /* 安装阶段页面预缓存可能有一个页面失败（弱网/404）；补全时按清单走不到这些
     页面，尤其是站点根路径 ''。把 CORE_PAGES 并进来并去重，才能真正补到 72 项。 */
  CORE_PAGES.forEach(function (p) {
    if (list.indexOf(p) < 0) list.push(p);
  });
  try { await c.put(BASE + '__offline-version__', new Response(VERSION + '|' + Date.now())); } catch (e) {}
  var i = 0, done = 0, failed = 0;
  async function worker() {
    while (i < list.length) {
      var p = list[i++];
      /* 同一份离线包版本里已经缓存过的文件不再重复下载；应用每次联网启动会
         静默调用一次 warm，Safari 清掉部分缓存后能在后台自动补回来。 */
      var have = null;
      try { have = await c.match(BASE + String(p || '').replace(/^\.?\//, '')); } catch (e) {}
      /* 缓存里可能是 404/503 占位：只有真正 2xx 才算已缓存，否则重下。 */
      var ok = !!(have && have.ok) || await cacheOne(c, p);
      done++;
      if (!ok) failed++;
      notify(source, { type: 'offline-progress', done: done, total: list.length, current: p, failed: failed });
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  /* 只有全部文件真的下齐才给当前桶打完整标记；否则保留旧完整包回滚。 */
  if (!failed) {
    try { await markGood(c, 'warm'); } catch (e) {}
  }
  notify(source, { type: 'offline-ready', done: done, total: list.length, failed: failed });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  /* 只处理本站请求。第三方 SDK（WorkBuddy/Supabase）和 CDN 一律不缓存，
     避免离线时拿到过期会话，也避免留下站点已不再使用的 CDN 缓存分支。 */
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(networkFirst(req, e));
    return;
  }

  if (/\/version\.json$/.test(url.pathname)) {
    e.respondWith(versionFetch(req));
    return;
  }

  /* answer-cloud.js 以前一直走网络，离线时脚本直接挂掉；现在也进缓存。 */
  if (/\/answer-cloud\.js$/.test(url.pathname)) {
    e.respondWith(swr(req, e));
    return;
  }

  e.respondWith(swr(req, e));
});

/* 同源缓存键：去掉 ?v= / ?t= / ?unit= 等查询串。
   页面 HTML 与脚本内容本身不依赖查询串；查询是给前端 JS 读的。
   这样换版本号、换 unit 都不会造成缓存 miss。 */
function coreAssetPath(path) {
  var rel = String(path || '').replace(/^\.?\//, '').split('?')[0];
  return CORE_ASSETS.indexOf(rel) >= 0;
}

function isCoreAsset(req) {
  try {
    var path = new URL(req.url).pathname;
    if (path.indexOf(BASE) !== 0) return false;
    return coreAssetPath(path.slice(BASE.length));
  } catch (e) { return false; }
}

function cacheKey(req, keepVersion) {
  try {
    var url = new URL(req.url);
    if (url.origin !== self.location.origin) return req;
    /* 版本化的 JS/CSS 必须按 ?v= 分开存：同一个路径改版后，
       旧缓存不能拿来冒充新文件。离线包里的无版本副本仍走 keepVersion=false。 */
    if (!keepVersion) url.search = '';
    return url.href;
  } catch (err) { return req; }
}

function timeout(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/* 浏览器说“离线”时，别再去发一个注定挂住的请求。Android/iPad 的 Wi-Fi
   有时候还连着路由器，但外网已经断了，navigator.onLine 仍可能是 true；
   所以网络请求本身也必须带超时。 */
/* 4 秒上限只用来「别让页面干等」，不能拿来判死。
   以前的写法是超时即 503（Asset unavailable offline），于是弱网 / VPN / 刚部署
   的 CDN 节点上，一个其实 6 秒能下来的 questions.js 会被永久判成缺失：
   页面报「脚本没加载下来」，用户只能清缓存重试。改成超时后再给一次不掐表的
   直连，只有真离线才回 503。 */
function slowRetry(req) {
  if (isOffline()) return Promise.resolve(null);
  return fetch(req).catch(function () { return null; });
}
function isOffline() {
  try { return self.navigator && self.navigator.onLine === false; } catch (e) { return false; }
}

function timedFetch(req, ms) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || ASSET_TIMEOUT);
  return fetch(req, { signal: ctrl.signal }).then(function (res) {
    clearTimeout(timer);
    return res;
  }, function (err) {
    clearTimeout(timer);
    throw err;
  });
}

/* 缓存里可能躺着一次坏部署的 HTML（带 <<<<<<< HEAD 冲突标记、重复脚本），
   离线/慢网回退时绝不能再把它端给用户——那就成了“顶部一堆乱码 + 四个设置”。 */
function pageIsBroken(res) {
  if (!res) return Promise.resolve(true);
  return res.clone().text().then(function (t2) {
    return t2.indexOf('<<<<<<< HEAD') >= 0 || t2.indexOf('>>>>>>> ') >= 0;
  }).catch(function () { return false; });
}
function goodCached(key, fallback) {
  return openRead().then(function (c) {
    return c.match(key).then(function (m) {
      if (!m) return c.match(BASE + fallback);
      return pageIsBroken(m).then(function (bad) {
        if (!bad) return m;
        try { c.delete(key); } catch (e) {}
        return c.match(BASE + fallback).then(function (f) {
          return pageIsBroken(f).then(function (b2) { return b2 ? null : f; });
        });
      });
    });
  });
}

function networkFirst(req, event) {
  var key = cacheKey(req);
  var page = (new URL(req.url)).pathname.split('/').pop() || 'index.html';
  var fallback = page === 'index.html' ? 'drill.html' : page;
  if (page === 'drill.html' || page === 'exam.html' || page === 'wrong.html') fallback = page;
  var cachedP = goodCached(key, fallback);
  /* 明确离线：不发网络请求，直接回缓存；连 900ms 都不等。 */
  if (isOffline()) {
    return cachedP.then(function (m) { return m || offlineNotice(); });
  }
  function fetchNet() {
    return timedFetch(req, 12000).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        /* 03-015：晚到的网络响应可能是重部署残留/半截 HTML，不能无条件覆盖
           当前可用副本。先跑和读取侧同一套损坏校验，坏了就丢弃这次回写。 */
        pageIsBroken(copy.clone()).then(function (bad) {
          if (!bad) openRead().then(function (c) { c.put(key, copy); });
        }).catch(function () { });
        return res;
      }
      return res;
    });
  }
  /* 2026-12-23：iPad 上仍然「打开很慢」的最后一块等待就是这里——每次导航都先等
     网络最多 NAV_TIMEOUT(1000ms) 才肯给缓存。只要本机有这一页的可用副本，就立刻
     回缓存（几十毫秒内出 HTML），同时后台拉一次网络把新版本写回缓存；下一次打开
     或版本自检就能用上最新版。用户主动要新版本（fresh-nav）时仍走网络优先。 */
  if (Date.now() >= freshNavUntil) {
    return cachedP.then(function (m) {
      if (m) {
        var bg = fetchNet().catch(function () { return null; });
        if (event && event.waitUntil) event.waitUntil(bg);
        return m;
      }
      return fetchNet().then(function (res) {
        if (res && res.ok) return res;
        return offlineNotice();
      }).catch(function () { return offlineNotice(); });
    });
  }
  /* fresh-nav：用户明确要新 HTML，必须等网络（最多 6s），拿不到再回缓存。 */
  var netP = fetchNet();
  var SLOW = {};
  return Promise.race([
    netP,
    timeout(6000).then(function () {
      return cachedP.then(function (m) { return m || SLOW; });
    })
  ]).then(function (res) {
    return res === SLOW ? netP : res;
  }).catch(function () {
    return cachedP.then(function (m) { return m || offlineNotice(); });
  });
}

function versionFetch(req) {
  var key = BASE + 'version.json';
  var cachedP = openRead().then(function (c) { return c.match(key); });
  if (isOffline()) {
    /* 明确断网时连缓存的版本号也不返回：页面拿旧 token 去比对会以为自己是旧版，
       触发 location.reload()，而离线 reload 只会回到同一个缓存页。 */
    return Promise.resolve(new Response('{"v":"","offline":true}', { headers: { 'Content-Type': 'application/json' } }));
  }
  var netP = timedFetch(req, 2000).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      openRead().then(function (c) { c.put(key, copy); });
    }
    return res;
  });
  return Promise.race([
    netP,
    timeout(2000).then(function () { return cachedP.then(function (m) { return m || Promise.reject(new Error('offline')); }); })
  ]).catch(function () {
    /* 断网时绝不回旧 version.json：页面的版本自检拿到旧 token 会
       location.reload()，而离线 reload 直接白屏。返回空版本即可。 */
    return new Response('{"v":"","offline":true}', { headers: { 'Content-Type': 'application/json' } });
  });
}

/* 请求带 ?v= 说明部署方在换内容：这一版的脚本/CSS/题库与缓存里那份未必是同一份。
   版本号必须参与"取哪一份"的判断，否则 bump_assets.py 每次改的 ?v= 对缓存毫无作用。 */
function hasVersionParam(req) {
  try {
    var v = new URL(req.url).searchParams.get('v');
    return !!(v && v.length);
  } catch (e) { return false; }
}

function matchExact(c, key) {
  /* Cache.match() 默认按完整 URL（含 ?v=）精确匹配；真实浏览器里 c.match(key)
     返回的 Response.url 就是写入时的键。若它已带同一版本号，直接返回，
     不再每次把所有缓存键（随版本继承膨胀到几百条）c.keys() 全扫一遍。 */
  var wantV = '';
  try { wantV = new URL(key).searchParams.get('v') || ''; } catch (eV) { }
  var direct = c && typeof c.match === 'function' ? c.match(key) : Promise.resolve(undefined);
  return Promise.resolve(direct).then(function (m) {
    if (m && m.url) {
      try { if ((new URL(m.url).searchParams.get('v') || '') === wantV) return m; } catch (eMU) { }
      if (!wantV) return m;
    }
    if (!c || typeof c.keys !== 'function') return m || undefined;
    return c.keys().then(function (keys) {
      var hit = false;
      for (var i = 0; i < keys.length; i++) {
        var u = (keys[i] && keys[i].url) || String(keys[i] || '');
        if (u === key) { hit = true; break; }
      }
      return hit ? c.match(key) : undefined;
    }).catch(function () { return m || undefined; });
  }).catch(function () { return undefined; });
}

function swr(req, event) {
  var key = cacheKey(req);
  var cacheP = openRead();
  var cachedP = cacheP.then(function (c) { return c.match(key); });
  /* 带 ?v= 说明部署方在换内容：这一版的脚本/CSS/题库与缓存里那份未必是同一份。
     版本号必须参与“取哪一份”的判断，否则 bump_assets.py 每次改的 ?v= 对缓存毫无作用。
     但每次点按都等网络 4 秒也不可接受：同版本缓存已存在就立刻回，只有首次换版才联网。 */
  if (hasVersionParam(req)) {
    var vkey = cacheKey(req, true);
    var exactP = cacheP.then(function (c) { return matchExact(c, vkey); });
    var current = false;
    try { current = new URL(req.url).searchParams.get('v') === ASSET_VERSION; } catch (e) { }
    if (isOffline()) {
      return cachedP.then(function (m) { return m || missingAsset(req); });
    }
    return exactP.then(function (m) {
      if (m) return m;
      /* 核心件由 cacheOne() 只写无版本副本，但内容就是当前 ASSET_VERSION。
         同版本请求直接复用这份，既避免首访每个按钮等网络，也不给大文件存两份。
         非核心件不能这样回退：inheritPrevious() 抄来的无版本副本可能是上一版。 */
      var reuseP = current && isCoreAsset(req) ? cachedP : Promise.resolve(null);
      return reuseP.then(function (cm) {
        if (cm) return cm;
        return timedFetch(req, ASSET_TIMEOUT).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            var copy2 = res.clone();
            var put = cacheP.then(function (c) {
              var jobs = [];
              if (current) {
                jobs.push(c.put(key, copy));
                /* 核心件只留无版本副本；非核心件仍写版本键，供下次精确命中。 */
                if (!isCoreAsset(req)) jobs.push(c.put(vkey, copy2));
              } else {
                /* 旧页面发来的 ?v=：只写版本键，不能拿旧版本覆盖当前无版本副本。 */
                jobs.push(c.put(vkey, copy));
              }
              return Promise.all(jobs).catch(function () {});
            });
            if (event && event.waitUntil) event.waitUntil(put); else put.catch(function () {});
          }
          return res;
        }).catch(function () { return slowRetry(req); }).then(function (res) {
          return res || cachedP.then(function (m2) { return m2 || missingAsset(req); });
        });
      });
    }).catch(function () {
      return cachedP.then(function (m) { return m || missingAsset(req); });
    });
  }
  /* 不带版本号：维持 stale-while-revalidate，离线直接回缓存。 */
  return cachedP.then(function (m) {
    if (m) {
      if (event && event.waitUntil) event.waitUntil(
        timedFetch(req, ASSET_TIMEOUT).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            cacheP.then(function (c) { c.put(key, copy); });
          }
          return res;
        }).catch(function () { return null; })
      );
      return m;
    }
    if (isOffline()) return missingAsset(req);
    return timedFetch(req, ASSET_TIMEOUT).then(function (res) { return res || missingAsset(req); })
      .catch(function () { return missingAsset(req); });
  });
}

/* 缓存没命中且网络不可用时的兜底。旧版一律返回空体 504：脚本/CSS 拿到空体后
   直接解析失败，页面白屏且不告诉用户缺了哪个文件（审计 03-001）。
   现在按资源类型给非空、可解析的占位：脚本给一段合法 JS 并广播 td:asset-missing，
   CSS 给一条注释，其它给纯文本说明，同时带 X-TD-Missing 便于线上排查。 */
function missingAsset(req) {
  var url = '';
  try { url = (req && req.url) || ''; } catch (e) { }
  var dest = '';
  try { dest = (req && req.destination) || ''; } catch (e2) { }
  var h = function (ct) {
    return { 'Content-Type': ct, 'Cache-Control': 'no-store', 'X-TD-Missing': '1' };
  };
  if (dest === 'script') {
    return new Response(
      '/* td-asset-missing: ' + url + ' */\n' +
      'try{(window.dispatchEvent||self.dispatchEvent)(new CustomEvent("td:asset-missing",' +
      '{detail:{url:"' + url + '",reason:"offline and not cached"}}))}catch(e){}\n',
      { status: 503, statusText: 'Asset unavailable offline', headers: h('application/javascript; charset=utf-8') });
  }
  if (dest === 'style') {
    return new Response('/* td-asset-missing: ' + url + ' */\n',
      { status: 503, statusText: 'Asset unavailable offline', headers: h('text/css; charset=utf-8') });
  }
  return new Response('缺少离线副本：' + url + '\n当前网络不可用，联网刷新一次即可恢复。',
    { status: 503, statusText: 'Asset unavailable offline', headers: h('text/plain; charset=utf-8') });
}


function offlineNotice() {
  var links = [
    ['题目练习', 'drill.html'],
    ['错题回顾', 'wrong.html'],
    ['模考记录', 'history.html'],
    ['找回作答', 'recover.html']
  ];
  /* 03-018：只渲染当前桶真有副本的入口。旧实现四条链接全给，离线点进去
     又被弹回同一张提示页，形成空转。顺带给出“重试”和离线页补全入口。 */
  return openRead().then(function (c) {
    return Promise.all(links.map(function (x) {
      return c.match(BASE + x[1]).then(function (m) { return m ? x : null; }).catch(function () { return null; });
    }));
  }).then(function (available) {
    var usable = available.filter(Boolean);
    var buttons = usable.map(function (x) {
      return '<a href="' + BASE + x[1] + '" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">' + x[0] + '</a>';
    }).join('');
    var html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>离线 · SAT Math</title>' +
      '<body style="margin:0;padding:48px 22px;font:16px/1.7 -apple-system,BlinkMacSystemFont,\'PingFang SC\',sans-serif;color:#0f2744;background:#f7f9fc">' +
      '<div style="max-width:560px;margin:0 auto"><div style="background:#fff;border:1px solid #e3e9f2;border-radius:16px;padding:24px">' +
      '<div style="font-size:12px;letter-spacing:.08em;color:#2563eb;font-weight:700">OFFLINE · 离线模式</div>' +
      '<h1 style="font-size:22px;margin:8px 0 8px">这个页面还没有离线副本</h1>' +
      '<p style="margin:0 0 18px;color:#5b6573">当前网络不可用，而这一页此前没有在本机完整打开过。' +
      (usable.length ? '下面这些页面已经缓存，可以直接打开；' : '本机还没有可用的离线页，') +
      '联网后刷新一次会自动补齐。</p>' +
      (usable.length ? '<div style="display:flex;flex-wrap:wrap;gap:8px">' + buttons + '</div>' : '') +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">' +
      '<a href="" style="display:inline-block;border:1px solid #cbd5e1;color:#0f2744;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">联网后重试</a>' +
      '<a href="' + BASE + 'offline.html" style="display:inline-block;border:1px solid #cbd5e1;color:#0f2744;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:10px">查看离线包状态</a>' +
      '</div><p style="margin:18px 0 0;color:#8a94a3;font-size:12px">你的作答保存在本机，不会因为离线丢失。</p>' +
      '</div></div></body></html>';
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }).catch(function () {
    return new Response('<!doctype html><meta charset="utf-8"><title>离线</title><p>当前页面没有离线副本。联网后重试。</p>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  });
}

