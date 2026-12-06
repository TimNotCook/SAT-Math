#!/usr/bin/env node
/**
 * 草稿板渲染性能验收（量化"丝滑"）：
 *  1) 长笔画书写过程中，每一帧的渲染耗时必须落在 60fps 预算内（<=16ms）；
 *  2) 笔画越长，帧成本不能跟着涨——分段渲染的意义就在这里。
 *     第 200 点的帧成本不应显著高于第 100 点（允许 2.2 倍 + 2ms 余量）。
 * 用法：node tools/verify_scratch_perf.mjs [--base http://127.0.0.1:PORT]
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
if (!BASE) { localServer = await startStaticServer(ROOT, { mark: '.verify_scratch_perf-marker' }); BASE = localServer.base; }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };

async function withPage(port, fn) {
  const dir = tempProfile('vsp-');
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

const dbg = `(function(){var d=window.ScratchPad&&window.ScratchPad._dbg();return d?{ms:d.renderMs,n:d.renders,strokes:d.n}:null})()`;

try {
  await withPage(9610, async ({ send, ev }) => {
    await send('Page.navigate', { url: `${BASE}/drill.html?unit=1&sec=1.1` });
    /* 题库铺开前 #btnScratch 只是静态按钮，drill.js 还没绑监听；点早了等于没点。
       等到选项出现（题目已渲染）再点，最多 16 秒。 */
    for (let i = 0; i < 40; i++) { if (await ev(`document.querySelectorAll('.drill-choice').length>0`)) break; await sleep(400); }
    for (let i = 0; i < 60; i++) { if (await ev(`!!document.getElementById('btnScratch')`)) break; await sleep(150); }
    if (!(await ev(`!!document.getElementById('btnScratch')`))) { bad('页面上没有草稿按钮'); return; }
    await ev(`document.getElementById('btnScratch').click()`);
    for (let i = 0; i < 60; i++) { if (await ev(`window.ScratchPad && window.ScratchPad.isOpen()`)) break; await sleep(150); }
    if (!(await ev(`window.ScratchPad && window.ScratchPad.isOpen()`))) { bad('草稿板未打开'); return; }

    const x0 = 300, y0 = 420;
    const pt = i => [x0 + i * 3, y0 + Math.sin(i / 9) * 40];
    const samples = [];
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt(0)[0], y: pt(0)[1], button: 'left', buttons: 1, clickCount: 1 , pointerType: 'pen' });
    for (let i = 1; i <= 200; i++) {
      const [x, y] = pt(i);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 , pointerType: 'pen' });
      if (i === 60 || i === 120 || i === 200) {
        await sleep(120);                       // 让 rAF 把这一帧画完
        samples.push({ at: i, ...(await ev(dbg)) });
      }
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt(200)[0], y: pt(200)[1], button: 'left', buttons: 0, clickCount: 1 , pointerType: 'pen' });
    await sleep(300);

    if (!samples.length || samples.some(s2 => !s2 || typeof s2.ms !== 'number')) { bad('拿不到渲染耗时'); return; }
    const worst = Math.max(...samples.map(s2 => s2.ms));
    if (worst <= 16) ok(`书写帧成本 ${samples.map(s2 => s2.ms.toFixed(1)).join('/')}ms，均在 16ms 预算内`);
    else bad(`有帧超过 16ms 预算：${samples.map(s2 => s2.ms.toFixed(1)).join('/')}ms`);

    const early = samples[0].ms, late = samples[samples.length - 1].ms;
    if (late <= early * 2.2 + 2) ok(`笔越长帧成本不涨：第 60 点 ${early.toFixed(1)}ms → 第 200 点 ${late.toFixed(1)}ms`);
    else bad(`长笔画帧成本明显上升：${early.toFixed(1)}ms → ${late.toFixed(1)}ms（分段渲染失效？）`);

    const renders = samples[samples.length - 1].n;
    if (renders >= 100) ok(`书写期间渲染了 ${renders} 帧（确实在逐帧重绘，不是一次性合成）`);
    else bad(`书写期间只渲染了 ${renders} 帧，渲染循环可疑`);

    const after = await ev(dbg);
    if (after && after.strokes >= 1) ok(`笔画已入库（strokes=${after.strokes}）`);
    else bad(`笔画没入库：${JSON.stringify(after)}`);
  });
} catch (e) {
  bad('验收异常：' + (e && e.message ? e.message : e));
} finally {
  if (localServer) { try { localServer.stop(); } catch {} }
  console.log(failures.length ? `FAIL ${failures.length} 项` : 'PASS 草稿板渲染性能验收通过');
  process.exit(failures.length ? 1 : 0);
}
