#!/usr/bin/env node
/* SAT Math 体验冒烟（真浏览器，零依赖，可挂 CI）。
 *
 * 为什么要有这个：`node --test` 里 1100 多个用例全是读源码字符串，
 * 只能证明「代码文本没被删」，证明不了「页面打得开、按钮点得动、手机上没被挤死」。
 * 2026-12-04 模考页 exam.js 调了一个从没定义过的 clamp()，启动即 ReferenceError，
 * 开始按钮永远灰、右侧考试结构永远空——单测全绿，用户全废。
 *
 * 第二类事故是「样式打架」：四个 CSS 文件按顺序加载、!important 层层加码，
 * 谁赢谁输靠运气。于是同一组两个翻页键一个圆一个方、单元卡的进度状态被
 * 另一条 display:none!important 整条吃掉、按钮里的 svg 被 flex 压成 0 宽只剩蓝底。
 * 这些都读不出来，只能量。
 *
 * 本脚本断言的都是「用户能看见的事」，全部跨页面、跨断点跑：
 *   A) 任何页面不允许未捕获异常 / console.error（半初始化 = 事故）
 *   B) 每个可见主按钮，点中心必须命中它自己（被浮层盖住 = 点不动）
 *   C) 同一组翻页键必须同尺寸、同形状，且不小于 40px（跨页面也要一致）
 *   D) 按钮里的图标不许被压到 12px 以下（否则就是一块空底色）
 *   E) 单元卡的进度状态必须可见（不许被 display:none 吃掉）
 *   F) 手机上进入答题态后，站点导航必须让位、题干顶部 ≤240px
 *   G) 主 CTA 在手机上不小于卡片内容宽的 88%（否则就是「只站半行」）
 *   H) 讲义卡不许退回那一排空心小方块（jy-card-dots 已废弃）
 *   I) 不许横向溢出
 *
 * 用法：
 *   node tools/ux_smoke.mjs                 # 全站档（390/360/320/820/1024/1180）
 *   node tools/ux_smoke.mjs --quick         # CI 档（390/1024）
 *   CHROME_BIN=/usr/bin/google-chrome node tools/ux_smoke.mjs
 * 退出码 1 = 有硬伤；2 = 环境跑不起来（找不到浏览器等），不要当成红。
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
  { file: 'index.html', label: '首页' },
  { file: 'drill.html', label: '真题练习' },
  { file: 'exam.html?mode=mock', label: '模考' },
  { file: 'exam.html?mode=quiz&unit=1', label: '单元抽查' },
  { file: 'wrong.html', label: '错题回顾' },
  { file: 'history.html', label: '模考记录' },
  { file: 'jiangyi.html', label: '讲义' },
];
const SIZES = QUICK
  ? [[390, 844], [1024, 768]]
  : [[390, 844], [360, 740], [320, 640], [820, 1180], [1024, 768], [1180, 820]];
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

/* 结构探针：只量「肉眼能看出不对、但不会抛异常」的东西。
   一律用 getBoundingClientRect + computed style，不猜设备、不看类名。 */
