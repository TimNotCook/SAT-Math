/* TD SAT Math · Service Worker
   分流：导航 network-first（NAV_TIMEOUT 后回缓存，弱网不白屏）；?v= 资源 cache-first；
   images/fonts/vendor stale-while-revalidate；API 不拦截。
   另：往 HTML 注入 keycard.js（首次上云后的钥匙提示，做题页不注入）与 polish.js（静音红条 + 加速上传，全页面）。 */
var ENGINE_CACHE = 'satmath-engine-v1';
var VERSION = 'satmath-71346cdecc85';
var NAV_TIMEOUT = 3500;
var BASE = self.location.pathname.replace(/\/sw\.js$/, '/');

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return c.addAll([BASE + 'drill.html', BASE + 'exam.html', BASE + 'wrong.html']).catch(function () {});
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== ENGINE_CACHE; }).map(function (k) {
        return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(function (cs) {
    var tag = VERSION.replace('satmath-', '');
    cs.forEach(function (c) {
      try {
        var u = new URL(c.url);
        if (u.origin !== self.location.origin) return;
        if (!/\.html$/.test(u.pathname) && u.pathname !== BASE) return;
        if (u.searchParams.get('v') === tag) return;
        u.searchParams.set('v', tag);
        c.navigate(u.href);
      } catch (err) { }
    });
  }));
});

self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type !== 'warm-ocr') return;
  e.waitUntil(warmOcr().then(function (ok) {
    if (e.source) e.source.postMessage({ type: 'warm-ocr', ok: ok });
  }));
});

function warmOcr() {
  var files = [
    BASE + 'vendor/tesseract/tesseract.min.js',
    BASE + 'vendor/tesseract/worker.min.js',
    BASE + 'vendor/tesseract/tesseract-core-simd-lstm.wasm.js',
    BASE + 'vendor/tesseract/eng.traineddata.gz'
  ];
  return Promise.all(files.map(function (u) {
    return caches.open(ENGINE_CACHE).then(function (c) { return c.match(u); }).then(function (m) {
      if (m) return true;
      return fetch(u).then(function (res) {
        if (!res || !res.ok) return false;
        return caches.open(ENGINE_CACHE).then(function (c) { return c.put(u, res.clone()); }).then(function () { return true; });
      }).catch(function () { return false; });
    });
  })).then(function (r) { return r.every(Boolean); });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    if (/\.(jsdelivr|unpkg)\.com$/.test(url.hostname)) e.respondWith(swr(req));
    return;
  }

  if (req.mode === 'navigate') {
    var page = url.pathname.split('/').pop() || 'index.html';
    var fallback = (page === 'index.html' || page === 'drill.html' || page === 'exam.html' || page === 'wrong.html')
      ? BASE + (page === 'index.html' ? 'drill.html' : page)
      : null;
    e.respondWith(networkFirst(req, fallback));
    return;
  }

  /* answer-cloud.js 常改，页面上的 ?v= 令牌跟不上升级速度 → 一律走网络 */
  if (/\/answer-cloud\.js$/.test(url.pathname)) { e.respondWith(networkFirst(req, null)); return; }

  if (url.search.indexOf('v=') >= 0) { e.respondWith(cacheFirst(req)); return; }

  if (/\/vendor\/tesseract\//.test(url.pathname)) { e.respondWith(cacheFirstIn(ENGINE_CACHE, req)); return; }

  if (/(\/images\/|\/fonts\/|\/vendor\/)/.test(url.pathname)) { e.respondWith(swr(req)); return; }

  e.respondWith(networkFirst(req, null));
});

function networkFirst(req, fallback) {
  var net = fetch(req).then(function (res) {
    var copy = res.clone();
    caches.open(VERSION).then(function (c) { c.put(req, copy); });
    return injectKeycard(res);
  });
  var cached = caches.match(req).then(function (m) {
    return m || (fallback ? caches.match(fallback) : null);
  });
  return Promise.race([
    net,
    new Promise(function (resolve) {
      setTimeout(function () { cached.then(function (m) { if (m) resolve(m); }); }, NAV_TIMEOUT);
    })
  ]).catch(function () {
    return cached.then(function (m) { return m || offlineNotice(); });
  });
}

function offlineNotice() {
  var html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>离线 · SAT Math Prep</title>' +
    '<body style="margin:0;padding:56px 24px;font:16px/1.7 -apple-system,BlinkMacSystemFont,\'PingFang SC\',sans-serif;color:#0f2744;background:#fff">' +
    '<h1 style="font-size:20px;margin:0 0 10px">这个页面还没有离线副本</h1>' +
    '<p style="margin:0 0 18px;color:#5b6573">当前网络不可用，而这一页此前没有在本机打开过。连上网络刷新一次，之后就能离线使用。</p>' +
    '<p style="margin:0"><a href="' + BASE + 'drill.html" style="color:#1d4ed8;font-weight:600">先去练习页（已离线可用）</a></p>' +
    '</body></html>';
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/* 往 HTML 注入 keycard.js（做题页不注入，右下角就是选项）与 polish.js（全页面）。 */
function injectKeycard(res) {
  try {
    if (!res || !res.ok) return res;
    var ct = res.headers.get('content-type') || '';
    if (ct.indexOf('text/html') < 0) return res;
    return res.text().then(function (t) {
      if (t.indexOf('keycard.js') >= 0) return new Response(t, { status: res.status, headers: res.headers });
      t = t.replace(/<\/body>/i, '<script>(function(){if(/[?&](unit|sec)=/.test(location.search||""))return;' +
        'var s=document.createElement("script");s.src="' + BASE + 'keycard.js?v=kc2";s.defer=1;' +
        'document.head.appendChild(s);})()<\/script>' +
        '<script src="' + BASE + 'polish.js?v=p2" defer></' + 'script></body>');
      return new Response(t, { status: res.status, headers: res.headers });
    }).catch(function () { return res; });
  } catch (e) { return res; }
}

function cacheFirstIn(name, req) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (m) {
      if (m) return m;
      return fetch(req).then(function (res) {
        if (res && res.ok) c.put(req, res.clone());
        return res;
      });
    });
  });
}

function cacheFirst(req) {
  return caches.match(req).then(function (m) {
    if (m) return m;
    return fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(VERSION).then(function (c) { c.put(req, copy); });
      return res;
    });
  });
}

function swr(req) {
  return caches.match(req).then(function (m) {
    var refresh = fetch(req).then(function (res) {
      caches.open(VERSION).then(function (c) { c.put(req, res.clone()); });
      return res;
    }).catch(function () { return m; });
    return m || refresh;
  });
}
