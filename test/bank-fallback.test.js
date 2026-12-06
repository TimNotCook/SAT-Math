const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'bank-fallback.js'), 'utf8');

function run(win) {
  const out = [];
  const ctx = {
    window: win,
    document: { write(s) { out.push(s); } },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return out.map((s) => (/src="([^"]+)"/.exec(s) || [])[1])
    .filter(Boolean)
    .map((s) => s.replace(/\?v=[^&]*&retry=\d+$/, '').replace(/&retry=\d+$/, '').replace(/\?v=[^&]*$/, ''));
}

test('题库兜底只补缺失分片，不再写发布版不存在的整册 questions.js', () => {
  const got = run({
    __TD_BANK_V: 'abc', __TD_UNITS_TOTAL: 4,
    TD_BANK: { units: [{}] }, __TD_BANK_NEED: [1, 2], __TD_BANK_FULL: [1],
    __TD_TEXT_NEED: [1], __TD_TEXT_UNITS: [], __TD_FIG_NEED: [1], __TD_FIG_UNITS: [1],
  });
  assert.deepStrictEqual(got, ['data/bank/u2.js', 'data/bank/t1.js']);
  assert.ok(!got.some((x) => /questions\.js/.test(x)), '不能引用已删除的整册');
});

test('meta 都没到货时补源整册三件，源码直开与构建兜底都不白屏', () => {
  const got = run({ __TD_BANK_V: 'abc', __TD_UNITS_TOTAL: 4, __TD_BANK_NEED: [], __TD_BANK_FULL: [] });
  assert.deepStrictEqual(got, ['data/questions.js', 'data/text.js', 'data/figures.js']);
});