const STRUCT = `(function(){
  document.documentElement.style.scrollBehavior = 'auto';
  var P = [], info = {};
  var vis = function(el){ var cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 && r.width > 1 && r.height > 1; };
  var round = function(v){ return Math.round(v * 10) / 10; };
  var mobile = innerWidth <= 640;

  /* C) 同一组翻页键：同尺寸、同形状、不小于 40 */
  var pbs = [].slice.call(document.querySelectorAll('.drill-page-button')).filter(vis);
  if (pbs.length >= 2) {
    var d = pbs.map(function(e){ var r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    var rad = pbs.map(function(e){ return getComputedStyle(e).borderTopLeftRadius; });
    info.pager = { dims: d, radius: rad };
    /* 桌面端带文字标签，宽度天然不同（44 / 52 都对）；手机端标签已隐藏，
       两颗必须是同一个方块 —— 那里才是「一圆一方」事故现场。 */
    for (var i = 1; mobile && i < d.length; i++) {
      if (Math.abs(d[i][0] - d[0][0]) > 1 || Math.abs(d[i][1] - d[0][1]) > 1) {
        P.push('翻页键尺寸不一致：' + d.map(function(x){ return x[0] + '×' + x[1]; }).join(' / ')); break;
      }
    }
    for (var k = 1; k < rad.length; k++) {
      if (rad[k] !== rad[0]) { P.push('翻页键形状不一致：border-radius ' + rad.join(' / ')); break; }
    }
    if (Math.min(d[0][0], d[0][1]) < 40) P.push('翻页键小于 40px：' + d[0][0] + '×' + d[0][1]);
  }

  /* D) 图标被压扁（只剩一块空底色）。只看「宿主按钮本身可见」的图标：
     模板里大量 display:none 的备用按钮，它们里面的 svg 当然是 0×0，不算问题。 */
  [].slice.call(document.querySelectorAll('.drill-page-button svg, button svg, .btn svg')).forEach(function(sv){
    if (getComputedStyle(sv).display === 'none') return;
    var host = sv.closest('button, a, [role="button"]');
    if (!host || !vis(host)) return;
    /* 宿主按钮自带可见文字时，图标可以是刻意收起的装饰（例如「⚙ 设置」只留文字），
       不算「一块空底色」。真正的事故现场是纯图标按钮被压扁。 */
    if (host.textContent.trim()) return;
    var r = sv.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) {
      var cls = typeof host.className === 'string' ? host.className.trim().split(/\\s+/)[0] : '';
      P.push('图标被压扁到 ' + Math.round(r.width) + '×' + Math.round(r.height) + '（' + (cls || host.tagName) + '）');
    }
  });

  /* E) 单元卡进度状态 */
  var ts = [].slice.call(document.querySelectorAll('.tile-state'));
  if (ts.length) {
    var shown = ts.filter(vis);
    info.tileState = { total: ts.length, shown: shown.length, sample: shown.length ? shown[0].textContent.trim().slice(0, 8) : '' };
    if (!shown.length) P.push('单元卡进度状态全部不可见（' + ts.length + ' 个都被藏了）');
    else if (shown[0].getBoundingClientRect().width < 12) P.push('单元卡进度状态只剩一个点（宽 ' + Math.round(shown[0].getBoundingClientRect().width) + 'px）');
  }

  /* F) 手机答题态：站点导航要让位，题干顶部 ≤240 */
  var stage = document.getElementById('stage-answer');
  var answering = !!(stage && !stage.hidden && stage.offsetHeight > 0);
  info.answering = answering;
  if (answering && mobile) {
    var rail = document.querySelector('.site-rail');
    if (rail && vis(rail)) P.push('手机答题态站点导航还占着 ' + Math.round(rail.getBoundingClientRect().height) + 'px');
    var qv = document.getElementById('questionView') || document.querySelector('.drill-card, #stage-answer .card');
    if (qv) {
      var top = Math.round(qv.getBoundingClientRect().top);
      info.stemTop = top;
      if (top > 240) P.push('手机答题态题干被推到 ' + top + 'px（>240）');
    }
  }

  /* G) 主 CTA 只站半行 */
  var start = document.getElementById('btnStart');
  if (start && mobile && vis(start)) {
    var card = document.getElementById('introStartCard') || start.closest('section,div');
    if (card) {
      var cs = getComputedStyle(card);
      var inner = card.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var w = start.getBoundingClientRect().width;
      info.cta = { w: Math.round(w), inner: Math.round(inner) };
      if (inner > 0 && w < inner * 0.88) P.push('开场主按钮只站 ' + Math.round(w) + '/' + Math.round(inner) + 'px');
    }
  }

  /* H) 讲义卡的废弃点位 / 新进度条 */
  if (document.querySelector('.jy-card-dots')) P.push('讲义卡退回了 jy-card-dots（已被 .jy-card-bar 取代）');
  var bars = [].slice.call(document.querySelectorAll('.jy-card-bar')).filter(vis);
  if (document.querySelectorAll('.jy-card').length && !bars.length) P.push('讲义卡没有进度条（.jy-card-bar 缺失）');
  if (bars.length && bars[0].getBoundingClientRect().width < 20) P.push('讲义进度条宽 ' + Math.round(bars[0].getBoundingClientRect().width) + 'px，看不出来');

  /* 底栏不许盖住选项（重叠 = 最后一个选项点不到） */

  return JSON.stringify({ problems: P, info: info,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth });
})()`;

