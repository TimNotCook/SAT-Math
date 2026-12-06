/* 五页资源版本守卫：不靠人记，bump 与验收都必须硬红。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

test('五页版本清单必须含 index.html，不能只守四页', async () => {
  const { PAGES } = await import('../tools/versions.mjs');
  assert.deepStrictEqual(PAGES, ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html']);
});

test('bump_assets.py --check：各页 ?v= 同值且对齐内容哈希', () => {
  // 生成行不进仓库（部署前由 CI 跑 bump），干净检出的页面版本本来就应过期。
  // 在临时副本里跑一遍 bump，再检查幂等与跨页一致，避免测试依赖“已生成”状态。
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'satmath-version-'));
  try {
    fs.cpSync(ROOT, tmp, {
      recursive: true,
      filter: (src) => !/(^|[\\/])(\.git|node_modules|_site|docs|shots-live[^\\/]*)([\\/]|$)/.test(src),
    });
    const out = execFileSync('python3', ['bump_assets.py', tmp], { cwd: tmp, encoding: 'utf8' });
    assert.match(out, /asset version: [0-9a-f]{12}/);
    const check = execFileSync('python3', ['bump_assets.py', '--check', tmp], { cwd: tmp, encoding: 'utf8' });
    assert.match(check, /asset version: [0-9a-f]{12}/);
    assert.match(check, /PASS 各页资源版本一致：/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('版本守卫能抓住五页不同值', async () => {
  const { summarize, PAGES } = await import('../tools/versions.mjs');
  const html = Object.fromEntries(PAGES.map(n => [n, '<script src="app.js?v=aaa"></script>']));
  html['jiangyi.html'] = '<link rel="stylesheet" href="styles.css?v=bbb">';
  const r = summarize(html);
  assert.strictEqual(r.ok, false);
  assert.match(r.errors.join('；'), /五页不同值/);
  assert.match(r.detail, /jiangyi\.html=bbb/);
});

test('版本守卫能抓住同页多值', async () => {
  const { summarize, PAGES } = await import('../tools/versions.mjs');
  const html = Object.fromEntries(PAGES.map(n => [n, '<script src="app.js?v=aaa"></script>']));
  html['drill.html'] = '<script src="a.js?v=aaa"></script><script src="b.js?v=bbb"></script>';
  const r = summarize(html);
  assert.strictEqual(r.ok, false);
  assert.match(r.errors.join('；'), /drill\.html 同页多值/);
});
