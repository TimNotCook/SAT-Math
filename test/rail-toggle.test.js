'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('进入答题视图自动收起侧栏，入口页不收起', () => {
  const js = read('rail-toggle.js');
  assert.match(js, /function answering\(\)/);
  assert.match(js, /questionView/);
  assert.match(js, /stage-answer/);
  assert.match(js, /window\.innerWidth >= 1000/);
  assert.match(js, /rail-collapsed/);
});

test('边缘把手可展开/收起，且状态跨题记住', () => {
  const js = read('rail-toggle.js');
  assert.match(js, /btnRailToggle/);
  assert.match(js, /tdsat_rail_collapsed_v1/);
  assert.match(js, /展开侧栏/);
  assert.match(js, /收起侧栏/);
  assert.match(js, /MutationObserver/);
});

test('按钮低对比、移动端不显示，不会成为第二个导航', () => {
  const js = read('rail-toggle.js');
  assert.match(js, /opacity:\.4/);
  assert.match(js, /max-width:999px/);
  assert.match(js, /rail-toggle\[hidden\]/);
  assert.match(js, /body\.site-shell\.rail-collapsed .site-rail\{display:none/);
});

test('做题页和模考页都加载侧栏把手', () => {
  for (const f of ['drill.html', 'exam.html']) {
    assert.match(read(f), /rail-toggle\.js/);
  }
});
