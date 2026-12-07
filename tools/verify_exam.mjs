#!/usr/bin/env node
/* tools/verify_exam.mjs — 模考页端到端冒烟（只动浏览器 localStorage，不写仓库文件）
 *
 * 为什么补这一项：exam 页此前零 e2e 覆盖，只有 `node --check` 语法检查。
 * 第 30 批的教训——并发会话整体重写 exam.html 把题库加载失败的兜底抹掉，
 * 线上退化成「Start 点不动的死页」，而验收全绿，因为没人真点过 Start。
 *
 * 覆盖：
 *   1. 无 ?mode= 进入 → 按设计落到 drill.html（防有人删掉 redirect 变白页）
 *   2. ?mode=mock → Start 可见可点 → 进第 1 题（题号格式 + 选项已渲染）
 *   3. 点选项 → 该选项 aria-checked=true（模考页选中态用 aria-checked，不是 aria-pressed）
 *   4. Next → 题号推进
 *   5. 交卷 → 确认 → 进 Module 2（题号回到第 1 题，成绩页还没出现）
 *   6. Module 2 再答一题 → 交卷 → 成绩页出现且分数文本非空
 *   7. 全程无 JS 异常；390 宽下列表页无横向溢出
 *
 * 用法：
 *   node tools/verify_exam.mjs
 *   node tools/verify_exam.mjs --base https://timnotcook.github.io/SAT-Math
 *   CHROME_BIN=/usr/bin/chromium node tools/verify_exam.mjs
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
const HAS_BASE = args.includes('--base');
const OUT = resolve(argVal('--out', '/tmp/exam-proof'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!HAS_BASE) {
  const srv = await startStaticServer(ROOT, { mark: '.verify-exam-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

mkdirSync(OUT, { recursive: true });

const CDP_PORT = 9400 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${tempProfile('vex-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} };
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

const goto = async (url, readyExpr = 'document.readyState', extra = 1800) => {
  await send('Page.navigate', { url });
  for (let i = 0; i < 120; i++) {
    await sleep(120);
    const r = await ev(readyExpr);
    if (r === 'complete' || r === true) break;
  }
  await sleep(extra);
};

/* ---------- 1. 无 mode 参数：按设计补成模考（bc4edd9 起不再静默回题目） ---------- */
await goto(`${BASE}/exam.html`);
await sleep(1200);
const noMode = await ev(`(function(){return {landed:location.pathname.split('/').pop()+location.search,isMock:document.body.classList.contains('is-mock'),title:document.title};})()`);
check('exam.html 无 mode 参数时补成模考（不是白页）', noMode?.isMock === true, JSON.stringify(noMode));

/* ---------- 2. 正式开考 ---------- */
await goto(`${BASE}/exam.html?mode=mock`);
/* 静态按钮在 exam.js/题库就绪前是 disabled；只等 1.2s 后在弱网会点到禁用按钮，
   随后整条链停在 intro。先等 enabled + __TD_EXAM__。 */
for (let i = 0; i < 100; i++) {
  const ready = await ev(`(function(){var b=document.getElementById('btnStart');
    return !!(b && b.offsetParent!==null && !b.disabled && window.__TD_EXAM__);})()`).catch(() => false);
  if (ready) break;
  await sleep(250);
}
const startInfo = await ev(`(function(){
  var b=document.getElementById('btnStart');
  if(!b) return {ok:false, why:'no btnStart'};
  var r=b.getBoundingClientRect();
  return {ok:!!b.getClientRects().length && r.width>40 && r.height>20, txt:(b.textContent||'').trim(), w:Math.round(r.width), h:Math.round(r.height)};
})()`);
check('模考入口 Start 可见可点', startInfo?.ok, JSON.stringify(startInfo));

await ev(`document.getElementById('btnStart').click()`);
/* 说明页点掉后轮询题面，别再拿固定 3.4s 赌弱网。 */
for (let i = 0; i < 60; i++) {
  const moved = await ev(`(function(){
    var b=document.getElementById('btnDirContinue');
    if (b && b.offsetParent!==null) { b.click(); return 'dir'; }
    return document.querySelector('#answerArea .drill-choice') ? 'ready' : 'wait';})()`).catch(() => 'wait');
  if (moved === 'ready') break;
  await sleep(200);
}
await sleep(400);
const q1 = await ev(`(function(){
  var p=document.getElementById('questionPosition');
  var n=document.querySelectorAll('#answerArea .drill-choice').length;
  return {txt:(p&&p.textContent||'').trim(), n:n, m:/Question\\s+1\\s+of\\s+(\\d+)/.test((p&&p.textContent||''))};
})()`);
check('点 Start 进入第 1 题且选项已渲染', q1?.m === true && q1?.n >= 2, JSON.stringify(q1));

