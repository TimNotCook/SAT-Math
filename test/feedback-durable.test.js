/* 意见箱双写：ntfy 只留 12 小时，Supabase 那行才是巡检能兜住的备份。
   这里不读源码里的字符串猜行为，直接在最小 DOM 里跑 feedback-box.js，
   把 fetch 换成录像机，看真实发出去的请求。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(ROOT, 'feedback-box.js'), 'utf8');
const SUPA = 'https://ofsnrzfmjqyrmkvdwnbo.supabase.co';

function runFeedback(opts = {}) {
  const nodes = [];
  function makeEl(tag) {
    const el = {
      tagName: tag || 'div',
      id: '',
      className: '',
      hidden: false,
      style: {},
      children: [],
      attrs: {},
      listeners: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c, ref) {
        const i = this.children.indexOf(ref);
        this.children.splice(i < 0 ? this.children.length : i, 0, c);
        return c;
      },
      addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
      querySelector(sel) { return (this.bySel ||= {})[sel] ||= makeEl('div'); },
      querySelectorAll() { return []; },
      closest() { return null; },
      focus() {},
      click() {},
    };
    nodes.push(el);
    return el;
  }

  const body = makeEl('body');
  body.classList = { add() {}, remove() {} };
  const document = {
    readyState: 'loading',
    documentElement: { lang: 'zh-CN' },
    activeElement: null,
    body,
    listeners: {},
    getElementById(id) { return nodes.find(n => n.id === id) || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement: makeEl,
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
  };
  const window = {
    listeners: {},
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); },
    dispatchEvent() {},
  };
  if (opts.config !== false) {
    window.TD_CLOUD_CONFIG = {
      supabase: { url: opts.url || SUPA, anonKey: opts.key || 'anon-test-key-0123456789abcdef' },
    };
  }

  const calls = [];
  const fetch = (url, opt = {}) => {
    calls.push({ url: String(url), method: opt.method, headers: opt.headers || {}, body: opt.body });
    return opts.fetchImpl(url, opt, calls);
  };

  const sandbox = {
    document,
    window,
    console,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    getComputedStyle() { return { position: 'fixed' }; },
    setTimeout() { return 0; },
    clearTimeout() {},
    URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
    Image: function () {},
    fetch,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    TextEncoder,
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'feedback-box.js' });
  return { document, window, calls };
}

const okJson = (j) => () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ id: 'ntfy-id-default', ...(j || {}) }) });
const okNoId = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
const ok = okJson({});
const bad = () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });

function archiveCall(calls) {
  return calls.find(c => c.url === SUPA + '/rest/v1/feedback');
}

test('文字反馈同时进 ntfy 与 Supabase 表', async () => {
  const { window, calls } = runFeedback({ fetchImpl: ok });
  const item = { id: 'a1', at: '2026-12-16T10:00:00.000Z', page: 'drill.html', text: '这题图挤成一团' };
  await window.TDFeedback._deliver(item);

  assert.equal(calls.length, 2, '应当有两个请求：ntfy + Supabase');
  assert.ok(calls[0].url.startsWith('https://ntfy.envs.net'), '第一条应发主通道 ntfy.envs.net');
  const arch = archiveCall(calls);
  assert.ok(arch, '没有写 Supabase');
  assert.equal(arch.method, 'POST');
  assert.ok(arch.headers.apikey && arch.headers.Authorization === 'Bearer ' + arch.headers.apikey,
    'Supabase 请求缺 apikey');
  const row = JSON.parse(arch.body);
  assert.equal(row.body, '这题图挤成一团');
  assert.equal(row.page, 'drill.html');
  assert.equal(row.sent_at, item.at);
  assert.equal(row.image, false);
  assert.equal(row.attachment, null);
});

test('带图反馈把 ntfy 附件地址一起归档，图过期后仍能回看', async () => {
  const { window, calls } = runFeedback({
    fetchImpl: okJson({ attachment: { url: 'https://ntfy.sh/file/abc.jpg', name: 'x.jpg' } }),
  });
  await window.TDFeedback._deliver({
    id: 'a2', at: '2026-12-16T10:00:00.000Z', page: 'wrong.html',
    text: '统计不对', attachments: [{ blob: 'blob', name: 'x.jpg', type: 'image/jpeg' }],
  });
  const row = JSON.parse(archiveCall(calls).body);
  assert.equal(row.image, true);
  assert.equal(row.attachment, 'https://ntfy.sh/file/abc.jpg');
});

test('ntfy 被拦但库写成功，仍算送达', async () => {
  const { window, calls } = runFeedback({
    fetchImpl: (url) => (String(url).startsWith('https://ntfy.envs.net') ? bad() : ok()),
  });
  await window.TDFeedback._deliver({ id: 'a3', at: '2026-12-16T10:00:00.000Z', page: 'index.html', text: 'x' });
  assert.equal(calls.length, 2, 'ntfy 失败后必须再试库');
  assert.ok(archiveCall(calls), '库没写');
});

test('两边都失败才算没发出去，交给队列重试', async () => {
  const { window } = runFeedback({ fetchImpl: bad });
  await assert.rejects(
    window.TDFeedback._deliver({ id: 'a4', at: '2026-12-16T10:00:00.000Z', page: 'index.html', text: 'x' }),
    /post 500/,
  );
});

test('没有云端配置时退回只发 ntfy，不报错', async () => {
  const { window, calls } = runFeedback({ config: false, fetchImpl: ok });
  await window.TDFeedback._deliver({ id: 'a5', at: '2026-12-16T10:00:00.000Z', page: 'index.html', text: 'x' });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith('https://ntfy.envs.net'));
});

test('假 200 无消息 id 不算送达，且库写 404 不覆盖原始错误', async () => {
  const { window } = runFeedback({
    fetchImpl: (url) => String(url).startsWith('https://ntfy.envs.net')
      ? okNoId()
      : Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) }),
  });
  await assert.rejects(
    window.TDFeedback._deliver({ id: 'f1', at: '2026-12-22T10:00:00.000Z', page: 'index.html', text: '假成功测试' }),
    /no message id/,
    'ntfy 只回空 200 时必须判失败，不能报「收到了」',
  );
});

test('主通道网络失败不被库 404 覆盖成「服务器返回 404」', async () => {
  const { window } = runFeedback({
    fetchImpl: (url) => String(url).startsWith('https://ntfy.envs.net')
      ? bad()
      : Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) }),
  });
  await assert.rejects(
    window.TDFeedback._deliver({ id: 'f2', at: '2026-12-22T10:01:00.000Z', page: 'drill.html', text: '主通道错误保留' }),
    /post 500/,
  );
});

test('带图附件响应缺 attachment.url 时判失败，不把丢图当成功', async () => {
  const { window } = runFeedback({
    fetchImpl: (url, opt = {}) => String(url).includes('/rest/v1/feedback')
      ? bad()
      : (String(url).startsWith('https://ntfy.envs.net') && opt.method === 'PUT'
        ? okJson({})()
        : okJson({ id: 'txt-1' })()),
  });
  await assert.rejects(
    window.TDFeedback._deliver({
      id: 'f3', at: '2026-12-22T10:02:00.000Z', page: 'wrong.html', text: '图呢',
      attachments: [{ blob: 'blob', name: 'a.jpg', type: 'image/jpeg' }],
    }),
    /attachment not confirmed/,
  );
});

test('所有加载意见箱的页面 CSP 都放行主通道 ntfy.envs.net', () => {
  for (const f of ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html']) {
    const html = readFileSync(resolve(ROOT, f), 'utf8');
    assert.ok(html.includes('feedback-box.js'), f + ' 应含意见箱脚本');
    assert.ok(html.includes('https://ntfy.envs.net'), f + ' 的 CSP connect-src 未放行 https://ntfy.envs.net');
  }
});

test('仓库里不落 Supabase 私钥，表结构与读窗口写在 schema 里', () => {
  assert.ok(!/eyJ[A-Za-z0-9_-]{20,}/.test(src), 'feedback-box.js 里不要写死 JWT');
  assert.ok(src.includes("'/rest/v1/feedback'"), '前端没有写 feedback 表端点');
  const schema = readFileSync(resolve(ROOT, 'supabase/schema.sql'), 'utf8');
  assert.match(schema, /create table if not exists public\.feedback/);
  assert.match(schema, /feedback_anon_insert on public\.feedback\s+for insert\s+to anon/);
  assert.match(schema, /feedback_recent_read on public\.feedback\s+for select\s+to anon/);
  assert.match(schema, /interval '30 days'/);
  assert.match(schema, /enable row level security/);
});

test('加载意见箱的页面，CSP 都放行了 Supabase', () => {
  const fs = readFileSync;
  const files = ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html', 'history.html'];
  for (const f of files) {
    const html = fs(resolve(ROOT, f), 'utf8');
    if (!html.includes('feedback-box.js')) continue;
    assert.ok(html.includes(SUPA), `${f} 会写 Supabase，但 CSP 没放行 ${SUPA}`);
  }
});
