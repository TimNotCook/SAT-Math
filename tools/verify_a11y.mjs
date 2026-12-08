#!/usr/bin/env node
/* tools/verify_a11y.mjs — 窄屏前后按钮可访问名 + 模考层草稿按钮无中文残留 的可复现验收器
 *
 * 零 npm 依赖，复用系统 Chrome 的 CDP 通道（与 tools/verify_session.mjs 同款）。
 * 每次跑给出「检查项 → 期望 → 实测」和截图，退出码非 0 即不合格。
 *
 * 用法：
 *   node tools/verify_a11y.mjs                                # 本地 8481 静态服务
 *   node tools/verify_a11y.mjs --base https://timnotcook.github.io/SAT-Math
 *   node tools/verify_a11y.mjs --out /tmp/proof-a11y          # 截图目录
 *
 * 检查项：
 *   nav-390   390px 视口下 Back/Next 保留可读文字（不能再压成圆点），同时有 aria-label
 *   nav-655   655px 视口下同样成立（β 的 P2-8 三档之一）
 *   scratch   ？mode=mock 的答题页里 #btnScratch 的 title/文案不含中文（模考层纯英文）
 *   quiz      ？mode=quiz 仍保留中文 title/文案（练习层中文功能层，防回归）
 *   reflow-*  320px 下八个主要页面无横向滚动条（WCAG 1.4.10 回流）
 *   focus-*   公式参考/题号盘/草稿/设置四个浮层 Esc 关闭后焦点回到触发按钮（WCAG 2.4.3）
 * 产出：<out>/nav-390.png、dom-scratch.png、dom-nav.png、quiz-scratch.png
 */
import { spawn } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';
import { startStaticServer } from './lib/serve.mjs';
import { CHROME, tempProfile } from './lib/chrome.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HAS_BASE = args.includes('--base');
let BASE = argVal('--base', 'http://127.0.0.1:8481').replace(/\/+$/, '');
const OUT = resolve(argVal('--out', '/tmp/sat-a11y-proof'));
const PORT = 8481;
const CDP = 9600 + Math.floor(Math.random() * 120);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;

mkdirSync(OUT, { recursive: true });
let server = null;
if (!HAS_BASE) {
  try { server = await startStaticServer(ROOT, { mark: '.verify-a11y-marker' }); BASE = server.base; }
  catch (e) { console.error('起不了本仓库静态服务器，请用 --base：' + e.message); process.exit(2); }
}
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('va-')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {}
  await sleep(250);
}
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let mid = 0; const pending = new Map(); const consoleErrs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') consoleErrs.push(m.params.exceptionDetails?.exception?.description || 'exception');
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrs.push(m.params.entry.text);
});
const send = (method, params = {}) => new Promise(r => {
  const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000);
});
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const goto = async url => {
  await send('Page.navigate', { url });
  /* 线上（--base）GitHub Pages 偶发 10–20s 才 complete；旧版只等 7.2s，
     随后在空 DOM 上取 aria-label，会把慢网当成 a11y 回归。等到 complete
     或最多 30s，再由各检查点按控件就绪重试。 */
  for (let i = 0; i < 150; i++) { await sleep(200); if ((await ev('document.readyState')) === 'complete') break; }
  await sleep(900);
};
/* 页面 complete 不等于应用已挂载：本地 http.server 冷启动时，题库/脚本
   还在下载，280 检查会抓到只显示「正在载入题库...」的骨架屏。给具体控件
   一个有限等待；超时仍失败，不能把慢加载当成通过。 */
