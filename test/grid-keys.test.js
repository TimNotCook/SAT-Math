/* 手机填空补键（grid-keys.js）回归：
   数字键盘没有负号和斜杠，SAT 填空却常要填 -3/4。这里锁住两个纯文本操作
   与「练习 / 模考 / 讲义三处都挂了键」，避免以后改渲染时又只剩数字键盘。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'grid-keys.js'), 'utf8');
const sandbox = { window: {}, module: { exports: {} }, console };
vm.runInNewContext(SRC, sandbox);
const K = sandbox.module.exports;

test('正负号：有负号去掉，没负号加在最前', () => {
  assert.equal(K.signText('3/4'), '-3/4');
  assert.equal(K.signText('-3/4'), '3/4');
  assert.equal(K.signText('0.5'), '-0.5');
  assert.equal(K.signText('-0.5'), '0.5');
  assert.equal(K.signText('123456'), '123456', '6 格正值不能再加负号，否则会变成非法 7 格');
});

test('分数线：插在光标处，不重复、不超格', () => {
  assert.equal(K.slashText('34', 1), '3/4');
  assert.equal(K.slashText('3', 1), '3/');
  assert.equal(K.slashText('3/4', 2), '3/4', '已有斜杠不再插第二个');
  assert.equal(K.slashText('12345', 4), '12345', '5 格数字已满，再插斜杠就超格');
  assert.equal(K.slashText('-1234', 3), '-12/34', '负号另占一格，4 位数字中间插仍合法');
  assert.equal(K.slashText('1234', 2), '12/34', '4 位数字插斜杠正好 5 格');
  assert.equal(K.slashText('12345', 5), '12345', '末尾插会没空间给分母');
});

test('分数线在开头不插：/12 不是 SAT 的写法', () => {
  assert.equal(K.slashText('12', 0), '12');
});

test('三个需要填空的页面都加载了 grid-keys.js 并在渲染时挂键', () => {
  for (const page of ['drill.html', 'exam.html', 'jiangyi.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /src="grid-keys\.js\?v=[0-9a-zA-Z]+"/, `${page} 没加载 grid-keys.js`);
  }
  for (const [file, count] of [['drill.js', 2], ['exam.js', 2], ['jiangyi-page.js', 2]]) {
    const js = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const hits = (js.match(/TDGridKeys(?:\)|\.attach)/g) || []).length;
    assert.ok(hits >= count, `${file} 只在 ${hits} 处挂键（单空/双空至少 ${count} 处）`);
  }
});

test('离线清单与 Service Worker 都包含补键脚本', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'offline-manifest.json'), 'utf8'));
  assert.ok(manifest.includes('grid-keys.js'), 'offline-manifest.json 漏了 grid-keys.js');
  assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'grid-keys\.js'/);
});
