/* test/rail-contrast.test.js — 侧栏配色与主题一致且文字对比度过 WCAG AA
 *
 * 侧栏颜色已并入主题（浅色白底、暗黑深底），不再允许独立自定义色。
 * 这里在 vm 里跑真实 theme.js，验证旧自定义色 key 会被清掉、切主题后侧栏同步切换、
 * 两套侧栏色板上的文字/图标/选中叠层都达到对比度要求。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(resolve(ROOT, 'theme.js'), 'utf8');

function makeEnv(initial = {}) {
  const attrs = {}, props = {};
  const root = {
    style: { setProperty(k, v) { props[k] = v; } },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) { return attrs[k] == null ? null : attrs[k]; }
  };
  const store = new Map(Object.entries(initial));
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
  return { props, attrs, store, env: sandbox };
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

function assertContrast(p, bgHex) {
  const bg = hexRgb(bgHex);
  assert.equal(p['--rail-bg'], bgHex);
  for (const role of ['ink', 'strong', 'muted']) {
    const r = ratio(hexRgb(p['--rail-' + role]), bg);
    assert.ok(r >= 4.5, `${bgHex} 上 --rail-${role} 对比度 ${r.toFixed(2)}:1`);
  }
  for (const role of ['icon', 'accent']) {
    const r = ratio(hexRgb(p['--rail-' + role]), bg);
    assert.ok(r >= 3, `${bgHex} 上 --rail-${role} 对比度 ${r.toFixed(2)}:1`);
  }
  for (const role of ['active', 'hover']) {
    const r = ratio(hexRgb(p['--rail-strong']), over(rgba(p['--rail-' + role]), bg));
    assert.ok(r >= 4.5, `${bgHex} 上 --rail-${role} 叠层后对比度 ${r.toFixed(2)}:1`);
  }
}

test('旧自定义侧栏色启动即清除，侧栏始终跟随主题切换', () => {
  const h = makeEnv({ tdsat_rail_tint: '#12233f', tdsat_theme: 'dark' });
  assert.equal(h.store.has('tdsat_rail_tint'), false, '旧 tdsat_rail_tint 没有清掉');
  assert.equal(h.env.TDSetRailTint, undefined, '不应再暴露独立侧栏换色接口');
  assert.equal(h.props['--rail-bg'], '#151619');
  assert.equal(h.attrs['data-rail-custom'], '0');
  assertContrast(h.props, '#151619');

  h.env.TDSetTheme('light');
  assert.equal(h.props['--rail-bg'], '#ffffff', '切浅色后侧栏必须变白底');
  assert.equal(h.attrs['data-rail-custom'], '0');
  assertContrast(h.props, '#ffffff');

  h.env.TDSetTheme('dark');
  assert.equal(h.props['--rail-bg'], '#151619', '切回暗黑后侧栏恢复深底');
  assertContrast(h.props, '#151619');
});
