/**
 * 答题态「真机相」验收器。
 *
 * 为什么单独一个文件：模考答题态的版面是全站最容易被反复改坏的地方，
 * 而样式守卫只看 CSS 文本、单测只看源码字符串，都不摸真浏览器。
 * 这里用真 Chrome 走一遍 Start → Directions → 开始答题，
 * 把「灰带跟正文列是不是同一条线同宽」「选项字母有没有被藏」「选项圆角」量出来，
 * 任一条不成立就返回非 0，CI/本地都当硬门禁跑。
 *
 * 用法：node tools/answer_face.mjs [--json]
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, normalize, join, extname } from 'node:path';
/* chrome.mjs 找不到浏览器会直接 process.exit(2)；在 CI 上没装 Chrome 不该把整条流水线判死，
   但也不能假装验过 —— 明确打一行「跳过」让人看见。 */
let chromeLib = null;
try { chromeLib = await import('./lib/chrome.mjs'); } catch (e) {
  console.log('⏭  本机没有 Chrome/Chromium，答题态真机相跳过（本地跑才有像素级门禁）');
  process.exit(0);
}
const { CHROME, HEADLESS_ARGS, tempProfile } = chromeLib;
import { spawn } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const SIZES = [[390, 844], [820, 1180], [1024, 768], [1180, 820]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBE = `(function(){
  const q = document.getElementById('qStem');
  const body = document.getElementById('stage-answer');
  const bar = document.querySelector('.drill-questionbar-inner');
  const letter = document.querySelector('.drill-choice-letter');
  const choice = document.querySelector('.drill-choice');
  if (!q || !bar || !body) return JSON.stringify({ missing: true });
  const cs = getComputedStyle(q);
  const b = bar.getBoundingClientRect(), s = q.getBoundingClientRect();
  return JSON.stringify({
    hidden: body.hidden,
    font: cs.fontFamily,
    size: parseFloat(cs.fontSize),
    barL: Math.round(b.left), barW: Math.round(b.width),
    stemL: Math.round(s.left), stemW: Math.round(s.width),
    letter: letter ? getComputedStyle(letter).display : 'missing',
    radius: choice ? parseFloat(getComputedStyle(choice).borderTopLeftRadius) : -1,
    vw: innerWidth
  });
})()`;

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const p = decodeURIComponent((req.url || '/').split('?')[0]);
      const file = normalize(join(ROOT, p));
      if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
      const buf = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}

async function main() {
  const port = 9500 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, [...HEADLESS_ARGS, `--remote-debugging-port=${port}`, `--user-data-dir=${tempProfile('answer-face')}`, 'about:blank'], { stdio: 'ignore' });
  const { server, port: webPort } = await serve();
  const fails = [];
  let ws;
  try {
    let tab = null;
    for (let i = 0; i < 40 && !tab; i++) {
      try { tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); }
      catch { await sleep(250); }
    }
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    let id = 0; const pend = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    await new Promise((r) => { ws.onopen = r; });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });

    for (const [w, h] of SIZES) {
      const where = `答题态 @${w}`;
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
      await send('Page.navigate', { url: `http://127.0.0.1:${webPort}/exam.html?mode=mock&_face=${Date.now()}` });
      await sleep(6000);
      await send('Runtime.evaluate', { expression: `document.getElementById('btnStart')&&document.getElementById('btnStart').click()` });
      await sleep(1500);
      await send('Runtime.evaluate', { expression: `(function(){var b=document.getElementById('btnDirContinue');if(b&&!b.hidden)b.click();})()` });
      await sleep(2000);
      const res = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
      const raw = res.result?.result?.value;
      const r = raw ? JSON.parse(raw) : { missing: true };
      if (r.missing) { fails.push(`${where}：答题态结构没了（#qStem / 题号条 / #stage-answer）`); continue; }
      if (r.hidden) fails.push(`${where}：#stage-answer 还 hidden，Start→Directions→开始 走不通`);
      if (!/Georgia/i.test(r.font)) fails.push(`${where}：题干不是衬线（${r.font}）`);
      if (w >= 640) {
        if (Math.abs(r.barL - r.stemL) > 2) fails.push(`${where}：题号灰带左起 ${r.barL}px，正文列 ${r.stemL}px，不是同一条线`);
        if (Math.abs(r.barW - r.stemW) > 2) fails.push(`${where}：灰带宽 ${r.barW}px，正文列 ${r.stemW}px，不同宽`);
      }
      if (r.letter === 'missing' || r.letter === 'none') fails.push(`${where}：选项字母被藏了`);
      if (r.radius > 8) fails.push(`${where}：选项圆角 ${r.radius}px，真机是 6px 直边`);
    }
  } finally {
    try { ws && ws.close(); } catch { }
    chrome.kill(); server.close();
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: fails.length === 0, fails }));
  else if (fails.length) { for (const f of fails) console.error('  ✗ ' + f); console.error(`FAIL 答题态真机相 ${fails.length} 处`); }
  else console.log('✅ 答题态真机相全绿（4 断点：灰带=正文列同线同宽 / 衬线 / 字母在 / 6px 圆角）');
  process.exit(fails.length ? 1 : 0);
}
main();
