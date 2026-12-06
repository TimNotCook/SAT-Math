const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'bump_assets.py'), 'utf8');

test('构建清单里的每个文件都真实存在', () => {
  const names = [...SRC.matchAll(/'([^']+\.(?:js|css|json|html|webmanifest))'/g)].map((m) => m[1]);
  assert.ok(names.length > 20, '没有从 bump_assets.py 解析到文件清单');
  for (const name of new Set(names)) {
    assert.ok(fs.existsSync(path.join(ROOT, name)), `${name} 在构建清单里，但仓库里没有`);
  }
});
