/* test/shared-logic-consistency.test.js — 同一语义的 N 份实现必须给出同一个答案
 *
 * 这个仓库的业务脚本是「各自自包含的 IIFE」：为了能单独加载、不依赖加载顺序，
 * 每个脚本都自带一份 esc / isEn / ownerNow / secKey。代价是同一段逻辑被抄了
 * 好几份，改一处漏一处。2026-12-21 审计时实测：
 *
 *   · isEn       7 份 → 7 种不同实现（有的只问 TDI18n、有的只读 localStorage、
 *                 有的只读 <html lang>）——英文界面会不会闪中文，取决于哪个脚本先跑；
 *   · ownerNow   4 份 → 只有 app-core 那版把 'guest' 归空，另外三份会把 'guest'
 *                 当成账号写进存档，读写两侧比较不上，就会出现「刚做的题算别人的」；
 *   · secKey     2 份 → 讲义版不认 legacy 的 L12、也不认 3.6.T6 这类二级小数；
 *   · esc        7 份 → figures 那版不转单引号，属性里用单引号包裹就会破。
 *
 * 这里不 grep 源码，而是把每一份实现抽进沙箱，喂同一组输入，断言它们给出
 * 完全相同的答案。以后再有人改其中一处，这里立刻红。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const h = require('./lib/source-runtime');

const ROOT = path.join(__dirname, '..');

/* 把某个文件里的某个函数抽出来，和一组 globals 一起塞进 vm。
 * __probe 由调用方给出（通常是把被测函数包一层）。 */
function sandboxRaw(block, probe, globals, name) {
  const code = [
    'var window = globalThis;',
    'var document = globalThis.document;',
    'var localStorage = globalThis.localStorage;',
    block,
    'globalThis.__out = (' + probe + ')();',
  ].join('\n');
  return h.runSource(code, globals, name).__out;
}

function sandbox(file, blockPat, probe, globals) {
  return sandboxRaw(h.balancedBlock(h.readText(ROOT, file), blockPat), probe, globals, file);
}

/* esc 的函数体里带正则 /[&<>"']/g，balancedBlock 不跳过正则字面量，会把里面的
 * 引号当成字符串开头导致收不了口。这里按「行首缩进 + 单独的 }」切，够用且不碰共享库。 */
function cutFnByIndent(file, pat) {
  const src = h.readText(ROOT, file);
  const start = src.indexOf(pat);
  assert.ok(start > 0, file + ' 里找不到 ' + pat);
  const ls = src.lastIndexOf('\n', start) + 1;
  const ind = src.slice(ls, start);
  const lines = src.slice(ls).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    out.push(lines[i]);
    if (i > 0 && lines[i] === ind + '}') break;
  }
  return out.join('\n');
}

function stubs(env) {
  return {
    TDI18n: env.i18n === undefined ? undefined : { get: () => env.i18n },
    localStorage: {
      getItem: (k) => (k === 'tdsat_lang' ? (env.ls === null ? null : env.ls) : null),
      setItem: () => { }, removeItem: () => { },
    },
    document: { documentElement: { getAttribute: (n) => (n === 'lang' || n === 'data-lang' ? (env.lang || '') : null) } },
    TD_OWNER: env.owner,
  };
}

test('isEn 七份实现在同一环境下答案一致', () => {
  const users = [
    'analysis.js', 'grid-keys.js', 'history-page.js', 'jiangyi-page.js',
    'site-chrome.js', 'site-nav.js', 'wrong-page.js',
  ];
  const cases = [
    { name: 'i18n 说英文', i18n: 'en', ls: null, lang: '', want: true },
    { name: 'i18n 说中文（localStorage 里还是 en）', i18n: 'zh', ls: 'en', lang: 'en', want: false },
    { name: '没有 i18n，localStorage=en', i18n: undefined, ls: 'en', lang: '', want: true },
    { name: '没有 i18n，localStorage 无关紧要，<html lang>=en', i18n: undefined, ls: null, lang: 'en', want: true },
    { name: '没有 i18n，localStorage=zh 而 lang=en（以 localStorage 为准）', i18n: undefined, ls: 'zh', lang: 'en', want: false },
    { name: '三者都空', i18n: undefined, ls: null, lang: '', want: false },
    { name: 'lang=EN 大写也要认', i18n: undefined, ls: null, lang: 'EN', want: true },
  ];
  for (const c of cases) {
    const got = users.map((f) => sandbox(f, 'function isEn(', 'function () { return isEn(); }', stubs(c)));
    assert.deepEqual(got, new Array(users.length).fill(c.want),
      `「${c.name}」下七份 isEn 应同为 ${c.want}，实际：` +
      users.map((f, i) => f + '=' + got[i]).join(', '));
  }
});

