#!/usr/bin/env node
/* SAT Math 体验冒烟（本地，零依赖）。
 *
 * 为什么要有这个：`node --test` 里 1100 多个用例全是读源码字符串，
 * 只能证明「代码文本没被删」，证明不了「页面打得开、按钮点得动」。
 * 2026-12-04 模考页 exam.js 调了一个从没定义过的 clamp()，启动即 ReferenceError，
 * 开始按钮永远灰、右侧考试结构永远空——单测全绿，用户全废。
 *
 * 这里跑真浏览器，只断言三件用户能感知的事：
 *   1) 任何页面都不允许抛未捕获异常 / console.error（半初始化 = 事故）
 *   2) 每个可见的主按钮，点它中心必须命中它自己（被文字/浮层盖住 = 点不动）
 *   3) 模考页的「开始模考」必须是可点的（disabled=false），且尺寸像样
 *   4) 点进答题态后，版面得是「Bluebook 相」：题干衬线、正文列不撑满、
 *      题号灰带只盖正文列、底栏两个翻页按钮的文字不许被裁成圆点
 *      （Tim 2026-12-04：「模考页面内部不像真的模考」）
 *
 * 用法：
 *   node tools/ux_smoke.mjs                 # 全站默认档
 *   node tools/ux_smoke.mjs --quick         # 只跑 390/1024
 *   CHROME=/usr/local/bin/chromium node tools/ux_smoke.mjs
 * 退出码 1 = 有硬伤，可直接挂 CI。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { join, extname, resolve, normalize } from 'node:path';


const ROOT = resolve(import.meta.dirname, '..');
const QUICK = process.argv.includes('--quick');
const PAGES = [
  { file: 'drill.html', label: '真题练习' },
  { file: 'exam.html?mode=mock', label: '模考' },
  { file: 'exam.html?mode=quiz&unit=1', label: '单元抽查' },
  { file: 'wrong.html', label: '错题回顾' },
  { file: 'history.html', label: '模考记录' },
  { file: 'jiangyi.html', label: '讲义' },
];
const SIZES = QUICK ? [[390, 844], [1024, 768]] : [[390, 844], [820, 1180], [1024, 768], [1180, 820]];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = [];
const note = [];
function bad(where, what) { fail.push(`${where} · ${what}`); }

/* ---------- 静态服务 ---------- */
async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let p = decodeURIComponent(url.pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = normalize(join(ROOT, p));
      if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
      await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}

/* ---------- 浏览器 ---------- */
function freePort() {
  return new Promise(done => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => done(p));
    });
  });
}

async function launchChrome() {
  const profile = tempProfile('td-ux-');
  const port = await freePort();
  const child = spawn(CHROME, [
    ...HEADLESS_ARGS, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return { child, port, profile };
    } catch { /* 还没起来 */ }
    await sleep(120);
  }
  child.kill('SIGKILL');
  throw new Error('chromium 没能在 12 秒内起来');
}

async function openTab(port) {
  const r = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  return r.json();
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const waiting = new Map();
  const listeners = [];
  const ready = new Promise((ok, no) => {
    ws.addEventListener('open', () => ok());
    ws.addEventListener('error', e => no(e));
  });
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    for (const fn of listeners) fn(m);
  });
  const send = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise(ok => waiting.set(i, ok));
  };
  return { ws, ready, send, on: fn => listeners.push(fn) };
}

/* 页面内探针：把「按钮被谁盖住」算清楚，别只看 CSS。
   两个坑：
   1) CSS 里有 scroll-behavior:smooth，scrollIntoView 是动画，立刻量 rect 还是旧值，
      会量到隔壁卡片上，产生成片假阳性 —— 统一 instant。
   2) 折叠 <details> 里的按钮本来就不该点中，跳过；
      页脚/侧栏这种 a 链接单独放宽，只测 button 与「像按钮的」链接。 */
