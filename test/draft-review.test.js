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

test('没存到草稿的旧错题不显示空盒子，可补传纸稿照片', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /draftBlock\(q,x\)\+/);
  assert.match(wp, /function draftBlock\(q,x\)[\s\S]*?if\(!d\)\{[\s\S]*?draft-add-row/);
  assert.match(wp, /data-draft-add/);
  assert.match(wp, /id='draftPhotoFile'/);
  assert.match(wp, /tdsat_draft_v1_'\+qid/);
});

test('AI 诊断结果按草稿缓存，新笔迹会作废旧结论', () => {
  const wp = read('wrong-page.js'), sp = read('scratch-pad.js');
  assert.match(wp, /tdsat_draft_ai_v1_/);
  assert.match(wp, /readAiCache/);
  assert.match(sp, /removeItem\('tdsat_draft_ai_v1_' \+ qid\)/);
});

test('未登录不生成离线假分析，只要求登录云端后由线上模型诊断', () => {
  const wp = read('wrong-page.js'), imp = read('image-import.js');
  assert.doesNotMatch(wp, /offlineDraftTips/);
  assert.match(wp, /AI 诊断必须先登录云端/);
  assert.match(wp, /不会用本地假分析顶替/);
  assert.match(wp, /TD_IMG_IMPORT\.isSignedIn/);
  assert.match(imp, /isSignedIn: function \(\) \{ return ensureSession\(\); \}/);
});

test('登录跳走后回来只续跑刚才那道草稿', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /tdsat_draft_pending_ai/);
  assert.match(wp, /function resumePendingAi\(\)/);
  assert.match(wp, /setTimeout\(resumePendingAi,900\)/);
});

test('草稿默认存云端：做题页快照上传，错题页从云端取回', () => {
  const sp = read('scratch-pad.js'), wp = read('wrong-page.js');
  assert.match(sp, /window\.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD\.put/);
  assert.match(sp, /TD_DRAFT_CLOUD\.put\(qid, data, meta/);
  assert.match(wp, /function hydrateDraft\(q,force,tries\)/);
  assert.match(wp, /TD_DRAFT_CLOUD\.get\(q\.id\)/);
  assert.match(wp, /正在从云端读取草稿/);
  for (const page of ['drill.html', 'exam.html', 'wrong.html']) {
    assert.match(read(page), /draft-cloud\.js\?v=/, page + ' 必须加载云端草稿模块');
  }
});
