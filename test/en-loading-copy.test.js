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

test('启动兜底也有英文分支', () => {
  const drill = fs.readFileSync(path.join(root, 'drill.html'), 'utf8');
  for (const s of ['L(\'重新加载\', \'Reload\')', 'L(\'清缓存重试\', \'Clear cache & retry\')',
                   'Part of this page failed to load.', 'This page failed to start.', 'Slow connection — the question bank is still loading…',
                   'z-index:calc(var(--z-boot,100) + 1)', 'min-height:44px', "sk.style.setProperty('display', 'none', 'important')"]) {
    assert.ok(drill.includes(s), '做题页启动兜底缺英文：' + s);
  }
  const wrong = fs.readFileSync(path.join(root, 'wrong.html'), 'utf8');
  assert.match(wrong, /The import script did not load/, '错题页导入脚本失败缺英文');
});

test('记录页启动失败提示有英文分支', () => {
  const html = fs.readFileSync(path.join(root, 'history.html'), 'utf8');
  assert.match(html, /Test &amp; quiz history could not load/, '记录页 12 秒兜底没有英文');
  assert.match(html, /force-refresh \(Mac: Cmd\+Shift\+R\)/, '记录页英文兜底缺少可执行操作');
  /* 英文占位被翻译后，12 秒兜底也必须能认出它，不能只匹配中文。 */
  assert.match(html, /Loadingrecords/, '记录页英文兜底不认识翻译后的 Loading 占位');
});
