/* test/big-store.test.js — 大仓库（IndexedDB）接入回归
 *
 * 2026-11-30 用户实测：做题草稿/历史一多，浏览器只给约 5MB 的 localStorage
 * 就写满。修复不是让用户删东西，而是把大块数据搬到 IndexedDB（按磁盘配额，
 * 通常几百 MB 到几 GB），localStorage 只留语言/主题等小键。
 *
 * 这个测试锁住三件事：① 五个页面都先加载 big-store，再惰性注入业务脚本；
 * ② big-store 真的用 IndexedDB，并且 localStorage 门面覆盖大键；
 * ③ storage-guard 不再把 IndexedDB 里的大数据算成 5MB 配额，避免误删历史。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html'];

test('五个做题/记录页都先加载 big-store，再按原顺序惰性注入业务脚本', () => {
  for (const f of PAGES) {
    const html = read(f);
    const headEnd = html.indexOf('</head>');
    const head = html.slice(0, headEnd);
    assert.ok(/big-store\.js\?v=[0-9a-f]+/.test(head), f + ' 没引 big-store');
    assert.ok(html.indexOf('big-store.js') < html.indexOf('data-td-app'), f + ' big-store 必须在业务脚本之前');
    assert.ok(html.includes('data-td-app'), f + ' 业务脚本没标记 data-td-app');
    assert.ok(/storage-guard\.js\?v=[0-9a-f]+/.test(html), f + ' 没引 storage-guard');
  }
});

test('big-store 使用 IndexedDB，并给 localStorage 装透明门面', () => {
  const s = read('big-store.js');
  assert.match(s, /(?:\bidb|indexedDB)\.open\(DB_NAME/);
  assert.match(s, /var shim = \{/);
  assert.match(s, /Object\.defineProperty\(global, 'localStorage'/);
  assert.match(s, /SMALL_EXACT/);
  assert.match(s, /return true/);
  assert.match(s, /'__tdsat_write_probe__': 1/);
  assert.match(s, /tdsat_exam_suite_results_v1/);
  assert.match(s, /data-td-app/);
});

test('big-store 失败时回退原生 localStorage，不能让页面停在骨架', () => {
  const s = read('big-store.js');
  assert.match(s, /finish\(false\)/);
  assert.match(s, /if \(bootDone\)/);
  assert.match(s, /injectApps\(\)/);
  /* 注入要并行下载、按 async=false 顺序执行，不能串行等每个 onload：
     串行时尾部脚本要等前面全部跑完，弱机十几秒才出现，设置入口像消失了。 */
  assert.match(s, /s\.async = false/);
  assert.match(s, /tags\.forEach\(function \(tag\)/);
  /* cloud-account.js 是 240KB 的设置/账号模块，不能强排到队首挡住
     drill.js / exam.js；按页面 DOM 顺序加载，核心答题脚本先跑。 */
  assert.match(s, /cloud-account\.js/);
  assert.doesNotMatch(s, /tags\.filter\(function \(t\) \{ return \/cloud-account/);
  assert.doesNotMatch(s, /s\.onload = next/);
});

test('storage-guard 只把原生 localStorage 小键算配额，不误删 IndexedDB 历史', () => {
  const s = read('storage-guard.js');
  assert.match(s, /TD_BIG\.realUsage\(\)/);
  assert.match(s, /TD_BIG\.enabled\(\)/);
});

test('bump_assets 把 big-store 纳入版本哈希，避免缓存旧仓库逻辑', () => {
  const s = read('bump_assets.py');
  assert.match(s, /'big-store\.js'/);
});

test('单题钉子留在原生 localStorage，旧 IDB 钉子启动时搬回', () => {
  const s = read('big-store.js');
  assert.match(s, /var PIN_PREFIX = 'tdpin_@@'/, '大仓库没有识别单题钉子');
  assert.match(s, /function isBig\(k\) \{[\s\S]{0,300}?k\.indexOf\(PIN_PREFIX\) === 0\) return false/, '钉子仍被当成大键，会走异步 IndexedDB');
  assert.match(s, /Object\.keys\(map\)\.forEach\(function \(k\) \{[\s\S]{0,600}?k\.indexOf\(PIN_PREFIX\) !== 0/, '启动时没有迁移旧的 IDB 钉子');
  assert.match(s, /real\.setItem\(k, v\)[\s\S]{0,200}?deleteOne\(k\)/, '迁移后没有删除 IDB 旧副本');
});
