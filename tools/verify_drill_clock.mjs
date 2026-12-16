#!/usr/bin/env node
/* tools/verify_drill_clock.mjs — 专项训练每题计时（一题 2 分钟，到点停止作答）真浏览器验收
 *
 * 规则（2026-12-16 定稿）：只有「专项训练」计时；一题 2:00，到点**停止作答**，
 * 没做完就是没做完；单元练习等其它板块一律不出表。
 *
 * 静态断言只能证明代码里写了这些字，这里在真 Chromium 里量：
 *   1) 单元练习没有表（不该有的地方一个像素都不给）；
 *   2) 专项训练进题从 2:00 起数，2 秒后确实在走字；
 *   3) 到点关题：读数 0:00、选项全禁用、题面上方出现说明、点选项选不中；
 *   4) 刷新不重开：关掉的题刷新回来还是关着（不能靠刷白拿 2 分钟）；
 *   5) 换题重开：下一题回到 2:00 且选项可用；
 *   6) 答过也关门：首答用时只记一次、表继续走到 2:00，到点照样锁死（不能慢慢改到超时）；
 *   7) 320 窄屏表完整可见、不横向溢出；
 *   8) 结果页不出现计时（那页没有"本题"可言）。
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
setTimeout(() => { console.error('[timeout] 计时验收超过 150s'); process.exit(2); }, 150000).unref();

/* 专项板块与普通板块：口径跟 drill.js 一致（X.Y.Tn 才是专项） */
const SPECIAL = '1.7.T1';
const PLAIN = '1.1';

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
const goto = async url => { await send('Page.navigate', { url }); for (let i = 0; i < 150; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; } };
const settle = async () => { for (let i = 0; i < 80; i++) { if (await ev(`!!window.__TD_APP`)) break; await sleep(100); } await sleep(600); };

/* 读表：文本、状态类、可见性、是否在视口、页面有没有被撑出横向滚动、题面是否已关 */
const readChip = () => ev(`(()=>{const b=document.getElementById('drillClock');if(!b)return null;
  const r=b.getBoundingClientRect();const t=document.getElementById('drillClockText');
  const choices=[...document.querySelectorAll('.drill-choice')];
  const inputs=[...document.querySelectorAll('#answerArea input, .drill-gridin input')];
  return {text:t?t.textContent.trim():'',cls:b.className,hidden:b.hidden,
    vis:!b.hidden&&r.width>0&&r.height>0,
    inView:r.left>=0&&r.right<=innerWidth+1,
    overflowX:document.documentElement.scrollWidth>innerWidth+1,
    locked:choices.length+inputs.length>0 && choices.concat(inputs).every(el=>el.disabled),
    note:!!document.querySelector('.drill-timeout-note'),
    selected:document.querySelectorAll('.drill-choice.is-selected').length,
    controls:choices.length+inputs.length};})()`);
const toSec = t => { const m = /^(\d+):(\d\d)$/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
/* 把当前题的起算时刻往前挪到「还差 2 秒到点」；只挪 startAt，不动 sec/qid：
   页面自己写的键才是这道题的真身，猜索引只会造一个永远匹配不上的记录。 */
const ageStart = sec => ev(`(()=>{try{const k='tdsat_drill_clock_v1';const v=JSON.parse(localStorage.getItem(k)||'null');
  if(!v||v.sec!==${JSON.stringify(sec)})return null;v.startAt=Date.now()-${120 * 1000 - 2 * 1000};
  localStorage.setItem(k,JSON.stringify(v));return v;}catch(e){return null;}})()`);

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });

/* 1) 单元练习不该有表：本次改动最容易做漏的一条（原来所有板块都出表） */
await goto(`${BASE}/drill.html?sec=${PLAIN}&i=1`);
await settle();
const plain = await readChip();
if (plain && !plain.vis) ok('单元练习不出计时表（只有专项训练计时）');
else bad(`单元练习也出现了表：${JSON.stringify(plain)}`);

