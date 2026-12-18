#!/usr/bin/env node
/* tools/verify_webkit_live.mjs — 用真 WebKit 跑本站页面（Safari 同源引擎，不是 Chromium 模拟）。
 *
 * 为什么需要它：tools/verify_webkit.mjs 只能证明"源码里这一行有兜底"，证明不了
 * 这条兜底在 WebKit 上真的生效。2026-12-16 之前本机一直起不来 WebKit，卡在缺
 * libgtk-4.so.1 等系统库；现在库装齐了，Playwright 1.66 与浏览器包 2388 也能对上
 * 协议（1.61 会在 newPage 阶段报 Emulation.setAuthCredentials 参数不被接受）。
 *
 * 这个脚本干两件事：
 *   1) 引擎能力实测：:has()、dvh、inset、aspect-ratio、backdrop-filter、:focus-visible、
 *      inputmode、可选链、Intl —— 逐条 report CSS.supports / 运行时求值，不猜。
 *   2) 真实页面冒烟：把 _site 起成静态服务，用 WebKit 打开首页/答题/练习/记录页，
 *      收集 console 错误与未捕获异常，并断言关键元素与「底栏不出视口」这类 dvh 相关布局。
 *
 * 退出码：0 通过 / 1 有页面或能力不合格 / 2 环境跑不起来（没有浏览器包或 playwright），
 * 2 会在输出里写清缺什么，绝不当成通过。
 *
 * 用法：
 *   node tools/verify_webkit_live.mjs                 # 打本地 _site（先 python3 tools/build_site.py）
 *   node tools/verify_webkit_live.mjs --base https://timnotcook.github.io/SAT-Math/
 *   node tools/verify_webkit_live.mjs --pages index,exam,drill --json /tmp/wk.json
 */

import { existsSync, readdirSync } from 'fs';
import { execFileSync } from 'child_process';
import { join, resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { writeFileSync } from 'fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = argVal('--json', '/tmp/webkit-live.json');
const WANT = argVal('--pages', 'index,exam,drill,history,wrong').split(',').map((s) => s.trim()).filter(Boolean);

/* ---------- 找浏览器包 ---------- */

function findBundle() {
  const direct = process.env.TD_WEBKIT_BUNDLE;
  if (direct && existsSync(join(direct, 'pw_run.sh'))) return direct;
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(process.env.HOME || '', 'pw-browsers'), join(process.env.HOME || '', '.cache/ms-playwright')].filter(Boolean);
  for (const r of roots) {
    if (!existsSync(r)) continue;
    const cands = readdirSync(r).filter((d) => /^webkit-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const c of cands) if (existsSync(join(r, c, 'pw_run.sh'))) return join(r, c);
  }
  return null;
}

