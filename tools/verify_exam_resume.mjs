#!/usr/bin/env node
/* tools/verify_exam_resume.mjs — 模考中断恢复 + 计时器跨刷新（只动浏览器 localStorage）
 *
 * 为什么补：模考最疼的体验是「答到一半刷新/关标签，22 题白做」。
 * exam.js 靠 pagehide 存档 + resumeStage 提示接续，这段逻辑没人端到端点过，
 * 一旦上游改动把存档写坏，页面会安静地退回「重新开始」而没人报警。
 *
 * 覆盖：
 *   1. ?mode=mock 入口 Start 可见
 *   2. 答 3 题推进到第 4 题
 *   3. 刷新后入口出现 Continue 类文案（不是 Start）
 *   4. 点继续 → 回到第 4 题（答题内容没丢）
 *   5. 倒计时是跨刷新累计的（不是刷新后重置成满时长）
 *
 * 用法：
 *   node tools/verify_exam_resume.mjs
 *   node tools/verify_exam_resume.mjs --base https://timnotcook.github.io/SAT-Math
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
  const srv = await startStaticServer(ROOT, { mark: '.verify-resume-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); };

const CDP = 9800 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tempProfile('resume-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
const goto = async (u, w = 4000) => { await send('Page.navigate', { url: u }); await sleep(w); };
const clock = `(function(){var e=document.getElementById('clockText');var m=(e?e.textContent:document.body.innerText||'').match(/(\\d+):(\\d+)/);return m?(parseInt(m[1],10)*60+parseInt(m[2],10)):null;})()`;
const qnum = `(function(){var t=(document.body.innerText||'').replace(/\\s+/g,' ');var m=t.match(/Question (\\d+) of 22/);if(m)return parseInt(m[1],10);m=t.match(/第\\s*(\\d+)\\s*\\/\\s*22\\s*题/);return m?parseInt(m[1],10):null;})()`;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });

/* 1. 入口 */
await goto(`${BASE}/exam.html?mode=mock`, 4500);
const entry = await ev(`(function(){var b=document.getElementById('btnStart');return {txt:(b&&b.textContent||'').trim(),vis:!!(b&&b.offsetParent!==null)};})()`);
/* 界面语言跟浏览器走：中文环境按钮就是「开始模考」，不能只认 Start。 */
check('模考入口 Start 可见', entry?.vis === true && /Start|开始/i.test(entry?.txt || ''), JSON.stringify(entry));

await ev(`document.getElementById('btnStart').click()`);
await sleep(900);
/* Start 现在先到 Directions；真正开答要再点一次。 */
await ev(`(function(){var b=document.getElementById('btnDirContinue');if(b)b.click();})()`);
await sleep(1600);
const clockStart = await ev(clock);
await ev(`(function(){var b=document.querySelector('.exam-choice, [role=radio], .opt');if(b)b.click();})()`);
await sleep(400);
for (let k = 0; k < 3; k++) {
  await ev(`(function(){var n=document.getElementById('btnNext');if(n)n.click();})()`);
  await sleep(500);
  if (k < 2) { await ev(`(function(){var b=document.querySelector('.exam-choice, [role=radio], .opt');if(b)b.click();})()`); await sleep(350); }
}

/* 2. 推进到第 4 题 */
const qBefore = await ev(qnum);
check('答 3 题后停在第 4 题', qBefore === 4, `q=${qBefore}`);

/* 2b. 标记这一题（并确认落盘），刷新后必须还在——标记丢了学生就找不回要复查的题 */
await ev(`document.getElementById('btnMark').click()`);
await sleep(600);
const markBefore = await ev(`(function(){var b=document.getElementById('btnMark');
  return {pressed:b.getAttribute('aria-pressed'), label:(document.getElementById('markLabel')||{}).textContent};})()`);
check('刷新前已标记当前题', markBefore?.pressed === 'true', JSON.stringify(markBefore));

/* 3-4. 刷新 → 继续 */
await send('Page.reload', {});
await sleep(5000);
const afterReload = await ev(`(function(){var b=document.getElementById('btnStart');
  var t=(document.body.innerText||'').replace(/\\s+/g,' ');
  return {txt:(b&&b.textContent||'').trim(), vis:!!(b&&b.offsetParent!==null), hasCont:/Continue|Resume|继续/i.test(t)};})()`);
check('刷新后入口变成继续（不是重新 Start）',
  afterReload?.vis === true && /Continue|Resume|继续/i.test(afterReload?.txt || ''), JSON.stringify(afterReload));

await ev(`document.getElementById('btnStart').click()`);
await sleep(2200);
const qAfter = await ev(qnum);
check('点继续回到刷新前那一题', qAfter === 4, `q=${qAfter}`);

const markAfter = await ev(`(function(){var b=document.getElementById('btnMark');
  return {pressed:b.getAttribute('aria-pressed'), label:(document.getElementById('markLabel')||{}).textContent};})()`);
check('刷新续卷后 Mark for Review 状态保留', markAfter?.pressed === 'true', JSON.stringify(markAfter));

/* 5. 计时器累计 */
const clockAfter = await ev(clock);
const dropped = (typeof clockStart === 'number' && typeof clockAfter === 'number') ? (clockStart - clockAfter) : null;
check('倒计时跨刷新累计（未重置为满时长）',
  dropped !== null && dropped >= 5 && dropped <= 60, `start=${clockStart} after=${clockAfter} 消耗=${dropped}`);

/* 6. 记录页出现未做完条目（存档落盘了） */
await goto(`${BASE}/history.html`, 4000);
const hist = await ev(`(function(){var t=(document.body.innerText||'').replace(/\\s+/g,' ');
  return {n:document.querySelectorAll('.hist-bar').length, unf:/未做完|Incomplete|not submitted/i.test(t),
    cont:/继续这卷|Continue/i.test(t), text:t.slice(0,180)};})()`);
check('模考记录页有未做完条目且可继续',
  hist?.n >= 1 && (hist?.unf === true || hist?.cont === true), JSON.stringify(hist));

check('全程无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));

const passed = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'exam-resume.json'), JSON.stringify(results, null, 1));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
console.log(`\n${passed}/${results.length} 通过`);
cleanup();
if (server) server.stop();
process.exit(passed === results.length ? 0 : 1);
