/* 作答归属（owner）回归：错题本必须只收「这个账号自己做的」。
 *
 * 事故（Tim 2026-11-30）：同一台设备换过账号/多人共用，旧账号的作答留在本机存档里，
 * 错题本按题 id 汇总，于是别人的错题算到自己头上，用户只能逐条点「不是我的错题」。
 * 现在每条作答/台账/成绩记一个 o（owner），收集时按当前账号过滤。
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function bootOwner(store) {
  const sb = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      key: (i) => Object.keys(store)[i] ?? null,
      get length() { return Object.keys(store).length; },
    },
    window: {},
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('grade-core.js'), sb, { filename: 'grade-core.js' });
  return sb.TD_OWNER;
}

test('未登录时游客记录算自己，别人带 uid 的记录不算', () => {
  const O = bootOwner({});
  assert.strictEqual(O.current(), 'guest');
  assert.strictEqual(O.mine({ v: 'A' }), true, '没有标记的旧记录不能藏掉');
  assert.strictEqual(O.mine({ o: 'guest' }), true);
  assert.strictEqual(O.mine({ o: 'uid-A' }), false, '带了别的账号的标记就不算自己的');
});

test('设备首启记成 guest、后来登录账号：游客期间做的题仍算自己', () => {
  /* 线上事故：设备戳是 'guest'，云端匿名账号把 profile.owner 写成 uid，
     两者字符串不等，错题本 collect() 把全部作答当「别人的」→ 0 张卡。 */
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-A' }),
    tdsat_owner_device_v1: 'guest',
    tdsat_owner_stamped_v1: '1',
  };
  const O = bootOwner(store);
  assert.strictEqual(O.mine({ v: 'A', o: 'guest' }), true, 'guest 标记不能当成别的账号');
  assert.strictEqual(O.mine({ v: 'A' }), true, '无标记记录按设备归属（guest=无身份）判为自己');
  assert.strictEqual(O.mine({ v: 'A', o: 'uid-B' }), false, '真别的账号仍然要藏');
});

test('设备归属确定后，无标记记录跟随设备账号判定', () => {
  const store = { tdprofile_v1: JSON.stringify({ owner: 'uid-A' }) };
  const O = bootOwner(store);
  assert.strictEqual(O.devOwner(), 'uid-A', '首启应把当时的账号记成设备归属');
  assert.strictEqual(O.mine({}), true);
  store.tdprofile_v1 = JSON.stringify({ owner: 'uid-B' });
  assert.strictEqual(O.mine({}), false, '换账号后，无标记的旧记录属于上一台主人');
});

test('登录认领：空/guest 变成当前账号，别人的 uid 一个都不改', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-B' }),
    tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: {
      'TD-11-01': { v: 'B', correct: false, ts: 1 },
      'TD-11-02': { v: '9', correct: false, ts: 2, o: 'guest' },
      'TD-11-03': { v: 'C', correct: false, ts: 3, o: 'uid-A' },
    }, wrongLog: { 'TD-11-04': { v: 'D', ts: 4 } } } } }),
  };
  const O = bootOwner(store);
  const n = O.adopt('uid-B');
  assert.strictEqual(n, 3, '应认领 2 条作答 + 1 条台账');
  const app = JSON.parse(store.tdsat_app_v1);
  const a = app.sections['1.1'].answers;
  assert.strictEqual(a['TD-11-01'].o, 'uid-B');
  assert.strictEqual(a['TD-11-02'].o, 'uid-B');
  assert.strictEqual(a['TD-11-03'].o, 'uid-A', '别的账号的记录绝不能被认领');
  assert.strictEqual(app.sections['1.1'].wrongLog['TD-11-04'].o, 'uid-B');
});

test('pruneOthers 只剔别人的，自己的与内容原样保留', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-B' }),
    tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: {
      'TD-11-01': { v: 'B', correct: false, ts: 1, o: 'uid-B' },
      'TD-11-03': { v: 'C', correct: false, ts: 3, o: 'uid-A' },
    }, wrongLog: {} } } }),
  };
  const O = bootOwner(store);
  const n = O.pruneOthers();
  assert.strictEqual(n, 1);
  const app = JSON.parse(store.tdsat_app_v1);
  assert.deepStrictEqual(Array.prototype.slice.call(Object.keys(app.sections['1.1'].answers)), ['TD-11-01']);
  assert.strictEqual(app.sections['1.1'].answers['TD-11-01'].v, 'B', '内容不能动');
});

