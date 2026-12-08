#!/usr/bin/env node
/* tools/verify_exam_full.mjs — 44 题、两模块、答完到出分的端到端打分链路
 *
 * 为什么补：判分/换算（grade-core + exam-core）有单元测试，但「UI 真的把 44 道题
 * 收齐 → 换算出分 → 写进成绩页和留档」这条链路此前没有自动化证据。历史轮次
 * 手工跑到第 22 题就断，等于核心链路一直裸奔。这里用 CDP 真答题：
 *   场景 A：44/44 全对 → 800/800、raw 44/44、自适应走 harder；
 *   场景 B：两模块各对 11 题 → raw 22/44、走 easier、换算分必须等于
 *           TD_EXAM_CORE.estimateScore('mock',22,44,'easy').scaled；
 * 两个场景都校验：会话 finished+locked、44 条作答、状态页为成绩页、无 JS 异常。
 *
 * 用法：
 *   node tools/verify_exam_full.mjs
 *   node tools/verify_exam_full.mjs --base http://127.0.0.1:8812
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HAS_BASE = args.includes('--base');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let BASE = argVal('--base', '');
let server = null;
if (!HAS_BASE) {
  const srv = await startStaticServer(ROOT, { mark: '.verify-exam-full-marker' });
  BASE = srv.base; server = srv;
}
BASE = BASE.replace(/\/+$/, '');

const CDP_PORT = 9560 + Math.floor(Math.random() * 60);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${tempProfile('vexfull-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.close(); } catch (e) {} } };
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
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail: String(detail).slice(0, 160) });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

const goto = async (url, extra = 1200) => {
  await send('Page.navigate', { url });
  for (let i = 0; i < 80; i++) { await sleep(150); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(extra);
};
const session = async () => {
  /* 匿名账号创建后会话键带 @o<uid> 后缀；必须读页面当前真正在用的那一把。 */
  const key = await ev(`(window.__TD_EXAM__&&window.__TD_EXAM__.key)||'tdsat_exam_suite_session_v1@mock'`);
  return ev(`new Promise(function(res){
  var q=indexedDB.open('tdsat_big_v1'); q.onsuccess=function(){var db=q.result;
    var g=db.transaction('kv','readonly').objectStore('kv').get(${JSON.stringify(key)});
    g.onsuccess=function(){var r=g.result;var o=null;try{o=typeof r.v==='string'?JSON.parse(r.v):r.v;}catch(e){}
      res(o);db.close();};};})`);
};

const currentIndex = () => ev(`(function(){var e=window.__TD_EXAM__;var s=e&&e.state;return s?s.idx:null;})()`);
const currentQuestionId = () => ev(`(function(){var e=window.__TD_EXAM__;var s=e&&e.state;var p=s&&s.paper;return p&&p[s.idx]?p[s.idx].id:null;})()`);
async function waitSession(pred, timeout=15000) {
  for (let i=0;i<Math.ceil(timeout/200);i++) {
    const s=await session();
    if (s && pred(s)) return s;
    await sleep(200);
  }
  return null;
}
async function waitDom(expr, timeout=15000) {
  for (let i=0;i<Math.ceil(timeout/200);i++) {
    if (await ev(expr)) return true;
    await sleep(200);
  }
  return false;
}