async function waitFor(expr, timeout = 15000) {
  for (let i = 0; i < Math.ceil(timeout / 200); i++) {
    if (await ev(expr)) return true;
    await sleep(200);
  }
  return false;
}
/* 本地静态服务偶发 reset 会让 app-ui.js 没加载上，重试到脚本就绪为止 */
async function openExam(mode) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await goto(`${BASE}/exam.html?mode=${mode}`);
    const ready = await ev("typeof window.__TD_EXAM__ === 'object' && !!document.getElementById('btnStart')");
    if (ready) return true;
    await sleep(1200);
  }
  return false;
}
async function startQuiz() {
  /* 抽查（?mode=quiz）没有 Directions 一步；但恢复会话时 btnStart 会短暂禁用，
     点早了就停在开场页（timer 段实测 groupVisible=false 就是这么来的）。按状态等。 */
  await waitFor(`document.documentElement.dataset.i18nReady === '1'`, 15000);
  for (let attempt = 0; attempt < 3; attempt++) {
    for (let w = 0; w < 40; w++) {
      if (await ev(`!!(document.getElementById('btnStart') && !document.getElementById('btnStart').disabled)`)) break;
      await sleep(150);
    }
    await ev(`document.getElementById('btnStart') && document.getElementById('btnStart').click()`);
    await sleep(900);
    await ev(`(()=>{const c=document.getElementById('btnDirContinue');if(c)c.click()})()`);
    await sleep(1000);
    if (await ev(`!!(document.querySelector('#stage-answer') && !document.querySelector('#stage-answer').hidden)`)) return true;
    await openExam('quiz');
  }
  return false;
}
async function startMock() {
  for (let attempt = 0; attempt < 3; attempt++) {
    /* 会话存在 IndexedDB 里，按钮要等恢复完才解禁；跑在 i18n 之前还会被
       “Preparing your test…”遮罩盖住，点早了就是空点。 */
    await waitFor(`document.documentElement.dataset.i18nReady === '1'`, 15000);
    await waitFor(`!!(document.getElementById('btnStart') && !document.getElementById('btnStart').disabled)`, 15000);
    await ev(`document.getElementById('btnStart') && document.getElementById('btnStart').click()`);
    /* 开始模考后先落在 Directions，还要再点一次「开始答题」才真进卷面。
       慢载时 Directions 与题库都要排队；15s 只够正常网，改成 30s 有界等待。 */
    for (let wait = 0; wait < 150; wait++) {
      const st = await ev(`(()=>{const s=document.getElementById('stage-answer'),d=document.getElementById('btnDirContinue');
        return {on:!!(s&&!s.hidden),dir:!!(d&&!d.hidden)}})()`);
      if (st && st.on) return true;
      if (st && st.dir) await ev(`document.getElementById('btnDirContinue') && document.getElementById('btnDirContinue').click()`);
      await sleep(200);
    }
    await openExam('mock');
  }
  return false;
}
const viewport = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
const shot = async name => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (r && r.data) writeFileSync(join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
};
const strip = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const results = [];
function check(scenario, label, ok, got) { results.push({ scenario, label, ok: !!ok, got: strip(got) }); }

/* 把 DOM 片段画成浮层再截图（给「两处 DOM」留证） */
async function domPanel(title, html) {
  await ev(`(()=>{const old=document.getElementById('__domproof');if(old)old.remove();
    const p=document.createElement('div');p.id='__domproof';
    p.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#0f1720;color:#e6edf3;padding:12px 14px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-all;max-height:60vh;overflow:auto';
    p.textContent=${JSON.stringify(title)} + '\\n' + ${JSON.stringify(html)};
    document.body.appendChild(p);})()`);
  await sleep(300);
}

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');

/* ---------- 1. 窄屏：Back/Next 的可访问名 ---------- */
for (const [w, tag] of [[390, 'nav-390'], [655, 'nav-655']]) {
  await viewport(w, 844);
  await openExam('mock');
  await startMock();
  /* 线上（--base）慢网下 startMock 返回时卷面还在铺，按钮有一瞬 0x0，量到就是假失败
     （2026-12-07 实跑复现：同一版本一次 0x0、一次 87x44）。等到真有尺寸再量。 */
  /* 线上组卷 + 慢网实测要 4s 以上才铺出卷面（本地 0.2s）；6s 有时还不够，给到 15s。
     等不到就一直等满，量到的仍是真值——只是不再把「还没渲染」当成 0x0 失败。 */
  for (let wait = 0; wait < 50; wait++) {
    if (await ev(`(()=>{const b=document.getElementById('btnPrev');return !!b&&b.getBoundingClientRect().width>0})()`)) break;
    await sleep(300);
  }
  const nav = await ev(`(()=>{const b=document.getElementById('btnPrev'),n=document.getElementById('btnNext');
    const lbl=e=>{const s=e&&e.querySelector('.drill-nav-label');return s?getComputedStyle(s).display:'missing'};
    const rect=e=>{const r=e.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)};
    return {prevLabel:b&&b.getAttribute('aria-label'),nextLabel:n&&n.getAttribute('aria-label'),
      prevText:lbl(b),nextText:lbl(n),prevBox:b&&rect(b),nextBox:n&&rect(n),
      prevVisible:!!b&&b.offsetParent!==null,nextVisible:!!n&&n.offsetParent!==null}})()`);
  check(tag, 'Back 有 aria-label', !!nav.prevLabel && nav.prevLabel.trim(), nav.prevLabel);
  check(tag, 'Next 有 aria-label', !!nav.nextLabel && nav.nextLabel.trim(), nav.nextLabel);
  /* 2026-12-05：手机档原来把文字压成圆点，用户根本不知道哪个是上一题。
     现在所有宽度都保留可读文字；这里改判「文字必须是 inline/block，不能 none」。 */
  check(tag, '手机档保留可读文字（不再只剩圆点）', nav.prevText !== 'none' && nav.nextText !== 'none', nav.prevText + '/' + nav.nextText);
  check(tag, 'Back/Next 可点击区域没被压没', nav.prevVisible && nav.nextVisible, nav.prevBox + ' ' + nav.nextBox);
  if (tag === 'nav-390') {
    await domPanel('DOM：窄屏 Back / Next（保留上一题/下一题文字）',
      await ev(`document.getElementById('btnPrev').outerHTML + '\\n' + document.getElementById('btnNext').outerHTML`));
    await shot('dom-nav');
    await ev(`(()=>{const p=document.getElementById('__domproof');if(p)p.remove()})()`);
    await shot('nav-390');
  }
}

