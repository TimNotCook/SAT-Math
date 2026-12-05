/* 注册人机验证：挡住批量注册与手动捣蛋。
   事故面：注册面板只有邮箱 + 密码，脚本或手快的人可以无限次提交，
   白白触发确认信、占邮箱。这里把闸门逻辑从 cloud-account.js 里抽出来
   真跑一遍（不是查字符串）：错码换图、5 次错码锁设备、60 秒提交冷却、
   一次性邮箱拒收、最短作答时间。
   注意 release-hygiene 规定静态断言只降不升，所以这里走 vm 执行。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ACC = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');

function loadGuard(nav) {
  const start = ACC.indexOf("var SIGNUP_GUARD_KEY = 'tdsat_signup_guard_v1';");
  const end = ACC.indexOf('  function field(labelText, inputType, placeholder, autocomplete) {');
  assert.ok(start > 0 && end > start, '找不到验证码引擎代码块');
  const src = ACC.slice(start, end);

  const store = {};
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const ctx2d = new Proxy({}, { get: () => () => {}, set: () => true });
  const canvas = { getContext: () => ctx2d, style: {} };
  const document = { documentElement: { getAttribute: () => 'light' }, createElement: () => canvas };
  const sandbox = {
    window: { crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 4294967296); } } },
    navigator: Object.assign({ webdriver: false, userAgent: 'Mozilla/5.0 (Macintosh) Chrome/146 Safari/537.36', languages: ['zh-CN'] }, nav || {}),
    location: { hostname: 'timnotcook.github.io' },
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    document, localStorage, Math, Date, String, JSON, Object, console,
    trText: (s) => s,
    trTpl: (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => String(v[k])),
  };
  vm.createContext(sandbox);
  vm.runInContext(src + '\nthis.API = { disposableMail, guardState, guardFail, guardPass, guardLockLeft,'
    + ' guardPostLeft, guardMarkPost, signupCode, checkChallenge, automationTrap, humanProof, humanSave,'
    + ' b64url, trustedEvent, setGuard: (g) => { signupGuard = g; }, getGuard: () => signupGuard,'
    + ' writeHuman: (o) => localStorage.setItem(\'tdsat_signup_human_v1\', JSON.stringify(o)) };', sandbox);
  return sandbox.API;
}

test('验证码是 4 位、去掉了 0O1I 这类易混字符', () => {
  const G = loadGuard();
  for (let i = 0; i < 200; i++) {
    const c = G.signupCode();
    assert.strictEqual(c.length, 4, '码长不是 4：' + c);
    assert.ok(/^[2-9A-HJ-NP-Z]{4}$/.test(c), '码里有易混字符：' + c);
  }
});

test('错码：换一张、计入失败；对码：放行并清零', () => {
  const G = loadGuard();
  const input = { value: 'XXXX' };
  G.setGuard({ code: 'AB34', at: Date.now() - 5000, input, canvas: { getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }), style: {} } });
  let r = G.checkChallenge();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.refresh, true, '错码没要求换图');
  assert.strictEqual(G.guardState().fails, 1, '错码没计数');

  input.value = ' ab34 ';
  r = G.checkChallenge();
  assert.strictEqual(r.ok, true, '对码没过（大小写/空格应被容忍）');
  assert.strictEqual(G.guardState().fails, 0, '通过后没清零失败计数');
});

test('10 分钟内错 5 次锁设备 10 分钟', () => {
  const G = loadGuard();
  const input = { value: 'ZZZZ' };
  G.setGuard({ code: 'AB34', at: Date.now() - 5000, input, canvas: {} });
  for (let i = 0; i < 5; i++) G.checkChallenge();
  const left = G.guardLockLeft();
  assert.ok(left > 9 * 60 * 1000 && left <= 10 * 60 * 1000, '锁定时间不对：' + left);
  /* 锁住之后，就算填对也不给过。 */
  input.value = 'AB34';
  const r = G.checkChallenge();
  assert.strictEqual(r.ok, false, '锁定期间被放行了');
  assert.ok(/被锁/.test(r.msg), '锁定提示不对：' + r.msg);
});

