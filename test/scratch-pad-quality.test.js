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

test('笔迹跟手：位移即墨（只在亚像素抖动处平滑），末端带预测补偿', () => {
  assert.ok(SRC.includes('var k = dPx < 1.2 ? 0.9 : 1'), '缺少 1:1 跟手分支');
  assert.ok(!SRC.includes('(x - lastSmoothed.x) * 0.5'), '固定 0.5 低通应已移除');
  assert.ok(SRC.includes('dx * dx + dy * dy < 0.12'), '采样丢点阈值应缩到 0.35px');
  assert.ok(SRC.includes('ddx * 0.35'), '末端预测只应补 0.35 个点距（补太多会甩出尖刺）');
  assert.ok(SRC.includes('dist * canvas.width > 4'), '慢写不应预测，否则笔尾会摆');
  assert.ok(SRC.includes('dist < 0.012'), '快速甩笔不应预测');
  assert.ok(SRC.includes('0.09'), '压力应做单步限幅');
});

test('粗细稳定：压力只贡献 ±25%，不会鼓包也不会细成灰线', () => {
  assert.ok(SRC.includes('0.72 + pr * 0.55'), '宽度倍率应收敛到 ±25%');
  assert.ok(!SRC.includes('0.4 + p * 1.2'), '旧的 0.4~1.6 压力放大应已移除');
});

test('长笔画分段渲染：每帧只重算末尾一小段，成本与笔长无关', () => {
  assert.ok(/TAIL_MAX = 34/.test(SRC), '缺少分段阈值');
  assert.ok(SRC.includes('function stampRange'), '缺少按段盖章绘制');
  assert.ok(SRC.includes('dist / 0.9'), '盖章密度应为 0.9 物理像素');
  assert.ok(SRC.includes('function mid(i)'), '缺少三点加权路径平滑（突刺/发抖来源）');
  assert.ok(!SRC.includes('left.push'), '左右多边形轮廓应已移除（它是发抖/毛刺的来源）');
  assert.ok(SRC.includes('function anchorLiveTail'), '缺少段固化');
  assert.ok(SRC.includes('ctx.drawImage(live, 0, 0)'), '缺少 live 层合成');
});

test('高采样与原始指针事件', () => {
  assert.ok(SRC.includes('pointerrawupdate'), '缺少 pointerrawupdate');
  assert.ok(SRC.includes('getCoalescedEvents'), '缺少合并事件采样');
});

test('橡皮有自己的三档宽度，且能在橡皮档位下选粗细', () => {
  assert.ok(/ERASER_WIDTHS = \[14, 22, 34\]/.test(SRC), '缺少 ERASER_WIDTHS');
  assert.ok(SRC.includes("widthIdx[idxOf(tool)] = +b.dataset.size"), '尺寸按钮未按当前工具记录');
});
