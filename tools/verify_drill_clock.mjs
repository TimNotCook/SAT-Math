#!/usr/bin/env node
/* tools/verify_drill_clock.mjs — 专项训练整套总计时真浏览器验收
 *
 * 规则（2026-12-18 Tim 定稿）：只有「专项训练」计时；一套专项训练的总时限 =
 * 本套题目总数 × 2 分钟。整套一只倒计时，跨题连续走，不按题重置、答完不停表；
 * 总时间到点停止整套作答；刷新不白送时间；重新作答才归零重开。
 * 单元练习等其它板块一律不出表。
 *
 * 在真 Chromium 里量：
 *   1) 单元练习没有表；
 *   2) 两套不同题数的专项训练表读数 = 题数 × 2 分钟（不是写死的 2:00）；
 *   3) 进题在走字，换到下一题不重置（读数接着掉，不回满）；
 *   4) 答完一题表继续走，清空答案也继续走；
 *   5) 总时间到点：0:00、整题禁用、出现说明、点选项选不中；
 *   6) 刷新不重开；换到下一题同样锁死（整套停答，不是一题一锁）；
 *   7) 320 窄屏表完整可见、不横向溢出，停答说明也不撑破；
 *   8) 重新作答后计时归位、旧停答标记失效。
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
const SPECIAL = '1.7.T1';     /* 25 题 → 50:00 */
const SPECIAL_B = '1.7.T3';   /* 11 题 → 22:00（用来证明不是写死 50:00） */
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
  const r=b.getBoundingClientRect();const t=document.getElementById('clockText');
  const choices=[...document.querySelectorAll('.drill-choice')];
  const inputs=[...document.querySelectorAll('#answerArea input, .drill-gridin input')];
  return {text:t?t.textContent.trim():'',cls:b.className,hidden:b.hidden,title:b.title||'',
    vis:!b.hidden&&r.width>0&&r.height>0,
    inView:r.left>=0&&r.right<=innerWidth+1,
    overflowX:document.documentElement.scrollWidth>innerWidth+1,
    locked:choices.length+inputs.length>0 && choices.concat(inputs).every(el=>el.disabled),
    note:!!document.querySelector('.drill-timeout-note'),
    selected:document.querySelectorAll('.drill-choice.is-selected').length,
    controls:choices.length+inputs.length};})()`);
const toSec = t => { const m = /^(\d+):(\d\d)$/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
const fmt = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
const setInfo = sec => ev(`(()=>{const A=window.TD_APP;const n=((A&&A.CATALOG[${JSON.stringify(sec)}])||[]).length;return {n:n,total:n*120};})()`);
/* 大键写入必须确认落盘再导航：`tdsat_drill_clock_v2` / `tdsat_drill_timeout_v2` 不在
 * big-store 的小键白名单里，走门面写的是内存副本 + 异步 IDB 事务。写完后立刻
 * Page.navigate，事务可能还没提交，刷新回来的页面从 IDB 读不到种子——读数是真实累计的
 * 49:2x，后面「0:00 / 选项禁用 / 停答说明」整组断言全假红。2026-12-23 这条在 CI 上
 * 红过两次（#942、#1023），本地因为快、事务总是先提交，复现不出来。
 * 做法：写完直读 IndexedDB 的 `kv` 表核对，不一致就再写一遍，最多等 3 秒。 */
const seedBig = pairs => ev(`(async()=>{const pairs=${JSON.stringify(pairs)};
  const dbOpen=()=>new Promise(res=>{let r;try{r=indexedDB.open('tdsat_big_v1')}catch(e){res(null);return}
    r.onerror=()=>res(null);r.onsuccess=()=>res(r.result)});
  const readAll=db=>new Promise(res=>{const out={};if(!db)return res(out);let left=pairs.length;
    const done=()=>{ if(--left===0) res(out) };
    try{const st=db.transaction('kv','readonly').objectStore('kv');
      pairs.forEach(p=>{const g=st.get(p[0]);
        g.onsuccess=()=>{const row=g.result;out[p[0]]=row&&row.v!=null?String(row.v):null;done()};
        g.onerror=()=>{out[p[0]]=null;done()}});
    }catch(e){res(out)}});
  const db=await dbOpen();
  try{
    for(let i=0;i<20;i++){
      pairs.forEach(p=>{try{localStorage.setItem(p[0],p[1])}catch(e){}});
      const got=await readAll(db);
      if(pairs.every(p=>got[p[0]]===p[1])){try{db&&db.close()}catch(e){};return true}
      await new Promise(r=>setTimeout(r,150));
    }
    try{db&&db.close()}catch(e){}
    return false;
  }catch(e){return false}})()`);

/* 把整套累计用时推到「还差 2 秒到点」；run 跟着本轮 redoAt，旧形状 startAt 已废弃。 */
const ageStart = async (sec, totalSec) => {
  const seed = await ev(`(()=>{try{const k='tdsat_drill_clock_v2';const all=JSON.parse(localStorage.getItem(k)||'{}');
    const st=window.TD_APP&&window.TD_APP.secState(${JSON.stringify(sec)},false);const run=(st&&+st.redoAt)||0;
    all[${JSON.stringify(sec)}]={elapsed:${JSON.stringify(totalSec)}*1000-2000,run:run};
    return JSON.stringify(all);}catch(e){return null}})()`);
  if (!seed) return null;
  const durable = await seedBig([['tdsat_drill_clock_v2', seed]]);
  if (!durable) return null;
  try { return JSON.parse(seed)[sec]; } catch (e) { return null; }
};

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });

/* 1) 单元练习不该有表 */
await goto(`${BASE}/drill.html?sec=${PLAIN}&i=1`);
await settle();
let plain = await readChip();
for (let i = 0; i < 6 && !plain; i++) { await sleep(800); plain = await readChip(); }
if (plain && !plain.vis) ok('单元练习不出计时表（只有专项训练计时）');
else bad(`单元练习也出现了表：${JSON.stringify(plain)}`);

/* 2) 两套不同题数的专项训练：总时限 = 题数 × 2 分钟 */
/* 注意：同一轮里同一个 sec 的起表时刻会跨页面续着走，所以先读题数、再依次进两套。 */
await goto(`${BASE}/drill.html?sec=${SPECIAL_B}&i=0`);
await settle();
const infoA = await setInfo(SPECIAL);
const infoB = await setInfo(SPECIAL_B);
if (infoA.n > 1 && infoB.n > 1 && infoA.n !== infoB.n) ok(`题数口径正常（${SPECIAL}=${infoA.n} 题 / ${SPECIAL_B}=${infoB.n} 题）`);
else bad(`题数异常：${JSON.stringify(infoA)} / ${JSON.stringify(infoB)}`);
const chipB = await readChip();
const sb = chipB && toSec(chipB.text);
if (chipB && chipB.vis && sb != null && sb >= infoB.total - 30 && sb <= infoB.total) {
  ok(`${SPECIAL_B} 按 ${infoB.n} 题 × 2 分钟起表（${chipB.text}）`);
} else bad(`${SPECIAL_B} 总时限不对：${JSON.stringify(chipB)}，期望约 ${fmt(infoB.total)}`);
if (chipB && chipB.title.includes(String(infoB.n)) && chipB.title.includes(fmt(infoB.total))) {
  ok(`表头说明写明题数与总时限（${chipB.title}）`);
} else bad(`表头说明没写清总时限：${chipB && chipB.title}`);

/* 3) 专项训练进题、走字、换题不重置 */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const a = await readChip();
const sa = a && toSec(a.text);
if (a && a.vis && sa != null && sa >= infoA.total - 30 && sa <= infoA.total) {
  ok(`${SPECIAL} 按 ${infoA.n} 题 × 2 分钟起表（${a.text}）`);
} else bad(`${SPECIAL} 进题读数不对：${JSON.stringify(a)}，期望约 ${fmt(infoA.total)}`);
await sleep(3200);
const b2 = await readChip();
if (a && b2 && toSec(b2.text) < toSec(a.text)) ok(`3 秒后确实在走字（${a.text} → ${b2.text}）`);
else bad(`表没走：${a && a.text} → ${b2 && b2.text}`);
await ev(`document.getElementById('btnNext').click()`);
await sleep(1000);
const n1 = await readChip();
const sn = n1 && toSec(n1.text);
if (n1 && sn != null && sn < toSec(b2.text) && sn <= infoA.total - 2) {
  ok(`换到下一题不重置，读数接着掉（${b2.text} → ${n1.text}）`);
} else bad(`换题把整套表重置了：${b2 && b2.text} → ${n1 && n1.text}，总时限 ${fmt(infoA.total)}`);
if (n1 && n1.vis) ok('换题后整套计时表仍可见');

/* 3b) 退出做题页暂停：离开期间墙上时间不计入，回来从冻结的剩余时间接着走 */
const readElapsed = () => ev(`(()=>{try{const k='tdsat_drill_clock_v2';const all=JSON.parse(localStorage.getItem(k)||'{}');
  const one=all[${JSON.stringify(SPECIAL)}];return one&&typeof one.elapsed==='number'?one.elapsed:null;}catch(e){return null;}})()`);
const e1 = await readElapsed();
const r1 = await readChip();
await goto(`${BASE}/drill.html?board=special`);
await settle();
await sleep(4000);
const e2 = await readElapsed();
if (e1 != null && e2 != null && e2 - e1 <= 2500) {
  ok(`退出做题页后计时冻结，离开约 4 秒没有被计入（累计 ${Math.round(e1/1000)}s → ${Math.round(e2/1000)}s）`);
} else bad(`退出后计时还在走：${e1} → ${e2}（应冻结）`);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const e3 = await readElapsed();
const r2 = await readChip();
const s2 = r2 && toSec(r2.text);
const expectRemain = Math.max(0, Math.round((infoA.total * 1000 - (e3 || 0)) / 1000));
if (r2 && s2 != null && Math.abs(s2 - expectRemain) <= 5 && s2 <= infoA.total - 10) {
  ok(`重新进入从冻结点接着走，剩余 ${r2.text}（已用 ${Math.round((e3 || 0) / 1000)}s，未重置回满）`);
} else bad(`恢复后剩余时间不对：${r2 && r2.text}，期望约 ${fmt(expectRemain)}（累计 ${e3}）`);

/* 4) 答完一题表继续走；清空答案也继续走 */
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1400);
const f1 = await readChip();
if (f1 && /is-done/.test(f1.cls)) ok(`答完当前题表变灰但仍保留读数（${f1.text}）`);
else bad(`答完后状态没标出来：${f1 && f1.cls}`);
await sleep(2300);
const f1b = await readChip();
if (f1 && f1b && toSec(f1b.text) < toSec(f1.text) && !/is-over/.test(f1b.cls)) {
  ok(`答完后表继续走（${f1.text} → ${f1b.text}）`);
} else bad(`答完之后表停住了：${f1 && f1.text} → ${f1b && f1b.text} / ${f1b && f1b.cls}`);
await ev(`(()=>{const c=document.querySelector('.drill-choice.is-selected');if(c)c.click();})()`);
await sleep(1200);
const c1 = await readChip();
await sleep(2300);
const c2 = await readChip();
if (c1 && c2 && toSec(c2.text) < toSec(c1.text) && !/is-over/.test(c2.cls)) {
  ok(`清空答案后表继续走（${c1.text} → ${c2.text}）`);
} else bad(`清空答案后表停住了：${c1 && c1.text} → ${c2 && c2.text} / ${c2 && c2.cls}`);

/* 5) 整套到总时限：0:00 + 选项全禁用 + 说明 + 点不动 */
const seeded = await ageStart(SPECIAL, infoA.total);
if (seeded) ok(`把整套用时种到「还差 2 秒到点」并确认已落盘（run=${seeded.run}）`);
else bad('没法把整套用时种进仓库（IDB 读不到种子），后面的到点断言不可信');
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=2`);
await settle();
await sleep(3200);
const out = await readChip();
const os = out && toSec(out.text);
if (out && /is-over/.test(out.cls) && os === 0) ok(`整套到点后读数封在 ${out.text}`);
else bad(`整套到点读数不对：${out && out.text} / ${out && out.cls}`);
if (out && out.locked) ok('到点后选项全部禁用（' + out.controls + ' 个控件）');
else bad(`到点后还能点：${JSON.stringify(out)}`);
if (out && out.note) ok('题面上方给出「本套总时限已用完」说明');
else bad('没有说明为什么写不了，学生只会以为页面坏了');
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(600);
const after = await readChip();
if (after && after.selected === 0) ok('到点后点选项选不中（答案没被写进去）');
else bad('到点后仍然选中了选项');

