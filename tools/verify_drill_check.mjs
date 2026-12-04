#!/usr/bin/env node
/* tools/verify_drill_check.mjs — 练习页交卷前的「检查作答」闭环
 *
 * 契约：
 *   点「完成本板块并查看结果」→ 停在检查页，不写 submitted、不跳成绩页；
 *   检查页统计已答/未答/标记，题号可点回原题；
 *   点「提交本板块」后才进成绩页。
 *
 * 用法：
 *   node tools/verify_drill_check.mjs
 *   node tools/verify_drill_check.mjs --base http://127.0.0.1:8903
 */
import { spawn } from 'child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!BASE) {
  const srv = await startStaticServer(process.cwd(), { mark: '.verify-drill-check-marker' });
  BASE = srv.base;
  server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });

const CDP = 9200 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tempProfile('drill-check-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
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
  if (m.method === 'Page.loadEventFired') {
    // 页面自己切视图，不阻塞消息循环
  }
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || {}); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++mid;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(method + ' timeout')); } }, 30000);
});
const ev = async (expression, timeout = 30000) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed');
  return r.result?.value;
};
const waitFor = async (expr, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await ev(expr, timeout)) return true; } catch (e) {}
    await sleep(120);
  }
  return false;
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.1&i=1` });
  await waitFor(`document.readyState === 'complete'`, 30000);
  await waitFor(`!!document.querySelector('#answerArea .drill-choice')`, 20000);

  /* 先答第 1 题，检查页才会出现 1 已答 / 24 未答 的真实对比 */
  const picked = await ev(`(function(){
    var b=document.querySelector('#answerArea .drill-choice[data-choice="A"]');
    if(!b) return null; b.click(); return b.dataset.choice; })()`);
  check('第 1 题可作答', picked === 'A', `picked=${picked}`);
  await sleep(600);

  const early = await ev(`(function(){
    var b=document.getElementById('btnFinish');
    if(!b) return 'no-finish';
    b.click();
    return { check: !document.getElementById('checkView').hidden,
             result: !document.getElementById('resultView').hidden,
             question: !document.getElementById('questionView').hidden }; })()`);
  await sleep(500);
  check('点交卷先进入检查页', early && early.check === true, JSON.stringify(early));
  check('检查页不直接展示成绩页', early && early.result === false, JSON.stringify(early));

  const stats = await ev(`(function(){
    var cv=document.getElementById('checkView');
    return {
      title:(document.getElementById('checkTitle')||{}).textContent,
      answered:(document.getElementById('checkAnswered')||{}).textContent,
      unanswered:(document.getElementById('checkUnanswered')||{}).textContent,
      marked:(document.getElementById('checkMarked')||{}).textContent,
      grid:(document.querySelectorAll('#checkGrid button')).length,
      buttons:(document.querySelectorAll('#checkGrid button')).length
    }; })()`);
  check('检查页标题正确', stats && stats.title === '检查你的作答', JSON.stringify(stats));
  check('检查页统计 1 已答 / 24 未答 / 25 题号',
    stats && stats.answered === '1 / 25' && stats.unanswered === '24' && stats.grid === 25, JSON.stringify(stats));
  check('检查页未答数字与题号一致', stats && stats.unanswered === '24' && stats.answered === '1 / 25', JSON.stringify(stats));

  const submittedEarly = await ev(`(function(){
    try { var s=JSON.parse(localStorage.getItem('tdsat_drill_v1')||'{}');
      var sec=s.sections && s.sections['1.1']; return !!(sec && sec.submitted); }
    catch(e){ return 'parse-error'; } })()`);
  check('检查页未写 submitted', submittedEarly === false, `submitted=${submittedEarly}`);

  /* 点第 2 题号回到原题：检查页关闭，题目页打开，题号变成 2 */
  const jump = await ev(`(function(){
    var b=document.querySelector('#checkGrid button[data-index="1"]');
    if(!b) return 'missing'; b.click(); return 'ok'; })()`);
  await sleep(700);
  const back = await ev(`(function(){
    var cv=document.getElementById('checkView'), qv=document.getElementById('questionView');
    var pos=(document.getElementById('questionPosition')||{}).textContent||'';
    return { checkHidden: cv.hidden, questionVisible: !qv.hidden, pos:pos }; })()`);
  check('检查页题号可回到原题', jump === 'ok' && back.checkHidden && back.questionVisible, JSON.stringify(back));
  check('回到的是第 2 题', /2\s*\/\s*25/.test(back.pos || ''), back.pos);

  /* 再交卷，这次从检查页提交，才允许出现成绩页 */
  await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice'); if(b) b.click();})()`);
  await sleep(500);
  await ev(`document.getElementById('btnQuestionNav').click()`);
  await sleep(300);
  await ev(`document.getElementById('btnFinish').click()`);
  await sleep(500);
  const second = await ev(`(function(){ return { check:!document.getElementById('checkView').hidden,
    result:!document.getElementById('resultView').hidden }; })()`);
  check('再次交卷仍先进检查页', second.check === true && second.result === false, JSON.stringify(second));
  const submitLabel = await ev(`(document.getElementById('btnCheckSubmit')||{}).textContent`);
  check('提交按钮文案', submitLabel === '提交本板块', submitLabel);
  await ev(`document.getElementById('btnCheckSubmit').click()`);
  const resultShown = await waitFor(`(function(){ var r=document.getElementById('resultView');
    return !!(r && !r.hidden && document.getElementById('resultRight')); })()`, 20000);
  check('点提交后才进成绩页', resultShown, `check=${await ev(`!document.getElementById('checkView').hidden`)}`);

  const stat = await ev(`(function(){var g=function(id){var e=document.getElementById(id);return e?e.textContent.trim():''};
    return g('resultAccuracy')+'|'+g('resultBlank')+'|'+g('resultRight');})()`);
  check('成绩页有本轮记录', /^0%\|(2[0-9]|[0-9])\|0$/.test(stat || ''), stat || 'empty');

  /* 英文界面：走真实交卷路径（最后一题点「下一题」）同样先停在 Check your work */
  await ev(`localStorage.setItem('tdsat_lang','en')`);
  await send('Page.navigate', { url: `${BASE}/drill.html?sec=1.3&unit=1&i=99` });
  await waitFor(`location.search.indexOf('sec=1.3') > -1 && document.readyState === 'complete'`, 30000);
  await waitFor(`!!document.querySelector('#answerArea .drill-choice')`, 20000);
  await sleep(400);
  await ev(`(function(){var b=document.querySelector('#answerArea .drill-choice'); if(b) b.click();})()`);
  await sleep(500);
  await ev(`document.getElementById('btnNext').click()`);
  await sleep(600);
  const en = await ev(`(function(){ return {
    title:(document.getElementById('checkTitle')||{}).textContent,
    answered:(document.getElementById('checkAnswered')||{}).textContent,
    submit:(document.getElementById('btnCheckSubmit')||{}).textContent,
    back:(document.getElementById('btnCheckBack')||{}).textContent,
    visible:!document.getElementById('checkView').hidden,
    result:!document.getElementById('resultView').hidden
  }; })()`);
  check('英文界面同样先进检查页', en && en.visible && !en.result, JSON.stringify(en));
  check('英文检查页标题/按钮', en && en.title === 'Check your work' && en.submit === 'Submit section' && en.back === 'Go back', JSON.stringify(en));
  check('英文检查页统计行无中文', en && !/[\u4e00-\u9fa5]/.test((en.answered||'')+(en.submit||'')+(en.back||'')), JSON.stringify(en));

  check('无脚本异常', errors.length === 0, errors.join(' | '));
} catch (err) {
  check('验收脚本执行失败', false, String(err && err.message || err));
} finally {
  try { ws.close(); } catch (e) {}
  cleanup();
  if (server) { try { server.stop(); } catch (e) {} }
}

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ' — ' + r.detail}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
