#!/usr/bin/env node
/**
 * 模考成绩页触屏验收：
 * 1) 两个 CTA（Review Missed Questions / Take Another Test）在触屏上必须 ≥44px 高；
 * 2) 它们不能被 toast 或别的浮层挡住（elementFromPoint 命中的必须是按钮自己）；
 * 3) 320 窄屏不出横向滚动、按钮不越界；
 * 4) 成绩页题单 tab（All Questions / Incorrect Only）触屏也要 ≥44px；
 * 5) 桌面鼠标端保持原高度（不因为触屏规则变高）。
 * 用法：node tools/verify_result_touch.mjs --base http://127.0.0.1:PORT
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/* 硬超时：自起服务或某个 await 卡住时不要把整条流水线挂死，120 秒打诊断后退出。unref 不影响正常结束。 */
setTimeout(function () { console.error('[timeout] 验收超过 120s 未结束，疑似服务或 CDP 卡住'); process.exit(2); }, 120000).unref();

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
/* 不再默认连本机 8080：同一台机器并行跑别的 worktree 时会串到别人的仓库，
   症状是「没落到成绩页（前提失败）」「元素找不到」这类假红。没给 --base 就自己起一个并自证 marker。 */
let BASE = flag('--base') || process.env.BASE || '';
let localServer = null;
if (!BASE) { localServer = await startStaticServer(ROOT, { mark: '.verify_result_touch-marker' }); BASE = localServer.base; }
const OUT = flag('--out') || '.verify-out';
const SK = 'tdsat_exam_suite_session_v1@mock';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };

async function withPage(port, fn) {
  const dir = tempProfile('vrt-');
  const proc = spawn(CHROME, [...HEADLESS_ARGS, '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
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
      if (d && d.subtype === 'error') throw new Error(d.description ? d.description.slice(0, 300) : 'eval error');
      return d ? d.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await fn({ send, ev });
    ws.close();
  } finally { proc.kill('SIGKILL'); }
}

const goto = async (ctx, url, wait = 700) => { await ctx.send('Page.navigate', { url }); await sleep(wait); };

async function toResult(ctx, w, h, dark) {
  await ctx.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 760 });
  await ctx.send('Emulation.setTouchEmulationEnabled', { enabled: w < 760, maxTouchPoints: 5 });
  await goto(ctx, `${BASE}/exam.html?mode=mock`);
  if (dark) await ctx.ev(`try{localStorage.setItem('tdsat_theme','dark')}catch(e){};document.documentElement.setAttribute('data-theme','dark');1`);
  await ctx.ev(`localStorage.removeItem('${SK}')`);
  await goto(ctx, `${BASE}/exam.html?mode=mock`);
  /* 静态按钮在脚本就绪前是 disabled；弱网下只等「存在」会点到禁用按钮，
     随后停在 Directions 永远到不了成绩页（线上 320 稳定红）。这里按真实用户
     节奏：等 enabled → 点开始 → 轮询说明页并点「开始答题」→ 等题面出现。 */
  const advanceToAnswer = async () => {
    for (let i = 0; i < 100; i++) {
      const r = await ctx.ev(`(function(){var b=document.getElementById('btnStart');
        return {ready:!!(b&&b.offsetParent!==null&&!b.disabled&&window.__TD_EXAM__),
          reload:!!(b&&b.textContent==='Reload'),
          choice:!!document.querySelector('.drill-choice')};})()`);
      if (r && r.choice) return true;
      if (r && r.ready) { await ctx.ev(`document.getElementById('btnStart').click()`); break; }
      if (r && r.reload) { await ctx.ev(`document.getElementById('btnStart').click()`); await sleep(800); continue; }
      await sleep(250);
    }
    for (let i = 0; i < 60; i++) {
      const st = await ctx.ev(`(function(){
        if(document.querySelector('.drill-choice')) return 'ready';
        var d=document.getElementById('btnDirContinue');
        if(d && d.offsetParent!==null){d.click();return 'dir';}
        return 'wait';})()`);
      if (st === 'ready') return true;
      await sleep(200);
    }
    return false;
  };
  if (!await advanceToAnswer()) return false;
  await sleep(500);
  await ctx.ev(`(()=>{const k='${SK}';const s=JSON.parse(localStorage.getItem(k)||'null');if(!s)return false;
    s.startedAt=Date.now()-3600000;s.endsAt=Date.now()-1000;s.moduleEndsAt=Date.now()-1000;s.stage='answer';
    localStorage.setItem(k,JSON.stringify(s));return true})()`);
  await goto(ctx, `${BASE}/exam.html?mode=mock`);
  /* 过期会话在启动时可能直接自动交卷到成绩页；也可能先出「继续」再落成绩。
     每一步都轮询，仍在说明页就点掉，不靠固定 sleep。 */
  const waitArrived = async () => {
    for (let i = 0; i < 100; i++) {
      const st = await ctx.ev(`(function(){
        var r=document.getElementById('stage-result');
        if(r && !r.hidden) return 'result';
        var d=document.getElementById('btnDirContinue');
        if(d && d.offsetParent!==null){d.click();return 'dir';}
        var b=document.getElementById('btnStart');
        if(b && b.textContent==='Reload'){b.click();return 'reload';}
        if(b && b.offsetParent!==null && !b.disabled && /继续|Continue|Resume/i.test(b.textContent||'')){b.click();return 'cont';}
        return 'wait';})()`);
      if (st === 'result') return true;
      await sleep(250);
    }
    return false;
  };
  for (let round = 0; round < 2; round++) {
    if (await waitArrived()) { await sleep(600); return true; }
    if (round === 0) await goto(ctx, `${BASE}/exam.html?mode=mock`);
  }
  return false;
}

