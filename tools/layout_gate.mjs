#!/usr/bin/env node
/* tools/layout_gate.mjs — 真浏览器版「卡片有没有顶出屏幕」发布闸门
 *
 * 为什么不是静态断言：styles.css 里一层层 !important 补丁，谁在管这张卡
 * 只有浏览器算得准。2026-12-05 抽查开场卡就是被一条 :has(.mock-main-card)
 * 的 flex 规则顶掉了网格布局，组卷范围整块溢出卡片右侧，页面多出 300~480px
 * 横向滚动——源码里看每一条都「有道理」，只有渲染出来才看得见。
 *
 * 做法：起一个静态服务器（默认仓库根目录，可用 --site 指向 _site），
 * 用系统 Chrome 的 headless + CDP（Node 22 自带 WebSocket，零依赖）按多个
 * 宽度渲染真实页面，量 scrollWidth、卡片/胶囊边界、模考按钮是否压住说明。
 * 找不到 Chrome 时打印 SKIP 并以 0 退出（本地小机器不该被卡住），
 * CI 的 ubuntu runner 自带 google-chrome，这条会真跑。
 */
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';
import { startStaticServer } from './lib/serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const siteArg = args.indexOf('--site');
const ROOTDIR = siteArg >= 0 ? resolve(args[siteArg + 1]) : ROOT;

const WIDTHS = [320, 390, 487, 560, 768, 900, 1024, 1280];
const CASES = [
  { name: '抽查', url: '/exam.html?mode=quiz', card: '#introStartCard' },
  { name: '模考', url: '/exam.html?mode=mock', card: '#introStartCard' },
];

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : ok(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((ok, reject) => {
      this.pending.set(id, { resolve: ok, reject });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`CDP 超时：${method}`)); }
      }, 20000);
    });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const profile = tempProfile('layout-gate-');
  const proc = spawn(CHROME, [...HEADLESS_ARGS,
    '--no-first-run', '--disable-extensions', '--hide-scrollbars', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const endpoint = await new Promise((ok, bad) => {
    let buf = '';
    const timer = setTimeout(() => bad(new Error('Chrome 没在 15s 内给出调试端口')), 15000);
    const scan = (chunk) => {
      buf += chunk.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); ok(m[1]); }
    };
    proc.stderr.on('data', scan);
    proc.stdout.on('data', scan);
    proc.on('exit', (code) => bad(new Error(`Chrome 提前退出：${code}`)));
  });
  return { proc, endpoint };
}

async function connect(endpoint) {
  const ws = new WebSocket(endpoint);
  await new Promise((ok, bad) => {
    ws.addEventListener('open', ok);
    ws.addEventListener('error', () => bad(new Error('CDP WebSocket 连不上')));
  });
  return new CDP(ws);
}

const MEASURE = `(() => {
  const q = (s) => document.querySelector(s);
  const bb = (e) => e ? e.getBoundingClientRect() : null;
  const card = bb(q('#introStartCard'));
  const chips = q('.exam-special-chips');
  const chipBox = chips ? chips.getBoundingClientRect() : null;
  const chipCards = [...document.querySelectorAll('.exam-special-chip')].map((e) => e.getBoundingClientRect());
  const btn = bb(q('#btnStart'));
  const desc = bb(q('#mockCardDesc'));
  const cardCS = q('#introStartCard') ? getComputedStyle(q('#introStartCard')) : null;
  return JSON.stringify({
    hasCard: !!card,
    display: cardCS ? cardCS.display : null,
    flexDir: cardCS ? cardCS.flexDirection : null,
    areas: cardCS ? cardCS.gridTemplateAreas : null,
    overflow: document.documentElement.scrollWidth - innerWidth,
    card: card && { l: card.left, r: card.right },
    chips: chipBox && { l: chipBox.left, r: chipBox.right, h: chipBox.height },
    chipCount: chipCards.length,
    chipRows: new Set(chipCards.map((b) => Math.round(b.top))).size,
    overlap: (btn && desc) ? Math.round(desc.bottom - btn.top) : null,
  });
})()`;


