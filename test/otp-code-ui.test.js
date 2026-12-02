'use strict';
/* 邮箱验证码通道：码不再依赖 Supabase 默认邮件模板（免费版禁止改模板，
 * 正文里没有 {{ .Token }}），改由站长发信中继投递官方 email_otp。
 * 「开关式」保留：cloud-config.js 的 supabase.otpCode 为真才露入口；
 * 中继读不到时 sendEmailCode 会明确报错，不做点了收不到码的假按钮。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CONFIG = fs.readFileSync(path.join(ROOT, 'cloud-config.js'), 'utf8');
const SUPABASE = fs.readFileSync(path.join(ROOT, 'supa-cloud.js'), 'utf8');
const ACCOUNT = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');

test('验证码中继未接时开关关闭，不露点了收不到的入口', () => {
  assert.match(CONFIG, /otpCode\s*:\s*false/, '中继 503 期间仍开着验证码入口');
  assert.match(CONFIG, /中继/, '配置要写明码由中继投递');
  assert.match(CONFIG, /503/, '开关旁边要写明为什么关，恢复后怎么打开');
});

test('supa-cloud 暴露 codeReady / sendEmailCode，且 codeReady 依赖开关', () => {
  assert.match(SUPABASE, /function\s+codeReady\s*\(/, '缺 codeReady');
  assert.match(SUPABASE, /var\s+c\s*=\s*window\.TD_CLOUD_CONFIG\s*&&\s*window\.TD_CLOUD_CONFIG\.supabase/, '要从配置读开关');
  assert.match(SUPABASE, /c\s*&&\s*c\.otpCode\s*===\s*true/, '只有 otpCode === true 才算就绪');
  assert.match(SUPABASE, /sendEmailCode\s*:\s*sendEmailCode/, '要导出 sendEmailCode');
  assert.match(SUPABASE, /codeReady\s*:\s*codeReady/, '要导出 codeReady');
});

test('发码走 Supabase 函数网关，不直连隧道域名', () => {
  const fn = SUPABASE.slice(SUPABASE.indexOf('async function sendEmailCode'), SUPABASE.indexOf('async function verifyOtp'));
  assert.match(fn, /BASE\s*\+\s*'\/functions\/v1\/otp'/, '发码端点要在 supabase.co 自己的域名上');
  assert.doesNotMatch(fn, /trycloudflare/, '不许把隧道域名写进前端');
  assert.match(fn, /body\.ok\s*!==\s*true/, '网关回 ok 才算发出去');
});

test('验证码校验只认 6 位数字', () => {
  const fn = SUPABASE.slice(SUPABASE.indexOf('async function verifyOtp'), SUPABASE.indexOf('跨标签页同步'));
  assert.match(fn, /\/\^\\d\{6\}\$\/\.test\(token\)/, '必须校验 6 位数字');
});

test('面板只在 codeReady 为真时给出验证码入口', () => {
  assert.match(ACCOUNT, /if\s*\(\s*SB\s*&&\s*SB\.codeReady\s*&&\s*SB\.codeReady\(\)\s*\)/, '入口要被 codeReady 包住');
  assert.match(ACCOUNT, /改用邮箱验证码登录/, '入口文案');
  assert.match(ACCOUNT, /loginMode\s*===\s*'code'/, '要有 code 模式的渲染分支');
});

test('面板发码前二次确认通道可用，不会假装发送', () => {
  const fn = ACCOUNT.slice(ACCOUNT.indexOf('async function doSendCode'), ACCOUNT.indexOf('async function doVerifyCode'));
  assert.match(fn, /SB\.codeReady/, '发码前必须检查 codeReady');
  assert.match(fn, /sendEmailCode/, '调用 sendEmailCode');
  assert.match(fn, /6 位数字/, '提示要说明收 6 位数字');
});

test('验证码登录把校验交给 verifyOtp', () => {
  const fn = ACCOUNT.slice(ACCOUNT.indexOf('async function doVerifyCode'), ACCOUNT.indexOf('async function saveNickname'));
  assert.match(fn, /code\.length\s*!==\s*6/, '长度校验');
  assert.match(fn, /SB\.verifyOtp/, '调用 verifyOtp');
  assert.match(fn, /登录成功/, '成功后给反馈');
});

test('验证码输入框是 6 位、数字键盘、一次性验证码语义', () => {
  assert.match(ACCOUNT, /inputMode\s*=\s*'numeric'/, '数字键盘');
  assert.match(ACCOUNT, /maxLength\s*=\s*6/, '最多 6 位');
  assert.match(ACCOUNT, /one-time-code/, '自动填充语义');
});

test('验证码只认发送时的邮箱，改了邮箱明确提示重发', () => {
  const send = ACCOUNT.slice(ACCOUNT.indexOf('async function doSendCode'), ACCOUNT.indexOf('async function doVerifyCode'));
  assert.match(send, /await SB\.sendEmailCode\(email\);[\s\S]*?otpEmail = email;/,
    'otpEmail 必须在发送成功后记录，失败不能覆盖上一个有效地址');
  const verify = ACCOUNT.slice(ACCOUNT.indexOf('async function doVerifyCode'), ACCOUNT.indexOf('async function saveNickname'));
  assert.match(verify, /email !== otpEmail/, '改了邮箱没有拦住');
  assert.match(verify, /重新获取/, '改了邮箱要提示重新获取');
  assert.match(verify, /verifyOtp\(otpEmail \|\| email/, '校验必须用发码时的邮箱');
});

test('退出登录先给「正在退出」反馈，别让按钮变灰后界面还写着已登录', () => {
  const CA = require('fs').readFileSync(require('path').join(__dirname, '..', 'cloud-account.js'), 'utf8');
  const fn = CA.slice(CA.indexOf('async function doSignOut'), CA.indexOf('async function doSignOut') + 400);
  assert.match(fn, /正在退出登录/, 'doSignOut 开头就要写进行中文案');
  const I18N = require('fs').readFileSync(require('path').join(__dirname, '..', 'i18n.js'), 'utf8');
  assert.match(I18N, /'正在退出登录…': 'Signing out…'/, '英文界面要有对应词条');
});