/* 2) 专项训练：进题起数、2 秒后走字 */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
let a = await readChip();
if (!a || !a.vis) bad('专项训练进题后看不到计时表');
else {
  const s = toSec(a.text);
  if (s != null && s >= 100 && s <= 120) ok(`专项训练进题从 2 分钟起数（${a.text}）`);
  else bad(`进题读数不对：${a && a.text}`);
}
await sleep(2300);
const b2 = await readChip();
if (a && b2 && toSec(b2.text) < toSec(a.text)) ok(`2 秒后确实在走字（${a.text} → ${b2.text}）`);
else bad(`表没走：${a && a.text} → ${b2 && b2.text}`);

/* 3) 到点关题：0:00 + 选项全禁用 + 说明 + 点不动 */
await ageStart(SPECIAL);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
await sleep(3200);
const out = await readChip();
const os = out && toSec(out.text);
if (out && /is-over/.test(out.cls) && os === 0) ok(`到点后读数封在 ${out.text}（不再累计超时）`);
else bad(`到点读数不对：${out && out.text} / ${out && out.cls}`);
if (out && out.locked) ok('到点后选项全部禁用（' + out.controls + ' 个控件）');
else bad(`到点后还能点：${JSON.stringify(out)}`);
if (out && out.note) ok('题面上方给出「已停止作答」说明');
else bad('没有说明为什么写不了，学生只会以为页面坏了');
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(600);
const after = await readChip();
if (after && after.selected === 0) ok('到点后点选项选不中（答案没被写进去）');
else bad('到点后仍然选中了选项');

/* 4) 刷新不重开：关掉的题刷新回来还是关着 */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const again = await readChip();
if (again && /is-over/.test(again.cls) && again.locked && again.note) ok('刷新后仍是关着的（不能刷白拿 2 分钟）');
else bad(`刷新把题又打开了：${JSON.stringify(again)}`);

/* 5) 换题重开 */
await ev(`document.getElementById('btnNext').click()`);
await sleep(700);
const n1 = await readChip();
const ns = n1 && toSec(n1.text);
if (ns != null && ns >= 116) ok(`下一题重新起表（${n1.text}）`);
else bad(`下一题读数不对：${n1 && n1.text}`);
if (n1 && !n1.locked && !n1.note) ok('下一题可以正常作答');
else bad('下一题被上一题的锁带住了');

/* 6) 答过也关门：首答用时记一次、表继续走，到 2:00 照样锁死（同一题上验，别跨题错位） */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=2`);
await settle();
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1400);
const f1 = await readChip();
if (f1 && /is-done/.test(f1.cls)) ok(`首答打上已答标记（${f1.text}）`);
else bad(`首答后没有已答标记：${f1 && f1.cls}`);
/* 答完表必须继续走：停表 + 到点悄悄关门，用户看不出还剩多少（意见箱 2026-12-16） */
await sleep(2500);
const f1b = await readChip();
const s1 = toSec(f1 && f1.text), s2 = toSec(f1b && f1b.text);
if (s1 != null && s2 != null && s2 < s1) ok(`答完表继续走（${f1.text} → ${f1b.text}）`);
else bad(`答完表停了：${f1 && f1.text} → ${f1b && f1b.text}`);
await ageStart(SPECIAL);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=2`);
await settle();
await sleep(3200);
const f2 = await readChip();
if (f2 && f2.locked && f2.note) ok('答完之后 2:00 到点照样关门（不能慢慢改到超时）');
else bad(`答完还能改：${JSON.stringify(f2)}`);
if (f2 && f2.selected === 1) ok('已选的答案保留在原处（没有被清空）');
else bad('到点把已选答案弄丢了');

/* 7) 320 窄屏：表完整可见、不横向溢出 */
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=3`);
await settle();
const narrow = await readChip();
if (narrow && narrow.vis && narrow.inView) ok('320 窄屏计时表完整可见');
else bad(`320 窄屏表不可见：${JSON.stringify(narrow)}`);
if (narrow && !narrow.overflowX) ok('320 窄屏无横向溢出');
else bad('320 窄屏被表撑出横向滚动');

/* 8) 结果页没有"本题"，不该出现计时 */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&result=1`);
await settle();
const res = await readChip();
if (!res || !res.vis) ok('结果页不出现计时');
else bad('结果页还露着计时表');

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：专项训练每题 2 分钟硬停答（只在此板块 / 到点关门 / 刷新不重开 / 换题重开 / 窄屏）');
process.exit(0);
