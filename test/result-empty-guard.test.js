'use strict';
/* 没有本机记录时，成绩页不能把空壳会话算成 0% 成绩单。
   这里执行 drill.js 的真实 renderResult / hasResultRecord / renderResultNoRecord 片段，
   喂空壳记录，断言无记录分支、回第 1 题入口与展示值。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const h = require('./lib/source-runtime');

const ROOT = path.resolve(__dirname, '..');
const src = h.readText(ROOT, 'drill.js');
const noRecord = h.balancedBlock(src, 'function renderResultNoRecord(sec, en) {');
const hasRecord = h.balancedBlock(src, 'function hasResultRecord(st) {');
const renderResult = h.balancedBlock(src, 'function renderResult(sec) {');
const paintPractice = h.balancedBlock(src, 'function paintPracticeLink(sec) {');

function runResult({ saved, lang }) {
  const calls = { gradeSection: 0, showView: 0, setExit: 0 };
  const els = {
    resultTitle: { textContent: '' },
    resultLead: { textContent: '' },
    resultAccuracy: { textContent: '' },
    resultFraction: { textContent: '' },
    resultRight: { textContent: '' },
    resultWrong: { textContent: '' },
    resultBlank: { textContent: '' },
    resultTotal: { textContent: '' },
    resultNotice: { hidden: false },
    resultList: { innerHTML: '' },
    resultPracticeLink: { href: '', textContent: '', dataset: {} },
  };
  const ctx = h.runSource([
    noRecord,
    hasRecord,
    renderResult,
    paintPractice,
    'globalThis.renderResult = renderResult;',
  ].join('\n'), {
    els,
    document: {
      documentElement: { getAttribute: () => lang },
      querySelector: () => null,
      title: '',
    },
    window: { scrollTo: () => {} },
    $: () => null,
    A: {
      secState: () => saved,
      secUrl: (sec, n) => `/section/${sec}/question/${n}`,
      sectionLabel: () => 'Linear Equations',
    },
    gradeSection: () => { calls.gradeSection += 1; return []; },
    isTrueFlag: (v) => !!v,
    EN_LANG: () => lang === 'en',
    secSubmitted: () => false,
    setResultTab: () => {},
    boardUrl: () => '/board',
    setExit: () => { calls.setExit += 1; },
    showView: () => { calls.showView += 1; },
    PAGE_TITLE: 'SAT Math',
    console,
  }, 'result-empty-guard.js');

  return { ctx, calls, els };
}

test('空壳记录直接走无记录分支，不计算正确率', () => {
  const { ctx, calls, els } = runResult({
    saved: { answers: {}, marks: {}, wrongLog: {}, submitted: false, cursor: 0 },
    lang: 'zh',
  });

  ctx.renderResult('linear');
  assert.equal(calls.gradeSection, 0);
  assert.equal(els.resultAccuracy.textContent, '—');
  assert.equal(els.resultFraction.textContent, '无记录');
  assert.match(els.resultLead.textContent, /没有这次练习的记录/);
  assert.equal(els.resultPracticeLink.href, '/section/linear/question/1');
  assert.equal(els.resultPracticeLink.textContent, '继续练习本板块');
  assert.equal(calls.showView, 1);
});

test('无记录英文分支保留重做入口与空值展示', () => {
  const { ctx, calls, els } = runResult({
    saved: null,
    lang: 'en',
  });

  ctx.renderResult('linear');
  assert.equal(calls.gradeSection, 0);
  assert.match(els.resultLead.textContent, /No record of this practice/);
  assert.equal(els.resultFraction.textContent, 'No record');
  assert.equal(els.resultPracticeLink.href, '/section/linear/question/1');
  assert.equal(els.resultPracticeLink.textContent, 'Continue this topic');
  assert.equal(els.resultRight.textContent, '—');
  assert.equal(els.resultTotal.textContent, '—');
});
