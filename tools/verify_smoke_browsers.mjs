#!/usr/bin/env node
/* tools/verify_smoke_browsers.mjs — 跨浏览器冒烟（Chromium / Firefox / WebKit）
 *
 * 为什么要有它：仓库里 40 多个验收器全部跑在 Chromium 上。但产品真实用户
 * 里有 Safari（含 iOS）和 Firefox：`CSS zoom`、`:has()`、`backdrop-filter`、
 * `structuredClone`、IndexedDB 的持久化行为、`document.write` 的时序，
 * 这些在 Chromium 上通过不等于在 Gecko/WebKit 上通过。以前「兼容性」这一项
 * 只能写 PARTIAL，因为没有实机证据。
 *
 * 这个脚本只做冒烟：每一条都是「用户真的会走的一步」，任何一条红了都说明
 * 这个引擎上产品不可用。它不替代 Chromium 上的深度验收，只补引擎覆盖。
 *
 * 用法：
 *   node tools/verify_smoke_browsers.mjs                      # 自起本地服务，跑三个引擎
 *   node tools/verify_smoke_browsers.mjs --base https://timnotcook.github.io/SAT-Math
 *   node tools/verify_smoke_browsers.mjs --browsers firefox,webkit
 *
 * 退出码：全通过 0；任一引擎任一条不合格 1。
 * 注意：需要先装好引擎运行时（npx playwright install firefox webkit）。缺引擎时
 * 该引擎记 SKIP 并明确打印原因，不伪装成 PASS。
 */
/* Playwright 只用于「换引擎」这一件事，仓库本身不依赖它：本机装了全局/预置的
   playwright 就跑，没装就整段跳过并明确说明，绝不让 `npm test` 因为缺它变红。
   浏览器二进制路径可用 PLAYWRIGHT_BROWSERS_PATH 指定（CI 里缓存到该目录即可）。 */
const PW_CANDIDATES = [
  'playwright',
  '/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.js',
];
let pw = null;
for (const spec of PW_CANDIDATES) {
  try { pw = await import(spec); break; } catch (e) { /* 试下一个 */ }
}
if (!pw) {
  console.log('SKIP  未找到 playwright，换引擎冒烟跳过。安装：npm i -D playwright && npx playwright install firefox webkit');
  process.exit(0);
}
const PW = pw.default || pw;
const { chromium, firefox, webkit } = PW;
if (!chromium) { console.log('SKIP  playwright 模块结构异常，换引擎冒烟跳过'); process.exit(0); }
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { startStaticServer } from './lib/serve.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const args = process.argv.slice(2);
const argVal = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = resolve(argVal('--out', '/tmp/smoke-browsers'));
const WANT = argVal('--browsers', 'chromium,firefox,webkit').split(',').map((s) => s.trim()).filter(Boolean);
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };

/* 浏览器二进制：优先环境变量，其次本机常见位置，最后交给 playwright 自己找。
   CI 缓存目录与版本号不固定，所以用 glob 兜住 firefox-NNNN 这种带版本号的目录。 */
function firstExisting(list) { for (const p of list) if (p && existsSync(p)) return p; return null; }
function globFirefox() {
  const roots = [process.env.PW_BROWSERS_DIR, '/home/user/pw-browsers', join(process.env.HOME || '', 'pw-browsers')].filter(Boolean);
  for (const root of roots) {
    try {
      for (const d of readdirSync(root)) {
        if (!d.startsWith('firefox-')) continue;
        const exe = join(root, d, 'firefox', 'firefox');
        if (existsSync(exe)) return exe;
      }
    } catch { /* 目录不存在就跳过 */ }
  }
  return null;
}
const EXEC = {
  chromium: firstExisting([process.env.CHROME_BIN, '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser']),
  firefox: firstExisting([process.env.PW_FIREFOX_EXE]) || globFirefox(),
  webkit: firstExisting([process.env.PW_WEBKIT_EXE]),
};
const ENGINES = { chromium, firefox, webkit };
/* 390 宽的手机视口 + 触摸，贴近真实用户；桌面另跑一遍布局溢出。 */
const results = [];
let failed = 0;
let skipped = 0;

