/* tools/lib/css_fix.mjs — 压缩后 CSS 的 var() 还原
 *
 * 背景（2026-12-08 实测）：csso 的 restructure 会把
 *   margin: var(--sp2) 0 var(--sp1)   →   margin:var(--sp2)0 var(--sp1)
 *   calc(var(--sp3) * -1 + 2px)       →   calc(var(--sp3)*-1 + 2px)
 * Chrome 恰好容忍前一种，Safari 与部分解析器不保证；任何一条声明被判定非法，
 * 整条声明会被丢掉（wrong.html 的图片导入面板因此丢了 4 条 margin/padding，
 * 输入框旁边的按钮被挤到下一行，整块面板像散落的控件）。
 *
 * 修正只做「补空格」，语义完全不变：
 *   1) var(...) 后紧跟非空白、非 , ; ) } 且不是 !important 的字符 → 补一个空格
 *   2) calc() 内的 `)*-1`（乘法紧跟右括号/数字）→ `) * -1`
 * 注意：替换必须用函数形式。字符串里写 "$0" 会被当成字面量插进 CSS（踩过一次）。
 */

export function repairCssVars(css) {
  let s = String(css || '');
  s = s.replace(/var\((--[^()]+)\)(?![ \t\n\r\f,;)}!]|$)/g, (m) => m + ' ');
  /* calc(...) 里可能嵌 var(...)，用允许一层内嵌括号的匹配，否则整段都改不到 */
  const CALC = /calc\(((?:[^()]|\([^()]*\))*)\)/g;
  s = s.replace(CALC, (all, inner) => {
    const fixed = inner.replace(/\*-(?=[0-9.])/g, '* -');
    return fixed === inner ? all : 'calc(' + fixed + ')';
  });
  /* calc(...) 后面紧跟数字/标识符（`calc(...)0`）也要分开 */
  s = s.replace(/calc\(((?:[^()]|\([^()]*\))*)\)(?=[0-9a-zA-Z.#])/g, (m) => m + ' ');
  if (/\$0|\$&/.test(s)) throw new Error('CSS 修复产生字面量 $0/$&，替换必须用函数形式');
  return s;
}

/* 压缩产物里不允许再出现 var() 紧贴非空字符（!important 例外）。返回命中文本或 null。 */
export function findCssVarGlue(css) {
  const hit = String(css || '').match(/var\(--[^()]*\)([^ \t\n\r\f,;)}!])/);
  return hit ? 'var(...)' + hit[1] : null;
}

export function assertCssVars(css, where) {
  const hit = findCssVarGlue(css);
  if (hit) throw new Error('CSS var() 被压缩坏：' + where + ' → ' + hit);
}
