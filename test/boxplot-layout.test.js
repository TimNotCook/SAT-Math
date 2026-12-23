/* 多组箱线图回归：两组必须上下分行、各自带分组标签，不能叠在同一中线。
   R03-121（两只瞪羚群体重）历史 bug：两个 box series 都画在画布中线，
   第二组被盖住，站点只剩一条箱线图。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function boot() {
  const W = {};
  global.window = W;
  require(path.join(ROOT, 'figures.js'));
  require(path.join(ROOT, 'data', 'figures.js'));
  return W;
}

const W = boot();
const SPECS = W.TD_FIG_SPECS;
const chart = W.TD_FIG.chart;

function boxRects(html) {
  const out = [];
  const re = /<rect x="([\d.]+)" y="([\d.]+)"[^>]*var\(--fig-box-soft/g;
  let m;
  while ((m = re.exec(html))) out.push({ x: parseFloat(m[1]), y: parseFloat(m[2]) });
  return out;
}

function medianLines(html) {
  const out = [];
  const re = /<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="[^"]+" stroke-width="1.8"\/>/g;
  let m;
  while ((m = re.exec(html))) {
    if (Math.abs(parseFloat(m[1]) - parseFloat(m[3])) < 1e-9) {
      out.push({ x: parseFloat(m[1]), y: parseFloat(m[2]) });
    }
  }
  return out;
}

test('R03-121 两组箱线图上下分行、标签齐全，中位数位置与答案 C 一致', () => {
  const html = chart(SPECS['R03-121']);
  assert.match(html, />Group 1</);
  assert.match(html, />Group 2</);
  // 分组标签必须画在 series 裁剪组之外，否则被 clip 矩形切掉、页面上不可见
  const closeIdx = html.indexOf('</g>');
  assert.ok(html.indexOf('Group 1') > closeIdx, 'Group 1 标签必须在裁剪组之外，避免被裁掉');
  assert.ok(html.indexOf('Group 2') > closeIdx, 'Group 2 标签必须在裁剪组之外，避免被裁掉');

  const rects = boxRects(html);
  assert.equal(rects.length, 2, '应画出两条箱体');
  rects.sort((a, b) => a.y - b.y);
  assert.ok(Math.abs(rects[1].y - rects[0].y) > 30, '两条箱体必须上下错开，不能叠在同一中线');

  const medians = medianLines(html);
  assert.equal(medians.length, 2);
  medians.sort((a, b) => a.y - b.y);
  // Group 1 中位数 25 > Group 2 中位数 24：横轴越大越靠右，上位者应在右侧
  assert.ok(medians[0].x > medians[1].x, 'Group 1 中位数应在 Group 2 右侧');

  const g1 = SPECS['R03-121'].series[0];
  const g2 = SPECS['R03-121'].series[1];
  assert.ok(g1.med > g2.med, 'spec 中 Group 1 中位数应大于 Group 2（答案 C）');
});

test('单组箱线图仍居中，只画一条箱体', () => {
  const html = chart(SPECS['TD-25-05']);
  assert.equal(boxRects(html).length, 1);
});
