/* test/scratch-pointer.test.js — 手写板触屏热区的媒体查询契约 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/* 2026-12-05 草稿纸样式从 scratch-pad.js 的内联注入搬进唯一入口 styles.css，
   契约跟着读 styles.css（页面里仍然只有这一份规则）。 */
const js = readFileSync(resolve(ROOT, 'styles.css'), 'utf8');

test('手写板触屏热区只跟 any-pointer:coarse，桌面 hover:none 不放大', () => {
  /* styles.css 里别处还有 5 段 @media (hover:none) 服务其它 UI，这里只看草稿纸那一段。 */
  const from = js.indexOf('.mist-layer{position:fixed;top:0;right:0;bottom:0;left:0;z-index:var(--z-modal,70);pointer-events:none;opacity:0;visibility:hidden');
  assert.ok(from > 0, '没找到草稿纸样式段');
  const seg = js.slice(from, js.indexOf('\n', from) + 1);
  assert.match(seg, /@media \(any-pointer: coarse\)/, '触屏热区没有跟 any-pointer:coarse');
  assert.ok(!/hover:none/.test(seg), 'hover:none 会让无悬停能力的桌面也触发 26px 热区');
});
