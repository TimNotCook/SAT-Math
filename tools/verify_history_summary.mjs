#!/usr/bin/env node
/* tools/verify_history_summary.mjs — 只有汇总、没有逐题明细的成绩记录
 *
 * 事故：旧版本 / 云端合并 / 手工导入的成绩记录可能只有 total、correct，
 * 没有 detail。记录页把「错题（0）」当成真的零错题，展开后印「本次全部答对」，
 * 同一张卡上面却写着「答对 31 / 44」——对着一张 70% 的成绩单宣布全对。
 *
 * 断言（中文 + 英文两套文案都跑）：
 *   ① 汇总记录写明「只保留了汇总成绩 / only kept the summary」；
 *   ② 汇总记录不再出现「全部答对 / All correct」；
 *   ③ 有完整 detail 且真全对的记录仍然显示「全部答对 / All correct」；
 *   ④ 只有 estimate.scaled、没有 total/correct/detail 的记录不显示「答对 0 / 0」；
 *   ⑤ detail 只覆盖部分题目、汇总并非全对时不宣布全对；
 *   ⑥ detail 条数超过卷长上限时不出现「45 / 44」或 102%；
 *   ⑦ 没有逐题明细的汇总记录不再印「暂无补强建议」；
 *   ⑧ 明细只覆盖部分题目时，补强建议明确说无法完整判断；
 *   ⑨ 汇总本身全对但没有 detail 时，不印「无法判断」和「全部答对」打架。
 * 用法：node tools/verify_history_summary.mjs [--base URL]
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { CHROME, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ''; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let BASE = argVal('--base');
let server = null;
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify-history-summary' }); BASE = server.base; }

const CDP = 9600 + Math.floor(Math.random() * 150);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('vhs-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {} await sleep(250); }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0; const pending = new Map(); const exceptions = [];
ws.addEventListener('message', (evm) => {
  const m = JSON.parse(evm.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails || {};
    exceptions.push(`${d.text || ''} ${d.exception ? (d.exception.description || '') : ''}`.trim().slice(0, 300));
  }
});
const send = (method, params = {}) => new Promise((r) => {
  const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000);
});
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
async function nav(path) {
  await send('Page.navigate', { url: BASE + path });
  for (let i = 0; i < 80; i++) { await sleep(120); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(1600);
}
await send('Runtime.enable');
await send('Page.enable');

/* 汇总记录 + 边界记录。日期固定，顺序稳定：
   0 汇总模考（默认展开）、1 汇总抽查、2 详细全对、3 汇总 10/10、
   4 只有 scaled、5 明细只覆盖 25/30、6 明细 45 条超过 44 题上限。 */
await nav('/history.html');
await ev(`(function(){
  var now = Date.now();
  var detailOk = [];
  for (var i = 0; i < 25; i++) detailOk.push({ id: 'VHS-' + i, unit: 1, correct: true, given: 'A' });
  var detail45 = [];
  for (var j = 0; j < 45; j++) detail45.push({ id: 'VHS45-' + j, unit: 1, correct: true, given: 'A' });
  localStorage.setItem('tdsat_exam_suite_results_v1', JSON.stringify([
    { mode:'mock', date:now, owner:'guest', total:44, correct:31, estimate:530 },
    { mode:'quiz', date:now-60000, owner:'guest', unit:1, section:'1.1', total:25, correct:20 },
    { mode:'quiz', date:now-120000, owner:'guest', unit:1, section:'1.1', total:25, correct:25, detail:detailOk },
    { mode:'quiz', date:now-180000, owner:'guest', unit:1, section:'1.1', total:10, correct:10 },
    { mode:'mock', date:now-240000, owner:'guest', estimate:{ scaled:530 } },
    { mode:'quiz', date:now-300000, owner:'guest', unit:1, section:'1.1', total:30, correct:25, detail:detailOk },
    { mode:'mock', date:now-360000, owner:'guest', detail:detail45 }
  ]));
  return true;
})()`);
await nav('/history.html');

async function readBars() {
  /* 读 .hist-body 的 textContent，不依赖展开动画/焦点：文档里就算折叠，
     文案也已经渲染好了，断言的是文案本身而不是可见性。 */
  return await ev(`[...document.querySelectorAll('.hist-bar')].map(function(el){
    var body = el.querySelector('.hist-body');
    return {
      head: (el.querySelector('.hist-bar-head').innerText || '').replace(/\\s+/g,' ').trim(),
      body: body ? (body.textContent || '').replace(/\\s+/g,' ').trim() : ''
    };
  })`);
}

