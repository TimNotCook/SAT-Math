#!/usr/bin/env node
/* tools/verify_one_layer.mjs — 「同一时刻只允许一层交互性浮层」的运行时守门
 *
 * 为什么需要它：静态测试只能证明「两处代码都注册了 onOther」，
 * 证明不了真实点击后屏幕上还剩几层。此前出现过「两套事件名互相听不见 →
 * 计算器和意见箱同时叠着」的回归。这里直接开浏览器：逐层点开、再点另一层，
 * 数当前可见的交互层数量。
 *
 * 覆盖 drill / exam（答题态）/ wrong 三页：
 *   设置 / 意见箱 / 题号导航 / 公式参考 / 计算器 / 草稿板 / 图片导入
 *
 * 判定：
 *   1) 单开任意一层 → 可见层数必须 = 1；Esc 后必须 = 0
 *   2) 开着 A 再开 B → 可见层数必须 = 1，且只剩 B
 *
 * 用法：node tools/verify_one_layer.mjs [--base URL]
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
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify-one-layer' }); BASE = server.base; }

const CDP = 9200 + Math.floor(Math.random() * 200);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('vol-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });
for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {} await sleep(250); }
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
const waitFor = async (expr, ms = 20000) => { const until = Date.now() + ms; while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(120); } return false; };
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

/* 每一层：容器 id、可见判据、打开它的真实用户动作 */
const LAYERS = [
  {
    name: 'account', id: 'td-acct-layer',
    visible: `String((document.getElementById('td-acct-layer')||{dataset:{}}).dataset.open||'')==='1'`,
    /* 做题页的齿轮已收起（2027-01-01）：从 更多 → 设置 打开，同一条真实入口。 */
    open: `(function(){var b=[].slice.call(document.querySelectorAll('.td-acct-btn')).filter(function(x){var r=x.getBoundingClientRect();return r.width>4&&r.height>4&&!x.hidden;})[0]; if(b){b.click(); return true;}
      var m=document.getElementById('ansMore'); if(m&&m.getClientRects().length){m.click(); var it=document.querySelector('#ansMoreMenu [data-ans-menu="settings"]'); if(it){it.click(); return true;}}
      return false;})()`,
  },
  {
    name: 'feedback', id: 'fbPanel',
    visible: `String((document.getElementById('fbPanel')||{getAttribute:function(){return '';}}).getAttribute('data-open')||'')==='1'`,
    /* 意见箱脚本是 data-td-lazy：面板还没建出来时点触发器是空点，跳过而不是记红。 */
    open: `(function(){if(!document.getElementById('fbPanel'))return false; var b=[].slice.call(document.querySelectorAll('[data-td-feedback-open]')).filter(function(x){var r=x.getBoundingClientRect();return r.width>4&&r.height>4;})[0]; if(!b)return false; b.click(); return true;})()`,
  },
  {
    name: 'nav', id: 'questionNav',
    visible: `(function(){var n=document.getElementById('questionNav'); if(!n||n.hidden)return false; var r=n.getBoundingClientRect(); return r.width>4&&r.height>4&&getComputedStyle(n).display!=='none';})()`,
    open: `(function(){var b=document.getElementById('btnQuestionNav')||document.getElementById('btnMore'); if(!b||b.hidden)return false; var r=b.getBoundingClientRect(); if(r.width<4)return false; b.click(); return true;})()`,
  },
  {
    name: 'ref', id: 'bbModalLayer',
    visible: `(function(){var n=document.getElementById('bbModalLayer'); if(!n||n.hidden)return false; var r=n.getBoundingClientRect(); return r.width>4&&r.height>4&&getComputedStyle(n).display!=='none';})()`,
    open: `(function(){var b=document.getElementById('btnReference'); if(!b||b.hidden)return false; var r=b.getBoundingClientRect(); if(r.width<4)return false; b.click(); return true;})()`,
  },
  {
    name: 'calc', id: 'bbCalcPanel',
    visible: `(function(){var n=document.getElementById('bbCalcPanel'); if(!n||n.hidden)return false; var r=n.getBoundingClientRect(); return r.width>4&&r.height>4&&getComputedStyle(n).display!=='none';})()`,
    /* 单元练习默认关计算器：灰态按钮点下去是「打开设置 → 练习」而不是开计算器，
       那是刻意的引导，不是叠层。这里只在计算器真的允许时才把它算作一层。 */
    open: `(function(){var b=document.getElementById('btnCalculator'); if(!b||b.hidden)return false; if(b.classList&&b.classList.contains('is-disabled'))return false; var r=b.getBoundingClientRect(); if(r.width<4)return false; b.click(); return true;})()`,
  },
  {
    name: 'scratch', id: 'tdScratchLayer',
    visible: `(function(){var n=document.getElementById('tdScratchLayer'); if(!n)return false; var r=n.getBoundingClientRect(); var s=getComputedStyle(n); return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0;})()`,
    /* 蒲公英皮肤顶栏按官方只留 Calculator / Reference / More，草稿按钮 CSS 隐藏但
       仍在 DOM 并由 More 菜单触发；这里直接点它是为了验证单层互斥（用户在真实界面
       经由 More→Scratch 进入，Esc/互斥逻辑同一套）。 */
    open: `(function(){var b=document.getElementById('btnScratch'); if(!b||b.hidden)return false; b.click(); return true;})()`,
  },
  {
    name: 'imgimport', id: 'imgImportPanel',
    visible: `(function(){var n=document.getElementById('imgImportPanel'); if(!n||n.hidden)return false; var r=n.getBoundingClientRect(); return r.width>4&&r.height>4;})()`,
    /* 错题本为空时入口宽 0，不是坏了，是没东西可导。用模块自己的 open()
       当作真实入口来测这一层与其它层的互斥；有按钮时仍走按钮。 */
    open: `(function(){var b=document.getElementById('btnImgImport'); if(b&&!b.hidden){var r=b.getBoundingClientRect(); if(r.width>4){b.click(); return true;}}
      if(window.TD_IMG_IMPORT&&typeof window.TD_IMG_IMPORT.open==='function'){window.TD_IMG_IMPORT.open(); return true;} return false;})()`,
  },
];

