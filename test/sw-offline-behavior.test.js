'use strict';
/* sw.js 的真实行为：把 Service Worker 装进 vm，用假 caches/fetch 跑 install 与
   fetch 分支，断言「离线下怎么回、网络挂了多久回退、缓存里坏 HTML 会不会端出去、
   清单缺失时敢不敢接管」。以前这些是 grep 源码里的字符串，改个变量名就绿了。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadSw, makeRequest, makeResponse } = require('./lib/sw-harness');

/* 缓存桶名从装具里拿：装具在 lib 里读 sw.js，本文件不碰源码文本，
   这样它是纯行为测试，不会回到「静态断言」那一桶里。 */
const VERSION = loadSw({}).ctx.VERSION;

async function seed(name, entries) {
  /* 直接往缓存桶里塞内容：模拟「上次已经缓存好」的现场 */
  const { caches } = loadSw({});
  const c = await caches.api.open(name);
  for (const [url, body] of Object.entries(entries)) {
    await c.put(url, makeResponse(body));
  }
  return c;
}

function withSeed(sw, seedFn) {
  return seedFn(sw);
}

test('明确离线时的导航：一个网络请求都不发，直接回缓存', async () => {
  const sw = loadSw({ online: false });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.html', makeResponse('CACHED-DRILL'));

  const res = await sw.fireFetch(makeRequest('/drill.html', { mode: 'navigate' }));
  assert.equal(await res.text(), 'CACHED-DRILL', '离线导航没回缓存');
  assert.equal(sw.calls.length, 0, '离线还发了网络请求');
});

test('在线但网络挂住：250ms 量级就回缓存，不让每次翻页干等', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => new Promise(() => {}) });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/history.html', makeResponse('CACHED-HISTORY'));

  const t0 = Date.now();
  const res = await sw.fireFetch(makeRequest('/history.html', { mode: 'navigate' }));
  const elapsed = Date.now() - t0;
  assert.equal(await res.text(), 'CACHED-HISTORY');
  assert.ok(elapsed < 1500, `回退太慢：${elapsed}ms`);
});

test('没有缓存且网络请求失败：给离线说明页，而不是挂死或空体', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => Promise.reject(new Error('offline')) });
  const res = await sw.fireFetch(makeRequest('/terms.html', { mode: 'navigate' }));
  const body = await res.text();
  assert.ok(res.status < 500 || res.status === 503, '离线说明页状态码异常：' + res.status);
  assert.match(body, /offline\.html/, '离线说明页没有可点的入口');
  assert.ok(body.length > 200, '离线说明页几乎为空');
});

test('网络正常时返回网络响应，并把副本写回缓存', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => Promise.resolve(makeResponse('FRESH')) });
  const res = await sw.fireFetch(makeRequest('/wrong.html', { mode: 'navigate' }));
  assert.equal(await res.text(), 'FRESH');
  await new Promise((r) => setTimeout(r, 60));
  const c = await sw.caches.api.open(VERSION);
  const cached = await c.match('https://sat.test/wrong.html');
  assert.ok(cached, '新鲜响应没有写回缓存');
});

test('缓存里躺着冲突标记的半截 HTML：不许端给用户', async () => {
  const sw = loadSw({ online: false });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.html', makeResponse('<<<<<<< HEAD\nbroken page'));

  /* drill.html 自己的回退页就是它自己：坏副本删掉后应当给离线说明页，
     绝不能把带冲突标记的半截 HTML 端出去。 */
  const res = await sw.fireFetch(makeRequest('/drill.html', { mode: 'navigate' }));
  const body = await res.text();
  assert.doesNotMatch(body, /<<<<<<< HEAD/, '把坏部署的 HTML 端给了用户');
  assert.match(body, /offline\.html/, '坏副本没有退到离线说明页');

  /* 坏副本要被清掉，下次不再反复命中 */
  const c2 = await sw.caches.api.open(VERSION);
  assert.equal(await c2.match('https://sat.test/drill.html'), undefined, '坏副本还留在缓存里');
});

test('离线请求未缓存的脚本：503 + 缺失标记，并通知页面哪一支没下来', async () => {
  const sw = loadSw({ online: false });
  const res = await sw.fireFetch(makeRequest('/jiangyi-page.js?v=abc', { destination: 'script' }));
  assert.equal(res.status, 503);
  assert.equal(res.headers['X-TD-Missing'], '1');
  const body = await res.text();
  assert.match(body, /td:asset-missing/, '缺失脚本没有派发事件，页面无从提示');
  assert.match(body, /jiangyi-page\.js/, '缺失脚本的地址没带上');
});

test('install 拿不到清单：不接管（skipWaiting 不调），并留半成品标记', async () => {
  const sw = loadSw({
    online: true,
    fetchImpl: (req) => {
      const url = req && req.url || '';
      if (url.indexOf('offline-manifest.json') >= 0) return Promise.reject(new Error('offline'));
      return Promise.resolve(makeResponse('ok'));
    },
  });
  const { threw } = await sw.runInstall();
  assert.equal(threw, null, 'install 不该抛：抛了 SW 就装不上');
  assert.equal(sw.state.skippedWaiting, false, '清单缺失也 skipWaiting 了，半成品会顶掉能用的旧包');
  const keys = await sw.cacheContents(VERSION);
  assert.ok(keys.some((k) => k.indexOf('__offline-incomplete__') >= 0), '没留半成品标记');
});

