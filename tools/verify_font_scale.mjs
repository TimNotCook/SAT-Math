#!/usr/bin/env node
/* tools/verify_font_scale.mjs — 题目字号档位（tdsat_fontsize）与旧外观偏好清理验收
 *
 * 外观页字号已收敛为唯一一套 tdsat_fontsize（标准/大/特大，只放大题目内容，
 * 与做题页 Aa 按钮同一数据源），旧的 prefs.fontScale 整页 zoom 与 compact 已下线。
 * 此脚本在真实 Chromium 里量：
 *   1) 旧 prefs 里存了 fontScale:'large' / compact:true 时不再产生整页 zoom 或紧凑布局；
 *   2) 标准/大/特大下题干与选项按档位缩放，答题底栏仍在视口内、无横向溢出；
 *   3) offline/recover 自包含页在各档位下 body 背景铺满视口；
 *   4) 记录页长题干在截断时有可点击展开入口；
 *   5) 草稿板落笔必须压在光标下：根节点 zoom（浏览器缩放口径）与「刚滚完就写」
 *      （滚动跟随残留 translateY）两条最容易错的口径，墨迹包围盒都不许离开光标。
 * 用法：node tools/verify_font_scale.mjs [--base URL]
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { startStaticServer } from './lib/serve.mjs';
import { CHROME, tempProfile } from './lib/chrome.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
let BASE = flag('--base') || process.env.BASE || '';
let server = null;
if (!BASE) { server = await startStaticServer(ROOT, { mark: '.verify_font_scale-marker' }); BASE = server.base; }
BASE = BASE.replace(/\/+$/, '');
setTimeout(() => { console.error('[timeout] font-scale 验收超过 90s'); process.exit(2); }, 90000).unref();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failures.push(m); console.log('  ✗ ' + m); };
const CDP = 9720 + Math.floor(Math.random() * 80);
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${tempProfile('vfs-')}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { proc.kill('SIGKILL'); } catch (e) {} if (server) { try { server.stop(); } catch (e) {} } };
process.on('exit', cleanup);
for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch (e) {} await sleep(200); }
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let mid = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.error ? { error: m.error } : (m.result || {})); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++mid; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({}); } }, 25000); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
const goto = async url => { await send('Page.navigate', { url }); for (let i = 0; i < 100; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; } };

async function measure(page, scale, w, h, legacyPrefs) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await goto(`${BASE}/404.html`);
  await ev(`(()=>{
    if (${JSON.stringify(legacyPrefs)}) localStorage.setItem('tdsat_prefs_v1', JSON.stringify({fontScale:'large',compact:true}));
    else localStorage.removeItem('tdsat_prefs_v1');
    if (${JSON.stringify(scale)} === 'std') localStorage.removeItem('tdsat_fontsize');
    else localStorage.setItem('tdsat_fontsize', ${JSON.stringify(scale)});
  })()`);
  /* 首屏内联脚本可能在 cloud-account 清属性之前就把 data-font-scale 写上，
     整页先被放大 12%、等脚本跑完再缩回去。所以这里不只量「落定后」，还把
     导航后头 600ms 内出现过的属性/zoom 记下来（earlyAttr / earlyZoom）。 */
  await send('Page.navigate', { url: `${BASE}/${page}` });
  let earlyAttr = null, earlyZoom = null;
  for (let i = 0; i < 12; i++) {
    const snap = await ev(`(()=>{const r=document.documentElement,b=document.body;return {a:r&&r.getAttribute('data-font-scale'),z:b?getComputedStyle(b).zoom:null}})()`);
    if (snap && snap.a && !earlyAttr) earlyAttr = snap.a;
    if (snap && snap.z && earlyZoom == null) earlyZoom = snap.z;
    await sleep(50);
  }
  for (let i = 0; i < 150; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  for (let i = 0; i < 40; i++) {
    if (await ev(`(()=>{const f=document.querySelector('.drill-footer')||document.querySelector('.aux-legal');const s=document.querySelector('#qStem');return !!f&&f.getBoundingClientRect().height>0&&(!s||s.textContent.trim().length>0)})()`)) break;
    await sleep(100);
  }
  await sleep(350);
  return ev(`(()=>{const b=document.body;const f=document.querySelector('.drill-footer')||document.querySelector('.aux-legal');const r=f&&f.getBoundingClientRect();
    const stem=document.querySelector('#qStem'), choice=document.querySelector('.drill-choice-text');
    const root=document.documentElement;
    return {innerH:innerHeight, bodyH:Math.round(b.getBoundingClientRect().height), bodyZoom:getComputedStyle(b).zoom,
      footerTop:r?Math.round(r.top):null, footerBottom:r?Math.round(r.bottom):null,
      fsAttr:root.getAttribute('data-fontsize'), scaleAttr:root.getAttribute('data-font-scale'), compactAttr:root.getAttribute('data-compact'),
      earlyAttr:${JSON.stringify(earlyAttr)}, earlyZoom:${JSON.stringify(earlyZoom)},
      stemZoom:stem?getComputedStyle(stem).zoom:null, choiceZoom:choice?getComputedStyle(choice).zoom:null,
      overflowX:root.scrollWidth>innerWidth+1}})()`);
}

