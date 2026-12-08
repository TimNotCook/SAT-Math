/* 云同步合并的「坏存档不许覆盖好存档」不变量。
   事故面：mergeLocalWithCloud 里 JSON.parse 失败时一律 `out[k] = local[k]`。
   本机存了半截 JSON（写盘中断 / 手工改动）而云端完好时，这段代码会把
   坏值塞回合并结果，随后 silentPush 又把它推上云 —— 账号里唯一的好数据
   被本机的坏数据冲掉，换设备也救不回来。
   这里直接跑真实 cloud-account.js（只取诊断钩子里的纯函数，不碰账号/UI）。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function boot(seed, opts) {
  opts = opts || {};
  const store = Object.assign({}, seed);
  const ctl = { setCalls: 0, lengthCalls: 0 };
  const sandbox = {
    console,
    localStorage: {
      getItem: k => { if (opts.throwRead) throw new Error('storage blocked'); return k in store ? store[k] : null; },
      setItem: (k, v) => {
        ctl.setCalls++;
        if (opts.throwWrite || (opts.writeFailAt && ctl.setCalls >= opts.writeFailAt)) throw new Error('storage denied');
        store[k] = String(v);
      },
      removeItem: k => { if (opts.throwRemove) throw new Error('remove denied'); delete store[k]; },
      key: i => Object.keys(store)[i] || null,
      get length() {
        ctl.lengthCalls++;
        if (opts.throwRead || (opts.readFailAtLength && ctl.lengthCalls >= opts.readFailAtLength)) throw new Error('storage blocked');
        return Object.keys(store).length;
      },
    },
    location: { pathname: '/', href: '', reload() {} },
    document: {
      readyState: 'loading',   // boot 挂到 DOMContentLoaded，别真去建 UI
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
      body: { style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
      documentElement: { style: {}, classList: { add() {}, remove() {} }, setAttribute() {} },
    },
    window: {}, navigator: { language: 'zh' }, setTimeout: () => 1, clearTimeout() {},
    setInterval: () => 1, clearInterval() {},
    addEventListener() {}, URLSearchParams, JSON,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8'), sandbox);
  return { M: sandbox.window.TD_CLOUD_MERGE, store, ctl };
}

test('本机是半截 JSON、云端完好 → 保留云端，不把坏值推回去', () => {
  const cloud = { tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: {} } } }) };
  const { M } = boot({ tdsat_app_v1: '{"sections":{"1.1":' });
  const out = M.mergeLocalWithCloud(cloud);
  assert.strictEqual(out.tdsat_app_v1, cloud.tdsat_app_v1, '坏的本机存档覆盖了云端好数据');
  assert.deepStrictEqual(JSON.parse(out.tdsat_app_v1), { sections: { '1.1': { answers: {} } } });
});

test('本机完好、云端是半截 JSON → 保留本机', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: false, ts: 1 } } } } });
  const { M } = boot({ tdsat_app_v1: local });
  const out = M.mergeLocalWithCloud({ tdsat_app_v1: '{"sections":' });
  assert.strictEqual(out.tdsat_app_v1, local, '云端坏数据顶掉了本机好数据');
});

test('云端 sections 是数组时不顶掉本机的对象 sections', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'B', correct: true, ts: 200 } } } } });
  const { M } = boot({ tdsat_app_v1: local });
  const out = M.mergeLocalWithCloud({ tdsat_app_v1: JSON.stringify({ sections: [] }) });
  const parsed = JSON.parse(out.tdsat_app_v1);
  assert.equal(Array.isArray(parsed.sections), false, '云端坏数组顶掉了本机 sections');
  assert.deepStrictEqual(parsed.sections['1.1'].answers['U1-01'], { v: 'B', correct: true, ts: 200 });
});

test('两边都完好 → 深合并：新 ts 的作答胜出，旧的仍在', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'B', correct: true, ts: 200 } } } } });
  const cloud = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: false, ts: 100 }, 'U1-02': { v: 'C', correct: false, ts: 50 } } } } });
  const { M } = boot({ tdsat_app_v1: local });
  const out = JSON.parse(M.mergeLocalWithCloud({ tdsat_app_v1: cloud }).tdsat_app_v1);
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-01'], { v: 'B', correct: true, ts: 200 });
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-02'], { v: 'C', correct: false, ts: 50 });
});

test('本机被清理得只剩新题、云端还有旧答案 → 旧答案不能被冲掉', () => {
  /* 2026-12-02：配额清理 / 找回旧备份后本机会比云端少一截，
     旧实现只看「云端 ≠ 上次同步」，判定云端没变就跳过合并，
     把残缺快照整份推上去，云端旧答案全灭。 */
  const local = JSON.stringify({ savedAt: 300, sections: { '1.1': { answers: { 'U1-99': { v: 'B', correct: true, ts: 300 } } } } });
  const cloud = JSON.stringify({ savedAt: 100, sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 100 } } } } });
  const { M } = boot({ tdsat_progress_save_v1: local });
  const out = JSON.parse(M.mergeLocalWithCloud({ tdsat_progress_save_v1: cloud }).tdsat_progress_save_v1);
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-01'], { v: 'A', correct: true, ts: 100 }, '云端的旧答案被本机残缺快照冲掉');
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-99'], { v: 'B', correct: true, ts: 300 }, '本机新答案没保住');
});

