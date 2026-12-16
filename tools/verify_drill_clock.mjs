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
 *   6) 答过也关门：首答记下用时、表继续走，2:00 到点同样锁死（不能慢慢改到超时）；
 *   7) 320 窄屏表完整可见、不横向溢出；
 *   8) 结果页不出现计时（那页没有"本题"可言）；\n *   9) 清空答案后表接着走；重新作答后旧停答标记被清、计时归位。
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
/* 线上首次冷启动（Service Worker 装好、字体到位）比本地 _site 慢一截，
   一次读不到不能直接判红，给它几秒重试；仍然读不到才算真有问题。 */
let plain = await readChip();
for (let i = 0; i < 6 && !plain; i++) { await sleep(800); plain = await readChip(); }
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

/* 6) 答过也关门：首答记下用时、表继续走，2:00 到点同样锁死（就在同一题上验，别跨题错位） */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=2`);
await settle();
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1400);
const f1 = await readChip();
if (f1 && /is-done/.test(f1.cls)) ok(`首答记下用时、表变灰（${f1.text}）`);
else bad(`首答后没记用时：${f1 && f1.cls}`);
/* 反馈（2026-12-16）：一选答案表就冻住，人看不到还剩多少时间；
   现在表要一直跳到「下一题」或 2:00 到点。 */
await sleep(2200);
const f1b = await readChip();
if (f1 && f1b && toSec(f1b.text) < toSec(f1.text) && !/is-over/.test(f1b.cls)) {
  ok(`答完后表继续走（${f1.text} → ${f1b.text}）`);
} else bad(`答完之后表停住了：${f1 && f1.text} → ${f1b && f1b.text} / ${f1b && f1b.cls}`);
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

/* 8) 320 窄屏下「已停止作答」那条说明也不能把页面撑破（它是最长的一段话） */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=5`);
await settle();
await ageStart(SPECIAL);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=5`);
await settle();
await sleep(3200);
const narrowOut = await readChip();
if (narrowOut && narrowOut.note && !narrowOut.overflowX) ok('320 窄屏停答说明不溢出');
else bad(`320 窄屏说明溢出或没出现：${JSON.stringify(narrowOut)}`);

/* 9) 清空答案后表要接着走字（冻住的读数不会自己醒） */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=3`);
await settle();
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1200);
const froze = await readChip();
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1500);
const resumed1 = await readChip();
await sleep(2300);
const resumed2 = await readChip();
if (froze && /is-done/.test(froze.cls)) ok(`先答一次、表变灰（${froze.text}）`);
else bad(`第一次作答没记上用时：${froze && froze.cls}`);
if (resumed1 && resumed2 && toSec(resumed2.text) < toSec(resumed1.text) && !/is-done|is-over/.test(resumed2.cls)) {
  ok(`清空答案后又走起来了（${resumed1.text} → ${resumed2.text}）`);
} else bad(`清空答案后表停住了：${resumed1 && resumed1.text} → ${resumed2 && resumed2.text} / ${resumed2 && resumed2.cls}`);

/* 10) 重新作答：上一轮的「已关」标记必须一起清掉，否则重做第一题就是锁着的 */
await ev(`(async()=>{const A=window.TD_APP;const st=A.secState(${JSON.stringify(SPECIAL)},true);
  st.submitted=true;st.submittedAt=Date.now();
  try{ if(A.save)A.save(); }catch(e){}
  try{ if(window.TD_SAVE&&window.TD_SAVE.manualSave) await window.TD_SAVE.manualSave(); }catch(e){}
  return st.submitted;})()`);
await sleep(1200);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const roBar = await ev(`(()=>{const b=document.getElementById('drillReadonlyBar');const btn=document.getElementById('btnRedoSection');
  return !!(b&&!b.hidden&&btn);})()`);
if (roBar) ok('交卷后出现「重新作答」入口（前置条件）');
else bad('没有「重新作答」入口，这一项验不到');
await ev(`(()=>{window.confirm=()=>true;const b=document.getElementById('btnRedoSection');if(b)b.click();})()`);
await sleep(2500);
await settle();
const afterRedo = await readChip();
const rs = afterRedo && toSec(afterRedo.text);
if (rs != null && rs >= 100) ok(`重新作答后计时归位（${afterRedo.text}）`);
else bad(`重新作答后读数不对：${afterRedo && afterRedo.text}`);
if (afterRedo && !afterRedo.locked && !afterRedo.note) ok('重新作答后不再是关着的（旧停答标记已清）');
else bad(`重新作答后还被上一轮锁着：${JSON.stringify(afterRedo)}`);
/* 不要求存储里一条不剩（重做那一刻的删除可能输给旧页面卸载时的回写），
   只要求「上一轮的标记不再生效」：每条标记要么没有，要么轮次跟现在的这一轮对不上。 */
const staleOut = await ev(`(()=>{try{const o=JSON.parse(localStorage.getItem('tdsat_drill_timeout_v1')||'{}');
  const one=o[${JSON.stringify(SPECIAL)}]||{};
  const st=window.TD_APP&&window.TD_APP.secState(${JSON.stringify(SPECIAL)},false);
  const run=(st&&+st.redoAt)||0;
  const live=Object.keys(one).filter(k=>{const v=one[k];const r=(v&&typeof v==='object')?(+v.run||0):0;return r===run;});
  return {live:live, run:run, raw:one};}catch(e){return 'err';}})()`);
if (staleOut && staleOut !== 'err' && staleOut.live && staleOut.live.length === 0) ok(`上一轮的停答标记已失效（本轮 run=${staleOut.run}，无生效标记）`);
else bad(`停答标记仍在本轮生效：${JSON.stringify(staleOut)} / url=${await ev('location.search')}`);

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：专项训练每题 2 分钟硬停答（只在此板块 / 到点关门 / 刷新不重开 / 换题重开 / 重做归位 / 窄屏）');
process.exit(0);