test('作答写入带归属标记（app-core 与讲义、模考都要有）', () => {
  for (const f of ['app-core.js', 'jiangyi-core.js', 'exam.js']) {
    const src = read(f);
    assert.ok(src.includes('TD_OWNER'), f + ' 没有接入 owner 标记，换账号后错题会串台');
  }
  const app = read('app-core.js');
  assert.ok(/st\.answers\[qid\] = \{ v: String\(v\), correct: correctNow, ts: Date\.now\(\), o: ownerNow\(\) \}/.test(app),
    'setAnswer 必须写 o');
  /* 2026-12-11：错题台账改成「记最后一次错的答案」（多 firstV/n 两个字段），
     断言从写死的整串改成必须带 o: ownerNow()，口径不变但不再被字段增删打回。 */
  assert.ok(/st\.wrongLog\[qid\] = \{[^}]*\bo: ownerNow\(\)/.test(app),
    '错题台账也必须写 o');
});

test('错题收集按归属过滤，并给出「另有 N 条别的账号」提示', () => {
  const src = read('wrong-page.js');
  assert.ok(src.includes('ownMine('), 'collect 没有按归属过滤');
  assert.ok(src.includes('lastOthers'), '没有记录被过滤掉的条数');
  assert.ok(src.includes('来自其他登录账号'), '过滤后必须让用户看得见，不能静默藏数据');
  assert.ok(src.includes("loadArr('tdsat_exam_suite_results_v1')"), '模考存档来源仍在收集范围内');
  /* 抽查组卷与成绩弱项报告也会读本机历史错题：只修记录页不够，
     换号后 B 的抽查卷仍会优先抽到 A 的错题。 */
  const exam = read('exam.js');
  assert.ok(exam.includes('mineRecord(a)'), '抽查历史错题没有按账号过滤');
  assert.ok(exam.includes('mineRecord(r)'), '成绩弱项报告没有按账号过滤');
  assert.ok(exam.includes('mineRecord(w)'), '旧版错题台账没有按账号过滤');
  assert.ok(read('wrong-page.js').includes('o:ownerNow()'), '新导入错题没有写归属');
  /* 自动找回会把本机快照/导入错题/模考留档补进空板块：不过滤就会把 A 的答案
     直接写进 B 的作答，这不是“显示错”，而是污染 B 的存档。 */
  const app = read('app-core.js');
  assert.ok(app.includes('function ownRecord'), 'app-core 缺少归属判定');
  assert.ok(app.includes('!ownRecord(e)'), '自动找回补答案没有按账号过滤');
  assert.ok(app.includes('!ownRecord(it)'), '单元索引/找回没有过滤导入错题');
  assert.ok(read('recover-boot.js').includes('!ownRecord(e)'), '找回页没有按账号过滤答案');
  assert.ok(read('bank-loader.js').includes('recordMine(it)'), '题库预载没有过滤别人的导入错题');
  /* 日志/影子/单题钉子是启动自动补回的三条路：只修导入和自动找回还不够。 */
  assert.ok(app.includes('!ownRecord(inc)'), '存档/影子补回没有按账号过滤');
  assert.ok(app.includes("'#O' + ownerNow() + '#'"), '单题钉子没有写归属');
  assert.ok(app.includes('!tagged && ownerNow()'), '无归属旧钉子对登录账号没有拒绝');
  assert.ok(read('wrong-page.js').includes('ownMine(legacyWrong[id])'), '旧版错题台账没有按账号过滤');
  assert.ok(read('jiangyi-core.js').includes('o: ownerNow()'), '讲义成绩没有写归属');
  assert.ok(read('jiangyi-core.js').includes('ownerMine(r)'), '讲义完成状态会读别人的成绩');
  /* 换号时本机基线还是上一账号：不能把整份本机快照并进新账号，
     否则 A 的作答会跟着 B 的首次登录/首次建档上传。 */
  const cloud = read('cloud-account.js');
  assert.ok(cloud.includes("var carryLocal = fresh && (!baseRec || !baseRec.owner || baseRec.owner === 'guest')"), '换号时仍会整份并入上一账号进度');
  assert.ok(cloud.includes('var target = (carryLocal && Object.keys(snapshot()'), '已有云档仍会整份并入上一账号进度');
  assert.ok(cloud.includes('else if (fresh && carryLocal)'), '空云档仍会整份认领上一账号进度');
});

