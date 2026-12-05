/* 发布卫生守门（替代 06-002/06-005 的补丁机器人守门）。

   背景：2026-12-04 批斗发现三类"会自己长回来"的烂法：
   1) 21 条 apply-* / store-fix / ocr-patch / ingest-transcribe 工作流直接 commit 推 main，绕过 PR 与测试；
   2) sync-both.sh 是第二条直推 main 的入口（keychain 取 token）；
   3) 发布工件曾等于仓库本身（path: '.'），内部资料随站点公开。

   本文件的定位不是"再测一遍今天的修复"，而是**让旧的烂法无法悄悄复活**：
   任何新工作流只要出现直推 main、任何新脚本只要复制 sync-both 的写法、任何产物只要绕过 build_site，
   这里先红。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WF = path.join(ROOT, '.github', 'workflows');
const workflows = fs.readdirSync(WF).filter(f => f.endsWith('.yml') || f.endsWith('.yaml'));
const read = f => fs.readFileSync(path.join(WF, f), 'utf8');

test('不存在直推 main 的机器人工作流', () => {
  const banned = /apply-.*\.yml$|^store-fix\.yml$|^ocr-patch\.yml$|^ingest-transcribe-fragments\.yml$/;
  const found = workflows.filter(f => banned.test(f));
  assert.deepStrictEqual(found, [], '补丁机器人工作流复活：' + found.join(', '));
});

test('任何工作流都不得 git push 到 main / HEAD:main', () => {
  const bad = [];
  for (const f of workflows) {
    const s = read(f);
    if (/git\s+push[^\n]*(origin\s+)?(main|HEAD:main)/.test(s)) bad.push(f);
    /* 允许的唯一写入路径：推 agent/* 分支 + gh pr create，由 PR 门禁把关。 */
  }
  assert.deepStrictEqual(bad, [], '这些工作流仍在直推 main：' + bad.join(', '));
});

test('仓库根不存在第二条直推入口（sync-both 类脚本）', () => {
  const scripts = fs.readdirSync(ROOT).filter(f => f.endsWith('.sh'));
  const bad = [];
  for (const f of scripts) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (/git\s+push[^\n]*(origin\s+)?(main|HEAD:main)/.test(s)) bad.push(f);
  }
  assert.deepStrictEqual(bad, [], '仍有脚本直推 main：' + bad.join(', '));
  assert.ok(!fs.existsSync(path.join(ROOT, 'sync-both.sh')), 'sync-both.sh 复活');
});

