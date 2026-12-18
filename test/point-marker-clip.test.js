/* 落在坐标轴边缘的离散点（x=min / x=max）不能被绘图矩形裁掉半颗——
   之前点标记和曲线一起进了 clip 组，边界点只剩一个逗号状的弧。
   这里钉死：点圆圈排在裁剪组 </g> 之后，边界点完整保留。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const W = {};
global.window = W;
require(path.join(__dirname, '..', 'figures.js'));
require(path.join(__dirname, '..', 'data', 'figures.js'));

test('R03-126 十三个点全部渲染，边界点不被裁剪组切掉', () => {
  const html = W.TD_FIG.showFigure({ id: 'R03-126' });
  const circles = html.match(/<circle/g) || [];
  assert.strictEqual(circles.length, 13, '点图应画出 13 个点');

  // 裁剪组闭合标签必须在第一个点圆圈之前：点标记脱离 clip 组。
  const firstCircle = html.indexOf('<circle');
  const clipClose = html.indexOf('</g>');
  assert.ok(clipClose > 0 && firstCircle > clipClose, '点圆圈仍在裁剪组内，边界点会被切半');

  // 左右边缘（x=1、x=5）的点坐标仍在生成结果里。
  assert.ok(html.includes('cx="60.0"'), '左边缘点丢失');
  assert.ok(html.includes('cx="422.0"'), '右边缘点丢失');
});

test('曲线/柱体仍留在裁剪组内（点标记脱离不影响其它系列）', () => {
  const html = W.TD_FIG.showFigure({ id: 'R03-124' }); // 单直方图
  const gClip = html.indexOf('<g clip-path');
  const rects = [...html.matchAll(/<rect/g)].map((m) => m.index);
  // 第一个 rect 是 clipPath 定义框；其后的柱体矩形必须落在裁剪组里。
  const barRect = rects[1];
  assert.ok(barRect > gClip, '柱体被移出裁剪组');
});

test('全库点图：边缘点都落在 SVG 可视区内，不会被 viewBox 切半', () => {
  const SPECS = W.TD_FIG_SPECS;
  let pointSpecs = 0;
  for (const [id, spec] of Object.entries(SPECS)) {
    const panels = spec.panels || [spec];
    const hasPoints = panels.some((p) => (p.series || []).some((s) => s.kind === 'points'));
    if (!hasPoints) continue;
    pointSpecs += 1;
    const html = W.TD_FIG.showFigure({ id });
    // 每个 <svg> 一段：解析它的 viewBox 宽度与内部圆点 cx，左右各留半径 3 余量。
    const svgs = html.split(/<svg\b/).slice(1);
    for (const svg of svgs) {
      const vb = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
      const width = vb ? Number(vb[1]) : 440;
      const cxs = [...svg.matchAll(/<circle cx="([\d.]+)"/g)].map((m) => Number(m[1]));
      for (const cx of cxs) {
        assert.ok(cx >= 4 && cx <= width - 4, `${id} 边缘点 cx=${cx} 超出 viewBox 宽 ${width}，会被切半`);
      }
    }
  }
  assert.ok(pointSpecs > 0, '没扫到任何点图规格');
});
