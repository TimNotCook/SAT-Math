// 冷加载「自己闪一下」的回归闸：boot-skeleton 不允许在卡住时自动整页刷新。
// 2026-12-07 实测：弱网首次冷加载会 location.reload() 一次，正在读的骨架、
// 草稿板上已经写下的字全被抹掉，刷新本身还要再吃一遍 1.5s 的文档延迟。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('boot-skeleton 卡住时不再自动刷新整页', () => {
  const js = read('boot-skeleton.js');
  const code = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const hits = code.match(/location\.reload\(\)/g) || [];
  assert.equal(hits.length, 1, 'location.reload() 只允许留在一处：用户点「重新加载」按钮');
  assert.match(js, /b\.addEventListener\('click', function \(\) \{ location\.reload\(\); \}\)/,
    '唯一剩下的刷新必须挂在用户点击上');
  assert.doesNotMatch(js, /正在自动重新载入/, '到点自动重载的提示文案必须一起消失');
});

test('卡住的兜底是软重试 + 手动按钮', () => {
  const js = read('boot-skeleton.js');
  assert.match(js, /function softRetry\(\)/, '缺少软重试');
  assert.match(js, /failedSrc\.push\(t\.src\)/, '软重试只能针对真的报过错的脚本');
  assert.match(js, /if \(n >= 3 \|\| seen\[u\]\)/, '软重试要有次数上限且去重，避免重复执行');
});

test('账号脚本不在首屏窗口里无条件加载', () => {
  const js = read('big-store.js');
  assert.match(js, /requestIdleCallback\(go, \{ timeout: 2500 \}\)/, '账号脚本要等浏览器空闲');
  assert.match(js, /conn\.saveData === true/, '省流量模式要等用户交互');
  assert.doesNotMatch(js, /setTimeout\(go, 1200\)/, '不能一就绪就 1.2 秒无条件拉 121KB 的账号脚本');
});
