/* test/assets.test.js — 静态资产自检进 CI
 * 直接跑 tools/verify_assets.mjs，任何一条红都算测试失败。
 * 覆盖：六页引用存在性 / ?v= 全站唯一 / 无重复 id / sw.js VERSION 跟随构建令牌 /
 *       题库↔文本层一一对应 / 图片文件存在 / mcq 选项与 grid 标准答案完整。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('静态自检：资源引用 / 版本令牌 / 题库一致性', () => {
  const r = spawnSync(process.execPath, ['tools/verify_assets.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  assert.match(r.stdout, /PASS\s+静态自检全绿/);
  /* 页面仍统一用带 type/sizes 的 PNG 作为主图标；根级 favicon.ico 只是
     Safari、旧浏览器和部分抓取器不读 <link> 时的兜底。 */
  const icon = resolve(ROOT, 'icons/favicon-sigma-32-v2.png');
  assert.ok(existsSync(icon), '缺少 icons/favicon-sigma-32-v2.png');
  assert.deepEqual([...readFileSync(icon).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'favicon-sigma-32-v2.png 不是合法 PNG');
  const ico = resolve(ROOT, 'favicon.ico');
  assert.ok(existsSync(ico), '缺少根级 favicon.ico 兜底');
  assert.deepEqual([...readFileSync(ico).subarray(0, 4)], [0x00, 0x00, 0x01, 0x00], 'favicon.ico 不是合法 ICO');
  /* 侧栏品牌必须继续用 Σ 图标，不能退回“蓝色方块 + 字母 S”。 */
  const brand = resolve(ROOT, 'icons/brand-sigma-64.png');
  assert.ok(existsSync(brand), '缺少 icons/brand-sigma-64.png');
  assert.deepEqual([...readFileSync(brand).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'brand-sigma-64.png 不是合法 PNG');
  const nav = readFileSync(resolve(ROOT, 'site-nav.js'), 'utf8');
  assert.match(nav, /<img class="brand-mark"[^>]*src="icons\/brand-sigma-64\.png"/, '侧栏品牌没有直接引用 Σ 图标');
  assert.doesNotMatch(nav, /class="brand-mark"[^>]*>S</, '侧栏品牌仍回退为字母 S');
  assert.doesNotMatch(readFileSync(resolve(ROOT, 'styles.css'), 'utf8'), /\.brand-mark[^}]*background:#2f6fed/, '品牌位仍有蓝底 S 样式');
  /* iPhone 加到主屏时只认 apple-touch-icon；缺了就是一张截图当图标。 */
  for (const f of readdirSync(resolve(ROOT)).filter((x) => x.endsWith('.html'))) {
    const s = readFileSync(resolve(ROOT, f), 'utf8');
    assert.match(s, /rel="apple-touch-icon"[^>]*href="icons\/apple-180-v2\.png"/, f + ' 缺 apple-touch-icon');
  }
});

test('sitemap 只列能直接打开的公开页，不列跳转/私页', () => {
  const xml = readFileSync(resolve(ROOT, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length >= 5, 'sitemap 条目过少');
  const seen = new Set();
  for (const loc of locs) {
    assert.ok(!seen.has(loc), `sitemap 重复条目：${loc}`);
    seen.add(loc);
    const prefix = 'https://timnotcook.github.io/SAT-Math/';
    assert.ok(loc.startsWith(prefix), `sitemap 混入站外地址：${loc}`);
    const rel = loc.slice(prefix.length) || 'index.html';
    const file = resolve(ROOT, rel.split('?')[0]);
    assert.ok(existsSync(file), `sitemap 列了不存在的页面：${rel}`);
    const html = readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/, `${rel} 是 noindex 却被列进 sitemap`);
    const head = html.slice(0, html.indexOf('</head>'));
    assert.ok(!/location\.replace\(/.test(head), `${rel} 是跳转页却被列进 sitemap`);
  }
  for (const priv of ['wrong.html', 'history.html', 'offline.html', 'recover.html', 'reset.html', '404.html']) {
    assert.ok(!locs.some((l) => l.endsWith(priv)), `私页/错误页 ${priv} 不该进 sitemap`);
  }
});