test('字符串 ts 的作答仍按时间取新，旧本机答案不压云端新答案', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: false, ts: '100' } } } } });
  const cloud = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'B', correct: true, ts: '200' } } } } });
  const { M } = boot({ tdsat_app_v1: local });
  const out = JSON.parse(M.mergeLocalWithCloud({ tdsat_app_v1: cloud }).tdsat_app_v1);
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-01'], { v: 'B', correct: true, ts: '200' },
    '字符串 ts 让较旧的本地答案压住了云端新答案');
});

test('两台设备的模考会话绝不拼接：整份取 startedAt 较新者', () => {
  const localSess = { startedAt: 1000, stage: 'answer', module: 1, paper: [{ id: 'A' }, { id: 'B' }],
    answers: { A: { v: 'x' } }, moduleEndsAt: 5000 };
  const cloudSess = { startedAt: 2000, stage: 'result', module: 2, paper: [{ id: 'C' }, { id: 'D' }, { id: 'E' }],
    answers: { C: { v: 'y' }, D: { v: 'z' } }, finished: true, result: { score: 1 } };
  const { M } = boot({ tdsat_exam_suite_session_v1: JSON.stringify(localSess) });
  const out = M.mergeLocalWithCloud({ tdsat_exam_suite_session_v1: JSON.stringify(cloudSess) });
  assert.deepStrictEqual(JSON.parse(out.tdsat_exam_suite_session_v1), cloudSess,
    '会话被逐字段拼成了半张卷子');
});

test('本机会话更新时保留本机整份（不被旧云端会话覆盖）', () => {
  const localSess = { startedAt: 3000, stage: 'answer', module: 1, paper: [{ id: 'Z' }], answers: {} };
  const cloudSess = { startedAt: 1000, stage: 'result', paper: [{ id: 'A' }, { id: 'B' }], finished: true, result: {} };
  const { M } = boot({ tdsat_exam_suite_session_v1: JSON.stringify(localSess) });
  const out = M.mergeLocalWithCloud({ tdsat_exam_suite_session_v1: JSON.stringify(cloudSess) });
  assert.deepStrictEqual(JSON.parse(out.tdsat_exam_suite_session_v1), localSess);
});

test('云同步只收当前账号的会话，别人的卷不跟着上传', () => {
  const mine = 'tdsat_exam_suite_session_v1@mock@ouid-A';
  const other = 'tdsat_exam_suite_session_v1@mock@ouid-B';
  const seed = {
    tdprofile_v1: JSON.stringify({ owner: 'uid-A' }),
    tdsat_owner_stamped_v1: '1',
    tdsat_owner_device_v1: 'uid-A',
    tdsat_exam_suite_session_v1: JSON.stringify({ startedAt: 1 }),
  };
  seed[mine] = JSON.stringify({ startedAt: 2, o: 'uid-A' });
  seed[other] = JSON.stringify({ startedAt: 3, o: 'uid-B' });
  const { M } = boot(seed);
  const snap = M.snapshot();
  assert.ok(mine in snap, '当前账号自己的卷没进快照');
  assert.equal(other in snap, false, '别人账号的卷被并进了当前账号的云档');
});

