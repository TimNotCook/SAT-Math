/* 审计 01-001 的核验：传言"五道生效图形选择题选项文本全空，无 spec 也无位图 → 四个死按钮"。
 * 实测结论：这五题本来就不该有文字选项（choices 为空是设计），选项图由 data/figures.js 的
 * TD_CHOICE_GRAPHS 提供。本测试把"20 个选项都能渲染出非空 SVG"钉住，防止以后 spec 被误删
 * 才真的变成死按钮。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const QIDS = ['U1-01', 'TD-22-14', 'TD-33-18', 'TD-33-19', 'SR-232'];

function loadFig() {
  const sandbox = { console, document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) } };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'figures.js'), 'utf8'), sandbox, { filename: 'figures.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/figures.js'), 'utf8'), sandbox, { filename: 'data/figures.js' });
  return sandbox.TD_FIG;
}

test('01-001：五道图形选择题的 20 个选项都能渲染出非空选项图', () => {
  const FIG = loadFig();
  assert.ok(FIG && typeof FIG.choiceGraph === 'function', 'chooseGraph 渲染器没加载');
  for (const q of QIDS) {
    for (const L of ['A', 'B', 'C', 'D']) {
      const svg = FIG.choiceGraph({ id: q }, L) || '';
      assert.ok(svg.length > 200, q + ' 选项 ' + L + ' 渲染为空或过短（' + svg.length + ' 字符），会变成死按钮');
      assert.ok(svg.includes('<svg'), q + ' 选项 ' + L + ' 不是矢量图');
    }
  }
});
