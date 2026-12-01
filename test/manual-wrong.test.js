'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('错题本空态里有一条手工补录入口', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /data-manual-wrong/);
  assert.match(wp, /function manualPanel\(\)/);
  assert.match(wp, /手工记一道错题/);
  assert.match(wp, /Log a mistake by hand/);
});

test('手工补录走做题页同一套判分与账本，不另存一份答案', () => {
  const wp = read('wrong-page.js');
  const panel = wp.slice(wp.indexOf('function manualPanel()'), wp.indexOf('function render(){'));
  assert.match(panel, /A\.setAnswer\(secSel\.value,qSel\.value,v\)/);
  assert.doesNotMatch(panel, /localStorage\.setItem/);
  assert.doesNotMatch(panel, /tdsat_app_v1/);
});

test('手工补录不发任何网络请求，也不调模型', () => {
  const wp = read('wrong-page.js');
  const panel = wp.slice(wp.indexOf('function manualPanel()'), wp.indexOf('function render(){'));
  assert.doesNotMatch(panel, /fetch\(/);
  assert.doesNotMatch(panel, /XMLHttpRequest/);
  assert.doesNotMatch(panel, /TD_DRAFT_AI/);
});

test('手工补录选题号只用题库里真实存在的题', () => {
  const wp = read('wrong-page.js');
  const panel = wp.slice(wp.indexOf('function manualPanel()'), wp.indexOf('function render(){'));
  assert.match(panel, /A\.CATALOG\[secSel\.value\]/);
  assert.match(panel, /A\.SECS/);
  assert.match(panel, /t\.choices/);
});
