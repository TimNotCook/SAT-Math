/* 死代码守卫的回归测试：机检「废代码」不许再长回来。
 *
 * 守三件可证明的事（详见 tools/dead_code_guard.mjs 头部注释）：
 *   1. CSS 自定义属性没有「定义了没人用」的；
 *   2. 根目录每个脚本都被页面 / SW / 动态加载字符串引用；
 *   3. 发布产物里没有孤儿脚本。
 * 另外断言体检脚本引用的口径本身没坏（能读到 styles.css、能数到 !important），
 * 否则守卫会在报表全 0 的情况下静默失效 —— 那比没有守卫更糟。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run() {
  const out = execFileSync(process.execPath, ['tools/dead_code_guard.mjs', '--json'], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(out);
}

test('死代码体检：没有未使用变量 / 孤立脚本 / 产物孤儿', () => {
  const r = run();
  assert.deepEqual(r.errors, [], '发现死代码：' + JSON.stringify(r.errors));
  assert.equal(r.ok, true);
  assert.equal(r.stats.unusedCssVars, 0);
  assert.equal(r.stats.orphanJs, 0);
  assert.equal(r.stats.siteOrphanJs, 0);
});

test('死代码体检查得到真东西（口径没空转）', () => {
  const r = run();
  assert.ok(r.stats.cssVars > 100, 'CSS 变量只数到 ' + r.stats.cssVars + ' 个，解析口径可能坏了');
  assert.ok(r.stats.rootJs > 30, '根目录脚本只数到 ' + r.stats.rootJs + ' 个，解析口径可能坏了');
  assert.ok(r.stats.htmlClasses > 100, 'HTML class 只数到 ' + r.stats.htmlClasses + ' 个');
  assert.ok(r.stats.importantTotal > 3000, '!important 只数到 ' + r.stats.importantTotal + ' 条');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.length > 300000, 'styles.css 读到的体积不对：' + css.length);
  assert.ok(r.warns.length <= 0, 'HTML 里有没人认识的 class（可能是死标记）：' + JSON.stringify(r.warns));
});

test('样式守卫的 !important 预算已收紧到实测值', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const total = (css.match(/!important/g) || []).length;
  const guard = fs.readFileSync(path.join(ROOT, 'tools/style_guard.mjs'), 'utf8');
  const budget = [...guard.matchAll(/'(?:app|bluebook|glass|site-chrome|feedback-box|exam-footer)\.css':\s*(\d+)/g)]
    .reduce((a, m) => a + Number(m[1]), 0);
  assert.ok(budget >= total, `预算 ${budget} 低于实测 ${total}`);
  assert.ok(budget - total <= 60, `预算留白 ${budget - total} 条太多，回涨空间又开了`);
});
