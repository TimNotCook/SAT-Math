/* 目录空壳回归：2.6 / 2.7 是 Unit 2 专项训练的群组/退役旧节，
   不能出现在「真题练习」的单元列表里。2026-12-06 线上曾显示成
   “2.6 2.6”“2.7 单元 2 · 专项练习”两个死入口。

   根因：list-only 的目录分片 cN.js 只保留 id/unit/no/section，
   把 retired 字段裁掉了；retired 题于是重新建出 2.6 这个 CATALOG。
   修法有两层：构建期保留 retired/mergedInto/origin；运行期再挡群组壳与未声明节。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function bootWithCatalogShell() {
  /* 先读完整题库，再模拟旧 cN.js：只留目录字段，把 retired 裁掉。 */
  const seed = { window: {} };
  vm.createContext(seed);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/questions.js'), 'utf8'), seed);
  const full = seed.window.TD_BANK;
  const questions = full.questions.map(q => ({
    id: q.id, unit: q.unit, no: q.no, section: q.section, origin: q.origin
  }));
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createElement: () => ({
        style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {}
      })
    },
    window: {}, URLSearchParams, navigator: { language: 'zh' }, setTimeout, addEventListener() {}
  };
  sandbox.window = sandbox;
  sandbox.window.TD_BANK = { units: full.units, questions };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'grade-core.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8'), sandbox);
  return sandbox.window.TD_APP;
}

test('退役/群组空壳不再混进单元练习列表', () => {
  const A = bootWithCatalogShell();
  const u2 = A.unitSections(2);
  assert.ok(!u2.includes('2.6'), '2.6 是退役旧节，不能出现在 Unit 2 目录');
  assert.ok(!u2.includes('2.7'), '2.7 是专项训练群组壳，不能出现在 Unit 2 目录');
  assert.strictEqual(u2.slice(0, 5).join(','), '2.1,2.2,2.3,2.4,2.5');
  assert.ok(u2.includes('L2'), '精编原题组 L2 仍要保留');
  assert.ok(!A.unitSections(1).includes('1.7'), '1.7 群组壳不能出现在 Unit 1 目录');
  assert.ok(A.unitSections(4).includes('4.5.TD'), '4.5 圆（练习册）仍要保留');
});

test('目录分片必须保留 retired / mergedInto / origin', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/build_site.py'), 'utf8');
  const m = src.match(/CATALOG_KEYS\s*=\s*\(([^)]*)\)/s);
  assert.ok(m, '找不到 CATALOG_KEYS');
  for (const key of ['retired', 'mergedInto', 'origin']) {
    assert.match(m[1], new RegExp(`['"]${key}['"]`), `CATALOG_KEYS 缺少 ${key}，retired 题会复活成空壳板块`);
  }
});

test('根跳转页不抢注 SW，交给 drill 的 theme.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!/serviceWorker\.register/.test(html), 'index.html 不应在跳转前抢注 SW');
  const theme = fs.readFileSync(path.join(ROOT, 'theme.js'), 'utf8');
  assert.ok(/serviceWorker\.register/.test(theme), 'theme.js 仍须负责注册 SW');
});