await send('Page.enable'); await send('Runtime.enable');

/* 1) 旧 compact / fontScale 偏好必须失效：不整页 zoom、不挂紧凑属性
   2026-12-23：桌面档也要量。老用户 localStorage 里带 fontScale:'large' 时，
   首屏内联脚本曾把 html[data-font-scale=large] 写上，body zoom 1.12 把
   官方对齐的 1040 列宽、19px 题干整体放大一圈；只测 390 会漏掉桌面这一档。 */
for (const [w, h] of [[390, 760], [1440, 900]]) {
  const m = await measure('drill.html?sec=1.1&i=1', 'std', w, h, true);
  const tag = `${w}×${h} 旧偏好清理（fontScale:large + compact:true）`;
  if (!m) bad(`${tag} 读不到布局`);
  else {
    if (m.scaleAttr === null && m.compactAttr === null && (m.bodyZoom === '1' || m.bodyZoom === 'normal')) ok(`${tag} 已忽略旧属性`);
    else bad(`${tag} 旧偏好仍在生效 ${JSON.stringify({ scaleAttr: m.scaleAttr, compactAttr: m.compactAttr, bodyZoom: m.bodyZoom })}`);
    if (m.earlyAttr === null && (m.earlyZoom === '1' || m.earlyZoom === 'normal'))
      ok(`${tag} 首屏没有被短暂放大（earlyZoom=${m.earlyZoom}）`);
    else bad(`${tag} 首屏被旧偏好放大过：earlyAttr=${m.earlyAttr} earlyZoom=${m.earlyZoom}`);
    if (m.footerBottom != null && m.footerBottom <= m.innerH + 2 && m.footerTop > 0) ok(`${tag} 底栏仍在视口内 bottom=${m.footerBottom}/${m.innerH}`);
    else bad(`${tag} 底栏被顶出视口 ${m.footerTop}..${m.footerBottom}（视口 ${m.innerH}）`);
    if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);
  }
}

/* 2) 三档题目字号：题干/选项缩放、底栏留在视口内、无横向溢出 */
for (const [w, h] of [[390, 760], [320, 568]]) {
  const FS_EXPECT = { std: 1, lg: 1.1, xl: 1.25, xxl: 1.5, xxxl: 1.85 };
  for (const scale of ['std', 'lg', 'xl', 'xxl', 'xxxl']) {
    const expected = FS_EXPECT[scale];
    const m = await measure('drill.html?sec=1.1&i=1', scale, w, h, false);
    const tag = `${w}×${h} 题目字号 ${scale}`;
    if (!m) { bad(`${tag} 读不到布局`); continue; }
    if (m.scaleAttr === null) ok(`${tag} 未叠加整页缩放`); else bad(`${tag} 出现 data-font-scale=${m.scaleAttr}`);
    const sz = Number(m.stemZoom);
    if (m.stemZoom != null && Math.abs(sz - expected) < 0.02) ok(`${tag} 题干缩放 ${m.stemZoom}`); else bad(`${tag} 题干缩放异常 ${m.stemZoom}`);
    if (m.footerBottom != null && m.footerBottom <= m.innerH + 2 && m.footerTop > 0) ok(`${tag} 底栏在视口内 bottom=${m.footerBottom}/${m.innerH}`);
    else bad(`${tag} 底栏被顶出视口 ${m.footerTop}..${m.footerBottom}（视口 ${m.innerH}）`);
    if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);
  }
}