const COUNT = `(function(){var spec=${JSON.stringify(LAYERS.map((l) => [l.name, l.id]))};
 var on=[]; spec.forEach(function(p){var name=p[0],id=p[1],n=document.getElementById(id); if(!n)return;
  var ok=false;
  if(name==='account')ok=String(n.dataset.open||'')==='1';
  else if(name==='feedback')ok=String(n.getAttribute('data-open')||'')==='1';
  else if(name==='scratch')ok=true;
  else ok=!n.hidden;
  if(!ok)return;
  var r=n.getBoundingClientRect(); var s=getComputedStyle(n);
  if(r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0)on.push(name);
 }); return on.length+'|'+on.join(',');})()`;

const pressEsc = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
};
const visibleNames = async () => String(await ev(COUNT)).split('|')[1] || '';
const visibleCount = async () => Number(String(await ev(COUNT)).split('|')[0]);

const fails = [];
const tested = [];

async function settleZero(label) {
  for (let k = 0; k < 4; k++) {
    if (await visibleCount() === 0) return;
    await pressEsc(); await sleep(300);
  }
  const c = await visibleNames();
  fails.push(`${label} → Esc×3 后仍有浮层：${c}`);
  /* 硬清场：点各层自带的关闭按钮，避免一条脏状态污染后续组合 */
  await ev(`(function(){
    var q=function(s){return document.querySelector(s)};
    ['.td-acct-x','.fb-x','.bb-modal-close','.bb-calc-close','.imgimp-close','.mist-close']
      .forEach(function(s){var b=q(s); if(b){var r=b.getBoundingClientRect(); if(r.width>0)b.click();}});
    return true;})()`);
  await sleep(400);
}

