/* 发布期 CSS 死声明剔除：只删「后面同选择器、同属性、条件范围完全覆盖」的
   普通声明。这里锁住三条边界，防止优化器越界删掉真正生效的样式：
   1) 只有窄屏覆盖的声明不能删（宽屏仍需要它）；
   2) 被更宽媒体查询完全覆盖的声明可以删；
   3) !important 与非宽度条件一律不碰。 */
const test = require('node:test');
const assert = require('node:assert');

test('CSS 死声明剔除只删可证明被完全覆盖的普通声明', async (t) => {
  // 主线 push 的 test job 不装构建期依赖，css-tree 可能不存在；
  // 这不是功能失败，构建 job 会安装依赖并运行真实构建。
  // 这里显式读模块导出的 hasCsstree，不能靠 import 抛错：
  // tools/css_dead_decl.mjs 在缺依赖时是返回原串的空操作，不会抛。
  const { pruneDeadCss, hasCsstree } = await import('../tools/css_dead_decl.mjs');
  if (!hasCsstree) {
    t.skip('css-tree 未安装，跳过构建期模块测试');
    return;
  }
  const css = [
    '.a{color:red}',
    '@media(max-width:640px){.a{color:blue}}',
    '@media(max-width:760px){.a{color:green}}',
    '@media(hover:none){.a{color:orange}}',
    '.b{color:black!important}',
    '@media(max-width:760px){.b{color:white!important}}',
  ].join('');
  const out = pruneDeadCss(css);
  assert.match(out, /color:red/, '宽屏仍生效的声明不能被删');
  assert.doesNotMatch(out, /color:blue/, '被更宽条件完全覆盖的声明应被删');
  assert.match(out, /color:green/, '覆盖它的声明必须保留');
  assert.match(out, /color:orange/, '无法证明覆盖条件的声明不能删');
  assert.match(out, /color:black!important/, '!important 声明不能碰');
  assert.match(out, /color:white!important/, '!important 声明不能碰');
});
