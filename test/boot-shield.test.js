/* 白屏兜底回归（2026-11-30 iPad Safari 纯白屏事故）。
 * 现场：地址栏 timnotcook.github.io，整页全白，只剩 Safari 那条蓝色进度条在走。
 * 成因链：入口三跳（根 → /SAT-Math/ → drill.html）每跳都要等 GitHub Pages 首字节，
 *         iPad 开着代理时单跳可以挂十几秒；而 head 里 i18n.js 是同步阻塞，
 *         只要它的请求挂住，body 连一个字节都不渲染 —— 用户看到的就是纯白。
 *         SW 导航又是"有缓存也死等网络"，缓存自愈能力在弱网下等于没有。
 * 本文件把三条护栏锁住：① head 不再同步阻塞；② 任何异常/超时都要有可读提示和重试入口；
 *                     ③ SW 导航有超时回落。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('做题页 head 不再同步阻塞：i18n.js 走 defer', () => {
  const html = read('drill.html');
  const head = html.slice(0, html.indexOf('</head>'));
  const blocking = [...head.matchAll(/<script\s+src="([^"]+)"[^>]*>/g)]
    .filter((m) => !/defer|async/.test(m[0]));
  const names = blocking.map((m) => m[1].split('?')[0]);
  assert.deepStrictEqual(names, [], 'head 里不能再有同步脚本：iPad 弱网下任何一个请求挂住都会让 body 不渲染，全部走 defer');
});

test('做题页有 bootShield：脚本失败 / 启动抛错 / 超时都有提示与重试', () => {
  const html = read('drill.html');
  assert.ok(html.includes('bootShield'), '缺少 bootShield 内联兜底');
  assert.ok(html.includes('unhandledrejection'), '缺少未处理 Promise 兜底');
  assert.ok(html.includes("addEventListener('error'"), '缺少脚本错误监听');
  assert.ok(html.includes('清缓存重试'), '缺少清缓存重试入口');
  assert.ok(/getRegistrations/.test(html) && /caches\.delete/.test(html), '清缓存重试必须注销 SW 并清 Cache');
  assert.ok(html.includes('top:50%;bottom:auto;transform:translateY(-50%)'), '启动失败提示应居中，不要贴在底部留一大片空白');
  assert.ok(/s >= 8/.test(html) && /s >= 22/.test(html), '缺少 8s / 22s 两档慢网提示');
});

test('bootShield 是 ES5，跑在老 Safari 上也不能因为语法炸掉', () => {
  const html = read('drill.html');
  const inline = html.slice(html.indexOf('/* bootShield'), html.indexOf('</script>', html.indexOf('/* bootShield')));
  assert.ok(inline.length > 1200, 'bootShield 代码没被截断');
  assert.ok(!/=>/.test(inline), 'bootShield 里不允许出现箭头函数');
  assert.ok(!/\?\./.test(inline), 'bootShield 里不允许出现可选链');
  assert.ok(!/`/.test(inline), 'bootShield 里不允许出现模板字符串');
  assert.ok(!/\blet\b|\bconst\b/.test(inline), 'bootShield 里不允许出现 let/const');
});

test('做题页自带静态占位，HTML 一到就不是纯白', () => {
  /* 2026-12-06：原来这里是 #drillLoading 一句「正在载入题库…」，但 5 个业务页
     已经内联了全屏骨架（#tdBootSkeleton，fixed 覆盖 + 底色），那句占位被骨架
     完整盖住，只在骨架 350ms 后才现身的间隙里闪一下——两层等待 UI 违背
     「叠层只留一层」。删掉占位，保留更早出现、带超时重载的骨架。 */
  const html = read('drill.html');
  assert.ok(/id="tdBootSkeleton"/.test(html), '缺少内联首屏骨架（底色 + 一行字）');
  assert.ok(html.indexOf('id="tdBootSkeleton"') < html.indexOf('id="selectView"'), '首屏骨架必须排在各视图之前');
  for (const f of ['drill.html', 'exam.html', 'history.html', 'jiangyi.html', 'wrong.html']) {
    const page = read(f);
    assert.ok(page.includes('id="tdBootSkeleton"'), f + ' 缺内联骨架');
    /* 2026-12-06：门控 CSS 把骨架后代的 display 都 revert 时，必须再用
       `#tdBootSkeleton [hidden]` 把隐藏块压回 none；否则 .tdbs-slow[hidden]
       的「网络比平时慢」会在首帧露出来，正常网速也被判成故障。 */
    assert.ok(page.includes('#tdBootSkeleton *{display:revert'), f + ' 骨架门控缺少基础 revert');
    assert.ok(page.includes('#tdBootSkeleton [hidden]{display:none'), f + ' 骨架门控必须显式隐藏 [hidden] 子块');
    /* 2026-12-06：CSP 的 script-src-attr 'none' 禁止内联 onerror/onload。
       放行改由 styles-loader.js 的 load/error 监听 + 4 秒兜底接管。 */
    assert.ok(page.includes('data-td-async-style'), f + ' 异步样式缺 data-td-async-style');
    assert.ok(page.includes('styles-loader.js'), f + ' 缺 styles-loader.js');
  }
  assert.ok(read('boot-skeleton.js').includes("if (gated) document.documentElement.classList.remove('td-preload')"), '骨架看见正文才撤门控');
  const loader = read('styles-loader.js');
  assert.ok(loader.includes("addEventListener('error'"), 'styles-loader 必须处理 CSS 加载失败');
  assert.ok(loader.includes('4000'), 'styles-loader 必须有 4 秒兜底放行');
  /* CSS 正常 load 只切 media，不能顺带撤 td-preload：门控要等正文就绪，
     否则骨架还在、正文已放行，讲义板/短页会被后到的列表推走（CLS）。 */
  const showFn = loader.slice(loader.indexOf('function show'), loader.indexOf('function fail'));
  assert.ok(!showFn.includes("classList.remove('td-preload')"), 'styles-loader 正常 load 不得抢撤 td-preload');
  const fallback = loader.slice(loader.indexOf('setTimeout'));
  assert.ok(!fallback.includes("classList.remove('td-preload')"), '4 秒兜底只切样式，不得抢撤 td-preload');
});