test('按账号分键的模考会话也整份取新，不把两张卷拼起来', () => {
  const key = 'tdsat_exam_suite_session_v1@mock@ouid-A';
  const localSess = { startedAt: 1000, stage: 'answer', paper: [{ id: 'A' }], answers: { A: { v: 'x' } } };
  const cloudSess = { startedAt: 2000, stage: 'result', paper: [{ id: 'C' }, { id: 'D' }], answers: { C: { v: 'y' } }, finished: true };
  const seed = {}; seed[key] = JSON.stringify(localSess);
  const cloud = {}; cloud[key] = JSON.stringify(cloudSess);
  const { M } = boot(seed);
  const out = M.mergeLocalWithCloud(cloud);
  assert.deepStrictEqual(JSON.parse(out[key]), cloudSess, '账号会话键被逐字段拼成了不存在的卷');
});

test('练习进度按小节合并：两台设备各做的节都要留下', () => {
  /* 旧实现把 tdsat_progress_save_v1 当「一锅端」整份取 savedAt 更新的那份：
     A 设备做了 1.1、B 设备后做了 2.1，B 一保存云端就只剩 2.1，A 的题凭空消失。 */
  const localSave = { producer: 'tdsat-bluebook', version: 1, savedAt: 900, position: { sec: '1.1', n: 1 }, sections: { '1.1': { answers: { q1: { v: 'L', correct: true, ts: 900 } } } }, summary: { total: 20, answered: 1, unanswered: 19, correct: 1, percent: 100 } };
  const cloudSave = { producer: 'tdsat-bluebook', version: 1, savedAt: 1500, position: { sec: '2.1', n: 3 }, sections: { '2.1': { answers: { q2: { v: 'C', correct: false, ts: 1500 } } } }, summary: { total: 20, answered: 1, unanswered: 19, correct: 0, percent: 0 } };
  const { M } = boot({ tdsat_progress_save_v1: JSON.stringify(localSave) });
  const out = JSON.parse(M.mergeLocalWithCloud({ tdsat_progress_save_v1: JSON.stringify(cloudSave) }).tdsat_progress_save_v1);
  assert.deepStrictEqual(Object.keys(out.sections).sort(), ['1.1', '2.1'], '有一节被整份覆盖掉了');
  assert.deepStrictEqual(out.sections['1.1'].answers.q1, { v: 'L', correct: true, ts: 900 });
  assert.deepStrictEqual(out.position, { sec: '2.1', n: 3 }, '界面位置应跟更新的那份');
  assert.strictEqual(out.savedAt, 1500);
  assert.deepStrictEqual(out.summary, { total: 20, answered: 2, unanswered: 18, correct: 1, percent: 50 }, 'summary 没按并集重算');
});

test('同一小节同一题：ts 新的答案胜出，旧的另一题保留', () => {
  const localSave = { savedAt: 900, sections: { '1.1': { answers: { q1: { v: 'L', ts: 900 }, q9: { v: 'A', ts: 900 } }, wrongLog: { q1: { v: 'L', ts: 900 } } } } };
  const cloudSave = { savedAt: 1500, sections: { '1.1': { answers: { q1: { v: 'C', ts: 1500 } }, wrongLog: { q1: { v: 'C', ts: 1500 } } } } };
  const { M } = boot({ tdsat_progress_save_v1: JSON.stringify(localSave) });
  const out = JSON.parse(M.mergeLocalWithCloud({ tdsat_progress_save_v1: JSON.stringify(cloudSave) }).tdsat_progress_save_v1);
  assert.deepStrictEqual(out.sections['1.1'].answers.q1, { v: 'C', ts: 1500 });
  assert.deepStrictEqual(out.sections['1.1'].answers.q9, { v: 'A', ts: 900 }, '同节里另一题被丢了');
  assert.deepStrictEqual(out.sections['1.1'].wrongLog.q1, { v: 'C', ts: 1500 });
});

test('档案载荷是数组/字符串时不执行整份替换，不误清本机进度', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: false, ts: 1 } } } } });
  for (const bad of [[], ['tdsat_app_v1', 'x'], 'x', 1, true]) {
    const { M, store } = boot({ tdsat_app_v1: local });
    const ok = M.applyPayload(bad);
    assert.strictEqual(ok, false, '坏载荷被当成有效档案：' + JSON.stringify(bad));
    assert.strictEqual(store.tdsat_app_v1, local, '坏载荷清掉了本机进度：' + JSON.stringify(bad));
  }
});

