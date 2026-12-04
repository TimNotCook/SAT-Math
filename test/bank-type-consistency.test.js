/* 01-003：主表与文本库的题型必须一致，禁止双写冲突。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'data/questions.js'));
require(path.join(__dirname, '..', 'data/text.js'));
const bank = global.window.TD_BANK.questions;
const text = global.window.TD_TEXT;

test('每道题的 type 在两份数据源里一致', () => {
  const bad = [];
  for (const q of bank) {
    const t = text[q.id];
    if (t && t.type && q.type && t.type !== q.type) bad.push(q.id + ':' + q.type + '/' + t.type);
  }
  assert.deepEqual(bad, [], '题型双写冲突：' + bad.join(', '));
});

test('退役题也必须有 answer，不能只靠 value 兜底', () => {
  const bad = bank.filter(q => q.answer == null).map(q => q.id);
  assert.deepEqual(bad, [], 'answer 为 null：' + bad.join(', '));
});


test('选择题的非空选项不得逐字重复', () => {
  const bad = [];
  for (const q of bank) {
    const t = text[q.id];
    if (!t || !t.choices) continue;
    const seen = new Map();
    for (const [k, v] of Object.entries(t.choices)) {
      const clean = String(v == null ? '' : v).trim();
      if (!clean) continue;
      if (seen.has(clean)) bad.push(q.id + ':' + seen.get(clean) + '=' + k);
      else seen.set(clean, k);
    }
  }
  assert.deepEqual(bad, [], '选项逐字重复：' + bad.join(', '));
});