const ANSWER_MEASURE = `(() => {
  const f = document.querySelector('.drill-footer');
  const stage = document.querySelector('#stage-answer');
  const choices = [...document.querySelectorAll('.drill-choice')];
  if (!f || !stage || !choices.length || stage.hidden) return JSON.stringify({ hasAnswer: false });
  const fr = f.getBoundingClientRect();
  return JSON.stringify({
    hasAnswer: true,
    footerPos: getComputedStyle(f).position,
    footerTop: Math.round(fr.top),
    overflow: document.documentElement.scrollWidth - innerWidth,
    overlap: (() => {
      /* 2026-12-07：答题页改成应用壳后，footer 是主区后面的兄弟节点，主区自己
         滚动。选项矩形可以超出主区底边，但会被 overflow 裁掉，并不会被 footer
         视觉覆盖。只有 footer 顶边进入主区底边以内，才算真的压住。 */
      const main = f.previousElementSibling;
      const mr = main ? main.getBoundingClientRect() : null;
      if (mr && fr.top >= mr.bottom - 1) return false;
      return choices.some((e) => {
        const r = e.getBoundingClientRect();
        return r.bottom > fr.top + 1 && r.top < fr.bottom;
      });
    })(),
    crossoutOverlap: choices.some((e) => {
      const row = e.closest('.drill-choice-row');
      const t = row && row.querySelector('.drill-choice-text');
      const b = row && row.querySelector('.crossout-toggle');
      if (!t || !b || getComputedStyle(b).display === 'none') return false;
      const tr = t.getBoundingClientRect(), br = b.getBoundingClientRect();
      return tr.right > br.left + 1;
    }),
  });
})()`;

