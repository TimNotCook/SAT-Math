#!/usr/bin/env node
/* tools/css_shots.mjs — 改了 styles.css 之后，拿截图证明「视觉没变」
 *
 * 为什么要有这个：styles.css 里 4000 多条 !important 是承重墙。之前的做法是
 * 靠人眼看「导航底线还在吗、exam 页背景还是深的吗」，看过就忘，等于没验收。
 * 2026-12-12 的 CSS 债审计里，批量去掉 530 条 !important 后出现了「导航底线消失、
 * exam 页背景由深变白」——两条都是静态闸门看不出来、只有真渲染才会露的。
 *
 * 这里做的是最笨也最硬的办法：同一份构建，同一组页面/视口，拍一整套截图存起来，
 * 改完再拍一套，逐字节比对。字节全等 = 计算样式与布局完全一致。
 *
 * 为了让「两次拍摄」本身可比，所有非确定性来源都要钉死：
 *   · 时间：Date / performance.now 固定成 2025-01-01T00:00:00Z
 *   · 随机：Math.random 换成固定种子 LCG
 *   · 动画/过渡/光标：注入样式全部关掉（reduced-motion 也开）
 *   · 时区、DPR、滚动条、字体缩放：启动参数钉住
 *
 * 用法：
 *   node tools/css_shots.mjs shoot /tmp/css-base        # 改之前拍一套
 *   node tools/css_shots.mjs shoot /tmp/css-after       # 改之后拍一套
 *   node tools/css_shots.mjs diff /tmp/css-base /tmp/css-after
 *
 * 退出码：diff 有不一致 → 1；全等 → 0。
 */
import { startStaticServer } from './lib/serve.mjs';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const REPO = resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 不拍 index.html：它是 30ms 后 location.replace 到 drill 的跳转页，
   拍它等于拍一张「跳转发生在哪一帧」的抽奖图。drill 已经在列表里。 */
const PAGES = [
  ['drill.html', 'drill'],
  ['exam.html?mode=mock', 'exam-mock'],
  ['exam.html?mode=quiz&unit=1', 'exam-quiz'],
  ['wrong.html', 'wrong'],
  ['history.html', 'history'],
  ['jiangyi.html', 'jiangyi'],
];
const VIEWPORTS = [[390, 844], [820, 1180], [1024, 768], [1180, 820]];

/* 页面里所有会自己动的东西都按住。不按住的话，同一个构建拍两次也能差出几千字节，
 * 那这套工具就只剩心理安慰的作用。 */
const PIN_JS = `
(() => {
  const FIXED = 1735689600000;           // 2025-01-01T00:00:00Z
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [FIXED])); }
    static now() { return FIXED; }
  }
  globalThis.Date = FakeDate;
  let s = 12345;
  Math.random = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  if (performance && typeof performance.now === 'function') performance.now = () => 0;
  const css = document.createElement('style');
  /* content-visibility:auto 是屏外分组的性能优化（styles.css:660 .tile-group），
     截图时它会变成双稳态：这一帧渲染了、下一帧又没渲染，同一构建能拍出
     「整块卡片 / 一整块空白」。截图工具里没有滚动性能可省，直接全量可见。 */
  css.textContent = 'html body *,html body *::before,html body *::after{animation:none!important;'
    + 'transition:none!important;caret-color:transparent!important;content-visibility:visible!important}';
  (document.head || document.documentElement).appendChild(css);
})();
`;

function freePort() {
  return new Promise((done) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); });
  });
}

async function launchChrome() {
  const profile = tempProfile('td-css-');
  const port = await freePort();
  const child = spawn(CHROME, [
    ...HEADLESS_ARGS, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--hide-scrollbars', '--force-device-scale-factor=1', '--font-render-hinting=none',
    '--lang=zh-CN', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' });
  for (let i = 0; i < 250; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return { child, port };
    } catch { /* 还没起来 */ }
    await sleep(150);
  }
  child.kill('SIGKILL');
  throw new Error('chromium 没能在 37 秒内起来');
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const waiting = new Map();
  const listeners = [];
  const ready = new Promise((ok, no) => {
    ws.addEventListener('open', () => ok());
    ws.addEventListener('error', (e) => no(e));
  });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    for (const fn of listeners) fn(m);
  });
  const send = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((ok) => waiting.set(i, ok));
  };
  return { ws, ready, send, on: (fn) => listeners.push(fn) };
}

