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
import { createReadStream, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { join, extname, resolve, normalize } from 'node:path';


const REPO = resolve(import.meta.dirname, '..');
/* 同上：有发布产物就测 _site，别拿缺 data/bank 的源码目录自欺欺人。 */
const ROOT = existsSync(join(REPO, '_site', 'index.html')) ? join(REPO, '_site') : REPO;
const QUICK = process.argv.includes('--quick');
const PAGES = [
  { file: 'drill.html', label: '题目练习' },
  { file: 'exam.html?mode=mock', label: '模考' },
  { file: 'exam.html?mode=quiz&unit=1', label: '单元抽查' },
  { file: 'wrong.html', label: '错题回顾' },
  { file: 'history.html', label: '记录' },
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
  /* 12 秒（100×120ms）在 CI 冷启动上不够：runner 刚起、并发拉 chromium 时
     实测要 15-20 秒，2026-12-05 的 test job 就因为这条超时红过一次。
     放到 37 秒（250×150ms）——页面上线失败比多等 25 秒贵得多。 */
  for (let i = 0; i < 250; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return { child, port, profile };
    } catch { /* 还没起来 */ }
    await sleep(150);
  }
  child.kill('SIGKILL');
  throw new Error('chromium 没能在 37 秒内起来');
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
  var cs = getComputedStyle(q), r = bar.getBoundingClientRect();
  var label = prev.querySelector('.drill-nav-label');
  return JSON.stringify({
    hidden: stage.hasAttribute('hidden'),
    font: cs.fontFamily, size: parseFloat(cs.fontSize),
    barW: Math.round(r.width), barL: Math.round(r.left),
    vw: document.documentElement.clientWidth,
    labelDisplay: label ? getComputedStyle(label).display : 'none',
    prevW: Math.round(prev.getBoundingClientRect().width),
    prevClip: prev.scrollWidth - prev.clientWidth,
    nextClip: next.scrollWidth - next.clientWidth,
    moreHit: (function(){
      var m = document.getElementById('btnMore');
      if (!m) return 'missing';
      var r = m.getBoundingClientRect();
      var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && (hit === m || m.contains(hit)) ? 'ok' : (hit ? hit.tagName + '.' + String(hit.className).slice(0, 40) : 'none');
    })(),
    exitDisplay: (function(){
      var e = document.getElementById('btnMobileExamExit');
      if (!e) return 'missing';
      if (getComputedStyle(e).display === 'none') return 'none';
      var r = e.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) return 'small';
      var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && (hit === e || e.contains(hit)) ? 'ok' : (hit ? hit.tagName + '.' + String(hit.className).slice(0, 40) : 'none');
    })()
  });
})()`;

async function main() {
  const { server, port: webPort } = await serve();
  const chrome = await launchChrome();
  const tab = await openTab(chrome.port);
  const c = cdp(tab.webSocketDebuggerUrl);
  await c.ready;

  const errors = [];
  const requests = [];
  c.on(m => {
    if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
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
      requests.length = 0;
      const url = `http://127.0.0.1:${webPort}/${page.file}${page.file.includes('?') ? '&' : '?'}_smoke=${Date.now()}`;
      await c.send('Page.navigate', { url });
      await sleep(9000);
      const res = await c.send('Runtime.evaluate', { expression: CANDIDATES, returnByValue: true });
      const raw = res.result?.result?.value;
      if (!raw) { bad(where, '页面根本没渲染出 body（脚本或 HTML 挂了）'); continue; }
      const r = JSON.parse(raw);

      const gotEn = requests.some(u => /\/i18n-en\.js(?:\?|$)/.test(u));
      if (page.file.includes('mode=quiz') && gotEn) bad(where, '中文单元抽查页仍在下载 i18n-en.js（应在英文或模考时才加载）');
      if (page.file.includes('mode=mock') && !gotEn) bad(where, '模考页没有加载 i18n-en.js（英文首屏会闪中文）');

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
    await sleep(800);
    /* 真机流程：开始模考先弹 Directions，点「开始答题」才进题。以前这里只点一次，
       8 条版面断言全打在开场页上，红了一年也没人发现。 */
    await c.send('Runtime.evaluate', { expression: `document.getElementById('btnDirContinue') && document.getElementById('btnDirContinue').click()` });
    await sleep(3500);
    const res = await c.send('Runtime.evaluate', { expression: ANSWER_STAGE, returnByValue: true });
    const raw = res.result?.result?.value;
    if (!raw) { bad(where, '点开始之后页面没渲染出答题态'); continue; }
    const r = JSON.parse(raw);
    if (r.missing) { bad(where, '答题态缺少 #qStem / 题号条 / 翻页按钮，结构被改了'); continue; }
    for (const e of [...new Set(errors)]) bad(where, e);
    if (r.hidden) bad(where, '#stage-answer 还挂着 hidden，点了开始没进答题态');
    if (!/Georgia/i.test(r.font)) bad(where, `题干字体不是衬线：${r.font}（真机数学题是 Georgia 一类）`);
    if (r.size < 16) bad(where, `题干字号只有 ${r.size}px，小得像网页正文`);
    /* 手机档（<640）工具条满宽是刻意的：一行要塞下题号 + 说明 + 标记 + 四个工具 */
    const maxBar = w < 640 ? r.vw : Math.min(r.vw - 32, 760);
    if (r.barW > maxBar) bad(where, `题号灰带宽 ${r.barW}，超过了正文列上限 ${maxBar}（真机只盖正文列）`);
    if (w >= 1024 && r.barL < 40) bad(where, `题号灰带左起只有 ${r.barL}px，正文又贴到屏幕边上了`);
    if (r.labelDisplay === 'none') bad(where, '翻页按钮的文字被隐藏了，只剩两个看不懂的圆点');
    if (r.prevW < 56) bad(where, `上一题按钮只有 ${r.prevW}px 宽，字挤不下`);
    if (r.prevClip > 1 || r.nextClip > 1) bad(where, `翻页按钮文字被裁：prev ${r.prevClip}px / next ${r.nextClip}px`);
    /* 2026-12-06：答题态撤掉侧栏后，桌面也要留左上出口；只测手机等于放过后退键。 */
    if (r.exitDisplay !== 'ok') bad(where, `答题态「退出」不可用：${r.exitDisplay}`);
    /* 2026-12-05：桌面「草稿」fixed 条曾压住「更多」26px 命中区，More 菜单点不开。 */
    if (r.moreHit !== 'ok') bad(where, `顶栏「更多」被遮挡：${r.moreHit}`);
    /* 2026-12-05：手机底栏「下一题」的 :active 还带着桌面的 translateY(-50%)，
       mousedown 后按钮上跳近 20px，mouseup 落到 footer 上，click 根本不触发。
       这里用真实 CDP 鼠标事件点中心，不能再用 JS .click() 掩盖问题。 */
    if (w === 390) {
      const before = await c.send('Runtime.evaluate', { expression: `(document.querySelector('#questionPosition')||document.querySelector('#btnQuestionNav')||{}).textContent||''`, returnByValue: true });
      const pos = await c.send('Runtime.evaluate', { expression: `(function(){var b=document.getElementById('btnNext');if(!b)return null;var r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`, returnByValue: true });
      const pt = pos.result?.result?.value;
      if (pt) {
        await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await sleep(500);
        const after = await c.send('Runtime.evaluate', { expression: `(document.querySelector('#questionPosition')||document.querySelector('#btnQuestionNav')||{}).textContent||''`, returnByValue: true });
        if ((after.result?.result?.value || '') === (before.result?.result?.value || '')) bad(where, '点「下一题」没反应：按下态把按钮移走，click 落在底栏上');
      }
    }
    console.log(`  ${fail.some(f => f.startsWith(where)) ? '✗' : '✓'} ${where}  bar=${r.barW}@${r.barL} font=${r.size}px`);
  }

  /* 第三趟：单元抽查的「草稿」是独立 fixed 工具条，2026-12-05 曾把「更多」
     26px 命中区压死，桌面点不开复查/交卷。只挑一个桌面宽度做真实命中检查。 */
  {
    const [w, h] = SIZES.find(([x]) => x >= 900) || SIZES[0];
    const where = `抽查答题态 @${w}`;
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    errors.length = 0;
    await c.send('Page.navigate', { url: `http://127.0.0.1:${webPort}/exam.html?mode=quiz&unit=1&_smoke=${Date.now()}` });
    await sleep(9000);
    await c.send('Runtime.evaluate', { expression: `document.getElementById('btnStart') && document.getElementById('btnStart').click()` });
    await sleep(800);
    await c.send('Runtime.evaluate', { expression: `document.getElementById('btnDirContinue') && document.getElementById('btnDirContinue').click()` });
    await sleep(3000);
    const res = await c.send('Runtime.evaluate', { expression: ANSWER_STAGE, returnByValue: true });
    const raw = res.result?.result?.value;
    if (!raw) bad(where, '抽查答题态没渲染出来');
    else {
      const r = JSON.parse(raw);
      for (const e of [...new Set(errors)]) bad(where, e);
      if (r.missing) bad(where, '抽查答题态缺少题面结构');
      if (r.moreHit !== 'ok') bad(where, `顶栏「更多」被遮挡：${r.moreHit}`);
      if (r.exitDisplay !== 'ok') bad(where, `答题态「退出」不可用：${r.exitDisplay}`);
    }
    console.log(`  ${fail.some(f => f.startsWith(where)) ? '✗' : '✓'} ${where}`);
  }

  /* 第四趟：窄屏顶栏五项必须全部落在一行内、且每项中心真的能点到自己。
     2026-12-06 实测：错题/记录页没吃到练习页的 4px 收边，导航只有 196px，
     第五项「记录」被齿轮压住，elementFromPoint 命中的是背景，手指点上去
     毫无反应。练习页当时是好的，所以只量练习页会漏掉。
     2026-12-07 又发现 361–413 这一档：品牌位把五项挤到设置齿轮下面，
     390 的「记录」中心实际命中齿轮；只测 320 同样漏掉。 */
  for (const w of [320, 375, 390, 414]) {
    const h = 800;
    const where = `顶部导航 @${w}`;
    /* 320 是六页共性回归（错题/记录曾经单独掉队）；375/390/414 只抽
       练习页 + 记录页，证明同一套顶栏在最长中文标签和「记录」上都不重叠。
       CI 的 240s 预算装不下 6 页 × 4 档全扫。 */
    const navPages = w === 320 ? PAGES : PAGES.filter(p => p.file === 'drill.html' || p.file === 'history.html');
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    for (const page of navPages) {
      const tag = `${where} · ${page.label}`;
      errors.length = 0;
      await c.send('Page.navigate', { url: `http://127.0.0.1:${webPort}/${page.file}${page.file.includes('?') ? '&' : '?'}_smoke=${Date.now()}` });
      /* 顶栏是静态 DOM + CSS，不需要等题库脚本；4s×12 次会撞 CI 的 240s
         总预算，所以先只等 0.6s，再按真实就绪信号轮询（正常机器上提前结束）。 */
      /* 两个晚到的东西会让固定等待量出假的「点不到自己」：
         1. styles.css 是 media=print 异步切换，没切到 all 之前跳过链接还在
            translateY(-180%) 之外的原位，会盖住头几个导航项（元素命中是
            a.td-skip）；
         2. 模考页的顶栏要等 i18n 文案到位才解除 visibility:hidden（防中文
            闪一帧），隐藏时 rect 仍有值、中心点落在 body 上。
         慢机器上两者都可能超过 1s。做法：先按老节奏量一次，只有「尚未就绪」
         才再等 2.5s 重量一次——正常机器无额外开销，CI 的 240s 预算不会被吃穿。 */
      await sleep(600);
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt) await sleep(2500);
        const ready = await c.send('Runtime.evaluate', {
          returnByValue: true,
          expression: `window.__TD_STYLES_READY === true && !document.documentElement.classList.contains('td-preload') && (
            !(document.body.classList.contains('exam-page') && document.body.classList.contains('is-mock'))
            || (document.documentElement.getAttribute('data-i18n-ready') === '1' && document.body.classList.contains('intro-ready')) )`
        });
        if (ready.result?.result?.value) break;
        if (attempt === 1) bad(tag, '样式/文案 3s 内仍没就绪，无法判定顶栏点击');
      }
      const res = await c.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(function(){
          var nav=document.getElementById('appnav');
          if(!nav) return {error:'没有 #appnav'};
          var r=nav.querySelector('.rail-nav');
          if(!r) return {error:'没有 .rail-nav'};
          var links=[].slice.call(r.querySelectorAll('a'));
          var bad=[];
          links.forEach(function(a){
            var q=a.getBoundingClientRect();
            if(!q.width||!q.height) return;
            var x=Math.min(innerWidth-1,Math.max(0,q.left+q.width/2));
            var y=Math.min(innerHeight-1,Math.max(0,q.top+q.height/2));
            var hit=document.elementFromPoint(x,y);
            if(!(hit===a||a.contains(hit))) bad.push((a.textContent||'').trim()+'→'+(hit&&hit.className||hit&&hit.tagName||'null'));
          });
          return {overflow:Math.max(0,r.scrollWidth-r.clientWidth),bad:bad,links:links.length};
        })()`
      });
      const rr = res.result?.result?.value;
      if (!rr) { bad(tag, '导航检查没返回结果'); continue; }
      if (rr.error) bad(tag, rr.error);
      else {
        if (rr.links !== 5) bad(tag, `导航项 ${rr.links} 个，预期 5 个`);
        if (rr.overflow > 1) bad(tag, `导航横向溢出 ${rr.overflow}px（最后一项会被齿轮压住）`);
        if (rr.bad.length) bad(tag, `导航项中心点不到自己：${rr.bad.join(' / ')}`);
      }
      console.log(`  ${fail.some(f => f.startsWith(tag)) ? '✗' : '✓'} ${tag}`);
    }
  }

  /* 第五趟：设置 → 关于 → 意见反馈。
     feedback-box.js 是按需脚本；设置里的按钮如果只调 window.TDFeedback，
     首次点击时脚本还没下，结果设置关了、意见箱没开。这里用真实点击链路
     锁住「懒加载后打开」，并断言任何时刻只有一个可见 dialog。 */
  {
    const [w, h] = [390, 844];
    const where = '设置意见箱 @390';
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    await c.send('Page.navigate', { url: `http://127.0.0.1:${webPort}/drill.html?_smoke=${Date.now()}` });
    await sleep(4000);
    await c.send('Runtime.evaluate', { expression: `(function(){var b=document.querySelector('.td-acct-btn');if(b)b.click();})()` });
    await sleep(700);
    await c.send('Runtime.evaluate', { expression: `(function(){var ns=document.querySelectorAll('.td-acct-layer button');for(var i=0;i<ns.length;i++){if((ns[i].textContent||'').trim()==='关于'){ns[i].click();return;}}})()` });
    await sleep(500);
    await c.send('Runtime.evaluate', { expression: `(function(){var ns=document.querySelectorAll('.td-acct-layer button');for(var i=0;i<ns.length;i++){if((ns[i].textContent||'').trim()==='意见反馈'){ns[i].click();return;}}})()` });
    await sleep(1800);
    const res = await c.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(function(){
        var panel=document.getElementById('fbPanel');
        var layer=document.querySelector('.td-acct-layer');
        var dialogs=[].slice.call(document.querySelectorAll('[role="dialog"]')).filter(function(e){
          return e.checkVisibility ? e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) : true;
        });
        return {fbOpen:!!(panel&&panel.getAttribute('data-open')==='1'), layerOpen:!!(layer&&layer.getAttribute('data-open')==='1'), dialogs:dialogs.length};
      })()`
    });
    const rr = res.result?.result?.value;
    if (!rr) bad(where, '设置意见箱检查没返回结果');
    else {
      if (!rr.fbOpen) bad(where, '点了「意见反馈」但意见箱没有打开（按需脚本未加载？）');
      if (rr.layerOpen) bad(where, '意见箱打开时设置层仍然开着，出现双层');
      if (rr.dialogs !== 1) bad(where, `可见 dialog ${rr.dialogs} 个，预期 1 个`);
    }
    console.log(`  ${fail.some(f => f.startsWith(where)) ? '✗' : '✓'} ${where}`);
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
