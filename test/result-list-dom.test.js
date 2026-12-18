/* test/result-list-dom.test.js — 成绩页逐题回顾的取值降级
 *
 * 模板少一个 </div> 会让 44 条 rev-item 互相嵌套（390 档实测 scrollWidth 4236），
 * 那条模板形状仍留在 result-render-guard.test.js 里做静态守卫；
 * 这里只跑真实函数：safeNum / safeText / isRightFlag / isRec 喂坏形状看输出。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const h = require('./lib/source-runtime.js');
const X = require(resolve(ROOT, 'grade-explain.js'));

const js = h.readText(ROOT, 'exam.js');
/* isRec 那段箭头块一路写到 safeNum（中间夹着 flagKey / isTrueFlag），
   一次取整块即可，避免重复声明。 */
const api = h.runSource([
  h.arrowConstBlock(js, 'const isRec ='),
  h.arrowConstBlock(js, 'const isRightFlag ='),
  'globalThis.api = { isRec: isRec, safeText: safeText, safeNum: safeNum, isRightFlag: isRightFlag };',
].join('\n'), {}, 'result-list-dom.js').api;

test('safeNum 不把布尔/空串/Infinity 当数字', () => {
  assert.equal(api.safeNum(true), null, '布尔被 Number 成 1 秒/1 分');
  assert.equal(api.safeNum(false), null);
  assert.equal(api.safeNum(''), null, '空字符串被当成 0');
  assert.equal(api.safeNum('   '), null);
  assert.equal(api.safeNum(Infinity), null, 'Infinity 污染了统计');
  assert.equal(api.safeNum('abc'), null);
  assert.equal(api.safeNum(null), null);
  assert.equal(api.safeNum({}), null);
  assert.equal(api.safeNum(0), 0);
  assert.equal(api.safeNum('12'), 12);
  assert.equal(api.safeNum(3.5), 3.5);
});

test('safeText 不把布尔/对象写成 true/false 或 [object Object]', () => {
  assert.equal(api.safeText(true), '');
  assert.equal(api.safeText(false), '');
  assert.equal(api.safeText(null), '');
  assert.equal(api.safeText({ id: 'Q1' }), '', '对象被 String 成 [object Object]');
  assert.equal(api.safeText(['Q1']), '');
  assert.equal(api.safeText(0), '0');
  assert.equal(api.safeText('Q1'), 'Q1');
});

test('isRec 只认对象，数组/null 条目算幽灵记录', () => {
  assert.equal(api.isRec({ id: 'Q1' }), true);
  assert.equal(api.isRec([]), false, '数组条目被当成一条记录');
  assert.equal(api.isRec(['Q1']), false);
  assert.equal(api.isRec(null), false);
  assert.equal(api.isRec('Q1'), false);
  assert.equal(api.isRec(0), false);
});

test('correct 是字符串 "false"/"TRUE" 时按布尔语义判对错', () => {
  assert.equal(api.isRightFlag('false'), false, "'false' 是 truthy，整条错题会消失");
  assert.equal(api.isRightFlag(' TRUE '), true);
  assert.equal(api.isRightFlag(true), true);
  assert.equal(api.isRightFlag(1), true);
  assert.equal(api.isRightFlag('1'), true);
  assert.equal(api.isRightFlag(0), false);
  assert.equal(api.isRightFlag(null), false);

  /* 与成绩汇总口径对齐：一条 'false' + 一条 'TRUE' 记成 1 对 1 错 */
  const f = X.facts({ mode: 'quiz', total: 2, correct: 1, detail: [
    { id: 'Q1', correct: 'false', given: 'B' }, { id: 'Q2', correct: 'TRUE', given: 'A' },
  ] });
  assert.equal(f.correct, 1, "'false' 被当成答对了");
  assert.equal(f.wrong, 1, "'false' 那条没有算成错题");
});

test('成绩页 scaled / raw / total 的越界值不进统计', () => {
  for (const bad of [999, 0, -5, 555.5, 'abc', true]) {
    assert.equal(X.scaledOf({ estimate: { scaled: bad } }), null, 'scaled=' + String(bad) + ' 没被拦掉');
  }
  assert.equal(X.scaledOf({ estimate: { scaled: 740 } }), 740);
  assert.equal(X.scaledOf({ estimate: { scaled: '530' } }), 530);
  assert.equal(X.rawOf({ estimate: { raw: 999 } }), 44);
  assert.equal(X.rawOf({ estimate: { raw: -3 } }), 0);
  assert.equal(X.rawOf({ estimate: { raw: 3.7 } }), null, '小数原始分当坏值');
  assert.equal(X.rawOf({ estimate: { raw: 31 } }), 31);

  /* total 小于明细条数时按明细题数显示，不印成半张卷 */
  const d = Array.from({ length: 44 }, (_, i) => ({ id: 'Q' + i, correct: true }));
  const f = X.facts({ mode: 'mock', total: 22, correct: 22, detail: d });
  assert.equal(f.total, 44, 'total 没有以 detail 条数为下限，22/44 会被印成 22 题');
  assert.equal(f.correct, 22, 'correct 仍以记录写的为准');
  assert.equal(f.pct, 50);
});
