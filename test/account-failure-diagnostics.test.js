/* 账号模块“黑盒”回归：设置面板曾只显示一句 "Sign-in is temporarily unavailable"，
 * 既不说为什么，也不给任何自救动作，用户只能关掉面板放弃账号功能。
 * 本文件锁住三件事：① 脚本加载失败必须留下可查的失败记录并广播；
 *              ② 面板必须按成因给出不同的错误码（脚本没下来 / 通道没起 / 离线）；
 *              ③ 非离线场景必须给“重新加载”入口，且真的会重新插入脚本。 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('脚本加载失败不再只打 console：登记失败表并广播事件', () => {
  const bs = read('big-store.js');
  const errBlock = bs.slice(bs.indexOf('s.onerror = function () {'), bs.indexOf('(document.head || document.documentElement).appendChild(s);'));
  assert.ok(errBlock.includes('__TD_LOAD_FAIL'), '失败没有登记到 __TD_LOAD_FAIL，面板无从判断原因');
  assert.ok(errBlock.includes('td:script-failed'), '失败没有广播事件，面板只能盲等轮询');
  assert.ok(/at:\s*Date\.now\(\)/.test(errBlock), '失败记录缺时间戳，报障时无法定位是哪一次');
});

test('提供单脚本重载入口，且带时间戳绕开旧缓存', () => {
  const bs = read('big-store.js');
  assert.ok(bs.includes('function reloadScript'), '缺少 reloadScript');
  assert.ok(bs.includes('global.tdReloadScript'), '重载函数没暴露给面板');
  assert.ok(bs.includes("'?r=' + Date.now()"), '重载没带时间戳，会再次命中同一个失败缓存');
});

test('面板按三种成因给三个错误码，不再一句“暂时不可用”了事', () => {
  const acc = read('cloud-account.js');
  assert.ok(acc.includes("code: 'E-ACCT-01'"), '缺“脚本没下载”码');
  assert.ok(acc.includes("code: 'E-ACCT-02'"), '缺“通道没就绪”码');
  assert.ok(acc.includes("code: 'E-ACCT-03'"), '缺“离线”码');
  assert.ok(acc.includes('function acctFailure'), '缺成因判定函数');
  assert.ok(acc.includes("'错误码：'"), '面板没有把错误码印出来，用户无法报障');
});

test('非离线失败给可点的重载按钮，且按钮真的调重载', () => {
  const acc = read('cloud-account.js');
  assert.ok(acc.includes("'重新加载账号模块'"), '缺重载按钮文案');
  assert.ok(acc.includes('retryAccountModule'), '按钮没有绑定重载逻辑');
  assert.ok(/loader\(n\)/.test(acc), '重载没有逐个重新插入链路脚本');
  assert.ok(acc.includes("window.addEventListener('td:script-failed'"), '面板没监听失败事件，仍要等满 60 秒');
});

/* 真实逻辑验证：直接跑 cloud-account.js 的成因判定，三种输入必须给三个不同的码。 */
const vm = require('node:vm');

function bootAcc({ failReg, online }) {
  const sandbox = {
    console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    location: { pathname: '/', href: '', reload() {} },
    document: {
      readyState: 'loading',
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, querySelector: () => null, setAttribute() {} }),
      body: { style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
      documentElement: { style: {}, classList: { add() {}, remove() {} }, setAttribute() {} },
    },
    window: {}, navigator: { language: 'zh', onLine: online }, setTimeout: () => 1, clearTimeout() {},
    setInterval: () => 1, clearInterval: () => {},
    addEventListener() {}, URLSearchParams, JSON, Promise, Date,
  };
  sandbox.window = sandbox;
  sandbox.__TD_LOAD_FAIL = failReg || {};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8'), sandbox);
  return sandbox.window.TD_CLOUD_MERGE;
}

test('成因判定：脚本缺失 → E-ACCT-01 并点名脚本', () => {
  const M = bootAcc({ online: true, failReg: { 'supa-cloud.js': { src: 'supa-cloud.js', at: 1 } } });
  const r = M.acctFailure();
  assert.strictEqual(r.code, 'E-ACCT-01');
  assert.ok(r.script.includes('supa-cloud.js'), '没有点名是哪个脚本没下来');
});

test('成因判定：离线 → E-ACCT-03，且不谎报脚本缺失', () => {
  const M = bootAcc({ online: false, failReg: {} });
  assert.strictEqual(M.acctFailure().code, 'E-ACCT-03');
});

test('成因判定：脚本都在但通道没起 → E-ACCT-02', () => {
  const M = bootAcc({ online: true, failReg: {} });
  assert.strictEqual(M.acctFailure().code, 'E-ACCT-02');
});