test('ownerNow 四份实现都把 guest 当成「无归属」', () => {
  const users = ['app-core.js', 'exam.js', 'jiangyi-core.js', 'wrong-page.js'];
  const cases = [
    { name: '正常账号', owner: { current: () => 'u_7f3a' }, want: 'u_7f3a' },
    { name: '游客', owner: { current: () => 'guest' }, want: '' },
    { name: 'current 返回空', owner: { current: () => '' }, want: '' },
    { name: '归属模块缺失', owner: undefined, want: '' },
    { name: 'current 抛异常', owner: { current: () => { throw new Error('x'); } }, want: '' },
  ];
  for (const c of cases) {
    const got = users.map((f) => sandbox(f, 'function ownerNow(', 'function () { return ownerNow(); }', stubs(c)));
    assert.deepEqual(got, new Array(users.length).fill(c.want),
      `「${c.name}」下四份 ownerNow 应同为 "` + c.want + '"，实际：' +
      users.map((f, i) => f + '=' + JSON.stringify(got[i])).join(', '));
  }
});

test('secKey 两份实现给同一节次同一排序键', () => {
  const inputs = ['3.6', '3.6.T6', '1.7.T1', 'L12', '2', '10.4', '', 'abc'];
  for (const s of inputs) {
    const probe = 'function () { return secKey(' + JSON.stringify(s) + '); }';
    const app = sandbox('app-core.js', 'function secKey(', probe, Object.assign(stubs({}), {
      isLegacy: (x) => /^L\d+$/.test(x),
    }));
    const jy = sandbox('jiangyi-core.js', 'function secKey(', probe, stubs({}));
    assert.equal(String(jy), String(app), 'secKey("' + s + '") 两份不一致：app-core=' + app + '，jiangyi-core=' + jy);
  }
});

test('secKey 保持既能排序顶层节、也能分开子节', () => {
  const probe = (s) => 'function () { return secKey(' + JSON.stringify(s) + '); }';
  const val = (s) => Number(sandbox('app-core.js', 'function secKey(', probe(s), Object.assign(stubs({}), {
    isLegacy: (x) => /^L\d+$/.test(x),
  })));
  assert.ok(val('3.6') < val('3.7'), '章节顺序错');
  assert.ok(val('3.6') < val('3.6.T6'), '子节必须排在父节之后');
  assert.ok(val('3.6.T6') < val('3.7'), '子节不能挤到下个章节');
  assert.ok(val('L12') > 900, 'legacy 组要排在新编号之后，不能混进 0 段');
  assert.ok(val('L12') < val('L13'));
});

test('figures 的 esc 连单引号一起转，属性里用单引号包裹也不会破', () => {
  const probe = "function () { return esc(\"<a href='x' title=\\\"y\\\">A&B</a>\"); }";
  const out = sandboxRaw(cutFnByIndent('figures.js', 'function esc('), probe, stubs({}), 'figures.js');
  assert.equal(out, '&lt;a href=&#39;x&#39; title=&quot;y&quot;&gt;A&amp;B&lt;/a&gt;');
});

test('esc 的两份纯函数版对同一串给出同一结果', () => {
  const probe = "function () { return esc(\"'\\\"<&>\"); }";
  const a = sandboxRaw(cutFnByIndent('app-core.js', 'function esc('), probe, stubs({}), 'app-core.js');
  const b = sandboxRaw(cutFnByIndent('figures.js', 'function esc('), probe, stubs({}), 'figures.js');
  assert.equal(b, a, 'app-core 与 figures 的 esc 结果不一致：' + JSON.stringify({ a, b }));
});