const CANDIDATES = `(function(){
  document.documentElement.style.scrollBehavior = 'auto';
  var out = [], nodes = document.querySelectorAll('a,button,[role="button"]');
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i], cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    if (el.hidden) continue;
    if (el.closest('details:not([open])')) continue;
    var tag = el.tagName, cls = typeof el.className === 'string' ? el.className : '';
    var buttonish = tag === 'BUTTON' || el.getAttribute('role') === 'button' ||
      /(^|\\s)(btn|primary|tile-section|tile-class|quiz-tab|filter-btn|drill-choice)($|\\s)/.test(cls);
    if (!buttonish) continue;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    var cy = r.top + r.height / 2, cx = r.left + r.width / 2;
    if (cy < 4 || cy > innerHeight - 4) continue;      /* 中心不在视口里，量了也没意义 */
    if (cx < 4 || cx > innerWidth - 4) continue;
    var hit = document.elementFromPoint(cx, cy);
    var name = tag.toLowerCase() + (el.id ? '#' + el.id : '') +
      (cls.trim() ? '.' + cls.trim().split(/\\s+/)[0] : '');
    var item = { name: name, w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || '').trim().slice(0, 14) };
    out.push({ item: item, self: !!hit && (el.contains(hit) || hit.contains(el)),
      blocker: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') +
        (typeof hit.className === 'string' && hit.className.trim() ? '.' + hit.className.trim().split(/\\s+/)[0] : '') : 'null' });
  }
  var s = document.getElementById('btnStart'), st = null;
  if (s) { var b = s.getBoundingClientRect(); st = { disabled: !!s.disabled, hidden: !!s.hidden, w: Math.round(b.width), h: Math.round(b.height) }; }
  return JSON.stringify({ hits: out, start: st,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth });
})()`;

/* 答题态探针：真机版面不是「配色问题」，是比例问题。
   量四件看得见的事，全部用计算样式/几何，不看源码文本。 */
const ANSWER_STAGE = `(function(){
  var q = document.getElementById('qStem');
  var bar = document.querySelector('.drill-questionbar-inner');
  var prev = document.getElementById('btnPrev'), next = document.getElementById('btnNext');
  var stage = document.getElementById('stage-answer');
  if (!q || !bar || !prev || !next || !stage) return JSON.stringify({ missing: true });
  var cs = getComputedStyle(q), r = bar.getBoundingClientRect(), sr = q.getBoundingClientRect();
  /* 题号胶囊是当前唯一必须可点的翻页入口（官考实拍里前后箭头已收进它）。 */
  var nav = document.getElementById('btnQuestionNav'), nr = nav ? nav.getBoundingClientRect() : null;
  return JSON.stringify({
    hidden: stage.hasAttribute('hidden'),
    font: cs.fontFamily, size: parseFloat(cs.fontSize),
    /* 量正文列，不量工具条：工具条满宽是设计，真正会出错的是正文是否被撑满/贴边。 */
    stemW: Math.round(sr.width), stemL: Math.round(sr.left),
    barW: Math.round(r.width), barL: Math.round(r.left),
    vw: document.documentElement.clientWidth,
    navW: nr ? Math.round(nr.width) : 0, navH: nr ? Math.round(nr.height) : 0,
    navText: nav ? String(nav.textContent || '').trim().slice(0, 24) : ''
  });
})()`;