/* 等到页面真的画出来，而不是死等 9 秒。
   判据：readyState 完成 + body 里有可见元素 + 没有 pending 的长任务迹象。
   最多等 9 秒，200ms 一探，典型页面 300~800ms 就绪。 */
const READY = `(function(){
  if (document.readyState !== 'complete') return 'loading';
  var b = document.body;
  if (!b || b.getBoundingClientRect().height < 40) return 'empty';
  /* 启动骨架（#tdBootSkeleton）是半透明覆盖层，它还在的时候任何「按钮点不动」
     都是假阳性 —— 等它自己撤掉再说。 */
  var boot = document.getElementById('tdBootSkeleton');
  if (boot) {
    var cs = getComputedStyle(boot);
    if (cs.display !== 'none' && !boot.hidden) return 'booting';
  }
  return 'ok';
})()`;

async function waitReady(c, maxMs = 9000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const r = await c.send('Runtime.evaluate', { expression: READY, returnByValue: true });
    if (r.result?.result?.value === 'ok') { await sleep(220); return true; }
    await sleep(150);
  }
  return false;
}

/* 启动骨架是半透明覆盖层：它在的时候任何「按钮点不动」都是假阳性。
   页面 ready 之后它可能因为 recover-boot 再挂一次，所以探针前再确认一遍。 */
async function waitSkeletonGone(c, maxMs = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const gone = await evaluate(c, `(function(){var b=document.getElementById('tdBootSkeleton');if(!b)return true;var cs=getComputedStyle(b);return cs.display==='none'||b.hidden})()`);
    if (gone) return true;
    await sleep(150);
  }
  return false;
}

