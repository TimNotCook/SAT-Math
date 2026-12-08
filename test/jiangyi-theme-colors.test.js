/* 讲义矢量图是手绘 SVG：历史实现把墨色/点色/强调色写死成深色，
   深色主题下线和点与背景几乎融在一起。这里守两件事：
   1）所有颜色走 --fig-* 主题变量，深/浅主题各自有值；
   2）不再出现直接写死的 fill="#..." / stroke="#..."。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function load() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data', 'jiangyi_figures.js'), 'utf8'), box);
  return box.window.JY_FIG;
}

test('讲义矢量图使用主题色变量，深色模式不再写死深色墨线', () => {
  const fig = load();
  const darkInk = ['#162c46', '#0f2a47', '#c2410c', '#1C2634', '#26313F'];
  const svg = fig.render('JY2-054');
  assert.match(svg, /var\(--fig-dot/, '点图没有使用 --fig-dot 主题变量');
  assert.match(svg, /var\(--fig-ink/, '点图坐标轴没有使用 --fig-ink 主题变量');

  for (const id of Object.keys(fig.specs)) {
    const out = fig.render(id);
    assert.ok(!/(?:fill|stroke)=["']#[0-9a-f]{3,8}/i.test(out), id + ' 仍有写死的 fill/stroke 颜色');
  }
});

test('四联点图的四个面板都继承主题点色', () => {
  const fig = load();
  const svg = fig.render('JY2-054');
  assert.strictEqual((svg.match(/var\(--fig-dot/g) || []).length >= 4, true, '四联点图不是每个面板都带主题点色');
});
