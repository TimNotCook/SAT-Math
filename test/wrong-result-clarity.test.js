'use strict';
/* 成绩页错题可见性（2026-12-16 反馈）：
   - 「本板块错了几题、错在第几题」要在逐题结果上方说清楚；
   - 两个筛选 tab 自带题数；
   - 错题卡有稳定锚点 resRow-N，速查条上的题号能直接对上它。
   这里执行 drill.js 的真实 renderResult 片段，喂合成的逐题结果，断言渲染出来的
   计数、速查条与锚点，而不是去源码里找字符串。 */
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
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function el() { return { textContent: '', innerHTML: '', hidden: false, href: '', dataset: {} }; }

function run({ rows, lang = 'zh', saved = { answers: { a: { v: '1' } } } }) {
  const els = {
    resultTitle: el(), resultLead: el(), resultAccuracy: el(), resultFraction: el(),
    resultRight: el(), resultWrong: el(), resultBlank: el(), resultTotal: el(),
    resultNotice: el(), resultNoticeText: el(),
    resultMissStrip: el(), resultMissLead: el(), resultMissLinks: el(),
    resultMarked: el(),
    resultList: el(), resultPracticeLink: el(),
  };
  const byId = {
    tabCountAll: el(), tabCountWrong: el(), tabCountMarked: el(),
    tabWrong: { hidden: false }, tabMarked: { hidden: false },
    resultMarkStrip: el(), resultMarkLead: el(), resultMarkLinks: el(),
    resultMissStrip: els.resultMissStrip, resultMissLead: els.resultMissLead, resultMissLinks: els.resultMissLinks,
    resultTabs: { hidden: false },
    resultView: { classList: { toggle() {} } },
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
    $: (id) => byId[id] || null,
    A: {
      secState: () => saved,
      secUrl: (sec, n) => `/section/${sec}/question/${n}`,
      sectionLabel: () => 'Linear Equations',
    },
    gradeSection: () => rows,
    isTrueFlag: (v) => !!v,
    EN_LANG: () => lang === 'en',
    secSubmitted: () => false,
    setResultTab: () => {},
    boardUrl: () => '/board',
    setExit: () => {},
    showView: () => {},
    PAGE_TITLE: 'SAT Math',
    RIGHT_ICON: '✓', WRONG_ICON: '✕', BLANK_ICON: '–',
    fmt: (s) => String(s == null ? '' : s),
    answerLabel: (q, v) => String(v == null ? '' : v),
    textFor: () => 'en',
    esc,
    console,
  }, 'wrong-result-clarity.js');

  ctx.renderResult('linear');
  return { els, byId };
}

function makeRow(n, state, marked = false) {
  const q = { id: 'q' + n, stem: 'stem ' + n, answer: 'A' };
  return {
    n, q, marked,
    given: state === 'blank' ? '' : (state === 'right' ? 'A' : 'B'),
    answered: state !== 'blank',
    correct: state === 'right',
  };
}

