const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools', 'preload_site_nav.py');

test('发布副本导航预取：只碰有 site-nav.js 的页面，且幂等', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-preload-nav-'));
  fs.writeFileSync(path.join(dir, 'version.json'), '{"v":"abc123"}');
  fs.writeFileSync(path.join(dir, 'drill.html'),
    '<!doctype html><html><head></head><body><div id="appnav"></div><script defer src="site-nav.js?v=abc123"></script></body></html>');
  fs.writeFileSync(path.join(dir, 'privacy.html'),
    '<!doctype html><html><head></head><body>privacy</body></html>');

  const first = execFileSync('python3', [SCRIPT, dir], { encoding: 'utf8' });
  const drill = fs.readFileSync(path.join(dir, 'drill.html'), 'utf8');
  assert.match(drill, /<link rel="preload" as="script" href="site-nav\.js\?v=abc123">/);
  assert.match(drill, /<link rel="preload" as="script" href="site-nav\.js\?v=abc123"><\/head>/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'privacy.html'), 'utf8'), /site-nav\.js/);
  assert.match(first, /1 个页面/);

  const second = execFileSync('python3', [SCRIPT, dir], { encoding: 'utf8' });
  assert.match(second, /0 个页面/);
  assert.strictEqual((drill.match(/site-nav\.js\?v=abc123/g) || []).length, 2);
});
