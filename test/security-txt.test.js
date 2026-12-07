/* test/security-txt.test.js — 安全披露入口真的可读（行为测试）
 * 2026-12-08 实测：GitHub Pages 的发布工件不提供点目录，/.well-known/security.txt
 * 返回 404；Firebase（satmath-app.web.app）同路径返回 200。所以根目录也放一份，
 * 由静态服务器直接可读。这里起一个真 HTTP 服务来验证，而不是读源码字符串猜。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, normalize } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function serveOnce(paths) {
  return new Promise((resolveP) => {
    const srv = http.createServer((req, res) => {
      const p = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
      const file = resolve(ROOT, '.' + p);
      if (!existsSync(file)) { res.statusCode = 404; res.end('not found'); return; }
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', async () => {
      const base = 'http://127.0.0.1:' + srv.address().port;
      const out = {};
      for (const p of paths) {
        const r = await fetch(base + p);
        out[p] = { status: r.status, body: r.status === 200 ? await r.text() : '' };
      }
      srv.close(() => resolveP(out));
    });
  });
}

test('security.txt：根目录入口可读，字段合法，Canonical 不指向 Pages 的点目录', async () => {
  const res = await serveOnce(['/security.txt', '/.well-known/security.txt']);
  for (const p of Object.keys(res)) {
    assert.equal(res[p].status, 200, p + ' 不能被静态服务器读出');
    const t = res[p].body;
    assert.match(t, /^Contact: https:\/\//m, p + ' 缺 Contact');
    assert.match(t, /^Expires: \d{4}-\d{2}-\d{2}T[\d:.]+Z$/m, p + ' Expires 格式不对');
    const canonical = (t.match(/^Canonical: (\S+)/m) || [])[1] || '';
    assert.ok(canonical, p + ' 缺 Canonical');
    assert.ok(!/^https:\/\/timnotcook\.github\.io\/\S*\/\.well-known\//.test(canonical),
      p + ' 的 Canonical 指向 GitHub Pages 上不可读的点目录');
  }
  assert.equal(res['/security.txt'].body, res['/.well-known/security.txt'].body,
    '两份 security.txt 内容必须一致');
});