test('SW 导航有超时回落：缓存有货就不许干等网络', () => {
  const sw = read('sw.js');
  assert.ok(/var NAV_TIMEOUT = \d+;/.test(sw), '缺少 NAV_TIMEOUT 常量');
  assert.ok(sw.includes('Promise.race'), 'networkFirst 没用 Promise.race 做超时竞速');
  const fn = sw.slice(sw.indexOf('function networkFirst'));
  const body = fn.slice(0, fn.indexOf('\n}') + 2);
  assert.ok(body.includes('cached'), 'networkFirst 里缺少缓存分支');
  assert.ok(body.includes('.catch('), 'networkFirst 少了下线兜底');
});

test('离线不当场等网络：导航 1 秒内回落，资源请求必须带超时', () => {
  const sw = read('sw.js');
  const nav = Number((sw.match(/var NAV_TIMEOUT = (\d+);/) || [])[1]);
  assert.ok(nav > 0 && nav <= 1000, 'NAV_TIMEOUT 必须 <= 1000ms，不能每翻一页干等 2.8 秒');
  const navFn = sw.slice(sw.indexOf('function networkFirst'));
  const navBody = navFn.slice(0, navFn.indexOf('\n}') + 2);
  /* navigator.onLine=false 时连网络请求都不该发，直接回缓存。 */
  assert.ok(navBody.includes('if (isOffline())'), 'networkFirst 缺明确离线直回缓存');
  const swrFn = sw.slice(sw.indexOf('function swr'), sw.indexOf('function missingAsset'));
  assert.ok(swrFn.includes('timedFetch(req'), 'swr 缺带超时请求，弱网会一直挂着');
  assert.ok(swrFn.includes('if (isOffline()) return missingAsset(req)'), 'swr 离线短路必须带上请求，否则只能给空体 504（审计 03-001）');
  assert.ok(!sw.includes('function cacheFirstIn'), 'OCR 专用 cacheFirstIn 已随本地识别一起移除，不要留死函数');
});

test('SW install 预热失败不能拖住新版本上岗', () => {
  const sw = read('sw.js');
  const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
  /* 逐页抓 + 单请求超时：addAll 是全有或全无，Safari 上任意一个页面
     卡住会让整个 install 挂起，比 catch 更糟。 */
  assert.ok(!install.includes('addAll('), 'install 里不要再用全有或全无的 addAll');
  assert.ok(install.includes('mapLimit(CORE_PAGES'), 'install 必须逐页缓存 CORE_PAGES');
  assert.ok(install.includes('cacheOne'), 'install 必须走带超时的 cacheOne');
  assert.ok(install.includes('inheritPrevious(c)'), 'install 必须先继承上一版完整缓存，弱网更新不能把离线包打成缺页');
  assert.ok(install.includes('skipWaiting'), 'install 必须 skipWaiting，否则新版本要等所有标签页关掉才上岗');
});

test('SW 安装缓存复用首屏已下载资源，不重复走网络', () => {
  const sw = read('sw.js');
  const fn = sw.slice(sw.indexOf('async function cacheOne'), sw.indexOf('function notify('));
  /* 2026-12-07：首访 Promise 实测 SW 安装把页面刚下过的 32 个 CSS/JS/题库
     又用 cache:'reload' 拉了一遍（105 次请求 / 73 个唯一地址），弱网下就是
     首屏已经出来、按钮还在抢带宽。所有缓存地址都带 ?v=ASSET_VERSION，内容
     一变 URL 就变，所以 force-cache 不会拿到旧版本，只会复用浏览器刚取到的副本。 */
  assert.ok(fn.includes("cache: 'force-cache'"), 'cacheOne 必须复用 HTTP 缓存，避免首访重复下载');
  assert.ok(!fn.includes("cache: 'reload'"), 'cacheOne 不得用 reload 强制重下首屏资源');
  assert.ok(fn.includes("'v=' + ASSET_VERSION"), 'cacheOne 必须按版本号取资源，force-cache 才安全');
});
