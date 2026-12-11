'use strict';
/* 模块二路由样本只算题库里还找得到的题；已下架题不能被当成答错计入。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'exam.js');

function runModule2Path(S, byId, C) {
  const ctx = h.runSource([
    h.balancedBlock(src, 'function module2Path()'),
    'globalThis.module2Path = module2Path;',
  ].join('\n'), { S, byId, C }, 'exam-module2-path.js');
  return ctx.module2Path();
}

test('缺失题从 gradeable 样本剔除，路由按可判题数缩放', () => {
  const S = {
    m1Size: 2,
    paper: [{ id: 'q1', uid: 'a1' }, { id: 'qX', uid: 'a2' }],
    answers: { a1: { v: 2 }, a2: { v: '' } },
    routing: null,
  };
  const byId = (id) => (id === 'q1' ? { id } : null);
  const C = { grade: (q, v) => v === 2, routeModule2: (scaled) => (scaled > 1 ? 'hard' : 'easy') };

  const path = runModule2Path(S, byId, C);

  assert.equal(path, 'hard');
  assert.equal(S.routing.missing, 1);
  assert.equal(S.routing.gradeable, 1);
  assert.equal(S.routing.correct, 1);
  assert.equal(S.routing.scaled, 2);
});

test('没有可判题时不按 0 正确率误路由', () => {
  const S = {
    m1Size: 2,
    paper: [{ id: 'qX', uid: 'a1' }, { id: 'qY', uid: 'a2' }],
    answers: { a1: { v: 2 }, a2: { v: 1 } },
    routing: null,
  };
  const byId = () => null;
  const C = { grade: () => true, routeModule2: (scaled) => `scaled-${scaled}` };

  const path = runModule2Path(S, byId, C);

  assert.equal(path, 'scaled-2');
  assert.equal(S.routing.gradeable, 0);
  assert.equal(S.routing.missing, 2);
  assert.equal(S.routing.scaled, 2);
});
