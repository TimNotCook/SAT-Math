'use strict';
/* 2026-12-24：草稿改本机优先后的行为契约
   用户反馈「为什么要登录 WorkBuddy 才能上云，能不能有其他办法」——
   现在草稿（做题页快照 + 错题页补传照片）只存本机 IndexedDB，不需要任何登录；
   旧版留在 WorkBuddy 待传队列里的图会静默收编成本机草稿，不再是「待上传」。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function loadDraftCloud(local) {
  const sandbox = {
    console, Promise, setTimeout, clearTimeout, URLSearchParams,
    Blob, atob, btoa, Uint8Array,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    location: { origin: 'https://timnotcook.github.io', pathname: '/SAT-Math/wrong.html', search: '', href: '' },
    history: { replaceState() {} },
    localStorage: {
      getItem(k) { return local.has(k) ? local.get(k) : null; },
      setItem(k, v) { local.set(k, String(v)); },
      removeItem(k) { local.delete(k); }
    },
    document: { head: { appendChild() {} } },
    window: {
      TD_CLOUD_CONFIG: {},
      dispatchEvent() {},
      addEventListener() {}
    }
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read('draft-cloud.js'), sandbox);
  return sandbox.window.TD_DRAFT_CLOUD;
}

test('draft-cloud 同步查询本机待传/旧云端副本，并能把旧待传图交给本机草稿库', () => {
  const local = new Map();
  local.set('tdsat_draft_outbox_v1', JSON.stringify({
    v: 1, entries: { Q1: { data: 'data:image/jpeg;base64,AAAA', meta: { id: 'Q1', ts: 11, source: 'upload' } } }
  }));
  local.set('tdsat_draft_cloud_idx_v1', JSON.stringify({
    v: 1, entries: { Q2: { path: 'users/u1/satmath/drafts/Q2__1__0__0__0-0-0-0__s.jpg', meta: { id: 'Q2', ts: 22 } } }
  }));
  const api = loadDraftCloud(local);
  assert.strictEqual(api.pending('Q1'), true, '待传队列里有图的题要被认出来');
  assert.strictEqual(api.pending('Q3'), false);
  assert.strictEqual(api.cloudCopy('Q2'), true, '旧云端指针要被认出来');
  assert.strictEqual(api.cloudCopy('Q1'), false);
  const taken = api.takeOutbox('Q1');
  assert.strictEqual(taken.data, 'data:image/jpeg;base64,AAAA');
  assert.strictEqual(taken.meta.ts, 11);
  assert.strictEqual(api.pending('Q1'), false, '收编后必须从待传队列删掉，不能留着等登录再传');
  assert.strictEqual(api.takeOutbox('Q1'), null);
  const ob = JSON.parse(local.get('tdsat_draft_outbox_v1'));
  assert.deepStrictEqual(ob.entries, {}, '队列里不能再挂着这张图');
});

test('上云只当副本：uploadOne 不再清掉本机草稿副本', () => {
  const src = read('draft-cloud.js');
  assert.match(src, /putIndex\(qid, path, meta\);\s*\n\s*return path;/);
  const upStart = src.indexOf('function uploadOne');
  const upEnd = src.indexOf('function trimCloud');
  assert.ok(upStart > 0 && upEnd > upStart);
  assert.doesNotMatch(src.slice(upStart, upEnd), /clearLocalLegacy/, '上传成功后不能删本机草稿');
});

test('进度云档不直接塞原始草稿/笔迹键：草稿走单独的云端草稿包（见 draft-cloud-sync.test.js）', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /NO_SYNC_PREFIX = \['tdsat_snap_', 'tdsat_anon_', 'tdsat_ans_cloud_', 'tdsat_draft_', 'tdsat_scratch_'\]/);
  const sp = read('scratch-pad.js');
  assert.match(sp, /function draftMeta\(id\)[\s\S]*?readDraftIndex\(\)[\s\S]*?TD_DRAFT_CLOUD\.meta/);
});