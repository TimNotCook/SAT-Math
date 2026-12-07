/* test/exam-boot-guard.test.js — 守住「题库加载失败兜底」不被并发改动冲掉
 *
 * 背景：exam.html 里那段「保险：核心脚本」兜底曾经修好上线过一次，
 * 之后被别的分支整体重写 exam.html 时抹掉了（线上真的回退成 Start 点不动的死页）。
 * 纯样式/文案改动不应该动这段逻辑，所以把它固化成断言，谁删谁 CI 红。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');

test('exam.html 保留题库加载失败兜底', () => {
  assert.match(html, /bootCheck/, 'bootCheck 体检函数不见了');
  assert.match(html, /TD_BANK/, '兜底应检查 TD_BANK.questions 是否为空');
  assert.match(html, /tdsat_boot_retry_v1/, '单次自动重载的 sessionStorage 标记不见了');
  assert.match(html, /Reload/, 'Start 在兜底态应换成 Reload');
  /* 12s 独立复查：load 事件在弱网下可能永不触发，必须还有定时复查 */
  assert.match(html, /setTimeout\([\s\S]{0,80}?bootCheck[\s\S]{0,40}?12000\)/, '12 秒定时复查不见了');
  /* 正常态要清标记，否则下一次真故障不会自动重试（key 是变量，匹配 removeItem 调用即可） */
  assert.match(html, /removeItem\(/, '正常态清除重试标记的逻辑不见了');
  /* BigStore 异步注入业务脚本，load 可能早于 exam.js：先缓冲两拍再判故障 */
  assert.match(html, /bootGrace/, '缺 BigStore 注入期的缓冲，模考开场会误报判分脚本没加载');
  /* 缓冲复查必须强制绕过 __tdBootChecked，否则第一次 12s 已把标记置 1，
     内部 setTimeout(bootCheck,1200) 会立刻 return，重载/Reload 永远不执行。 */
  assert.match(html, /setTimeout\(function \(\) \{ bootCheck\(true\); \}, 1200\)/, '缓冲复查没接上（或被启动标记挡死）');
  /* 弱网下页面还在 loading 时不能自动 reload 掐断下载；必须先等 load。 */
  assert.match(html, /document\.readyState !== 'complete'/, '缺少「页面还在加载就不要 reload」的保护');
  assert.match(html, /bootWait/, '缺少加载宽限计数，弱网会被误判成故障');
  /* alias 是组卷去重的数据源；它没在 exam-core 前加载时 dedupeAliasCopies
     会读到空对象并静默失效，卷面继续出现同题干正副本。 */
  const aliases = html.match(/<script[^>]+src="data\/aliases\.js[^"]*"/);
  const core = html.match(/<script[^>]+src="exam-core\.js[^"]*"/);
  assert.ok(aliases, '模考页没有加载 data/aliases.js，组卷去重会静默失效');
  assert.ok(core, '模考页没有加载 exam-core.js');
  assert.ok(html.indexOf(aliases[0]) < html.indexOf(core[0]),
    'aliases.js 必须在 exam-core.js 之前加载，否则组卷时 TD_ALIAS 还是 undefined');
});
