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
