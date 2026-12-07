/* 顶部提示必须共用一个纵向栈，不能各自 position:fixed;top:12px 精确重叠。
   事故面：离线缺文件（黄条）与配额满（红条）同时出现时，两条提示占同一块矩形，
   后画的整块盖住先画的，用户永远看不到「哪个文件没加载」。
   这里直接跑真实 app-core，用最小 DOM 复现两条提示同时出现，断言：
   1) 只有一个 #tdNoticeHost 宿主，两条提示都是它的子节点（一层）；
   2) 子节点自身不再是 fixed 定位（否则还是会叠在同一坐标）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function el(tag) {
  return {
    tagName: tag, id: '', type: '', className: '', style: {}, attrs: {}, children: [], parentNode: null,
    listeners: {}, _text: '', _html: '',
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; },
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    querySelector() { return el('button'); },
    querySelectorAll() { return []; },
    set textContent(v) { this._text = String(v); },
    get textContent() { return this._text; },
    set innerHTML(v) { this._html = String(v); },
    get innerHTML() { return this._html; },
  };
}

function boot() {
  const body = el('body');
  const document = {
    body,
    documentElement: el('html'),
    getElementById(id) {
      const walk = n => {
        if (n.id === id) return n;
        for (const c of n.children) { const r = walk(c); if (r) return r; }
        return null;
      };
      return walk(body);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: t => el(t),
    createTextNode: t => el('#text'),
  };
  const win = {
    listeners: {},
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    dispatch(t, detail) { (this.listeners[t] || []).forEach(f => f({ detail })); },
  };
  const sandbox = {
    console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { search: '', hash: '', pathname: '/drill.html' },
    document, window: win, URLSearchParams, navigator: { language: 'zh', onLine: true },
    setTimeout: () => 0, clearTimeout() {},
  };
  win.document = document;
  vm.createContext(sandbox);
  for (const f of ['data/questions.js', 'data/aliases.js', 'grade-core.js', 'app-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox);
  }
  return { win, document };
}

test('两条顶部提示同时出现时共用一个纵向栈，不再精确重叠', () => {
  const { win, document } = boot();
  win.dispatch('td:asset-missing', { url: 'https://example.test/figures.png' });
  win.dispatch('td:storage-write-failed', { count: 1, error: 'QuotaExceededError' });

  const host = document.getElementById('tdNoticeHost');
  assert.ok(host, '缺少统一的提示栈宿主');
  const asset = document.getElementById('tdAssetMissing');
  const quota = document.getElementById('tdStorageUnsaved');
  assert.ok(asset && quota, '两条提示都该出现');
  assert.equal(host.children.length, 2, '两条提示应是同一个宿主的兄弟节点');
  assert.equal(asset.parentNode, host, '缺文件提示没挂进提示栈');
  assert.equal(quota.parentNode, host, '配额提示没挂进提示栈');
  assert.equal(asset.style.position, 'static', '提示自身还在 fixed 定位，仍会叠在同一坐标');
  assert.equal(quota.style.position, 'static', '提示自身还在 fixed 定位，仍会叠在同一坐标');
});

test('重复提示只复用一个宿主，不会越叠越多', () => {
  const { win, document } = boot();
  win.dispatch('td:asset-missing', { url: 'a.png' });
  win.dispatch('td:asset-missing', { url: 'b.png' });
  const hosts = document.body.children.filter(n => n.id === 'tdNoticeHost');
  assert.equal(hosts.length, 1, '提示宿主被重复创建');
  assert.equal(hosts[0].children.length, 1, '同一时间只该保留一条缺文件提示');
});

test('提示栈避开顶栏与侧栏，不再盖住设置入口', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /#tdNoticeHost\{--td-notice-left:12px;--td-notice-top:12px\}/,
    '提示栈缺少默认偏移变量');
  assert.match(css, /@media\(min-width:900px\)\{#tdNoticeHost\{--td-notice-left:calc\(var\(--rail-w,0px\) \+ 12px\)\}\}/,
    '桌面提示栈没让开左侧栏宽度');
  assert.match(css, /@media\(max-width:899px\)\{#tdNoticeHost\{[^}]*top:calc\(env\(safe-area-inset-top,0px\) \+ 69px\)/,
    '窄屏提示栈仍压住 53–61px 顶栏');
  assert.match(css, /body:has\(#tdNoticeHost > #tdStorageUnsaved\) \.page-head/,
    '配额提示出现时页面标题没让开，会压住标题');
  assert.match(css, /margin-top:calc\(var\(--td-notice-space,0px\) \+ 12px\)/,
    '标题让位没有按提示实际高度计算，长文案仍会压住标题');
  const core = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.match(core, /top:var\(--td-notice-top,12px\)/, '宿主没用可覆盖的顶部偏移变量');
  assert.match(core, /max-height:calc\(100vh - var\(--td-notice-top,12px\) - 12px\)/,
    '提示栈最大高度没跟着顶部偏移收，窄屏会伸出视口');
  assert.match(core, /syncNoticeSpace\(\)/, '提示挂载后没有同步实际高度');
});

test('找回横幅走正文流，不再用固定偏移压住页面标题', () => {
  const core = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  const boot = fs.readFileSync(path.join(ROOT, 'recover-boot.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(core, /mountNotice\(d,\s*true\)/, 'app-core 的找回横幅仍在固定提示栈里');
  assert.match(core, /if \(inline\)[\s\S]{0,700}insertBefore\(d,\s*main\)/, '找回横幅没有插进正文流');
  assert.match(boot, /main\.parentNode\.insertBefore\(d,\s*main\)/, 'recover-boot 的横幅仍直接挂 body');
  assert.doesNotMatch(css, /#tdRecovered\{top:84px!important/, '旧的 84px 固定偏移又回来了');
});
