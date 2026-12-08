#!/usr/bin/env node
/* tools/verify_font_scale.mjs — 字号缩放下的视口贴合验收
 *
 * 回归背景：prefs 选「小」时 body{zoom:.92}，答题页应用壳的 100dvh
 * 只有 699 视觉像素，底栏下面露出 61px 空带；offline/recover 两个自包含
 * 页面更短，body 只画到 645/626。此脚本在真实 Chromium 里量：
 *   1) 390×760 小字号：答题页 body 与底栏都必须贴到 760；
 *   2) 320×568 小字号：答题页同样贴底，不能只对大屏生效；
 *   3) offline/recover 在 normal / small / large：整页背景必须铺满视口，
 *      不能只画到内容高度，也不能被 zoom 撑出多余空带；
 *   4) 大字号答题页：底栏仍在视口内，不能被放大顶出屏幕；
 *   5) 全部场景无横向溢出。
 * 用法：node tools/verify_font_scale.mjs [--base URL]
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { startStaticServer } from './lib/serve.mjs';
import { CHROME, tempProfile } from './lib/chrome.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
let BASE = flag('--base') || process.env.BASE || '';
let server = null;
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify_font_scale-marker' }); BASE = server.base; }
BASE = BASE.replace(/\/+$/, '');
setTimeout(() => { console.error('[timeout] font-scale 验收超过 90s'); process.exit(2); }, 90000).unref();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };
const CDP = 9720 + Math.floor(Math.random() * 80);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('vfs-')}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);
for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {} await sleep(200); }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let mid = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.error ? { error: m.error } : (m.result || {})); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
const goto = async url => { await send('Page.navigate', { url }); for (let i = 0; i < 100; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; } };

async function measure(page, scale, w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  /* 先在轻量页写下偏好，再直接打开目标页：测的是「已有小/大字号偏好时首屏」，
     不依赖 Page.reload({ignoreCache:true})（线上 recover 用 ignoreCache 重载时
     Chromium 会卡在 readyState=interactive，是测试器自身的假挂起）。 */
  await goto(`${BASE}/404.html`);
  await ev(`localStorage.setItem('tdsat_prefs_v1', JSON.stringify({fontScale:${JSON.stringify(scale)}}))`);
  await goto(`${BASE}/${page}`);
  /* 首屏数据加载完成后 footer 才出现；等它真实有高度再量，避免线上首屏抖动把验收判红。 */
  for (let i = 0; i < 40; i++) {
    if (await ev(`(()=>{const f=document.querySelector('.drill-footer')||document.querySelector('.aux-legal');return !!f&&f.getBoundingClientRect().height>0})()`)) break;
    await sleep(100);
  }
  await sleep(350);
  return ev(`(()=>{const b=document.body;const f=document.querySelector('.drill-footer')||document.querySelector('.aux-legal');const r=f&&f.getBoundingClientRect();
    return {innerH:innerHeight, bodyH:Math.round(b.getBoundingClientRect().height), scrollH:document.documentElement.scrollHeight,
      footerTop:r?Math.round(r.top):null, footerBottom:r?Math.round(r.bottom):null,
      zoom:getComputedStyle(b).zoom, overflowX:document.documentElement.scrollWidth>innerWidth+1}})()`);
}

await send('Page.enable'); await send('Runtime.enable');
/* 1) 小字号答题页：390×760 与 320×568 都必须把底栏贴到视口底 */
for (const [w, h] of [[390, 760], [320, 568]]) {
  const m = await measure('drill.html?sec=1.1&i=1', 'small', w, h);
  const tag = `${w}×${h} 小字号答题页`;
  if (!m) { bad(`${tag} 读不到布局`); continue; }
  if (Math.abs(m.innerH - h) <= 1) ok(`${tag} 视口=${h}`);
  else bad(`${tag} 视口异常 ${m.innerH}`);
  if (m.bodyH >= m.innerH - 1) ok(`${tag} body 贴底 ${m.bodyH}/${m.innerH}`); else bad(`${tag} body 悬空 ${m.bodyH}/${m.innerH}`);
  if (m.footerBottom >= m.innerH - 1 && m.footerBottom <= m.innerH + 1) ok(`${tag} 底栏贴底 ${m.footerBottom}`);
  else bad(`${tag} 底栏位置异常 ${m.footerBottom}/${m.innerH}`);
  if (m.footerTop != null && m.footerTop > 0) ok(`${tag} 底栏在视口内`); else bad(`${tag} 底栏不可见 top=${m.footerTop}`);
  if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);
}

/* 2) 两个自包含短页：normal / small / large 整页背景都必须铺满视口。
     2026-12-08 实测 normal 只有 701/680px，视口下方露 59/80px 深色 html 带。 */
for (const page of ['offline.html', 'recover.html']) {
  for (const [scale, tag] of [['normal', '正常'], ['small', '小字号'], ['large', '大字号']]) {
    const m = await measure(page, scale, 390, 760);
    if (!m) { bad(`${page} ${tag}读不到布局`); continue; }
    if (m.bodyH >= m.innerH - 1) ok(`${page} ${tag} body 覆盖视口 ${m.bodyH}/${m.innerH}`); else bad(`${page} ${tag} body 悬空 ${m.bodyH}/${m.innerH}`);
    if (!m.overflowX) ok(`${page} ${tag}无横向溢出`); else bad(`${page} ${tag}横向溢出`);
  }
}

/* 3) 大字号答题页：底栏仍要完整留在视口内，不能被放大顶出去 */
{
  const m = await measure('drill.html?sec=1.1&i=1', 'large', 390, 760);
  const tag = '390×760 大字号答题页';
  if (!m) bad(`${tag} 读不到布局`);
  else {
    if (m.bodyH >= m.innerH - 1) ok(`${tag} body 覆盖视口 ${m.bodyH}/${m.innerH}`); else bad(`${tag} body 不足 ${m.bodyH}/${m.innerH}`);
    if (m.footerBottom >= m.innerH - 1 && m.footerBottom <= m.innerH + 1) ok(`${tag} 底栏贴底 ${m.footerBottom}`); else bad(`${tag} 底栏位置异常 ${m.footerBottom}/${m.innerH}`);
    if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);
  }
}

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：字号缩放视口贴合');
process.exit(0);
