/* 06-004 / 06-008：发布必须经过 PR；回滚不能整树覆盖。
 * 这两个是发布流程 P0，不是页面功能；用静态守卫防止后续工作流又被改回直推/read-tree。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const deploy = fs.readFileSync(path.join(ROOT, '.github/workflows/pages-deploy.yml'), 'utf8');
const rollback = fs.readFileSync(path.join(ROOT, '.github/workflows/rollback.yml'), 'utf8');
const rbTool = fs.readFileSync(path.join(ROOT, 'tools/rollback_runtime.py'), 'utf8');

test('06-004：pages-deploy 支持 PR 预检，并在 push 时拒绝非 PR 提交', () => {
  assert.match(deploy, /pull_request:/, 'pages-deploy 没在 PR 上跑测试');
  assert.match(deploy, /发布必须来自已合并 PR/, '缺少 PR 来源门禁');
  assert.match(deploy, /commits\/\$\{GITHUB_SHA\}\/pulls/, 'PR 来源门禁没查 commit 关联 PR');
  assert.match(deploy, /github\.event_name == 'push'/, 'PR 触发时没有跳过部署');
});

test('06-008：rollback 只恢复运行时文件，不再 read-tree 整树覆盖', () => {
  assert.ok(!rollback.includes('read-tree'), 'rollback 仍在整树覆盖');
  assert.match(rollback, /rollback_runtime\.py/, 'rollback 没接运行时回滚工具');
  assert.match(rbTool, /\.github/, '回滚工具应显式说明保护 CI 目录');
  assert.match(rbTool, /RUNTIME_DIRS/, '回滚工具缺少运行时目录白名单');
  assert.match(rollback, /gh workflow run pages-deploy\.yml --ref "\$BRANCH"/,
    'GITHUB_TOKEN 建的 PR 不触发 pull_request，回滚必须手动 dispatch test');
  assert.ok(!rollback.includes('gh run list -w pages-deploy.yml --branch'),
    'gh run list 没有 --branch 参数，必须按 headBranch 过滤');
  const lines = rollback.split('\n');
  const broken = [];
  lines.forEach((line, i) => {
    if (line.indexOf('echo "') < 0) return;
    const quotes = (line.match(/(^|[^\\])"/g) || []).length;
    if (quotes % 2) broken.push((i + 1) + ': ' + line.trim());
  });
  assert.deepStrictEqual(broken, [], 'echo 行引号不闭合：' + broken.join(' | '));
  assert.match(rollback, /echo "回滚目标：\$TARGET"/, '回滚目标日志行仍缺闭合引号');
});
