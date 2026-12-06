/* 图形宽度护栏：手写 <svg viewBox=…> 不带 width/height 时，浏览器按 300×150
   的默认盒子渲染，440 宽的 viewBox 在窄容器/放大视口里就会溢出并被外层裁掉，
   用户只看到图形的一个角。这两条把「加类」「加宽度规则」钉住。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function loadRenderers() {
  const win = {};
  const doc = { createElement: () => ({ set innerHTML(v) { this._v = v; }, get firstChild() { return { nodeType: 1 }; } }), querySelector: () => null, body: {} };
  const sandbox = { window: win, document: doc, console };
  for (const f of ['data/figures.js', 'figures.js']) {
    new Function('window', 'document', 'console', fs.readFileSync(path.join(ROOT, f), 'utf8'))(win, doc, console);
  }
  return win;
}

test('手写矢量图都会带上宽度约束类', () => {
  const win = loadRenderers();
  const specs = win.TD_FIG_SPECS || {};
  const ids = Object.keys(specs).filter(k => specs[k] && specs[k].type === 'rawSvg');
  assert.ok(ids.length > 20, 'rawSvg 图应多于 20 张，实际 ' + ids.length);
  const bad = [];
  for (const id of ids) {
    const html = win.TD_FIG.showFigure({ id });
    if (!html) { bad.push(id + ': 空输出'); continue; }
    if (!/class="td-figsvg"/.test(html)) bad.push(id + ': 缺 td-figsvg 类');
    const tag = (html.match(/<svg[^>]*>/) || [''])[0];
    if (/width=['"]\d/.test(tag)) bad.push(id + ': 写死像素宽度');
  }
  assert.deepEqual(bad, []);
});

test('图卡把直接子 svg 锁在容器宽度内', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /\.td-figure--svg>svg\{[^}]*width:100%/, '缺少 .td-figure--svg>svg 宽度规则');
  const figs = fs.readFileSync(path.join(ROOT, 'figures.js'), 'utf8');
  assert.ok(figs.includes("'<svg class=\"td-figsvg\" '"), 'rawSvg 未给裸 svg 注入类');
});

test('窄屏数据表改成堆叠卡片，表头不会把页面撑出横滚', () => {
  const win = loadRenderers();
  const simple = win.TD_FIG.showFigure({ id: 'TD-25-29' });
  assert.match(simple, /data-stack="1"/, '简单表头未标记可堆叠');
  assert.match(simple, /data-label="Data set A frequency"/, '简单表头未写进 data-label');
  const grouped = win.TD_FIG.showFigure({ id: 'R03-361' });
  assert.match(grouped, /data-stack="1"/, '两行表头未标记可堆叠');
  assert.match(grouped, /data-label="Number of points per round · 6 to 13 points"/, '分组表头丢了组名');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /@media\(max-width:520px\)\{[\s\S]*?\.td-data-table\[data-stack="1"\]/, '缺窄屏堆叠表规则');
  assert.match(css, /\.td-data-table\[data-stack="1"\] td::before\{content:attr\(data-label\)/, '堆叠卡片缺表头标签');
});

test('双面板统计图在窄屏换行，不再把页面撑宽', () => {
  const win = loadRenderers();
  const html = win.TD_FIG.showFigure({ id: 'R03-123' });
  assert.match(html, /class="td-figure-pair"/, '双面板容器缺失');
  assert.match(html, /flex-wrap:wrap/, '双面板仍强制不换行');
  assert.match(html, /class="td-pair-cell"[^>]*max-width:100%/, '双面板未限制最大宽度');
});

test('窄屏表格选项按选项卡宽度收缩，不把 ABCD 推出屏幕', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /@media\(max-width:520px\)\{[\s\S]*?\.drill-choice-text \.td-choice-table\{width:100%!important;table-layout:fixed/, '缺窄屏选项表格宽度规则');
  assert.match(css, /\.drill-choices\.is-table-choices \.drill-choice\{padding:8px!important;gap:6px!important\}/, '选项表格未给数字留出可读宽度');
  assert.match(css, /\.drill-choice-text \.td-choice-table th,[\s\S]*?\.drill-choice-text \.td-choice-table td\{min-width:0!important;padding:1px 2px!important\}/, '选项表格单元格仍有 56px 最小宽度');
});
