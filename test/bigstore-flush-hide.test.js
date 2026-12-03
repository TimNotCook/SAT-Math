/* 03-012：页面隐藏/回收前必须主动 flush BigStore，不能只等下一次写。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'big-store.js'), 'utf8');

test('隐藏/卸载事件触发 flush，并记录完成状态', () => {
  assert.match(SRC, /function flushOnHide\(reason\)/, '缺少隐藏时 flush 的收口函数');
  assert.match(SRC, /global\.TD_BIG\.flush\(\)/, 'flushOnHide 没有调用 BigStore.flush');
  assert.match(SRC, /document\.addEventListener\('visibilitychange'[\s\S]{0,160}?visibilityState === 'hidden'[\s\S]{0,80}?flushOnHide/, 'visibilitychange(hidden) 没有 flush');
  assert.match(SRC, /addEventListener\('pagehide'[\s\S]{0,80}?flushOnHide\('pagehide'\)/, 'pagehide 没有 flush');
  assert.match(SRC, /lastFlushAt/, '没有记录上次 flush 时间');
});
