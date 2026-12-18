/* 跨题翻页时旧图形残留：双面板（pairchart）题的外框 `.td-figure-pair` 加
   两个面板包裹 `.td-figure`，原先只删除 querySelector 命中的第一个，旧图
   留在题卡里；下一题题干更新后，旧图仍叠在下面（R03-125 点图题上显示
   了上一题 R03-124 的直方图）。这里把 drill.js / exam.js 里真实的清图
   片段抽进沙箱执行，验证翻页过渡后旧图块全部脱离题卡。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('path');
const { runSource } = require('./lib/source-runtime');

const W = {};
global.window = W;
require(path.join(__dirname, '..', 'figures.js'));
require(path.join(__dirname, '..', 'data', 'figures.js'));

const drillSrc = fs.readFileSync(path.join(__dirname, '..', 'drill.js'), 'utf8');
const examSrc = fs.readFileSync(path.join(__dirname, '..', 'exam.js'), 'utf8');

const FIGURE_SELECTOR = '.td-figure, .td-figure-pair';

/* 最小假题卡：querySelectorAll 按类名（逗号分隔）命中，remove 真正摘出子节点。 */
function fakeQuestion() {
  const el = {
    children: [],
    querySelectorAll(sel) {
      const cls = sel.split(',').map((s) => s.trim().slice(1));
      return el.children.filter((c) => (c.cls || '').split(/\s+/).some((x) => cls.includes(x)));
    },
    appendChild(node) { el.children.push(node); },
  };
  return el;
}
function figureNode(parent, cls) {
  return { cls, remove() { const i = parent.children.indexOf(this); if (i >= 0) parent.children.splice(i, 1); } };
}

test('双面板直方图题产出外框加两个面板包裹', () => {
  const html = W.TD_FIG.showFigure({ id: 'R03-123' });
  assert.ok(html, 'R03-123 缺图形');
  assert.ok(html.includes('class="td-figure-pair"'), '双面板缺外框 .td-figure-pair');
  const panels = html.match(/class="td-figure td-figure--svg"/g) || [];
  assert.strictEqual(panels.length, 2, '两个面板应各带一个包裹');
});

test('练习页翻页：旧双面板图块全部脱离题卡', () => {
  const m = drillSrc.match(/var old = els\.question\.querySelectorAll\([^)]*\);[\s\S]*?old\.forEach\(function \(n\) \{ n\.remove\(\); \}\);/);
  assert.ok(m, 'drill.js 找不到清图片段');
  const q = fakeQuestion();
  const oldPair = figureNode(q, 'td-figure-pair');
  const oldA = figureNode(q, 'td-figure td-figure--svg');
  const oldB = figureNode(q, 'td-figure td-figure--svg');
  q.children.push(oldPair, oldA, oldB);
  // 跑 drill.js 真实清图代码
  runSource(m[0], { els: { question: q } });
  assert.strictEqual(q.children.length, 0, '旧双面板图块残留了下来');
});

test('模考页翻页：旧双面板图块全部脱离题卡', () => {
  const m = examSrc.match(/const old = qEl\.querySelectorAll\([^)]*\);[\s\S]*?old\.forEach\(\(n\) => n\.remove\(\)\);/);
  assert.ok(m, 'exam.js 找不到清图片段');
  const q = fakeQuestion();
  const oldPair = figureNode(q, 'td-figure-pair');
  const oldA = figureNode(q, 'td-figure td-figure--svg');
  q.children.push(oldPair, oldA);
  runSource(m[0], { qEl: q });
  assert.strictEqual(q.children.length, 0, '旧图块残留了下来');
});

test('清图选择器覆盖双面板外框，不只扫面板', () => {
  assert.ok(drillSrc.includes(FIGURE_SELECTOR), 'drill.js 清图选择器漏了 .td-figure-pair');
  assert.ok(examSrc.includes(FIGURE_SELECTOR), 'exam.js 清图选择器漏了 .td-figure-pair');
});

test('新题图块按自身题面渲染（15 点点图）', () => {
  const html = W.TD_FIG.showFigure({ id: 'R03-125' });
  assert.ok(html.includes('scatter plot'), 'R03-125 应是 15 点点图');
  assert.strictEqual((html.match(/<circle/g) || []).length, 15);
});
