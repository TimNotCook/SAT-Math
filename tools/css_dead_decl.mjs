/* 发布期 CSS 死声明剔除。
 *
 * styles.css 是多年页面补丁叠出来的：同一条选择器、同一个属性在更晚的
 * @media 里被完全覆盖的情况很多。它们不影响最终计算样式，却会进入发布包。
 * 这里只在构建期删掉「后面有一条同选择器、同属性、条件范围完全覆盖」的
 * 声明；源文件保持可读，!important 按下面的边界单独处理。
 *
 * 保守边界：
 *   - 只处理纯 max-width / min-width 的 @media，其他条件一律跳过；
 *   - 只认同选择器文本，不推断不同选择器是否命中同一元素；
 *   - 不处理简写属性；!important 只有在更晚的同选择器同属性声明同样是
     !important（能同样压住内联样式）时才敢删；无法证明覆盖就保留。
 * 这样删掉的声明在任何视口、任何主题下都不可能赢，属于可证明的死代码。
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let csstree = null;
try { csstree = require('css-tree'); } catch (e) { /* 构建期缺依赖时跳过 */ }

function mediaInterval(prelude) {
  if (!prelude) return [0, 1e9];
  let s;
  try { s = csstree.generate(prelude).trim(); } catch (e) { return null; }
  if (!s || s.includes(',') || /\bnot\b|\bonly\b|print|hover|pointer|prefers|orientation|resolution|aspect|scripting/i.test(s)) return null;
  let lo = 0, hi = 1e9;
  for (const part of s.split(/\s+and\s+/i)) {
    const m = part.match(/^\(?\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)?$/i);
    if (!m) return null;
    const v = Number(m[2]);
    if (m[1].toLowerCase() === 'min') lo = Math.max(lo, v);
    else hi = Math.min(hi, v);
  }
  return lo <= hi ? [lo, hi] : null;
}

function collectRules(container, condition, interval, records, order) {
  container.children.forEach((node) => {
    if (node.type === 'Rule') {
      const selector = csstree.generate(node.prelude).trim();
      node.block.children.forEach((decl) => {
        if (decl.type !== 'Declaration') return;
        /* 自定义属性大小写敏感，不能像普通属性那样折叠成小写。 */
        const prop = decl.property.startsWith('--') ? decl.property : decl.property.toLowerCase();
        records.push({
          key: selector + '\0' + prop,
          interval,
          decl,
          important: !!decl.important,
          order: order.value++,
        });
      });
      return;
    }
    if (node.type === 'Atrule' && node.name === 'media') {
      const childInterval = mediaInterval(node.prelude);
      if (childInterval) collectRules(node.block, csstree.generate(node.prelude), childInterval, records, order);
    }
  });
}

function rebuild(container, dead) {
  container.children.forEach((node) => {
    if (node.type === 'Rule') {
      const children = [];
      node.block.children.forEach((decl) => {
        if (!dead.has(decl)) children.push(decl);
      });
      node.block.children = new csstree.List().fromArray(children);
      return;
    }
    if (node.type === 'Atrule' && node.name === 'media') rebuild(node.block, dead);
  });
}

/* 这些属性/值经常用「后一条覆盖前一条」做旧浏览器回退，不能按计算样式
   判死：例如 display:-webkit-box; display:flex; 在旧 Safari 上前一条仍生效。
   同理，带 var()/gradient()/vendor 前缀的值也可能是后一条的前置回退。 */
const FALLBACK_PROPS = new Set([
  'display', 'position', 'background', 'background-image', 'background-color',
  'mask', 'mask-image', 'clip-path', 'filter', 'backdrop-filter', 'appearance',
  'user-select', 'text-size-adjust', 'font-smoothing', 'overflow', 'overflow-x', 'overflow-y',
  'line-clamp', '-webkit-line-clamp', 'all',
]);
const FALLBACK_VALUE = /-webkit-|-moz-|-ms-|-o-|var\(|env\(|clamp\(|min\(|max\(|calc\(|gradient\(|image-set\(|color-mix\(|light-dark\(/i;

function canDrop(earlier, later) {
  const prop = earlier.decl.property.startsWith('--')
    ? earlier.decl.property : earlier.decl.property.toLowerCase();
  if (prop.startsWith('-') && !prop.startsWith('--')) return false;
  if (!prop.startsWith('--') && FALLBACK_PROPS.has(prop)) return false;
  const a = csstree.generate(earlier.decl.value).toLowerCase();
  const b = csstree.generate(later.decl.value).toLowerCase();
  if (!prop.startsWith('--') && (FALLBACK_VALUE.test(a) || FALLBACK_VALUE.test(b))) return false;
  if (/^(inherit|initial|unset|revert|revert-layer)$/.test(b)) return false;
  return true;
}

function pruneEmpty(container) {
  const keep = [];
  for (const node of container.children.toArray()) {
    if (node.type === 'Rule' && !node.block.children.size) continue;
    if (node.type === 'Atrule' && node.name === 'media') {
      pruneEmpty(node.block);
      if (!node.block.children.size) continue;
    }
    keep.push(node);
  }
  container.children = new csstree.List().fromArray(keep);
}

export function pruneDeadCss(css) {
  if (!csstree || !css) return css;
  let ast;
  try { ast = csstree.parse(css, { positions: false }); } catch (e) { return css; }
  const records = [];
  const order = { value: 0 };
  collectRules(ast, null, [0, 1e9], records, order);
  if (!records.length) return css;

  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.key)) groups.set(record.key, []);
    groups.get(record.key).push(record);
  }
  const dead = new Set();
  for (const list of groups.values()) {
    const effective = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const record = list[i];
      const cover = effective.find((later) =>
        later.interval[0] <= record.interval[0] && later.interval[1] >= record.interval[1]);
      /* !important 只有在「更晚的同选择器同属性声明也是 !important」时才敢删：
         后一条 !important 同样能压住内联样式，前一条在它覆盖的所有范围里都赢不了。
         如果后一条是普通声明，它压不住内联样式，删掉前一条会让页面变样。 */
      const canOverride = cover && (!record.important || cover.important);
      if (canOverride && canDrop(record, cover)) dead.add(record.decl);
      else effective.push(record);
    }
  }
  if (!dead.size) return css;
  rebuild(ast, dead);
  pruneEmpty(ast);
  try {
    const out = csstree.generate(ast);
    return out.length < css.length ? out : css;
  } catch (e) { return css; }
}
