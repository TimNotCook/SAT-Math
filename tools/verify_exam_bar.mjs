#!/usr/bin/env node
/* tools/verify_exam_bar.mjs — 模考答题条在窄屏是否把 Submit 挤到题卡上
 *
 * 为什么单独一个验收器：app.css:931 用 !important 把模考答题条钉成 height:60px，
 * 而 .exam-toolbar-actions 在窄屏会换行 —— 换行后内容超过 60px，溢出的那个按钮
 * （永远是最右的 Submit）直接压在题卡第一行上。390 上一眼看不出（题卡上面的间距
 * 恰好接住），但 320 / 375 实测 Submit 底边 344 > 题卡顶边 308，真实遮住题干。
 *
 * 判定（320 / 375 / 390 / 768 四档，触屏模拟）：
 *   1) 答题条自身不能溢出（scrollHeight ≤ height+1）
 *   2) Submit 的底边必须落在题卡顶边之上（不压正文）
 *   3) 整页不能出现横向滚动
 *
 * 用法：node tools/verify_exam_bar.mjs [--base URL]
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { CHROME, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let BASE = argVal('--base', '');
let server = null;
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify-exam-bar' }); BASE = server.base; }

const CDP = 9600 + Math.floor(Math.random() * 100);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('veb-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {} await sleep(250); }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0; const pending = new Map();
ws.addEventListener('message', (evm) => { const m = JSON.parse(evm.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => {
  const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000);
});
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const waitFor = async (expr, ms = 25000) => { const until = Date.now() + ms; while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(150); } return false; };
await send('Page.enable');
await send('Runtime.enable');

const SIZES = [[320, 700], [375, 760], [390, 760], [768, 900]];
const fails = [];
const rows = [];

const MEASURE = `(()=>{
 const bar=document.querySelector('.exam-questionbar');
 const inner=bar&&bar.querySelector('.drill-questionbar-inner');
 const sub=document.getElementById('btnSubmit');
 const q=document.getElementById('question');
 if(!bar||!sub||!q) return null;
 const rb=bar.getBoundingClientRect(), rs=sub.getBoundingClientRect(), rq=q.getBoundingClientRect();
 return {
   vw:innerWidth,
   barVisible: !!(rb.width>0 && rb.height>0 && getComputedStyle(bar).display!=='none' && !bar.hidden),
   subVisible: !!(rs.width>0 && rs.height>0 && getComputedStyle(sub).display!=='none' && !sub.hidden),
   qVisible: !!(rq.width>0 && rq.height>0 && getComputedStyle(q).display!=='none' && !q.hidden),
   barH:Math.round(rb.height),
   innerSH:inner&&inner.scrollHeight,
   barSH:bar.scrollHeight,
   subBottom:Math.round(rs.bottom),
   qTop:Math.round(rq.top),
   gap:Math.round(rq.top-rs.bottom),
   ovfX:document.documentElement.scrollWidth>innerWidth+1
 };
})()`;

for (const [w, h] of SIZES) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 900 });
  await send('Emulation.setTouchEmulationEnabled', { enabled: w < 900, maxTouchPoints: 5 });
  await send('Page.navigate', { url: BASE + '/exam.html?mode=mock' });
  for (let i = 0; i < 60; i++) { await sleep(120); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(500);
  /* 线上首屏比本地慢：btnStart 在试卷载入前是 disabled + aria-busy。
     必须在它真正可点之后再点，否则点击被浏览器吞掉，后续只能量到隐藏元素。 */
  const ready = await waitFor(`(()=>{const b=document.getElementById('btnStart');return !!(b && !b.disabled && !b.hidden && getComputedStyle(b).display!=='none')})()`, 30000);
  if (!ready) { fails.push(`${w}px → 开始按钮 30s 内未就绪`); continue; }
  await ev(`document.getElementById('btnStart').click()`);
  /* 模考开场会先进入 Directions；旧版测试只等 #stage-answer，等不到就量到
     一组 display:none 的 0×0 元素，4 档全是假 PASS。先等「开始答题」。 */
  const dirReady = await waitFor(`(()=>{const b=document.getElementById('btnDirContinue');return !!(b&&!b.hidden&&!b.disabled&&getComputedStyle(b).display!=='none')})()`, 20000);
  if (!dirReady) {
    const answerVisible = await ev(`(()=>{const s=document.getElementById('stage-answer');return !!(s&&!s.hidden)})()`);
    if (!answerVisible) { fails.push(`${w}px → 点击开始后 20s 内未进入答题阶段`); continue; }
  } else {
    await ev(`document.getElementById('btnDirContinue').click()`);
  }
  const answerReady = await waitFor(`(()=>{const s=document.getElementById('stage-answer');return !!(s&&!s.hidden)})()`, 20000);
  if (!answerReady) { fails.push(`${w}px → 20s 内未进入答题阶段`); continue; }
  /* Submit 只在本模块最后一题显示。走到第 22 题再量，否则测的是 hidden 按钮。 */
  await ev(`(async()=>{for(let i=0;i<30;i++){const b=document.getElementById('btnNext');if(!b||b.disabled||b.hidden)break;b.click();await new Promise(r=>setTimeout(r,70));}return true})()`);
  await waitFor(`(()=>{const bar=document.querySelector('.exam-questionbar');const q=document.getElementById('question');return !!(bar&&q&&bar.getBoundingClientRect().width>0&&q.getBoundingClientRect().width>0)})()`, 10000);
  const m = await ev(MEASURE);
  if (!m) { fails.push(`${w}px → 量不到答题条/Submit/题卡`); continue; }
  if (!m.barVisible || !m.subVisible || !m.qVisible) {
    fails.push(`${w}px → 关键元素不可见（bar=${m.barVisible}, submit=${m.subVisible}, question=${m.qVisible}）`);
    continue;
  }
  rows.push(`${w}×${h}  条高 ${m.barH}  Submit 底 ${m.subBottom} / 题卡顶 ${m.qTop}（间隙 ${m.gap}）`);
  if (m.barSH > m.barH + 1) fails.push(`${w}px → 答题条溢出：内容 ${m.barSH} > 条高 ${m.barH}`);
  if (m.gap < 0) fails.push(`${w}px → Submit 压到题卡上 ${-m.gap}px（Submit 底 ${m.subBottom} > 题卡顶 ${m.qTop}）`);
  if (m.ovfX) fails.push(`${w}px → 页面出现横向滚动`);
}

console.log('=== 模考答题条 / Submit 遮挡 ===');
for (const r of rows) console.log('   ', r);
if (fails.length) {
  console.log(`❌ 不合格 ${fails.length} 项：`);
  for (const f of fails) console.log('   ', f);
} else {
  console.log(`✅ ${SIZES.length} 档全部：答题条不溢出，Submit 完整落在题卡之上，无横向滚动`);
}
cleanup();
process.exit(fails.length ? 1 : 0);