test('生成后 0.7 秒内填完不算人，也不记失败', () => {
  const G = loadGuard();
  const input = { value: 'AB34' };
  G.setGuard({ code: 'AB34', at: Date.now(), input, canvas: {} });
  const r = G.checkChallenge();
  assert.strictEqual(r.ok, false, '机器速度被放行了');
  assert.strictEqual(G.guardState().fails || 0, 0, '手快不该计入失败');
});

test('提交冷却 60 秒', () => {
  const G = loadGuard();
  assert.strictEqual(G.guardPostLeft(), 0);
  G.guardMarkPost();
  const left = G.guardPostLeft();
  assert.ok(left > 55 * 1000 && left <= 60 * 1000, '冷却时间不对：' + left);
});

test('一次性邮箱域名被拒，正常邮箱放行', () => {
  const G = loadGuard();
  ['a@mailinator.com', 'a@guerrillamail.com', 'a@sub.yopmail.com', 'a@10minutemail.net'].forEach((m) => {
    assert.strictEqual(G.disposableMail(m), true, '漏了：' + m);
  });
  ['tim@qq.com', 'a@gmail.com', 'a@outlook.com'].forEach((m) => {
    assert.strictEqual(G.disposableMail(m), false, '误伤：' + m);
  });
});

test('自动化浏览器直接识别出来', () => {
  assert.strictEqual(loadGuard().automationTrap(), '', '正常浏览器被误判成脚本');
  assert.strictEqual(loadGuard({ webdriver: true }).automationTrap(), 'automated', 'webdriver 没拦住');
  assert.strictEqual(loadGuard({ userAgent: 'Mozilla/5.0 HeadlessChrome/146' }).automationTrap(), 'automated', '无头浏览器没拦住');
  assert.strictEqual(loadGuard({ userAgent: 'Mozilla/5.0 Chateau/146', languages: [] }).automationTrap(), 'automated', '缺 languages 没拦住');
});

test('真人凭证 10 分钟过期，过期后要求重新确认', () => {
  const G = loadGuard();
  assert.strictEqual(G.humanProof(), null, '一开始就有凭证');
  G.humanSave('abc_-123', 'a@b.com');
  const fresh = G.humanProof();
  assert.ok(fresh && fresh.id === 'abc_-123', '刚确认完取不到凭证');
  G.writeHuman({ id: 'abc_-123', at: Date.now() - 11 * 60 * 1000, mail: 'a@b.com' });
  assert.strictEqual(G.humanProof(), null, '过了 10 分钟还认旧凭证');
  G.writeHuman({ id: 'abc_-123', at: Date.now() - 9 * 60 * 1000, mail: 'a@b.com' });
  assert.ok(G.humanProof(), '9 分钟就过期了，太短');
});

test('凭证 id 是 URL 安全串，能塞进 metadata', () => {
  const G = loadGuard();
  const buf = new Uint8Array([251, 255, 191, 0, 1]).buffer;
  const id = G.b64url(buf);
  assert.ok(!/[+/=]/.test(id), 'base64url 里还有 + / =：' + id);
  assert.strictEqual(Buffer.from(id.replace(/-/g, '+').replace(/_/g, '/'), 'base64').length, 5);
});

test('只有可信事件才算真人点击', () => {
  const G = loadGuard();
  assert.strictEqual(G.trustedEvent({ isTrusted: true }), true);
  assert.strictEqual(G.trustedEvent({ isTrusted: false }), false, '脚本派发的事件没拦住');
  assert.strictEqual(G.trustedEvent({}), false, '没有 isTrusted 的伪事件被放行');
  assert.strictEqual(G.trustedEvent(null), false);
});
