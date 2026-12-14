#!/usr/bin/env node
/* tools/verify_drill_clock.mjs — 练习页每题计时（一题 2 分钟）真浏览器验收
 *
 * 回归背景：专项训练/板块练习原来完全没有计时，"这题我磨了多久"只能靠猜。
 * 2026-12-15 加了表：进题从 2:00 倒数、首答冻结、超时转 +m:ss 继续走、
 * 刷新不重置、换题重开。静态断言只能证明代码写了，这里在真 Chromium 里量：
 *   1) 进题可见、从 2:00 起数、2 秒后确实走字；
 *   2) 首答冻结：作答后读数不再变，且不锁作答（还能改）；
 *   3) 刷新续上：起算时刻落盘，刷新后接着从原起点算，不白送时间；
 *   4) 换题重开：下一题回到 2:00 附近；
 *   5) 320 窄屏不横向溢出、表完整可见；
 *   6) 结果页不出现计时（那页没有"本题"可言）。
 * 用法：node tools/verify_drill_clock.mjs [--base URL]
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
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify_drill_clock-marker' }); BASE = server.base; }
BASE = BASE.replace(/\/+$/, '');
setTimeout(() => { console.error('[timeout] 计时验收超过 120s'); process.exit(2); }, 120000).unref();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };

const CDP = 9820 + Math.floor(Math.random() * 80);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('vdc-')}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) { } if (server) { try { server.stop(); } catch (e) { } } };
process.on('exit', cleanup);
for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) { } await sleep(200); }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let mid = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.error ? { error: m.error } : (m.result || {})); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
const goto = async url => { await send('Page.navigate', { url }); for (let i = 0; i < 120; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; } };
const settle = async () => { for (let i = 0; i < 60; i++) { if (await ev(`!!window.__TD_APP`)) break; await sleep(100); } await sleep(450); };

/* 读表：文本、状态类、"是否落在视口里"、页面有没有被撑出横向滚动 */
const readChip = () => ev(`(()=>{const b=document.getElementById('drillClock');if(!b)return null;
  const r=b.getBoundingClientRect();const t=document.getElementById('drillClockText');
  return {text:t?t.textContent.trim():'',cls:b.className,hidden:b.hidden,
    vis:!b.hidden&&r.width>0&&r.height>0,
    inView:r.left>=0&&r.right<=innerWidth+1,
    overflowX:document.documentElement.scrollWidth>innerWidth+1};})()`);
const toSec = t => { const m = /^\+?(\d+):(\d\d)$/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });

/* 1) 进题即起表 */
await goto(`${BASE}/drill.html?sec=1.1&i=1`);
await settle();
let a = await readChip();
if (!a || !a.vis) bad('进题后看不到计时表');
else {
  const s = toSec(a.text);
  /* 首屏本身要几秒（题库/字体），读到 1:5x 也算正常：只要求"从 2 分钟量级起数"。 */
  if (s != null && s >= 100 && s <= 120) ok(`进题从 2 分钟起数（${a.text}）`);
  else bad(`进题读数不对：${a && a.text}`);
}
await sleep(2300);
let b2 = await readChip();
if (a && b2 && toSec(b2.text) < toSec(a.text)) ok(`2 秒后确实在走字（${a.text} → ${b2.text}）`);
else bad(`表没走：${a && a.text} → ${b2 && b2.text}`);

/* 2) 首答冻结，且答案仍可改（不锁作答） */
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1400);
const f1 = await readChip();
await sleep(2400);
const f2 = await readChip();
if (f1 && /is-done/.test(f1.cls)) ok(`首答冻结（${f1.text}）`);
else bad(`首答后没冻结：${f1 && f1.cls}`);
if (f1 && f2 && f1.text === f2.text) ok('冻结后读数不再变');
else bad(`冻结后仍在走：${f1 && f1.text} → ${f2 && f2.text}`);
const editable = await ev(`(()=>{const bs=[...document.querySelectorAll('.drill-choice')];return bs.length>1&&!bs[1].disabled;})()`);
if (editable) ok('超时/答完都不锁选项，答案还能改');
else bad('选项被锁死，练习页不该锁作答');

/* 3) 刷新续上：把起算时刻往前挪 45 秒，刷新后应当接着算而不是回到 2:00 */
await goto(`${BASE}/drill.html?sec=1.1&i=2`);
await settle();
/* 只挪起点、不动 sec/qid：页面自己写的键才是这道题的真身，猜索引只会造一个
   永远匹配不上的记录，测出来是"没续上"的假红。 */
const memo = await ev(`(()=>{try{const k='tdsat_drill_clock_v1';const v=JSON.parse(localStorage.getItem(k)||'null');
  if(!v)return null;v.startAt=Date.now()-45000;localStorage.setItem(k,JSON.stringify(v));return v;}catch(e){return null;}})()`);
if (!memo) bad('进题后没写起算时刻，刷新续时无从谈起');
await goto(`${BASE}/drill.html?sec=1.1&i=2`);
await settle();
const r1 = await readChip();
const rs = r1 && toSec(r1.text);
if (rs != null && rs >= 68 && rs <= 78) ok(`刷新后接着原起点算（${r1.text}，未重置为 2:00）`);
else bad(`刷新后读数不对：${r1 && r1.text}（应在 1:08–1:18）`);

/* 4) 换题重开 */
await ev(`document.getElementById('btnNext').click()`);
await sleep(500);
const n1 = await readChip();
const ns = n1 && toSec(n1.text);
if (ns != null && ns >= 116) ok(`下一题回到 2:00 附近（${n1.text}）`);
else bad(`下一题读数不对：${n1 && n1.text}`);

/* 5) 320 窄屏：表完整可见、不被挤没、不横向溢出 */
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
await goto(`${BASE}/drill.html?sec=1.1&i=3`);
await settle();
const narrow = await readChip();
if (narrow && narrow.vis && narrow.inView) ok('320 窄屏计时表完整可见');
else bad(`320 窄屏表不可见：${JSON.stringify(narrow)}`);
if (narrow && !narrow.overflowX) ok('320 窄屏无横向溢出');
else bad('320 窄屏被表撑出横向滚动');

/* 6) 结果页没有"本题"，不该出现计时 */
await goto(`${BASE}/drill.html?sec=1.1&result=1`);
await settle();
const res = await readChip();
if (!res || !res.vis) ok('结果页不出现计时');
else bad('结果页还露着计时表');

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：练习页每题 2 分钟计时（起数 / 冻结 / 续时 / 换题 / 窄屏）');
process.exit(0);