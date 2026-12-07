/* 压缩产物的 CSS 合法性守门（2026-12-08 csso 回归）

   实测：csso 的 restructure 会把 `margin: var(--sp2) 0 var(--sp1)` 压成
   `var(--sp2)0`，把 `calc(var(--sp3) * -1 + 2px)` 压成 `calc(var(--sp3)*-1 + 2px)`。
   Chrome 恰好容忍，Safari 不保证；一条声明被判非法就整条丢弃，间距会静默消失
   （wrong.html 图片导入面板因此丢了 4 条 margin/padding，按钮被挤到输入框下一行）。

   本文件只测 tools/lib/css_fix.mjs 的行为；构建期还有一道 check_css_var_glue
   闸门，发现粘形态会让发布直接失败。 */
const test = require('node:test');
const assert = require('node:assert');

test('css_fix：var() 粘连与 calc 乘号补空格，不误伤 !important', async () => {
  const { repairCssVars, findCssVarGlue } = await import('../tools/lib/css_fix.mjs');
  assert.strictEqual(repairCssVars('.a{margin:var(--sp2)0 var(--sp1)}'), '.a{margin:var(--sp2) 0 var(--sp1)}');
  assert.strictEqual(
    repairCssVars('.a{margin:calc(var(--sp3)*-1 + 2px)0 var(--sp2)}'),
    '.a{margin:calc(var(--sp3) * -1 + 2px) 0 var(--sp2)}'
  );
  assert.strictEqual(repairCssVars('.a{color:var(--x)!important}'), '.a{color:var(--x)!important}');
  assert.strictEqual(repairCssVars('.a{margin:0 auto}'), '.a{margin:0 auto}');
  assert.strictEqual(repairCssVars('.a{gap:var(--a)var(--b)}'), '.a{gap:var(--a) var(--b)}');
  assert.strictEqual(findCssVarGlue('.a{margin:var(--sp2) 0}'), null);
  assert.strictEqual(findCssVarGlue('.a{margin:var(--sp2)0}'), 'var(...)0');
  assert.strictEqual(findCssVarGlue('.a{margin:calc(var(--sp2) * -1)}'), null);
});