/* 3) 两个自包含短页：普通/大/特大下 body 背景都铺满视口 */
for (const page of ['offline.html', 'recover.html']) {
  for (const scale of ['std', 'lg', 'xl']) {
    const tag = `${page} ${scale} 字号`;
    const m = await measure(page, scale, 390, 760, false);
    if (!m) { bad(`${tag} 读不到布局`); continue; }
    if (m.bodyH >= m.innerH - 1) ok(`${tag} body 贴底 ${m.bodyH}/${m.innerH}`); else bad(`${tag} body 悬空 ${m.bodyH}/${m.innerH}`);
    if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);
  }
}

/* 4) 记录页：长题干被裁时必须有可点击展开入口（并锁住 clamp / hover 截断回流） */
{
  const w = 1440, h = 900;
  const tag = `${w}×${h} 记录页`;
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await goto(`${BASE}/404.html`);
  await ev(`localStorage.setItem('tdsat_fontsize', 'xl'); localStorage.removeItem('tdsat_prefs_v1')`);
  const stem = '矩形花园的长是宽的三倍，周长是九十六米。如果把宽增加四米、长减少两米，新花园的面积是多少平方米，与原面积相差多少？请写出完整推理过程和每一步的计算依据。'.repeat(3).slice(0, 180);
  const rec = JSON.stringify([{
    mode: 'quiz', date: Date.now(), unit: 1, owner: 'guest', total: 1,
    detail: [{ id: 'NOPE-1', unit: 1, topic: stem, given: 'B', correct: false }]
  }]);
  await ev(`localStorage.setItem('tdsat_exam_suite_results_v1', ${JSON.stringify(rec)})`);
  await goto(`${BASE}/history.html`);
  await sleep(1200);

  const m = await ev(`(()=>{
    const el = document.querySelector('.hist-wrong-stem');
    const btn = document.querySelector('.hist-stem-expand');
    return {
      scaleAttr: document.documentElement.getAttribute('data-font-scale'),
      missing: !el,
      btn: !!btn,
      btnTag: btn ? btn.tagName : '',
      btnRole: btn ? btn.getAttribute('role') : '',
      btnTab: btn ? btn.getAttribute('tabindex') : '',
      expanded: btn ? btn.getAttribute('aria-expanded') : null,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1
    };
  })()`);
  if (!m || m.missing) bad(`${tag} 没有渲染带长题干的记录`);
  else {
    if (m.scaleAttr === null) ok(`${tag} 没有旧全站缩放属性`); else bad(`${tag} 仍有 data-font-scale=${m.scaleAttr}`);
    if (m.btn) ok(`${tag} 被裁题干有展开按钮`); else bad(`${tag} 被裁题干没有展开按钮`);
    if (m.btnTag === 'SPAN' && m.btnRole === 'button' && m.btnTab === '0') {
      ok(`${tag} 题干展开是 span + role=button（WebKit clamp 兼容）`);
    } else {
      bad(`${tag} 题干展开必须用 span[role=button]（当前 ${m.btnTag || '无'}）`);
    }
    if (m.expanded != null) ok(`${tag} 展开状态有 aria-expanded=${m.expanded}`);
    else bad(`${tag} 展开按钮缺少 aria-expanded`);
    if (!m.overflowX) ok(`${tag} 无横向溢出`); else bad(`${tag} 横向溢出`);

    if (m.btn) {
      const c = await ev(`(async()=>{
        const b = document.querySelector('.hist-stem-expand');
        if (!b) return null;
        const before = b.getAttribute('aria-expanded');
        b.click();
        await new Promise(r => setTimeout(r, 120));
        return { before, after: b.getAttribute('aria-expanded') };
      })()`);
      if (c && c.after !== c.before) ok(`${tag} 展开按钮可切换（${c.before} → ${c.after}）`);
      else bad(`${tag} 展开按钮没有切换 aria-expanded`);
    }
  }

  const c = await ev(`(()=>{
    const rules = [];
    const walk = list => { for (const r of list) { if (r.cssRules) walk(r.cssRules); else if (r.selectorText) rules.push(r); } };
    for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch (e) {} }
    const bad = [];
    for (const r of rules) {
      const sel = r.selectorText || '';
      if (!/\\.drill-result-(stem|row)/.test(sel)) continue;
      const clamp = r.style.getPropertyValue('-webkit-line-clamp') || r.style.webkitLineClamp;
      if (clamp && clamp !== 'none') bad.push(sel + ' { -webkit-line-clamp:' + clamp + ' }');
      if (/\\.drill-result-stem/.test(sel) && (r.style.overflow === 'hidden' || r.style.overflowY === 'hidden' || r.style.display === '-webkit-box')) {
        bad.push(sel + ' { ' + r.style.cssText.slice(0, 80) + ' }');
      }
    }
    const el = document.createElement('div');
    el.className = 'drill-result-stem';
    el.textContent = '长题干回归样本';
    document.body.appendChild(el);
    const cs = getComputedStyle(el);
    const out = { display: cs.display, clamp: cs.getPropertyValue('-webkit-line-clamp'), overflow: cs.overflow, bad };
    el.remove();
    return out;
  })()`);
  const cl = '成绩复盘题干';
  if (c && c.clamp && c.clamp !== 'none') bad(`${cl} 仍被 -webkit-line-clamp:${c.clamp}`);
  else ok(`${cl} 未使用 -webkit-line-clamp`);
  if (c && c.display !== '-webkit-box') ok(`${cl} 不是 -webkit-box 截断容器`); else bad(`${cl} 仍用 display:-webkit-box 截断`);
  if (c && (c.overflow === 'visible' || c.overflow === 'auto' || c.overflow === 'clip')) ok(`${cl} 未被 overflow:hidden 裁字`);
  else bad(`${cl} overflow=${c && c.overflow}`);
  if (c && !c.bad.length) ok(`${cl} 样式表里没有行数 clamp / hover 展开依赖`);
  else bad(`${cl} 样式表仍有截断规则：${(c && c.bad || []).join('；')}`);
  await ev(`localStorage.removeItem('tdsat_exam_suite_results_v1'); localStorage.removeItem('tdsat_fontsize')`);
}


