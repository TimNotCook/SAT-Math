const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

test('仓库不跟踪 node_modules（禁止绝对临时路径符号链接入库）', (t) => {
  if (!fs.existsSync(path.join(ROOT, '.git'))) return t.skip('not a git checkout');
  const out = execFileSync('git', ['ls-files', 'node_modules'], { cwd: ROOT, encoding: 'utf8' }).trim();
  assert.equal(out, '', 'node_modules 被误提交；它会固化某台机器的 /tmp 路径并破坏新克隆');
});

test('.gitignore 明确忽略 node_modules', () => {
  const s = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(s, /^node_modules\/$/m);
});
