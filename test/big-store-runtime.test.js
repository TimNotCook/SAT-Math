/* test/big-store-runtime.test.js — big-store 的真实行为（不是源码 grep）
 *
 * 旧版 test/big-store.test.js 靠正则看 big-store.js 里有没有写
 * `Object.defineProperty(global, 'localStorage'`、`SMALL_EXACT`、`s.async = false`。
 * 那只能证明那些字出现过，证明不了：哪些键真的同步留在原生层、IDB 打不开时
 * 页面会不会停在骨架、业务脚本注入顺序是不是页面原顺序。
 *
 * 这里用 test/lib/big-store-harness.js 把 big-store.js 装进 vm，喂一个按 Storage
 * 语义工作的内存存储和一棵假 DOM，直接看它干出了什么。
 */
const test = require('node:test');
const assert = require('node:assert');
const { loadBigStore, pageScripts } = require('./lib/big-store-harness');

const tick = (ms) => new Promise((r) => setTimeout(r, ms || 10));

test('IDB 不可用：页面不会停在骨架，仍按原顺序把业务脚本注入', async () => {
  const scripts = pageScripts('drill.html');
  const eager = scripts.filter((s) => !s.lazy && !s.after).map((s) => s.src);
  assert.ok(eager.length >= 10, 'drill.html 的首屏业务脚本不该只有几条');

  const h = loadBigStore({ scripts });
  const ok = await h.TD_BIG.ready;
  assert.equal(ok, false, '没有 IndexedDB 时必须明确回 false');
  assert.equal(h.TD_BIG.enabled(), false);
  assert.match(String(h.TD_BIG.lastError || ''), /IndexedDB/, '要留下人话级别的失败原因');

  assert.deepEqual(h.appended.map((x) => x.src), eager, '注入顺序必须与页面 DOM 顺序一致');
  assert.ok(h.appended.every((x) => x.async === false),
    '必须 async=false：并行下载、按顺序执行；串行 onload 会让尾部脚本晚十几秒');
});

test('cloud-account 属于延后批，不挤在首屏队首', async () => {
  const scripts = pageScripts('drill.html');
  const h = loadBigStore({ scripts });
  await h.TD_BIG.ready;
  const first = h.appended.map((x) => x.src);
  assert.ok(first.some((s) => /drill\.js/.test(s)), '答题脚本必须在首屏批里');
  assert.ok(!first.some((s) => /cloud-account\.js/.test(s)),
    'cloud-account.js（240KB）不该挡住答题脚本');
});

test('页面没有业务脚本：立刻发 apps-ready，不死等', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  assert.deepEqual(h.appended, []);
  assert.ok(h.events.indexOf('td:apps-ready') >= 0, '空页面也要把就绪信号放出去');
});

test('小键同步落原生层，大键进仓库内存副本', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  await tick(20);
  const ls = h.ls();

  ls.setItem('tdsat_lang', 'en');
  assert.equal(h.storage.getItem('tdsat_lang'), 'en', '语言必须同步可见，否则首屏会闪中文');
  assert.equal(ls.getItem('tdsat_lang'), 'en');

  const big = 'x'.repeat(5000);
  ls.setItem('tdsat_exam_suite_results_v1', big);
  await tick(20);
  assert.equal(ls.getItem('tdsat_exam_suite_results_v1'), big, '大键读自己的副本必须立刻拿到');
  /* IDB 不可用时只能回退原生层——数据宁可占地方，也不能悄悄丢。 */
  assert.equal(h.storage.getItem('tdsat_exam_suite_results_v1'), big,
    'IDB 打不开时大键要回退原生层，不能只活在内存里');
});

test('单题钉子始终走同步原生层，不当大键', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  await tick(20);
  const ls = h.ls();
  ls.setItem('tdpin_@@3-12', 'B');
  assert.equal(h.storage.getItem('tdpin_@@3-12'), 'B', '钉子必须同步落盘，刷新时答案还在');
  assert.equal(h.TD_BIG.isBig('tdpin_@@3-12'), false);
});

