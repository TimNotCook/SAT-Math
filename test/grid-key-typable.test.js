/* test/grid-key-typable.test.js
 *
 * 巡检：把 1307 道题库 + 252 道讲义题的填空答案串逐条丢给真实判分器自校，
 * 发现两类隐患——
 *   1) 答案存成长小数（-0.5555555555555556、527.69），而 SAT 填空格字符有限，
 *      学生很难原样敲进去，只能靠等价形式（-5/9、16.87、527.7）蒙对；
 *   2) 答案串里混中文标签（「第一空 250，第二空 123.5」）。
 * 现有数据都能通过某个够短的形式判对，但一旦改数据就会变成死题。这里锁住：
 * 每道填空题至少有一个学生真打得进去的形式能被判分器接受。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const win = {};
for (const f of ['data/questions.js', 'data/text.js', 'data/jiangyi.js', 'grade-core.js']) {
  new Function('window', fs.readFileSync(path.join(ROOT, f), 'utf8'))(win);
}
const G = win.TDGrade;
assert.ok(G && typeof G.isCorrect === 'function', 'grade-core.js 没暴露 TDGrade.isCorrect');

const QS = win.TD_BANK.questions.concat(Object.values(win.JY_BANK));

/* 本站填空框 maxlength=6（drill.js / exam.js 一致；官方卷面是 5 个字符、负号另算 6，
   这里按实际输入框放宽到 6）。按"学生可能敲出来的候选"逐个试：
   答题键本身、四舍五入到 1~5 位小数的形式、以及键里的分数形式。 */
function splitKeys(fld) {
  return String(fld)
    .replace(/[;,|]/g, ' ')
    .split(/\s+/)
    .filter(p => p && p.toLowerCase() !== 'or');
}
function candidates(q) {
  const out = new Set();
  for (const fld of [q.value, q.answer]) {
    if (fld == null) continue;
    splitKeys(fld).forEach(s => out.add(s.trim()));
  }
  const base = q.value == null ? NaN : Number(q.value);
  if (Number.isFinite(base)) {
    for (let d = 0; d <= 5; d++) {
      const s = base.toFixed(d);
      if (!s.includes('.') || s.split('.')[1].length === d) out.add(s);
    }
  }
  return [...out];
}
function typable(s) {
  if (!s) return false;
  let body = s;
  if (body.charAt(0) === '-') body = body.slice(1);
  if (body.length > 6) return false;
  for (const ch of body) {
    if (ch === '.' || ch === '/') continue;
    if (ch < '0' || ch > '9') return false;
  }
  return true;
}
function hasCjk(s) {
  for (const ch of String(s)) {
    const c = ch.charCodeAt(0);
    if (c >= 0x4e00 && c <= 0x9fff) return true;
  }
  return false;
}

test('每道填空题都至少有一个"打得进去且判对"的形式', () => {
  const dead = [];
  for (const q of QS) {
    if (!q || q.type === 'mcq') continue;                      // 选择题不看
    if (Array.isArray(q.choices) && q.choices.length) continue;
    if (q.values && q.values.length > 1) continue;             // 双空题另算
    if (q.value == null && q.answer == null) continue;
    const ok = candidates(q).filter(typable).some(v => {
      try { return G.isCorrect(q, v); } catch (e) { return false; }
    });
    if (!ok) dead.push(q.id + ' :: ' + String(q.value != null ? q.value : q.answer));
  }
  assert.deepEqual(dead, [], '这些填空题没有任何可输入的正确答案形式：\n' + dead.join('\n'));
});

/* 双空题（values 两项）的 answer 是照抄答案页原文（「第一空 250，第二空 123.5」），
   判分走 values、不读这段文字，属于内部记录；其余填空题的 answer 混中文就是真错。 */
test('单空填空的答案串里不许出现中文（否则学生照着敲必然判错）', () => {
  const bad = QS.filter(q => {
    if (q.type === 'mcq') return false;
    if (Array.isArray(q.choices) && q.choices.length) return false;
    if (q.values && q.values.length > 1) return false;
    return hasCjk(q.answer == null ? '' : q.answer);
  }).map(q => q.id);
  assert.deepEqual(bad, [], '这些题的 answer 字段混了中文：' + bad.join(' / '));
});
