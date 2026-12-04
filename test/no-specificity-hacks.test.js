/* 特规则作弊守门：CSS 里不允许用重复 id（#foo#foo）、重复类来「插队」。
   2026-12-04 之前 styles.css 里就有 `#stage-intro#stage-intro .mock-entry` 与
   `#toast#toast` 两条：前者把模考开场页顶到 1440 宽，后者靠叠 id 压提示条位置。
   这类写法不会报错、看着也能跑，但会把「谁赢」变成黑箱——之后每加一条样式都得
   先猜有没有人叠了 id。要赢就改选择器结构，不许靠重复自身提权。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('styles.css 不出现重复 id / 重复类提权（#x#x、.x.x 连写）', () => {
  const css = read('styles.css');
  const dupId = css.match(/#[\w-]+(?:#[\w-]+)+/g) || [];
  assert.deepStrictEqual(dupId, [], '出现重复 id 选择器：' + dupId.join(', '));
  const dupCls = css.match(/\.[\w-]+(?:\.[\w-]+)+/g) || [];
  // .a.b 是正常组合选择器，只拦「同一个名字连写两遍」的情况
  const sameRepeat = dupCls.filter(s => {
    const parts = s.split('.').filter(Boolean);
    return new Set(parts).size !== parts.length;
  });
  assert.deepStrictEqual(sameRepeat, [], '出现重复类连写：' + sameRepeat.join(', '));
});

test('一个页面只允许一条站点导航：不存在 site-rail，也不存在页内再写一份 appbar', () => {
  ['drill.html', 'jiangyi.html', 'exam.html', 'wrong.html', 'history.html'].forEach(f => {
    const s = read(f);
    assert.ok(!s.includes('site-rail'), f + ' 仍有 site-rail');
    assert.ok(!s.includes('<header class="appbar">'), f + ' 页内仍手写 appbar');
    assert.ok((s.match(/id="appnav"/g) || []).length === 1, f + ' #appnav 容器不是恰好一个');
  });
});