function prepareEnv(bundle) {
  /* 这两组路径缺一不可：lib 是 WebKit 自己的库，sys/lib 是打包进去的系统库；
     WEBKIT_INJECTED_BUNDLE_PATH 不给，WebProcess 会报找不到 libWPEInjectedBundle.so。 */
  const paths = [join(bundle, 'minibrowser-wpe/lib'), join(bundle, 'minibrowser-wpe/sys/lib'), join(bundle, 'minibrowser-gtk/lib')].filter(existsSync);
  process.env.LD_LIBRARY_PATH = [...paths, process.env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');
  if (!process.env.WEBKIT_INJECTED_BUNDLE_PATH && existsSync(join(bundle, 'minibrowser-wpe/lib'))) {
    process.env.WEBKIT_INJECTED_BUNDLE_PATH = join(bundle, 'minibrowser-wpe/lib');
  }
}

function version(bundle) {
  try {
    return execFileSync(join(bundle, 'pw_run.sh'), ['--version'], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    return null;
  }
}

/* ---------- 主流程 ---------- */

const bundle = findBundle();
if (!bundle) {
  console.error('⏭  WebKit 未验证：本机没有 Playwright WebKit 运行包。');
  console.error('    装法：PLAYWRIGHT_BROWSERS_PATH=$HOME/pw-browsers npx playwright install webkit');
  console.error('    系统库（Ubuntu 22.04）：libgtk-4-1 libavif13 libmanette-0.2-0 libsecret-1-0 \\');
  console.error('      libgstreamer-plugins-good1.0-0 libgstreamer-plugins-bad1.0-0 libgstreamer-plugins-base1.0-0');
  process.exit(2);
}
prepareEnv(bundle);
const ver = version(bundle);
if (!ver) {
  console.error('⏭  WebKit 未验证：' + join(bundle, 'pw_run.sh') + ' --version 跑不起来（多半还是缺系统库）。');
  process.exit(2);
}

let playwright;
try {
  playwright = await import('playwright');
} catch {
  console.error('⏭  WebKit 未验证：没装 playwright 包（npm i --no-save playwright）。');
  process.exit(2);
}

const base = argVal('--base', '');
let srv = null;
let BASE = base;
if (!BASE) {
  if (!existsSync(join(ROOT, '_site', 'index.html'))) {
    console.error('⏭  缺 _site：先跑 python3 tools/build_site.py（验收必须打在发布产物上）。');
    process.exit(2);
  }
  const { startStaticServer } = await import(pathToFileURL(join(ROOT, 'tools/lib/serve.mjs')).href);
  srv = await startStaticServer(ROOT, { mark: '.verify-webkit-live-marker' });
  BASE = srv.base;
  if (!BASE.endsWith('/')) BASE += '/';
}

const failures = [];
const notes = [];
const record = (ok, name, detail) => {
  (ok ? notes : failures).push({ ok, name, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await playwright.webkit.launch({ executablePath: join(bundle, 'pw_run.sh'), timeout: 60000 });
const ua = await (async () => {
  const c = await browser.newContext();
  const p = await c.newPage();
  await p.goto('about:blank');
  const u = await p.evaluate(() => navigator.userAgent);
  await c.close();
  return u;
})();

console.log(`WebKit 真机：${ver}`);
console.log(`UA：${ua}`);
console.log(`目标：${BASE}\n`);

/* 1) 引擎能力实测 —— 每条都是问引擎，不是查表 */
{
  const c = await browser.newContext();
  const p = await c.newPage();
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });

  const caps = await p.evaluate(() => ({
    has: CSS.supports('selector(:has(*))'),
    is: CSS.supports('selector(:is(a))'),
    where: CSS.supports('selector(:where(a))'),
    container: CSS.supports('container-type', 'inline-size'),
    aspectRatio: CSS.supports('aspect-ratio', '1/1'),
    dvh: CSS.supports('height', '100dvh'),
    inset: CSS.supports('inset', '0'),
    backdrop: CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)'),
    focusVisible: CSS.supports('selector(:focus-visible)'),
    colorMix: CSS.supports('color', 'color-mix(in srgb, red, blue)'),
    textWrap: CSS.supports('text-wrap', 'balance'),
    optionalChain: (() => { try { new Function('var a; return a?.b;'); return true; } catch { return false; } })(),
    intl: typeof Intl === 'object' && typeof Intl.DateTimeFormat === 'function',
  }));

  const expect = {
    has: 'iOS Safari 15.4', is: '14', where: '14', container: '16', aspectRatio: '15', dvh: '15.4',
    inset: '14.5', backdrop: '9（前缀）', focusVisible: '15.4', colorMix: '16.2', textWrap: '17.4',
    optionalChain: '13.4', intl: '10',
  };
  for (const [k, v] of Object.entries(caps)) {
    record(v === true, `能力 ${k}（iOS ${expect[k]}）`, v ? '可用' : '不可用');
  }
  await c.close();
}

/* 2) 真页面冒烟 */
for (const name of WANT) {
  const url = BASE + (name === 'index' ? '' : name + '.html');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  /* 只放行本地静态服务：外网（Supabase 云同步）在这台机器上本来就不通，
     放它出去只会把「代理查不到」的噪音记成产品脚本错误。 */
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  const page = await ctx.newPage();
  const errs = [];
  let muted = 0;
  page.on('pageerror', (e) => errs.push('pageerror: ' + String(e.message || e).split('\n')[0]));
  /* preconnect 走的是 <link rel=preconnect>，route 拦不住；这台机器外网本来就不通，
     这类消息记成环境噪音，不算产品脚本错误（真实错误仍会照记）。 */
  const envNoise = /Failed to preconnect|proxy lookup|supabase\.co/;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (envNoise.test(t)) { muted += 1; return; }
    errs.push('console: ' + t.slice(0, 160));
  });
  let status = null;
  try {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    status = resp ? resp.status() : null;
    await page.waitForTimeout(1200);
  } catch (e) {
    record(false, `${name} 打开`, String(e.message || e).split('\n')[0]);
    await ctx.close();
    continue;
  }
  record(status === 200, `${name} HTTP`, String(status));
  record(errs.length === 0, `${name} 无脚本错误`, (errs.slice(0, 3).join(' | ') || '0 条') + (muted ? `（另有 ${muted} 条外网预连接噪音已忽略）` : ''));

  /* dvh 相关：底部导航必须在视口内（这是把 100dvh 换成 px 时最先崩的地方） */
  const layout = await page.evaluate(() => {
    const el = document.querySelector('#tdBottomNav, .bottom-nav, nav.tabbar, #tabbar');
    const r = el ? el.getBoundingClientRect() : null;
    return {
      nav: !!el,
      bottom: r ? Math.round(r.bottom) : null,
      vh: window.innerHeight,
      docH: Math.round(document.documentElement.scrollHeight),
    };
  });
  if (layout.nav) record(layout.bottom <= layout.vh + 2, `${name} 底栏在视口内`, `bottom=${layout.bottom} vh=${layout.vh}`);

  /* :has() 是否真的在作用于页面：答题页有 body.shell-exam 时底栏该隐藏 */
  if (name === 'exam') {
    /* exam.html 首屏是落地页：点「开始模考」(#btnStart)，再关说明浮层(#btnDirContinue)，
       真正进入答题要等 #questionText 出现。选项是 .drill-choice / [data-choice]。 */
    await page.waitForSelector('#btnStart', { timeout: 20000 }).catch(() => {});
    await page.click('#btnStart').catch(() => {});
    await page.waitForTimeout(1200);
    if (await page.$('#btnDirContinue')) await page.click('#btnDirContinue').catch(() => {});
    const stemOk = await page.waitForSelector('#questionText, #stem, .q-text, #qStem', { timeout: 25000 }).then(() => true).catch(() => false);
    const stem = await page.evaluate(() => (document.querySelector('#questionText,#stem,.q-text,#qStem')?.textContent || '').trim().slice(0, 60));
    record(stemOk && stem.length > 10, 'exam 题干渲染', stem || '没等到题干');

    const nChoice = await page.evaluate(() => document.querySelectorAll('.drill-choice, [data-choice] button, #choices button').length);
    record(nChoice >= 4, 'exam 选项数量', String(nChoice));

    /* 真鼠标点，不用 el.click()：Safari 上合成 click 与用户点击的事件路径不同，
       用 JS 点会「看着选中了」，真实手指点却可能没反应。 */
    const box = await page.evaluate(() => {
      const e = document.querySelector('.drill-choice, [data-choice] button, #choices button');
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    });
    if (box) {
      await page.mouse.click(box.x, box.y);
      await page.waitForTimeout(600);
      const picked = await page.evaluate(() =>
        document.querySelectorAll('.drill-choice.is-selected, [data-choice][aria-checked="true"], .choice.selected').length > 0);
      record(picked, 'exam 选择生效（真鼠标点击）', picked ? '选中态已出现' : '点了没反应');
    } else {
      record(false, 'exam 选项可见', '选项存在但不可见');
    }
  }
  await ctx.close();
}

await browser.close();
if (srv) srv.stop();

const summary = { at: new Date().toISOString(), webkit: ver, ua, base: BASE, pass: notes.length, fail: failures.length, failures, notes };
writeFileSync(OUT, JSON.stringify(summary, null, 2) + '\n');

console.log(`\n${failures.length ? '❌' : '✅'} WebKit 真机：${notes.length} 项通过，${failures.length} 项失败（报告 ${OUT}）`);
if (failures.length) process.exit(1);
