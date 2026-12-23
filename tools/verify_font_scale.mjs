#!/usr/bin/env node
/* tools/verify_font_scale.mjs — 题目字号档位（tdsat_fontsize）与旧外观偏好清理验收
 *
 * 外观页字号已收敛为唯一一套 tdsat_fontsize（标准/大/特大，只放大题目内容，
 * 与做题页 Aa 按钮同一数据源），旧的 prefs.fontScale 整页 zoom 与 compact 已下线。
 * 此脚本在真实 Chromium 里量：
 *   1) 旧 prefs 里存了 fontScale:'large' / compact:true 时不再产生整页 zoom 或紧凑布局；
 *   2) 标准/大/特大下题干与选项按档位缩放，答题底栏仍在视口内、无横向溢出；
 *   3) offline/recover 自包含页在各档位下 body 背景铺满视口；
 *   4) 记录页长题干在截断时有可点击展开入口。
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
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  await goto(`${BASE}/404.html`);
  await ev(`(()=>{
    if (${JSON.stringify(legacyPrefs)}) localStorage.setItem('tdsat_prefs_v1', JSON.stringify({fontScale:'large',compact:true}));
    else localStorage.removeItem('tdsat_prefs_v1');
    if (${JSON.stringify(scale)} === 'std') localStorage.removeItem('tdsat_fontsize');
    else localStorage.setItem('tdsat_fontsize', ${JSON.stringify(scale)});
  })()`);
  await goto(`${BASE}/${page}`);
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
      stemZoom:stem?getComputedStyle(stem).zoom:null, choiceZoom:choice?getComputedStyle(choice).zoom:null,
      overflowX:root.scrollWidth>innerWidth+1}})()`);
}

await send('Page.enable'); await send('Runtime.enable');

/* 1) 旧 compact / fontScale 偏好必须失效：不整页 zoom、不挂紧凑属性 */
{
  const m = await measure('drill.html?sec=1.1&i=1', 'std', 390, 760, true);
  const tag = '旧偏好清理（fontScale:large + compact:true）';
  if (!m) bad(`${tag} 读不到布局`);
  else {
    if (m.scaleAttr === null && m.compactAttr === null && (m.bodyZoom === '1' || m.bodyZoom === 'normal')) ok(`${tag} 已忽略旧属性`);
    else bad(`${tag} 旧偏好仍在生效 ${JSON.stringify({ scaleAttr: m.scaleAttr, compactAttr: m.compactAttr, bodyZoom: m.bodyZoom })}`);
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

ws.close();
if (failures.length) { console.error(`FAIL（${failures.length}）`); process.exit(1); }
console.log('PASS：题目字号缩放、旧外观偏好清理与题干可读性');
process.exit(0);
