/* 草稿板书写质量回归：像素橡皮 + 双缓冲 + 跟手采样。
 * 背景（Tim 2026-11-30 反馈）：
 *   · 橡皮很劣质——点一下把整条笔画删掉，想擦一小段却整笔消失；
 *   · 笔不丝滑——固定 0.5 的低通让笔尖永远追在手指后面，且每帧全量重绘。
 * 这里把修复后的关键实现锁住，防止回退。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'scratch-pad.js'), 'utf8');

test('橡皮是像素级擦除（destination-out），不再整笔删除', () => {
  assert.ok(SRC.includes("c.globalCompositeOperation = 'destination-out'"), '缺少 destination-out 擦除');
  assert.ok(!/function eraseAt/.test(SRC), '整笔擦除 eraseAt 应已移除');
  assert.ok(!/removed\.push\(\{ stroke: st, index: i \}\)/.test(SRC), '不应再按整笔 splice 删除');
});

test('渲染走双缓冲：离屏 base + drawImage，不再每帧全量重绘', () => {
  assert.ok(SRC.includes('function rebuildBase'), '缺少 rebuildBase');
  assert.ok(SRC.includes('ctx.drawImage(base, 0, 0)'), 'render 未从离屏 base 拷贝');
});

test('笔迹跟手：低通按速度自适应，快笔不再被 0.5 系数拖慢', () => {
  assert.ok(SRC.includes('var k = dPx > 7 ? 1'), '缺少自适应滤波系数');
  assert.ok(!SRC.includes('(x - lastSmoothed.x) * 0.5'), '固定 0.5 滤波应已移除');
  assert.ok(SRC.includes('dx * dx + dy * dy < 0.36'), '采样丢点阈值应放宽到 0.6px');
});

test('高采样与原始指针事件', () => {
  assert.ok(SRC.includes('pointerrawupdate'), '缺少 pointerrawupdate');
  assert.ok(SRC.includes('getCoalescedEvents'), '缺少合并事件采样');
});

test('橡皮有自己的三档宽度，且能在橡皮档位下选粗细', () => {
  assert.ok(/ERASER_WIDTHS = \[14, 22, 34\]/.test(SRC), '缺少 ERASER_WIDTHS');
  assert.ok(SRC.includes("widthIdx[idxOf(tool)] = +b.dataset.size"), '尺寸按钮未按当前工具记录');
});