function chipsFrom(html) {
  return [...String(html).matchAll(/data-goto="([^"]+)"/g)].map((m) => m[1]);
}
function idsFrom(html) {
  return [...String(html).matchAll(/<article class="drill-result-row[^"]*"[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
}

test('3 错 2 对：tab 带计数，速查条报 3 题并列出第 2/4/5 题', () => {
  const rows = [makeRow(1, 'right'), makeRow(2, 'wrong'), makeRow(3, 'right'), makeRow(4, 'wrong'), makeRow(5, 'wrong')];
  const { els, byId } = run({ rows });

  assert.equal(els.resultWrong.textContent, '3');
  assert.equal(byId.tabCountAll.textContent, '5');
  assert.equal(byId.tabCountWrong.textContent, '3');
  assert.equal(els.resultMissStrip.hidden, false);
  assert.match(els.resultMissLead.innerHTML, /本板块错 <b>3<\/b> 题/);
  assert.deepEqual(chipsFrom(els.resultMissLinks.innerHTML), ['resRow-2', 'resRow-4', 'resRow-5']);
  assert.match(els.resultMissLinks.innerHTML, /第 2 题/);
  assert.match(els.resultMissLinks.innerHTML, /跳到第 2 题/);
  /* 速查条上的每个题号都指向结果列表里真实存在的错题卡锚点 */
  const ids = idsFrom(els.resultList.innerHTML);
  assert.deepEqual(ids, ['resRow-1', 'resRow-2', 'resRow-3', 'resRow-4', 'resRow-5']);
  for (const target of chipsFrom(els.resultMissLinks.innerHTML)) assert.ok(ids.includes(target));
  /* 每一行都有锚点，标记速查条才能跳到任意一道标过的题 */
  assert.match(els.resultList.innerHTML, /id="resRow-2" tabindex="-1"/);
  assert.match(els.resultList.innerHTML, /id="resRow-1"/);
});

test('全对：速查条收起、不列任何题号，tab 计数仍显示 0', () => {
  const rows = [makeRow(1, 'right'), makeRow(2, 'right'), makeRow(3, 'right')];
  const { els, byId } = run({ rows });

  assert.equal(els.resultWrong.textContent, '0');
  assert.equal(byId.tabCountAll.textContent, '3');
  assert.equal(byId.tabCountWrong.textContent, '0');
  assert.equal(els.resultMissStrip.hidden, true);
  assert.equal(els.resultMissLinks.innerHTML, '');
  assert.equal(els.resultMissLead.innerHTML, '');
  assert.deepEqual(idsFrom(els.resultList.innerHTML), ['resRow-1', 'resRow-2', 'resRow-3']);
  /* 一道没标记时：标记条收起、标记 tab 藏起来 */
  assert.equal(byId.resultMarkStrip.hidden, true);
  assert.equal(byId.tabMarked.hidden, true);
});

test('未作答不算错题：速查条只列真正答错的题', () => {
  const rows = [makeRow(1, 'right'), makeRow(2, 'blank'), makeRow(3, 'wrong'), makeRow(4, 'blank')];
  const { els, byId } = run({ rows });

  assert.equal(els.resultWrong.textContent, '1');
  assert.equal(els.resultBlank.textContent, '2');
  assert.equal(byId.tabCountWrong.textContent, '1');
  assert.deepEqual(chipsFrom(els.resultMissLinks.innerHTML), ['resRow-3']);
  assert.ok(idsFrom(els.resultList.innerHTML).length === 4);
});

test('标记过的题：计数、速查条、行内徽标、只看标记 tab 四处都看得见', () => {
  const rows = [makeRow(1, 'right', true), makeRow(2, 'wrong', false), makeRow(3, 'blank', true)];
  const { els, byId } = run({ rows });

  assert.equal(els.resultMarked.textContent, '2', '统计卡要给出标记题数');
  assert.equal(byId.resultMarkStrip.hidden, false);
  assert.match(byId.resultMarkLead.innerHTML, /本次标记 <b>2<\/b> 题/);
  assert.deepEqual(chipsFrom(byId.resultMarkLinks.innerHTML), ['resRow-1', 'resRow-3']);
  assert.equal(byId.tabCountMarked.textContent, '2');
  assert.equal(byId.tabMarked.hidden, false, '有标记题时「只看标记」必须出现');
  assert.equal(byId.tabWrong.hidden, false);
  assert.equal((els.resultList.innerHTML.match(/res-mark-badge/g) || []).length, 2, '每道标记题都要挂徽标');
});

test('英文界面：速查文案与题号按英文出口', () => {
  const rows = [makeRow(1, 'wrong'), makeRow(2, 'right')];
  const { els } = run({ rows, lang: 'en' });

  assert.match(els.resultMissLead.innerHTML, /Missed <b>1<\/b> in this section/);
  assert.match(els.resultMissLinks.innerHTML, />Q1</);
  assert.match(els.resultMissLinks.innerHTML, /Jump to question 1/);
});

test('无记录分支清空上次留下的计数与速查条', () => {
  const els = {
    resultTitle: el(), resultLead: el(), resultAccuracy: el(), resultFraction: el(),
    resultRight: el(), resultWrong: el(), resultBlank: el(), resultTotal: el(),
    resultNotice: el(), resultNoticeText: el(),
    resultMissStrip: Object.assign(el(), { hidden: false }),
    resultMissLead: Object.assign(el(), { innerHTML: '本板块错 <b>3</b> 题' }),
    resultMissLinks: Object.assign(el(), { innerHTML: '<button>第 2 题</button>' }),
    resultList: el(), resultPracticeLink: el(),
  };
  const counts = { tabCountAll: Object.assign(el(), { textContent: '5' }), tabCountWrong: Object.assign(el(), { textContent: '3' }) };
  const ctx = h.runSource([
    noRecord,
    hasRecord,
    renderResult,
    paintPractice,
    'globalThis.renderResult = renderResult;',
  ].join('\n'), {
    els,
    document: { documentElement: { getAttribute: () => 'zh' }, querySelector: () => null, title: '' },
    window: { scrollTo: () => {} },
    $: (id) => counts[id] || null,
    A: { secState: () => null, secUrl: () => '/q/1', sectionLabel: () => 'Linear' },
    gradeSection: () => [],
    isTrueFlag: (v) => !!v,
    EN_LANG: () => false,
    secSubmitted: () => false,
    setResultTab: () => {},
    boardUrl: () => '/board',
    setExit: () => {},
    showView: () => {},
    PAGE_TITLE: 'SAT Math',
    console,
  }, 'wrong-result-clarity-empty.js');

  ctx.renderResult('linear');
  assert.equal(els.resultMissStrip.hidden, true);
  assert.equal(els.resultMissLead.innerHTML, '');
  assert.equal(els.resultMissLinks.innerHTML, '');
  assert.equal(counts.tabCountAll.textContent, '');
  assert.equal(counts.tabCountWrong.textContent, '');
});