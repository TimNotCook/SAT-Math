#!/usr/bin/env node
/**
 * 草稿板书写质量验收（像素级）：
 *  1) 画一条横线，线中间/两端都有墨；
 *  2) 切橡皮只擦线的中段 → 中段变成透明（露出页面），两端仍有墨
 *     （旧实现是「整笔消失」，这里就是它的回归闸）；
 *  3) 撤销一次，中段墨迹恢复；
 *  4) 重做一次，中段重新被擦掉。
 * 用法：node tools/verify_scratch_erase.mjs [--base http://127.0.0.1:PORT]
 */
import { spawn } from 'node:child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
setTimeout(function () { console.error('[timeout] 验收超过 120s 未结束'); process.exit(2); }, 120000).unref();

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
let BASE = flag('--base') || process.env.BASE || '';
let localServer = null;
if (!BASE) { localServer = await startStaticServer(ROOT, { mark: '.verify_scratch_erase-marker' }); BASE = localServer.base; }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };

async function withPage(port, fn) {
  const dir = tempProfile('vse-');
  const proc = spawn(CHROME, [...HEADLESS_ARGS, '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--hide-scrollbars', '--window-size=1280,820', 'about:blank'], { stdio: 'ignore' });
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) { ready = true; break; } } catch {}
      await sleep(150);
    }
    if (!ready) throw new Error('Chrome CDP 未就绪');
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      const d = r.result && r.result.result;
      if (d && d.subtype === 'error') throw new Error(d.description ? d.description.slice(0, 400) : 'eval error');
      return d ? d.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await fn({ send, ev });
    ws.close();
  } finally {
    try { proc.kill('SIGKILL'); } catch {}
  }
}

function alphaAt(x, y) {
  return `(function(){var c=document.querySelector('.mist-canvas');var d=c.width/window.innerWidth;` +
    `var x=Math.round(${x}*d),y=Math.round(${y}*d);` +
    `var p=c.getContext('2d').getImageData(x,y,1,1).data;return [p[0],p[1],p[2],p[3]];})()`;
}

async function drag(send, from, to, steps = 12) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from[0], y: from[1], button: 'left', buttons: 1, clickCount: 1 , pointerType: 'pen' });
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + (to[0] - from[0]) * i / steps;
    const y = from[1] + (to[1] - from[1]) * i / steps;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 , pointerType: 'pen' });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to[0], y: to[1], button: 'left', buttons: 0, clickCount: 1 , pointerType: 'pen' });
}