const clearExamSession = () => ev(`new Promise(function(res){
  try{Object.keys(localStorage).forEach(function(k){if(k.indexOf('tdsat_exam_suite_session_v1')===0)localStorage.removeItem(k);});}catch(e){}
  var q=indexedDB.open('tdsat_big_v1');
  q.onsuccess=function(){var db=q.result;
    try{var tx=db.transaction('kv','readwrite');var os=tx.objectStore('kv');
      if(os.getAllKeys){var gk=os.getAllKeys();gk.onsuccess=function(){gk.result.forEach(function(k){if(String(k).indexOf('tdsat_exam_suite_session_v1')===0)os.delete(k);});};}
      else{os.delete('tdsat_exam_suite_session_v1@mock');}
      tx.oncomplete=function(){db.close();res(true);};tx.onerror=function(){db.close();res(false);};}
    catch(e){db.close();res(false);}
  };
  q.onerror=function(){res(false);};
})()`);
const startExam = async () => {
  await goto(`${BASE}/exam.html?mode=mock`, 800);
  /* 两个场景共用同一套流程：先删掉上一场的存档，再冷启动，避免点到“继续/成绩页”。 */
  await clearExamSession();
  await send('Page.reload');
  for (let i = 0; i < 80; i++) { await sleep(150); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(800);
  for (let i = 0; i < 100; i++) {
    const ready = await ev(`(function(){var b=document.getElementById('btnStart');return !!(b&&b.offsetParent!==null&&!b.disabled&&window.__TD_EXAM__);})()`).catch(() => false);
    if (ready) break;
    await sleep(250);
  }
  await ev(`document.getElementById('btnStart').click()`);
  for (let i = 0; i < 80; i++) {
    const st = await ev(`(function(){var b=document.getElementById('btnDirContinue');
      if(b&&b.offsetParent!==null){b.click();return 'dir';}
      var st=document.querySelector('#stage-answer:not([hidden])');
      var c=st&&st.querySelector('.drill-choice');
      var g=st&&(st.querySelector('#gridAnswer')||st.querySelector('#gridAnswer0'));
      return ((c&&c.offsetParent!==null)||(g&&g.offsetParent!==null))?'ready':'wait';})()`).catch(() => 'wait');
    if (st === 'ready') break;
    await sleep(200);
  }
  await sleep(400);
};

const bankMap = () => ev(`(function(){var o={};TD_BANK.questions.forEach(function(q){o[q.id]={t:q.type,a:q.answer,v:q.value,vs:q.values||null}});return o;})()`);

const clickChoice = (L) => ev(`(function(){var b=document.querySelector('.drill-choice[data-choice="${L}"]');if(!b)return false;b.click();return true;})()`);
const fillGrid = (i, v) => ev(`(function(){var el=document.getElementById('${i >= 0 ? 'gridAnswer' : 'gridAnswer'}');if(!el)return false;el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return el.value;})()`);
const next = async () => {
  const before = await currentIndex();
  let ok = false;
  for (let i=0;i<30;i++) {
    ok = await ev(`(function(){var b=document.getElementById('btnNext');if(b&&!b.disabled&&b.offsetParent!==null){b.click();return true;}return false;})()`);
    if (ok) break;
    await sleep(150);
  }
  if (!ok) {
    const st = await ev(`(function(){var b=document.getElementById('btnNext');return {found:!!b,hidden:b?b.offsetParent===null:null,disabled:b?b.disabled:null,idx:(window.__TD_EXAM__&&window.__TD_EXAM__.state||{}).idx}})()`);
    throw new Error('next button not clickable ' + JSON.stringify(st));
  }
  for (let i=0;i<30;i++) {
    const now = await currentIndex();
    if (now !== before) return true;
    await sleep(150);
  }
  throw new Error('next did not advance from idx ' + before);
};
const submitConfirm = async () => {
  await ev(`document.getElementById('btnSubmit').click()`);
  for (let i = 0; i < 40; i++) { const ok = await ev(`(function(){var b=document.getElementById('btnSubConfirm');return !!(b&&b.offsetParent!==null);})()`); if (ok) break; await sleep(200); }
  await ev(`document.getElementById('btnSubConfirm').click()`);
  await sleep(700);
};

/* 一题一题按题库答案作答；correctCount 控制每模块前 N 题对、其余错 */
const runScenario = async (label, firstNRight, kbProbe) => {
  await startExam();
  const bank = await bankMap();
  let s = await waitSession(x => x && x.paper && x.paper.length, 12000);
  if (!s) {
    const st = await ev(`(function(){var e=window.__TD_EXAM__;var s=e&&e.state;return s?{stage:s.stage,paper:s.paper&&s.paper.length,idx:s.idx}:null})()`);
    throw new Error('session not started ' + JSON.stringify(st));
  }
  /* 卷面顺序以页面此刻真正挂载的 S 为准；IndexedDB 里的快照可能晚一拍。 */
  const live = await ev(`window.__TD_EXAM__ && window.__TD_EXAM__.state`);
  if (!live || !live.paper || !live.paper.length) throw new Error('live paper empty');

  /* 键盘可达性：方向键在单选组内移动并选中；重画后焦点必须还在选项上。
     只测第一题（题干为选择题时），不额外多跑一遍整卷。 */
  if (kbProbe) {
    const hasA = await ev(`!!document.querySelector('.drill-choice[data-choice="A"]')`);
    if (hasA) {
      await ev(`document.querySelector('.drill-choice[data-choice="A"]').focus()`);
      const kd = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...kd });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...kd });
      await sleep(400);
      const kb = await ev(`(function(){var a=document.querySelector('.drill-choice[data-choice="B"]');
        var f=document.activeElement;
        return {sel:!!(a&&a.getAttribute('aria-checked')==='true'),focus:f&&f.getAttribute&&f.getAttribute('data-choice')};})()`);
      check('[A] 方向键切换选项且焦点留在选项上', kb.sel && kb.focus === 'B', JSON.stringify(kb));
    } else {
      check('[A] 首题为填空，跳过方向键探测', true, 'grid');
    }
  }

  const answer = async (inst, right) => {
    const q = bank[inst.id];
    if (!q) throw new Error('no bank item ' + inst.id);
    /* 上一题的下一题重绘是异步的；不等当前 id 落位就点选项，慢一点就抓空。 */
    let cur = null;
    for (let w=0; w<25; w++) {
      cur = await ev(`(function(){var e=window.__TD_EXAM__;var s=e&&e.state;var p=s&&s.paper;return p&&p[s.idx]?p[s.idx].id:null})()`);
      if (cur === inst.id) break;
      await sleep(200);
    }
    if (cur !== inst.id) {
      const st = await ev(`(function(){var e=window.__TD_EXAM__;var s=e&&e.state;return s?{idx:s.idx,id:s.paper&&s.paper[s.idx]&&s.paper[s.idx].id,module:s.module}:null})()`);
      throw new Error('question not current ' + inst.id + ' got ' + cur + ' state ' + JSON.stringify(st));
    }
    if ((q.t || '').toLowerCase().startsWith('mcq')) {
      let L = String(q.a).trim().toUpperCase();
      if (!right) L = L === 'A' ? 'B' : 'A';
      let clicked = false;
      for (let w=0; w<15; w++) {
        clicked = await clickChoice(L);
        if (clicked) break;
        await sleep(150);
      }
      if (!clicked) throw new Error('choice missing ' + inst.id + ' (' + L + ')');
    } else {
      const vs = q.vs && q.vs.length > 1 ? q.vs : [q.a != null ? q.a : q.v];
      for (let i = 0; i < vs.length; i++) {
        const val = right ? String(vs[i]).trim().split(/[,;|]|\bor\b/i)[0].trim() : '11111';
        const box = vs.length > 1 ? `gridAnswer${i}` : 'gridAnswer';
        await ev(`(function(){var el=document.getElementById('${box}');if(!el)return false;el.value=${JSON.stringify(val)};el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
      }
    }
    await sleep(160);
  };

  for (let i = 0; i < live.m1Size; i++) {
    await answer({ id: await currentQuestionId() }, i < firstNRight);
    if (i < live.m1Size - 1) { await next(); await sleep(260); }
  }
  await submitConfirm();
  s = await waitSession(x => x.module === 2, 20000);
  if (!s) throw new Error('did not enter M2');
  const live2 = await ev(`window.__TD_EXAM__ && window.__TD_EXAM__.state`);
  if (!live2) throw new Error('live state missing after M1');
  const m2n = live2.paper.filter((x) => x.module === 2).length;
  for (let k = 0; k < m2n; k++) {
    await answer({ id: await currentQuestionId() }, k < firstNRight);
    if (k < m2n - 1) { await next(); await sleep(260); }
  }
  /* 交卷前给落盘留一点余量；真正的断言在成绩页出现之后。 */
  await waitSession(x => Object.keys(x.answers || {}).filter(k => String((x.answers[k] || {}).v || '').trim() !== '').length === 44, 3000);
  await submitConfirm();
  await waitDom(`!!(document.getElementById('stage-result') && !document.getElementById('stage-result').hidden)`, 20000);
  /* 成绩页先画出来，落盘可能还差最后几笔；等到 finished 且 44 条作答再验数据。 */
  s = await waitSession(x => {
    if (!x || !x.finished) return false;
    return Object.keys(x.answers || {}).filter(k => String((x.answers[k] || {}).v || '').trim() !== '').length === 44;
  }, 20000);
  if (!s) s = await session();

  const view = await ev(`(function(){var st=document.getElementById('stage-result');
    return {shown:!!(st&&!st.hidden), text:(st||{}).innerText||''};})()`);
  const answered = s ? Object.keys(s.answers || {}).filter((k) => String((s.answers[k] || {}).v || '').trim() !== '').length : 0;
  const missing = s ? Object.keys(s.answers || {}).filter((k) => String((s.answers[k] || {}).v || '').trim() === '').map((k) => {
    const p = (s.paper || []).find((x) => x.uid === k) || {};
    return k + ':' + (p.id || '?') + ':' + ((bank[p.id] || {}).t || '?');
  }) : [];
  return { view, s, answered, missing };
};

const scoreOf = (text) => {
  const m = text.match(/(\d{3})\s*\/\s*800/);
  return m ? Number(m[1]) : null;
};

/* ---------- 场景 A：44/44 ---------- */
const A = await runScenario('A', 99, true);
const aScore = scoreOf(A.view.text);
check('[A] 交卷后停在成绩页', A.view.shown, A.view.shown ? 'stage-result' : 'not shown');
check('[A] 分数 800/800', aScore === 800, 'score=' + aScore);
check('[A] raw 44/44 且路径 harder', /44\s*\/\s*44/.test(A.view.text) && /harder/i.test(A.view.text), 'raw/path');
check('[A] 会话 finished+locked 且 44 条作答', !!(A.s && A.s.finished && A.s.locked) && A.answered === 44, 'finished=' + (A.s && A.s.finished) + ' answered=' + A.answered);

/* ---------- 场景 B：两模块各前 11 对 ---------- */
/* 从成绩页点「再模考一次」清会话重开 */
await ev(`(function(){var b=document.getElementById('btnResAgain');if(b){b.click();return true;}return false;})()`);
await sleep(2500);
const B = await runScenario('B', 11);
const bScore = scoreOf(B.view.text);
const expectB = await ev(`(function(){var c=window.TD_EXAM_CORE.estimateScore('mock',22,44,'easy');return c?c.scaled:null;})()`);
check('[B] 半对半错走 easier 路径', /easier/i.test(B.view.text), 'path');
check('[B] raw 22/44', /22\s*\/\s*44/.test(B.view.text), 'raw');
check('[B] 换算分与核心库一致', bScore != null && bScore === expectB, 'ui=' + bScore + ' core=' + expectB);
check('[B] 会话 finished 且 44 条作答', !!(B.s && B.s.finished) && B.answered === 44, 'finished=' + (B.s && B.s.finished) + ' answered=' + B.answered + ' missing=' + JSON.stringify(B.missing));

check('全程无 JS 异常 / 控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));

results.forEach((r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  [${r.detail}]`));
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} 通过`);
cleanup();
process.exit(pass === results.length ? 0 : 1);