test('档案载荷是普通对象时仍能整份替换并写入快照键', () => {
  const { M, store } = boot({ tdsat_app_v1: JSON.stringify({ old: 1 }), tdsat_prefs_v1: 'keep' });
  const ok = M.applyPayload({ tdsat_app_v1: JSON.stringify({ sections: {} }) });
  assert.strictEqual(ok, true, '普通对象载荷被拒绝');
  assert.deepStrictEqual(JSON.parse(store.tdsat_app_v1), { sections: {} });
  assert.strictEqual(store.tdsat_prefs_v1, 'keep', '外观偏好被档案替换误删');
});

test('本机快照键是合法 JSON 的 null/标量、云端是对象时不顶掉云端', () => {
  const cloudApp = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 5 } } } } });
  for (const bad of ['null', '""', '0', 'false', '[]']) {
    const { M } = boot({ tdsat_app_v1: bad });
    const out = M.mergeLocalWithCloud({ tdsat_app_v1: cloudApp });
    assert.strictEqual(out.tdsat_app_v1, cloudApp, '本机坏形状顶掉了云端进度：' + bad);
  }
});

test('云端快照值是对象/数字/null 时整份拒绝，不先清空本机进度', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'B', correct: true, ts: 200 } } } } });
  const { M, store } = boot({ tdsat_app_v1: local });
  const ok = M.applyPayload({ tdsat_app_v1: { sections: {} } });
  assert.equal(ok, false, '非字符串快照值没有被拒绝');
  assert.equal(store.tdsat_app_v1, local, '拒绝前已经把本机进度清掉了');
});

test('坏草稿应用失败时不清草稿、不动本机进度', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: {} } } });
  const draft = { uid: 'u1', payload: { tdsat_app_v1: { sections: {} } } };
  const draftRaw = JSON.stringify(draft);
  const { M, store } = boot({ tdsat_app_v1: local, tdprofile_draft_v1: draftRaw });
  const ok = M.applyDraft(draft);
  assert.strictEqual(ok, false, '坏草稿被当成可应用');
  assert.strictEqual(store.tdsat_app_v1, local, '坏草稿清了本机进度');
  assert.strictEqual(store.tdprofile_draft_v1, draftRaw, '应用失败后草稿被删了');
});

test('好草稿应用成功后写回并清掉草稿', () => {
  const draft = { uid: 'u1', payload: { tdsat_app_v1: JSON.stringify({ sections: {} }) } };
  const { M, store } = boot({ tdsat_app_v1: JSON.stringify({ old: 1 }), tdprofile_draft_v1: JSON.stringify(draft) });
  const ok = M.applyDraft(draft);
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(JSON.parse(store.tdsat_app_v1), { sections: {} });
  assert.strictEqual(store.tdprofile_draft_v1, undefined, '成功应用后草稿没有清掉');
});

test('A→B→C 连续切号：后一个账号的草稿不覆盖前一个账号', () => {
  const { M, store } = boot({});
  const pA = { tdsat_app_v1: JSON.stringify({ who: 'A' }) };
  const pB = { tdsat_app_v1: JSON.stringify({ who: 'B' }) };
  assert.strictEqual(M.saveDraft('uA', pA), true);
  assert.strictEqual(M.saveDraft('uB', pB), true);
  const map = JSON.parse(store.tdprofile_draft_v1);
  assert.deepStrictEqual(Object.keys(map.items).sort(), ['uA', 'uB']);
  assert.deepStrictEqual(M.loadDraft('uA').payload, pA, 'A 的草稿被 B 覆盖了');
  assert.deepStrictEqual(M.loadDraft('uB').payload, pB);
});

test('旧版单槽草稿在保存第二个账号时迁移为双槽，不丢 A', () => {
  const pA = { tdsat_app_v1: JSON.stringify({ who: 'A' }) };
  const { M, store } = boot({ tdprofile_draft_v1: JSON.stringify({ uid: 'uA', payload: pA }) });
  assert.deepStrictEqual(M.loadDraft('uA').payload, pA, '旧格式读不出来');
  assert.strictEqual(M.saveDraft('uB', { tdsat_app_v1: JSON.stringify({ who: 'B' }) }), true);
  const map = JSON.parse(store.tdprofile_draft_v1);
  assert.deepStrictEqual(Object.keys(map.items).sort(), ['uA', 'uB']);
  assert.deepStrictEqual(M.loadDraft('uA').payload, pA, '迁移时把旧草稿丢了');
});