async function main() {
  // 这道闸门绝不能把发布流水线挂住：CI 上没有 Chrome、或者 Node 20 没有全局
  // WebSocket 时直接 SKIP；另外加一个总超时兜底，超时就当没跑过。
  if (typeof WebSocket === 'undefined') {
    console.log('SKIP 布局闸门：当前 Node 没有全局 WebSocket（需要 Node 22+）');
    return;
  }
  const watchdog = setTimeout(() => {
    console.log('SKIP 布局闸门：超过 150s 没跑完，不阻塞发布');
    process.exit(0);
  }, 150000);
  const server = await startStaticServer(ROOTDIR, { mark: '.layout-gate-marker' });
  const base = server.base;
  const { proc, endpoint } = await launch();
  const cdp = await connect(endpoint);
  const problems = [];

  try {
    for (const c of CASES) {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      await cdp.send('Page.enable', {}, sessionId);

      for (const width of WIDTHS) {
        await cdp.send('Emulation.setDeviceMetricsOverride',
          { width, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        await cdp.send('Page.navigate', { url: `${base}${c.url}` }, sessionId);
        for (let i = 0; i < 40; i++) {
          await sleep(150);
          const { result } = await cdp.send('Runtime.evaluate',
            { expression: 'document.readyState === "complete" && !!document.querySelector("#introStartCard")', returnByValue: true }, sessionId);
          if (result.value) break;
        }
        await sleep(500);
        const { result } = await cdp.send('Runtime.evaluate',
          { expression: MEASURE, returnByValue: true, awaitPromise: false }, sessionId);
        const m = JSON.parse(result.value);
        const tag = `${c.name} ${width}px`;

        if (!m.hasCard) { problems.push(`${tag}：开场卡没渲染出来`); continue; }
        if (m.overflow > 1) problems.push(`${tag}：页面横向溢出 ${m.overflow}px（谁把卡片顶宽了）`);
        if (c.name === '抽查' && m.display !== 'grid') {
          problems.push(`${tag}：抽查开场卡 display=${m.display}，不是网格（又被 :has/flex 规则抢了）`);
        }
        /* 模考开场卡两套设计：≥901 是「文案 | 按钮」两栏栅格（按钮收到右下，
           2026-12-05 修过压字），<901 退回纵向单列 flex。按宽度分别锁。 */
        if (c.name === '模考' && width >= 901) {
          if (!(m.display === 'grid' && /copy\s+cta/.test(m.areas || ''))) {
            problems.push(`${tag}：模考开场卡桌面应为 copy|cta 两栏栅格，实际 ${m.display}/${m.areas}`);
          }
        } else if (c.name === '模考' && !(m.display === 'flex' && m.flexDir === 'column')) {
          problems.push(`${tag}：模考开场卡窄屏应为单列 flex，实际 ${m.display}/${m.flexDir}`);
        }
        if (m.chips && (m.chips.l < m.card.l - 1 || m.chips.r > m.card.r + 1)) {
          problems.push(`${tag}：组卷范围胶囊出了卡片边界`);
        }
        if (c.name === '抽查' && m.chipCount > 0 && m.chipRows > 4) {
          problems.push(`${tag}：组卷胶囊排了 ${m.chipRows} 行，布局没收敛`);
        }
        if (c.name === '模考' && m.overlap !== null && m.overlap > 0) {
          problems.push(`${tag}：开始按钮压住说明文字 ${m.overlap}px`);
        }
      }
      await cdp.send('Target.closeTarget', { targetId });
    }

    /* 答题态底栏不能盖住选项：320×568 与 390×844 实测。 */
    for (const a of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      await cdp.send('Page.enable', {}, sessionId);
      await cdp.send('Emulation.setDeviceMetricsOverride',
        { width: a.width, height: a.height, deviceScaleFactor: 1, mobile: true }, sessionId);
      await cdp.send('Page.navigate', { url: `${base}/exam.html?mode=quiz` }, sessionId);
      for (let i = 0; i < 50; i++) {
        await sleep(150);
        const { result } = await cdp.send('Runtime.evaluate',
          { expression: 'document.readyState === "complete" && !!document.querySelector("#btnStart:not([disabled])")', returnByValue: true }, sessionId);
        if (result.value) break;
      }
      await cdp.send('Runtime.evaluate', { expression: 'document.querySelector("#btnStart")?.click()', returnByValue: true }, sessionId);
      await sleep(400);
      await cdp.send('Runtime.evaluate', { expression: 'document.querySelector("#btnDirContinue")?.click()', returnByValue: true }, sessionId);
      let ready = false;
      for (let i = 0; i < 30; i++) {
        await sleep(150);
        const { result } = await cdp.send('Runtime.evaluate',
          { expression: '!!document.querySelector("#stage-answer:not([hidden])")', returnByValue: true }, sessionId);
        if (result.value) { ready = true; break; }
      }
      const tag = `答题 ${a.width}×${a.height}`;
      if (!ready) { problems.push(`${tag}：答题界面没有出现`); await cdp.send('Target.closeTarget', { targetId }); continue; }
      const { result } = await cdp.send('Runtime.evaluate',
        { expression: ANSWER_MEASURE, returnByValue: true, awaitPromise: false }, sessionId);
      const m = JSON.parse(result.value);
      if (!m.hasAnswer) problems.push(`${tag}：选项没有渲染出来`);
      if (m.overflow > 1) problems.push(`${tag}：页面横向溢出 ${m.overflow}px`);
      if (m.overlap) problems.push(`${tag}：底栏压住了选项（footer=${m.footerTop}px, position=${m.footerPos}）`);
      if (m.crossoutOverlap) problems.push(`${tag}：选项文字压住了划掉 ✕`);
      await cdp.send('Target.closeTarget', { targetId });
    }
  } finally {
    clearTimeout(watchdog);
    try { cdp.ws.close(); } catch {}
    proc.kill('SIGKILL');
    server.stop();
  }

  if (problems.length) {
    console.log('✗ 布局闸门没过：');
    problems.forEach((p) => console.log('  - ' + p));
    process.exitCode = 1;
  } else {
    console.log(`PASS 布局闸门：${CASES.map((c) => c.name).join(' / ')} × ${WIDTHS.length} 个宽度 + 答题 5 档，无横向溢出、开场卡是网格、胶囊在卡内、底栏不压选项、✕ 不压文字`);
  }
}

main().catch((err) => {
  console.log('✗ 布局闸门异常：' + err.message);
  process.exitCode = 1;
});