/* ---------- 3. 选中态 ---------- */
await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice');if(b)b.click();})()`);
await sleep(500);
const picked = await ev(`document.querySelectorAll('#answerArea .drill-choice[aria-checked="true"]').length`);
check('点选项后该选项标记为已选（aria-checked=true）', picked === 1, `ariaChecked=${picked}`);

/* ---------- 3b. Mark for Review（Bluebook 核心交互） ---------- */
await ev(`document.getElementById('btnMark').click()`);
await sleep(500);
const marked = await ev(`(function(){
  var b=document.getElementById('btnMark');
  return {pressed:b.getAttribute('aria-pressed'), label:(document.getElementById('markLabel')||{}).textContent,
    cells:document.querySelectorAll('.is-marked').length};
})()`);
check('点 Mark for Review 后按钮点亮、答题卡同步标记',
  marked?.pressed === 'true' && /Marked/.test(marked?.label || '') && (marked?.cells || 0) >= 1,
  JSON.stringify(marked));

await ev(`document.getElementById('btnMark').click()`);
await sleep(500);
const unmarked = await ev(`(function(){var b=document.getElementById('btnMark');
  return {pressed:b.getAttribute('aria-pressed'), label:(document.getElementById('markLabel')||{}).textContent};})()`);
check('再点一次可取消标记（回到 Mark for Review）',
  unmarked?.pressed === 'false' && /^Mark for Review/.test(unmarked?.label || ''), JSON.stringify(unmarked));

/* ---------- 4. 题号推进 ---------- */
const before = q1?.txt;
await ev(`document.getElementById('btnNext').click()`);
await sleep(600);
const after = await ev(`(document.getElementById('questionPosition')||{}).textContent`);
check('Next 后题号推进到第 2 题', /Question\s+2\b/.test(after || '') && after !== before, `${before} → ${after}`);

/* ---------- 5. 交卷 → Module 2 ---------- */
await ev(`document.getElementById('btnSubmit').click()`);
await sleep(1200);
await ev(`document.getElementById('btnSubConfirm').click()`);
await sleep(2500);
const m2 = await ev(`(function(){
  var p=document.getElementById('questionPosition');
  var score=document.getElementById('resScore');
  return {pos:(p&&p.textContent||'').trim(), scoreShown:!!(score&&score.getClientRects().length)};
})()`);
check('第一模块交卷后进入 Module 2（回到第 1 题、成绩页尚未出现）', /Question\s+1\b/.test(m2?.pos || '') && m2?.scoreShown === false, JSON.stringify(m2));

/* ---------- 6. Module 2 交卷 → 成绩页 ---------- */
await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice');if(b)b.click();})()`);
await sleep(400);
await ev(`document.getElementById('btnSubmit').click()`);
await sleep(1200);
await ev(`document.getElementById('btnSubConfirm').click()`);
await sleep(3000);
const res = await ev(`(function(){
  var s=document.getElementById('resScore');
  var t=document.getElementById('resTitle');
  var body=(document.body.innerText||'').replace(/\\s+/g,' ');
  return {
    scoreShown:!!(s&&s.getClientRects().length),
    score:(s&&(s.textContent||'').trim())||'',
    title:(t&&(t.textContent||'').trim())||'',
    submitted:/Submitted|已交卷/.test(body),
    ovf:document.documentElement.scrollWidth-innerWidth
  };
})()`);
check('两模块交卷后成绩页出现且分数非空', res?.scoreShown === true && res?.score !== '', JSON.stringify(res));
check('成绩页有明确的交卷状态文案', res?.submitted === true, `body.hasSubmitted=${res?.submitted}`);
check('成绩页 390 宽无横向溢出', (res?.ovf ?? 1) <= 1, `ovf=${res?.ovf}`);

/* ---------- 7. 单元抽查分支（?mode=quiz）：和模考走的是两套渲染/文案 ---------- */
await goto(`${BASE}/exam.html?mode=quiz&unit=2`);
const quizIntro = await ev(`(function(){
  var b=document.getElementById('btnStart');
  return {btn:(b&&b.textContent||'').trim(), vis:!!(b&&b.getClientRects().length),
    ctx:(document.getElementById('contextTitle')||{}).textContent};
})()`);
check('单元抽查入口可见（按钮=开始单元抽查、上下文=单元抽查）',
  quizIntro?.vis === true && /开始单元抽查|Start/i.test(quizIntro?.btn || '') && quizIntro?.ctx === '单元抽查',
  JSON.stringify(quizIntro));

/* 题库没就绪时 Start 是 disabled 的，先等它真的可点再点，别把「还没加载完」判成产品坏。 */
for (let i = 0; i < 80; i++) {
  const ready = await ev(`(function(){var b=document.getElementById('btnStart');return !!b&&!b.disabled&&b.getClientRects().length>0;})()`);
  if (ready) break;
  await sleep(250);
}
await ev(`document.getElementById('btnStart').click()`);
await sleep(700);
await ev(`(function(){var b=document.getElementById('btnDirContinue');if(b&&b.offsetParent!==null)b.click();})()`);
/* 单元抽查要从题库按 unit 抽题/渲染，unit=2 在慢机器上 2.5s 可能还没画完；
   固定 sleep 会读成「没进题」，这里轮询到题号与选项都就绪（最多 12s）。 */
