/* 忘记密码的 UI 接线守卫：面板入口、回站自动打开、焦点被困在面板里、
   读屏播报、主按钮样式。这些是 DOM 结构与事件绑定形状，Node 里没有真 DOM 可跑，
   所以留成静态守卫；发请求那一半的行为断言见 recovery-flow.test.js。 */
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const cloud = fs.readFileSync(path.join(ROOT, 'supa-cloud.js'), 'utf8');
const acct = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');

test('面板上有「忘记密码」入口与重置面板，回站自动打开且每个标签页只开一次', () => {
  assert.ok(/'忘记密码？'/.test(acct), '缺「忘记密码？」入口');
  assert.ok(/'发送重置链接'/.test(acct), '缺发送按钮');
  assert.ok(/loginMode === 'reset'/.test(acct), '缺 reset 面板');
  assert.ok(/doSendReset/.test(acct), '没接 doSendReset');
  assert.ok(/function resetBtnLabel/.test(acct), '缺 resetBtnLabel');
  assert.ok(/startOtpCooldown/.test(acct.slice(acct.indexOf('async function doSendReset')).slice(0, 700)),
    '发成功后没进 60 秒冷却');
  assert.ok(/clearRecovery/.test(acct.slice(acct.indexOf('async function doSetPassword')).slice(0, 700)),
    '设密码后没清标记');
  assert.ok(/tdsat_recovery_opened/.test(cloud.slice(cloud.indexOf('function clearRecovery')).slice(0, 200)),
    'clearRecovery 没清 sessionStorage 守卫');

  assert.ok(/function openRecoveryOnce/.test(acct), '缺 openRecoveryOnce');
  assert.equal(acct.split('function openRecoveryOnce').length, 2, 'openRecoveryOnce 被重复定义');
  const seg = acct.slice(acct.indexOf('function openRecoveryOnce')).slice(0, 400);
  assert.ok(/recoveryPending/.test(seg), 'openRecoveryOnce 里没检查 recovery 标记');
  assert.ok(/tdsat_recovery_opened/.test(seg), '没有「每个标签页只开一次」的存储守卫');
  assert.ok(/openRecoveryOnce\(\);/.test(acct.slice(acct.indexOf('function boot'))), 'boot 里没调 openRecoveryOnce');
  assert.ok(/openRecoveryOnce\(\);/.test(acct.slice(acct.indexOf('function onState'),
    acct.indexOf('function onState') + 900)), 'onState 里没调 openRecoveryOnce');

  assert.ok(/addEventListener\('hashchange'/.test(cloud), '同标签页改 hash 不重载时没人消费 token');
  assert.ok(/hashPending/.test(cloud), 'hashchange 接住的会话会被 boot 的 loadSession 覆盖回未登录');
});

test('面板焦点管理：打开送进面板、Esc 关闭还给入口、Tab 首尾回绕', () => {
  assert.ok(/function closePanel/.test(acct), '缺 closePanel');
  assert.ok(/e\.key === 'Escape'/.test(acct), '没有 Esc 监听');
  assert.ok(/if \(ui\.btn && ui\.btn\.focus\) ui\.btn\.focus\(\)/.test(acct), '关掉没把焦点还给入口按钮');

  assert.ok(/function openPanel\(tab\)/.test(acct), '缺统一打开入口 openPanel');
  const seg = acct.slice(acct.indexOf('function openPanel'), acct.indexOf('function panelFocusables'));
  assert.ok(/\.td-acct-x/.test(seg) && /\.focus\(\)/.test(seg), '打开后没聚焦面板内元素');
  assert.ok(acct.indexOf('btn.onclick = function () { openPanel(); }') >= 0, '入口按钮没走 openPanel');
  assert.ok(acct.indexOf("openPanel('account')") >= 0, '重置回站自动打开没走 openPanel');
  assert.ok(acct.indexOf("ui.layer.setAttribute('data-open', '1');\n    renderBody();\n  }") < 0,
    '还有绕过 openPanel 的直接置位');

  const tab = acct.slice(acct.indexOf("if (e.key !== 'Tab') return;"), acct.indexOf('document.body.appendChild(layer)'));
  assert.ok(/panelFocusables\(\)/.test(tab), 'Tab 处理没取面板内可聚焦元素');
  assert.ok(/e\.preventDefault\(\); last\.focus\(\)/.test(tab) && /e\.preventDefault\(\); first\.focus\(\)/.test(tab),
    '缺首尾回绕');
});

test('提交失败读屏能播报，登错提示跟着账号类型走', () => {
  assert.ok(/err\.setAttribute\('role', 'alert'\)/.test(acct), '错误提示没有 role=alert');
  assert.ok(/err\.setAttribute\('aria-live', 'assertive'\)/.test(acct), '错误提示没有 assertive');
  assert.ok(/status\.setAttribute\('role', 'status'\)/.test(acct), '状态行没有 role=status');
  const seg = acct.slice(acct.indexOf('function setError'), acct.indexOf('function setBusy'));
  assert.ok(seg.indexOf('ui.error.hidden = false; ui.error.textContent = text') >= 0,
    '先写字后显示，live region 不会播报');

  assert.ok(/function isPhoneAccount/.test(acct), '缺 isPhoneAccount');
  const ferr = acct.slice(acct.indexOf('function friendlyError'), acct.indexOf('function loadProf'));
  assert.ok(ferr.indexOf("isPhoneAccount(account) ? '手机号' : '邮箱'") >= 0,
    'invalid-credential 没有区分手机号/邮箱');
  assert.ok(ferr.indexOf('或密码不对。') >= 0 && ferr.indexOf('还没有账号就点') < 0, '错误提示还在长篇劝注册');
  assert.ok(/friendlyError\(e, email\)/.test(acct), '登录失败没把输入的账号传给 friendlyError');
  assert.ok(!/第一次用这个邮箱请点/.test(acct), '旧的「第一次用这个邮箱」措辞还在');
  assert.ok(!acct.includes('还没有账号？点「注册新账号」就行。'), '按钮下方还有重复的注册提示');
});

test('主按钮跟站内 #btnStart 同一套线框胶囊，暗色下不变白板', () => {
  const seg = acct.slice(acct.indexOf('.td-acct-primary{'), acct.indexOf('.td-acct-linkbtn{'));
  assert.ok(seg.search(/border-radius:999px/) >= 0, '主按钮还不是胶囊');
  assert.ok(seg.search(/border:1px solid #2563eb!important/) >= 0
    && seg.search(/color:#2563eb!important/) >= 0
    && seg.search(/background:var\(--paper,#fff\)/) >= 0,
    '主按钮没跟站内 #btnStart 同一套线框胶囊（白纸底 + 强调蓝描边 + 强调蓝字）');
  assert.ok(acct.search(/html\[data-theme="dark"\] \.td-acct-primary\{background:#15171c!important;border-color:#4d8dff!important;color:#9dc0ff!important\}/) >= 0,
    '暗色没有单独给主按钮上深底 + 浅蓝描边 + 浅蓝字');
});
