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
  const css = fs.readFileSync(path.join(ROOT, 'bluebook.css'), 'utf8');
  assert.match(css, /\.td-figure--svg>svg\{[^}]*width:100%/, '缺少 .td-figure--svg>svg 宽度规则');
  const figs = fs.readFileSync(path.join(ROOT, 'figures.js'), 'utf8');
  assert.ok(figs.includes("'<svg class=\"td-figsvg\" '"), 'rawSvg 未给裸 svg 注入类');
});