let quizQ1 = { pos: '', n: 0 };
const q1Deadline = Date.now() + 12000;
while (Date.now() < q1Deadline) {
  quizQ1 = await ev(`(function(){
    var p=document.getElementById('questionPosition');
    return {pos:(p&&p.textContent||'').trim(), n:document.querySelectorAll('#answerArea .drill-choice').length};
  })()`);
  if ((quizQ1?.pos || '') && (quizQ1?.n || 0) >= 2) break;
  await sleep(400);
}
check('抽查进第 1 题（中文题号）且选项已渲染',
  /第\s*1\s*\/\s*\d+/.test(quizQ1?.pos || '') && (quizQ1?.n ?? 0) >= 2, JSON.stringify(quizQ1));

await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice');if(b)b.click();})()`);
/* 选中态是点击后异步写入的，轮询到 aria-checked 出现（最多 4s）。 */
let quizPicked = 0;
const pickDeadline = Date.now() + 4000;
while (Date.now() < pickDeadline) {
  quizPicked = await ev(`document.querySelectorAll('#answerArea .drill-choice[aria-checked="true"]').length`);
  if (quizPicked === 1) break;
  await sleep(300);
}
check('抽查选中态可用（aria-checked=true）', quizPicked === 1, `ariaChecked=${quizPicked}`);

await ev(`document.getElementById('btnSubmit').click()`);
await sleep(1200);
await ev(`document.getElementById('btnSubConfirm').click()`);
await sleep(3000);
const quizRes = await ev(`(function(){
  var s=document.getElementById('resScore');
  return {scoreShown:!!(s&&s.getClientRects().length), score:(s&&(s.textContent||'').trim())||'',
    ovf:document.documentElement.scrollWidth-innerWidth};
})()`);
check('抽查交卷后成绩页出现且分数非空', quizRes?.scoreShown === true && quizRes?.score !== '', JSON.stringify(quizRes));
check('抽查成绩页 390 宽无横向溢出', (quizRes?.ovf ?? 1) <= 1, `ovf=${quizRes?.ovf}`);

/* ---------- 8. 英文界面（防止改文案时只改中文分支） ---------- */
await goto(`${BASE}/drill.html`);
await ev(`localStorage.setItem('tdsat_lang','en')`);
await goto(`${BASE}/drill.html?result=1&sec=1.1`,
  "document.readyState === 'complete' && (function(){var v=document.getElementById('resultView'),t=document.getElementById('resultTitle'),l=document.getElementById('resultLead');return !!(v && !v.hidden && t && t.textContent.trim() && l && l.textContent.indexOf('No record of this practice')>=0);})()",
  600);
const enEmpty = await ev(`(function(){
  var t=(document.body.innerText||'').replace(/\\s+/g,' ');
  return {lang:document.documentElement.getAttribute('data-lang'),
    enHint:t.indexOf('No record of this practice on this device')>=0,
    zhLeak:t.indexOf('没有这次练习的记录')>=0};
})()`);
check('英文界面下无记录成绩页出英文说明、无中文残留',
  enEmpty?.lang === 'en' && enEmpty?.enHint === true && enEmpty?.zhLeak === false, JSON.stringify(enEmpty));

await goto(`${BASE}/exam.html?mode=quiz&unit=2`,
  "document.readyState === 'complete' && (function(){var c=document.getElementById('contextTitle'),b=document.getElementById('btnStart');return !!(c && b && document.documentElement.getAttribute('data-lang')==='en' && c.textContent.trim());})()",
  600);
const enQuiz = await ev(`(function(){
  var c=document.getElementById('contextTitle'), b=document.getElementById('btnStart');
  return {ctx:(c&&c.textContent||'').trim(), btn:(b&&b.textContent||'').trim()};
})()`);
/* 上面刚交过一次抽查，按钮会变成「View score report」——两种都算对，
   真正要锁的是英文标题不能退回中文「单元抽查」。 */
check('英文界面下抽查入口是 Unit quiz（按钮非中文）',
  enQuiz?.ctx === 'Unit quiz' && /Start quiz|View score/i.test(enQuiz?.btn || '') && !/单元|成绩报告/.test(enQuiz?.btn || ''),
  JSON.stringify(enQuiz));

/* 复位语言，别把英文偏好留给下一个跑这套脚本的人 */
await ev(`localStorage.setItem('tdsat_lang','zh')`);

/* ---------- 9. 异常 ---------- */
check('全程无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));

const passed = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'exam.json'), JSON.stringify(results, null, 1));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
if (server) server.stop();
process.exit(passed === results.length ? 0 : 1);
