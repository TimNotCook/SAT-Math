'use strict';
/* 矢量图的可访问名不能只有 “geometry figure”。
 * 人工 figure_desc 只覆盖少数题；这里锁住从 spec 自动生成的描述：
 * 表格有列名、坐标图有轴与数据形态、三角形有角/边、平行线有角标、
 * rawSvg 至少列出图上的文字标签。以后新增 spec 也不会退回通用名。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
function load() {
  const c = { console, document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) } };
  c.window = c; c.self = c;
  vm.createContext(c);
  for (const f of ['data/text.js', 'figures.js', 'data/figures.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
  }
  return c;
}

test('全部 242 个矢量 spec 都有非通用可访问名', () => {
  const W = load();
  const specs = W.TD_FIG_SPECS || {};
  assert.equal(Object.keys(specs).length, 242, 'spec 数量变了，重新核对');
  const bad = [];
  for (const [id, spec] of Object.entries(specs)) {
    const html = W.TD_FIG.showFigure({ id, stem: 'figure', type: 'mcq' }) || '';
    if (!html) { bad.push(id + ':empty'); continue; }
    if (/aria-label="geometry figure"/.test(html)) { bad.push(id + ':generic'); continue; }
    if (/<svg/.test(html) && !/aria-label=/.test(html)) bad.push(id + ':no-aria');
    assert.ok(!/aria-label=""/.test(html), id + ' 的空描述');
    if (spec.type === 'table') assert.match(html, /aria-label="data table/, id + ' 表格缺列名描述');
  }
  assert.equal(bad.join('|'), '', '仍只有通用名的图形：' + bad.join(', '));
});

test('坐标图描述包含轴名、范围和曲线形态', () => {
  const W = load();
  const html = W.TD_FIG.showFigure({ id: 'TD-23-16' });
  assert.match(html, /horizontal axis Time \(minutes\)/);
  assert.match(html, /vertical axis Concentration of bacteria/);
  assert.match(html, /increasing exponential curve/);
  assert.match(html, /2 marked point/);
});

test('三角形/平行线描述带角或边信息', () => {
  const W = load();
  assert.match(W.TD_FIG.showFigure({ id: 'TD-42-11' }), /angle measures 90°, a°, 36°/);
  assert.match(W.TD_FIG.showFigure({ id: 'U4-01' }), /two parallel lines labeled k, l, d/);
  assert.match(W.TD_FIG.showFigure({ id: 'U4-01' }), /angle labels 66°, z/);
});

test('rawSvg 描述至少列出图上的文字标签', () => {
  const W = load();
  const html = W.TD_FIG.showFigure({ id: 'U4-07' });
  assert.match(html, /geometry diagram with labels/);
  assert.match(html, /D, A, B, C/);
  assert.match(html, /108°/);
});

test('人工中文 figure_desc 仍然优先，并标 zh-CN', () => {
  const W = load();
  const html = W.TD_FIG.showFigure({ id: 'SR-228' });
  assert.match(html, /aria-label="坐标图/);
  assert.match(html, /lang="zh-CN"/);
  assert.doesNotMatch(html, /aria-label="geometry figure"/);
});