/* ---------- 1b. 练习页窄屏同样成立 ---------- */
await viewport(390, 844);
await goto(`${BASE}/drill.html?sec=1.1&i=1`);
let drillNav = null;
/* 线上慢网下 HTML 到了、drill.js 还没把侧栏接上时，#btnPrevious 存在但
   aria-label 仍为空；这不是页面缺标签，而是在页面未就绪时取样。 */
for (let wait = 0; wait < 50; wait++) {
  drillNav = await ev(`(()=>{const b=document.getElementById('btnPrevious'),n=document.getElementById('btnNext');
    const hidden=e=>{const s=e&&e.querySelector('.drill-nav-label');return s?getComputedStyle(s).display:'missing'};
    return {prev:b&&b.getAttribute('aria-label'),next:n&&n.getAttribute('aria-label'),prevText:hidden(b),nextText:hidden(n)}})()`);
  if (drillNav && drillNav.prev && drillNav.next) break;
  await sleep(300);
}
drillNav = drillNav || { prev: '', next: '', prevText: 'missing', nextText: 'missing' };
check('drill-390', '上一题有 aria-label', !!drillNav.prev && drillNav.prev.trim(), drillNav.prev);
check('drill-390', '下一题有 aria-label', !!drillNav.next && drillNav.next.trim(), drillNav.next);
check('drill-390', '练习页窄屏也保留可读文字', drillNav.prevText !== 'none' && drillNav.nextText !== 'none', drillNav.prevText + '/' + drillNav.nextText);

/* ---------- 2. 模考层：草稿整块不存在（不开就删干净，不留半死按钮） ---------- */
await viewport(1280, 900);
await openExam('mock');
await startMock();
const mockScratch = await ev(`(()=>{
  const b=document.getElementById('btnScratch');
  const layer=document.querySelector('.mist-layer');
  const dead=[...document.querySelectorAll('#stage-answer [title]')].filter(el=>/^(Pen|Highlighter|Eraser|颜色|Undo|Redo|Clear|Done|钢笔|荧光笔)/.test(el.getAttribute('title')||''));
  return {button:!!b, layer:!!layer, toolbar:!!document.querySelector('.mist-toolbar'),
    deadCount:dead.length, deadTitles:dead.slice(0,3).map(e=>e.getAttribute('title').join=',')}})()`);
check('scratch', '模考 DOM 无 #btnScratch', !mockScratch.button, mockScratch.button ? 'still there' : 'removed');
check('scratch', '模考 DOM 无草稿层 .mist-layer', !mockScratch.layer, mockScratch.layer ? 'present' : 'absent');
check('scratch', '模考 DOM 无 Pen/Highlighter/颜色 半死按钮', mockScratch.deadCount === 0, mockScratch.deadCount + ' ' + mockScratch.deadTitles);
await domPanel('DOM：？mode=mock 答题页 —— #btnScratch / .mist-layer / .mist-toolbar 全为 null（草稿整块未渲染）',
  await ev(`JSON.stringify({btnScratch:document.getElementById('btnScratch'),
    mistLayer:document.querySelector('.mist-layer'),
    mistToolbar:document.querySelector('.mist-toolbar'),
    pen:document.querySelector('[title="Pen"]')||document.querySelector('[title="钢笔"]')},null,1)`));
await shot('dom-scratch');
await ev(`(()=>{const p=document.getElementById('__domproof');if(p)p.remove()})()`);