const results = [];
for (const lang of ['zh', 'en']) {
  if (lang === 'en') { await ev(`localStorage.setItem('tdsat_lang','en')`); await nav('/history.html'); }
  const bars = await readBars();
  const checks = [];
  const sum = (bars[0] && bars[0].body) || '', quiz = (bars[1] && bars[1].body) || '', ok = (bars[2] && bars[2].body) || '', allSum = (bars[3] && bars[3].body) || '';
  const scaledOnlyHead = (bars[4] && bars[4].head) || '', scaledOnly = (bars[4] && bars[4].body) || '';
  const partial = (bars[5] && bars[5].body) || '';
  const overHead = (bars[6] && bars[6].head) || '', over = (bars[6] && bars[6].body) || '';
  if (lang === 'zh') {
    checks.push(['汇总模考写明只保留汇总', /只保留了汇总成绩/.test(sum) && /31\s*\/\s*44/.test(sum)]);
    checks.push(['汇总模考不再宣布全对', !/全部答对/.test(sum) && !/暂无补强建议/.test(sum) && /没有保存逐题明细，无法判断该补哪块/.test(sum)]);
    checks.push(['汇总抽查不宣布全对', !/全部答对/.test(quiz) && !/暂无补强建议/.test(quiz) && /没有保存逐题明细，无法判断该补哪块/.test(quiz)]);
    checks.push(['有明细的全对记录仍然显示全对', /全部答对/.test(ok)]);
    checks.push(['汇总本身全对（10/10）仍显示全对', /全部答对/.test(allSum) && !/无法判断/.test(allSum) && /汇总成绩显示全对；这条记录没有保存逐题明细可供复盘/.test(allSum)]);
    checks.push(['只有换算分的记录不再显示答对 0 / 0', /530\s*\/\s*800/.test(scaledOnlyHead) && !/0\s*\/\s*0/.test(scaledOnly) && /没有保存答对题数/.test(scaledOnly) && !/暂无补强建议/.test(scaledOnly) && /无法判断该补哪块/.test(scaledOnly)]);
    checks.push(['部分明细不宣布全对', !/全部答对/.test(partial) && /25\s*\/\s*30/.test(partial) && /5 题明细没有保存/.test(partial) && !/暂无补强建议/.test(partial) && /无法完整判断该补哪块/.test(partial)]);
    checks.push(['超长明细不出现 45 / 44', !/45\s*\/\s*44/.test(overHead + over) && !/102%/.test(overHead + over) && /44\s*\/\s*44/.test(over)]);
  } else {
    checks.push(['summary mock explains missing detail', /only kept the summary/i.test(sum) && /31\s*\/\s*44/.test(sum)]);
    checks.push(['summary mock no longer claims all correct', !/All correct/i.test(sum) && !/No extra focus areas/i.test(sum) && /No per-question detail was saved, so weak areas cannot be identified/i.test(sum)]);
    checks.push(['summary quiz no longer claims all correct', !/All correct/i.test(quiz) && !/No extra focus areas/i.test(quiz) && /No per-question detail was saved, so weak areas cannot be identified/i.test(quiz)]);
    checks.push(['detailed all-correct record still says all correct', /All correct/i.test(ok)]);
    checks.push(['summary that says 10/10 still says all correct', /All correct/i.test(allSum) && !/weak areas cannot be identified/i.test(allSum) && /summary shows a perfect score; no per-question detail/i.test(allSum)]);
    checks.push(['scaled-only record no longer says 0 / 0', /530\s*\/\s*800/.test(scaledOnlyHead) && !/0\s*\/\s*0/.test(scaledOnly) && /No per-question score or detail/i.test(scaledOnly) && !/No extra focus areas/i.test(scaledOnly) && /weak areas cannot be identified/i.test(scaledOnly)]);
    checks.push(['partial detail does not claim all correct', !/All correct/i.test(partial) && /25\s*\/\s*30/.test(partial) && /5 row\(s\) were not saved/i.test(partial) && !/No extra focus areas/i.test(partial) && /weak areas cannot be fully identified/i.test(partial)]);
    checks.push(['over-cap detail never says 45 / 44', !/45\s*\/\s*44/.test(overHead + over) && !/102%/.test(overHead + over) && /44\s*\/\s*44/.test(over)]);
  }
  results.push({ lang, bars: bars.map((b) => (b.head + ' || ' + b.body).slice(0, 180)), checks });
}

const failed = results.flatMap((r) => r.checks.filter(([, okv]) => !okv).map(([name]) => `${r.lang}: ${name}`));
const bad = exceptions.filter((x) => !/favicon/i.test(x));
console.log(JSON.stringify({ results, exceptions: bad }, null, 1));
const okAll = failed.length === 0 && bad.length === 0;
console.log(okAll ? '✅ 汇总-only 记录：不再假称全对，明细全对记录不受影响'
  : '❌ 记录页文案不合格：' + failed.join(' / ') + (bad.length ? '（异常：' + bad.join(' / ') + '）' : ''));
cleanup();
process.exit(okAll ? 0 : 1);