const READ = `(()=>{
  const ids=['btnResHome','btnResAgain'];
  const out=ids.map(id=>{ const b=document.getElementById(id); if(!b) return {id,missing:true};
    const r=b.getBoundingClientRect(); const k=getComputedStyle(b);
    const fg=k.color.match(/[0-9.]+/g).map(Number); let bg=[255,255,255]; let n=b;
    while(n){const c=getComputedStyle(n).backgroundColor; if(c&&c!=='rgba(0, 0, 0, 0)'){const m=c.match(/[0-9.]+/g).map(Number);if(!m[3]||m[3]>0.5){bg=m;break}} n=n.parentElement}
    const lum=c=>{const v=c.slice(0,3).map(x=>{const s=x/255;return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
    const L1=lum(fg),L2=lum(bg);
    const ratio=+(((Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05))).toFixed(2);
    const cx=Math.round(r.left+r.width/2), cy=Math.round(r.top+r.height/2);
    const hit=document.elementFromPoint(cx,cy);
    return {id, h:Math.round(r.height), w:Math.round(r.width), x:Math.round(r.left), right:Math.round(r.right),
      top:Math.round(r.top), bottom:Math.round(r.bottom), ratio,
      hitSelf: !!(hit && (hit.id===id || b.contains(hit))), hit: hit?hit.id||hit.tagName:null};
  });
  const tabs=[...document.querySelectorAll('#stage-result .exam-tabs .tab')].map(t=>{const r=t.getBoundingClientRect();
    return {t:(t.textContent||'').trim().slice(0,14), h:Math.round(r.height), w:Math.round(r.width), l:Math.round(r.left), right:Math.round(r.right)}});
  return {vw:innerWidth, vh:innerHeight, ovfX: document.documentElement.scrollWidth>innerWidth+1, btns:out, tabs}})()`;

const DESK_FEATURES = [
  { name: 'hover', value: 'hover' }, { name: 'any-hover', value: 'hover' },
  { name: 'pointer', value: 'fine' }, { name: 'any-pointer', value: 'fine' },
];
async function emulatePointer(ctx, desktop) {
  /* 无头 Linux 恒报 hover:none，CDP 媒体特性覆盖也不生效（实测 v146）；桌面专用断言据此跳过。 */
  try { await ctx.send('Emulation.setEmulatedMedia', { features: desktop ? DESK_FEATURES : [] }); } catch (e) {}
}

