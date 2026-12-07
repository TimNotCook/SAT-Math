'use strict';
/* 辅助页也要能被追责：离线、重置、找回都不该成为没有隐私说明/条款的孤岛。
   同时锁住找回页把异常文本写进 innerHTML 前必须转义。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
for (const page of ['offline.html', 'reset.html', 'recover.html']) {
  test(`${page} 提供站点信息与免责声明入口`, () => {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    for (const href of ['about.html', 'privacy.html', 'terms.html', 'licenses.html']) {
      assert.match(html, new RegExp(`href="${href}"`), `${page} 缺少 ${href}`);
    }
    assert.match(html, /class="aux-legal"/, `${page} 缺少统一页脚`);
    assert.match(html, /data-en-aria="Site information"/, `${page} 页脚没有英文可访问名`);
    assert.match(html, /College Board/, `${page} 缺少 College Board 免责声明`);
  });
}

test('找回页把异常文本转义后再写 innerHTML', () => {
  const html = fs.readFileSync(path.join(root, 'recover.html'), 'utf8');
  assert.match(html, /读取本机存储失败：','Could not read this device’s storage: '\)\+esc\(e\)/);
  assert.match(html, /读取 IndexedDB 失败：','Could not read IndexedDB: '\)\+esc\(e\)/);
  assert.match(html, /esc\(r\.msg\)/);
  assert.ok(!/\+e\+'<\/span>'/.test(html), '未转义的异常文本又回到了 innerHTML');
});
