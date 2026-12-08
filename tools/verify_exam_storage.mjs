#!/usr/bin/env node
/* 模考页「本机存储不可写」的真浏览器回归。
 *
 * 旧问题：BigStore 的 setItem 先同步返回，IndexedDB 事务异步失败；exam.js
 * 只看 save() 返回值，答完一题页面毫无提示，退出确认还说「已自动保存」，
 * 刷新后整卷消失。这里把 localStorage + IndexedDB 同时打坏，要求：
 *   1) 答题页出现常驻「本地存储不可写」提示
 *   2) TD_BIG.writeFailures 真实增长（不是页面自己瞎猜）
 *   3) 恢复存储后再答一题，提示自动消失（不能一红到底）
 *   4) 英文界面提示也是英文
 *
 * 用法：node tools/verify_exam_storage.mjs [--base URL]
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : '';
let server = null;
if (!BASE) { const srv = await startStaticServer(ROOT, { mark: '.verify-exam-storage' }); BASE = srv.base; server = srv; }
BASE = BASE.replace(/\/+$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROC = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${9820 + Math.floor(Math.random() * 60)}`,
  `--user-data-dir=${tempProfile('exam-storage-')}`, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { PROC.kill('SIGKILL'); } catch (e) {} try { server && server.stop(); } catch (e) {} };
process.on('exit', cleanup);

let WS;
for (let i = 0; i < 100; i++) {
  try {
    const tabs = await (await fetch(`http://127.0.0.1:${Number(PROC.spawnargs.find(a => String(a).startsWith('--remote-debugging-port=')).split('=')[1])}/json/list`)).json();
    const page = tabs.find(t => t.type === 'page');
    if (page) { WS = new WebSocket(page.webSocketDebuggerUrl); break; }
  } catch (e) {}
  await sleep(250);
}
await new Promise(r => WS.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
WS.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); WS.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const waitFor = async (expr, ms = 12000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(250); }
  return false;
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };

await send('Page.enable');
await send('Runtime.enable');
/* 不要在 index.html 上等 localStorage：它 30ms 后会 location.replace 到
   drill.html，CI 慢机上新导航会和这跳抢跑，导致后面 exam.html 实际停在
   drill 页（上一轮就是这种 no-start）。about 是纯静态页，没有跳转。 */
await send('Page.navigate', { url: BASE + '/about.html' });
await waitFor(`typeof localStorage !== 'undefined'`);
await ev(`localStorage.setItem('tdsat_lang','zh')`);
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(function(){var P=Storage.prototype;window.__QORIG={set:P.setItem,rm:P.removeItem,open:indexedDB.open.bind(indexedDB)};
    P.setItem=function(){throw new DOMException('quota','QuotaExceededError')};
    P.removeItem=function(){throw new DOMException('quota','QuotaExceededError')};
    indexedDB.open=function(){throw new DOMException('denied','InvalidStateError')};})();`,
});

async function enterAndAnswer() {
  await send('Page.navigate', { url: BASE + '/exam.html?mode=quiz&unit=1' });
  if (!await waitFor(`document.getElementById('btnStart') && !document.getElementById('btnStart').disabled`, 25000)) {
    /* 2026-12-08 CI 两次都在这里红、本地 0.3s 就绪：失败信息只有 "no-start"
       没法定位。把页面状态一起带出来，下次红就能直接看出是「题库没装载」
       还是「按钮 disabled」还是「整页没 boot」。 */
    const diag = await ev(`JSON.stringify({ready:document.body.className.slice(0,90),
      bank:window.TD_BANK&&TD_BANK.questions?TD_BANK.questions.length:'none',
      btn:!!document.getElementById('btnStart'),dis:document.getElementById('btnStart')&&document.getElementById('btnStart').disabled})`);
    return 'no-start ' + (diag || 'no-diag');
  }
  await ev(`document.getElementById('btnStart').click()`);
  if (!await waitFor(`document.getElementById('btnDirContinue') && !document.getElementById('btnDirContinue').disabled`)) return 'no-directions';
  await ev(`document.getElementById('btnDirContinue').click()`);
  if (!await waitFor(`!document.getElementById('stage-answer').hidden && document.querySelectorAll('.drill-choice').length > 0`)) return 'no-answer';
  await ev(`document.querySelectorAll('.drill-choice')[0].click()`);
  await sleep(900);
  return 'ok';
}

let mode = await enterAndAnswer();
check('中文：模考答题页能进入并作答', mode === 'ok', mode);
const zhWarn = await waitFor(`(()=>{var e=document.getElementById('toast');return !!(e && e.classList.contains('show') && e.textContent.indexOf('本地存储不可写')>=0);})()`, 6000);
const zhText = (await ev(`document.getElementById('toast')?.textContent || ''`)) || '';
check('中文：写失败后出现常驻警示', zhWarn, JSON.stringify(zhText.slice(0, 70)));
check('中文：BigStore 记录了真实写失败', await ev(`!!(window.TD_BIG && TD_BIG.writeFailures > 0)`), 'failures=' + await ev(`window.TD_BIG ? TD_BIG.writeFailures : 'n/a'`));
await ev(`window.__conf='';window.confirm=function(m){window.__conf=m;return false;}`);
await ev(`document.getElementById('btnMobileExamExit').click()`);
await sleep(400);
const conf = (await ev(`window.__conf`)) || '';
check('退出确认不再说已保存', /本机存储写入失败/.test(conf), JSON.stringify(conf.slice(0, 80)));

await ev(`(()=>{Storage.prototype.setItem=window.__QORIG.set;Storage.prototype.removeItem=window.__QORIG.rm;indexedDB.open=window.__QORIG.open;})()`);
await sleep(200);
await ev(`document.querySelectorAll('.drill-choice')[1]?.click()`);
await sleep(1200);
check('恢复存储后警示自动消失', await waitFor(`!document.getElementById('toast').classList.contains('show')`, 4000));

await ev(`localStorage.setItem('tdsat_lang','en')`);
mode = await enterAndAnswer();
check('英文：模考答题页能进入并作答', mode === 'ok', mode);
const enBanner = await waitFor(`(()=>{var e=document.getElementById('toast');return !!(e && e.classList.contains('show') && e.textContent.indexOf('local storage is not writable')>=0);})()`, 6000);
const enText = (await ev(`document.getElementById('toast')?.textContent || ''`)) || '';
check('英文：写失败警示不夹中文', enBanner, JSON.stringify(enText.slice(0, 70)));
check('控制台无异常', errors.length === 0, errors.slice(0, 2).join(' | '));

WS.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过${failed.length ? '，失败：' + failed.map(r => r.name).join('、') : ''}`);
process.exit(failed.length ? 1 : 0);
