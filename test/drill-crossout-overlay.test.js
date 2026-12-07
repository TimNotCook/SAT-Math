/* 49 轮：浮层打开时 Shift+1..4 仍会划掉背后题目的选项并落盘。
   这里直接执行 drill.js 里的 blockingLayerOpen，验证浮层状态判断本身，
   再锁住它必须出现在取当前题之前。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'drill.js'), 'utf8');
const match = SRC.match(/  function blockingLayerOpen\(\) \{[\s\S]*?\n  \}/);
assert.ok(match, 'drill.js 里找不到 blockingLayerOpen');

const makeGuard = new Function('document', 'return (' + match[0].trim() + ')();');

function fakeDoc({ scratch = false, found = null, throws = false } = {}) {
  return {
    body: { classList: { contains: (name) => scratch && name === 'scratch-on' } },
    querySelector(selector) {
      if (throws) throw new Error('bad selector');
      fakeDoc.lastSelector = selector;
      return found;
    },
  };
}

test('草稿板打开时，划掉快捷键被拦住', () => {
  assert.strictEqual(makeGuard(fakeDoc({ scratch: true })), true);
});

test('任一半层可见时，划掉快捷键被拦住', () => {
  assert.strictEqual(makeGuard(fakeDoc({ found: {} })), true);
});

test('没有浮层时快捷键照常可用', () => {
  assert.strictEqual(makeGuard(fakeDoc()), false);
});

test('浮层选择器覆盖题号导航/设置/意见箱/公式/计算器/图片导入/草稿遮罩', () => {
  makeGuard(fakeDoc());
  const selector = fakeDoc.lastSelector;
  for (const token of [
    '#questionNav:not([hidden])',
    '#fbPanel[data-open="1"]',
    '.td-acct-layer[data-open="1"]',
    '.bb-modal-layer:not([hidden])',
    '.bb-calc-panel:not([hidden])',
    '#imgImportPanel:not([hidden])',
    '#mwMask:not([hidden])',
  ]) {
    assert.ok(selector.includes(token), '浮层选择器漏了 ' + token);
  }
});

test('题号导航打开时，划掉快捷键被拦住', () => {
  assert.strictEqual(makeGuard(fakeDoc({ found: {} })), true);
});

test('浮层查询本身出错时不让整页键盘失效', () => {
  assert.strictEqual(makeGuard(fakeDoc({ throws: true })), false);
});

test('先判浮层，再取当前题', () => {
  const guard = SRC.indexOf('if (blockingLayerOpen()) return;');
  assert.ok(guard > 0, '快捷键处理里没有浮层早退');
  const question = SRC.indexOf('var q = currentQuestion();', guard);
  assert.ok(question > guard, '先取了当前题才判浮层，仍可能改到背后答案');
});
