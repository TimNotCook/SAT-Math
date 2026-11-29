/* test/code-relay-guard.test.js — 拦「页面一加载就抛 ReferenceError」这类半成品提交
 *
 * 背景：一次 fix(auth) 把「验证码中继健康探测」加进 supa-cloud.js，
 * 但只加了 relayBase() 的调用，从没定义过这个函数，probeCodeRelay() 又在脚本末尾
 * 无条件执行 —— 凡是加载 supa-cloud.js 的页面（模考/记录/错题/讲义）一打开就抛
 *   ReferenceError: relayBase is not defined
 * 且 codeRelayOk 永远是 false，验证码入口被永久关掉（中继正常也不显示）。
 * 修法是让探测打浏览器真能到达的函数网关 /functions/v1/otp，不再依赖已删的中继地址。
 * 本测试锁住这个形态，防止哪天又冒出一个未定义符号。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(ROOT, 'supa-cloud.js'), 'utf8');

/* 去注释：允许注释里交代历史（「不能再找 relayBase」），但不许代码里再调 */
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter((l) => !l.trim().startsWith('//'))
  .join('\n');

test('supa-cloud.js 不再调用未定义的 relayBase()', () => {
  assert.doesNotMatch(code, /relayBase\s*\(/, '代码里还在调 relayBase()，但全仓库没有这个函数定义，会直接抛 ReferenceError');
});

test('验证码探测走浏览器可达的函数网关且带兜底', () => {
  const start = code.indexOf('function probeCodeRelay');
  assert.ok(start > 0, 'probeCodeRelay 不见了');
  const body = code.slice(start, start + 700);
  assert.match(body, /BASE\s*\+\s*'\/functions\/v1\/otp'/, "探测应打函数网关 /functions/v1/otp（前端拿不到中继地址）");
  assert.match(body, /\.catch\(/, 'fetch 链必须有 catch，否则断网时又是一个未处理异常');
  assert.match(body, /status\s*!==\s*403/, '要把网关拒绝（403）/服务端错误判为不可用');
});

test('验证码入口保持 fail-closed（探测失败就不显示入口）', () => {
  const start = code.indexOf('function codeReady');
  assert.ok(start > 0, 'codeReady 不见了');
  const body = code.slice(start, start + 300);
  assert.match(body, /codeRelayOk/, 'codeReady 不再检查探测结果，可能把点不通的入口摆出来');
});
