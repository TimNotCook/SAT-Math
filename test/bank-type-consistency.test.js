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

/* 2026-12-23：data/text.js 是**覆盖层**（渲染走 text.stem || q.stem），文件头写明
   「与题库逐字相同的题干不再存第二份」。实际情况是 92 条覆盖存的 stem 与题库
   逐字一样，等于同一句话存两份：改文案时改一处、另一处仍是旧文，页面显示与
   判分口径就会分叉（这也是 12-23 那条「两份数据源各存一份」维护要点的由来）。
   这里把覆盖层该有的三条底线钉住，防止再长回去。 */
test('题干覆盖层不许存与题库逐字相同的题干', () => {
  const bankStem = new Map(bank.map(q => [q.id, String(q.stem == null ? '' : q.stem)]));
  const bad = [];
  for (const [id, t] of Object.entries(text)) {
    if (typeof t.stem !== 'string') continue;
    if (bankStem.get(id) === t.stem) bad.push(id);
  }
  assert.deepEqual(bad, [], '覆盖层里存了与题库逐字相同的题干（删掉即可，渲染本来就会回落）：' + bad.join(', '));
});

test('覆盖层只写题库里有的题，且选择题正确项必须真的有文字', () => {
  const byId = new Map(bank.map(q => [q.id, q]));
  const ghost = Object.keys(text).filter(id => !byId.has(id));
  assert.deepEqual(ghost, [], '覆盖层指向题库里不存在的题：' + ghost.join(', '));

  const bad = [];
  for (const [id, t] of Object.entries(text)) {
    const q = byId.get(id);
    if (!q || !t.choices) continue;
    for (const k of Object.keys(t.choices)) {
      if (!/^[A-D]$/.test(k)) bad.push(id + ': 选项键 ' + JSON.stringify(k));
    }
    if (q.type !== 'mcq') continue;
    const ans = String(q.answer == null ? '' : q.answer).trim().toUpperCase();
    const filled = Object.keys(t.choices).filter(k => String(t.choices[k] == null ? '' : t.choices[k]).trim());
    /* 四个选项都是图片时（figure 声明里带这个字母），文字本来就该是空的。 */
    const fig = Array.isArray(t.figure) ? t.figure.join('') : '';
    if (filled.length === 4 && !filled.includes(ans) && !fig.includes(ans)) {
      bad.push(id + ': 正确项 ' + ans + ' 在覆盖层里没有文字也没有图');
    }
  }
  assert.deepEqual(bad, [], '覆盖层选项越界/正确项不可见：' + bad.join('; '));
});

test('只在空白上做文章的题干覆盖必须是真的加换行', () => {
  /* 覆盖层存在的理由是「题库那份排版不对」：现在这 15 条都是把公式和问句拆成两行
     （渲染层 white-space:pre-wrap + stemHTML 的公式块都靠这个换行）。如果谁只把
     空格改一改、换行没加上，页面看着没变化却多了一份「已订正」的假象，直接拦掉。 */
  const bankStem = new Map(bank.map(q => [q.id, String(q.stem == null ? '' : q.stem)]));
  const norm = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const bad = [];
  for (const [id, t] of Object.entries(text)) {
    if (typeof t.stem !== 'string') continue;
    const orig = bankStem.get(id);
    if (t.stem === orig) continue;
    if (norm(t.stem) !== norm(orig)) continue;
    if (!(orig.indexOf('\n') < 0 && t.stem.indexOf('\n') >= 0)) bad.push(id);
  }
  assert.deepEqual(bad, [], '空白级覆盖没有真的加换行：' + bad.join(', '));
});