async function audit(ctx, label, w, h, dark) {
  await emulatePointer(ctx, w >= 760);
  const arrived = await toResult(ctx, w, h, dark);
  if (!arrived) { bad(`${label} 没落到成绩页（前提失败）`); return; }
  const d = await ctx.ev(READ);
  const desktopCapable = w < 760 || await ctx.ev(`matchMedia('(hover:hover)').matches`);
  const tag = label + (dark ? '（暗色）' : '');
  if (!d) { bad(`${tag} 读不到成绩页`); return; }
  for (const b of d.btns) {
    if (b.missing) { bad(`${tag} 缺少按钮 ${b.id}`); continue; }
    if (w < 760 && b.h < 44) bad(`${tag} ${b.id} 高 ${b.h}px < 44`);
    else if (w < 760) ok(`${tag} ${b.id} 热区 ${b.h}px`);
    if (b.right > d.vw || b.x < 0) bad(`${tag} ${b.id} 横向出界 ${b.x}..${b.right} / ${d.vw}`);
    if (!b.hitSelf) bad(`${tag} ${b.id} 中心点被 ${b.hit} 挡住（点不到）`);
    else ok(`${tag} ${b.id} 中心点命中自己`);
    if (b.ratio < 4.5) bad(`${tag} ${b.id} 文字对比 ${b.ratio}:1 < 4.5`);
  }
  if (d.ovfX) bad(`${tag} 成绩页出现横向滚动`);
  if (w < 760) {
    for (const t of d.tabs) {
      if (t.h < 44) bad(`${tag} 题单 tab「${t.t}」高 ${t.h}px < 44`);
      else ok(`${tag} 题单 tab「${t.t}」热区 ${t.h}px`);
      if (t.right > d.vw || t.l < 0) bad(`${tag} 题单 tab「${t.t}」横向出界 ${t.l}..${t.right}`);
    }
  } else if (!desktopCapable) {
    ok(`${tag} 桌面断言跳过（本环境无 hover 能力，需 Mac 真机复核）`);
  } else if (d.tabs.length && d.tabs[0].h > 36) {
    bad(`${tag} 桌面端题单 tab 被触屏规则抬到 ${d.tabs[0].h}px（应保持 34）`);
  }
  if (w >= 760 && desktopCapable) {
    const h1 = d.btns[0] && d.btns[0].h;
    if (h1 && h1 > 44) bad(`${tag} 桌面端 CTA 被触屏规则抬高到 ${h1}px（应保持 42）`);
    else ok(`${tag} 桌面端 CTA 保持 ${h1}px`);
  }
  await ctx.ev(`localStorage.removeItem('${SK}')`);
}

const port = 9560 + Math.floor(Math.random() * 40);
console.log(`成绩页触屏验收 → ${BASE}`);
await withPage(port, async ctx => {
  await audit(ctx, '320×568', 320, 568, false);
  await audit(ctx, '390×760', 390, 760, false);
  await audit(ctx, '320×568', 320, 568, true);
  await audit(ctx, '1024×800', 1024, 800, false);
  const r = await ctx.send('Page.captureScreenshot', { format: 'png' });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'result-touch-320.png'), Buffer.from(r.result.data, 'base64'));
});

console.log('');
if (failures.length) { console.log(`❌ 不合格 ${failures.length} 项：`); failures.forEach((f, i) => console.log(`   ${i + 1}. ${f}`)); process.exit(1); }
console.log('✅ 成绩页 CTA 触屏 ≥44、点击不被浮层挡；桌面保持原高度（无 hover 能力的平台仅跳过桌面高度断言，已在输出中标注）');

/* 自起服务是活动的句柄：成功分支如果不关掉，Node 会一直挂着不退（看起来像「卡死」）。 */
if (localServer) { try { localServer.stop(); } catch (e) {} }
