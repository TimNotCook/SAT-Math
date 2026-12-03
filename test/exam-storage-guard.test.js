/* 02-003：另一个标签页写来的会话必须先过 parseSession，坏形状不得灌进内存。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

test('storage 事件先校验，再 adopt', () => {
  assert.match(SRC, /const fixed = repairSaved\(cur\);/, 'storage 分支没有跑 repairSaved/parseSession');
  assert.match(SRC, /if \(fixed\.status !== 'ok'\)[\s\S]{0,260}?return;/, '坏存档没有被拒绝');
  assert.match(SRC, /const next = fixed\.session;/, '合法存档没有使用校验后的归一化副本');
});

test('坏存档不覆盖当前内存会话，并给用户可见提示', () => {
  assert.match(SRC, /忽略另一标签页的损坏会话/, '坏存档被静默吞掉，没有日志');
  assert.match(SRC, /另一标签页的存档已损坏，本页保持当前进度/, '坏存档没有用户可见提示');
  assert.ok(!/Object\.assign\(S, cur\)/.test(SRC), 'storage 分支仍在直接 Object.assign 原始 cur');
});
