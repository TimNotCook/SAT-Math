#!/usr/bin/env node
/* tools/verify_exam_m2.mjs — 模考 M1 → M2 的交卷与计时链路
 *
 * 为什么补：这是 Bluebook 真机上最容易点坏的一步——M1 最后一题没有「下一题」
 * （第 22 题 Next 必须置灰，不能越界），唯一出口是 Submit → 确认面板 →
 * Proceed to Module 2。面板文案错位、M2 不重置 35 分钟、M1 答案没锁，
 * 任何一处坏都会让学生卡死或白丢半场时间，而此前 e2e 只覆盖到「M2 出现」。
 *
 * 覆盖 6 条：
 *   1. M1 从 Question 1 of 22 开始，22 题全部可选
 *   2. 答满停在第 22 题，Next 已置灰（模块边界不可越过）
 *   3. Submit 弹出「Finish Module 1?」面板
 *   4. 确认按钮是 Proceed to Module 2，且明说不能返回 M1
 *   5. M2 从 Question 1 of 22 重新开始，计时重置 35 分钟，页脚写 Module 2 of 2
 *   6. M2 里 M1 的题没有可点入口（答案已锁定）；全程无 JS 异常
 *
 * 用法：
 *   node tools/verify_exam_m2.mjs
 *   node tools/verify_exam_m2.mjs --base http://127.0.0.1:8812
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HAS_BASE = args.includes('--base');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!HAS_BASE) {
  const srv = await startStaticServer(ROOT, { mark: '.verify-exam-m2-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const CDP_PORT = 9500 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${tempProfile('vm2-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.close(); } catch (e) {} } };
process.on('exit', cleanup);

let up = false;
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok) { up = true; break; } } catch (e) {} await sleep(250); }
if (!up) { console.log('FAIL  Chrome 没起来'); cleanup(); process.exit(1); }

const tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description || '').slice(0, 120));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' ').slice(0, 120));
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail: String(detail) });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });

const goto = async (url, extra = 1800) => {
  await send('Page.navigate', { url });
  for (let i = 0; i < 60; i++) {
    await sleep(150);
    if ((await ev('document.readyState')) === 'complete') break;
  }
  await sleep(extra);
};

const st = () => ev(`(function(){
  var p=(document.getElementById('questionPosition')||{}).textContent||'';
  var c=(document.getElementById('clockText')||{}).textContent||'';
  var tot=(document.getElementById('tbTotal')||{}).textContent||'';
  return {pos:p.replace(/\\s+/g,' ').trim(), clock:c.trim(), total:tot.replace(/\\s+/g,' ').trim()};})()`);

/* ---------- 1. 起卷 ---------- */
await goto(`${BASE}/exam.html?mode=mock`, 600);
await ev('localStorage.clear()');
await ev(`localStorage.setItem('tdsat_lang','en')`);
await goto(`${BASE}/exam.html?mode=mock`, 2600);
await ev(`document.getElementById('btnStart').click()`);
await sleep(1200);
/* Start 现在先进 Directions；不点「开始答题」就还是空卷面。 */
const stageAfterStart = await ev(`(function(){var s=document.querySelector('.stage.active');return s?s.id:'none';})()`);
if (stageAfterStart === 'stage-directions') {
  await ev(`document.getElementById('btnDirContinue').click()`);
  for (let i = 0; i < 20; i++) {
    await sleep(200);
    const p = await ev(`(document.getElementById('questionPosition')||{}).textContent||''`);
    if (p && /Question 1 of 22/.test(p)) break;
  }
}
const first = await st();
check('M1 从第 1 题开始', /Question 1 of 22/.test(first?.pos || ''), JSON.stringify(first?.pos || ''));

let answered = 0;
for (let i = 1; i <= 22; i++) {
  const ok = await ev(`(function(){var c=document.querySelector('#answerArea .drill-choice');if(!c)return false;c.click();return true;})()`);
  if (ok) answered++;
  await sleep(240);
  await ev(`(function(){var n=document.getElementById('btnNext');if(n&&!n.disabled&&n.offsetParent!==null)n.click();})()`);
  await sleep(360);
}
const lastQ = await st();
/* M1 里混着 5 道填空（grid）题，没有 .drill-choice 可点，所以只认题号是否推进到 22；
   answered 只作日志用（实测 17 道选择 + 5 道填空）。 */
