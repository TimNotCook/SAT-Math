/* 匿名云档案的「告知 + 开关」行为测试（2026-12-08 法务复核收口）。
   背景：answer-cloud.js 会在用户没点任何按钮时自动建匿名账号并上传作答。
   隐私说明第 226/230 条写了这件事，界面也必须给出一次性告知与一个真能停下的开关。
   这里用 vm + 最小 DOM 桩跑真代码，不做源码字符串断言。 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'answer-cloud.js'), 'utf8');

function makeDoc(opts) {
  const mk = (tag) => ({
    tagName: tag, id: '', type: '', href: '', style: {}, children: [], parentNode: null, attrs: {}, classList: { contains: () => false, add() {}, remove() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    /* 贴近真 DOM：写 textContent 会清空子节点，读 textContent 会把子节点文本拼起来。 */
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : (this._text || ''); },
    set textContent(v) { this._text = String(v); this.children.length = 0; },

    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
  });
  const body = mk('body');
  const doc = {
    body,
    createElement: mk,
    getElementById(id) { return body.children.find((c) => c.id === id) || null; },
    querySelector() { return opts && opts.overlay ? { fake: true } : null; },
    addEventListener() {},
  };
  return { doc, body };
}

function boot(seed, opts = {}) {
  const store = Object.assign({}, seed || {});
  const calls = { signUp: 0, signIn: 0 };
  const { doc, body } = makeDoc(opts);
  const sandbox = {
    console: { warn() {}, info() {}, log() {} },
    localStorage: {
      length: 0,
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      key: () => null,
    },
    document: doc,
    navigator: { language: 'zh' },
    CustomEvent: function () {},
    Blob: function () {},
    FileReader: function () {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    Promise, JSON, Date, Math, Number, String, Object, Array,
  };
  sandbox.window = sandbox;
  sandbox.window.TD_APP = { state: {}, countAnswers: () => 2, answerPack: () => ({ v: 1 }) };
  sandbox.window.TDSupa = {
    signUpPassword: () => { calls.signUp += 1; return Promise.resolve({}); },
    signInPassword: () => { calls.signIn += 1; return Promise.resolve({}); },
  };
  sandbox.window.TDSync = { notify() {} };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return { A: sandbox.window.TD_ANSWER_CLOUD, store, body, doc, calls };
}

const noticeOf = (body) => body.children.find((c) => c.id === 'tdsatAnonNotice') || null;
const buttonsOf = (notice) => {
  const bar = notice.children[1];
  return bar ? bar.children.filter((c) => c.tagName === 'button') : [];
};

test('新建匿名档案后就地告知一次，且带「只留本机」与「隐私说明」出口', async () => {
  const { A, body, store } = boot({});
  await A.anonBoot();
  const notice = noticeOf(body);
  assert.ok(notice, '建号后没有出现站内告知');
  assert.ok(store['tdsat_anon_acct_v1'], '匿名凭据没落盘');
  assert.equal(store['tdsat_anon_notice_v1'], undefined, '还没点确认就先把一次性旗标写掉了');
  const labels = notice.children[1].children.map((c) => c.textContent);
  assert.deepEqual(labels, ['只留本机', '知道了', '隐私说明'], '告知面板的出口不对');
  const link = notice.children[1].children[2];
  assert.equal(link.href, 'privacy.html', '隐私说明链接指错了');
});

test('点「只留本机」：真的关掉上传，并记住不再打扰', async () => {
  const { A, body, store } = boot({});
  await A.anonBoot();
  const notice = noticeOf(body);
  buttonsOf(notice)[0].onclick();
  assert.equal(A.cloudOff(), true, '开关没落到 storage');
  assert.equal(store['tdsat_cloud_off_v1'], '1');
  assert.equal(store['tdsat_anon_notice_v1'], '1', '关掉之后没记一次性旗标');
  assert.equal(A.cloudOff() && await A.anonBoot().then((r) => r.off), true, '关掉后仍在建号/上传');
  assert.equal(notice.children[0].textContent.includes('已关闭云端自动留底'), true, '面板没有回显关闭结果');
  assert.deepEqual(buttonsOf(notice).map((b) => b.textContent), ['好'], '关闭后没收敛成一个「好」按钮');
});

test('点「知道了」：只是收下告知，不改变备份策略', async () => {
  const { A, body, store } = boot({});
  await A.anonBoot();
  const notice = noticeOf(body);
  buttonsOf(notice)[1].onclick();
  assert.equal(store['tdsat_anon_notice_v1'], '1');
  assert.equal(A.cloudOff(), false, '「知道了」不该顺手关掉备份');
  assert.equal(noticeOf(body), null, '面板没关掉');
});

test('同一台设备再次进页面：不再弹第二次', async () => {
  const { A, body } = boot({ tdsat_anon_notice_v1: '1' });
  await A.anonBoot();
  assert.equal(noticeOf(body), null, '一次性告知又弹了');
});

test('只是重新登录本机已有匿名账号：不重复告知', async () => {
  const { A, body } = boot({ tdsat_anon_acct_v1: JSON.stringify({ email: 'anon.x@example.com', pass: 'p' }) });
  await A.anonBoot();
  assert.equal(noticeOf(body), null, '老账号重新登录不该再弹告知');
});

test('隐私说明写的就是界面这套行为：告知 + 可关闭', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'privacy.html'), 'utf8');
  const zh = html.includes('建号时会弹一次站内告知') && html.includes('云端自动留底');
  const en = html.includes('a one-time in-app notice tells you when that happens') && html.includes('Automatic cloud backup');
  assert.ok(zh, '中文隐私说明没写「建号时告知 / 可关闭」');
  assert.ok(en, '英文隐私说明没写告知与开关');
});

test('已有交互浮层时先不弹告知，等浮层后面再说', async () => {
  const { A, body } = boot({}, { overlay: true });
  await A.anonBoot();
  assert.equal(noticeOf(body), null, '浮层开着时仍叠了一张告知卡');
  // 关掉浮层后再调一次（等价于重试）应能弹出来
  const second = boot({}, { overlay: false });
  await second.A.anonBoot();
  assert.ok(noticeOf(second.body), '浮层关掉后告知没补上');
});

test('匿名告知不会叠在设置等全屏浮层上面', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.ok(css.includes('body:has(.td-acct-layer[data-open="1"]) #tdsatAnonNotice'),
    '设置面板打开时匿名告知仍可见，形成两层交互浮层');
  assert.ok(css.includes('body:has(#fbPanel[data-open="1"]) #tdsatAnonNotice'),
    '意见箱打开时匿名告知仍可见');
  assert.ok(css.includes('body:has(#questionNav:not([hidden])) #tdsatAnonNotice'),
    '题号浮层打开时匿名告知仍可见');
});
