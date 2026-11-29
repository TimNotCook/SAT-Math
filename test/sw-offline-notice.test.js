/* SW 离线兜底的约定（防上游整体重写把兜底删掉）：
 *   1) 未缓存的页面不能拿别的页面顶包 —— 必须有 offlineNotice() 明确说"还没有离线副本"
 *   2) index.html 离线回退 drill.html（index 只是跳转页，回退到它等于白屏）
 *   3) 做题/模考/错题页离线回退自身
 * 实证：断网后做题页能正常出题；从未打开过的页面给提示页而不是空白。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

test('未缓存页面给离线说明，不拿别的页面顶包', () => {
  assert.match(SRC, /function offlineNotice\(\)/);
  assert.match(SRC, /还没有离线副本/);
  assert.match(SRC, /return m \|\| offlineNotice\(\)/);
});

test('index 离线回退 drill，drill/exam/wrong 回退自身，history/jiangyi 不回退他页', () => {
  assert.match(SRC, /page === 'index\.html' \? 'drill\.html' : page/);
  assert.match(SRC, /page === 'drill\.html'/);
  assert.match(SRC, /page === 'exam\.html'/);
  assert.match(SRC, /page === 'wrong\.html'/);
  const navBlock = SRC.split("req.mode === 'navigate'")[1].split('return;')[0];
  assert.ok(!/history\.html/.test(navBlock), 'history 不应出现在导航回退清单里（它靠 offlineNotice 说明）');
});
