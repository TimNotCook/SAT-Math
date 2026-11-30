'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'draft-cloud.js'), 'utf8');

function dataUrl() {
  /* 1x1 白点 JPEG 足够验证“上传的是图、取回的也是图” */
  return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==';
}

function makeSandbox(opts) {
  opts = opts || {};
  const store = new Map();
  const events = [];
  const local = new Map();
  const bucket = {
    upload(path, blob) { store.set(path, blob); return Promise.resolve({ data: { path } }); },
    download(path) { return Promise.resolve({ data: store.get(path) || null }); },
    list(prefix) {
      const names = [...store.keys()].filter(k => k.startsWith(prefix + '/')).map(k => ({ name: k.slice(prefix.length + 1) }));
      return Promise.resolve({ data: names });
    },
    remove(paths) { (Array.isArray(paths) ? paths : [paths]).forEach(p => store.delete(p)); return Promise.resolve({ data: {} }); }
  };
  const cloud = {
    auth: { getSession() { return Promise.resolve({ data: opts.signedIn === false ? null : { user: { id: 'u1' } } }); } },
    storage: {
      from() { return bucket; },
      userPath(uid, p) { return 'users/' + uid + '/' + p; }
    }
  };
  class CE { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }
  const sandbox = {
    console,
    Blob,
    atob,
    btoa,
    Uint8Array,
    Promise,
    setTimeout,
    clearTimeout,
    URLSearchParams,
    CustomEvent: CE,
    location: { origin: 'https://timnotcook.github.io', pathname: '/SAT-Math/wrong.html', search: '', href: 'https://timnotcook.github.io/SAT-Math/wrong.html' },
    history: { replaceState() {} },
    localStorage: {
      getItem(k) { return local.has(k) ? local.get(k) : null; },
      setItem(k, v) { local.set(k, String(v)); },
      removeItem(k) { local.delete(k); }
    },
    document: { head: { appendChild() {} } },
    window: {
      TD_CLOUD_CONFIG: { endpoint: 'https://example.test', oauthRelayBaseUrl: 'https://example.test/oauth', publishableKey: 'pk' },
      WorkBuddyCloud: { createWorkBuddyCloud() { return cloud; } },
      dispatchEvent(e) { events.push(e); }
    }
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { api: sandbox.window.TD_DRAFT_CLOUD, store, local, events };
}

test('草稿默认上传 WorkBuddy 云端，取回仍是图片', async () => {
  const s = makeSandbox();
  const r = await s.api.put('U1-01', dataUrl(), { id: 'U1-01', ts: 123, n: 3, pts: 9, bbox: [1, 2, 30, 40], source: 'snapshot' }, { force: true });
  assert.strictEqual(r.pending, false);
  assert.match(r.path, /^users\/u1\/satmath\/drafts\/U1-01__123__3__9__1-2-30-40__s\.jpg$/);
  assert.strictEqual(s.store.size, 1);
  assert.deepStrictEqual(JSON.parse(s.local.get('tdsat_draft_outbox_v1')).entries, {}, '上传成功必须删掉本机待传图');
  const got = await s.api.get('U1-01');
  assert.match(got.data, /^data:image\/jpeg;base64,/);
  assert.strictEqual(got.pending, false);
  assert.strictEqual(got.meta.cloud, true);
  assert.strictEqual(got.meta.ts, 123);
  assert.strictEqual(got.meta.n, 3);
  assert.strictEqual(s.events[0].type, 'td-draft-cloud');
});

test('未登录时只留待上传队列，登录后能补传且不丢图', async () => {
  const s = makeSandbox({ signedIn: false });
  const r = await s.api.put('U1-01', dataUrl(), { id: 'U1-01', ts: 456, n: 1, pts: 1, bbox: [0, 0, 10, 10], source: 'upload' }, { force: true });
  assert.strictEqual(r.pending, true);
  assert.ok(s.local.get('tdsat_draft_outbox_v1').includes('data:image/jpeg'));
  const got = await s.api.get('U1-01');
  assert.match(got.data, /^data:image\/jpeg;/);
  assert.strictEqual(got.pending, true);
});

test('删除草稿同时删云端对象与本地缓存', async () => {
  const s = makeSandbox();
  await s.api.put('TD-12-16', dataUrl(), { id: 'TD-12-16', ts: 789, n: 2, pts: 2, bbox: [0, 0, 0, 0], source: 'snapshot' }, { force: true });
  assert.strictEqual(s.store.size, 1);
  await s.api.remove('TD-12-16');
  assert.strictEqual(s.store.size, 0);
  const got = await s.api.get('TD-12-16');
  assert.strictEqual(got, null);
});

test('文件名带题目与时间，能反解回元数据', () => {
  const s = makeSandbox();
  const name = s.api._test.safeFile('U1-01', { ts: 111, n: 4, pts: 7, bbox: [1, 2, 3, 4], source: 'upload' });
  const meta = s.api._test.parseName(name);
  assert.strictEqual(meta.id, 'U1-01');
  assert.strictEqual(meta.ts, 111);
  assert.strictEqual(meta.source, 'upload');
});

test('同一题多版草稿按时间取最新，不被旧文件覆盖', async () => {
  const s = makeSandbox();
  const m1 = { id: 'U1-01', ts: 100, n: 1, pts: 1, bbox: [0, 0, 1, 1], source: 'snapshot' };
  const m2 = { id: 'U1-01', ts: 200, n: 2, pts: 2, bbox: [0, 0, 2, 2], source: 'snapshot' };
  await s.api.put('U1-01', dataUrl(), m1, { force: true });
  await s.api.put('U1-01', dataUrl(), m2, { force: true });
  s.local.delete('tdsat_draft_cloud_idx_v1');
  const got = await s.api.get('U1-01');
  assert.strictEqual(got.meta.ts, 200);
  assert.strictEqual(got.meta.n, 2);
});