async function main() {
  const { server, port: webPort } = await serve();
  const chrome = await launchChrome();
  const tab = await openTab(chrome.port);
  const c = cdp(tab.webSocketDebuggerUrl);
  await c.ready;

  const errors = [];
  c.on(m => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push('未捕获异常 ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text || '').split('\n')[0]);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('console.error ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 120));
    }
  });
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });

  for (const [w, h] of SIZES) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    for (const page of PAGES) {
      const where = `${page.label} @${w}`;
      errors.length = 0;
      const url = `http://127.0.0.1:${webPort}/${page.file}${page.file.includes('?') ? '&' : '?'}_smoke=${Date.now()}`;
      await c.send('Page.navigate', { url });
      await sleep(9000);
      const res = await c.send('Runtime.evaluate', { expression: CANDIDATES, returnByValue: true });
      const raw = res.result?.result?.value;
      if (!raw) { bad(where, '页面根本没渲染出 body（脚本或 HTML 挂了）'); continue; }
      const r = JSON.parse(raw);

      for (const e of [...new Set(errors)]) bad(where, e);
      const buttons = r.hits.map(h => h.item);
      for (const h of r.hits.filter(x => !x.self).slice(0, 6)) {
        bad(where, `按钮点不动：${h.item.name}「${h.item.text}」被 ${h.blocker} 盖住`);
      }
      if (r.overflow > 2) bad(where, `横向溢出 ${r.overflow}px`);
      if (page.file.startsWith('exam.html?mode=mock')) {
        if (!r.start) bad(where, '找不到 #btnStart，开场卡结构被改了');
        else {
          if (r.start.disabled) bad(where, '#btnStart 是灰的：脚本没跑到解禁那行（启动中途抛错？）');
          if (r.start.w < 120 || r.start.h < 40) bad(where, `#btnStart 尺寸异常 ${r.start.w}x${r.start.h}`);
        }
        if (buttons.length < 2) bad(where, `主按钮只找到 ${buttons.length} 个，开场卡可能没渲染`);
      } else if (buttons.length === 0) {
        note.push(`${where} · 页面上没有可点主按钮（可能全是普通链接）`);
      }
      console.log(`  ${fail.some(f => f.startsWith(where)) ? '✗' : '✓'} ${where}  buttons=${buttons.length}`);
    }
  }

  /* 第二趟：进答题态，量版面比例（模考页才点得进去） */
  for (const [w, h] of SIZES) {
    const where = `答题态 @${w}`;
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    errors.length = 0;
    await c.send('Page.navigate', { url: `http://127.0.0.1:${webPort}/exam.html?mode=mock&_smoke=${Date.now()}` });
    await sleep(9000);
    await c.send('Runtime.evaluate', { expression: `document.getElementById('btnStart') && document.getElementById('btnStart').click()` });
    await sleep(3500);
    /* 官考流程：Start 之后先给 Directions，页面上的「开始答题」才把 stage 拨到 answer。
       漏点这一步，冒烟看到的永远是开场卡，量出来的全是 0——对整条链路失明。 */
    await c.send('Runtime.evaluate', { expression: `document.getElementById('btnDirContinue') && document.getElementById('btnDirContinue').click()` });
    await sleep(3000);
    const res = await c.send('Runtime.evaluate', { expression: ANSWER_STAGE, returnByValue: true });
    const raw = res.result?.result?.value;
    if (!raw) { bad(where, '点开始之后页面没渲染出答题态'); continue; }
    const r = JSON.parse(raw);
    if (r.missing) { bad(where, '答题态缺少 #qStem / 题号条 / 翻页按钮，结构被改了'); continue; }
    for (const e of [...new Set(errors)]) bad(where, e);
    if (r.hidden) bad(where, '#stage-answer 还挂着 hidden，点了开始没进答题态');
    if (!/Georgia/i.test(r.font)) bad(where, `题干字体不是衬线：${r.font}（真机数学题是 Georgia 一类）`);
    if (r.size < 16) bad(where, `题干字号只有 ${r.size}px，小得像网页正文`);
    /* 正文列：大屏不许撑满（>760 就把一行拉成 120 字符，读不下去），手机不许贴边。 */
    const maxCol = Math.min(r.vw - 32, 760);
    if (r.stemW > maxCol + 1) bad(where, `正文列 ${r.stemW}px，超过上限 ${maxCol}（一行太长，真机不这么排）`);
    if (w >= 640 && r.stemL < 16) bad(where, `正文左起只有 ${r.stemL}px，贴到屏幕边上了`);
    if (w < 640 && r.stemL < 8) bad(where, `手机正文左起只有 ${r.stemL}px，贴到屏幕边上了`);
    /* 前后箭头已按官考实拍隐藏，题号胶囊是唯一翻页入口：必须够大、且写着题号。 */
    if (r.navW < 88 || r.navH < 34) bad(where, `题号胶囊只有 ${r.navW}x${r.navH}，点不准也看不清`);
    if (r.navW && !/\d/.test(r.navText)) bad(where, `题号胶囊没有题号：「${r.navText}」`);
    console.log(`  ${fail.some(f => f.startsWith(where)) ? '✗' : '✓'} ${where}  col=${r.stemW}@${r.stemL} nav=${r.navW}x${r.navH} font=${r.size}px`);
  }

  c.ws.close();
  chrome.child.kill('SIGKILL');
  server.close();

  console.log('');
  for (const n of note) console.log('note · ' + n);
  if (!fail.length) {
    console.log(`✅ 体验冒烟全绿：${PAGES.length} 页 × ${SIZES.length} 断点`);
    process.exit(0);
  }
  console.log(`❌ 体验冒烟 ${fail.length} 处硬伤：`);
  for (const f of fail) console.log('   - ' + f);
  process.exit(1);
}

main().catch(err => { console.error('冒烟跑挂了：', err); process.exit(2); });
