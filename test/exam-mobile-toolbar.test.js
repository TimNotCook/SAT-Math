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

  /* 2026-12-08：大字号（body zoom 1.12）在 390 把答题工具条压窄，「草稿」竖排成
     「草/稿」、「计算器」竖排成「计算/器」。标签必须锁单行、按钮按内容取宽。 */
  assert.match(css, /html\[data-font-scale="large"\] body:has\(#questionView:not\(\[hidden\]\)\) .drill-questionbar .drill-question-tools>button\{[^}]*flex:0 0 auto;width:auto/,
    '大字号工具条按钮没有按内容取宽');
  assert.match(css, /html\[data-font-scale="large"\] body:has\(#questionView:not\(\[hidden\]\)\) .drill-questionbar .drill-question-tools>button>span\{[^}]*white-space:nowrap/,
    '大字号工具条标签没有锁单行，390 宽会竖排成「草/稿」');
  assert.match(css, /body\.exam-page:has\(#stage-answer:not\(\[hidden\]\)\) .drill-questionbar .drill-question-tools>button>span[^}]*white-space:nowrap/,
    '抽查页工具条标签没锁单行');
  assert.match(css, /body\.jy-page:has\(#jyQuiz:not\(\[hidden\]\)\) .drill-question-tools>button>span[^}]*white-space:nowrap/,
    '讲义页工具条标签没锁单行');
});