/* 5) 草稿板落笔必须压在光标下 —— 字号/浏览器缩放（根节点 zoom 会把固定画布的绘制框
   放大、clientX/Y 不动）和「刚滚完就写」（滚动跟随残留 translateY）两条口径最容易错。
   这里量的是墨迹包围盒还原到屏幕后的位置，静态断言证明不了像素。
   2026-12-23：字号放大一路已按画布 getBoundingClientRect 归一化修掉；
   残留平移一路改成「起笔前先落定」（settleScroll），否则新墨会画在平移过的画布上。 */
{
  const TOL = 2;
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse'
  });
  const setScroll = async y => ev(`(()=>{
    try{ document.documentElement.style.scrollBehavior='auto'; }catch(e){}
    try{ window.scrollTo({top:${y},left:0,behavior:'instant'}); }catch(e){ window.scrollTo(0,${y}); }
    const de=document.scrollingElement||document.documentElement; de.scrollTop=${y};
    const m=document.querySelector('.drill-main'); if(m) m.scrollTop=${y};
    return 1;})()`);
  /* 草稿层打开时页面会被锁滚（body.scratch-on），所以「先滚到位」必须先把草稿板关掉 */
  const closePad = async () => { await ev(`try{window.ScratchPad&&window.ScratchPad.close()}catch(e){};1`); await sleep(150); };
  /* 题目短的时候整页不到一屏、滚不动，那样「钉住 / 残留平移」两条用例会变成假绿。
     页脚后面补一段空白撑出可滚高度（草稿画布是 fixed 全屏层，加高正文不影响坐标口径）。 */
  const ensureScrollable = async () => ev(`(()=>{
    const de=document.scrollingElement||document.documentElement;
    if (de.scrollHeight-de.clientHeight > 400) return 1;
    const pad=document.createElement('div');
    pad.id='__scroll_pad'; pad.style.height='1200px';
    document.body.appendChild(pad);
    return 2;})()`);
  /* 滚动没真动起来时后面的「钉住 / 残留平移」全是假绿，所以滚完回读一次 */
  const scrollNow = async () => ev(`(()=>{
    const de=document.scrollingElement||document.documentElement;
    const m=document.querySelector('.drill-main');
    return {de:Math.round(de.scrollTop||window.scrollY||0), deMax:de.scrollHeight-de.clientHeight,
      drill:m?Math.round(m.scrollTop):null, drillMax:m?m.scrollHeight-m.clientHeight:null};})()`);
  /* 草稿纸是懒加载：首点只注入 scratch-pad.js，接管要下一拍，所以按「点→等 isOpen」重试 */
  const openPad = async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await ev(`(()=>{const b=document.getElementById('btnScratch'); if(b) b.click(); return 1;})()`);
      for (let i = 0; i < 40; i++) {
        if (await ev(`!!(window.ScratchPad&&window.ScratchPad.isOpen()&&document.querySelector('.mist-canvas'))`)) return true;
        await sleep(100);
      }
      await sleep(200);
    }
    return false;
  };
  /* 归一化坐标 × 画布绘制框只是「存储位置」；重绘时还会按 (落笔滚动 − 基准滚动) 平移，
     画布上若还挂着滚动跟随的 translateY，整张画布连同墨都被挪了，这两段都要算进来。 */
  const READ_INK = `(()=>{
    const c=document.querySelector('.mist-canvas'); if(!c) return {missing:true};
    const r=c.getBoundingClientRect();
    const d=window.ScratchPad._dbg(); const st=d&&d.lastStroke;
    if(!st||!st.pts||!st.pts.length) return {noStroke:true};
    let minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
    st.pts.forEach(p=>{ if(p[0]<minX)minX=p[0]; if(p[0]>maxX)maxX=p[0]; if(p[1]<minY)minY=p[1]; if(p[1]>maxY)maxY=p[1]; });
    const base=d.baseScroll||0, sy=(typeof st.sy==='number')?st.sy:base;
    const m2=/(?:^|\\s)translateY\\((-?[\\d.]+)px\\)/.exec(c.style.transform||'');
    const ty=m2?parseFloat(m2[1]):0;
    const X=v=>+(r.left+v*r.width).toFixed(1), Y=v=>+(r.top+v*r.height+(sy-base)+ty).toFixed(1);
    return {rect:{w:+r.width.toFixed(1),h:+r.height.toFixed(1)}, tf:c.style.transform||'',
      ink:{x1:X(minX),x2:X(maxX),y1:Y(minY),y2:Y(maxY)}};
  })()`;
  const judge = (tag, m, extra) => {
    if (!m || m.missing || m.noStroke) { bad(`${tag} 读不到笔迹`); return; }
    const dx = Math.max(Math.abs(m.ink.x1 - 500), Math.abs(m.ink.x2 - 700));
    const dy = Math.max(Math.abs(m.ink.y1 - 300), Math.abs(m.ink.y2 - 300));
    (dx <= TOL && dy <= TOL)
      ? ok(`${tag} 墨迹压在光标线上（dx=${dx.toFixed(1)} dy=${dy.toFixed(1)} ≤${TOL}px${extra || ''}）`)
      : bad(`${tag} 墨迹离开光标（dx=${dx.toFixed(1)} dy=${dy.toFixed(1)}${extra || ''}）`);
  };

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  /* 前面的用例把 prefs.fontScale 设成 small/large（根节点 zoom .92/1.12），
     不清掉的话「标准档」量到的其实是 1.12 下的绘制框，滚动也跟着变形。 */
  await goto(`${BASE}/404.html`);
  await ev(`try{localStorage.removeItem('tdsat_fontsize');localStorage.removeItem('tdsat_prefs_v1')}catch(e){};1`);
  await ev(`try{document.documentElement.removeAttribute('data-font-scale');document.documentElement.style.zoom=''}catch(e){};1`);
  await goto(`${BASE}/drill.html`);
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (await ev(`!!document.getElementById('btnScratch')`)) { ready = true; break; }
    await sleep(200);
  }
  if (!ready) bad('草稿板落笔对齐：做题页没起来（没有草稿按钮）');
  else {
    for (const [tag, zoom] of [['1280×800 标准档', 0], ['1280×800 根节点 zoom 1.2', 1.2]]) {
      await ev(`try{window.ScratchPad&&window.ScratchPad.close()}catch(e){};1`);
      await ev(`try{document.documentElement.style.zoom=${zoom ? `'${zoom}'` : "''"}}catch(e){};1`);
      await setScroll(0);
      await sleep(200);
      if (!await openPad()) { bad(`${tag} 草稿板没打开`); continue; }
      await mouse('mousePressed', 500, 300);
      for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', 500 + 200 * i / 12, 300); await sleep(12); }
      await mouse('mouseReleased', 700, 300);
      await sleep(80);
      const m = await ev(READ_INK);
      judge(`${tag}：`, m, m && m.rect ? `；画布绘制框 ${m.rect.w}×${m.rect.h}` : '');
    }
    /* 滚动后再落笔：墨仍得压在光标线，且再滚一段后笔迹要钉在页面原处 */
    await closePad();
    await ev(`try{document.documentElement.style.zoom=''}catch(e){};1`);
    if (await ensureScrollable() === 2) console.log('    [提示] 做题页不足一屏，已补 1200px 空白撑出可滚高度');
    await setScroll(300);
    await sleep(300);
    if (!await openPad()) bad('滚动后落笔：草稿板没打开');
    else {
      await mouse('mousePressed', 500, 300);
      for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', 500 + 200 * i / 12, 300); await sleep(12); }
      await mouse('mouseReleased', 700, 300);
      await sleep(80);
      const m0 = await ev(READ_INK);
      judge('滚动 300 后落笔：', m0);
      const s0 = await scrollNow();
      if (s0.de !== 300 && s0.drill !== 300) bad(`滚动没落到 300（文档 ${s0.de}/${s0.deMax}，内容区 ${s0.drill}/${s0.drillMax}），后两条用例会失去意义`);
      if (m0 && m0.ink) {
        /* 草稿板开着时页面被锁滚（body.scratch-on），只能用产品自己的通道：
           滚轮事件被画布转发给真正的滚动容器。滚两下共 220px。 */
        const y0 = m0.ink.y1;
        const sBefore = await scrollNow();
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 110, button: 'none', buttons: 0, clickCount: 0 });
        await sleep(60);
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 110, button: 'none', buttons: 0, clickCount: 0 });
        await sleep(320);   // 停手 180ms 后按新基准重画
        const sAfter = await scrollNow();
        const movedBy = (sAfter.de - sBefore.de) || (sAfter.drill - sBefore.drill);
        const m1 = await ev(READ_INK);
        const drift = Math.abs(m1.ink.y1 - (y0 - movedBy));
        if (!movedBy) bad(`滚动补偿：草稿板开着时滚轮没让页面动（${JSON.stringify(sAfter)}）`);
        else if (drift <= TOL) ok(`滚动补偿仍成立：滚 ${movedBy}px 后笔迹钉在页面原处（偏差 ${drift.toFixed(1)}px）`);
        else bad(`滚动补偿失效：滚 ${movedBy}px 后笔迹没钉住（偏 ${drift.toFixed(1)}px）`);
      }
    }
    /* 刚滚完就写：手形拖动留下真实 translateY，紧接着在同一拍里落笔 */
    await ev(`try{window.ScratchPad&&window.ScratchPad.close()}catch(e){};1`);
    await setScroll(0);
    await sleep(200);
    if (!await openPad()) bad('刚滚完就写：草稿板没打开');
    else {
      await ev(`document.querySelector('.mist-toolbar [data-hand]').click();1`);
      await sleep(80);
      await mouse('mousePressed', 640, 620);
      for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', 640, 620 - i * 22); await sleep(16); }
      await mouse('mouseReleased', 640, 444);
      const res = await ev(`(()=>{
        const c=document.querySelector('.mist-canvas');
        const panTf=c.style.transform||'';
        const pe=(t,x,y)=>c.dispatchEvent(new PointerEvent(t,{pointerId:91,pointerType:'mouse',clientX:x,clientY:y,bubbles:true,cancelable:true,button:0,buttons:1}));
        document.querySelector('.mist-toolbar [data-hand]').click();
        const before=c.style.transform||'';
        pe('pointerdown',500,300);
        const after=c.style.transform||'';
        for(let i=1;i<=12;i++) pe('pointermove',500+200*i/12,300);
        pe('pointerup',700,300);
        return {panTf, before, after};
      })()`);
      await sleep(120);
      const m = await ev(READ_INK);
      if (!res.before) bad('刚滚完就写：没造出残留平移（拖动没留下 translateY），这条用例失去意义');
      else if (res.after) bad(`刚滚完就写：起笔时残留平移没收掉（transform='${res.after}'）`);
      judge('刚滚完就写（残留 translateY）：', m, res.before ? `；起笔前 '${res.before}' → 起笔后 '${res.after}'` : '');
    }
    /* 收尾：把页面缩放还原，别影响后面的用例/截图 */
    await ev(`try{document.documentElement.style.zoom=''}catch(e){};1`);
    await ev(`try{window.ScratchPad&&window.ScratchPad.close()}catch(e){};1`);
  }
}

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：题目字号缩放、旧外观偏好清理与题干可读性');
process.exit(0);
