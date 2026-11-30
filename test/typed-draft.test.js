'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('草稿入口只走打字，不再让手写笔迹进模型', () => {
  const t = read('typed-scratch.js');
  assert.match(t, /草稿 · 打字模式/);
  assert.match(t, /不走手写识别/);
  assert.match(t, /TD_DRAFT_CLOUD\.putText/);
  assert.match(t, /tdsat_typed_v1_/);
  assert.match(t, /没有识别到当前题目/);
  assert.doesNotMatch(t, /pointerdown.*beginStroke/);
});

test('打字草稿存云端 .json，并保留原文而不是图片', () => {
  const c = read('draft-cloud.js');
  assert.match(c, /putText: function/);
  assert.match(c, /function downloadText/);
  assert.match(c, /source === 'typed' \|\| meta\.kind === 'text' \? 't'/);
  assert.match(c, /\.json/);
  assert.match(c, /kind: src === 'typed' \? 'text' : 'image'/);
});

test('错题页能读回打字草稿并按文本诊断', () => {
  const w = read('wrong-page.js');
  assert.match(w, /function typedDraftCard/);
  assert.match(w, /data-draft-kind="text"/);
  assert.match(w, /data-draft-text=/);
  assert.match(w, /TD_DRAFT_AI\.analyzeTyped/);
});

test('文本诊断不使用视觉转写，按行号重算', () => {
  const i = read('image-import.js');
  assert.match(i, /no image and no OCR/);
  assert.match(i, /function draftMessagesTyped/);
  assert.match(i, /Typed scratch work \(exact text; line numbers added by the app\)/);
  assert.match(i, /analyzeTyped: analyzeTyped/);
});

test('做题页先加载打字草稿再加载旧画布，避免旧按钮抢绑定', () => {
  const drill = read('drill.html'), exam = read('exam.html');
  const d = drill.indexOf('typed-scratch.js');
  const s = drill.indexOf('scratch-pad.js');
  assert.ok(d >= 0 && s >= 0 && d < s, 'drill 顺序错误');
  const de = exam.indexOf('typed-scratch.js');
  const se = exam.indexOf('scratch-pad.js');
  assert.ok(de >= 0 && se >= 0 && de < se, 'exam 顺序错误');
});