test('应用 A 的草稿只清 A 的槽，B 的草稿继续保留', () => {
  const { M, store } = boot({});
  const pA = { tdsat_app_v1: JSON.stringify({ who: 'A' }) };
  const pB = { tdsat_app_v1: JSON.stringify({ who: 'B' }) };
  M.saveDraft('uA', pA); M.saveDraft('uB', pB);
  assert.strictEqual(M.applyDraft({ uid: 'uA', payload: pA }), true);
  assert.strictEqual(M.loadDraft('uA'), null, 'A 的草稿应用成功后没有清掉');
  assert.deepStrictEqual(M.loadDraft('uB').payload, pB, '清 A 草稿时把 B 也清了');
  assert.deepStrictEqual(Object.keys(JSON.parse(store.tdprofile_draft_v1).items), ['uB']);
});

test('本地存储读取被禁用时 snapshot/localHash 返回 null，不冒充空档案', () => {
  const { M } = boot({}, { throwRead: true });
  assert.strictEqual(M.snapshot(), null, '读不到本机存储却返回空档案');
  assert.strictEqual(M.localHash(), null, '读不到本机存储却算出空档案哈希，会被推上云');
  assert.strictEqual(M.saveDraft('uA', null), false, 'null 快照被当成合法草稿存了下来');
});

test('localStorage 读取被禁用时 loadDraft 返回 null，不把登录流程炸掉', () => {
  const { M } = boot({}, { throwRead: true });
  assert.strictEqual(M.loadDraft('uA'), null);
});

test('本地存储不可写时整份替换失败，不先删掉本机进度', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 3 } } } } });
  const { M, store } = boot({ tdsat_app_v1: local }, { throwWrite: true });
  const ok = M.applyPayload({ tdsat_app_v1: JSON.stringify({ sections: {} }) });
  assert.strictEqual(ok, false, '写不进去却报告成功');
  assert.strictEqual(store.tdsat_app_v1, local, '写入失败前已经把本机进度删了');
});

test('removeItem 被禁用但 setItem 可用时，清除草稿仍成功且不留旧载荷', () => {
  const draft = { v: 2, items: { uA: { payload: { tdsat_app_v1: '{}' }, ts: 1 } } };
  const { M, store } = boot({ tdprofile_draft_v1: JSON.stringify(draft) }, { throwRemove: true });
  assert.equal(M.clearDraft('uA'), true, '清除草稿失败却没有返回值，调用方无法知道旧草稿还在');
  const left = JSON.parse(store.tdprofile_draft_v1);
  assert.deepStrictEqual(left.items, {}, '旧草稿槽没有清空，下次登录会重放');
});

test('写到一半失败且回滚时读盘也失败，半成品云端键仍会被清掉', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 10 } } } } });
  const { M, store } = boot({ tdsat_app_v1: local }, { writeFailAt: 3, readFailAtLength: 2 });
  const ok = M.applyPayload({
    tdsat_app_v1: JSON.stringify({ sections: {} }),
    tdsat_extra_v1: JSON.stringify({ half: true })
  });
  assert.equal(ok, false, '写一半失败仍返回成功');
  assert.equal(store.tdsat_app_v1, local, '本机旧档没有回滚');
  assert.equal(store.tdsat_extra_v1, undefined, '回滚读盘失败时把半成品云端键留在本机');
});

test('本机快照读不到时 applyPayload 拒绝整份替换，不清本地进度', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 10 } } } } });
  const { M, store } = boot({ tdsat_app_v1: local }, { throwRead: true });
  const ok = M.applyPayload({ tdsat_app_v1: JSON.stringify({ sections: {} }) });
  assert.equal(ok, false, '读不到本机快照仍返回成功');
  assert.equal(store.tdsat_app_v1, local, '看不见的本机进度被云端空档案覆盖');
});

test('applyArchive 把 applyPayload 的失败返回给账号分支，不静默当成功', () => {
  const local = JSON.stringify({ sections: {} });
  const { M, store } = boot({ tdsat_app_v1: local }, { throwWrite: true });
  assert.strictEqual(M.applyArchive({ tdsat_app_v1: JSON.stringify({ sections: { '1.1': {} } }) }), false);
  assert.strictEqual(store.tdsat_app_v1, local, '失败时动了本机进度');
});

test('新账号清空本机时 applyArchive({}) 写失败也返回 false，不假装已清档', () => {
  const local = JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 3 } } } } });
  const { M, store } = boot({ tdsat_app_v1: local }, { throwWrite: true });
  assert.strictEqual(M.applyArchive({}), false, '本地存储不可写却报告清档成功');
  assert.strictEqual(store.tdsat_app_v1, local, '失败时不清档，避免把 A 的进度推给 B');
});

