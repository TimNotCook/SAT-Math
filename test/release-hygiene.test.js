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
  const baseline = { files: 74, cases: 545 };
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

/* =====================================================================
   样式纪律（2026-12-04）：防的不是「写错一条 CSS」，是「没人知道谁说了算」。
   ---------------------------------------------------------------------
   仓库已把 5 张样式表合成单一入口 styles.css（顺序 = 原加载顺序）。
   合成一个文件并不自动治好「改了没反应」：只要同一个控件还散着几段互相否决
   的规则，改哪一段都要先猜「会不会被后面那段盖回去」。史实：
     · .drill-page-button 被 34 条规则覆盖（36/38/40/44 四种高度、三种圆角），
       同一排两颗键一个圆一个方；
     · #introStartCard 被 9 段布局反复覆盖，最后靠 #introStartCard#introStartCard
       提权；把重复 id 归一（本该是正确的清理）后整卡塌成 2670px 宽。
   下面每条都是机器能一眼判定的硬规则，并且都极易被「顺手加一条」破坏。
   ===================================================================== */
const cssRead = () => fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const bareCss = () => cssRead().replace(/\/\*[\s\S]*?\*\//g, ' ');

/* !important 只许降不许升：想加就先删旧的。 */
const IMPORTANT_CEILING = 4411;

test('样式表里不许有重复 id 选择器（#a#a 这类提权写法）', () => {
  const dups = [];
  const re = /#([A-Za-z][\w-]*)(?:#\1)+/g;
  let m;
  const css = bareCss();
  while ((m = re.exec(css))) dups.push(m[0]);
  assert.deepEqual(dups, [], `仍有重复 id 提权选择器：${dups.slice(0, 5).join('、')}`);
});

test('!important 只许降不许升', () => {
  const n = (cssRead().match(/!important/g) || []).length;
  assert.ok(n <= IMPORTANT_CEILING, `!important 从 ${IMPORTANT_CEILING} 涨到 ${n}：先删旧的再加新的`);
});

test('语义状态元素不许被 display:none 整条藏掉', () => {
  /* 「未开始 / 进行中 / 已完成」是用户判断进度的唯一线索；
     2026-12-04 有规则让它在 390 宽整条消失，修好之后又被后续提交加回去过。 */
  for (const sel of ['.tile-state', '.drill-save-status', '.jy-card-bar']) {
    const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{}]*\\{[^{}]*display\\s*:\\s*none');
    assert.doesNotMatch(bareCss(), re, `把 ${sel} 藏了`);
  }
});

test('翻页键只有一处定义（样式表末尾那段）', () => {
  const css = bareCss();
  /* 旧写法：按 id / 按钮类单独钉尺寸，会和唯一来源抢同一批像素 */
  assert.doesNotMatch(css, /#btnPrev\s*\{/, '#btnPrev 又被单独定义了一次');
  assert.doesNotMatch(css, /(?:^|[},])\s*\.drill-next-button\s*\{/, '.drill-next-button 又被单独定义了一次');
  const main = (css.match(/\.drill-footer \.drill-page-button\{[^}]*\}/g) || [])
    .filter((b) => /border-radius:999px!important/.test(b));
  assert.equal(main.length, 1, `翻页键主体规则应只有 1 条，实际 ${main.length} 条`);
  assert.match(main[0], /border-radius:999px!important/);
});

test('单元抽查开场卡的本体只有一份布局定义（单栏）', () => {
  const css = bareCss();
  const bodies = [];
  for (const part of css.split('}')) {
    if (!part.includes('{')) continue;
    const [sel, body] = [part.slice(0, part.indexOf('{')), part.slice(part.indexOf('{') + 1)];
    const own = sel.split(',').map((x) => x.trim()).filter((x) => x.endsWith('#introStartCard'));
    if (own.length) bodies.push(body);
  }
  const displays = bodies.flatMap((b) => (b.match(/display:\s*[a-z-]+/g) || []));
  assert.deepEqual(displays, ['display:block'], `开场卡又出现了多套布局：${displays.join(' / ')}`);
});
