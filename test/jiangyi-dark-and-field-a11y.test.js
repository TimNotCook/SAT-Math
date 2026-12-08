/* 2026-12-07：讲义白纸题卡在暗色主题下必须用浅色卡内 token；
   矢量选项必须用 phrasing 容器，并把 SVG 描述留给读屏。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('讲义暗色白卡：卡内 token 不能被暗色覆盖', () => {
  const css = read('styles.css');
  const start = css.indexOf('html[data-theme="dark"] body.jy-page .drill-question{');
  assert.ok(start >= 0, '找不到讲义暗色题卡规则');
  const block = css.slice(start, css.indexOf('html[data-theme="dark"] body.jy-page .drill-questionbar', start));
  assert.match(block, /--paper:\s*#fff/i, '白纸题卡的 --paper 仍是暗色');
  assert.match(block, /--line:\s*#dbe3ec/i, '白纸题卡的边框 token 仍是暗色');
  assert.match(block, /color:\s*#1a1a1a!important/i, '白纸题卡正文仍是浅色');
  assert.match(block, /\.drill-choice\{[^}]*background:\s*#f7f9fa!important/i, '选项卡没有锁回浅色');
  assert.match(block, /\.drill-choice\{[^}]*color:\s*#1a1a1a!important/i, '选项文字没有锁回深色');
  assert.doesNotMatch(block, /--paper:\s*rgba\(255,255,255,\.05\)/i, '旧的暗色 paper token 又回来了');
});

test('矢量选项：span 容器 + SVG 可访问名，不再被“选项 A”覆盖', () => {
  const choice = read('choice-figures.js');
  assert.match(choice, /<span class="td-choicegraph td-choicegraph--field">/, '字段矢量图又塞进了 div');
  assert.doesNotMatch(choice, /<div class="td-choicegraph td-choicegraph--field">/, '字段矢量图仍有 div 容器');
  assert.match(choice, /kind: 'vector', graph: true/, '字段矢量图没有 graph 标记');
  const fig = read('data/jiangyi_figures.js');
  assert.match(fig, /function panelLabel\(p\)/, '矢量图缺少可区分描述');
  assert.match(fig, /aria-label="' \+ esc\(label\) \+ '"/, 'SVG 没有写入 aria-label');
  assert.match(fig, /dot plot of ' \+ vals\.length/, '点图描述没有数据');
  assert.match(fig, /vertical asymptote x = ' \+ num\(c\.h\)/, '有理函数描述没有渐近线');
});

test('表格选项：button 里不再出现 <table>，改用 role=table 的 span', () => {
  const js = read('jiangyi-page.js');
  const start = js.indexOf('function choiceTableHtml(');
  assert.ok(start >= 0, '找不到 choiceTableHtml');
  const block = js.slice(start, js.indexOf('function fmt(', start));
  assert.doesNotMatch(block, /<table/i, 'choiceTableHtml 仍生成 table');
  assert.match(block, /class="td-choice-table" role="table"/, '表格选项缺少 role=table');
  assert.match(block, /class="td-choice-tr" role="row"/, '表格选项缺少行语义');
  assert.match(js, /choiceTableHtml\(cts\[i\]\)/, '选项渲染没有走 span 表格');
});

test('备份失败提示：题号盘也算浮层，不能再叠一层 toast', () => {
  const js = read('folder-backup.js');
  const start = js.indexOf('function layerOpen()');
  assert.ok(start >= 0, '找不到 layerOpen');
  const block = js.slice(start, js.indexOf('function flash(', start));
  assert.match(block, /#questionNav:not\(\[hidden\]\)/, 'layerOpen 仍漏掉题号盘');
  assert.match(block, /#toast\.show/, 'layerOpen 仍漏掉考试页 toast');
});

test('讲义四图选项：每个 SVG 的可访问名不同且带数学信息', () => {
  const vm = require('node:vm');
  const sandbox = { window: {} };
  vm.runInNewContext(read('data/jiangyi_figures.js'), sandbox);
  const F = sandbox.window.JY_FIG;
  assert.ok(F && F.renderPanel, 'JY_FIG.renderPanel 没有导出');
  /* 生产题库里没有四联点图题了；保留一份本地夹具，继续守住点图选项的可访问名。 */
  F.specs['JY2-054'] = { type: 'dotplot', w: 400, h: 130, x: { min: 0, max: 9 }, ticks: [], rows: [],
    panels: {
      A: { type: 'dotplot', w: 400, h: 130, x: { min: 0, max: 9 }, ticks: [0,1,2,3,4,5,6,7,8,9], rowH: 96,
        rows: [{ dots: [{ x: 4, n: 1 }, { x: 5, n: 1 }, { x: 6, n: 2 }, { x: 7, n: 2 }, { x: 8, n: 3 }] }] },
      B: { type: 'dotplot', w: 400, h: 130, x: { min: 0, max: 9 }, ticks: [0,1,2,3,4,5,6,7,8,9], rowH: 96,
        rows: [{ dots: [{ x: 3, n: 1 }, { x: 4, n: 4 }, { x: 5, n: 4 }] }] },
      C: { type: 'dotplot', w: 400, h: 130, x: { min: 0, max: 9 }, ticks: [0,1,2,3,4,5,6,7,8,9], rowH: 96,
        rows: [{ dots: [{ x: 2, n: 2 }, { x: 3, n: 2 }, { x: 4, n: 2 }, { x: 5, n: 3 }] }] },
      D: { type: 'dotplot', w: 400, h: 130, x: { min: 0, max: 9 }, ticks: [0,1,2,3,4,5,6,7,8,9], rowH: 96,
        rows: [{ dots: [{ x: 1, n: 2 }, { x: 3, n: 2 }, { x: 4, n: 1 }, { x: 5, n: 2 }, { x: 8, n: 2 }] }] }
    } };
  const labels = id => ['A', 'B', 'C', 'D'].map(letter => {
    const svg = F.renderPanel(id, letter);
    const m = svg.match(/aria-label="([^"]+)"/);
    return m && m[1];
  });
  const line = labels('JY1-005');
  assert.ok(line.every(Boolean), '直线选项缺少 aria-label');
  assert.strictEqual(new Set(line).size, 4, '四个直线选项的可访问名重复');
  assert.match(line[0], /slope .*y-intercept/i, '直线名没有斜率/截距');

  const shade = labels('JY1-040');
  assert.strictEqual(new Set(shade).size, 4, '四个半平面选项的可访问名重复');
  assert.match(shade.join(' '), /shaded (above|below) the line/i, '半平面名没有阴影方向');

  const rational = labels('JY3-103');
  assert.strictEqual(new Set(rational).size, 4, '四个有理函数选项的可访问名重复');
  assert.match(rational.join(' '), /vertical asymptote/i, '有理函数名没有渐近线');

  const dot = labels('JY2-054');
  assert.strictEqual(new Set(dot).size, 4, '四个点图选项的可访问名重复');
  assert.match(dot[0], /dot plot of \d+ values/i, '点图名没有数据');
});