/* 自检用：给每个页面强制刷一层红底。如果拿这组图去和基线 diff 还能「全等」，
 * 说明截图链路根本没把样式算进去（2026-12-21 就在这里踩过一次：改的是 --bg，
 * 而 body 实际吃的是 --ex-tint，白折腾两轮才反应过来）。 */
const PROBE_CSS = 'html{filter:invert(1) hue-rotate(180deg)!important}';

async function shoot(dir, { probe = false } = {}) {
  mkdirSync(dir, { recursive: true });
  const srv = await startStaticServer(REPO, { mark: '.css-shots-marker' });
  const { child, port } = await launchChrome();
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const c = cdp(tab.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: PIN_JS });
  await c.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });

  let n = 0;
  let seq = 0;
  for (const [path, label] of PAGES) {
    for (const [w, h] of VIEWPORTS) {
      await c.send('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: 1, mobile: w < 600,
      });
      /* 每个视口换 URL 上的序号：不换的话，上一页已经 complete 时
         「等 readyState」会立刻返回，直接截到上一页的内容（实测拍出过
         home 的图顶着 drill 的文件名）。序号让它必须等新文档到位。 */
      seq += 1;
      const url = `${srv.base}/${path}${path.includes('?') ? '&' : '?'}_shot=${seq}`;
      await c.send('Page.navigate', { url });
      for (let i = 0; i < 200; i += 1) {
        const r = await c.send('Runtime.evaluate', {
          expression: 'location.href + "|" + document.readyState', returnByValue: true,
        });
        const v = (r.result.result && r.result.result.value) || '';
        if (v.startsWith(url) && v.endsWith('|complete')) break;
        await sleep(50);
      }
      /* 等字体就位 + 两帧：只用 sleep 会撞上「图还没解码完」「字体刚换面」。 */
      await c.send('Runtime.evaluate', {
        expression: `new Promise((done) => document.fonts.ready.then(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => done(1)))))`,
        awaitPromise: true,
      });
      /* 光等 load 不够：题库分片是 defer 之后才插入卡片的，第一帧经常还是空白的
         （实测同一构建能拍出「整块空 + 有内容」两张都算稳定）。这里等
         「高度 + 文本量 + 节点数 + 图片数」这组指标连续 3 次采样不变。 */
      await c.send('Runtime.evaluate', {
        expression: `new Promise((done) => {
          let last = '', same = 0, n = 0;
          const tick = () => {
            const k = [document.documentElement.scrollHeight, document.body.innerText.length,
                       document.querySelectorAll('*').length, document.images.length].join('|');
            if (k === last) same += 1; else { same = 0; last = k; }
            if (same >= 3 || (n += 1) > 120) return done(k);
            setTimeout(tick, 120);
          };
          tick();
        })`,
        awaitPromise: true,
      });
      await sleep(200);
      const size = await c.send('Runtime.evaluate', {
        expression: 'JSON.stringify([document.documentElement.scrollWidth, document.documentElement.scrollHeight])',
        returnByValue: true,
      });
      const [sw, sh] = JSON.parse(size.result.result.value || '[0,0]');
      const clip = { x: 0, y: 0, width: Math.max(w, sw), height: Math.max(h, sh), scale: 1 };
      /* 追「连续两次完全相同」而不是「等固定时间」：中文字体是按需分包的，
         首屏字形和后到的字形渲染时点不同；追不确定性来源永远有漏网的，
         直接按结果收敛最省事。5 次还不稳就当它有周期动画，留最后一张并提示。 */
      /* 入场动画必须被推到终态再拍。styles.css 里有大量 `animation ... !important`，
         注入的 animation:none 压不住它们；动画跑到一半截到的是半透明中间帧，
         同一构建能拍出「有卡片 / 一整块空白」两张。finish() 直接把动画钉到末帧。 */
      const finishAnim = () => c.send('Runtime.evaluate', {
        expression: 'document.getAnimations().forEach((a) => { try { a.finish(); } catch (e) {} }); document.getAnimations().length',
        returnByValue: true,
      });
      /* 早注入那份在 <link> 之前，特异性又输给 .tile-group + .tile-group（0,2,0 > 0,0,0），
         压不住屏外分组的 content-visibility:auto。这里在 head 末尾再插一份。 */
      const pinCss = (probe ? PROBE_CSS : '')
        + 'html body *,html body *::before,html body *::after{animation:none!important;'
        + 'transition:none!important;caret-color:transparent!important;content-visibility:visible!important}'
        + 'html body .tile-group,html body .tile-group + .tile-group{content-visibility:visible!important;'
        + 'contain-intrinsic-size:auto!important}';
      await c.send('Runtime.evaluate', {
        expression: `(() => {
          const old = document.getElementById('__shots_pin');
          if (old) old.remove();
          const st = document.createElement('style');
          st.id = '__shots_pin';
          st.textContent = ${JSON.stringify(pinCss)};
          document.head.appendChild(st);
          return 1;
        })()`,
        returnByValue: true,
      });
      await finishAnim();
      await c.send('Runtime.evaluate', {
        expression: 'new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => d(1))))',
        awaitPromise: true,
      });

      /* 多数票，而不是「连续两次相同」：偶发的空白帧只要出现一次就会被后者当成稳定态。
         同一位置最多拍 5 次，某一张攒到 2 票就定稿（正常情况 2-3 次就够）。 */
      const votes = new Map();
      let buf = null, best = null, bestN = 0, rounds = 0, settled = false;
      for (let t = 0; t < 5; t += 1) {
        rounds = t + 1;
        const shot = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
        buf = Buffer.from(shot.result.data, 'base64');
        const key = createHash('sha1').update(buf).digest('hex');
        const v = (votes.get(key) || { n: 0, buf }) || { n: 0, buf };
        v.n += 1; v.buf = buf; votes.set(key, v);
        if (v.n > bestN) { bestN = v.n; best = buf; }
        if (bestN >= 2) { settled = true; break; }
        await finishAnim();
        await sleep(300);
      }
      writeFileSync(join(dir, `${label}@${w}x${h}.png`), best);
      n += 1;
      console.log(`拍 ${label} ${w}x${h} → ${(best.length / 1024).toFixed(0)}KB · ${settled ? rounds + ' 拍/' + votes.size + ' 种帧' : '5 次没定稿'}`);
    }
  }
  c.ws.close();
  child.kill('SIGKILL');
  srv.stop();
  console.log(`\n共 ${n} 张，已存 ${dir}`);
}

