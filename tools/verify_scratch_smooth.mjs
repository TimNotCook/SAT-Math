#!/usr/bin/env node
/**
 * 草稿板笔迹质量验收（量化「发抖/发虚」）：
 *  1) 输入一条带 ±1px 手抖的慢写线，画出来以后边缘不能跟着抖——
 *     沿 x 取墨迹上边缘，相邻列的上下跳动应远小于输入抖动；
 *  2) 笔迹不能被"洗淡"：半透明像素（0<alpha<255）占墨迹的比例要低，
 *     大面积半透明就是肉眼看到的"发虚"。
 * 用法：node tools/verify_scratch_smooth.mjs [--base http://127.0.0.1:PORT]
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
if (!BASE) { localServer = await startStaticServer(ROOT, { mark: '.verify_scratch_smooth-marker' }); BASE = localServer.base; }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };

async function withPage(port, fn) {
  const dir = tempProfile('vss-');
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

/* 在页面内直接统计墨迹：返回上边缘抖动、半透明占比、墨迹列数 */
const measure = (x0, x1, yc, half) => `(function(){
  var c = document.querySelector('.mist-canvas');
  var ctx = c.getContext('2d');
  var d = c.width / window.innerWidth;
  var X0 = Math.round(${x0} * d), X1 = Math.round(${x1} * d);
  var Y0 = Math.round((${yc} - ${half}) * d), Y1 = Math.round((${yc} + ${half}) * d);
  var w = X1 - X0, h = Y1 - Y0;
  var img = ctx.getImageData(X0, Y0, w, h).data;
  var tops = [], cols = 0, solid = 0, soft = 0;
  for (var x = 0; x < w; x++) {
    var top = -1, width = 0;
    for (var y = 0; y < h; y++) {
      var a = img[(y * w + x) * 4 + 3];
      if (a > 0) { if (top < 0) top = y; width++; if (a > 250) solid++; else soft++; }
    }
    if (top >= 0) { cols++; tops.push(top); }
  }
  var jumps = [];
  for (var i = 1; i < tops.length; i++) jumps.push(Math.abs(tops[i] - tops[i - 1]));
  jumps.sort(function(p, q) { return p - q; });
  var meanJump = jumps.length ? jumps.reduce(function(p, q) { return p + q; }, 0) / jumps.length : 0;
  return { cols: cols, meanJump: meanJump, maxJump: jumps.length ? jumps[jumps.length - 1] : 0,
           solid: solid, soft: soft, softRatio: (solid + soft) ? soft / (solid + soft) : 1, dpr: d };
})()`;

try {
  await withPage(9620, async ({ send, ev }) => {
    await send('Page.navigate', { url: `${BASE}/drill.html?unit=1&sec=1.1` });
    /* 题库铺开前 #btnScratch 只是静态按钮，drill.js 还没绑监听；点早了等于没点。
       等到选项出现（题目已渲染）再点，最多 16 秒。 */
    for (let i = 0; i < 40; i++) { if (await ev(`document.querySelectorAll('.drill-choice').length>0`)) break; await sleep(400); }
    for (let i = 0; i < 60; i++) { if (await ev(`!!document.getElementById('btnScratch')`)) break; await sleep(150); }
    if (!(await ev(`!!document.getElementById('btnScratch')`))) { bad('页面上没有草稿按钮'); return; }
    await ev(`document.getElementById('btnScratch').click()`);
    for (let i = 0; i < 60; i++) { if (await ev(`window.ScratchPad && window.ScratchPad.isOpen()`)) break; await sleep(150); }
    if (!(await ev(`window.ScratchPad && window.ScratchPad.isOpen()`))) { bad('草稿板未打开'); return; }

    /* 慢写：40 个点跨 600px，每点带 ±1px 的「手抖」噪声 */
    const Y = 300;   // 避开工具条与题目卡片：这个高度在像素验收里已证明能落笔
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: Y, button: 'left', buttons: 1, clickCount: 1 , pointerType: 'pen' });
    for (let i = 1; i <= 40; i++) {
      const jitter = [1, -1, 1, 0, -1, 1, 0, -1][i % 8];   // 确定性噪声，避免随机导致验收不稳定
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300 + i * 15, y: Y + jitter, button: 'left', buttons: 1 , pointerType: 'pen' });
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: Y, button: 'left', buttons: 0, clickCount: 1 , pointerType: 'pen' });
    await sleep(500);

    const m = await ev(measure(320, 880, Y, 26));
    if (!m || !m.cols) {
      const dg = await ev(`window.ScratchPad && window.ScratchPad._dbg()`);
      const cs = await ev(`(function(){var c=document.querySelector('.mist-canvas');return c?[c.width,c.height,window.innerWidth,window.innerHeight]:null})()`);
      bad('没测到墨迹 debug=' + JSON.stringify({ strokes: dg && dg.n, open: dg && dg.open, key: dg && dg.key, last: dg && dg.lastStroke && dg.lastStroke.pts && dg.lastStroke.pts.length, canvas: cs }));
      return;
    }

    if (m.meanJump <= 1.6) ok(`边缘平滑：相邻列上边缘平均跳动 ${m.meanJump.toFixed(2)}px（输入抖动 ±1px，最大 ${m.maxJump}px）`);
    else bad(`边缘还在抖：相邻列上边缘平均跳动 ${m.meanJump.toFixed(2)}px，最大 ${m.maxJump}px`);

    const ratio = m.softRatio * 100;
    if (m.maxJump <= 3) ok(`没有突刺：单列最大边缘跳动 ${m.maxJump}px（>3px 就是肉眼可见的尖刺）`);
    else bad(`出现突刺：单列最大边缘跳动 ${m.maxJump}px`);
    if (ratio <= 35) ok(`笔迹不虚：半透明像素占 ${ratio.toFixed(1)}%（抗锯齿允许 1px 灰边，不应大面积泛灰）`);
    else bad(`笔迹发虚：半透明像素占 ${ratio.toFixed(1)}%，边缘被洗淡了`);

    if (m.cols >= 500) ok(`墨迹连续：${m.cols} 列有像素（600px 慢写无断笔）`);
    else bad(`墨迹不连续：只有 ${m.cols} 列有像素`);
  });
} catch (e) {
  bad('验收异常：' + (e && e.message ? e.message : e));
} finally {
  if (localServer) { try { localServer.stop(); } catch {} }
  console.log(failures.length ? `FAIL ${failures.length} 项` : 'PASS 草稿板笔迹质量验收通过');
  process.exit(failures.length ? 1 : 0);
}