test('哪些键算大键：小键白名单之外的 tdsat_ 与第三方键都进仓库', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  const small = [
    'tdsat_lang', 'tdsat_theme', 'tdsat_prefs_v1', 'tdsat_rail_collapsed',
    'tdsat_boot_retry_v1', 'tdsat_recovery_opened',
    'tdsat_salv_hint_v1', 'tdsat_cloud_hint_at', 'tdsat_offline_interest',
    'tdsat_units_hint_v1', '__tdsat_write_probe__'
  ];
  for (const k of small) assert.equal(h.TD_BIG.isBig(k), false, k + ' 必须留原生层');
  for (const k of ['tdsat_exam_suite_results_v1', 'tdsat_wrong_v1', 'tdsat_drafts_v1', 'someoneElseKey']) {
    assert.equal(h.TD_BIG.isBig(k), true, k + ' 应进大仓库，否则继续吃 5MB 配额');
  }
  /* 「单独换侧栏底色」已在 #1015 随设置面板一起下线：theme.js 启动就 removeItem，
     没有任何首屏读它的路径，不该再为它保留原生层白名单位置。 */
  assert.equal(h.TD_BIG.isBig('tdsat_rail_tint'), true,
    'tdsat_rail_tint 已无首屏读者（#1015 下线该功能），应作为普通历史键进仓库');
  assert.equal(h.TD_BIG.isBig(''), false, '空键不该被当成大键');
});

test('门面枚举只吐原生层里的小键，不把内存副本重复算一遍', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  await tick(20);
  const ls = h.ls();
  ls.setItem('tdsat_lang', 'en');
  ls.setItem('tdsat_theme', 'dark');
  await tick(20);
  assert.deepEqual(Object.keys(ls).sort(), ['tdsat_lang', 'tdsat_theme'],
    '备份导出（recover.html）靠这层枚举打包小键，混进函数名或大键副本都会炸体积');
  assert.equal(ls.length, 2);
});

test('门面方法不可枚举，避免被当成数据键导出', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  const ls = h.ls();
  for (const name of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
    assert.equal(typeof ls[name], 'function');
  }
  assert.ok(Object.keys(ls).indexOf('getItem') < 0, 'getItem 不能出现在键列表里');
});

test('stats 把真实占用与内存副本分开报，storage-guard 才敢清理', async () => {
  const h = loadBigStore({ scripts: [] });
  await h.TD_BIG.ready;
  await tick(20);
  const ls = h.ls();
  ls.setItem('tdsat_lang', 'en');
  ls.setItem('tdsat_wrong_v1', 'y'.repeat(100));
  await tick(20);
  const s = h.TD_BIG.stats();
  assert.equal(s.enabled, false);
  assert.equal(s.realChars, h.storage.keys().reduce((n, k) => n + k.length + (h.storage.getItem(k) || '').length, 0),
    'realChars 必须等于原生层真实字符数');
  assert.ok(s.bigChars >= 100, 'bigChars 统计的是仓库里的副本');
});

test('IDB 可用：大键只落仓库，原生层副本被删掉，5MB 配额真的让出来', async () => {
  const h = loadBigStore({ withIdb: true, scripts: [] });
  assert.equal(await h.TD_BIG.ready, true);
  assert.equal(h.TD_BIG.enabled(), true);
  await tick(30);

  const ls = h.ls();
  ls.setItem('tdsat_lang', 'en');
  ls.setItem('tdsat_exam_suite_results_v1', 'R'.repeat(400));
  ls.setItem('tdpin_@@2-7', 'C');
  await tick(80);

  assert.equal(h.window.indexedDB._data.get('tdsat_exam_suite_results_v1').v, 'R'.repeat(400),
    '大键必须真的写进 IndexedDB');
  assert.equal(h.storage.getItem('tdsat_exam_suite_results_v1'), null,
    '原生层不能留大键副本，否则照样爆 5MB');
  assert.equal(h.storage.getItem('tdsat_lang'), 'en', '小键仍要留在原生层');
  assert.equal(h.storage.getItem('tdpin_@@2-7'), 'C', '单题钉子仍在原生层');
  assert.equal(ls.getItem('tdsat_exam_suite_results_v1'), 'R'.repeat(400), '读自己的副本要立刻拿到');
});