function diff(a, b) {
  const list = (p) => (existsSync(p) ? readdirSync(p).filter((f) => f.endsWith('.png')).sort() : []);
  const A = list(a), B = list(b);
  const onlyA = A.filter((f) => !B.includes(f));
  const onlyB = B.filter((f) => !A.includes(f));
  const changed = [];
  for (const f of A) {
    if (!B.includes(f)) continue;
    const x = readFileSync(join(a, f));
    const y = readFileSync(join(b, f));
    if (x.length !== y.length || !x.equals(y)) changed.push(f);
  }
  console.log(`基线 ${A.length} 张 / 新拍 ${B.length} 张`);
  if (onlyA.length) console.log('只在基线里有：\n  ' + onlyA.join('\n  '));
  if (onlyB.length) console.log('只在新拍里有：\n  ' + onlyB.join('\n  '));
  if (changed.length) console.log('视觉有变化：\n  ' + changed.join('\n  '));
  if (!onlyA.length && !onlyB.length && !changed.length) {
    console.log('\n✅ 全部逐字节一致：样式改动没有影响任何页面的渲染');
    return 0;
  }
  console.log(`\n❌ ${changed.length} 张有变化，${onlyA.length + onlyB.length} 张缺对`);
  return 1;
}

const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === 'shoot' && a1) await shoot(resolve(a1), { probe: process.argv.includes('--probe') });
else if (cmd === 'diff' && a1 && a2) process.exit(diff(resolve(a1), resolve(a2)));
else {
  console.error('用法：node tools/css_shots.mjs shoot <dir> | diff <基线dir> <新拍dir>');
  process.exit(2);
}
