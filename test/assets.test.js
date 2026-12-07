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
import { existsSync, readFileSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('静态自检：资源引用 / 版本令牌 / 题库一致性', () => {
  const r = spawnSync(process.execPath, ['tools/verify_assets.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  assert.match(r.stdout, /PASS\s+静态自检全绿/);
  /* 旧 favicon.ico 已无页面/清单引用，统一由带 type/sizes 的 PNG 提供；
     这里只校验 PNG 存在且签名正确，防止再次把根回退文件当唯一图标。 */
  const icon = resolve(ROOT, 'icons/favicon-32.png');
  assert.ok(existsSync(icon), '缺少 icons/favicon-32.png');
  assert.deepEqual([...readFileSync(icon).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'favicon-32.png 不是合法 PNG');
});
