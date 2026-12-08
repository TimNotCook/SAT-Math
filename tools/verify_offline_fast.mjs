#!/usr/bin/env node
/* tools/verify_offline_fast.mjs — 断网后页面必须立刻从缓存起来，不能干等网络
 *
 * 契约：
 *   1. 联网打开一次，SW 接管并写满离线包；
 *   2. 切离线后重载做题页，3 秒内必须渲染出选项（旧版会停在「正在载入题库…」）；
 *   3. 离线切到错题页也必须能打开，而不是浏览器断网页。
 *
 * 用法：
 *   node tools/verify_offline_fast.mjs                      # 服务当前目录
 *   node tools/verify_offline_fast.mjs --site _site         # 服务构建产物（CI 用这个）
 *   node tools/verify_offline_fast.mjs --base http://127.0.0.1:8903
 */
import { spawn } from 'child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import path from 'node:path';
import { startStaticServer } from './lib/serve.mjs';

const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
/* 默认服务 cwd 只有在「源码树本身就是发布件」时才成立。真实发布件是 build_site.py
   产出的 _site（题库按单元切片、data/bank/*、离线清单指向切片）。2026-12-08 CI
   实测：拿源码树跑，SW 缓不到 data/bank 切片，断网重载永远等不到选项——
   本地却因为源码树上有整包 questions.js 兜底而假绿。所以显式给 --site。 */
const SITE_DIR = argVal('--site', '');
let server = null;
if (!BASE) {
  const root = SITE_DIR ? path.resolve(SITE_DIR) : process.cwd();
  const srv = await startStaticServer(root, { mark: '.verify-offline-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });

const CDP = 9200 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tempProfile('offline-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} };
process.on('exit', cleanup);

for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {}
  await sleep(250);
}
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') {
    errors.push((m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || '').slice(0, 160));
  }
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || {}); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++mid;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(method + ' timeout')); } }, 30000);
});
const ev = async (expression, timeout = 30000) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed');
  return r.result?.value;
};
const waitFor = async (expr, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await ev(expr, timeout)) return true; } catch (e) {}
    await sleep(100);
  }
  return false;
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.1&i=1` });
  await waitFor(`document.readyState === 'complete'`, 30000);
  await waitFor(`!!document.querySelector('#answerArea .drill-choice')`, 20000);
  await waitFor(`!!(navigator.serviceWorker && navigator.serviceWorker.controller)`, 40000);
  await waitFor(`(async function(){ var ks=await caches.keys(); if(!ks.length) return false;
    var c=await caches.open(ks.find(function(k){return !/engine/.test(k);})); return (await c.keys()).length >= 45; })()`, 40000);
  const warm = await ev(`(async function(){ var ks=await caches.keys();
    var c=await caches.open(ks.find(function(k){return !/engine/.test(k);}));
    return { caches:ks, entries:(await c.keys()).length, controlled:!!navigator.serviceWorker.controller }; })()`);
  /* #139 删掉 4 个空壳脚本后核心包从 45 降到 41；门槛跟着真实清单走，别把「缓存成功」误判成失败。 */
  check('首次联网后 SW 接管并缓存核心包', warm && warm.controlled && warm.entries >= 40, JSON.stringify(warm));

  /* 装包（install）只预缓存 CORE 清单，题库切片要用户点「补全离线包」才会下来——
     2026-12-08 CI 就是在这里假红的：缓存 85 项但 hasU1=false，断网重载自然等不到题。
     真正的用户路径是先补全再断网，所以这里照离线页发同一条 warm-offline，
     等到 u1 切片真的进缓存再往下测。 */
  await ev(`(function(){ var sw=navigator.serviceWorker.controller;
    if (sw) sw.postMessage({type:'warm-offline'}); return !!sw; })()`);
  const packFull = await waitFor(`(async function(){ var ks=await caches.keys();
    var has=false, n=0;
    for (var k of ks){ if(/engine/.test(k)) continue; var c=await caches.open(k); var rs=await c.keys();
      n+=rs.length; rs.forEach(function(r){ if(/data\\/bank\\/u1\\.js/.test(r.url)) has=true; }); }
    return has && n >= 40; })()`, 90000);
  const packDiag = await ev(`(async function(){ var ks=await caches.keys(); var n=0,has=false;
    for (var k of ks){ if(/engine/.test(k)) continue; var c=await caches.open(k); var rs=await c.keys();
      n+=rs.length; rs.forEach(function(r){ if(/data\\/bank\\/u1\\.js/.test(r.url)) has=true; }); }
    return JSON.stringify({entries:n,hasU1:has}); })()`).catch(() => 'diag-fail');
  check('补全离线包后题库切片进缓存', packFull, packDiag);

  /* 断网。旧实现里 navigation 还等 2.8s，资源 fetch 没有超时，会一直卡住。 */
  await send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1, connectionType: 'none'
  });
  const t0 = Date.now();
  await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.1&i=1` }).catch(() => {});
  const rendered = await waitFor(`(function(){ var q=document.querySelector('#answerArea .drill-choice');
    return !!q && document.getElementById('questionView').hidden === false; })()`, 10000);
  const ms = Date.now() - t0;
  /* 2026-12-08 CI 在 _site 上仍红：rendered=false 10s，本地 4/4。失败信息只说
     「没渲染」，看不出到底是没拿到 HTML、没拿到题库切片，还是题库到了但没画。
     把标题 / 正文开头 / 缓存里有没有 u1 切片一起带出来。 */
  const diag = rendered ? '' : await ev(`(async function(){
    var ks=await caches.keys(), n=0, bank=false;
    for (var k of ks){ var c=await caches.open(k); var rs=await c.keys();
      if(/engine/.test(k)) continue; n+=rs.length;
      rs.forEach(function(r){ if(/data\\/bank\\/u1\\.js/.test(r.url)) bank=true; }); }
    return JSON.stringify({title:document.title,body:(document.body&&document.body.innerText||'').replace(/\\s+/g,' ').slice(0,70),
      caches:ks.length, entries:n, hasU1:bank});
  })()`).catch(() => 'diag-fail');
  check('离线重载 3 秒内渲染出题目', rendered && ms < 3000, `rendered=${rendered} ${ms}ms ${diag}`);

  const t1 = Date.now();
  await send('Page.navigate', { url: `${BASE}/wrong.html` }).catch(() => {});
  const wrong = await waitFor(`document.readyState === 'complete' && /错题回顾/.test(document.title)`, 10000);
  const ms2 = Date.now() - t1;
  check('离线切错题页不被浏览器断网页拦住', wrong && ms2 < 3000, `wrong=${wrong} ${ms2}ms`);

  check('全程无 JS 异常', errors.length === 0, errors.join(' | '));
} catch (err) {
  check('离线验收脚本执行失败', false, String(err && err.message || err));
} finally {
  try { ws.close(); } catch (e) {}
  cleanup();
  if (server) { try { server.stop(); } catch (e) {} }
}

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ' — ' + r.detail}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
