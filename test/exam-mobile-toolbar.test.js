/* test/exam-mobile-toolbar.test.js — 模考窄屏顶栏工具簇不许横溢
 *
 * 390 档实测：Calculator / Reference / More 三个图标钮 + 计时 + 退出挤在一条
 * 顶栏，标签文字会把工具簇撑出屏幕。官考对齐后工具收进顶栏右侧 .exam-context-tools，
 * 窄屏只留图标、收起文字标签。这里做静态守卫，防止样式回退。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(ROOT, 'styles.css'), 'utf8');

test('窄屏顶栏工具簇只留图标，标签收起不横溢', () => {
  assert.match(css, /\.exam-context-tools\s*\{[^}]*justify-content:flex-end/,
    '工具簇必须靠右排列');
  assert.match(css, /\.exam-context-tool span\{display:none!important\}/,
    '窄屏工具文字标签必须隐藏，只留图标');

  /* 2026-12-23：全站缩放（data-font-scale / body zoom 1.12）已下线，
     以前给「大字号」补的工具条单行/按内容取宽规则一并删除——现在字号只放大
     题目内容（html[data-fontsize]），工具条不再被缩放，不需要那组补偿。 */
});
