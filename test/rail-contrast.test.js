/* test/rail-contrast.test.js — 自定义侧栏底色的文字对比度
 *
 * 取色器允许任意颜色，亮度分三档并不能保证 WCAG AA：
 * #ffcc00 上的分组字、#3355ff 上的白色选中字都曾低于 4.5:1。
 * 这里在 vm 里跑真实 theme.js，按用户实际会选到的颜色检查每个文字令牌。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(resolve(ROOT, 'theme.js'), 'utf8');

function makeEnv() {
  const attrs = {}, props = {};
  const root = {
    style: { setProperty(k, v) { props[k] = v; } },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] == null ? null : attrs[k]; }
  };
  const store = new Map();
  const document = {
    documentElement: root,
    body: { appendChild() {} },
    readyState: 'complete',
    querySelector(sel) {
      if (sel === 'meta[name="theme-color"]') return { setAttribute(k, v) { attrs[k] = v; } };
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement() { return { setAttribute() {}, appendChild() {}, querySelector() { return null; }, style: {}, innerHTML: '' }; }
  };
  const sandbox = {
    console,
    document,
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); }
    },
    navigator: { onLine: true },
    location: { protocol: 'https:', hostname: 'example.test', pathname: '/drill.html', href: 'https://example.test/drill.html' },
    performance: { getEntriesByType() { return []; } },
    addEventListener() {},
    setTimeout() { return 0; },
    clearTimeout() {},
    URL,
    Promise,
    Date,
    Number,
    Object,
    Array,
    Math,
    JSON,
    RegExp,
    String,
    Error
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'theme.js' });
  return { props, set(tint) { sandbox.TDSetRailTint(tint); return props; }, env: sandbox };
}

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (rgb) => {
  const c = rgb.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const rgba = (s) => {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) return hexRgb(s);
  return m[1].split(',').slice(0, 4).map((v) => Number(v.trim()));
};
const over = (fg, bg) => {
  const a = fg.length === 4 ? fg[3] : 1;
  return bg.map((v, i) => Math.round(fg[i] * a + v * (1 - a)));
};

test('任意侧栏底色上的文字令牌都达到 WCAG AA', () => {
  const env = makeEnv();
  const colors = ['#ffffff', '#f4f5f7', '#f6f1e7', '#eef4ff', '#ffcc00', '#00ff00', '#ff8000', '#ff00ff', '#3355ff', '#808080', '#767676', '#12233f', '#151619', '#000000'];
  for (const color of colors) {
    const p = env.set(color);
    const bg = hexRgb(color);
    assert.equal(p['--rail-bg'], color, color + ' 底色谱变量未生效');
    for (const role of ['ink', 'strong', 'muted']) {
      const r = ratio(hexRgb(p['--rail-' + role]), bg);
      assert.ok(r >= 4.5, `${color} 上 --rail-${role} 对比度 ${r.toFixed(2)}:1`);
    }
    for (const role of ['icon', 'accent']) {
      const r = ratio(hexRgb(p['--rail-' + role]), bg);
      assert.ok(r >= 3, `${color} 上 --rail-${role} 对比度 ${r.toFixed(2)}:1`);
    }
    /* 选中/悬停是半透明叠层，必须按叠后的实际底色复核文字。 */
    for (const role of ['active', 'hover']) {
      const r = ratio(hexRgb(p['--rail-strong']), over(rgba(p['--rail-' + role]), bg));
      assert.ok(r >= 4.5, `${color} 上 --rail-${role} 叠层后对比度 ${r.toFixed(2)}:1`);
    }
  }
});


test('未选自定义色时侧栏底色跟随主题切换，选了自定义色则保持不变', () => {
  const h = makeEnv();
  h.env.TDSetTheme('dark');
  assert.equal(h.props['--rail-bg'], '#151619', '暗黑主题默认侧栏应深色');
  assert.equal(h.env.document.documentElement.getAttribute('data-rail-custom'), '0');
  h.env.TDSetTheme('light');
  assert.equal(h.props['--rail-bg'], '#ffffff', '浅色主题默认侧栏应白底');
  h.env.TDSetRailTint('#12233f');
  assert.equal(h.props['--rail-bg'], '#12233f');
  assert.equal(h.env.document.documentElement.getAttribute('data-rail-custom'), '1');
  h.env.TDSetTheme('dark');
  assert.equal(h.props['--rail-bg'], '#12233f', '自定义侧栏色不受主题切换影响');
  h.env.TDSetRailTint('');
  assert.equal(h.props['--rail-bg'], '#151619', '清掉自定义色后重新跟随当前暗黑主题');
});