await withPage(9600, async ({ send, ev }) => {
  await send('Page.navigate', { url: `${BASE}/drill.html?unit=1&sec=1.1` });
  /* 题库铺开前 #btnScratch 只是静态按钮，drill.js 还没绑监听；点早了等于没点。
     等到选项出现（题目已渲染）再点，最多 16 秒。 */
  for (let i = 0; i < 40; i++) { if (await ev(`document.querySelectorAll('.drill-choice').length>0`)) break; await sleep(400); }
  for (let i = 0; i < 60; i++) { if (await ev(`!!document.getElementById('btnScratch')`)) break; await sleep(150); }
  const hasBtn = await ev(`!!document.getElementById('btnScratch')`);
  if (!hasBtn) { bad('页面上没有草稿按钮'); return; }
  await ev(`document.getElementById('btnScratch').click()`);
  for (let i = 0; i < 60; i++) { if (await ev(`window.ScratchPad && window.ScratchPad.isOpen()`)) break; await sleep(150); }
  const isOpen = await ev(`window.ScratchPad && window.ScratchPad.isOpen()`);
  if (!isOpen) { bad('草稿板未打开'); return; }

  /* 画一条 400→900 的横线（y=300），避开顶部工具条 */
  await drag(send, [300, 300], [700, 300], 16);
  await sleep(200);
  const ink = await ev(alphaAt(500, 300));
  if (ink && ink[3] > 0) ok('画笔落墨（线中点 alpha=' + ink[3] + '）'); else bad('画笔没落墨: ' + JSON.stringify(ink));

  /* 切橡皮，在 600→700 擦一道（只覆盖中段） */
  await ev(`document.querySelector('.mist-toolbar [data-tool="eraser"]').click()`);
  await sleep(150);
  await drag(send, [455, 286], [545, 314], 10);
  await sleep(300);
  const mid = await ev(alphaAt(500, 300));
  const left = await ev(alphaAt(330, 300));
  const right = await ev(alphaAt(680, 300));
  if (mid && mid[3] === 0) ok('擦除处变透明（像素级擦除）'); else bad('擦除处仍有像素: ' + JSON.stringify(mid));
  if (left && left[3] > 0) ok('左端墨迹保留'); else bad('左端被整笔擦掉: ' + JSON.stringify(left));
  if (right && right[3] > 0) ok('右端墨迹保留'); else bad('右端被整笔擦掉: ' + JSON.stringify(right));

  /* 撤销 → 中段恢复；重做 → 再擦掉 */
  await ev(`(function(){var b=document.querySelector('.mist-toolbar [data-undo]');b&&b.click()})()`);
  await sleep(300);
  const un = await ev(alphaAt(500, 300));
  if (un && un[3] > 0) ok('撤销后中段恢复墨迹'); else bad('撤销未恢复: ' + JSON.stringify(un));

  await ev(`(function(){var b=document.querySelector('.mist-toolbar [data-redo]');b&&b.click()})()`);
  await sleep(300);
  const re = await ev(alphaAt(500, 300));
  if (re && re[3] === 0) ok('重做后再次擦掉'); else bad('重做未生效: ' + JSON.stringify(re));

  /* 刷新后草稿仍在（含擦除效果） */
  await send('Page.reload');
  await sleep(1500);
  await ev(`document.getElementById('btnScratch').click()`);
  await sleep(600);
  const after = await ev(alphaAt(500, 300));
  const afterRight = await ev(alphaAt(680, 300));
  if (after && after[3] === 0 && afterRight && afterRight[3] > 0) ok('刷新后擦除效果与墨迹都恢复');
  else bad('刷新后状态不对: mid=' + JSON.stringify(after) + ' right=' + JSON.stringify(afterRight));

  /* 长笔画：分段渲染不能出现断线。画一条 140 点的正弦，沿线等距取样必须连续有墨。
     先回到干净页面再画：刷新/撤销/重做之后紧接着灌 141 个指针事件，
     CDP 偶发把首个 pointerdown 丢在重排里（实测 0 笔入库），换成新页面就稳定。 */
  await send('Page.navigate', { url: `${BASE}/drill.html?unit=1&sec=1.1` });
  for (let i = 0; i < 40; i++) { if (await ev(`document.querySelectorAll('.drill-choice').length>0`)) break; await sleep(400); }
  for (let i = 0; i < 60; i++) { if (await ev(`!!document.getElementById('btnScratch')`)) break; await sleep(150); }
  await ev(`document.getElementById('btnScratch').click()`);
  for (let i = 0; i < 60; i++) { if (await ev(`!!document.querySelector('.mist-toolbar [data-clear]')`)) break; await sleep(150); }
  await ev(`(function(){var b=document.querySelector('.mist-toolbar [data-clear]');b&&b.click()})()`);
  await sleep(250);
  const t0 = Date.now();
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 200, y: 420, button: 'left', buttons: 1, clickCount: 1 , pointerType: 'pen' });
  for (let i = 0; i <= 140; i++) {
    const x = 200 + i * 4.2;
    const y = 420 + Math.sin(i / 12) * 62;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 , pointerType: 'pen' });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 200 + 140 * 4.2, y: 420, button: 'left', buttons: 0, clickCount: 1 , pointerType: 'pen' });
  const strokeMs = Date.now() - t0;
  await sleep(350);
  let hits = 0;
  for (let i = 0; i <= 140; i += 10) {
    const x = 200 + i * 4.2;
    const y = 420 + Math.sin(i / 12) * 62;
    const px = await ev(alphaAt(x, y));
    if (px && px[3] > 0) hits++;
  }
  if (hits >= 14) ok('长笔画 141 点连续无断线（采样 ' + hits + '/15 有墨，事件派发 ' + strokeMs + 'ms）');
  else bad('长笔画出现断线：只有 ' + hits + '/15 采样点有墨；dbg=' + JSON.stringify(await ev(`window.ScratchPad._dbg()`)).slice(0,300));
});

if (localServer) { try { localServer.stop(); } catch (e) {} }
if (failures.length) { console.error('\nFAIL ' + failures.length + ' 项'); process.exit(1); }
console.log('\nPASS 草稿板橡皮/书写验收通过');
