/* 06-002：三条补丁工作流不得再让测试失败后继续推 main。
   06-005/006：补丁若触碰 sw.js 或账号面板基线，必须在自动提交前阻断。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FILES = ['apply-owner-patch.yml', 'apply-owner.yml', 'apply-patch.yml'];
const read = f => fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8');

for (const f of FILES) {
  test(`${f}: 测试失败必须阻断提交，不得 continue-on-error`, () => {
    const s = read(f);
    assert.ok(!/continue-on-error\s*:\s*true/.test(s), `${f} 仍允许测试失败后继续`);
    assert.match(s, /node --test test\/\*\.test\.js/, `${f} 没有跑全量测试`);
    assert.match(s, /node tools\/preflight\.mjs/, `${f} 没有跑 preflight`);
  });

  test(`${f}: 受保护文件被补丁触碰时必须阻断`, () => {
    const s = read(f);
    assert.match(s, /git diff --name-only HEAD/, `${f} 没有检查补丁改了哪些文件`);
    for (const protectedFile of ['sw.js', 'cloud-account.js', 'test/boot-shield.test.js', 'test/visual-mobile-polish.test.js']) {
      assert.ok(s.includes(protectedFile), `${f} 的保护清单缺少 ${protectedFile}`);
    }
  });
}

test('补丁工作流不得用 -X ours 静默吞掉他人改动', () => {
  for (const f of FILES) {
    assert.ok(!/-X ours/.test(read(f)), `${f} 仍用 -X ours 解决冲突`);
  }
});
