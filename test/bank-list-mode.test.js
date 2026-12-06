const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'bank-loader.js'), 'utf8');

function written(pathname, search, storage) {
  const out = [];
  const ctx = {
    location: { pathname, search },
    document: {
      currentScript: { src: 'bank-loader.js?v=abc123' },
      write(s) { out.push(s); }
    },
    window: {}
  };
  if (storage) ctx.localStorage = storage;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return out.map((s) => (/"([^"]+)"/.exec(s) || [])[1]).filter(Boolean).map((s) => s.replace(/\?v=.*$/, ''));
}

test('练习目录首屏只拉目录壳，不拉整册题库', () => {
  for (const search of ['', '?board=special', '?board=jiangyi']) {
    assert.deepStrictEqual(
      written('/drill.html', search),
      ['data/bank/meta.js', 'data/bank/c1.js', 'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js', 'bank-fallback.js'],
      '目录首屏不应拉 u/t 分片：' + search
    );
  }
});

test('unit 与 sec 打架时以 sec 为准：旧收藏链接不能拉到错册子', () => {
  /* 以前 unit 参数优先，?unit=1&sec=3.3 会载入 u1/t1，3.3 的题干和选项全空。 */
  assert.deepStrictEqual(
    written('/drill.html', '?unit=1&sec=3.3&i=1'),
    ['data/bank/meta.js', 'data/bank/u3.js', 'data/bank/t3.js', 'data/bank/f3.js', 'bank-fallback.js']
  );
  assert.deepStrictEqual(
    written('/drill.html', '?unit=4&sec=1.1&i=1'),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js']
  );
});

test('点进具体板块后才拉当前单元完整题', () => {
  assert.deepStrictEqual(
    written('/drill.html', '?unit=1&sec=1.1&i=1'),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js'],
    '直接做题不需要其它单元的目录壳；退出会重新导航到落地页再拉'
  );
  assert.deepStrictEqual(
    written('/drill.html', '?board=unit&unit=1'),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js',
      'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js'],
    '落地页仍要目录壳，不能顺手删掉'
  );
});

function fakeStorage(map) {
  const keys = Object.keys(map);
  return {
    length: keys.length,
    key(i) { return keys[i] || null; },
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; }
  };
}

test('错题页按原生单元索引只拉有错题的单元', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [1], answered: [1] })
  }));
  assert.deepStrictEqual(out, [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js', 'bank-fallback.js'
  ]);
});

test('错题页明确没有错题时只拉 meta', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [], answered: [] })
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'bank-fallback.js']);
});

test('错题页只有讲义作答时只多拉讲义题库，不拉数学分片', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [], answered: [], jy: 1 })
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'data/jiangyi.js', 'bank-fallback.js']);
});

test('错题页同时有数学错题和讲义作答时两套题库都只拉用到的那片', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [1], answered: [1], jy: 1 })
  }));
  assert.deepStrictEqual(out, [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js', 'data/jiangyi.js',
    'bank-fallback.js'
  ]);
});

test('错题页没有 hint 但主状态为空时只拉 meta，不再为 0 条错题拖全册', () => {
  assert.deepStrictEqual(written('/wrong.html', '', fakeStorage({ tdsat_app_v1: '{"sections":{}}' })),
    ['data/bank/meta.js', 'bank-fallback.js']);
});

test('错题页没有 hint 时按主状态题号只拉真有错题的单元', () => {
  const state = JSON.stringify({ sections: { L1: {
    answers: { 'U1-01': { v: 'A', correct: false } },
    wrongLog: { 'U1-01': 1 }
  } } });
  assert.deepStrictEqual(written('/wrong.html', '', fakeStorage({ tdsat_app_v1: state })), [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/bank/c2.js', 'data/bank/c3.js', 'data/bank/c4.js', 'bank-fallback.js'
  ]);
});

test('错题页没有 hint 时按主状态里的多个单元分别取片', () => {
  const state = JSON.stringify({ sections: { L1: {
    answers: { 'U1-01': { v: 'A', correct: false } },
    wrongLog: { 'U1-01': 1 }
  }, '4.5.TD': {
    answers: { 'TD-41-01': { v: 'B', correct: false } }
  } } });
  assert.deepStrictEqual(written('/wrong.html', '', fakeStorage({ tdsat_app_v1: state })), [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/bank/u4.js', 'data/bank/t4.js', 'data/bank/f4.js',
    'data/bank/c2.js', 'data/bank/c3.js', 'bank-fallback.js'
  ]);
});

test('错题页没有 hint 且题号无法归类时仍退回全册，避免漏卡', () => {
  const state = JSON.stringify({ sections: { '1.1': {
    answers: { 'ZZZ-01': { v: 'B', correct: false } }
  } } });
  const full = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js',
    'data/bank/t1.js', 'data/bank/t2.js', 'data/bank/t3.js', 'data/bank/t4.js',
    'data/bank/f1.js', 'data/bank/f2.js', 'data/bank/f3.js', 'data/bank/f4.js', 'bank-fallback.js'];
  assert.deepStrictEqual(written('/wrong.html', '', fakeStorage({ tdsat_app_v1: state })), full);
});

