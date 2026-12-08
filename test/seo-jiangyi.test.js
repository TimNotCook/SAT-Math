/* 讲义页有两个 URL 身份：裸入口会跳去 drill 板块页，带 ?b= 的深链才是内容页。
   这里用 vm 跑页面里的真实内联逻辑，断言它会改 canonical / og:url，
   而不是只 grep 源码字符串。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'jiangyi.html'), 'utf8');

function runCanonicalScript(search) {
  const m = HTML.match(/<script>\s*\/\* 裸入口会立刻跳去[\s\S]*?<\/script>/);
  assert.ok(m, '找不到讲义 canonical 内联脚本');
  const node = { href: 'https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi' };
  const og = { content: 'https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi' };
  const sandbox = {
    location: { search }, URLSearchParams, encodeURIComponent,
    document: { querySelector(sel) { return sel.indexOf('canonical') >= 0 ? node : og; } },
  };
  vm.runInNewContext(m[0].replace(/^<script>|<\/script>$/g, ''), sandbox, { timeout: 1000 });
  return { canonical: node.href, og: og.content };
}

test('讲义裸入口 canonical 指向实际落点，og:url 由构建期注入同一地址', () => {
  assert.ok(HTML.indexOf('<link rel="canonical" href="https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi">') >= 0);
  /* 源码不再手写分享卡；分享卡的 og:url 必须由 seo_meta.py 按 canonical 注入，
     否则深链脚本找不到这个 meta，页面一打开就少一个可分享地址。 */
  const os = require('node:os');
  const { execFileSync } = require('node:child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-jy-seo-'));
  fs.copyFileSync(path.join(ROOT, 'jiangyi.html'), path.join(tmp, 'jiangyi.html'));
  execFileSync('python3', ['tools/seo_meta.py', tmp], { cwd: ROOT, encoding: 'utf8' });
  const built = fs.readFileSync(path.join(tmp, 'jiangyi.html'), 'utf8');
  assert.ok(built.indexOf('<meta property="og:url" content="https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi">') >= 0);
});

test('讲义深链会把 canonical / og:url 改成带 b 的自指地址', () => {
  const got = runCanonicalScript('?b=JY1&s=1.1&i=2');
  assert.equal(got.canonical, 'https://timnotcook.github.io/SAT-Math/jiangyi.html?b=JY1');
  assert.equal(got.og, 'https://timnotcook.github.io/SAT-Math/jiangyi.html?b=JY1');
});

test('讲义没有 b 时不改静态落点（页面随后会 replace 到 drill）', () => {
  const got = runCanonicalScript('');
  assert.equal(got.canonical, 'https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi');
  assert.equal(got.og, 'https://timnotcook.github.io/SAT-Math/drill.html?board=jiangyi');
});