test('登录认领导入错题，但不认领别人的导入条目', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-B' }),
    tdsat_imported_wrong_v1: JSON.stringify({ items: [
      { stem: 'mine', given: 'A' },
      { stem: 'guest', given: 'B', o: 'guest' },
      { stem: 'other', given: 'C', o: 'uid-A' },
    ] }),
  };
  const O = bootOwner(store);
  assert.strictEqual(O.adopt('uid-B'), 2, '应认领两条无主/guest 的导入');
  const items = JSON.parse(store.tdsat_imported_wrong_v1).items;
  assert.strictEqual(items[0].o, 'uid-B');
  assert.strictEqual(items[1].o, 'uid-B');
  assert.strictEqual(items[2].o, 'uid-A', '别人的导入条目不能被认领');
});

test('登录成功后触发认领（否则自己的题会被算成别人的）', () => {
  const src = read('cloud-account.js');
  const hits = src.match(/TD_OWNER\.adopt\(uid\)/g) || [];
  assert.ok(hits.length >= 1, '登录成功分支没有调用 adopt');
});

test('草稿/笔迹键按账号隔离，换账号读不到上一账号的键', () => {
  const store = { tdprofile_v1: JSON.stringify({ owner: 'uid-A' }) };
  const A = bootOwner(store);
  const aKey = A.draftKey('tdsat_draft_v1_Q1');
  assert.match(aKey, /@o/);
  assert.notStrictEqual(aKey, 'tdsat_draft_v1_Q1');
  store[aKey] = 'A 的草稿';
  store.tdprofile_v1 = JSON.stringify({ owner: 'uid-B' });
  const B = bootOwner(store);
  assert.notStrictEqual(B.draftKey('tdsat_draft_v1_Q1'), aKey, 'B 的键必须与 A 不同');
  assert.strictEqual(store[B.draftKey('tdsat_draft_v1_Q1')], undefined, 'B 不能读到 A 的草稿');
  assert.strictEqual(store[aKey], 'A 的草稿', 'A 的草稿不能被 B 覆盖或删除');
});

test('旧版无后缀草稿只迁移一次，归当时登录账号', () => {
  const store = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-A' }),
    'tdsat_draft_v1_Q1': '旧图',
    'tdsat_draft_index_v1': JSON.stringify([{ id: 'Q1' }]),
    'tdsat_scratch_drill_Q1': '[1,2]',
    'tdsat_draft_outbox_v1': JSON.stringify({ entries: {} }),
  };
  const A = bootOwner(store);
  assert.strictEqual(store['tdsat_draft_v1_Q1'], undefined, '旧键迁移后必须删除');
  assert.strictEqual(store[A.draftKey('tdsat_draft_v1_Q1')], '旧图');
  assert.strictEqual(store[A.draftKey('tdsat_draft_index_v1')], JSON.stringify([{ id: 'Q1' }]));
  assert.strictEqual(store[A.draftKey('tdsat_scratch_drill_Q1')], '[1,2]');
  assert.strictEqual(store[A.draftKey('tdsat_draft_outbox_v1')], JSON.stringify({ entries: {} }));
  store.tdprofile_v1 = JSON.stringify({ owner: 'uid-B' });
  const B = bootOwner(store);
  assert.strictEqual(store[B.draftKey('tdsat_draft_v1_Q1')], undefined, 'B 不能继承 A 的旧草稿');
});

test('登录时把本地游客草稿搬到该账号，而不是留给下一个账号', () => {
  const store = { tdprofile_v1: JSON.stringify({ owner: 'guest' }) };
  const O = bootOwner(store);
  const guestKey = O.draftKey('tdsat_draft_v1_Q7');
  store[guestKey] = '游客写的';
  store.tdprofile_v1 = JSON.stringify({ owner: 'uid-B' });
  O.adopt('uid-B');
  assert.strictEqual(store[guestKey], undefined, '游客键必须搬走');
  assert.strictEqual(store[O.draftKey('tdsat_draft_v1_Q7')], '游客写的');
});

test('草稿读写入口全部走账号作用域，清理不再误删云同步队列', () => {
  for (const f of ['scratch-pad.js', 'draft-cloud.js', 'wrong-page.js']) {
    const src = read(f);
    assert.ok(src.includes('TD_OWNER.draftKey') || src.includes('draftKey('), f + ' 没有接入草稿账号作用域');
  }
  const owner = read('grade-core.js');
  assert.ok(owner.includes('tdsat_draft_cloud_idx_v1'), '作用域迁移必须包含云同步队列');
  assert.ok(/tdsat_draft_\(v1_|vec_v1_\)/.test(read('scratch-pad.js')), '孤儿清理只能清草稿本体');
});
