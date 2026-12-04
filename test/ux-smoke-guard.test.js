/* 体验冒烟的「哨兵」：真浏览器断言在 tools/ux_smoke.mjs（跑得慢，不进 node --test）。
   这里只锁三件便宜的、一旦破就必然意味着退化的事实，防止有人把冒烟工具本身删了/绕了。
   背景：2026-12-04 模考页 exam.js 调用了从未定义的 clamp()，启动即 ReferenceError，
   开始按钮永远灰、右侧考试结构永远空——而当时 1100+ 个单测全绿。
   单测只能证明「源码文本没被改」，证明不了「页面打得开、按钮点得动」。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('exam.js 里每个 clamp( 调用之前必须先有定义（2026-12-04 那次整页卡死就是缺它）', () => {
  /* 注释里会提到 clamp()（"以前这里裸调 clamp()"），先剥注释再扫，否则误报。 */
  const src = read('exam.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const def = src.search(/function clamp\s*\(|const clamp\s*=/);
  assert.ok(def > -1, 'exam.js 没有定义 clamp()');
  const calls = [...src.matchAll(/(?<![\w.$])clamp\(/g)].map(m => m.index);
  assert.ok(calls.length > 0, 'exam.js 里居然没有 clamp() 调用，说明逻辑被改走了');
  for (const at of calls) {
    assert.ok(at > def, `exam.js 第 ${src.slice(0, at).split('\n').length} 行的 clamp() 在定义之前使用`);
  }
});

test('启动时解禁开始按钮是初始化最后一步，不能被提前或删掉', () => {
  const src = read('exam.js');
  assert.match(src, /restoreOrIntro\(\);[\s\S]{0,600}\$\('btnStart'\)\.disabled = false;/, 'exam.js 里找不到「先 restoreOrIntro 再解禁 btnStart」的顺序');
  const at = src.indexOf("$('btnStart').disabled = false;");
  assert.ok(src.indexOf('window.__TD_EXAM__') > at, '__TD_EXAM__ 暴露在解禁之前，说明解禁不再是最后一步');
});

test('体验冒烟工具在位，并且 npm run smoke 指向它', () => {
  const tool = read('tools/ux_smoke.mjs');
  assert.match(tool, /Runtime\.exceptionThrown/, '冒烟脚本没抓未捕获异常');
  assert.match(tool, /elementFromPoint/, '冒烟脚本没做「按钮中心点到谁」的命中检查');
  assert.match(tool, /btnStart/, '冒烟脚本没检查开始按钮是否可点');
  const pkg = JSON.parse(read('package.json'));
  assert.match(String(pkg.scripts && pkg.scripts.smoke || ''), /tools\/ux_smoke\.mjs/, 'package.json 缺少 smoke 脚本');
});

test('模考开场卡不许再靠「绝对定位 + 超宽 padding-right」绕过布局（那是把内容压成 26px 的元凶）', () => {
  const css = read('styles.css');
  assert.ok(!/introStartCard[^{]*\{[^}]*padding-right:\s*3\d\dpx/.test(css),
    'styles.css 又给开场卡加了 300px 以上的右侧内边距，1024 下会把内容压扁');
  assert.ok(!/is-mock #introStartCard#introStartCard #btnStart\s*\{[^}]*position:\s*absolute/.test(css),
    'styles.css 又用绝对定位把开始按钮钉在开场卡上，会重新盖住文案');
});