test('账号分支的推送结果必须被检查，失败不能把指纹记成本地已同步', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.match(SRC, /var draftPushed = await silentPush\(\);[\s\S]*?if \(!draftPushed\)/, '草稿合并后没有检查推送结果');
  assert.match(SRC, /var mergedPushed = await silentPush\(\);[\s\S]*?if \(!mergedPushed\)/, '并集回传失败仍会被当已同步');
  /* 新账号分支现在会把"游客增量"当起点（applyArchive(guestAdd || {})）；
     无增量时等号同旧语义：清档失败必须退出，不能把 A 的进度推给 B。 */
  assert.match(SRC, /if \(!applyArchive\(guestAdd \|\| \{\}, \{ repair: false \}\)\)/, '新账号清档失败没有退出，存在跨账号推送风险');
});

test('切号前的草稿保存必须检查返回值，写失败不能继续清掉 A 的本机进度', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.match(SRC, /function saveDraft[\s\S]*?return true;[\s\S]*?catch \(e\) \{ console\.warn\('保存草稿失败', e\); return false; \}/,
    'saveDraft 没有把写失败返回给调用方');
  assert.match(SRC, /if \(!saveDraft\(prof\.owner, draftSrc\)\) \{[\s\S]*?已取消切换/,
    '切号前草稿写失败仍继续，A 的未同步增量会被清掉');
  /* 游客改过：旧账号草稿只留它自己的基线，游客增量由 guestAdd 带去新账号；
     账号还登录着直接切号：草稿必须是当前快照，否则刚做没同步的题会丢。 */
  assert.match(SRC, /var draftSrc = \(guestMode && baseRec && baseRec\.owner && baseRec\.owner === prof\.owner\)[\s\S]*?: snapshot\(\);/,
    '旧账号草稿没有按「游客增量 / 登录态未同步」分别裁剪');
});

test('登录态下直接切号，未同步答案不能当成游客增量并进新账号', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  /* 事故面：B 还登录着，直接点 A 的邮件链接。旧实现无条件用基线做差，
     B 刚做没同步的题被当成“游客增量”并进 A 的云端档案——跨账号串答案。 */
  assert.match(SRC, /var guestMode = false;/, '没有区分「登出后游客改动」和「登录态下未同步改动」');
  assert.match(SRC, /localStorage\.getItem\(GUEST_KEY\) === \(prof\.owner \|\| ''\)/, '游客增量没有绑定登出标记');
  assert.match(SRC, /var guestAdd = \(guestMode && baseRec\)/, 'guestAdd 仍在无条件计算，登录态切号会串档');
  assert.match(SRC, /localStorage\.setItem\(GUEST_KEY, prof\.owner \|\| ''\)/, '登出时没有记下游客基线归属');
  assert.match(SRC, /function clearGuestMark\(\)[\s\S]*?localStorage\.removeItem\(GUEST_KEY\)/, '登录成功后没有清掉游客标记');
});

test('切号时不需要回传云端也要把基线钉到新账号', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.match(SRC, /prof\.lastSynced = localHash\(\); saveProf\(\);\s*\/\* 云端本来就是最新的[\s\S]*?saveBase\(snapshot\(\), uid\);/,
    '切到已有云档的账号后基线仍停在旧账号，下次登出会把新账号内容当游客增量');
  assert.match(SRC, /if \(!ok2\) saveBase\(snapshot\(\), uid\);/,
    '新建账号推送失败时没钉基线');
  assert.match(SRC, /var ok3 = await silentPush\(\);[\s\S]*?if \(!ok3\) saveBase\(snapshot\(\), uid\);/,
    '新账号空档案分支推送失败时没钉基线');
});

test('本机状态键（重置标记 / 主题 / 语言）不进同步快照', () => {
  const { M } = boot({ tdsat_recovery_v1: '1', tdsat_theme: 'dark', tdsat_lang: 'en',
    tdsat_app_v1: JSON.stringify({ sections: {} }) });
  const snap = M.snapshot();
  assert.ok(snap, '快照读不出来');
  ['tdsat_recovery_v1', 'tdsat_theme', 'tdsat_lang'].forEach(k => {
    assert.equal(Object.prototype.hasOwnProperty.call(snap, k), false, k + ' 被当成学习进度同步了');
  });
  assert.ok(Object.prototype.hasOwnProperty.call(snap, 'tdsat_app_v1'), '真正的进度键被漏掉了');
});