async function evaluate(c, expr) {
  const res = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return res.result?.result?.value;
}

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

  /* 跨页一致的翻页键外形：同一断点下所有页面必须长一样 */
  const pagerByPage = [];

  for (const [w, h] of SIZES) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: w < 600, maxTouchPoints: w < 600 ? 5 : 0 });
    for (const page of PAGES) {
      const where = `${page.label} @${w}`;
      errors.length = 0;
      const url = `http://127.0.0.1:${webPort}/${page.file}${page.file.includes('?') ? '&' : '?'}_smoke=${Date.now()}`;
      await c.send('Page.navigate', { url });
      if (!(await waitReady(c))) { bad(where, '9 秒内没渲染出可见 body（脚本或 HTML 挂了）'); continue; }
      if (!(await waitSkeletonGone(c))) bad(where, '启动骨架 5 秒没撤（用户一直看着灰屏）');

      const raw = await evaluate(c, CANDIDATES);
      if (!raw) { bad(where, '页面根本没渲染出 body（脚本或 HTML 挂了）'); continue; }
      const r = JSON.parse(raw);
      let struct = { problems: [], info: {}, overflow: 0 };
      const s0 = await evaluate(c, STRUCT);
      if (s0) struct = JSON.parse(s0);

      for (const e of [...new Set(errors)]) bad(where, e);
      for (const h2 of r.hits.filter(x => !x.self).slice(0, 6)) {
        bad(where, `按钮点不动：${h2.item.name}「${h2.item.text}」被 ${h2.blocker} 盖住`);
      }
      if (r.overflow > 2) bad(where, `横向溢出 ${r.overflow}px`);
      if (struct.overflow > 2) bad(where, `横向溢出 ${struct.overflow}px`);
      for (const p of struct.problems) bad(where, p);
      if (struct.info.pager && w < 600) {
        const p = struct.info.pager;
        pagerByPage.push({ page: page.label, w, dims: p.dims[0].join('×'), radius: p.radius[0] });
      }

      if (page.file.startsWith('exam.html?mode=mock')) {
        if (!r.start) bad(where, '找不到 #btnStart，开场卡结构被改了');
        else {
          /* 数据到位才解禁，正常 0.4s。给 4s 缓冲，超时才算真灰；
             顺手记下解禁耗时，超过 1.5s 说明开场白屏了，值得盯。 */
          if (r.start.disabled) {
            const t0 = Date.now();
            let on = false;
            for (let i = 0; i < 16; i++) {
              on = await evaluate(c, `(function(){var b=document.getElementById('btnStart');return !!(b && !b.disabled)})()`);
              if (on) break;
              await sleep(250);
            }
            const ms = Date.now() - t0;
            if (!on) bad(where, '#btnStart 4 秒还没解禁：脚本没跑到解禁那行（启动中途抛错？）');
            else if (ms > 1500) note.push(`${where} · 开场按钮 ${ms}ms 才解禁（>1.5s，像白屏）`);
            r.start.disabled = !on;
          }
          if (r.start.w < 120 || r.start.h < 40) bad(where, `#btnStart 尺寸异常 ${r.start.w}x${r.start.h}`);
        }
        if (!r.start) { /* 已在上面报过 */ }
        else if (!r.start.disabled) {
          /* 真进一次答题态再量：不点开就永远看不到「四层顶栏把题干挤到 240px 以下」 */
          errors.length = 0;
          const clicked = await evaluate(c, `(function(){var b=document.getElementById('btnStart');if(!b)return 0;b.click();return 1})()`);
          if (clicked) {
            for (let i = 0; i < 24; i++) {
              const on = await evaluate(c, `(function(){var s=document.getElementById('stage-answer');return !!(s && !s.hidden && s.offsetHeight>0)})()`);
              if (on) break;
              await sleep(150);
            }
            await sleep(300);
            const aRaw = await evaluate(c, STRUCT);
            const aCand = await evaluate(c, CANDIDATES);
            if (aRaw) for (const p of JSON.parse(aRaw).problems) bad(`${where} 答题态`, p);
            if (aCand) {
              const ar = JSON.parse(aCand);
              for (const h2 of ar.hits.filter(x => !x.self).slice(0, 4)) {
                bad(`${where} 答题态`, `按钮点不动：${h2.item.name}「${h2.item.text}」被 ${h2.blocker} 盖住`);
              }
            }
            for (const e of [...new Set(errors)]) bad(`${where} 答题态`, e);
            /* 回到未开始的干净态，别把 localStorage 里的作答带进下一轮 */
            await evaluate(c, `(function(){try{localStorage.clear()}catch(e){}return 1})()`);
          }
        }
      }
      const ok = !fail.some(f => f.startsWith(where));
      console.log(`  ${ok ? '✓' : '✗'} ${where}  buttons=${r.hits.length}`);
    }
  }

  /* 跨页面：同一断点下翻页键外形必须一致（一轮「一圆一方」就是这么溜进来的） */
  const groups = new Map();
  for (const p of pagerByPage) {
    const key = `${p.w}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const [w, list] of groups) {
    const shapes = [...new Set(list.map(p => `${p.dims}/${p.radius}`))];
    if (shapes.length > 1) {
      bad(`翻页键 @${w}`, '同类控件跨页面不同形：' + list.map(p => `${p.page}=${p.dims}/${p.radius}`).join('，'));
    }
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
