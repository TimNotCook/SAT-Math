/* 每一道填空/数值题都必须「学生写得进去、系统判得对」。
   背景：题库的正确答案是计算出来的浮点（14.666666666666666、-0.5555555555555556），
   而 Bluebook 式答题卡只有 5 格（负号、小数点各占一格）。曾经出现过两种真事故：
     · 14 2/3 存成浮点，学生唯一能写的 14.67 被判错（第 42 批修）
     · 14.666 被答题卡截成 14.66，静默吞字（第 43 批补提示）
   这条守卫反过来用一个「学生会怎么写」的枚举（每个 accepted 值拆开、再给 0~3 位小数
   近似、分数换算成小数），要求每题至少有一种 ≤5 格的写法能判对。写不进 = 该题不可作答，
   这道题就是废题。
   2026-11-29 实测：489 道全部通过（3 道一开始报错的都是本测试自身的枚举缺口：
   `-.3267, -.3266, -.326, -.327` 没拆备选、`108/10` 没换算分数）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadWorld(files) {
  const W = {};
  W.window = W;
  const sandbox = { window: W, console, document: { createElement: () => ({}) } };
  for (const f of files) vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  /* 发布版由 bank-loader 剔除 retired/merged；测试直接读源题库，也模拟同一口径。 */
  const B = W.TD_BANK;
  if (B && Array.isArray(B.questions)) {
    B.all = B.questions.slice();
    B.questions = B.questions.filter((q) => !q.retired && !q.mergedInto);
  }
  return W;
}

function forms(raw) {
  const out = new Set();
  for (const p of String(raw == null ? '' : raw).split(/[,;|]|\bor\b/i).map((s) => s.trim()).filter(Boolean)) {
    out.add(p);
    let n = Number(p);
    if (!Number.isFinite(n) && /^-?\d+\/\d+$/.test(p)) {
      const neg = p.startsWith('-');
      const [a, b] = (neg ? p.slice(1) : p).split('/').map(Number);
      n = (neg ? -1 : 1) * a / b;
    }
    if (!Number.isFinite(n)) continue;
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    for (const d of [0, 1, 2, 3]) {
      let s = abs.toFixed(d);
      if (d > 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
      out.add(sign + s);
    }
    out.add(sign + abs.toFixed(2));
  }
  return [...out];
}

test('每道填空题都有 ≤5 格能写、且判对的答案', () => {
  const W = loadWorld(['data/questions.js', 'data/text.js', 'grade-core.js']);
  const G = W.TDGrade;
  const grid = W.TD_BANK.questions.filter((q) => q.type !== 'mcq');
  assert.ok(grid.length > 400, '题库填空题数量异常：' + grid.length);

  const bad = [];
  let tried = 0;
  for (const q of grid) {
    const raw = q.answer != null ? q.answer : q.value;
    let ok = false;
    for (const c of forms(raw)) {
      tried++;
      const entry = G.gridEntry(c);
      if (entry == null) continue;                        // 打不进答题卡
      if (entry.replace(/[-.]/g, '').length > 5) continue; // 超过 5 格
      if (G.isCorrect(q, entry) || G.isCorrect(q, c)) { ok = true; break; }
    }
    if (!ok) bad.push(q.id + ' answer=' + raw);
  }
  assert.deepStrictEqual(bad, [], '这些题写不进或判不对：' + bad.join('、'));
  assert.ok(tried >= grid.length, '枚举次数少于题数，测试可能失效：' + tried);
});

test('判分对错两个方向都成立：改一位就判错', () => {
  const W = loadWorld(['data/questions.js', 'data/text.js', 'grade-core.js']);
  const G = W.TDGrade;
  const grid = W.TD_BANK.questions.filter((q) => q.type !== 'mcq');
  const wrongPass = [];
  for (const q of grid) {
    const raw = q.answer != null ? q.answer : q.value;
    const n = Number(String(raw).split(',')[0]);
    if (!Number.isFinite(n) || n === 0) continue;
    for (const c of [n * 1.5, n * 2, n * 10, n / 3]) {
      const entry = G.gridEntry(String(Number(c.toFixed(2))));
      if (entry == null) continue;
      if (G.isCorrect(q, entry)) wrongPass.push(q.id + ' 把 ' + entry + ' 当成 ' + raw);
    }
  }
  assert.deepStrictEqual(wrongPass, [], '这些错答案被误判为对：' + wrongPass.join('、'));
});
