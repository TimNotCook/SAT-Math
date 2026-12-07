/* 英文模式弱网首帧不能落回中文占位。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const win = {};
new Function('window', fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'))(win);
const t = win.__i18nT;
const CJK = (s) => /[\u4e00-\u9fff]/.test(s);

test('记录页和讲义页的加载占位在英文界面不留中文', () => {
  for (const zh of ['正在读取记录…', '正在载入讲义题目…']) {
    assert.ok(!CJK(t(zh)), zh + ' → ' + t(zh));
  }
});

test('记录页启动失败提示有英文分支', () => {
  const html = fs.readFileSync(path.join(root, 'history.html'), 'utf8');
  assert.match(html, /Test history could not load/, '记录页 12 秒兜底没有英文');
  assert.match(html, /force-refresh \(Mac: Cmd\+Shift\+R\)/, '记录页英文兜底缺少可执行操作');
});
