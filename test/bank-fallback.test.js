/* 题库分片兜底：只补失败的那几片，不能引用发布版已删除的整册。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'bank-fallback.js'), 'utf8');

function run(win) {
  const out = [];
  const ctx = { window: win, document: { write(s) { out.push(s); } } };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return out.map((s) => (/src="([^"]+)"/.exec(s) || [])[1])
    .filter(Boolean)
    .map((s) => s.replace(/\?v=[^&]*&retry=\d+$/, '').replace(/&retry=\d+$/, '').replace(/\?v=[^&]*$/, ''));
}

function runWithDoc(win, document) {
  const ctx = { window: win, document };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
}

test('只重试缺失的 u/t/f 分片，不请求整册', () => {
  const got = run({
    __TD_BANK_V: 'abc',
    TD_BANK: { units: [{}] }, __TD_BANK_NEED: [1, 2], __TD_BANK_FULL: [1],
    __TD_TEXT_NEED: [1], __TD_TEXT_UNITS: [], __TD_FIG_NEED: [1], __TD_FIG_UNITS: [1],
  });
  assert.deepStrictEqual(got, ['data/bank/u2.js', 'data/bank/t1.js']);
});

test('meta 丢失时补 meta 和它欠的分片，不碰已删的整册', () => {
  const got = run({
    __TD_BANK_V: 'abc', __TD_BANK_NEED: [1], __TD_BANK_FULL: [],
    __TD_TEXT_NEED: [1], __TD_TEXT_UNITS: [],
    __TD_FIG_NEED: [1], __TD_FIG_UNITS: [],
  });
  assert.deepStrictEqual(got, [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
  ]);
  assert.ok(!got.includes('data/questions.js'), '兜底又去请求发布版不存在的整册');
});

test('讲义题库缺片时只重试 data/jiangyi.js', () => {
  const got = run({
    __TD_BANK_V: 'abc', __TD_JY_NEED: 1,
    TD_BANK: { units: [{}] }, __TD_BANK_NEED: [], __TD_BANK_FULL: [],
    __TD_TEXT_NEED: [], __TD_FIG_NEED: [],
  });
  assert.deepStrictEqual(got, ['data/jiangyi.js']);
});

test('补片脚本执行后会在 DOMContentLoaded 再过滤一次退役题', () => {
  let listener = null, pruned = 0;
  const win = {
    __TD_BANK_V: 'abc',
    TD_BANK: { units: [{}] }, __TD_BANK_NEED: [], __TD_BANK_FULL: [],
    __TD_TEXT_NEED: [], __TD_FIG_NEED: [],
    TD_PRUNE_BANK() { pruned++; },
  };
  const document = {
    readyState: 'loading',
    write() {},
    addEventListener(type, fn) { if (type === 'DOMContentLoaded') listener = fn; },
  };
  runWithDoc(win, document);
  assert.equal(pruned, 1, '兜底脚本应先做一次同步过滤');
  assert.equal(typeof listener, 'function');
  listener();
  assert.equal(pruned, 2, '补片执行完必须再过滤一次，否则退役题会回到抽题池');
});