test('云端档案里带了本机状态键时，不许写进这台设备', () => {
  const { M, store } = boot({ tdsat_theme: 'light', tdsat_lang: 'zh',
    tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: {} } } }) });
  M.applyPayload({
    tdsat_recovery_v1: '1', tdsat_theme: 'dark', tdsat_lang: 'en',
    tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: { 'U1-01': { v: 'A', ts: 1 } } } } }),
  });
  assert.equal(store.tdsat_recovery_v1, undefined, '别台设备的重置标记被搬进来了（会误报「刚通过重置链接登录」）');
  assert.equal(store.tdsat_theme, 'light', '这台设备的主题被别台设备改掉了');
  assert.equal(store.tdsat_lang, 'zh', '这台设备的语言被别台设备改掉了');
  assert.ok(store.tdsat_app_v1.indexOf('U1-01') >= 0, '真正的进度没写进来');
});


/* —— 登出后以游客身份做的题，登录任何账号都必须跟过去 ——
   事故面：本机副本还属于 A，A 登出后游客做了 4.1，接着登录 B。
   旧实现的切号分支直接 target = cloudPayload(B)，4.1 被"刷新"掉，
   用户看到的就是"未登录时的记录登录后没了"。 */
test('游客增量只取基线之后新做的题，不把 A 的旧记录带进 B', () => {
  const base = {
    tdsat_app_v1: JSON.stringify({ sections: {
      '2.1': { answers: { 'TD-21-01': { v: 'A', correct: true, ts: 100 } } },
      '3.1': { answers: { 'TD-31-01': { v: 'B', correct: false, ts: 100 } } },
    } }),
  };
  const local = {
    tdsat_app_v1: JSON.stringify({ sections: {
      '2.1': { answers: { 'TD-21-01': { v: 'A', correct: true, ts: 100 } } },
      '3.1': { answers: { 'TD-31-01': { v: 'B', correct: false, ts: 100 } } },
      '4.1': { answers: { 'TD-41-01': { v: 'C', correct: true, ts: 900 } } },
    } }),
  };
  const { M } = boot(local);
  const d = M.guestDelta(base, local);
  const out = JSON.parse(d.tdsat_app_v1).sections;
  assert.deepStrictEqual(Object.keys(out), ['4.1'], '增量里混进了已同步的旧记录，会串到别的账号');
  assert.deepStrictEqual(out['4.1'].answers['TD-41-01'], { v: 'C', correct: true, ts: 900 });
});

test('游客增量并进 B 的档案：B 原有的记录不丢，游客的题也在', () => {
  const base = { tdsat_app_v1: JSON.stringify({ sections: { '2.1': { answers: { 'TD-21-01': { v: 'A', correct: true, ts: 100 } } } } }) };
  const local = { tdsat_app_v1: JSON.stringify({ sections: {
    '2.1': { answers: { 'TD-21-01': { v: 'A', correct: true, ts: 100 } } },
    '4.1': { answers: { 'TD-41-01': { v: 'C', correct: true, ts: 900 } } },
  } }) };
  const { M } = boot(local);
  const cloudB = { tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: { 'TD-11-01': { v: 'D', correct: false, ts: 300 } } } } }) };
  const delta = M.guestDelta(base, local);
  const merged = JSON.parse(M.mergeIntoPayload(cloudB, delta).tdsat_app_v1).sections;
  assert.deepStrictEqual(Object.keys(merged).sort(), ['1.1', '4.1']);
  assert.deepStrictEqual(merged['1.1'].answers['TD-11-01'], { v: 'D', correct: false, ts: 300 }, 'B 自己的记录被增量顶掉了');
  assert.deepStrictEqual(merged['4.1'].answers['TD-41-01'], { v: 'C', correct: true, ts: 900 });
});

test('登出后重做同一题：游客的新答案按 ts 胜出并进档案', () => {
  const base = { tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: { 'TD-11-01': { v: 'C', correct: false, ts: 100 } } } } }) };
  const local = { tdsat_app_v1: JSON.stringify({ sections: { '1.1': { answers: { 'TD-11-01': { v: 'A', correct: true, ts: 700 } } } } }) };
  const { M } = boot(local);
  const delta = M.guestDelta(base, local);
  const out = JSON.parse(M.mergeIntoPayload(base, delta).tdsat_app_v1);
  assert.deepStrictEqual(out.sections['1.1'].answers['TD-11-01'], { v: 'A', correct: true, ts: 700 });
});