test('IDB 可用：启动时把仓库里的旧钉子和原生层漏下的大键搬对位置', async () => {
  const h = loadBigStore({
    withIdb: true,
    scripts: [],
    seed: { tdsat_wrong_v1: 'legacy-native' },
    idbSeed: { 'tdpin_@@9-1': 'D', 'tdsat_rail_tint': '#123456' }
  });
  assert.equal(await h.TD_BIG.ready, true);
  await tick(60);

  const ls = h.ls();
  assert.equal(ls.getItem('tdpin_@@9-1'), 'D', '旧版本留在仓库里的钉子要搬回同步层，否则刷新后答案没了');
  assert.equal(h.storage.getItem('tdpin_@@9-1'), 'D');
  assert.equal(h.window.indexedDB._data.has('tdpin_@@9-1'), false, '搬回去后要删掉仓库旧副本');
  /* 自定义侧栏底色已在 #1015 下线：theme.js 启动即 removeItem，没有首屏读者，
     不需要（也不该）为它做「仓库 → 原生层」的搬迁。 */
  assert.equal(ls.getItem('tdsat_rail_tint'), '#123456',
    '已下线键留在仓库里即可，读门面仍能看到旧值但没人消费');
  assert.equal(h.storage.getItem('tdsat_rail_tint'), null,
    '已下线键不该被写回原生层占配额');
  assert.equal(ls.getItem('tdsat_wrong_v1'), 'legacy-native',
    '上一次会话漏在原生层的大键要并回仓库，不能当成旧副本删掉');
  assert.equal(h.storage.getItem('tdsat_wrong_v1'), null, '并回去之后原生层副本要清掉');
});


test('草稿图片/笔迹启动时不进内存：按需 hydrateRegen 才读回来，且新写删的键不被旧值盖掉', async () => {
  const draft = 'data:image/jpeg;base64,' + 'A'.repeat(20000);
  const strokes = JSON.stringify([{ pts: [[0, 0], [1, 1]] }]);
  const h = loadBigStore({
    withIdb: true,
    scripts: [],
    idbSeed: {
      'tdsat_draft_v1_U1-01': draft,
      'tdsat_draft_vec_v1_U1-01': strokes,
      'tdsat_scratch_drill_L1-01': JSON.stringify([[0, 0]]),
      'tdsat_exam_suite_results_v1': 'R'.repeat(400)
    }
  });
  assert.equal(await h.TD_BIG.ready, true);
  const ls = h.ls();
  assert.equal(ls.getItem('tdsat_exam_suite_results_v1'), 'R'.repeat(400), '普通大键照常启动即读');
  assert.equal(ls.getItem('tdsat_draft_v1_U1-01'), null, '草稿图片启动时不驻留内存');
  assert.equal(h.TD_BIG.hasResident('tdsat_draft_v1_U1-01'), false);
  assert.equal(h.TD_BIG.hasResident('tdsat_scratch_drill_L1-01'), false);
  assert.ok(h.TD_BIG.stats().bigChars < 2000, '启动内存不该包含 20KB 的草稿图片');

  // 本次会话里删掉的草稿，回填时不能被 IDB 里的旧值复活
  ls.removeItem('tdsat_scratch_drill_L1-01');
  assert.equal(await h.TD_BIG.hydrateRegen(), true);
  assert.equal(ls.getItem('tdsat_draft_v1_U1-01'), draft, '按需回填后能读到原草稿图片');
  assert.equal(ls.getItem('tdsat_draft_vec_v1_U1-01'), strokes);
  assert.equal(ls.getItem('tdsat_scratch_drill_L1-01'), null, '已删的草稿不能被旧副本复活');
});
