/* 推送闸自己不能是 bug 源：tools/preflight.mjs 把每个 js 抽到 tmp 再 node --check，
   临时文件名曾经只有 "preflight-<file>" 一段。两个 preflight 并行时（本机手动跑 +
   push 的 pre-push hook，或者两条会话同时推同一个仓库——本项目常态），先跑完的那个
   会 unlink 掉同名临时文件，另一个的 node --check 立刻 Cannot find module，
   把一次干净的推送挡下来（实测 19~20 条假红）。
   锁两件事：文件名必须带进程号；两个实例并行都要 0 退出。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'tools', 'preflight.mjs'), 'utf8');

function runOne() {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'preflight.mjs')], {
      cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, err }));
  });
}

test('preflight 临时文件名带进程号，不与并行实例撞名', () => {
  assert.match(SRC, /process\.pid/);
  assert.doesNotMatch(SRC, /'preflight-' \+ f\.replace/);
});

test('两个 preflight 并行都通过（不再误报 Cannot find module）', async () => {
  const [a, b] = await Promise.all([runOne(), runOne()]);
  assert.strictEqual(a.code, 0, a.err.slice(0, 200));
  assert.strictEqual(b.code, 0, b.err.slice(0, 200));
  assert.doesNotMatch(a.err, /Cannot find module/);
  assert.doesNotMatch(b.err, /Cannot find module/);
});