function record(engine, name, ok, detail) {
  results.push({ engine, name, ok, detail: detail == null ? '' : String(detail).slice(0, 160) });
  if (ok) return;
  failed += 1;
  console.log(`FAIL  [${engine}] ${name}  ${detail == null ? '' : detail}`);
}

/* Playwright 的 waitForFunction 第二个参数是 arg，不是 options：
   把 {timeout} 当第二参传会被忽略，超时仍按默认 30s——线上就是这么
   在模考页 30s 假红的。这里包一层，杜绝再犯。 */
function waitFn(page, fn, ms) { return page.waitForFunction(fn, null, { timeout: ms }); }

/* 页面的版本自检/watchdog 会在「HTML 与脚本版本对不上」时自己 reload，
   Playwright 把那一次导航当成 NS_BINDING_ABORTED 报错。用户那边就是刷一下，
   这里也重试一次；截图同理，不因字体在边缘节点慢一拍就把整段判红。
   GitHub Pages 的边缘节点偶尔也会把 DOMContentLoaded 拖过 45s（实测两次：
   一次 WebKit 桌面页超时，重试即绿），同样只重试一次；第二次仍失败就判红。 */
async function goto(pg, url) {
  for (let i = 0; i < 2; i += 1) {
    try { return await pg.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    catch (e) {
      const transient = /NS_BINDING_ABORTED|interrupted|frame was detached|Timeout \d+ms exceeded|ERR_TIMED_OUT|ECONNRESET|socket hang up/i.test(String(e.message));
      if (i === 0 && transient) {
        await pg.waitForTimeout(1200);
        continue;
      }
      throw e;
    }
  }
  return null;
}
function shot(pg, path) { return pg.screenshot({ path, timeout: 20000, animations: 'disabled' }).catch(() => {}); }

async function withTimeout(promise, ms, label) {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout: ' + label)), ms); });
  try { return await Promise.race([promise, t]); } finally { clearTimeout(timer); }
}

/* 一个引擎的一套冒烟 */
async function smoke(engineName, base) {
  const launcher = ENGINES[engineName];
  const dir = join(OUT, engineName);
  mkdirSync(dir, { recursive: true });
  let browser;
  try {
    browser = await launcher.launch({ headless: true, ...(EXEC[engineName] ? { executablePath: EXEC[engineName] } : {}) });
  } catch (e) {
    skipped += 1;
    console.log(`SKIP  [${engineName}] 引擎运行时不可用：${String(e.message).split('\n')[0].slice(0, 120)}`);
    console.log(`      修复：npx playwright install ${engineName}`);
    return;
  }
  const ctx = await browser.newContext({ viewport: MOBILE, hasTouch: true, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e).slice(0, 120)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) pageErrors.push('console: ' + m.text().slice(0, 100)); });
  /* 4xx/5xx 才是「资源真的没了」；页面自己打的「业务脚本加载失败」在弱网/限流下
     会先报一次再自愈（boot 有软重试），拿它当红会把环境噪声说成产品缺陷。 */
  const httpBad = [];
  page.on('response', (r) => { if (r.status() >= 400) httpBad.push(r.status() + ' ' + r.url().split('/').pop()); });

  /* 等 load 会被第三方请求（notice.json / 云端探活）拖住：线上实测过一次
     「load 事件 45s 不触发」导致整段冒烟超时，而页面其实早就可用了。
     判据用「UI 就绪」而不是「所有字节到齐」。 */
  /* 1) 首页：能出 H1，且没有脚本异常 */
  try {
    /* index.html 是**跳转桩**（canonical 指 drill.html），用户看到的是跳过去那一页。
       所以先等它真的跳走，再在落点判 H1；死等桩页的 H1 会在真站上 30s 假红。 */
    await goto(page, base + '/index.html');
    await page.waitForFunction(() => !/index\.html$/.test(location.pathname), null, { timeout: 25000 }).catch(() => {});
    await waitFn(page, () => {
      const h = document.querySelector('h1');
      return !!h && (h.textContent || '').trim().length > 0;
    }, 30000);
    await page.waitForTimeout(1200);
    const h1 = await page.evaluate(() => (document.querySelector('h1') || {}).textContent.trim());
    record(engineName, 'index 首页跳到可用页并出标题', true, h1 + ' @ ' + new URL(page.url()).pathname.split('/').pop());
    await shot(page, join(dir, 'index.png'));
  } catch (e) { record(engineName, 'index 首页出标题', false, e.message); }

  /* 2) 答题页：四个选项渲染 + 选中态 + 刷新后仍在（IndexedDB/localStorage 都得工作） */
  try {
    pageErrors.length = 0;
    await goto(page, base + '/drill.html?unit=1&sec=1.1&i=1');
    await waitFn(page, () => document.querySelectorAll('#answerArea .drill-choice').length >= 4, 45000);
    const n = await page.evaluate(() => document.querySelectorAll('#answerArea .drill-choice').length);
    record(engineName, 'drill 选项渲染', n >= 4, 'choices=' + n);
    await page.evaluate(() => document.querySelectorAll('#answerArea .drill-choice')[1].click());
    await page.waitForTimeout(400);
    const pressed = await page.evaluate(() => [...document.querySelectorAll('#answerArea .drill-choice')]
      .map((x) => x.getAttribute('aria-pressed') || (x.classList.contains('is-selected') ? 'true' : 'false')));
    record(engineName, 'drill 选中反馈', pressed[1] === 'true', JSON.stringify(pressed));
    await goto(page, page.url());
    await waitFn(page, () => document.querySelectorAll('#answerArea .drill-choice').length >= 4, 45000);
    await page.waitForTimeout(900);
    const pressed2 = await page.evaluate(() => [...document.querySelectorAll('#answerArea .drill-choice')]
      .map((x) => x.getAttribute('aria-pressed') || (x.classList.contains('is-selected') ? 'true' : 'false')));
    record(engineName, 'drill 刷新后作答保留', pressed2[1] === 'true', JSON.stringify(pressed2));
    /* 窄屏不横向溢出 */
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    record(engineName, 'drill 390 宽无横向溢出', over <= 1, 'overflowX=' + over);
    await shot(page, join(dir, 'drill.png'));
    /* boot 的第一步是并行注入 15 个业务脚本，任何一支挂了都记进 __TD_LOAD_FAIL。
       给软重试留 10s 窗口：自愈成功就不算坏；窗口过后还有名字才是真坏。 */
    let loadFail = {};
    for (let i = 0; i < 10; i += 1) {
      loadFail = await page.evaluate(() => window.__TD_LOAD_FAIL || {});
      if (!Object.keys(loadFail).length) break;
      await page.waitForTimeout(1000);
    }
    record(engineName, 'drill 业务脚本全部到位', Object.keys(loadFail).length === 0, Object.keys(loadFail).join(','));
    record(engineName, 'drill 无 4xx 资源', httpBad.length === 0, httpBad.join(' | '));
  } catch (e) { record(engineName, 'drill 答题主流程', false, e.message); }

  /* 3) 模考：入口按钮就绪 → 进考场 → 有选项
     独立 context：上一段答题留下的记录会让模考先弹「继续上次」，是路径分叉
     不是引擎差异。另外实测过「HTML 已经换新、exam.js 还是边缘节点上的旧副本」
     的中间态：点了 Start 没反应。用户刷新一次就好了，这里也照做——失败先带
     cache-buster 重开一次，两次都红才判红。 */
  try {
    const ectx = await browser.newContext({ viewport: MOBILE, hasTouch: true, locale: 'zh-CN' });
    const ep = await ectx.newPage();
    const eErrors = [];
    ep.on('pageerror', (e) => eErrors.push(String(e.message || e).slice(0, 100)));
    ep.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) eErrors.push('console: ' + m.text().slice(0, 90)); });

    async function startMock(attempt) {
      await goto(ep, base + '/exam.html' + (attempt ? '?cb=' + Date.now() : ''));
      await waitFn(ep, () => {
        const b = document.getElementById('btnStart');
        return !!b && !b.disabled;
      }, 45000);
      await ep.click('#btnStart');
      await ep.waitForTimeout(900);
      /* Directions 闸门不总出现（有时直接进第 1 题）；真点击失败退回脚本点击。 */
      const gate = ep.locator('#btnDirContinue');
      if (await gate.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
        await gate.click({ timeout: 10000 }).catch(() => gate.evaluate((el) => el.click()).catch(() => {}));
      }
      await waitFn(ep, () => document.querySelectorAll('#stage-answer .drill-choice').length >= 4, 30000);
      return ep.evaluate(() => document.querySelectorAll('#stage-answer .drill-choice').length);
    }
    let nn = 0;
    try { nn = await startMock(false); }
    catch { nn = await startMock(true); }
    record(engineName, 'exam 入口可开始', true, '');
    record(engineName, 'exam 进考场有选项', nn >= 4, 'choices=' + nn);
    await shot(ep, join(dir, 'exam.png'));
    record(engineName, 'exam 无脚本异常', eErrors.length === 0, eErrors.join(' | '));
    await ectx.close();
  } catch (e) { record(engineName, 'exam 模考主流程', false, e.message); }

  /* 4) 静态法务页：双语块只显示一种语言，不出现两层叠字 */
  try {
    pageErrors.length = 0;
    await goto(page, base + '/privacy.html');
    await page.waitForTimeout(800);
    const vis = await page.evaluate(() => {
      const zh = document.querySelector('main .doc-zh');
      const en = document.querySelector('main .doc-en');
      const shown = (el) => !!el && !!el.checkVisibility && el.checkVisibility({ checkVisibilityCSS: true });
      return { zh: shown(zh), en: shown(en) };
    });
    record(engineName, 'privacy 只显示一种语言', (vis.zh !== vis.en), JSON.stringify(vis));
    await shot(page, join(dir, 'privacy.png'));
  } catch (e) { record(engineName, 'privacy 双语切换', false, e.message); }

  /* 5) 桌面视口：1260 宽不溢出，侧栏在 */
  try {
    const dctx = await browser.newContext({ viewport: DESKTOP });
    const dp = await dctx.newPage();
    await goto(dp, base + '/drill.html');
    await dp.waitForTimeout(2500);
    const res = await dp.evaluate(() => ({
      rail: !!document.querySelector('.side-rail, .appbar.side-rail, #tdRail, nav[aria-label]'),
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      h1: (document.querySelector('h1') || {}).textContent || '',
    }));
    record(engineName, 'drill 桌面无横向溢出', res.over <= 1, 'overflowX=' + res.over);
    record(engineName, 'drill 桌面有侧栏', res.rail, '');
    await shot(dp, join(dir, 'drill-desktop.png'));
    await dctx.close();
  } catch (e) { record(engineName, 'drill 桌面布局', false, e.message); }

  await browser.close();
}

let server = null;
let base = argVal('--base', '');
if (!base) {
  server = await startStaticServer(join(ROOT, '_site'));
  base = server.base;
  console.log('本地服务：' + base);
}
/* 传进来的 base 可能带尾斜杠；下面一律按 base + '/path' 拼，先削掉，
   否则会拼出 `//drill.html`，脚本相对路径跟着变成 `//x.js` 全 404——
   那是把工具的输入错误当成产品缺陷报红。 */
base = base.replace(/\/+$/, '');
mkdirSync(OUT, { recursive: true });
for (const name of WANT) {
  if (!ENGINES[name]) { console.log('未知引擎：' + name); continue; }
  try { await withTimeout(smoke(name, base), 240000, name); }
  catch (e) { failed += 1; console.log(`FAIL  [${name}] 冒烟整体超时/异常：${e.message}`); }
}

const total = results.length;
const pass = results.filter((r) => r.ok).length;
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ base, at: new Date().toISOString(), total, pass, failed, skipped, results }, null, 2));
console.log(`\n共 ${total} 项，通过 ${pass}，失败 ${failed}${skipped ? '，跳过的引擎 ' + skipped : ''}；截图与明细在 ${OUT}`);
if (server) server.stop();
process.exit(failed ? 1 : 0);
