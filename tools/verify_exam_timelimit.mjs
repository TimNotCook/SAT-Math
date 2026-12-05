/* 模考的硬时钟：Module 1 到点必须自动进 Module 2，Module 2 到点必须自动交卷。
   这两条是「学生能不能靠拖时间继续答题」的分界线，也是 Bluebook 的官方行为。
   用覆盖 Date.now 的方式把时钟快进，而不是真等 35 分钟。
   期望：开考在 M1 第 1 题、35 分钟窗口；M1 到期 → M2 重新计时；M2 到期 → 自动交卷。 */
import { spawn } from 'node:child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HAS_BASE = args.includes('--base');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!HAS_BASE) {
  const srv = await startStaticServer(ROOT, { mark: '.verify-timelimit-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const PORT = 9410 + Math.floor(Math.random() * 40);
const chrome = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${tempProfile('vtl-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => {
  try { chrome.kill('SIGKILL'); } catch {}
  try { if (server && server.close) server.close(); } catch {}
};
process.on('exit', cleanup);

let ws, msgId = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((x) => x.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res) => { ws.onopen = res; });
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        };
        return;
      }
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('CDP 连不上');
}
const send = (method, params = {}) => new Promise((res) => {
  const id = ++msgId; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.result?.value;

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  [' + detail + ']' : '')); };

await connect();
await send('Page.enable');
await send('Runtime.enable');
const jsErrors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') jsErrors.push(m.params.exceptionDetails.text || 'ex');
});

const view = `(function(){
  return {
    pos:(document.getElementById('questionPosition')||{}).textContent||'',
    clock:(document.getElementById('clockText')||{}).textContent||'',
    tb:(document.getElementById('tbTotal')||{}).textContent||'',
    body:(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,140)
  };})()`;

/* 开考 */
await send('Page.navigate', { url: `${BASE}/exam.html?mode=mock` });
await sleep(3600);
for (let i = 0; i < 60; i++) {
  const ready = await ev(`(function(){var b=document.getElementById('btnStart');return !!b&&!b.disabled&&b.getClientRects().length>0;})()`);
  if (ready) break;
  await sleep(250);
}
await ev(`document.getElementById('btnStart').click()`);
for (let i = 0; i < 30; i++) {
  await sleep(250);
  const st = await ev(`(function(){var s=document.querySelector('.stage.active');return s?s.id:'none';})()`);
  if (st === 'stage-answer') break;
  if (st === 'stage-directions') await ev(`(function(){var b=document.getElementById('btnDirContinue');if(b&&b.offsetParent!==null)b.click();})()`);
}
await sleep(800);
const start = await ev(view);
check('开考落在 Module 1 第 1 题、35 分钟窗口',
  /Module 1/.test(start?.tb || '') && /Question 1 of/.test(start?.pos || '') &&
  /^3[3-5]:\d\d$/.test(start?.clock || ''), JSON.stringify(start));

/* 把 M1 快进到只剩 3 秒 */
await ev(`(function(){var o=Date.now;window.__origNow=o;
  var kk=Object.keys(localStorage).filter(function(k){return k.indexOf('tdsat_exam_suite_session_v1@')===0})[0]; var d=JSON.parse(localStorage.getItem(kk)||'{}');
  var delta=Math.max(0,(d.moduleEndsAt-o())-3000);
  Date.now=function(){return o()+delta};})()`);
await sleep(7000);
const m2 = await ev(view);
check('Module 1 到点自动进 Module 2（并重新给 35 分钟）',
  /Module 2/.test(m2?.tb || '') && /^3[3-5]:\d\d$/.test(m2?.clock || ''), JSON.stringify(m2));

/* 再把 M2 快进到只剩 3 秒 */
await ev(`(function(){var o=window.__origNow||Date.now;
  var kk=Object.keys(localStorage).filter(function(k){return k.indexOf('tdsat_exam_suite_session_v1@')===0})[0]; var d=JSON.parse(localStorage.getItem(kk)||'{}');
  var delta=Math.max(0,(d.moduleEndsAt-o())-3000);
  Date.now=function(){return o()+delta};})()`);
await sleep(7500);
const done = await ev(`(function(){return {
  body:(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,160),
  start:(function(){var b=document.getElementById('btnStart');return !!(b&&b.offsetParent!==null)})(),
  score:/Score Report|成绩|Report/.test(document.body.innerText||''),
  timedOut:/time expired|时间已到|超时/i.test(document.body.innerText||'')
};})()`);
check('Module 2 到点自动交卷并说明「时间到」',
  done?.score === true && done?.timedOut === true, JSON.stringify(done));

check('全程无 JS 异常', jsErrors.length === 0, jsErrors.join(' | '));

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
process.exit(passed === results.length ? 0 : 1);