check('答到第 22 题（题号一路推进，未卡在中间）', /Question 22 of 22/.test(lastQ?.pos || ''),
  `${lastQ?.pos || ''} choices=${answered}`);

/* ---------- 2. 模块边界 ---------- */
const nextDead = await ev(`(function(){var n=document.getElementById('btnNext');return {disabled:!!n&&n.disabled, vis:!!n&&n.offsetParent!==null};})()`);
check('第 22 题上「下一题」已置灰（不能越过模块边界）', nextDead?.disabled === true, JSON.stringify(nextDead));

/* 官方版面里答题条没有 Submit；交卷从「题目菜单 → 复查与交卷」进。
   不要为了测试把隐藏按钮强行点开——那会绕过真实用户路径。 */
await ev(`document.getElementById('btnQuestionNav').click()`);
await sleep(500);
await ev(`document.getElementById('btnReview').click()`);
await sleep(800);
/* 复查页本身不是交卷确认页；再点一次「交卷」才到 Module 1 的确认面板。 */
await ev(`document.getElementById('btnGoSubmit').click()`);
await sleep(800);
const panel = await ev(`(function(){
  var c=document.getElementById('btnSubConfirm');
  var t=(document.getElementById('subTitle')||{}).textContent||'';
  var w=(document.getElementById('subWarn')||{}).textContent||'';
  return {vis:!!c&&c.offsetParent!==null, title:t.trim(), confirm:(c&&c.textContent||'').trim(), warn:w.trim()};})()`);
check('点 Submit 弹出 Module 1 交卷面板', panel?.vis === true && /Finish Module 1/.test(panel?.title || ''), panel?.title || '');
check('确认按钮是 Proceed to Module 2 且提示不可返回 M1',
  /Proceed to Module 2/.test(panel?.confirm || '') && /not be able to return to Module 1/i.test(panel?.warn || ''),
  panel?.confirm || '');

await ev(`document.getElementById('btnSubConfirm').click()`);
await sleep(2000);

/* ---------- 3. M2 ---------- */
const m2 = await st();
const mm = /(\d+):(\d\d)/.exec(m2?.clock || '');
const clockSec = mm ? (+mm[1]) * 60 + (+mm[2]) : -1;
check('进入 M2 后从 Question 1 of 22 重新开始、页脚写 Module 2 of 2',
  /Question 1 of 22/.test(m2?.pos || '') && /Module 2 of 2/.test(m2?.total || ''), JSON.stringify(m2));
check('M2 计时重置为 35 分钟（不接着 M1 的余量）',
  clockSec >= 34 * 60 && clockSec <= 35 * 60 + 5, `clock=${m2?.clock} sec=${clockSec}`);

/* ---------- 4. M1 锁定：直接看落盘状态 ----------
   只靠 Review 面板的 [data-go] 不够——面板本来就只列当前模块，M1 那 22 题
   天生没有可点项，断言会恒真。真正的锁在 session 里：M1 的 answers 必须
   locked=true、M2 的必须 locked=false（否则刷新后回 M1 还能改答案）。 */
const lock = await ev(`(function(){
  try{
    /* 会话按模式存在 @mock；读无后缀旧键会永远拿到 null。 */
    var raw=''; for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k==='tdsat_exam_suite_session_v1@mock'){raw=localStorage.getItem(k)||'';break;}}
    var d=JSON.parse(raw||'{}');
    var a=d.answers||{}; var uids=Object.keys(a);
    var paper=(d.paper||[]).map(function(x){return x.uid;});
    var m1=paper.slice(0,22).filter(function(u){return a[u] && a[u].locked===true;}).length;
    var m2=paper.slice(22).filter(function(u){return a[u] && a[u].locked!==true;}).length;
    return {module:d.module, m1Locked:m1, m2Unlocked:m2, m1Total:22, m2Total:paper.length-22};
  }catch(e){return {err:String(e)}}})()`);
check('M1 的 22 题答案在存储里已锁定、M2 未锁定',
  lock?.module === 2 && lock?.m1Locked === 22 && lock?.m2Unlocked === 22, JSON.stringify(lock));

check('全程无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));

const pass = results.filter((r) => r.ok).length;
results.forEach((r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.detail}]`));
console.log(`\n${pass}/${results.length} 通过`);
try { ws.close(); } catch {}
cleanup();
process.exit(pass === results.length ? 0 : 1);
