'use strict';
/* test/csp-order.test.js — CSP 必须比任何脚本先出现
 *
 * 事故背景：CSP 用 <meta> 投递时只约束它之后的文档内容。之前 14 页的
 * 内联主题启动脚本都排在 CSP 前面，等于给脚本开了一个策略生效前的窗口；
 * 发布构建就算把 script-src 收成 sha256 白名单，也管不到这些前置脚本。
 * 规则：charset 之后、任何 script/style 之前必须先出现 CSP。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

for (const page of pages) {
  test(`${page}：CSP 在脚本之前`, () => {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const csp = html.indexOf('Content-Security-Policy');
    const script = html.search(/<script\b/i);
    assert.ok(csp >= 0, `${page} 缺 CSP`);
    assert.ok(script < 0 || csp < script, `${page} 的 CSP 排在内联脚本之后，策略管不到它`);
  });
}
