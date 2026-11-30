/* TD SAT Math · Service Worker — 首屏与离线优化（罪状三）
   策略（按请求类型分流）：
   1) 导航请求（HTML）         → network-first，离线回退缓存的 drill.html
   2) 版本化资源（?v= 哈希）    → cache-first（URL 含哈希即不可变，天然缓存键）
   3) images/fonts/vendor 大件  → stale-while-revalidate（先用缓存，后台静默更新）
   4) CDN 兜底（jsdelivr/unpkg）→ stale-while-revalidate（仅当本地 vendor 失败时用到）
   5) API（Supabase 登录/进度、图片识别 VLM）→ 不拦截，network-only（数据绝不缓存、绝不回退陈旧响应）

   缓存版本号：每次部署请 bump 一次（或让 bump_assets.py 顺带写入），
   旧版本号对应的缓存会在 activate 阶段被清掉，避免 ?v= 哈希换新后缓存无限膨胀。
   v1→v2（2026-11-23）：v1 从未升过版，历史旧构建资源在缓存里永久滞留；
   导航请求 network-first 失败时（弱网/VPN 抖动）会整站回退到旧版页面。
   升版触发 activate 全量清缓存，旧构建自愈。 */
var ENGINE_CACHE = 'satmath-engine-v1';   /* 识别引擎单独一个缓存，升版不清，避免每次部署都重下 6.8MB */
var VERSION = 'satmath-71346cdecc85';
/* 弱网首字延迟（2026-11-30 iPad 白屏事故）：原来导航请求只有「成功 / 失败」两条路，
   代理或 VPN 下 fetch 会挂几十秒不 reject，缓存里明明有整页却只能干等 → 纯白屏。
   现在：有缓存的最多等 NAV_TIMEOUT 就先拿缓存顶上，后台那次 fetch 不影响——它回来照样写进缓存。 */
var NAV_TIMEOUT = 3500;

/* 从本 SW 自身路径推导站点基路径（兼容 GitHub Pages 子路径，如 /SAT-Math/） */
var BASE = self.location.pathname.replace(/\/sw\.js$/, '/');

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return c.addAll([BASE + 'drill.html', BASE + 'exam.html', BASE + 'wrong.html'])
        /* 预热失败绝不能拖住新版本上岗：弱网/代理下三个页面随便挂一个，
           addAll 就 reject，整个 install 失败 → 旧 SW（死等网络那版）继续服役，白屏修不掉。
           预热只是加速度，不是前提；漏掉的页面下次访问走 networkFirst 照样会进缓存。 */
        .catch(function () {});
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  /* activateWarmRemoved —— 不要在这里无条件 warmOcr()。
     SW 是全站的：开 index / history / jiangyi 任何一页都会激活它，等于每个用户
     首屏后台都在拉 5.4MB 识别引擎（内核 3.9MB + 语言包 1.34MB），和首屏资源抢带宽，
     而绝大多数人从不点"图片识别导入"。实测服务端日志：改前 index 60s 内 4 个
     tesseract 请求，改后 0 个。预热只留给真正需要的页面：wrong.html 引入的
     image-import.js 有 autoPrewarmOnLoad（页面加载即调度，saveData 跳过），
     错题页体验不变；下面的 'warm-ocr' message 通道也保留，页面可主动要求预热。 */
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== ENGINE_CACHE; }).map(function (k) {
        return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
  /* 升版时把"开着但没刷新"的错题页拉一次新版：改的东西推上去了，
     用户那个标签页却还在跑几小时前的旧代码——识别面板就在这一页，最容易中招。 */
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
      } catch (err) {}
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

  /* 跨源：仅 CDN 兜底做 SWR，其余（API）交给浏览器默认行为 = 网络直连，绝不缓存 */
  if (url.origin !== self.location.origin) {
    if (/\.(jsdelivr|unpkg)\.com$/.test(url.hostname)) {
      e.respondWith(swr(req));
    }
    return;
  }

  /* 同源导航：network-first，离线回退。
     只回退到「用户点开的那个页面」；没缓存过的页（如首次打开讲义 / 记录）
     不要偷偷塞一个 drill.html 冒充，给一张明确的离线说明页。 */
  if (req.mode === 'navigate') {
    var page = url.pathname.split('/').pop() || 'index.html';
    var fallback = (page === 'index.html' || page === 'drill.html' || page === 'exam.html' || page === 'wrong.html')
      ? BASE + (page === 'index.html' ? 'drill.html' : page)
      : null;
    e.respondWith(networkFirst(req, fallback));
    return;
  }

  /* 答案云端备份模块（answer-cloud.js）：修复频繁、体积小，但页面上的 ?v=
     往往还是上一版令牌（没法每次单独为它改五页），cache-first 会把旧代码钉死。
     这个文件名一律走网络，离线才回缓存。 */
  if (/\/answer-cloud\.js$/.test(url.pathname)) {
    e.respondWith(networkFirst(req, null));
    return;
  }

  /* 版本化资源：cache-first */
  if (url.search.indexOf('v=') >= 0) {
    e.respondWith(cacheFirst(req));
    return;
  }

  /* 识别引擎（tesseract worker/内核/语言包，约 6.8MB）：cache-first 永久驻留。
     GitHub Pages 对这些文件只给 max-age=600，十分钟后浏览器就会重新下载，
     用户看到的就是"每次用都先等十几秒"。SW 缓存不看过期时间，下一份就一直在。
     只存这一套文件，别把整个 vendor/（含 pdf.js 等）都钉死，免得更新资源时被旧缓存挡住。 */
  if (/\/vendor\/tesseract\//.test(url.pathname)) {
    e.respondWith(cacheFirstIn(ENGINE_CACHE, req));
    return;
  }

  /* 其余大件静态资源：stale-while-revalidate */
  if (/(\/images\/|\/fonts\/|\/vendor\/)/.test(url.pathname)) {
    e.respondWith(swr(req));
    return;
  }

  /* 其余同源：network-first 兜底 */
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
  /* 两种收敛：网络先回来就用网络；NAV_TIMEOUT 内没回来但缓存有货，就先给缓存。
     缓存是空的（首次访问）时超时那一支不会 settle，等于老老实实等网络。 */
  return Promise.race([
    net,
    new Promise(function (resolve) {
      setTimeout(function () {
        cached.then(function (m) { if (m) resolve(m); });
      }, NAV_TIMEOUT);
    })
  ]).catch(function () {
    return cached.then(function (m) { return m || offlineNotice(); });
  });
}

/* 离线且这页从未缓存过：说清楚，不拿别的页面顶包。 */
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

/* 首次上云后的「钥匙提示」：由 SW 往 HTML 里注入一个小脚本，
   不必改六个页面、也不必动 167KB 的主模块——那些文件的 ?v= 还被缓存钉着。 */
function injectKeycard(res) {
  try {
    if (!res || !res.ok) return res;
    var ct = res.headers.get('content-type') || '';
    if (ct.indexOf('text/html') < 0) return res;
    return res.text().then(function (t) {
      if (t.indexOf('keycard.js') >= 0) return new Response(t, { status: res.status, headers: res.headers });
      t = t.replace(/<\/body>/i, '<script src="' + BASE + 'keycard.js?v=kc1" defer></script></body>');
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
