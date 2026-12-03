/* 06-001/003：Pages 部署不得只跑三个测试文件，preflight 必须进部署门禁。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'pages-deploy.yml'), 'utf8');

test('pages-deploy 跑全量测试', () => {
  assert.match(s, /node --test test\/\*\.test\.js/, '部署前没有跑全量测试');
  assert.ok(!/node --test test\/conflict-markers\.test\.js test\/version-sync/.test(s), '仍只跑固定的三个测试文件');
});
test('pages-deploy 跑 preflight', () => {
  assert.match(s, /node tools\/preflight\.mjs/, '部署前没有跑 preflight');
});
