import { spawn } from 'node:child_process';
import { CHROME, HEADLESS_ARGS, tempProfile } from './lib/chrome.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const URL0 = process.argv[2] || 'https://timnotcook.github.io/SAT-Math/';

const dir = tempProfile('probe-');
const proc = spawn(CHROME, [...HEADLESS_ARGS, '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=9650', `--user-data-dir=${dir}`, '--hide-scrollbars', '--window-size=1280,820', 'about:blank'], { stdio: 'ignore' });
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch('http://127.0.0.1:9650/json/version')).ok) { ready = true; break; } } catch {}
    await sleep(150);
  }
  const page = (await (await fetch('http://127.0.0.1:9650/json/list')).json()).find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = []; const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const x = m.params.exceptionDetails;
      errors.push(((x.exception && x.exception.description) || x.text || '').split('\n').slice(0, 3).join(' | '));
    }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      logs.push(m.params.type + ': ' + (m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 160));
    }
    if (m.method === 'Log.entryAdded') {
      const en = m.params.entry;
      if (en.level === 'error') logs.push('log: ' + en.text.slice(0, 160));
    }
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    const d = r.result && r.result.result;
    return d ? d.value : undefined;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');

  await send('Page.navigate', { url: URL0 });
  await sleep(4000);

  console.log('URL =', await ev('location.href'));
  console.log('body 元素数 =', await ev('document.querySelectorAll("body *").length'));
  console.log('文本前 200 =', JSON.stringify((await ev('document.body.innerText') || '').slice(0, 200)));
  console.log('exceptions =', JSON.stringify(errors, null, 1));
  console.log('console =', JSON.stringify(logs.slice(0, 8), null, 1));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result && shot.result.data) {
    const fs = await import('node:fs');
    fs.writeFileSync('/tmp/live.png', Buffer.from(shot.result.data, 'base64'));
    console.log('screenshot -> /tmp/live.png');
  }
  ws.close();
} finally {
  try { proc.kill('SIGKILL'); } catch {}
}
