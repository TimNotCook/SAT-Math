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

test('06-009 部署前在 CI 内重算资源哈希，不再要求提交生成行', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'pages-deploy.yml'), 'utf8');
  assert.match(s, /python3 bump_assets\.py/, '部署前没有重算资源版本');
  assert.doesNotMatch(s, /git diff --quiet/, '仍在拒绝 CI 自动生成的版本行，会和移动中的 main 反复冲突');
  assert.match(s, /git diff --stat/, '没有留下版本同步的可审计输出');
});

test('06-007 回滚可自动选上一份成功发布，不强制人工 SHA', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'rollback.yml'), 'utf8');
  assert.match(s, /required: false/, 'target_sha 仍是必填');
  assert.match(s, /gh run list -w pages-deploy\.yml -s success/, '没有自动解析上一份成功发布');
  assert.match(s, /TARGET=\$TARGET/, '解析结果没有写回环境');
});