test('讲义暗色底栏：必须是实底，不能透出白纸题卡', () => {
  const css = read('styles.css');
  const start = css.indexOf('html[data-theme="dark"] body.jy-page .drill-footer{');
  assert.ok(start >= 0, '找不到讲义暗色底栏规则');
  const block = css.slice(start, css.indexOf('html[data-theme="dark"] body.jy-page .drill-footer-section', start));
  assert.match(block, /background:\s*#0b0b0d!important/i, '讲义暗色底栏仍用半透明底');
  assert.doesNotMatch(block, /background:\s*rgba\(255,\s*255,\s*255,\s*\.04\)/i,
    '讲义底栏又变回 4% 白，会透出下面的白纸题卡');
});

test('讲义整题矢量图：所有 SVG 都有可访问名，不能裸着 role=img', () => {
  const vm = require('node:vm');
  const sandbox = { window: {} };
  vm.runInNewContext(read('data/jiangyi_figures.js'), sandbox);
  const F = sandbox.window.JY_FIG;
  const ids = Object.keys(F.specs);
  assert.ok(ids.length > 40, '讲义矢量图规格数量异常');
  const generic = [];
  const missing = [];
  ids.forEach(id => {
    const svg = F.render(id);
    const m = svg.match(/aria-label="([^"]+)"/);
    if (!m || !m[1].trim()) missing.push(id);
    else if (/^(graph|coordinate graph|diagram)$/.test(m[1].trim())) generic.push(id);
  });
  assert.deepStrictEqual(missing, [], '讲义整题 SVG 仍有裸图：' + missing.join(', '));
  assert.deepStrictEqual(generic, [], '讲义整题 SVG 仍只有泛称描述：' + generic.join(', '));

  const quadHtml = F.render('JY1-040');
  assert.match(quadHtml, /<svg[^>]*lang="en"/i, '讲义整图 SVG 缺少英文语言标记');
  const quad = quadHtml.match(/aria-label="([^"]+)"/)[1];
  assert.match(quad, /four graphs labeled A, C, B, D/i, '四图合图没有说明面板');
  assert.match(quad, /shaded (above|below)/i, '四图合图没有阴影方向');

  const raw = F.render('JY4-055').match(/aria-label="([^"]+)"/)[1];
  assert.match(raw, /diagram with labels:/i, 'rawSvg 没有提取图内文字');
});

test('讲义暗色顶栏：跟随页面深色，不出现白带', () => {
  const css = read('styles.css');
  const start = css.indexOf('html[data-theme="dark"] body.jy-page:has(#jyQuiz:not([hidden])) .drill-context{');
  assert.ok(start >= 0, '找不到讲义暗色顶栏规则');
  const block = css.slice(start, css.indexOf('html[data-theme="dark"] body.jy-page:has(#jyQuiz:not([hidden])) .drill-context-section', start));
  assert.match(block, /background:\s*#0b0b0d!important/i, '讲义暗色顶栏仍是白底');
  assert.match(block, /color:\s*#e8e8ea!important/i, '讲义暗色顶栏文字未切到浅色');
});