/* 6) 刷新不重开；换到下一题仍然锁着（整套停答） */
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const again = await readChip();
if (again && /is-over/.test(again.cls) && again.locked && again.note) ok('刷新后仍是关着的（不能刷白拿时间）');
else bad(`刷新把题又打开了：${JSON.stringify(again)}`);
await ev(`document.getElementById('btnNext').click()`);
await sleep(800);
const nextOut = await readChip();
if (nextOut && /is-over/.test(nextOut.cls) && toSec(nextOut.text) === 0 && nextOut.locked && nextOut.note) {
  ok('换到下一题整套仍然锁着（不是一题一 2 分钟）');
} else bad(`下一题意外被放开：${JSON.stringify(nextOut)}`);

/* 7) 320 窄屏：表完整可见、不横向溢出；停答说明也不撑破 */
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=3`);
await settle();
const narrow = await readChip();
if (narrow && narrow.vis && narrow.inView) ok('320 窄屏计时表完整可见');
else bad(`320 窄屏表不可见：${JSON.stringify(narrow)}`);
if (narrow && !narrow.overflowX) ok('320 窄屏无横向溢出（含停答说明）');
else bad('320 窄屏被表或说明撑出横向滚动');

/* 8) 重新作答：整套计时归位，旧停答标记失效 */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
await ev(`(async()=>{const A=window.TD_APP;const st=A.secState(${JSON.stringify(SPECIAL)},true);
  st.submitted=true;st.submittedAt=Date.now();
  try{ if(A.save)A.save(); }catch(e){}
  try{ if(window.TD_SAVE&&window.TD_SAVE.manualSave) await window.TD_SAVE.manualSave(); }catch(e){}
  return st.submitted;})()`);
await sleep(1200);
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
const roEntry = await ev(`(()=>{const b=document.getElementById('drillReadonlyBar');
  const p=document.getElementById('questionPosition');
  const nav=document.getElementById('btnQuestionNav');
  const cg=document.getElementById('specialClockGroup');
  const ck=document.getElementById('drillClock');
  return {bar:!!b, text:p?p.textContent.trim():'', ro:!!(nav&&nav.dataset.readonly),
    clockShown:!!(cg&&getComputedStyle(cg).display!=='none'&&ck&&!ck.hidden),
    clockText:(document.getElementById('clockText')||{}).textContent||''};})()`);
/* 2026-12-21：题面上那条告示条整个删掉，交卷状态落到「底部题号胶囊 → 已交卷 · 查看结果」。
   这里先确认题面干净（没有 #drillReadonlyBar）、胶囊已经切换成成绩入口。 */
if (roEntry && !roEntry.bar && roEntry.ro && /已交卷|Submitted/.test(roEntry.text)) ok(`只读态落在底部胶囊上（${roEntry.text}），题面没有多余告示条`);
else bad(`只读态不对：${JSON.stringify(roEntry)}`);
/* 交卷后时间不再走，但「还剩多少」要看得见：直接按交卷时刻算静态剩余。 */
if (roEntry && roEntry.clockShown && /^\d+:\d{2}$/.test(String(roEntry.clockText).trim())) ok(`只读态仍能看到剩余时间（${roEntry.clockText}）`);
else bad(`只读态看不到剩余时间：${JSON.stringify(roEntry)}`);
/* 2026-12-28：交卷后点胶囊先开题号盘（这一盘就是成绩速览，见 red/green），
   盘底「查看本板块成绩 / View results」再进成绩页。 */
await ev(`(()=>{const b=document.getElementById('btnQuestionNav');if(b)b.click();})()`);
await sleep(900);
const navInReadonly = await ev(`(()=>{const n=document.getElementById('questionNav');return !!(n&&!n.hidden);})()`);
if (navInReadonly) ok('交卷后点胶囊打开题号盘（成绩速览）');
else bad('交卷后胶囊没有打开题号盘');
await ev(`(()=>{const b=document.getElementById('btnFinish');if(b&&!b.hidden)b.click();})()`);
await sleep(1800);
await settle();
const redoReady = await ev(`(()=>{const a=document.getElementById('resultPracticeLink');
  return {url:location.search, found:!!a, redo:!!(a&&a.dataset.redo==='1'), text:a?a.textContent.trim():''};})()`);
if (redoReady && /result=1/.test(redoReady.url) && redoReady.found && redoReady.redo) ok(`胶囊直达成绩页，出现「${redoReady.text}」入口（前置条件）`);
else bad(`成绩页没有重新作答入口：${JSON.stringify(redoReady)}`);
/* 2026-12-19：重新作答改为站内确认弹窗（.td-confirm），点「清空并重做」才执行。 */
await ev(`(()=>{const a=document.getElementById('resultPracticeLink');if(a)a.click();})()`);
await sleep(350);
const cfOk = await ev(`(()=>{const ok=document.querySelector('.td-confirm-ok');if(!ok)return false;ok.click();return true;})()`);
if (cfOk) ok('重新作答先弹站内确认弹窗（不再是原生 confirm）');
else bad('点「重新作答」没有出现站内确认弹窗');
await sleep(2500);
await settle();
const afterRedo = await readChip();
const rs = afterRedo && toSec(afterRedo.text);
if (rs != null && rs >= infoA.total - 30 && rs <= infoA.total) ok(`重新作答后整套计时归位（${afterRedo.text}）`);
else bad(`重新作答后读数不对：${afterRedo && afterRedo.text}，期望约 ${fmt(infoA.total)}`);
if (afterRedo && !afterRedo.locked && !afterRedo.note) ok('重新作答后不再是关着的（旧停答标记已清）');
else bad(`重新作答后还被上一轮锁着：${JSON.stringify(afterRedo)}`);
const staleOut = await ev(`(()=>{try{const o=JSON.parse(localStorage.getItem('tdsat_drill_timeout_v2')||'{}');
  const one=o[${JSON.stringify(SPECIAL)}]||null;
  const st=window.TD_APP&&window.TD_APP.secState(${JSON.stringify(SPECIAL)},false);
  const run=(st&&+st.redoAt)||0;
  return {live:!!(one && (+one.run||0)===run), run:run, raw:one};}catch(e){return 'err';}})()`);
if (staleOut && staleOut !== 'err' && staleOut.live === false) ok(`上一轮的整套停答标记已失效（本轮 run=${staleOut.run}）`);
else bad(`停答标记仍在本轮生效：${JSON.stringify(staleOut)}`);

/* 9) 恢复时间（保留答案）：锁死后点「恢复时间」→ 解锁、时间回满、已写答案不清、还能继续作答 */
await ev(`(()=>{const c=document.querySelector('.drill-choice');if(c)c.click();})()`);
await sleep(1200);
const beforeLock = await readChip();
if (beforeLock && beforeLock.selected === 1) ok('恢复测试前置：先答上当前题（1 个选项选中）');
else bad(`恢复测试前置失败，未选中选项：${JSON.stringify(beforeLock)}`);
const lockSeed = await ev(`(()=>{try{const A=window.TD_APP;const st=A.secState(${JSON.stringify(SPECIAL)},false);const run=(st&&+st.redoAt)||0;
  const total=((A.CATALOG[${JSON.stringify(SPECIAL)}]||[]).length)*120*1000;
  return JSON.stringify([['tdsat_drill_clock_v2',JSON.stringify({${JSON.stringify(SPECIAL)}:{elapsed:total-500,run:run}})],
    ['tdsat_drill_timeout_v2',JSON.stringify({${JSON.stringify(SPECIAL)}:{at:Date.now(),run:run}})]]);}catch(e){return null}})()`);
const lockedSeeded = lockSeed ? await seedBig(JSON.parse(lockSeed)) : false;
if (!lockedSeeded) bad('造锁死前没能把停答标记写进仓库（IDB 读不到），恢复断言不可信');
await goto(`${BASE}/drill.html?sec=${SPECIAL}&i=1`);
await settle();
await sleep(800);
const lockedNow = await readChip();
if (lockedNow && lockedNow.locked && lockedNow.note && toSec(lockedNow.text) === 0) ok('人为造锁死成功（0:00 + 选项禁用 + 提示）');
else bad(`造锁死失败：${JSON.stringify(lockedNow)}`);
const hasRestoreBtn = await ev(`(()=>{const b=document.querySelector('.drill-timeout-note .drill-time-restore');
  if(!b)return false;const r=b.getBoundingClientRect();b.click();return r.width>0&&r.height>0;})()`);
if (hasRestoreBtn) ok('超时提示条里出现「恢复时间（保留答案）」按钮并已点击');
else bad('超时提示条里没有可点的恢复时间按钮');
await sleep(1200);
const restored = await readChip();
if (restored && !restored.locked && !restored.note && !/is-over/.test(restored.cls)) {
  ok(`恢复后题目解锁、提示撤掉（剩余 ${restored.text}）`);
} else bad(`恢复后仍未解锁：${JSON.stringify(restored)}`);
const rs2 = restored && toSec(restored.text);
if (rs2 != null && rs2 >= infoA.total - 15 && rs2 <= infoA.total) ok(`恢复后剩余时间回满到 ${restored.text}`);
else bad(`恢复后读数未回满：${restored && restored.text}，期望约 ${fmt(infoA.total)}`);
if (restored && restored.selected === 1) ok('恢复后已写的答案保留（选中项仍是 1 个）');
else bad(`恢复把答案清掉了：${JSON.stringify(restored)}`);
await ev(`(()=>{const cs=[...document.querySelectorAll('.drill-choice')];const c=cs[1]||cs[0];if(c)c.click();})()`);
await sleep(800);
const afterClick = await readChip();
if (afterClick && !afterClick.locked) ok('恢复后可以继续正常作答（点选项无锁阻）');
else bad('恢复后作答仍被锁');

/* 10) 题号盘底部随时可点的「恢复时间回满」：不需要锁死也能把扣掉的时间回满 */
await sleep(2500);
await ev(`(()=>{const b=document.getElementById('btnQuestionNav');if(b)b.click();})()`);
await sleep(900);
const panelBtn = await ev(`(()=>{const b=document.getElementById('drillTimeRestorePanel');
  if(!b||b.hidden)return false;const r=b.getBoundingClientRect();if(r.width<=0)return false;b.click();return true;})()`);
if (panelBtn) ok('题号盘面板里出现「恢复时间回满（保留答案）」入口并已点击');
else bad('题号盘里没有恢复时间入口');
await sleep(1200);
const panelRestored = await readChip();
const navClosed = await ev(`(()=>{const n=document.getElementById('questionNav');return !!(n&&n.hidden);})()`);
const prs = panelRestored && toSec(panelRestored.text);
if (navClosed && prs != null && prs >= infoA.total - 15 && prs <= infoA.total && panelRestored.selected === 1) {
  ok(`题号盘回满生效：弹层已关、剩余 ${panelRestored.text}、答案保留`);
} else bad(`题号盘回满不对：navClosed=${navClosed} chip=${JSON.stringify(panelRestored)}`);

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：专项训练整套总计时（总题数 × 2 分钟 / 跨题连续 / 到点整套停答 / 刷新不重开 / 重做归位 / 窄屏）');
process.exit(0);