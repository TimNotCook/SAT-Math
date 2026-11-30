'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('草稿诊断先独立解题、再逐行验算，不允许靠“像不像”判错', () => {
  const imp = read('image-import.js');
  assert.match(imp, /forensic SAT Math error analyst/);
  assert.match(imp, /Solve the question yourself from the stem/);
  assert.match(imp, /Audit every line by recomputing it/);
  assert.match(imp, /Never call a line wrong merely because it differs from your method/);
  assert.match(imp, /first_error_index/);
  assert.match(imp, /canonical_answer/);
});

test('草稿诊断用强视觉模型起步，并换第二个模型独立复核', () => {
  const imp = read('image-import.js');
  assert.match(imp, /var DRAFT_MODELS = \[[\s\S]*?step-5-preview/);
  assert.match(imp, /var DRAFT_AUDIT_MODELS = \[[\s\S]*?glm-4\.6v/);
  assert.match(imp, /SECOND independent reviewer/);
  assert.match(imp, /verified = true/);
  assert.match(imp, /passes: 2/);
  assert.doesNotMatch(imp, /FIRST-PASS ANALYSIS/);
  assert.match(imp, /function draftHasReadableWork/);
  assert.match(imp, /无法识别\|看不清/);
});

test('竖长草稿另切放大带，整图+局部一起看', () => {
  const imp = read('image-import.js');
  assert.match(imp, /function draftViews\(dataUrl\)/);
  assert.match(imp, /H \/ W < 1\.2/);
  assert.match(imp, /VIEW 1: the whole scratch sheet/);
  assert.match(imp, /zoomed vertical band/);
});

test('题干、选项、学生答案与正确答一起作为诊断上下文', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /function choiceLines\(q\)/);
  assert.match(wp, /function bankHint\(q\)/);
  assert.match(wp, /hint:q\?bankHint/);
  assert.match(wp, /choices: ?q\?choiceLines\(q\.q\)/);
  assert.match(wp, /onStage:function\(msg\)/);
});

test('草稿图按墨迹裁紧并放大到长边 1200，提高字迹可读性', () => {
  const sp = read('scratch-pad.js');
  assert.match(sp, /先把笔迹按矢量/);
  assert.match(sp, /1200 \/ sw/);
  assert.match(sp, /toDataURL\('image\/jpeg', 0\.82\)/);
  assert.match(sp, /function paintSharp\(c, st, W, H, unit\)/);
  assert.match(sp, /不再 drawImage 主画布/);
  assert.match(sp, /list\.forEach\(function \(st\) \{ paintSharp/);
});

test('诊断卡展示正确解法、逐行验算证据、错因边界和下一步自检', () => {
  const wp = read('wrong-page.js');
  assert.match(wp, /dai-canon/);
  assert.match(wp, /逐行验算（不是看像不像，是每行重算）/);
  assert.match(wp, /dai-check/);
  assert.match(wp, /dai-limits/);
  assert.match(wp, /dai-next/);
  assert.match(wp, /两轮复核/);
  assert.match(wp, /c\.v!==2/);
  assert.match(wp, /JSON\.stringify\(\{v:2,ts:/);
});
