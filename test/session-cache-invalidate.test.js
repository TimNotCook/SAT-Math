/* 审计 04-003：两条云通道（作答 / 草稿）把会话 Promise 缓存 5 分钟，
 * 这个缓存不随登出、切号失效——换账号后 5 分钟内仍用旧 uid 上传，答案会串到上一个人。
 * 这里用假 SDK 真实跑 answer-cloud / draft-cloud：先拿 A，再切成 B，不通知就仍返回 A（旧行为），
 * 一旦广播 td:auth-changed 必须立刻拿到 B。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

function boot(file) {
  let uid = 'A';
  const handlers = {};
  const sandbox = {
    console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, get length() { return 0; }, key: () => null },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { search: '', href: 'https://example.test/drill.html', origin: 'https://example.test' },
    navigator: { onLine: true, language: 'zh' },
    document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), head: { appendChild() {} }, body: { appendChild() {} } },
    setTimeout: (fn) => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    dispatchEvent(ev) { (handlers[ev.type] || []).forEach((fn) => fn(ev)); return true; },
    URLSearchParams, URL, Promise, JSON, Date, Math, String, Object,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    btoa: (s) => Buffer.from(s).toString('base64'),
    WorkBuddyCloud: {
      createWorkBuddyCloud: () => ({
        storage: { from: () => ({ upload: () => Promise.resolve({}), list: () => Promise.resolve([]) }), userPath: (u, n) => u + '/' + n },
        auth: {
          getSession: () => Promise.resolve({ data: { session: { user: { id: uid } } } }),
          onAuthStateChange(fn) { this._cb = fn; },
        },
      }),
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'cloud-config.js'), 'utf8'), sandbox, { filename: 'cloud-config.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  const api = file === 'answer-cloud.js' ? sandbox.TD_ANSWER_CLOUD : sandbox.TD_DRAFT_CLOUD;
  const ensure = file === 'answer-cloud.js' ? api.session.ensureUser : api.session.ensureSession;
  return { api, ensure, setUid: (v) => { uid = v; }, sandbox };
}

for (const file of ['answer-cloud.js', 'draft-cloud.js']) {
  test(file + '：切号后旧会话缓存必须立刻失效', async () => {
    const { ensure, setUid, sandbox } = boot(file);
    const a = await ensure();
    assert.strictEqual(a && a.id, 'A', '第一次取会话失败');
    setUid('B');
    const stillA = await ensure();
    assert.strictEqual(stillA && stillA.id, 'A', '前提：未通知时旧实现确实返回旧账号（缓存 5 分钟）');
    /* 登出/切号时 cloud-account 会广播这个事件 */
    sandbox.dispatchEvent({ type: 'td:auth-changed' });
    const b = await ensure();
    assert.strictEqual(b && b.id, 'B', '切号后仍返回旧 uid，答案会串到上一个账号（审计 04-003）');
  });
}

test('cloud-account 在登出/登录时真的广播了切换事件', () => {
  const s = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.ok(s.includes("'td:auth-changed'"), '账号模块没有广播切换事件，缓存永远不失效');
});