/* ---------- 3. 抽查层：草稿是「开」的，必须真能用（不是禁用壳） ---------- */
/* 先清掉上一段模考的本地会话，避免慢载时把「恢复模考」当成抽查页。 */
try { await send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'local_storage,indexeddb' }); } catch (e) {}
await openExam('quiz');
/* 新 profile 首访落在 intro 阶段，此时 #btnScratch 是故意 hidden 的（答题才显示草稿）。
   慢载时还要等题库/i18n 落位；只量到按钮存在就取样，会拿到英文标题和隐藏态。 */
let quizReady = false;
for (let attempt = 0; attempt < 3 && !quizReady; attempt++) {
  await waitFor(`!!(document.getElementById('btnStart') && !document.getElementById('btnStart').disabled)`, 15000);
  await ev(`(()=>{const s=document.getElementById('btnStart');if(s&&!s.disabled){s.click();return 'start'}
    const c=document.getElementById('btnDirContinue');if(c){c.click();return 'dir'}return 'none'})()`);
  quizReady = await waitFor(`(()=>{const b=document.getElementById('btnScratch'), a=document.getElementById('stage-answer');
    return !!(b && !b.hidden && a && !a.hidden && document.documentElement.lang === 'zh-CN'
      && document.documentElement.dataset.i18nReady === '1'
      && (b.title || '').indexOf('草稿') >= 0);})()`, 30000);
  if (!quizReady) await openExam('quiz');
}
await sleep(300);
const quizBtn = await ev(`(()=>{const b=document.getElementById('btnScratch');
  return b?{title:b.getAttribute('title'),label:(b.querySelector('span')||{}).textContent,hidden:b.hidden}:{missing:true}})()`);
check('quiz', '抽查层草稿按钮存在且可见', !quizBtn.missing && !quizBtn.hidden, quizBtn.missing ? 'missing' : ('hidden=' + quizBtn.hidden));
check('quiz', '抽查层 title 保留中文', CJK.test(quizBtn.title || ''), quizBtn.title);
check('quiz', '抽查层文案保留中文', quizBtn.label === '草稿', quizBtn.label);
const quizPad = await ev(`(async()=>{const b=document.getElementById('btnScratch');if(!b)return{opened:false,error:'missing'};b.click();
  for(let i=0;i<100&&!document.querySelector('.mist-layer');i++)await new Promise(r=>setTimeout(r,100));
  const layer=document.querySelector('.mist-layer');
  if(!layer)return{opened:false};
  const pen=layer.querySelector('[data-tool="pen"]'), hl=layer.querySelector('[data-tool="marker"]');
  const cs=getComputedStyle(layer);
  return {opened:true, display:cs.display, vis:cs.visibility, pe:getComputedStyle(layer.querySelector('.mist-toolbar')).pointerEvents,
    penTitle:pen&&pen.getAttribute('title'), penPe:pen&&getComputedStyle(pen).pointerEvents, penDisabled:pen&&pen.disabled,
    hlTitle:hl&&hl.getAttribute('title'), canvas:!!layer.querySelector('.mist-canvas'),
    btnPressed:b.getAttribute('aria-pressed'),
    html:(layer.querySelector('.mist-toolbar')||{}).outerHTML ? layer.querySelector('.mist-toolbar').outerHTML.slice(0,1200) : '(no toolbar)'}})()`);
check('quiz', '点开草稿后工具条真的出现', quizPad.opened && quizPad.display !== 'none', quizPad.opened ? ('display=' + quizPad.display) : 'no layer');
check('quiz', '工具条可点（不是 pointer-events:none 的死壳）', quizPad.penPe === 'auto' && !quizPad.penDisabled, 'pe=' + quizPad.penPe + ' disabled=' + quizPad.penDisabled);
check('quiz', 'Pen / Highlighter 都在且带名字', !!quizPad.penTitle && !!quizPad.hlTitle, (quizPad.penTitle || '') + ' / ' + (quizPad.hlTitle || ''));
await domPanel('DOM：？mode=quiz 点开草稿后的 .mist-toolbar（Pen / Highlighter 可点，aria-pressed=true）',
  quizPad.html + '\n[aria-pressed]=' + quizPad.btnPressed);
await shot('quiz-scratch');
await ev(`(()=>{const p=document.getElementById('__domproof');if(p)p.remove()})()`);

