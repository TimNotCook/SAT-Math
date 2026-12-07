/* 50 轮：考试页只修了 drill 的浮层，公式参考/题号导航打开时
   Shift+1..4 仍会划掉遮罩后的选项并落盘。这里执行 exam.js 的
   blockingLayerOpen，锁住浮层选择和“先判层、后取题”的顺序。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');
const match = SRC.match(/  function blockingLayerOpen\(\) \{[\s\S]*?\n  \}/);
assert.ok(match, 'exam.js 里找不到 blockingLayerOpen');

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

test('考试页草稿板打开时，划掉快捷键被拦住', () => {
  assert.strictEqual(makeGuard(fakeDoc({ scratch: true })), true);
});

test('考试页任一半层可见时，划掉快捷键被拦住', () => {
  assert.strictEqual(makeGuard(fakeDoc({ found: {} })), true);
});

test('考试页没有浮层时快捷键照常可用', () => {
  assert.strictEqual(makeGuard(fakeDoc()), false);
});

test('考试页浮层选择器覆盖题号导航/设置/意见箱/公式/计算器/图片导入/草稿遮罩', () => {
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
    assert.ok(selector.includes(token), '考试页浮层选择器漏了 ' + token);
  }
});

test('考试页先判浮层，再取当前题与按键', () => {
  const guard = SRC.indexOf('if (blockingLayerOpen()) return;');
  assert.ok(guard > 0, '考试页快捷键处理里没有浮层早退');
  const question = SRC.indexOf('const q = curQ();', guard);
  const letter = SRC.indexOf('const letter = window.TD_CROSSOUT', guard);
  assert.ok(question > guard && letter > guard, '先取题或先解析按键才判浮层，仍可能改到背后答案');
});

test('考试页浮层查询本身出错时不让整页键盘失效', () => {
  assert.strictEqual(makeGuard(fakeDoc({ throws: true })), false);
});
