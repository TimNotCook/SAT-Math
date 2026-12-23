/* test/big-store.test.js — 大仓库接入的「装配形状」回归
 *
 * 2026-11-30 用户实测：做题草稿/历史一多，浏览器只给约 5MB 的 localStorage
 * 就写满。修复不是让用户删东西，而是把大块数据搬到 IndexedDB（按磁盘配额，
 * 通常几百 MB 到几 GB），localStorage 只留语言/主题等小键。
 *
 * 这里只保留必须看文件才能判断的两件事：
 *   ① 五个页面都先引 big-store / storage-guard，再用 data-td-app 惰性注入业务脚本；
 *   ② 构建脚本 bump_assets.py 把 big-store.js 纳入版本哈希。
 * 运行时行为（门面语义、键分类、IDB 打不开时的回退、注入顺序）见
 * test/big-store-runtime.test.js —— 那份是把 big-store.js 装进 vm 真跑的。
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
    const head = html.slice(0, html.indexOf('</head>'));
    assert.ok(/big-store\.js\?v=[0-9a-f]+/.test(head), f + ' 没引 big-store');
    assert.ok(html.indexOf('big-store.js') < html.indexOf('data-td-app'), f + ' big-store 必须在业务脚本之前');
    assert.ok(html.includes('data-td-app'), f + ' 业务脚本没标记 data-td-app');
    assert.ok(/storage-guard\.js\?v=[0-9a-f]+/.test(html), f + ' 没引 storage-guard');
  }
});

test('bump_assets 把 big-store 纳入版本哈希，避免缓存旧仓库逻辑', () => {
  const s = read('bump_assets.py');
  assert.match(s, /'big-store\.js'/);
});