/* ---------- 4. 320 公式参考：不许横向裁切，说明页不许齿轮压住顶栏 ---------- */
await viewport(320, 740);
await openExam('mock');
await waitFor(`document.documentElement.dataset.i18nReady === '1'`, 15000);
await waitFor(`!!(document.getElementById('btnStart') && !document.getElementById('btnStart').disabled)`, 15000);
await ev(`document.getElementById('btnStart') && document.getElementById('btnStart').click()`);
/* 线上点开始要先组卷再进 Directions；慢载时 15s 不够，且按钮未解禁会空点。
   先等按钮可用，再等 body.is-directions；仍未出现就让检查失败。 */
await waitFor(`document.body.classList.contains('is-directions')`, 30000);
await sleep(300);
const dirGear = await ev(`(()=>{const g=document.querySelector('button.td-acct-btn');return g?getComputedStyle(g).display:'missing'})()`);
check('ref-320', '模考 Directions 收掉设置浮钮（不压 Sec/M1 文本）', dirGear === 'none', dirGear);
await ev(`document.getElementById('btnDirContinue') && document.getElementById('btnDirContinue').click()`);
await sleep(900);
const refOpened = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^Reference$/.test((x.textContent||'').trim()));if(!b)return false;b.click();return true})()`);
await sleep(600);
const ref = await ev(`(()=>{const m=document.querySelector('.bb-modal'), body=document.querySelector('.bb-modal-body');
  if(!m||!body)return{opened:false};
  const mr=m.getBoundingClientRect(), br=body.getBoundingClientRect();
  const exprs=[...document.querySelectorAll('.bb-formula-expr')];
  return{opened:true, modalLeft:mr.left, modalRight:mr.right, viewport:innerWidth,
    bodyClient:body.clientWidth, bodyScroll:body.scrollWidth,
    badExpr:exprs.filter(e=>e.getBoundingClientRect().right>br.right+1).length, exprCount:exprs.length}})()`);
check('ref-320', '公式弹窗能打开', ref.opened, ref.opened ? 'open' : 'missing');
check('ref-320', '弹窗不超出 320 视口', ref.opened && ref.modalLeft >= 0 && ref.modalRight <= ref.viewport + 1, `${Math.round(ref.modalLeft||0)}..${Math.round(ref.modalRight||0)} / ${ref.viewport}`);
check('ref-320', '公式区没有横向裁切', ref.opened && ref.bodyScroll <= ref.bodyClient + 1 && ref.badExpr === 0, `scroll ${ref.bodyScroll||0}/${ref.bodyClient||0}, badExpr ${ref.badExpr||0}/${ref.exprCount||0}`);
await shot('ref-320');

/* ---------- 4b. 280 极窄公式参考：内容区更窄，公式与特殊三角形都不许横向滚动 ---------- */
await viewport(280, 700);
await sleep(500);
const ref280 = await ev(`(()=>{const m=document.querySelector('.bb-modal'), body=document.querySelector('.bb-modal-body');
  if(!m||!body)return{opened:false};
  const mr=m.getBoundingClientRect(), br=body.getBoundingClientRect();
  const exprs=[...document.querySelectorAll('.bb-formula-expr')];
  return{opened:true, modalLeft:mr.left, modalRight:mr.right, viewport:innerWidth,
    bodyClient:body.clientWidth, bodyScroll:body.scrollWidth,
    badExpr:exprs.filter(e=>e.getBoundingClientRect().right>br.right+1).length, exprCount:exprs.length}})()`);
check('ref-280', '公式弹窗能打开', ref280.opened, ref280.opened ? 'open' : 'missing');
check('ref-280', '弹窗不超出 280 视口', ref280.opened && ref280.modalLeft >= 0 && ref280.modalRight <= ref280.viewport + 1, `${Math.round(ref280.modalLeft||0)}..${Math.round(ref280.modalRight||0)} / ${ref280.viewport}`);
check('ref-280', '公式区没有横向裁切', ref280.opened && ref280.bodyScroll <= ref280.bodyClient + 1 && ref280.badExpr === 0, `scroll ${ref280.bodyScroll||0}/${ref280.bodyClient||0}, badExpr ${ref280.badExpr||0}/${ref280.exprCount||0}`);
await shot('ref-280');

/* ---------- 5. 280 极窄分屏：品牌让位后五项导航不被齿轮压住 ---------- */
await viewport(280, 700);
await goto(`${BASE}/drill.html?w=280`);
/* 冷加载时先等侧栏和设置齿轮真正挂载；否则抓到的只是「正在载入题库…」骨架屏。 */
await waitFor(`(()=>{const links=[...document.querySelectorAll('.rail-nav a')];
  const gear=document.querySelector('button.td-acct-btn');
  return links.length >= 5 && !!gear && gear.getBoundingClientRect().width > 0;})()`, 20000);
await sleep(250);
const nav280 = await ev(`(()=>{const links=[...document.querySelectorAll('.rail-nav a')];
  const last=links[links.length-1], gear=document.querySelector('button.td-acct-btn');
  const lr=last&&last.getBoundingClientRect(), gr=gear&&gear.getBoundingClientRect();
  return {count:links.length,lastRight:lr&&lr.right,gearLeft:gr&&gr.left,inner:innerWidth,
    brand:document.querySelector('.side-rail-head')?getComputedStyle(document.querySelector('.side-rail-head')).display:'missing'}})()`);
check('nav-280', '280 五项导航全部存在', nav280.count === 5, nav280.count);
check('nav-280', '最后一项不被设置齿轮覆盖', nav280.lastRight <= nav280.gearLeft + 1, `${Math.round(nav280.lastRight||0)} <= ${Math.round(nav280.gearLeft||0)}`);
check('nav-280', '最后一项仍在视口内', nav280.lastRight <= nav280.inner + 1, `${Math.round(nav280.lastRight||0)}/${nav280.inner}`);
await shot('nav-280');

/* ---------- 5b. 280 设置：六个页签必须完整可见，不能把「关于」裁成「关」 ---------- */
/* 齿轮可能刚挂载；点击一次后等 data-open=1，再给一次重试，避免把冷加载当布局回归。 */
for (let attempt = 0; attempt < 2; attempt++) {
  await ev(`(()=>{const b=document.querySelector('button.td-acct-btn');if(b)b.click()})()`);
  const opened = await waitFor(`(()=>{const l=document.querySelector('.td-acct-layer');
    const p=document.querySelector('.td-acct-panel'); const t=document.querySelector('.td-set-tabs');
    return !!(l && l.getAttribute('data-open') === '1' && p && p.getBoundingClientRect().width > 0
      && t && t.querySelectorAll('.td-set-tab').length === 6);})()`, 4000);
  if (opened) break;
  await sleep(300);
}
await sleep(250);
const set280 = await ev(`(()=>{const t=document.querySelector('.td-set-tabs'), p=document.querySelector('.td-acct-panel');
  if(!t||!p)return{open:false};
  const tr=t.getBoundingClientRect();
  const bs=[...t.querySelectorAll('.td-set-tab')];
  return {open:!p.hidden && getComputedStyle(p).display!=='none', count:bs.length,
    tabScroll:t.scrollWidth, tabClient:t.clientWidth,
    clipped:bs.filter(b=>{const r=b.getBoundingClientRect();
      return r.right>tr.right+1 || r.left<tr.left-1 || r.bottom>tr.bottom+1;}).map(b=>b.textContent),
    labels:bs.map(b=>b.textContent)}})()`);
check('settings-280', '设置面板能打开', set280.open, set280.open ? 'open' : 'missing');
check('settings-280', '六个设置页签完整存在', set280.count === 6 && set280.labels.includes('关于'), (set280.labels || []).join('/'));
check('settings-280', '页签没有被横向裁切', set280.open && set280.clipped.length === 0,
  'clipped=' + JSON.stringify(set280.clipped) + ' scroll=' + set280.tabScroll + '/' + set280.tabClient);
await shot('settings-280');

/* ---------- 6. 320 整页回流：任何页面都不许出现横向滚动条（WCAG 1.4.10） ---------- */
await viewport(320, 740);
const reflowPages = [
  ['index', `${BASE}/index.html`],
  ['drill', `${BASE}/drill.html?unit=1&sec=1.1&i=1`],
  ['exam', `${BASE}/exam.html?mode=quiz`],
  ['jiangyi', `${BASE}/jiangyi.html`],
  ['history', `${BASE}/history.html`],
  ['wrong', `${BASE}/wrong.html`],
  ['about', `${BASE}/about.html`],
  ['privacy', `${BASE}/privacy.html`],
];
const reflowBad = [];
for (const [name, url] of reflowPages) {
  await goto(url);
  await sleep(700);
  const rf = await ev(`(()=>{const d=document.documentElement;
    return {sw:d.scrollWidth, cw:d.clientWidth}})()`);
  const ok = rf.sw <= rf.cw + 1;
  if (!ok) reflowBad.push(`${name} ${rf.sw}/${rf.cw}`);
  check(`reflow-${name}`, '320 宽无横向溢出', ok, `${rf.sw}/${rf.cw}`);
}
await shot('reflow-320');

/* ---------- 7. 浮层 Esc 关闭后焦点回到触发按钮（WCAG 2.4.3 / 2.1.2） ----------
   焦点陷阱早就有，但没有守卫盯着「关完把焦点放回原处」：以前用鼠标关掉设置、
   键盘用户再按 Tab 会从 body 开头重走一遍整页。这里四个浮层逐个实测真鼠标点击
   → Esc → activeElement 必须还是那个触发按钮。 */
await viewport(1280, 900);
const centerOf = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;
  const r=e.getBoundingClientRect();if(!r.width||!r.height)return null;
  return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
async function realClick(sel) {
  const p = await centerOf(sel); if (!p) return false;
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  return true;
}
async function pressEsc() {
  const k = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
}
await goto(`${BASE}/drill.html?unit=1&sec=1.1&i=1`);
await sleep(1100);
for (const [name, trigger, openSel] of [
  ['reference', '#btnReference', '.bb-modal-layer:not([hidden])'],
  ['nav', '#btnQuestionNav', '#questionNav:not([hidden])'],
  ['scratch', '#btnScratch', 'body.scratch-on'],
  ['settings', 'button.td-acct-btn', '.td-acct-layer[data-open="1"]'],
]) {
  const clicked = await realClick(trigger);
  await sleep(650);
  const opened = clicked && await ev(`!!document.querySelector(${JSON.stringify(openSel)})`);
  await pressEsc();
  await sleep(450);
  const st = await ev(`(()=>{const a=document.activeElement;
    return {stillOpen:!!document.querySelector(${JSON.stringify(openSel)}),
      back: a === document.querySelector(${JSON.stringify(trigger)}),
      active: a ? (a.id || String(a.className || '').slice(0, 24) || a.tagName) : 'null'}})()`);
  check(`focus-${name}`, 'Esc 关掉浮层', !!opened && !st.stillOpen, opened ? (!st.stillOpen ? 'closed' : 'STILL OPEN') : 'trigger not clickable');
  check(`focus-${name}`, '关闭后焦点回到触发按钮', st.back, st.active);
}
await shot('focus-return');

/* ---------- 阶段切换：Check / Submit 两处决策点的标题必须接住焦点 ----------
   以前切到这两页，焦点留在 body，键盘 Tab 要穿过「跳到主要内容」和窄屏退出键
   才够得着「继续检查」。h1 带 tabindex="-1"，进页面就 focus（drill 的
   Check your work 一直是这么做的，exam 这边漏了）。 */
await viewport(1280, 900);
const stageFocus = () => ev(`(()=>{const e=document.activeElement;if(!e)return 'null';
  return e.tagName + ':' + (e.id || '') + ':' + (e.textContent || '').trim().slice(0, 8)})()`);
if (await openExam('mock') && await startMock()) {
  await ev(`document.getElementById('btnMore') && document.getElementById('btnMore').click()`);
  await waitFor(`!!(document.getElementById('btnReview') && document.getElementById('btnReview').getClientRects().length)`, 10000);
  await ev(`document.getElementById('btnReview') && document.getElementById('btnReview').click()`);
  await waitFor(`!!(document.getElementById('revTitle') && document.getElementById('revTitle').getClientRects().length)`, 15000);
  await sleep(250);
  let a = await stageFocus();
  check('stage', 'Check your work 标题接住焦点', /^H1:revTitle:/.test(a), a);
  await ev(`document.getElementById('btnGoSubmit') && document.getElementById('btnGoSubmit').click()`);
  await waitFor(`!!(document.getElementById('subTitle') && document.getElementById('subTitle').getClientRects().length)`, 15000);
  await sleep(250);
  a = await stageFocus();
  check('stage', 'Submit 确认层标题接住焦点', /^H1:subTitle:/.test(a), a);
  await ev(`document.getElementById('btnSubBack') && document.getElementById('btnSubBack').click()`);
  await sleep(500);
  await shot('stage-focus');
}

/* ---------- 隐藏计时：切换按钮要有状态语义，文案不许半路跳语言 ----------
   原来点「隐藏」后按钮直接变成英文 Show：中文界面的学生得猜这按钮在说什么，
   读屏也不知道现在是开还是关（没有 aria-pressed）。
   用练习层（中文界面）测——模考层本来就全英文，抓不到「中文界面对话框里蹦英文」。 */
try { await send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'local_storage,indexeddb' }); } catch (e) {}
await openExam('quiz');
await sleep(600);
await ev(`(()=>{const s=document.getElementById('btnStart');if(s&&!s.disabled){s.click();return 'start'}
  const c=document.getElementById('btnDirContinue');if(c){c.click();return 'dir'}return 'none'})()`);
await sleep(1500);
const timerState = () => ev(`(()=>{const b=document.getElementById('btnHideTimer');
  const g=document.querySelector('.exam-clock-group');
  return {prs:b&&b.getAttribute('aria-pressed'),txt:((b&&b.textContent)||'').trim(),
    off:document.body.classList.contains('clock-hidden'),groupVisible:!!(g&&!g.hidden),
    lang:document.documentElement.lang||''}})()`);
const t0 = await timerState();
check('timer', '练习层按钮初始态：中文「隐藏」且 aria-pressed=false', t0.txt === '隐藏' && t0.prs === 'false', JSON.stringify(t0));
await ev(`document.getElementById('btnHideTimer').click()`);
await sleep(400);
const offS = await timerState();
check('timer', '点隐藏后 aria-pressed=true 且真的藏起来', offS.prs === 'true' && offS.off, JSON.stringify(offS));
check('timer', '隐藏后文案是中文「显示」，不是英文 Show', offS.txt === '显示', offS.txt);
await ev(`document.getElementById('btnHideTimer').click()`);
await sleep(400);
const onS = await timerState();
check('timer', '再点恢复显示且 aria-pressed=false', onS.prs === 'false' && !onS.off, JSON.stringify(onS));
check('timer', '恢复后文案是中文「隐藏」', onS.txt === '隐藏', onS.txt);
await shot('timer-toggle');

/* ---------- 划掉 ✕：抽查要能划掉，官考必须仍然没有 ----------
   样式原来只写了 html body.exam-page:has(#stage-answer...)，抽查（?mode=quiz）也是
   exam-page，于是抽查答题态的 ✕ 一起被藏了（390 实测 display:none、0x0）：学生抽
   查时想用排除法找不到入口，只剩没人知道的 Shift+1..4。收窄到 .is-mock 后，这里钉两侧。 */
try { await send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'local_storage,indexeddb' }); } catch (e) {}
await openExam('quiz');
await startQuiz();
const crossState = () => ev(`(()=>{const t=document.querySelector('.crossout-toggle');
  const g=document.querySelector('#stage-answer');
  if(!t)return{missing:true};
  const r=t.getBoundingClientRect(),cs=getComputedStyle(t);
  return{disp:cs.display,w:Math.round(r.width),h:Math.round(r.height),answerOn:!!(g&&!g.hidden)}})()`);
const cq = (await crossState()) || { missing: true };
check('crossout', '抽查答题态能划掉（✕ 可见可点）', cq.answerOn && cq.disp !== 'none' && cq.w >= 20 && cq.h >= 20, JSON.stringify(cq));
await ev(`document.querySelector('.crossout-toggle').click()`);
await sleep(400);
const cq2 = (await ev(`(()=>{const c=document.querySelector('.drill-choice'),t=document.querySelector('.crossout-toggle');
  if(!c||!t)return{missing:true};
  return{crossed:c.classList.contains('is-crossed'),prs:t.getAttribute('aria-pressed')}})()`)) || { missing: true };
check('crossout', '点 ✕ 后带删除线且 aria-pressed=true', cq2.crossed === true && cq2.prs === 'true', JSON.stringify(cq2));
await ev(`document.querySelector('.crossout-toggle').click()`);
await sleep(300);
try { await send('Storage.clearDataForOrigin', { origin: new URL(BASE).origin, storageTypes: 'local_storage,indexeddb' }); } catch (e) {}
if (await openExam('mock') && await startMock()) {
  const cm = (await crossState()) || { missing: true };
  check('crossout', '官考答题态仍然没有 ✕（还原官方）', cm.disp === 'none', JSON.stringify(cm));
} else {
  check('crossout', '官考答题态仍然没有 ✕（还原官方）', false, 'mock 没进答题态');
}
await shot('crossout-quiz');

/* ---------- 汇总 ---------- */
let pass = 0;
for (const r of results) {
  console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.scenario.padEnd(9) + r.label.padEnd(34) + ' → ' + r.got);
  if (r.ok) pass++;
}
const bad = results.filter(r => !r.ok).length;
console.log(`\n共 ${results.length} 项，通过 ${pass}，失败 ${bad}；截图 ${OUT}`);
if (consoleErrs.length) console.log('控制台报错: ' + JSON.stringify(consoleErrs.slice(0, 5), null, 1));
process.exit(bad ? 1 : 0);
