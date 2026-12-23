'use strict';
/* 2026-12-19 三处用户反馈的回归护栏（行为测试：把真实源码片段放进沙箱执行）：
 * ① 错题回顾「查看本题」只读页里，划掉的选项可以再点取消（只读禁用名单放行 .crossout-toggle）；
 * ② 订正过的题再错（模考/抽查/讲义/导入）必须重新进错题本，不能被 corrected 吞掉；
 *    是否「已订正」按时间戳判：答对的时间要晚于最后一次答错；
 * ③ 错题卡「你的答案」只标错的那一段（<mark class="bad-frag">），不再整块染红。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const drillSrc = h.readText(ROOT, 'drill.js');
const wrongSrc = h.readText(ROOT, 'wrong-page.js');

const escapeHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mathfmt = (s) => escapeHtml(s).replace(/\^\{([^{}]*)\}/g, '<sup>$1</sup>');

/* ① 只读态：选项/填空框禁用，但 .crossout-toggle 必须保持可点 */
test('只读模式禁用选项与填空框，但划掉按钮保持可用', () => {
  const fn = h.balancedBlock(drillSrc, 'function applyReadonlyAnswers() {');
  const nodes = [
    { disabled: false, tag: 'crossout', classList: { contains: (c) => c === 'crossout-toggle' }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    { disabled: false, tag: 'choice', classList: { contains: () => false }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    { disabled: false, tag: 'input', classList: { contains: () => false }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
  ];
  const ctx = h.runSource(fn + '\nglobalThis.applyReadonlyAnswers = applyReadonlyAnswers;', {
    isReadonly: () => true,
    els: { answers: { querySelectorAll: () => nodes } },
  }, 'drill-readonly-crossout.js');
  ctx.applyReadonlyAnswers();
  assert.equal(nodes[0].disabled, false, '划掉按钮不能被只读禁用');
  assert.equal(nodes[1].disabled, true, '选项必须禁用');
  assert.equal(nodes[2].disabled, true, '填空框必须禁用');
  assert.equal(nodes[1].attrs['aria-disabled'], 'true');
});

test('只读态键盘划掉不再被拦（源码里没有只读早退）', () => {
  assert.ok(!/if \(isReadonly\(\)\) return; \/\* 交卷锁定：只读模式禁用键盘划掉 \*\//.test(drillSrc));
});

/* ② 错题本：订正后再错重新记账 + 时间戳判订正 */
const addFn = h.balancedBlock(wrongSrc, 'function add(map,q,given,source,date,first){');
const collectLoop = h.blockBetween(
  wrongSrc,
  'Object.keys(map).forEach(function(id){var x=map[id],qq=x.q',
  'if(bestV!==null){x.corrected=true;x.current=bestV;}});'
);

function runAdd(map, q, given, source, date, first) {
  const ctx = h.runSource(addFn + '\nglobalThis.add = add;', {
    plainText: (v) => (v == null ? '' : String(v)),
  }, 'wrong-page-add.js');
  ctx.add(map, q, given, source, date, first);
  return map;
}

test('已订正的题在模考里再错：重新记入错题本，不再被 corrected 吞掉', () => {
  const q = { id: 'U1-1', type: 'mcq' };
  const map = { 'U1-1': { q, attempts: 2, sources: ['单元练习'], date: 100, given: 'A', corrected: true, first: 'A' } };
  runAdd(map, q, 'B', '模考', 500);
  assert.ok(map['U1-1'], '错题条目必须保留');
  assert.equal(map['U1-1'].attempts, 3);
  assert.equal(map['U1-1'].corrected, false, '再错后不再算已订正');
  assert.equal(map['U1-1'].lastWrong, 500);
  assert.equal(map['U1-1'].given, 'B', '「后来还错过」显示最新错答');
  assert.equal(map['U1-1'].first, 'A', '首答保留');
});

function runCorrectedLoop(map, answers, secs = ['L1']) {
  h.runSource(collectLoop, {
    map,
    A: { SECS: secs, secState: () => ({ answers: answers }) },
    stillWrong: (q, v) => v !== q.answer,
  }, 'wrong-page-corrected-loop.js');
  return map;
}

test('订正判定按时间戳：答对晚于最后答错才算已订正', () => {
  const q = { id: 'q1', answer: '3.15' };
  const a = { q, lastWrong: 100, corrected: false };
  runCorrectedLoop({ q1: a }, { q1: { v: '3.15', ts: 200 } });
  assert.equal(a.corrected, true);
  assert.equal(a.current, '3.15');

  const b = { q, lastWrong: 300, corrected: false };
  runCorrectedLoop({ q1: b }, { q1: { v: '3.15', ts: 200 } });
  assert.equal(b.corrected, false, '答对发生在最后答错之前，不能算出师');

  const c = { q, lastWrong: 0, corrected: false };
  runCorrectedLoop({ q1: c }, { q1: { v: '3.15', ts: 0 } });
  assert.equal(c.corrected, true, '旧数据无时间戳时维持原判');

  const d = { q, lastWrong: 300, corrected: false };
  runCorrectedLoop({ q1: d }, { q1: { v: '3.1', ts: 400 } });
  assert.equal(d.corrected, false, '现答按今天答案仍判错，不能算订正');
});

/* ③ 你的答案：只标错的那一段 */
const choiceText = h.balancedBlock(wrongSrc, 'function choiceText(q,L){');
const answerLabel = h.balancedBlock(wrongSrc, 'function answerLabel(x,right,first){');
const yourFragHtml = h.balancedBlock(wrongSrc, 'function yourFragHtml(x,first){');

function runFrag(x, first) {
  const ctx = h.runSource([choiceText, answerLabel, yourFragHtml, 'globalThis.f = yourFragHtml;'].join('\n'), {
    TT: (zh) => zh,
    plainText: (v) => (v == null ? '' : String(v)),
    esc: escapeHtml,
    mathfmt,
    T: {},
  }, 'wrong-page-frag.js');
  return ctx.f(x, first);
}

test('选择题：只把选错的字母标红，选项原文保持正常色', () => {
  const q = { id: 'q1', type: 'mcq', answer: 'A', choices: { A: '1/2', B: '2/3', C: '3/4', D: '1' } };
  const html = runFrag({ q, given: 'C' });
  assert.equal(html, '<mark class="bad-frag">C</mark> · 3/4');
});

test('填选题：字符级对比，只红不一致的片段', () => {
  assert.equal(runFrag({ q: { id: 'q2', type: 'grid', answer: '3.15' }, given: '3.14' }), '3.1<mark class="bad-frag">4</mark>');
  assert.equal(runFrag({ q: { id: 'q3', type: 'grid', answer: '12.5' }, given: '12' }), '<mark class="bad-frag">12</mark>');
  assert.equal(runFrag({ q: { id: 'q4', type: 'grid', answer: '0.667' }, given: '2/3' }), '<mark class="bad-frag">2/3</mark>');
  assert.equal(runFrag({ q: { id: 'q5', type: 'grid', answer: '3.15' }, given: '' }), '未作答');
});

test('已订正卡片的首答也走片段高亮（first=true 取 x.first）', () => {
  const q = { id: 'q6', type: 'grid', answer: '3.15' };
  const html = runFrag({ q, given: '3.15', first: '3.14' }, true);
  assert.equal(html, '3.1<mark class="bad-frag">4</mark>');
});

/* ④ 成绩页错题卡片：反馈「我的答案的那一个板块变红」（12-19 写的留言，离线队列 12-23 才送达）。
   题号旁「第 N 题 ✗ 错误」红标保持原样；「你的答案」卡片不能只剩文字红、卡面还是中性灰。 */
const fs = require('node:fs');
const cssSrc = fs.readFileSync(path.resolve(ROOT, 'styles.css'), 'utf8');

test('成绩页错题行「你的答案」卡片整块变红（浅色 + 暗色），题号旁错误红标保持', () => {
  const light = cssSrc.match(/\.drill-result-row\.is-wrong \.drill-result-answers>div:first-child\{([^}]*)\}/);
  assert.ok(light, '缺少错题行「你的答案」卡片红底的浅色规则');
  assert.match(light[1], /background:#fff2f0/, '浅色错题「你的答案」卡片不是红底');
  assert.match(light[1], /border-color:#f0b4ac!important/, '浅色错题「你的答案」卡片没有红框（会被边框底色压回中性）');
  const dark = cssSrc.match(/html\[data-theme="dark"\] \.drill-result-row\.is-wrong \.drill-result-answers>div:first-child\{([^}]*)\}/);
  assert.ok(dark, '缺少暗色错题「你的答案」卡片红底规则');
  assert.match(dark[1], /background:rgba\(255,80,80,\.10\)/, '暗色错题「你的答案」卡片不是红底');
  assert.match(dark[1], /border-color:rgba\(255,107,107,\.45\)!important/, '暗色错题「你的答案」卡片没有红框');
  /* 答对 / 未答行不能跟着红；「正确答案」卡片仍是绿底。 */
  assert.doesNotMatch(cssSrc, /\.drill-result-row:not\(\.is-wrong\)[^{]*\{[^}]*#fff2f0/, '答对/未答行也被染红');
  assert.match(cssSrc, /\.drill-result-answers>div:last-child\{background:rgba\(22,163,74,\.05\)!important/, '「正确答案」绿底丢失');
  /* 题号旁「✗ 错误」红标保持原样 */
  assert.match(cssSrc, /\.drill-result-row\.is-wrong \.drill-result-state\{[^}]*color:#b42318/, '题号旁「错误」红标被改掉');
});