async function coverPage(tag, url, readyExpr, prepare, mode = 'chain') {
  await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) { await sleep(120); if ((await ev('document.readyState')) === 'complete') break; }
  if (prepare) await prepare();
  if (!(await waitFor(readyExpr, 30000))) { fails.push(`${tag} → 页面 30s 未就绪`); return; }
  /* 设置层由云账号脚本建（data-td-after="idle"）：首题画完它才到。
     不等它就把 account 判成「这页没有」，覆盖率会悄悄掉一半。 */
  await waitFor(`(function(){return !!(document.querySelector('.td-acct-btn')&&window.TD_ACCOUNT);})()`, 15000);
  await sleep(800);

  const openable = [];
  /* ① 单开一遍 */
  for (const l of LAYERS) {
    await settleZero(`${tag}/${l.name} 打开前`);
    if (await ev(l.open) !== true) continue;
    /* 草稿层首次打开要建 canvas、算 DPR、画空白页，450ms 在负载高时会误判成「没开」。
       等到「恰好这一层」出现再判，超时后才按当时的真实状态记红。 */
    await waitFor(`(function(){return (${COUNT})==='1|${l.name}';})()`, 2500);
    const n = await visibleCount();
    const on = await visibleNames();
    if (n !== 1 || on !== l.name) fails.push(`${tag} 单开 ${l.name} → ${n} 层 [${on}]（应为 1 层且只有它）`);
    else { openable.push(l.name); tested.push(`${tag}:${l.name}`); }
    await settleZero(`${tag}/${l.name} 关闭`);
  }

  console.log(`[${tag}] 可用浮层：${openable.join(', ') || '（无）'}`);
  /* ② 接力：开 A → 开 B → 只许剩 B
     matrix：逐对穷举（只在 drill 跑，42 对 ≈ 1 分钟）
     chain ：沿顺序全串一遍再倒串一遍（错一邻就红，快得多） */
  const pairs = [];
  if (mode === 'matrix') {
    for (const a of openable) for (const b of openable) if (a !== b) pairs.push([a, b]);
  } else {
    for (let i = 0; i + 1 < openable.length; i++) pairs.push([openable[i], openable[i + 1]]);
    for (let i = 0; i + 1 < openable.length; i++) pairs.push([openable[i + 1], openable[i]]);
  }
  for (const [a, b] of pairs) {
    const la = LAYERS.find((x) => x.name === a);
    const lb = LAYERS.find((x) => x.name === b);
    if (await ev(la.open) !== true) continue;
    await sleep(300);
    if (await visibleCount() !== 1) { await settleZero(`${tag} ${a} 预开`); continue; }
    if (await ev(lb.open) !== true) { await settleZero(`${tag} ${a}+${b} 清理`); continue; }
    await waitFor(`(function(){return (${COUNT})==='1|${b}';})()`, 2500);
    const n = await visibleCount();
    const on = await visibleNames();
    if (n !== 1 || on !== b) fails.push(`${tag} 先 ${a} 后 ${b} → ${n} 层 [${on}]（应只剩 ${b}）`);
    await settleZero(`${tag} ${a}+${b} 清理`);
  }
}

/* drill：正常答题页（题号导航 / 草稿 / 公式 / 设置 / 意见箱） */
await coverPage('drill', `${BASE}/drill.html?sec=1.1&i=1`,
  `(function(){var q=document.getElementById('questionView');return !!(q&&!q.hidden&&document.querySelector('#answerArea'))&&!!document.getElementById('btnQuestionNav');})()`, null, 'matrix');

/* exam：进入答题阶段（Directions / 计算器 / 题号导航 / 设置） */
async function startExam() {
  await waitFor(`(function(){var b=document.getElementById('btnStart');return !!(b&&!b.disabled&&!b.hidden);})()`, 30000);
  await ev(`(function(){var b=document.getElementById('btnStart'); if(b&&!b.disabled){b.click(); return true;} return false;})()`);
  for (let i = 0; i < 60; i++) {
    await sleep(150);
    const dir = await ev(`(function(){var b=document.getElementById('btnDirContinue');return !!(b&&!b.hidden&&!b.disabled);})()`);
    if (dir) { await ev(`document.getElementById('btnDirContinue').click()`); break; }
  }
}
await coverPage('exam', `${BASE}/exam.html?mode=mock`,
  `(function(){var s=document.getElementById('stage-answer');return !!(s&&!s.hidden&&document.getElementById('btnNext'));})()`,
  startExam);

/* wrong：图片导入 + 设置 */
await coverPage('wrong', `${BASE}/wrong.html`,
  `(function(){return !!(document.getElementById('wrongList')||document.getElementById('questionView'));})()`);

console.log('=== 单层浮层运行时守门 ===');
if (fails.length) {
  console.log(`FAIL 不合格 ${fails.length} 项：`);
  for (const f of fails.slice(0, 40)) console.log('   ', f);
} else {
  console.log(`PASS ${tested.length} 个单开场景 + 两两接力：任何时刻最多 1 层可见浮层`);
}
cleanup();
process.exit(fails.length ? 1 : 0);
