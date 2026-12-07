/* 01-010 复核：54 条 figure_desc 不是 54 张缺图。
 * 其中 SR-232 已有四张选项图；SR-215/228/229/230/238/239/240/241 是题干表格或坐标图；
 * 其余 45 条只是“竖排分数/居中方程/根号横线”的排版说明，题干已按横排转写。
 * 硬塞一张图反而会重复题干。这里把分类和真图渲染一起钉住，
 * 防止下一次审计再把“figure_desc 很多”误报成“图全 404”。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const STEM_FIGURES = ['SR-215', 'SR-228', 'SR-229', 'SR-230', 'SR-238', 'SR-239', 'SR-240', 'SR-241'];
const CHOICE_FIGURE = 'SR-232';
const VISUAL_TEXT = /坐标图|抛物线|散点图|曲线|图像|表格|柱状|直方|折线|方格|图形/;

function load() {
  const sandbox = { console, document: { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) } };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/text.js'), 'utf8'), sandbox, { filename: 'data/text.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'figures.js'), 'utf8'), sandbox, { filename: 'figures.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data/figures.js'), 'utf8'), sandbox, { filename: 'data/figures.js' });
  return sandbox;
}

test('01-010：53 条无位图 figure_desc 里只有 8 条题干真图，其余 45 条是排版说明', () => {
  const W = load();
  const all = Object.keys(W.TD_TEXT).filter((id) => W.TD_TEXT[id] && W.TD_TEXT[id].figure_desc);
  assert.equal(all.length, 54, 'figure_desc 总数变了，重新核对分类');
  const noFigure = all.filter((id) => !(W.TD_TEXT[id].figure && W.TD_TEXT[id].figure.length));
  assert.equal(noFigure.length, 53, '“有描述但 figure 为空”的条目数变了');
  const visual = all.filter((id) => VISUAL_TEXT.test(W.TD_TEXT[id].figure_desc)).sort();
  assert.deepEqual(visual, [...STEM_FIGURES, CHOICE_FIGURE].sort(), '真图题清单变了');
  assert.equal(all.length - visual.length, 45, '排版说明条目数变了');
  assert.equal(noFigure.filter((id) => !STEM_FIGURES.includes(id)).length, 45, '无位图条目里仍有 45 条只是排版说明');

  for (const id of STEM_FIGURES) {
    assert.ok(W.TD_FIG_SPECS[id], id + ' 缺 TD_FIG_SPECS，会掉到“图形暂缺”');
    const html = W.TD_FIG.showFigure({ id, stem: 'see figure', type: 'mcq' }) || '';
    assert.ok(html.length > 300, id + ' 渲染为空或过短：' + html.length);
    assert.ok(html.includes('<svg') || html.includes('<table'), id + ' 既不是矢量图也不是表格');
    assert.ok(!html.includes('td-figure--missing'), id + ' 落到了“图形暂缺”兜底');
  }
  for (const L of ['A', 'B', 'C', 'D']) {
    const svg = W.TD_FIG.choiceGraph({ id: CHOICE_FIGURE }, L) || '';
    assert.ok(svg.includes('<svg') && svg.length > 200, CHOICE_FIGURE + ' 选项 ' + L + ' 没渲染出图');
  }
});

test('图形描述成为 SVG 的可访问名，英文通用名不再独占', () => {
  const W = load();
  const html = W.TD_FIG.showFigure({ id: 'SR-228', stem: 'see figure', type: 'mcq' }) || '';
  assert.match(html, /aria-label="[^"]*坐标图/, 'SR-228 的图形描述没有进入 aria-label');
  assert.match(html, /lang="zh-CN"/, '中文图形描述没有标 zh-CN');
  assert.ok(!html.includes('aria-label="geometry figure"'), '仍只报英文通用名');
});

test('选项图的可访问名要能区分四条线，而不是四个「选项 A/B/C/D」', () => {
  const W = load();
  const labels = [];
  for (const L of ['A', 'B', 'C', 'D']) {
    const svg = W.TD_FIG.choiceGraph({ id: 'U1-01' }, L) || '';
    assert.ok(svg.includes('<span class="td-choicegraph">'), L + ' 的选项图外层仍是 button 里不合法的 div');
    assert.ok(!svg.includes('aria-label="geometry figure"'), L + ' 仍只报英文通用名');
    assert.match(svg, /aria-label="graph: line with slope/, L + ' 的可访问名没有说明这是一条什么线');
    const m = svg.match(/aria-label="([^"]*)"/);
    labels.push(m && m[1]);
  }
  assert.equal(new Set(labels).size, 4, '四个选项图的可访问名仍然一样：' + labels.join(' | '));
});