test('只有导入错题时只拉导入匹配到的单元，不拖 4 册和讲义题库', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_imported_wrong_v1: JSON.stringify({ items: [
      { matchId: 'U1-01' }, { matchId: 'TD-41-01' }, { matchId: 'SP3-1' }
    ] })
  }));
  assert.deepStrictEqual(out, [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/bank/u3.js', 'data/bank/t3.js', 'data/bank/f3.js',
    'data/bank/u4.js', 'data/bank/t4.js', 'data/bank/f4.js', 'bank-fallback.js'
  ]);
});

test('导入错题没匹配到单元时只拿 meta，靠导入文本画卡', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_imported_wrong_v1: JSON.stringify({ items: [{ stem: 'no match' }] })
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'bank-fallback.js']);
});

test('导入错题同时有讲义作答时才额外拉讲义题库', () => {
  const out = written('/wrong.html', '', fakeStorage({
    tdsat_imported_wrong_v1: JSON.stringify({ items: [{ matchId: 'U1-01' }] }),
    tdsat_jiangyi_v1: JSON.stringify({ answers: { 'JY1-001': { v: 'B', correct: false } } })
  }));
  assert.deepStrictEqual(out, [
    'data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js',
    'data/jiangyi.js', 'bank-fallback.js'
  ]);
});

test('错题页没有 hint 也没有旧记录时先只拉 meta，等 app-core 补 hint 后重载', () => {
  const out = written('/wrong.html', '', fakeStorage({}));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'bank-fallback.js']);
});

const HIST_FULL = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js',
  'data/bank/t1.js', 'data/bank/t2.js', 'data/bank/t3.js', 'data/bank/t4.js', 'bank-fallback.js'];

test('localStorage 不可用时错题页/记录页/模考仍拉全册', () => {
  const full = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js',
    'data/bank/t1.js', 'data/bank/t2.js', 'data/bank/t3.js', 'data/bank/t4.js',
    'data/bank/f1.js', 'data/bank/f2.js', 'data/bank/f3.js', 'data/bank/f4.js', 'bank-fallback.js'];
  assert.deepStrictEqual(written('/wrong.html', '', null), full, '/wrong.html 无存储时没有作答可画，只拿全册数学题');
  assert.deepStrictEqual(written('/exam.html', '?mode=mock'), ['data/bank/meta.js', 'bank-fallback.js'],
    '模考开场页只拉 meta，全册由 exam.js 在点 Start 时按需拉');
  assert.deepStrictEqual(written('/exam.html', '?mode=mock&resume=1'), full,
    'resume=1 要直接恢复卷面，必须同步拿全册');
  assert.deepStrictEqual(written('/history.html', '', null), HIST_FULL, '记录页无存储时也要有题干');
});

test('记录页没有成绩时只拉 meta，t/f 一律不拉', () => {
  for (const raw of ['[]', '']) {
    assert.deepStrictEqual(
      written('/history.html', '', fakeStorage({ tdsat_exam_suite_results_v1: raw })),
      ['data/bank/meta.js', 'bank-fallback.js']
    );
  }
});

test('记录页按成绩明细的 unit 只拉涉及单元，不再整册', () => {
  const out = written('/history.html', '', fakeStorage({
    tdsat_exam_suite_results_v1: JSON.stringify([
      { mode: 'quiz', detail: [{ id: 'U1-01', unit: 1 }] }
    ])
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'bank-fallback.js']);
});

test('记录页跨单元成绩按明细拉多个单元', () => {
  const out = written('/history.html', '', fakeStorage({
    tdsat_exam_suite_results_v1: JSON.stringify([
      { mode: 'mock', detail: [{ id: 'U1-01', unit: 1 }, { id: 'TD-21-01', unit: 2 }, { id: 'SR-001', unit: 3 }] }
    ])
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/u2.js', 'data/bank/t2.js', 'data/bank/u3.js', 'data/bank/t3.js', 'bank-fallback.js']);
});

test('记录页旧成绩没有 unit 时回退全册，避免半截题干', () => {
  const out = written('/history.html', '', fakeStorage({
    tdsat_exam_suite_results_v1: JSON.stringify([
      { mode: 'quiz', detail: [{ id: 'U1-01' }] }
    ])
  }));
  assert.deepStrictEqual(out, HIST_FULL);
});

test('记录页只有讲义成绩时只拉 meta，由记录页按需补讲义题库', () => {
  const out = written('/history.html', '', fakeStorage({
    tdsat_exam_suite_results_v1: JSON.stringify([
      { mode: 'jiangyi', detail: [{ id: 'JY1-001', unit: 1 }] }
    ])
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'bank-fallback.js']);
});

test('旧深链没有 unit 但有 sec 时只拉当前单元', () => {
  assert.deepStrictEqual(
    written('/drill.html', '?sec=1.1'),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js']
  );
});

test('旧编号 sec=L1 无法判断单元时仍回全册，避免半截题库', () => {
  const out = written('/drill.html', '?sec=L1');
  assert.ok(out.includes('data/bank/u1.js') && out.includes('data/bank/f4.js'), '无法判断单元必须全量兜底');
});

test('错题页不再静态加载 110KB 的讲义题库，必须由 student hint 触发', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'wrong.html'), 'utf8');
  assert.ok(!/<script[^>]+src=["']data\/jiangyi\.js/i.test(html),
    'wrong.html 又把 data/jiangyi.js 写回静态标签了；没有讲义错题的用户会被拖 110KB');
});