test('基线之后才出现的快照键（讲义/错题本等）整份带进新账号', () => {
  const base = { tdsat_app_v1: JSON.stringify({ sections: {} }) };
  const local = {
    tdsat_app_v1: JSON.stringify({ sections: {} }),
    tdsat_jy_v1: JSON.stringify({ done: ['1.1'], ts: 500 }),
  };
  const { M } = boot(local);
  const delta = M.guestDelta(base, local);
  assert.ok(delta && delta.tdsat_jy_v1, '游客新写的键没被算进增量');
  const out = M.mergeIntoPayload({}, delta);
  assert.strictEqual(out.tdsat_jy_v1, local.tdsat_jy_v1);
});

test('没有基线时返回 null，交给原有的登录分支，不凭空造增量', () => {
  const { M } = boot({ tdsat_app_v1: JSON.stringify({ sections: {} }) });
  assert.strictEqual(M.guestDelta(null, { tdsat_app_v1: JSON.stringify({ sections: {} }) }), null);
  assert.strictEqual(M.guestDelta(undefined, {}), null);
});

test('基线与本机一字不差时没有增量：切号仍是干净起点', () => {
  const same = { tdsat_app_v1: JSON.stringify({ sections: {} }) };
  const { M } = boot(same);
  assert.strictEqual(M.guestDelta(same, same), null);
});

test('本机快照读不出来时不写基线，避免拿半份状态当基线', () => {
  const { M } = boot({}, { throwRead: true });
  assert.strictEqual(M.saveBase(null), false);
  assert.strictEqual(M.loadBase(), null);
});

test('同账号两台设备都动过：先按 ts 合并再推，不许本机整份盖掉云端', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.match(SRC, /cloudChangedToo = !\!\(cloudPayload[\s\S]{0,400}?mergeLocalWithCloud\(cloudPayload\)/,
    '同账号分支仍在用本机整份 silentPush，会盖掉另一台设备的进度');
  assert.match(SRC, /if \(cloudChangedToo\)[\s\S]{0,300}?if \(!applyArchive\(bothMerged\)\)/,
    '合并结果应用失败时没有退出，可能把半份状态推上云');
});

test('登出前先与云端合并再推送，不拿旧本机冲掉另一台设备的进度', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'cloud-account.js'), 'utf8');
  assert.match(SRC, /async function doSignOut\(\)[\s\S]{0,900}?mergeLocalWithCloud\(outCloud\)/,
    'doSignOut 仍然直接 silentPush 本机，可能整份覆盖云端');
  assert.match(SRC, /outMerged[\s\S]{0,2000}?saveBase\(snapshot\(\), prof\.owner\)/,
    '登出合流后没有固定游客增量基线，游客记录仍可能被并错账号');
});

test('云恢复不把本机正在做的题顶回云端旧位置', () => {
  const local = JSON.stringify({
    sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 100 } } } },
    last: { sec: '1.1', qid: 'U1-02', ts: 200 },
  });
  const { M } = boot({ tdsat_app_v1: local });
  const cloud = { tdsat_app_v1: JSON.stringify({
    sections: { '1.1': { answers: { 'U1-01': { v: 'A', correct: true, ts: 100 } } } },
    last: { sec: '2.5', qid: 'JY2-054', ts: 999 },
  }) };
  const out = JSON.parse(M.mergeLocalWithCloud(cloud).tdsat_app_v1);
  assert.deepStrictEqual(out.last, { sec: '1.1', qid: 'U1-02', ts: 200 });
  assert.deepStrictEqual(out.sections['1.1'].answers['U1-01'], { v: 'A', correct: true, ts: 100 });
});

test('空设备没有本机 last 时，恢复云端当前题', () => {
  const { M } = boot({});
  const cloud = { tdsat_app_v1: JSON.stringify({
    sections: { '2.5': { answers: { 'JY2-054': { v: 'D', correct: true, ts: 900 } } } },
    last: { sec: '2.5', qid: 'JY2-054', ts: 900 },
  }) };
  const out = JSON.parse(M.mergeLocalWithCloud(cloud).tdsat_app_v1);
  assert.deepStrictEqual(out.last, { sec: '2.5', qid: 'JY2-054', ts: 900 });
  assert.deepStrictEqual(out.sections['2.5'].answers['JY2-054'], { v: 'D', correct: true, ts: 900 });
});
