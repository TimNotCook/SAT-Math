#!/usr/bin/env node
/* tools/verify_wrong_link.mjs — 错题回顾「回到本题重练」闭环（只动浏览器 localStorage）
 *
 * 链路：做题页答错 → 交卷记错题 → 错题页卡片 → 点「回到本题重练」→ 落回原题号、
 * 保留原答案。任何一环断掉，学生都只能看到「有 1 道错题」却点不回去。
 *
 * 用法：
 *   node tools/verify_wrong_link.mjs
 *   node tools/verify_wrong_link.mjs --base https://timnotcook.github.io/SAT-Math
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
  const srv = await startStaticServer(ROOT, { mark: '.verify-wrong-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); };

const CDP = 9200 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tempProfile('wrong-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
const waitFor = async (expr, timeoutMs = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await ev(expr)) return true;
    await sleep(500);
  }
  return false;
};
const absHref = (href) => {
  if (/^https?:/.test(href)) return href;
  const clean = href.replace(/^\.\//, '');
  return `${BASE}/${clean}`;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });

/* 1. 故意答错第 1 题（1.1 第 1 题正确答案是 C，这里点 A） */
await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.1` });
await waitFor(`document.querySelectorAll('.drill-choice').length>=4`);
const picked = await ev(`(function(){var c=document.querySelector('.drill-choice[data-choice="A"]');if(!c)return null;c.click();return c.getAttribute('data-choice')})()`);
await sleep(600);
check('第一步：点错选项 A 生效', picked === 'A', `picked=${picked}`);

await ev(`document.getElementById('btnFinish').click()`);
await sleep(400);
await ev(`(function(){ var b=document.getElementById('btnCheckSubmit'); if(b) b.click(); })()`);
await waitFor(`document.getElementById('resultView').offsetParent!==null`, 15000);
const res = await ev(`(function(){var g=function(id){var e=document.getElementById(id);return e?e.textContent.trim():''};
  return {acc:g('resultAccuracy'), right:g('resultRight'), blank:g('resultBlank'), wrong:g('resultWrong')};})()`);
check('交卷后成绩页记录 1 道错题', res?.acc === '0%' && res?.right === '0' && res?.wrong === '1', JSON.stringify(res));

/* 2. 错题页卡片指向原题
   错题账本在 IndexedDB（big-store 门面）里异步落盘；直接 navigate 会丢掉未 flush 的写入，
   错题页于是显示空态。先显式 flush 并确认 wrongLog 真的写进去了再跳。 */
await ev(`(function(){ return window.TD_BIG && window.TD_BIG.flush ? window.TD_BIG.flush() : null; })()`);
await waitFor(`(function(){ try { var raw = localStorage.getItem('tdsat_wronglog_v1') || localStorage.getItem('tdsat_progress_v1');
  return !!raw && raw.length > 2; } catch (e) { return false; } })()`, 8000);
await sleep(600);
await send('Page.navigate', { url: `${BASE}/wrong.html` });
await waitFor(`document.querySelectorAll('.wrong-card').length>=1`, 20000);
const card = await ev(`(function(){var a=document.querySelector('.wrong-card .wrong-view-link');
  return a?{href:a.getAttribute('href'),text:a.textContent.trim(),n:document.querySelectorAll('.wrong-card').length}:null})()`);
check('卡片按钮是「查看本题」（不是旧的「回到本题重练」）', /查看本题/.test(card?.text || ''), card?.text || 'null');
check('错题页出现 1 张卡片', card?.n === 1, JSON.stringify(card));
check('卡片链接回到 1.1 第 1 题', /sec=1\.1/.test(card?.href || '') && /i=1\b/.test(card?.href || ''), `href=${card?.href}`);

/* 3. 点进去落回原题、原答案还在 */
await send('Page.navigate', { url: absHref(card?.href || 'drill.html') });
await waitFor(`document.querySelectorAll('.drill-choice').length>=4`);
const back = await ev(`(function(){
  var nav=document.getElementById('btnQuestionNav');
  var sel=document.querySelector('.drill-choice[aria-pressed="true"]');
  return {nav:(nav&&nav.textContent||'').replace(/\s+/g,' ').trim(),
    search:location.search,
    selected: sel?sel.getAttribute('data-choice'):null,
    choices:document.querySelectorAll('.drill-choice').length};
})()`);
check('「回到本题重练」落到第 1 题',
  /i=2/.test(back?.search || '') === false && /i=1/.test(back?.search || '') && (back?.choices || 0) >= 4,
  JSON.stringify(back));
check('原答案 A 仍被保留（可直接改选）', back?.selected === 'A', JSON.stringify(back));

check('全程无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));

const passed = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'wrong-link.json'), JSON.stringify(results, null, 1));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
if (server) server.stop();
process.exit(passed === results.length ? 0 : 1);
