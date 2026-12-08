/* 2026-12-08 canary 47996354532：verify_site 在 Chrome CDP 端口就绪前直接请求，
   一次启动慢就把线上验收判红。这里锁住等待器的行为：晚启动能等到、始终不通要
   在限定时间内给出可读错误，而不是让调用方拿到 ECONNREFUSED 栈。 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

async function freePort() {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}

test('waitForCdp 等得到晚 600ms 才监听的 CDP 端口', async () => {
  const { waitForCdp } = await import('../tools/lib/cdp-wait.mjs');
  const port = await freePort();
  const server = http.createServer((req, res) => {
    if (req.url === '/json/version') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return; }
    res.writeHead(404); res.end();
  });
  const t0 = Date.now();
  const starting = new Promise((r) => setTimeout(() => server.listen(port, '127.0.0.1', r), 600));
  await waitForCdp(port, { timeoutMs: 3000, intervalMs: 100 });
  assert.ok(Date.now() - t0 >= 500, '比监听更早返回说明没有真正等待');
  await starting;
  await new Promise((r) => server.close(r));
});

test('waitForCdp 对一直不通的端口在超时后抛可读错误', async () => {
  const { waitForCdp } = await import('../tools/lib/cdp-wait.mjs');
  const port = await freePort();
  const t0 = Date.now();
  await assert.rejects(
    waitForCdp(port, { timeoutMs: 500, intervalMs: 100 }),
    (e) => {
      assert.match(e.message, /Chrome CDP 未在 500ms 内就绪/);
      assert.match(e.message, new RegExp(`端口 ${port}`));
      return true;
    }
  );
  assert.ok(Date.now() - t0 < 3000, '超时上限没有生效');
});

