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
});

test('做题页在渲染时标注当前题目 id，快照不会挂错题', () => {
  assert.match(read('drill.js'), /window\.TD_CURRENT_QID = q\.id/);
  assert.match(read('exam.js'), /window\.TD_CURRENT_QID = q\.id/);
  const scratch = read('scratch-pad.js');
  assert.match(scratch, /qid !== window\.TD_CURRENT_QID/);
});


test('没存到草稿的旧错题不显示空盒子，可补传纸稿照片', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /draftBlock\(q,x\)\+/);
  assert.match(wp, /function draftBlock\(q,x\)[\s\S]*?if\(!d\)\{[\s\S]*?draft-add-row/);
  assert.match(wp, /data-draft-add/);
  assert.match(wp, /id='draftPhotoFile'/);
  assert.match(wp, /tdsat_draft_v1_'\+qid/);
});

test('草稿卡只保留图片工具，没有缓存好的结论', () => {
  const wp = read('wrong-page.js'), sp = read('scratch-pad.js');
  assert.doesNotMatch(wp, /readAiCache|draftAiHtml/);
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