test('install 有个别页面抓失败：不抛、不冒充完整包，其余照常入缓存', async () => {
  const sw = loadSw({
    online: true,
    fetchImpl: (req) => {
      const url = req && req.url || '';
      if (url.indexOf('exam.html') >= 0) return Promise.reject(new Error('timeout'));
      return Promise.resolve(makeResponse('ok'));
    },
  });
  const { threw } = await sw.runInstall();
  assert.equal(threw, null, '单个页面失败把整个 install 拖挂了（addAll 语义）');
  const keys = await sw.cacheContents(VERSION);
  assert.ok(keys.some((k) => k.indexOf('drill.html') >= 0), '其它页面没进缓存');
  assert.ok(!keys.some((k) => k.indexOf('__offline-core__') >= 0), '缺页还打了「完整包」标记');
});

test('install 缓存资源走 force-cache，复用首屏刚下过的副本', async () => {
  const sw = loadSw({ online: true });
  await sw.runInstall();
  const assetCall = sw.calls.find((c) => /\/drill\.js\?v=/.test(c.url));
  assert.ok(assetCall, 'install 没有抓 drill.js');
  assert.equal(assetCall.init.cache, 'force-cache', 'install 用 reload 重下了首屏资源');
  assert.match(assetCall.url, /v=/, '缓存地址没带版本号，force-cache 会拿到旧副本');
});

test('未缓存的静态资源：在线直接拿网络副本，请求带超时', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => Promise.resolve(makeResponse('NET-JS')) });
  const res = await sw.fireFetch(makeRequest('/figures.js', { destination: 'script' }));
  assert.equal(await res.text(), 'NET-JS');
  assert.equal(sw.calls.length, 1, '未缓存资源应请求一次网络');
  assert.ok(sw.calls[0].init.signal, '资源请求没带超时信号，弱网会一直挂着');
});

test('已有缓存副本：先给缓存，后台再把新副本换进去（stale-while-revalidate）', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => Promise.resolve(makeResponse('NET-NEW')) });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/figures.js', makeResponse('CACHED-OLD'));

  const waits = [];
  let responded = null;
  sw.listeners.fetch[0]({
    request: makeRequest('/figures.js', { destination: 'script' }),
    respondWith: (p) => { responded = p; },
    waitUntil: (p) => waits.push(p),
  });
  const res = await responded;
  assert.equal(await res.text(), 'CACHED-OLD', '有缓存时不先回缓存，用户要干等网络');
  await Promise.all(waits);
  const after = await c.match('https://sat.test/figures.js');
  assert.equal(await after.text(), 'NET-NEW', '后台没有把新副本换进缓存');
});

test('离线取未缓存 CSS：给可解析的占位样式，不是空体 504', async () => {
  const sw = loadSw({ online: false });
  const res = await sw.fireFetch(makeRequest('/styles.css?v=abc', { destination: 'style' }));
  assert.equal(res.status, 503);
  assert.equal(res.headers['X-TD-Missing'], '1');
  assert.match(String(res.headers['Content-Type']), /text\/css/, '离线 CSS 占位类型不对');
  assert.match(await res.text(), /td-asset-missing/, 'CSS 占位里没有缺失标记注释');
});

test('当前版本的带 ?v= 请求命中同版本无版本副本：不再等网络', async () => {
  const sw = loadSw({ online: true, fetchImpl: () => Promise.resolve(makeResponse('NET')) });
  const ver = sw.ctx.ASSET_VERSION;
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.js', makeResponse('CACHED-SAME-VERSION'));

  const res = await sw.fireFetch(makeRequest('/drill.js?v=' + ver, { destination: 'script' }));
  assert.equal(await res.text(), 'CACHED-SAME-VERSION', '同版本副本没被复用');
  assert.equal(sw.calls.length, 0, '同版本已在缓存里还发了网络请求');
});

test('index.html 没缓存时回退到 drill.html，不拿跳转页顶包', async () => {
  const sw = loadSw({ online: false });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.html', makeResponse('CACHED-DRILL'));

  const res = await sw.fireFetch(makeRequest('/index.html', { mode: 'navigate' }));
  assert.equal(await res.text(), 'CACHED-DRILL', 'index 没回退到做题页，断网进门就是白屏');
});

test('网络晚到的响应是半截 HTML：先校验，不许覆盖缓存里的好副本', async () => {
  const sw = loadSw({
    online: true,
    fetchImpl: () => Promise.resolve(makeResponse('<<<<<<< HEAD\nbroken deploy')),
  });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.html', makeResponse('GOOD-COPY'));

  const res = await sw.fireFetch(makeRequest('/drill.html', { mode: 'navigate' }));
  await res.text();
  await new Promise((r) => setTimeout(r, 80));
  const after = await c.match('https://sat.test/drill.html');
  assert.equal(await after.text(), 'GOOD-COPY', '半截 HTML 覆盖了能用的缓存副本');
});

test('离线说明页只列真有副本的入口，并给重试与离线包入口', async () => {
  const sw = loadSw({ online: false });
  const c = await sw.caches.api.open(VERSION);
  await c.put('https://sat.test/drill.html', makeResponse('CACHED-DRILL'));

  const res = await sw.fireFetch(makeRequest('/terms.html', { mode: 'navigate' }));
  const body = await res.text();
  assert.match(body, /下面这些页面已经缓存/, '没有区分可用入口');
  assert.match(body, /href="\/drill\.html"/, '有副本的做题页没给入口');
  assert.doesNotMatch(body, /href="\/wrong\.html"/, '没副本的页面也给了入口，点进去还是这张提示页');
  assert.match(body, /联网后重试/);
  assert.match(body, /offline\.html/);

  /* history/jiangyi 不在回退清单里：没副本就该是这张提示页，不能拿别的页顶包 */
  const hist = await sw.fireFetch(makeRequest('/history.html', { mode: 'navigate' }));
  const histBody = await hist.text();
  assert.doesNotMatch(histBody, /CACHED-DRILL/, 'history 被别的页面顶包了');
  assert.match(histBody, /还没有离线副本/);
});
