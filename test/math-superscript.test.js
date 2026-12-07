/* 裸 "^" 指数必须渲染成上标。
   题库里有 18 道题把上标写成 x^2 / 2^x / ^(t-12)（原书印的是上标），
   fmtMath 只认 ^{...}，于是 "^(t-12)" 会原样印给考生。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

function load(file, key) {
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sb);
  return sb.window[key];
}
const F = load('figures.js', 'TD_FIG');
const BANK = load('data/questions.js', 'TD_BANK');
const TXT = load('data/text.js', 'TD_TEXT');

test('fmtMath：裸指数渲染成上标', () => {
  const cases = [
    ['y=-16(x-6.8)^2+740', 'y=-16(x-6.8)<sup>2</sup>+740'],
    ['c = 1,600(1.05)^m', 'c = 1,600(1.05)<sup>m</sup>'],
    ['C(t)=210(58/57)^(t-12)+7', '<sup>t-12</sup>'],
    ['f(x)=a^x+b', 'a<sup>x</sup>'],
    ['80pi cm^3', 'cm<sup>3</sup>'],
  ];
  for (const [raw, expect] of cases) {
    const html = F.fmtMath(raw);
    assert.ok(!html.includes('^'), `残留裸 ^：${raw} → ${html}`);
    /* fmtMath 会把代数式里的半角连字符换成不换行连字符 U+2011（窄屏不从减号处断开），
       视觉一模一样但码位不同：比对时归一化回去，别让这条排版规则误报成渲染失败。 */
    assert.ok(html.replace(/\u2011/g, '-').includes(expect), `${raw} → ${html}`);
  }
  /* ^{...} 不许被二次处理 */
  assert.strictEqual(F.fmtMath('2^{x+2}'), '2<sup>x+2</sup>');
});

test('全库：渲染后题干/选项/提示里不残留裸 ^', () => {
  const leaks = [];
  const items = (q) => {
    const out = [[q.stem || '', 'stem']];
    if (q.hint) out.push([q.hint, 'hint']);
    const t = TXT[q.id] || {};
    const ch = (q.choices && q.choices.length) ? q.choices : Object.values(t.choices || {});
    ch.forEach((v, i) => out.push([String(v), 'choice' + i]));
    return out;
  };
  for (const q of BANK.questions) {
    for (const [raw, where] of items(q)) {
      const plain = F.fmtMath(raw).replace(/<[^>]+>/g, '');
      if (plain.includes('^')) leaks.push(`${q.id} ${where}: ${plain.slice(0, 60)}`);
    }
  }
  assert.strictEqual(leaks.length, 0, '残留裸 ^：' + leaks.slice(0, 5).join(' / '));
});

test('TD-31-25：题干用 π 而不是 pi（练习册 P145 #25 原页）', () => {
  const q = BANK.questions.find((x) => x.id === 'TD-31-25');
  assert.ok(q, '缺 TD-31-25');
  assert.ok(q.stem.includes('\u03c0'), '题干应含 π');
  assert.ok(!/\bpi\b/.test(q.stem.replace(/\u03c0/g, '')), '题干不该出现 "pi"');
});
test('fmtMath：根号里套分数要印成「根号横线 + 上下叠分式」', () => {
  const cases = ['\u2074\u221a(1/b^{3})', '\u221a(x/y) - 19', '\u221a((5x\u22124z)/(20x\u00b2z\u00b2))', '\u221a(1/(4xz\u00b2-5x\u00b2z))'];
  for (const raw of cases) {
    const html = F.fmtMath(raw);
    assert.ok(/td-sqrt[\s\S]*td-frac/.test(html), `根号里应是叠分式：${raw} \u2192 ${html}`);
    assert.ok(!html.replace(/<[^>]+>/g, '').includes('/'), `叠分式里不该留斜杠：${raw} \u2192 ${html}`);
  }
  /* 根号里没有分数时不许动 */
  const plain = F.fmtMath('\u221a((x-2)^{2})');
  assert.ok(!plain.includes('td-frac'), `不该把普通根式改成叠分式：${plain}`);
});
test('fmtMath：分式分子带系数/π/上标时整串压成分子（不许只取一个字符）', () => {
  const num = (html) => (html.match(/td-num[^>]*>([^<]*)/) || [])[1] || '';
  assert.strictEqual(num(F.fmtMath('20\u03c0x/(\u03c0\u00b2-x\u00b2)')), '20\u03c0x');
  assert.strictEqual(num(F.fmtMath('20\u03c0\u00b2/(\u03c0\u00b2 - x\u00b2)')), '20\u03c0\u00b2');
  assert.strictEqual(num(F.fmtMath('5\u03c0/4')), '5\u03c0');
  assert.strictEqual(num(F.fmtMath('prs/(pr + ps + rs)')), 'prs');
  assert.ok(num(F.fmtMath('prs/(pr + ps + rs)')) !== '', '应压成叠分式');
});

test('fmtMath：简单分式有可访问名时，视觉分子分母不再进读屏树', () => {
  const html = F.fmtMath('2/7');
  assert.match(html, /role="math" aria-label="2 over 7"/, html);
  assert.match(html, /td-num" aria-hidden="true">2/, html);
  assert.match(html, /td-den" aria-hidden="true">7/, html);
});

test('stemHTML：首行裸公式单独成块，练习页和模考页共用', () => {
  const html = F.stemHTML('3x + 2y = 12\nWhat is the value of x?');
  assert.ok(html.startsWith('<div class="stem-eq-group"><span class="stem-eq">'), '首行没被包成公式块：' + html);
  assert.ok(html.includes('What is the value of x?'), '正文被吞掉：' + html);
  assert.ok(!F.stemHTML('A line passes through the origin.\nWhich equation?').includes('stem-eq'),
    '普通句子不该被误判成公式');
  /* 连续公式行（方程组）必须整组进公式块，不能只包第一行——否则一行粗一行细。 */
  const sys = F.stemHTML('8x + 7y = 9\n24x + 21y = 27\nFor each real number r, which of the following points lies on the graph?');
  assert.ok((sys.match(/stem-eq/g) || []).length === 3, '两行方程组没整组（含外层 group 类名）进公式块：' + sys);
  /* 真机公式行：变量斜体、减号是 −（不是加粗正文）。 */
  const ineq = F.stemHTML('y < -6x - 22\ny > -4x - 7\nFor which of the following tables?');
  assert.ok(ineq.includes('<i>y</i>') && ineq.includes('<i>x</i>'), '变量没斜体：' + ineq);
  assert.ok(ineq.includes('\u2212'), '减号没换成数学减号：' + ineq);
  assert.ok(!/font-weight/.test(ineq), '公式行不该带字重内联样式');
  const drill = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  const exam = fs.readFileSync(path.join(ROOT, 'exam.js'), 'utf8');
  assert.ok(drill.includes('TD_FIG.stemHTML'), '练习页没走共享题干排版');
  assert.ok(exam.includes('TD_FIG.stemHTML'), '模考页没走共享题干排版');
});
