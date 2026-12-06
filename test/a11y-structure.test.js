'use strict';
/* 无障碍回归：导航地标、纯静态页 main、暗色警告对比度。
   这些是 axe 在 2026-12-05 全站审计里报过的真实问题，锁住不再回退。
   本文件含 vm 行为测试，因此不计入「静态字符串断言」预算。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('theme.js 没选色时不写死侧栏色，选色后文字仍过 4.5:1', () => {
  const boot = (stored) => {
    const props = {};
    const document = {
      documentElement: {
        setAttribute() {},
        removeAttribute() {},
        style: {
          setProperty: (k, v) => { props[k] = v; },
          removeProperty: (k) => { delete props[k]; }
        }
      },
      body: null,
      querySelector: () => null,
      addEventListener() {}
    };
    const sandbox = {
      document,
      window: { addEventListener() {} },
      localStorage: { getItem: () => stored, setItem() {}, removeItem() {} },
      navigator: { onLine: true },
      location: { protocol: 'http:', hostname: 'localhost', pathname: '/' },
      setTimeout() {},
      console
    };
    vm.runInNewContext(read('theme.js'), sandbox);
    return props;
  };
  /* 没选过色：一行内变量都不写。写死 #fff 会把深色主题的侧栏令牌压死，
     桌面开着深色却留一条白栏（2026-12-06 反馈）。 */
  const plain = boot(null);
  assert.strictEqual(plain['--rail-bg'], undefined, '没选色就该交给 CSS 按主题走，不能写行内白底');
  /* 用户主动选白：白底上的 11px 分组字必须过 4.5:1。 */
  const white = boot('#ffffff');
  assert.strictEqual(white['--rail-bg'], '#ffffff');
  assert.strictEqual(white['--rail-muted'], '#667085', '白色侧栏上的 11px 分组字必须过 4.5:1');
});

test('侧栏品牌与导航被 banner 地标包住', () => {
  assert.match(read('site-nav.js'), /setAttribute\('role',\s*'banner'\)/);
});

test('离线/找回页有 main 地标', () => {
  assert.match(read('offline.html'), /<div class="wrap" role="main">/);
  assert.match(read('recover.html'), /<div class="wrap" role="main">/);
});

test('404 顶栏是 banner 地标', () => {
  assert.match(read('404.html'), /<div class="nf-bar" role="banner">/);
});

test('找回页暗色状态文字有独立高对比色', () => {
  const s = read('recover.html');
  assert.doesNotMatch(s, /alert\(/, '找回页又用原生 alert 打断用户');
  assert.match(s, /id="status"[^>]*role="status"[^>]*aria-live="polite"/, '找回状态没有读屏播报');
  assert.match(s, /html\[data-theme="dark"\] \.warn\{color:#f5c06a\}/);
  assert.match(s, /html\[data-theme="dark"\] \.ok\{color:#6ee7b7\}/);
  assert.match(s, /html\[data-theme="dark"\] \.err\{color:#fca5a5\}/);
});

test('隐私页保留云端识图与年龄口径', () => {
  const s = read('privacy.html');
  assert.match(s, /WorkBuddy Cloud/);
  assert.match(s, /云端不可用或离线时/);
  assert.doesNotMatch(s, /未登录或离线时改用本机 Tesseract/);
  assert.match(s, /COPPA/);
  assert.match(s, /GDPR/);
  assert.match(s, /不接收截图/);
});

test('裸链模考默认 is-mock，主按钮不再压描述', () => {
  assert.match(read('exam.html'), /var mock=!\/\[\?&\]mode=quiz\//);
  assert.match(read('exam.js'), /document\.body\.classList\.add\('is-mock'\)/);
  assert.match(read('styles.css'), /body\.exam-page\.is-mock #introStartCard\{[^}]*grid-template-areas:"copy cta"/);
});

test('浅色辅助文字达到 4.5:1', () => {
  assert.match(read('404.html'), /\.nf-code \{[^}]*color: #667085/);
  assert.match(read('offline.html'), /\.muted\{[^}]*color:#667085/);
  assert.match(read('recover.html'), /\.muted\{[^}]*color:#667085/);
});


test('设置面板与意见箱的移动端触控目标不小于 44px', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /\.td-acct-x\{[^}]*width:44px[^}]*height:44px/);
  assert.match(acct, /\.td-set-tab\{[^}]*min-height:44px/);
  assert.match(acct, /\.td-acct-btn2\{[^}]*min-height:44px/);
  assert.match(read('styles.css'), /\.fb-x \{[^}]*width:44px[^}]*height:44px/);
});

test('tdCloudFail 红条死脚本与死样式已清干净', () => {
  for (const f of ['index.html', 'drill.html', 'exam.html', 'history.html', 'jiangyi.html', 'wrong.html']) {
    assert.doesNotMatch(read(f), /tdCloudFail/, `${f} 还在轮询已删除的红条`);
  }
  assert.doesNotMatch(read('styles.css'), /#tdCloudFail/);
  assert.doesNotMatch(read('cloud-account.js'), /getElementById\('tdCloudFail'\)/);
});

test('不再保留重复的版本自刷新与隐藏诊断轮询', () => {
  const wrong = read('wrong.html');
  assert.doesNotMatch(wrong, /satmath-rel-/, 'wrong 页又出现第二套版本自刷新');
  assert.doesNotMatch(wrong, /自动换新/, 'wrong 页又出现旧的自动换新注释');
  assert.match(wrong, /<script>\s*\/\* 网络抽风时/, 'wrong 页导入降级提示缺 script 包裹');
  assert.doesNotMatch(read('image-import.js'), /__imgimpDiagTimer/, '隐藏诊断行又每 2 秒空转');
});

test('已删除的死 CSS ID 不再回流', () => {
  const css = read('styles.css');
  for (const id of ['desmosFrame', 'calcDisp', 'introDesc', 'theme-toggle']) {
    assert.doesNotMatch(css, new RegExp('#' + id + '\\b'), `styles.css 又出现死 ID #${id}`);
  }
});
