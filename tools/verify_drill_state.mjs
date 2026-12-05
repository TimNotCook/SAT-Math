#!/usr/bin/env node
/* tools/verify_drill_state.mjs — 做题页答案/光标持久化冒烟（只动浏览器 localStorage）
 *
 * 覆盖「输入了但判分说没答」这类投诉最常见的两个断点：
 *   1. 选完选项翻到下一题再翻回来，选中态还在
 *   2. 刷新页面后题号回到原题、选中态还在
 *   3. 刷题页 390 宽无横向溢出、全程无 JS 异常
 *
 * 用法：
 *   node tools/verify_drill_state.mjs
 *   node tools/verify_drill_state.mjs --base https://timnotcook.github.io/SAT-Math
 */
import { spawn } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve, join } from 'path';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = resolve(argVal('--out', '/tmp/exam-proof'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!BASE) {
  const srv = await startStaticServer(ROOT, { mark: '.verify-drill-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); };

const CDP = 9900 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tempProfile('drill-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
const send = (method, params = {}) => new Promise((r) => {
  const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000);
});
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const goto = async (u, w = 4500) => { await send('Page.navigate', { url: u }); await sleep(w); };
/* SW 换版本后首次要重下题库（730KB）和文本（444KB），固定 sleep 会读到空页并假红；
   改成轮询等题目真正渲染出来。 */
const waitFor = async (expr, timeoutMs = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await ev(expr)) return true;
    await sleep(500);
  }
  return false;
};
const state = `(function(){
  var t=(document.body.innerText||'').replace(/\\s+/g,' ');
  /* 中文界面是「第 3 / 22 题」，窄屏/英文界面只剩「3 / 22」——两种都要认。 */
  var m=t.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*题/) || t.match(/(\\d+)\\s*\\/\\s*(\\d+)/);
  var chs=Array.prototype.slice.call(document.querySelectorAll('.drill-choice'));
  var sel=chs.filter(function(c){return c.getAttribute('aria-pressed')==='true'}).map(function(c){return c.getAttribute('data-choice')});
  return {q:m?parseInt(m[1],10):null, choices:chs.length, selected:sel};
})()`;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });

await goto(`${BASE}/drill.html?sec=1.1`, 2000);
await waitFor(`document.querySelectorAll('.drill-choice').length>=4`);
const first = await ev(state);
check('做题页第 1 题渲染出选项', first?.q === 1 && first?.choices >= 4, JSON.stringify(first));

const clicked = await ev(`(function(){var c=document.querySelectorAll('.drill-choice')[1];if(!c)return null;c.click();return c.getAttribute('data-choice')})()`);
await sleep(600);
const afterClick = await ev(state);
check('点选项后选中态生效', afterClick?.selected?.length === 1 && afterClick.selected[0] === clicked, JSON.stringify(afterClick));

await ev(`document.getElementById('btnNext').click()`);
await sleep(900);
const on2 = await ev(state);
check('点下一题推进到第 2 题', on2?.q === 2, JSON.stringify(on2));

await ev(`document.getElementById('btnPrevious').click()`);
await waitFor(`document.querySelectorAll('.drill-choice').length>=4`, 5000);
await sleep(300);
const back1 = await ev(state);
check('翻回第 1 题时选中态还在', back1?.q === 1 && back1?.selected?.[0] === clicked, JSON.stringify(back1));

/* 裸 CDP 的 Page.reload 会重走 SW 安装、重新拉 1.2MB 题库，5s 常态不够；
   改导航到当前地址（等价刷新）并给足 12s。 */
await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.1` });
await waitFor(`document.querySelectorAll('.drill-choice').length>=4`, 12000);
const afterReload = await ev(state);
check('刷新后仍在第 1 题且选中态保留',
  afterReload?.q === 1 && afterReload?.selected?.[0] === clicked, JSON.stringify(afterReload));

const ovf = await ev(`(function(){return document.documentElement.scrollWidth - document.documentElement.clientWidth})()`);
check('390 宽无横向溢出', (ovf ?? 1) <= 1, `ovf=${ovf}`);
check('全程无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));

const passed = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'drill-state.json'), JSON.stringify(results, null, 1));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
if (server) server.stop();
process.exit(passed === results.length ? 0 : 1);
