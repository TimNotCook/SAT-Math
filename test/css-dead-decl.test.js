/* 发布期 CSS 死声明剔除：只删「后面同选择器、同属性、条件范围完全覆盖」的声明。
   这里锁住边界，防止优化器越界删掉真正生效的样式：
   1) 只有窄屏覆盖的声明不能删（宽屏仍需要它）；
   2) 被更宽媒体查询完全覆盖的声明可以删；
   3) 非宽度条件（hover 等）无法证明覆盖，一律不碰；
   4) !important 只有在「更晚的同选择器同属性声明也是 !important」时才可删——
      后一条 !important 同样压得住内联样式；若后一条只是普通声明，删掉前一条
      会让内联样式翻上来，必须保留。 */
const test = require('node:test');
const assert = require('node:assert');

let hasCssTree = true;
try { require.resolve('css-tree'); } catch { hasCssTree = false; }

test('CSS 死声明剔除只删可证明被完全覆盖的声明', { skip: !hasCssTree && 'css-tree 未安装，跳过构建期模块测试' }, async () => {
  const { pruneDeadCss } = await import('../tools/css_dead_decl.mjs');
  const css = [
    /* 1) 窄屏覆盖：red 在 640 以上仍生效 */
    '.a{color:red}',
    '@media(max-width:640px){.a{color:blue}}',
    '@media(max-width:760px){.a{color:green}}',
    /* 2) 非宽度条件：无法证明 */
    '@media(hover:none){.a{color:orange}}',
    /* 3) 根区间不可能被 max-width 覆盖 */
    '.b{color:black!important}',
    '@media(max-width:760px){.b{color:white!important}}',
    /* 4) 前一条 !important 被更晚的 !important 完全覆盖 → 可删 */
    '@media(max-width:700px){.c{color:black!important}}',
    '@media(max-width:900px){.c{color:white!important}}',
    /* 5) 前一条 !important 只被普通声明覆盖 → 不能删 */
    '@media(max-width:500px){.e{color:black!important}}',
    '@media(max-width:760px){.e{color:white}}',
    /* 6) 普通声明被更晚的 !important 完全覆盖 → 可删 */
    '@media(max-width:640px){.d{color:gray}}',
    '@media(max-width:900px){.d{color:silver!important}}',
  ].join('');
  const out = pruneDeadCss(css);
  assert.match(out, /color:red/, '宽屏仍生效的声明不能被删');
  assert.doesNotMatch(out, /color:blue/, '被更宽条件完全覆盖的声明应被删');
  assert.match(out, /color:green/, '覆盖它的声明必须保留');
  assert.match(out, /color:orange/, '无法证明覆盖条件的声明不能删');
  assert.match(out, /color:black!important/, '!important 声明的根区间不可能被 max-width 覆盖，必须保留');
  assert.match(out, /color:white!important/, '覆盖它的声明必须保留');
  assert.match(out, /\.c\{color:white!important\}/, '覆盖它的 !important 必须保留');
  assert.doesNotMatch(out, /\.c\{color:black!important\}/, '被更晚 !important 完全覆盖的 !important 可以删');
  assert.match(out, /\.e\{color:black!important\}/, '被普通声明覆盖的 !important 不能删（普通声明压不住内联样式）');
  assert.doesNotMatch(out, /color:gray/, '被更晚 !important 完全覆盖的普通声明可以删');
  assert.match(out, /color:silver!important/, '覆盖它的 !important 必须保留');
});
