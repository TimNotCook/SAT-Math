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
  assert.deepStrictEqual(names, ['big-store.js', 'theme.js'], 'head 里只允许 big-store.js（异步仓库启动）和 theme.js（避免主题闪烁）同步，其余必须 defer');
});

test('做题页有 bootShield：脚本失败 / 启动抛错 / 超时都有提示与重试', () => {
  const html = read('drill.html');
  assert.ok(html.includes('bootShield'), '缺少 bootShield 内联兜底');
  assert.ok(html.includes('unhandledrejection'), '缺少未处理 Promise 兜底');
  assert.ok(html.includes("addEventListener('error'"), '缺少脚本错误监听');
  assert.ok(html.includes('清缓存重试'), '缺少清缓存重试入口');
  assert.ok(/getRegistrations/.test(html) && /caches\.delete/.test(html), '清缓存重试必须注销 SW 并清 Cache');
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
  const html = read('drill.html');
  assert.ok(/id="drillLoading"/.test(html), '缺少「正在载入题库…」静态占位');
  assert.ok(html.indexOf('id="drillLoading"') < html.indexOf('id="selectView"'), '静态占位必须排在各视图之前');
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

test('SW install 预热失败不能拖住新版本上岗', () => {
  const sw = read('sw.js');
  const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
  assert.ok(/addAll\([\s\S]*?\.catch\(/.test(install), 'install 里 addAll 必须 catch：弱网下预热随便挂一个页面就会让新 SW 装不上，旧版（死等网络那版）继续服役，白屏修不掉');
  assert.ok(install.includes('skipWaiting'), 'install 必须 skipWaiting，否则新版本要等所有标签页关掉才上岗');
});
