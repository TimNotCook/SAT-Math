'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('错题回顾能读到按题目 id 保存的草稿', () => {
  const scratch = read('scratch-pad.js');
  assert.match(scratch, /tdsat_draft_v1_/);
  assert.match(scratch, /draftFor:\s*function/);
  assert.match(scratch, /draftMeta:\s*function/);
  const wrong = read('wrong-page.js');
  assert.match(wrong, /draftBlock\(q,x\)/);
  assert.match(wrong, /legacyDraft\(q\)/);
  assert.match(wrong, /tdsat_scratch_drill_/);
  assert.match(wrong, /data-draft-ai/);
  assert.match(wrong, /TD_DRAFT_AI\.analyze/);
});

test('做题页在渲染时标注当前题目 id，快照不会挂错题', () => {
  assert.match(read('drill.js'), /window\.TD_CURRENT_QID = q\.id/);
  assert.match(read('exam.js'), /window\.TD_CURRENT_QID = q\.id/);
  const scratch = read('scratch-pad.js');
  assert.match(scratch, /qid !== window\.TD_CURRENT_QID/);
});

test('视觉分析复用图片识别同一套云端会话与模型链', () => {
  const imp = read('image-import.js');
  assert.match(imp, /function analyzeDraft\(opts\)/);
  assert.match(imp, /ensureCloudSession/);
  assert.match(imp, /MODEL_CHAIN\.slice/);
  assert.match(imp, /window\.TD_DRAFT_AI\s*=/);
});
