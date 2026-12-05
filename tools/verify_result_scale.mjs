/* 成绩报告页在 320 / 360 / 390 / 414 四档都不许溢出或裁字。
   2026-11-29 上游连着两次改这块（副标题按「日期 / 状态」分块、单元薄弱行名字整行），
   分块布局最容易在窄屏把状态行挤出去。这里把成绩页走到真实状态（开考 → 时钟快进 →
   自动交卷 → stage-result），再逐档量：整页横向溢出、页内元素超右边界、resSub 自身裁切。 */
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
  const srv = await startStaticServer(ROOT, { mark: '.verify-result-scale-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const PORT = 9400 + Math.floor(Math.random() * 60);
const chrome = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${tempProfile('vrs-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
    } catch {}
    await sleep(250);
  }
  throw new Error('CDP 连不上');
}
const send = (method, params = {}) => new Promise((res) => {
  const id = ++msgId; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.result?.value;
const vp = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });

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

await vp(390, 760);
await send('Page.navigate', { url: `${BASE}/exam.html?mode=mock` });
await sleep(3600);
await ev(`document.getElementById('btnStart').click()`);
/* 首考先过一屏考试说明；不点掉它就没有题面，后面的 8 题点击全落在空处。 */
for (let i = 0; i < 40; i++) {
  const st = await ev(`(function(){
    var d=document.getElementById('btnDirContinue');
    if (d && d.offsetParent!==null) { d.click(); return 'dir'; }
    return document.querySelector('#answerArea .drill-choice') ? 'ready' : 'wait';
  })()`).catch(() => 'wait');
  if (st === 'ready') break;
  await sleep(250);
}
await sleep(900);
/* 先答 8 题（每题点第一个选项，多数会错）：成绩页的薄弱点行（.kp-row）只有答错过才出现，
   而 390 那 12px 裁切正是发生在 .kp-row 的计数上。空卷交上去等于没测到。 */
for (let i = 0; i < 8; i++) {
  await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice');if(b)b.click()})()`);
  await sleep(320);
  if (await ev(`!!document.getElementById('btnNext')`)) await ev(`document.getElementById('btnNext').click()`);
  await sleep(420);
}
/* 时钟快进到总时间之后 → 自动交卷 → 成绩页 */
/* endsAt 只存在于 IndexedDB 里的会话（window.__TD_EXAM__.state），
   localStorage 旧键永远是空的，读它只会得到 NaN。 */
await ev(`(function(){var o=Date.now;var st=window.__TD_EXAM__&&window.__TD_EXAM__.state;
  var end=(st&&st.endsAt)||0;var shift=Math.max(0,(end-o())+2000);
  Date.now=function(){return o()+shift}})()`);
await sleep(6500);
const reached = await ev(`!!(document.getElementById('stage-result') && !document.getElementById('stage-result').hidden)`);
check('时钟到点后落到成绩报告页（前提）', reached === true, String(reached));

const probe = `(function(){
  var d=document.documentElement;
  var bad=[];
  document.querySelectorAll('#stage-result *').forEach(function(el){
    var r=el.getBoundingClientRect(); var cs=getComputedStyle(el);
    if(el.children.length===0 && (el.textContent||'').trim() && el.scrollWidth>el.clientWidth+1 && cs.overflow!=='visible')
      bad.push((el.id||el.className||el.tagName)+' 裁 '+el.scrollWidth+'>'+el.clientWidth);
    if(r.width>2 && r.right>innerWidth+1 && el.offsetParent!==null)
      bad.push((el.id||el.className||el.tagName)+' 溢 '+Math.round(r.right));
  });
  var sub=document.getElementById('resSub');
  var kp=document.querySelectorAll('#stage-result .kp-row');
  var kpBad=[];
  kp.forEach(function(row){
    var pct=row.querySelector('.pct');
    if(pct && pct.scrollWidth>pct.clientWidth+1) kpBad.push((pct.textContent||'').trim());
  });
  return {
    vw:innerWidth, sw:Math.max(d.scrollWidth, document.body.scrollWidth),
    bad:bad.slice(0,6),
    sub: sub ? { sw:sub.scrollWidth, cw:sub.clientWidth } : null,
    kpN: kp.length, kpBad: kpBad.slice(0,4)
  };})()`;

for (const [w, h] of [[320, 568], [360, 640], [390, 760], [414, 896], [1024, 768], [1280, 800]]) {
  await vp(w, h);
  await sleep(900);
  const r = await ev(probe);
  check(`${w}×${h} 成绩页无横向溢出`, r && r.sw <= r.vw + 1, `${r?.sw}/${r?.vw}`);
  check(`${w}×${h} 成绩页无裁字/越界元素`, r && r.bad.length === 0, JSON.stringify(r?.bad));
  check(`${w}×${h} 副标题不裁（日期与状态都在）`, r && r.sub && r.sub.sw <= r.sub.cw + 1, JSON.stringify(r?.sub));
  check(`${w}×${h} 薄弱行计数不被裁（Wrong n/m 完整）`, r && r.kpN > 0 && r.kpBad.length === 0,
    `kp=${r?.kpN} 裁=${JSON.stringify(r?.kpBad)}`);
}

check('全程无 JS 异常', jsErrors.length === 0, jsErrors.join(' | '));

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
process.exit(passed === results.length ? 0 : 1);
