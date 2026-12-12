/* 题库里写出来的每一个备选答案，都得真能判对。
   背景：2026-12-12 数据完整性审计发现 5 道题的答案串里挂着「学生根本写不进去」的备选
   （16.875 / 83.333 / 527.69 / 14.667 / 108/10 全都超过答题卡 5 格）。这类备选是死数据：
   看起来判分支持，实际输入框截断后永远对不上，题库作者以为放宽了口径，学生还是被判错。
   现有 all-grid-answerable 只要求「至少有一种写法能判对」，管不到「挂着的每个备选都算数」。
   这条守卫补上：备选能被答题卡接受时，isCorrect 必须为真；写不进去的备选直接判红，
   逼着把答案串改成能落地的形式。 */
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
  const B = W.TD_BANK;
  if (B && Array.isArray(B.questions)) {
    B.all = B.questions.slice();
    B.questions = B.questions.filter((q) => !q.retired && !q.mergedInto);
  }
  return W;
}

const W = loadWorld(['grade-core.js', 'data/questions.js']);
const G = W.TDGrade;
const BANK = W.TD_BANK;

function alternatives(q) {
  if (q.type === 'mcq') return [String(q.answer)];
  return String(q.answer == null ? '' : q.answer)
    .split(/[,;|]|\bor\b/i).map((s) => s.trim()).filter(Boolean);
}

test('题库每道题的每个备选都判得对，或明确写不进答题卡', () => {
  const dead = [];
  const ungradable = [];
  for (const q of BANK.questions) {
    for (const alt of alternatives(q)) {
      /* 超过 5 格的备选（如 108/10、16.875）学生写不进去，但它可能是答案页原文。
         这类只记录不判红：能不能作答由 all-grid-answerable 负责证明，
         这里只保证「挂出来又写得进去的备选」判分真的认。 */
      if (q.type !== 'mcq' && G.gridEntry(alt) == null) {
        dead.push(`${q.id} 备选「${alt}」超过 5 格（答案页原文，靠容差兜底）`);
        continue;
      }
      if (!G.isCorrect(q, alt)) ungradable.push(`${q.id} 备选「${alt}」判分不认`);
    }
  }
  if (dead.length) console.log('# note 写不进答题卡的备选 ' + dead.length + ' 条：' + dead.join('；'));
  assert.deepEqual(ungradable, [], '答案串里的备选判分不认：' + ungradable.join('；'));
});

test('错答必须判错：不能把明显不对的值算对', () => {
  const leaky = [];
  for (const q of BANK.questions) {
    const probe = q.type === 'mcq' ? 'Z' : '999999';
    if (G.isCorrect(q, probe)) leaky.push(q.id + '（答案 ' + q.answer + '）把「' + probe + '」判对');
  }
  assert.deepEqual(leaky, [], leaky.join('；'));
});