/* CSS 注释完整性闸门。
 *
 * 背景：styles.css 里一句注释把 `--ex-*` 与 `--paper` 之间误写成斜杠加星号，
 *       结果把注释提前终止，
 * 后面整段暗色「液态玻璃」规则因此被浏览器判为语法错误、整条丢弃（线上从来没生效）。
 * 这类错误肉眼极难发现：文件能读、构建能过、页面不报错，只是样式静默消失。
 *
 * 判据只认两件事，全部可证明：
 *   1) 注释外出现 `*/`（没有对应的 `/*`）→ 说明前面的注释被提前截断；
 *   2) 注释内出现 `/*`（CSS 注释不能嵌套）→ 同样会截断。
 * 覆盖 styles.css 与所有页面的内联 <style>。
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function scan(label, css) {
  const issues = [];
  let inComment = false, line = 1, i = 0;
  while (i < css.length) {
    const two = css.slice(i, i + 2);
    if (two === '\n') { /* handled below */ }
    if (!inComment && two === '/*') { inComment = true; i += 2; continue; }
    if (inComment && two === '*/') { inComment = false; i += 2; continue; }
    if (!inComment && two === '*/') {
      issues.push(`${label}:${line} 注释外出现 */（前面的注释被提前截断）`);
      i += 2; continue;
    }
    if (inComment && two === '/*') {
      issues.push(`${label}:${line} 注释内又开 /*（CSS 注释不能嵌套）`);
      i += 2; continue;
    }
    if (css[i] === '\n') line++;
    i++;
  }
  if (inComment) issues.push(`${label}:${line} 注释没有闭合`);
  return issues;
}

const all = [];
all.push(...scan('styles.css', readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));
for (const f of readdirSync(ROOT).filter((x) => x.endsWith('.html'))) {
  const html = readFileSync(path.join(ROOT, f), 'utf8');
  const re = /<style[^>]*>([\s\S]*?)<\/style>/g;
  let m;
  while ((m = re.exec(html))) all.push(...scan(f, m[1]));
}

if (all.length) {
  for (const issue of all) console.log('FAIL  ' + issue);
  console.log(`CSS 注释闸门：${all.length} 处问题`);
  process.exit(1);
}
console.log('PASS  CSS 注释闸门：样式表与 14 页内联样式注释结构完整');
