'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('错题本空态里有一条手工补录入口', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /data-manual-wrong/);
  assert.match(wp, /function manualPanel\(\)/);
  assert.match(wp, /手工记一道错题/);
  assert.match(wp, /Log a mistake by hand/);
  /* 空态首次打开时题库还在下载，select 是 disabled；焦点必须先落在弹层里。 */
  const panel = wp.slice(wp.indexOf('function manualPanel()'), wp.indexOf('function render(){'));
  assert.match(panel, /aria-busy="true" tabindex="-1"/, '对话框要可聚焦并能标记 loading');
  assert.match(panel, /secSel\.disabled[\s\S]{0,120}\(cancelBtn\|\|dialog\)\.focus\(\)/,
    '题库下载中 select 是 disabled，不能把焦点交给它');
  assert.match(panel, /mwBusy\(false\);[\s\S]{0,220}secSel\.focus\(\)/,
    '题库到位后焦点应落到板块选择，键盘用户不用再从头 Tab');
  assert.match(panel, /color:var\(--bad,#c0392b\)/, '下载失败提示要用主题错误色，暗色不能用低对比棕字');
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

test('目录壳不能被当成可补录的完整题目', () => {
  const wp = read('wrong-page.js');
  const m = wp.match(/function catalogHasRealQuestions\(\)\{[\s\S]*?\n  \}/);
  assert.ok(m, '找不到 catalogHasRealQuestions');
  const run = (A) => {
    const ctx = { A };
    vm.runInNewContext(m[0] + '\nthis.result=catalogHasRealQuestions();', ctx);
    return ctx.result;
  };
  assert.equal(run({ SECS: ['1.1'], CATALOG: { '1.1': [{ id: 'U1-01', section: '1.1' }] } }), false,
    '目录壳只有 id/section，没有 answer/type，不能画成完整题');
  assert.equal(run({ SECS: ['1.1'], CATALOG: { '1.1': [{ id: 'U1-01', answer: 'A', type: 'mcq' }] } }), true,
    '有 answer/type 的完整题才允许补录');
  assert.equal(run({ SECS: [], CATALOG: {} }), false, '一个板块都没有时不能直接画空目录');
});
