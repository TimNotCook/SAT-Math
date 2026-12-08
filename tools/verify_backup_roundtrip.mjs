#!/usr/bin/env node
/* tools/verify_backup_roundtrip.mjs — 「导出本机备份 → 换机导入」数据链路验收
 *
 * 为什么补：设置页承诺「导出只带当前账号的作答，登录会话/匿名凭据不带走」，
 * 导出的 JSON 也必须能原样导回。此前只有源码切片断言，没有任何一次
 * 「真的导出 → 真的清空设备 → 真的导入 → 作答回来」的行为证据。
 * 本脚本在真实发布产物上用 CDP 跑完整往返：
 *   1. 练习页真答一题（落 IndexedDB）；
 *   2. 另塞假的登录凭据/内部副本，导出后断言凭据不在文件里、作答在；
 *   3. 清空整个 origin 模拟换机；
 *   4. 异站 JSON 不写任何键、不刷新；合法备份导入后作答数量与题目一致；
 *   5. 备份里额外夹带的凭据/日志键必须被跳过，不能写回本机。
 *
 * 用法：
 *   node tools/verify_backup_roundtrip.mjs
 *   node tools/verify_backup_roundtrip.mjs --base http://127.0.0.1:8812
 */
import { spawn } from 'child_process';
import { writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HAS_BASE = args.includes('--base');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORK = mkdtempSync(join(tmpdir(), 'verify-backup-'));

let BASE = argVal('--base', '');
let server = null;
if (!HAS_BASE) {
  server = await startStaticServer(ROOT, { mark: '.verify-backup-marker' });
  BASE = server.base;
}
BASE = BASE.replace(/\/+$/, '');

const PORT = 9640 + Math.floor(Math.random() * 40);
const proc = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${PORT}`, `--user-data-dir=${tempProfile('vbk-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);

let up = false;
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) { up = true; break; } } catch (e) {} await sleep(250); }
if (!up) { console.log('FAIL  Chrome 没起来'); process.exit(1); }
const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description || '').slice(0, 120));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' ').slice(0, 120));
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => {
  const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000);
});
const ev = async (x) => {
  const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  return r?.result?.value;
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 160) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 160) : ''}`);
};

await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

const goto = async (url, extra = 1200) => {
  await send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(150); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(extra);
};
const appState = () => ev(`new Promise(function(res){
  var q=indexedDB.open('tdsat_big_v1');q.onsuccess=function(){var db=q.result;
    var g=db.transaction('kv','readonly').objectStore('kv').get('tdsat_app_v1');
    g.onsuccess=function(){var r=g.result;var o=null;try{o=typeof r==='string'?JSON.parse(r):(r&&r.v?JSON.parse(r.v):r.v);}catch(e){}
      var n=0,qids=[];if(o&&o.sections){Object.keys(o.sections).forEach(function(k){var a=o.sections[k].answers||{};Object.keys(a).forEach(function(id){n++;qids.push(id);});});}
      res({n:n,qids:qids});db.close();};};})`);
const waitFor = async (expr, timeout = 30000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(expr)) return true;
    await sleep(300);
  }
  return false;
};

/* 可信鼠标点击：只点当前视口内、elementFromPoint 确认命中的元素。 */
const trustedClickText = async (text) => {
  const pt = await ev(`(function(){
    var bs=Array.from(document.querySelectorAll('.td-acct-panel button, details.td-advanced summary, [data-tab]'));
    var b=bs.find(function(x){return x.textContent.indexOf(${JSON.stringify(text)})>=0;});
    if(!b)return null;b.scrollIntoView({block:'center'});
    var r=b.getBoundingClientRect();if(!r.width||!r.height)return null;
    var at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(!at||at===b||b.contains(at))return {x:r.left+r.width/2,y:r.top+r.height/2};
    return null;})()`);
  if (!pt) return false;
  await sleep(250);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  return true;
};
/* 打开设置 → 练习页签。页签偶尔会重建面板，这里重试到「下载备份」按钮真的在 DOM 里。 */
const openPracticePanel = async () => {
  for (let i = 0; i < 6; i++) {
    if (!await waitFor(`!!document.querySelector('.td-acct-panel')`, 10000)) {
      if (!await waitFor(`!!document.querySelector('.td-acct-icon-btn')`, 10000)) { await sleep(700); continue; }
      await ev(`document.querySelector('.td-acct-icon-btn').click()`);
      if (!await waitFor(`!!document.querySelector('.td-acct-panel')`, 10000)) { await sleep(700); continue; }
    }
    await ev(`(function(){var t=document.querySelector('[data-tab="practice"]');if(t)t.click();})()`);
    await sleep(700);
    await ev(`(function(){var d=document.querySelector('details.td-advanced');if(d)d.open=true;})()`);
    await sleep(300);
    if (await ev(`Array.from(document.querySelectorAll('.td-acct-panel button')).some(function(b){return /下载备份/.test(b.textContent);})`)) return true;
  }
  return false;
};
const pickFile = async (file) => {
  /* 隐藏 input 由 pickLocalBackup 创建；直接把文件塞给它即可触发 change，
     和用户手动选文件走同一条读取路径（不需要拉起系统对话框）。 */
  const clicked = await ev(`(function(){var b=Array.from(document.querySelectorAll('.td-acct-panel button')).find(function(x){return /选择备份文件/.test(x.textContent);});if(!b)return false;b.click();return true;})()`);
  if (!clicked) return 'button not found';
  await sleep(400);
  const r = await send('Runtime.evaluate', { expression: `(function(){var a=document.querySelectorAll('input[type=file]');var p=[];for(var i=0;i<a.length;i++){if(/备份文件|backup file/i.test(a[i].getAttribute('aria-label')||''))p.push(a[i]);}return p[p.length-1]||null;})()` });
  const objId = r && r.result && r.result.objectId;
  if (!objId) return 'no file input';
  await send('DOM.setFileInputFiles', { files: [file], objectId: objId });
  return '';
};

/* ---- 1. 真答一题 ---- */
await goto(`${BASE}/drill.html`, 2000);
await waitFor(`!!document.querySelector('a.tile-section')`, 30000);
await ev(`(function(){var a=document.querySelector('a.tile-section');if(a)a.click();})()`);
await waitFor(`!!document.querySelector('.drill-choice')`, 30000);
await ev(`(function(){var c=document.querySelector('.drill-choice');if(c)c.click();})()`);
let seeded = null;
for (let i = 0; i < 30; i++) {
  seeded = await appState();
  if (seeded && seeded.n >= 1) break;
  await sleep(500);
}
check('练习作答落库', seeded && seeded.n >= 1, JSON.stringify(seeded));

/* ---- 2. 造「含凭据」设备并导出 ---- */
await ev(`localStorage.setItem('tdsat_auth_v1',JSON.stringify({access_token:'SECRET-X',user:'x@y.z'}));
         localStorage.setItem('tdsat_ans_journal_v1','[{"secret":1}]');
         localStorage.setItem('tdsat_snap_999','{"copy":1}');`);
if (!await openPracticePanel()) { console.log('FAIL  打不开设置里的练习页'); process.exitCode = 1; }
const exportInfo = await ev(`new Promise(async function(res){
  var orig=URL.createObjectURL,blob=null;
  URL.createObjectURL=function(x){if(String(x&&x.type||'').indexOf('json')>=0)blob=x;return orig.call(URL,x);};
  var b=Array.from(document.querySelectorAll('.td-acct-panel button')).find(function(x){return /下载备份/.test(x.textContent)});
  if(!b){URL.createObjectURL=orig;return res({err:'no button'});}
  b.click();
  await new Promise(function(r){setTimeout(r,800)});
  URL.createObjectURL=orig;
  if(!blob)return res({err:'no blob'});
  var text=await blob.text(),j=JSON.parse(text),keys=Object.keys(j.keys||{});
  res({app:j.app,keys:keys,text:text,n:keys.length});
})`);
let exportFile = '';
if (exportInfo && exportInfo.text) { exportFile = join(WORK, 'export.json'); writeFileSync(exportFile, exportInfo.text); }
check('导出文件是 SAT-Math 结构', exportInfo && exportInfo.app === 'SAT-Math', JSON.stringify(exportInfo && { err: exportInfo.err, app: exportInfo.app, n: exportInfo.n }));
check('导出含作答主状态', exportInfo && exportInfo.keys && exportInfo.keys.indexOf('tdsat_app_v1') >= 0);
const leaked = (exportInfo && exportInfo.keys ? exportInfo.keys : []).filter((k) => /^tdsat_(auth_v1|anon|ans_journal|ans_shadow|ans_cloud|snap|fb_queue)/.test(k) || /_(bad|recover_backup|pre_rollback)_/.test(k));
check('导出不含登录凭据/内部副本', leaked.length === 0, leaked.join(', '));

/* ---- 3. 清空 origin（换机） ---- */
await send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'all' });
await sleep(800);
await goto(`${BASE}/drill.html`, 1800);
const wiped = await appState();
check('清空后确为空白设备', wiped && wiped.n === 0, JSON.stringify(wiped));

/* ---- 4. 异站 JSON 必须被拒 ---- */
if (!await openPracticePanel()) { console.log('FAIL  打不开设置里的练习页'); process.exitCode = 1; }
const foreign = join(WORK, 'foreign.json'); writeFileSync(foreign, JSON.stringify({ app: 'Other', keys: { evil: '1' } }));
const originBefore = await ev(`performance.timeOrigin`);
let err = await pickFile(foreign);
check('导入入口可用', err === '', err);
await sleep(700);
check('异站 JSON 不写任何键', (await ev(`localStorage.getItem('evil')`)) === null);
check('异站 JSON 不触发刷新', (await ev(`performance.timeOrigin`)) === originBefore);

/* ---- 5. 合法备份导入（夹带凭据必须被跳过） ---- */
if (!await openPracticePanel()) { console.log('FAIL  打不开设置里的练习页'); process.exitCode = 1; }
const payload = JSON.parse(exportInfo.text);
payload.keys['tdsat_auth_v1'] = JSON.stringify({ access_token: 'SHOULD-SKIP' });
payload.keys['tdsat_ans_journal_v1'] = '[{"should":"skip"}]';
const payloadFile = join(WORK, 'payload.json'); writeFileSync(payloadFile, JSON.stringify(payload));
err = await pickFile(payloadFile);
check('合法备份能导入', err === '', err);
await sleep(3200);
const restored = await appState();
const sameQids = restored && seeded && restored.n === seeded.n && JSON.stringify(restored.qids) === JSON.stringify(seeded.qids);
check('导入后作答恢复', sameQids, JSON.stringify({ before: seeded && seeded.n, after: restored && restored.n }));
const authAfter = await ev(`localStorage.getItem('tdsat_auth_v1')`);
check('导入不复活登录凭据', !authAfter || !/SHOULD-SKIP/.test(authAfter), String(authAfter).slice(0, 60));
check('导入不复活作答日志', (await ev(`localStorage.getItem('tdsat_ans_journal_v1')`)) === null);
check('没有 JS 异常', errors.length === 0, errors.join(' | '));

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} 通过`);
if (passed !== results.length) process.exitCode = 1;
cleanup();
