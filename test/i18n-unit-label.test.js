'use strict';
/* 2026-12-08：错题本「手工记一道错题」的板块下拉里，英文界面
   L1/L2/L3 三项仍是「单元精编原题组 · 讲义 / 自测卷」。
   数据层带 L 编号前缀，词典只收不带前缀的串；这里直接调用 i18n.t
   锁住带前缀路径，避免以后补词典时又只补整串。 */
const test = require('node:test');
const assert = require('node:assert');
const i18n = require('../i18n.js');

test('单元板块名带 L 编号时也翻成英文', () => {
  for (const n of ['L1', 'L2', 'L3']) {
    assert.strictEqual(
      i18n.t(n + ' 单元精编原题组 · 讲义 / 自测卷'),
      n + ' Unit problem set · lecture / self-test',
      n + ' 板块名在英文界面又退回中文'
    );
  }
  assert.strictEqual(i18n.t('单元精编原题组'), 'Unit problem set');
  assert.strictEqual(i18n.t('讲义 / 自测卷'), 'lecture / self-test');
});
