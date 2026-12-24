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
  assert.match(wp, /function draftBlock\(q,x\)[\s\S]*?draft-slot draft-add-row/);
  assert.match(wp, /function hydrateDraftGo\(q,force,tries\)[\s\S]*?show\(draftAddRow\(q\)\)/);
  assert.match(wp, /data-draft-add/);
  assert.match(wp, /id='draftPhotoFile'/);
  assert.match(wp, /saveLocalDraft\(qid,data,meta\)/);
  assert.match(wp, /dkey\('tdsat_draft_v1_'\+qid\)/);
});

test('草稿卡只保留图片工具，没有缓存好的结论', () => {
  const wp = read('wrong-page.js'), sp = read('scratch-pad.js');
  assert.doesNotMatch(wp, /readAiCache|draftAiHtml/);
});


test('草稿只存本机：做题页快照/错题页补传都进本机草稿库，不再要求登录 WorkBuddy 上云', () => {
  const sp = read('scratch-pad.js'), wp = read('wrong-page.js');
  /* 做题页保存快照：直接落本机草稿库，不再把 put 当默认通道 */
  assert.doesNotMatch(sp, /TD_DRAFT_CLOUD\.put\(qid, data, meta/);
  assert.match(sp, /saveVec\(qid, list\);\s*\n\s*saveLocalFallback\(qid, data, meta\);/);
  /* 错题页：本机有草稿直接画卡片；只有旧版云端/待传队列有这道题才静默取回 */
  assert.match(wp, /function hydrateDraft\(q,force,tries\)/);
  assert.match(wp, /DC\.pending&&DC\.pending\(q\.id\)/);
  assert.match(wp, /DC\.cloudCopy&&DC\.cloudCopy\(q\.id\)/);
  assert.match(wp, /DC\.get\(q\.id\)/);
  assert.match(wp, /DC\.takeOutbox\(q\.id\)/);
  assert.match(wp, /saveLocalDraft\(q\.id,r\.data,m0\)/);
  /* 草稿卡：本机状态 + 保存照片，没有催登录 WorkBuddy 的链接 */
  assert.match(wp, /已存本机/);
  assert.match(wp, /data-draft-save="1"/);
  assert.match(wp, /保存照片/);
  assert.doesNotMatch(wp, /登录 WorkBuddy 后自动上云|登录 WorkBuddy Cloud 后查看这道题的草稿|draftCloudNotice/);
  assert.doesNotMatch(wp, /data-draft-signin/);
  assert.doesNotMatch(wp, /待上传云端/);
  assert.doesNotMatch(wp, /正在从云端读取草稿/);
  /* 设置页不再有「草稿搬去云端」，清缓存也不再声称草稿已备份到云端 */
  const acct = read('cloud-account.js'), guard = read('storage-guard.js');
  assert.doesNotMatch(acct, /草稿搬去云端|Move scratch work to cloud/);
  assert.doesNotMatch(guard, /TD_DRAFT_CLOUD\.dropLocalCopies/);
  for (const page of ['drill.html', 'exam.html', 'wrong.html']) {
    assert.match(read(page), /draft-cloud\.js\?v=/, page + ' 继续加载云端模块以读回旧的云端草稿');
  }
});
