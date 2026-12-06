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
      '目录首屏不应拉 u/t/s 分片：' + search
    );
  }
});

test('点进具体板块后才拉当前单元完整题', () => {
  assert.deepStrictEqual(
    written('/drill.html', '?unit=1&sec=1.1&i=1'),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/s2.js', 'data/bank/s3.js', 'data/bank/s4.js',
      'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js']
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

test('错题页按单元索引只拉涉及单元；索引缺失/为空才拉全册', () => {
  const full = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js',
    'data/bank/t1.js', 'data/bank/t2.js', 'data/bank/t3.js', 'data/bank/t4.js',
    'data/bank/f1.js', 'data/bank/f2.js', 'data/bank/f3.js', 'data/bank/f4.js', 'bank-fallback.js'];
  /* 有明确错题单元时只拉那一片（题面 + 选项 + 题图），这是错题页 1.8MB 变几百 KB 的来源；
     漏网的单元由 wrong-page.js 在状态就绪后补片，不整页重载。 */
  assert.deepStrictEqual(
    written('/wrong.html', '', fakeStorage({ tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [1], answered: [1] }) })),
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js']
  );
  assert.deepStrictEqual(
    written('/wrong.html', '', fakeStorage({
      tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [2, 4], answered: [] })
    })),
    ['data/bank/meta.js', 'data/bank/u2.js', 'data/bank/t2.js', 'data/bank/f2.js',
      'data/bank/u4.js', 'data/bank/t4.js', 'data/bank/f4.js', 'bank-fallback.js']
  );
  /* 空索引 / 无索引 / 别的存储形态都不能成为「只拉 meta」的依据：那样会渲染出假的空错题本。 */
  for (const map of [
    { tdsat_units_hint_v1: JSON.stringify({ v: 1, wrong: [], answered: [] }) },
    {},
    { tdsat_app_v1: '{"sections":{}}' }
  ]) {
    assert.deepStrictEqual(written('/wrong.html', '', fakeStorage(map)), full,
      '索引缺失时必须拿全册：' + JSON.stringify(map));
  }
});

const HIST_FULL = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js', 'bank-fallback.js'];

test('localStorage 不可用时错题页/记录页/模考仍拉全册', () => {
  const full = ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'data/bank/u4.js',
    'data/bank/t1.js', 'data/bank/t2.js', 'data/bank/t3.js', 'data/bank/t4.js',
    'data/bank/f1.js', 'data/bank/f2.js', 'data/bank/f3.js', 'data/bank/f4.js', 'bank-fallback.js'];
  for (const [p, q] of [['/wrong.html', ''], ['/exam.html', '?mode=mock']]) {
    assert.deepStrictEqual(written(p, q), full, p + q + ' 必须拿全册');
  }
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
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'data/bank/u1.js', 'bank-fallback.js']);
});

test('记录页跨单元成绩按明细拉多个单元', () => {
  const out = written('/history.html', '', fakeStorage({
    tdsat_exam_suite_results_v1: JSON.stringify([
      { mode: 'mock', detail: [{ id: 'U1-01', unit: 1 }, { id: 'TD-21-01', unit: 2 }, { id: 'SR-001', unit: 3 }] }
    ])
  }));
  assert.deepStrictEqual(out, ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/u2.js', 'data/bank/u3.js', 'bank-fallback.js']);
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
    ['data/bank/meta.js', 'data/bank/u1.js', 'data/bank/s2.js', 'data/bank/s3.js', 'data/bank/s4.js',
      'data/bank/t1.js', 'data/bank/f1.js', 'bank-fallback.js']
  );
});

test('旧编号 sec=L1 无法判断单元时仍回全册，避免半截题库', () => {
  const out = written('/drill.html', '?sec=L1');
  assert.ok(out.includes('data/bank/u1.js') && out.includes('data/bank/f4.js'), '无法判断单元必须全量兜底');
});