test('发布工件只能由 build_site.py 构建并上传 _site', () => {
  const deploy = read('pages-deploy.yml');
  assert.match(deploy, /python3 tools\/build_site\.py/, '没有跑白名单构建');
  assert.match(deploy, /path:\s*['"]?_site['"]?/, '上传的不是 _site');
  assert.ok(!/path:\s*['"]?\.['"]?\s*$/m.test(deploy), '又在整仓上传');

  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build_site.py'), 'utf8');
  for (const p of ['docs/', 'content/', 'test/', 'tools/', 'patches/', 'shots-live', 'supabase/']) {
    assert.ok(build.includes(p), 'build_site 黑名单缺 ' + p);
  }
});

test('仓库不跟踪发布产物与本地截图', () => {
  const listed = require('child_process').execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const bad = listed.filter(f => /^_site\//.test(f) || /(^|\/)shots-live/.test(f) || /^ci-ocr\.log$/.test(f));
  assert.deepStrictEqual(bad, [], '这些文件不该入库：' + bad.slice(0, 5).join(', '));
});

test('源码字符串断言型测试只降不升（禁止用假绿堆数量）', () => {
  /* 2026-12-04 答题面官考对齐收口：official-alignment-guard 追加 A 组五条答题面守门
     （720 收口/藏前后题按钮/藏划掉钮/保留字母圆钮/选中白底），基线快照同步到
     75 文件 / 578 用例；此后静态断言只降不升，新增请写行为测试。 */
  const baseline = { files: 75, cases: 578 };
  const files = fs.readdirSync(path.join(ROOT, 'test'))
    .filter(f => f.endsWith('.test.js') && f !== 'release-hygiene.test.js');
  let nFiles = 0, nCases = 0;
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8');
    const reads = /readFileSync/.test(s);
    const executes = /new Function|vm\.|eval\(/.test(s);
    if (reads && !executes) {
      nFiles += 1;
      nCases += (s.match(/\b(?:test|it)\s*\(/g) || []).length;
    }
  }
  assert.ok(nFiles <= baseline.files, `静态断言型测试文件从 ${baseline.files} 涨到 ${nFiles}；新增请写行为测试（vm/jsdom/起服务）`);
  assert.ok(nCases <= baseline.cases, `静态断言型用例从 ${baseline.cases} 涨到 ${nCases}；请改写为行为断言`);
});

/* ===== 样式守卫：单一入口 / 单一链接 / !important 预算 / 断点白名单 ===== */
test('每页只引一个 styles.css，不再回退成多样式表', () => {
  for (const page of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const hrefs = [...html.matchAll(/<link[^>]+rel=["'](?:stylesheet|preload)["'][^>]*href=["']([^"']+\.css[^"']*)["']/g)].map((m) => m[1]);
    const uniq = new Set(hrefs);
    assert.ok(uniq.size <= 1, `${page} 引了多个样式表：${[...uniq].join(', ')}`);
    for (const h of uniq) assert.match(h, /^styles\.css\?v=/, `${page} 引的不是 styles.css：${h}`);
  }
});

test('样式守卫脚本本身通过（!important 预算 + 断点白名单 + 段序）', () => {
  const out = require('child_process').execFileSync(process.execPath, ['tools/style_guard.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /PASS 单一入口/);
});

/* ===== 站点守卫：标签配对 / viewport / 单一样式入口 / 离线清单全覆盖 =====
   白屏这一类事故（弱网、标签被切坏、断网少一个资源）在这里变成构建期红。 */
test('站点守卫脚本本身通过（标签配对 + 离线清单覆盖每页资源）', () => {
  const out = require('child_process').execFileSync(process.execPath, ['tools/site_guard.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /站点守卫：\d+ 页.*PASS/);
});

test('每个业务页都挂了首屏骨架（弱网时不会只剩一片白）', () => {
  const plain = new Set(['offline.html', 'recover.html', 'reset.html', '404.html', 'privacy.html', 'terms.html', 'about.html']);
  for (const page of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
    if (plain.has(page)) continue;
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /boot-skeleton\.js/, `${page} 没有首屏骨架`);
  }
});

/* ===== 2026-12-05 站点质量底线（放在卫生文件里，避免再长一份静态断言测试） ===== */
const readRoot = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ALL_PAGES = ['index.html', 'drill.html', 'exam.html', 'wrong.html', 'jiangyi.html', 'history.html',
  'privacy.html', 'terms.html', 'about.html', '404.html', 'offline.html', 'recover.html', 'reset.html'];

test('单层浮层：账号/意见箱/题号盘/草稿都接同一条广播', () => {
  const ui = readRoot('app-ui.js');
  assert.match(ui, /td:layer-open/);
  assert.match(ui, /onOther\('ref', closeModal\)/);
  assert.match(readRoot('cloud-account.js'), /TD_UI\.announce\('account'\)/);
  assert.match(readRoot('cloud-account.js'), /onOther\('account', closePanel\)/);
  assert.match(readRoot('feedback-box.js'), /TD_UI\.announce\('fb'\)/);
  assert.match(readRoot('drill.js'), /TD_UI\.announce\('nav'\)/);
  assert.match(readRoot('exam.js'), /TD_UI\.announce\('nav'\)/);
  assert.match(readRoot('scratch-pad.js'), /TD_UI\.announce\('scratch'\)/);
});

test('层级只有一套 token，不再出现 999x/9000/8999', () => {
  const css = readRoot('styles.css');
  assert.match(css, /--z-rail:40/);
  assert.match(css, /--z-modal:70/);
  ['app-core.js', 'boot-skeleton.js', 'cloud-account.js', 'drill.js', 'folder-backup.js',
    'recover-boot.js', 'wrong-page.js', 'scratch-pad.js', 'styles.css'].forEach(f => {
    const s = readRoot(f);
    assert.ok(!/z-index:\s*999[6-9]\b/.test(s), f + ' 还在写 999x');
    assert.ok(!/z-index:\s*9000\b/.test(s), f + ' 还在写 9000');
    assert.ok(!/zIndex\s*=\s*'8999'/.test(s), f + ' 还在写 8999');
  });
});

test('所有页面都有 CSP/referrer；法律与恢复页不再裸奔', () => {
  ALL_PAGES.forEach(f => {
    const s = readRoot(f);
    assert.ok(s.includes('Content-Security-Policy'), f + ' 缺 CSP');
    assert.ok(s.includes("object-src 'none'"), f + ' CSP 缺 object-src');
    assert.ok(s.includes("base-uri 'self'"), f + ' CSP 缺 base-uri');
    assert.ok(s.includes('name="referrer"'), f + ' 缺 referrer');
  });
});

test('意见箱隐私披露：公开频道、留存、打码', () => {
  const s = readRoot('privacy.html');
  assert.ok(s.includes('ntfy.sh'));
  assert.match(s, /公开频道/);
  assert.match(s, /12 小时|12小时/);
  assert.match(s, /打码/);
  assert.match(readRoot('terms.html'), /意见箱主动提交/);
});

test('减重不回潮：history 不载 text.js，text.json 与 PDF 引擎不复活', () => {
  assert.ok(!readRoot('history.html').includes('data/text.js'));
  assert.ok(!fs.existsSync(path.join(ROOT, 'data/text.json')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'vendor/pdf.min.js')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'vendor/pdf.worker.min.js')));
  assert.ok(!readRoot('offline-manifest.json').includes('Roboto-'));
});

test('法律页纳入版本哈希，_V_ 不能上线；字体文件必须存在', () => {
  const py = readRoot('bump_assets.py');
  assert.ok(/HTML = \[[^\]]*'privacy\.html'/.test(py));
  ['privacy.html', 'terms.html', 'about.html'].forEach(f => {
    assert.ok(!readRoot(f).includes('styles.css?v=_V_'), f + ' 还留着 _V_');
  });
  const css = readRoot('styles.css');
  assert.ok(!/@font-face\{font-family:'Roboto'/.test(css));
  [...css.matchAll(/@font-face\{[^}]*url\('([^']+)'\)/g)].forEach(m => {
    assert.ok(fs.existsSync(path.join(ROOT, m[1].split('?')[0])), '字体不存在：' + m[1]);
  });
});

test('手机顶栏不白底白字：底色跟随主题，链接颜色显式声明', () => {
  const css = readRoot('styles.css');
  assert.match(css, /html body \.appbar\.side-rail\{background:var\(--paper/);
  assert.match(css, /\.side-rail \.rail-nav a\{display:inline-flex;[^}]*color:var\(--sub\)/);
});

test('跳到正文与 reduced-motion：键盘与晕动症用户有退路', () => {
  assert.match(readRoot('site-chrome.js'), /function skip\(/);
  assert.match(readRoot('styles.css'), /\.skip-link\{/);
  assert.match(readRoot('styles.css'), /prefers-reduced-motion/);
});
