/* test/result-render-guard.test.js — 成绩页渲染形状守卫
 *
 * 这些是「模板字符串怎么写 / 大函数里某一格怎么取值」的形状事实：
 * 一旦少一个闭合 div，44 条 rev-item 会互相嵌套（390 档实测 scrollWidth 4236）。
 * 形状没法在 Node 里喂输入跑出结果（需要真 DOM），所以留成静态守卫；
 * 取值降级的行为断言见 result-list-dom.test.js。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const js = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');
const slice = (a, b) => js.slice(js.indexOf(a), js.indexOf(b));

test('rev-item 模板同时闭合 body 与 rev-item，逐题列表走 safeText/safeNum/isRightFlag', () => {
  const seg = slice('function renderResultList', '/* 本次错题按错因类型聚合');
  assert.match(seg, /\$\{causeHtml\}\s*<\/div><\/div>`/,
    'rev-item 模板少一个闭合 div，会把后面每一条都嵌进上一条');
  assert.match(seg, /const did = safeText\(d\.id\)/, '逐题列表还在裸用 d.id');
  assert.match(seg, /const dUnit = safeText\(d\.unit\)/, '逐题列表还在裸用 d.unit');
  assert.match(seg, /dSeconds = safeNum\(d\.seconds\)/, '逐题列表还在裸算 d.seconds');
  assert.match(seg, /const okFlag = isRightFlag\(d\.correct\)/, '逐题列表没有把 correct 归一成 okFlag');
  assert.ok(!/d\.correct \?/.test(seg), '逐题列表还在按 truthy 渲染对勾/颜色');
  assert.ok(!/filter\(d => !d\.correct\)/.test(seg), '错题 tab 还在按 truthy 过滤');
});

test('成绩汇总的 filters 排除幽灵条目，priority 不再裸调 toLowerCase', () => {
  const seg = slice('function resultFacts(', 'function renderResultList');
  for (const key of ['detail', 'units', 'topics', 'priority']) {
    assert.match(seg, new RegExp('asArr\\((r\\.detail|rep\\.' + key + ')\\)\\.filter\\(isRec\\)'),
      `report.${key} 没过滤 null/数组条目`);
  }
  assert.ok(!/p\.level\.toLowerCase\(\)/.test(seg), 'priority.level 还有裸 toLowerCase');
  assert.ok(!/class="prio-lv/.test(seg), '不要再往成绩页塞 P0/P1 编号徽标');
  assert.match(seg, /const rElapsed = safeNum\(r\.elapsed\)/, '用时仍在裸 Number');
  /* 成绩合并跳过对象题号，不制造假错题 */
  const merged = slice('function mergedState()', 'function newSession');
  assert.match(merged, /const did = safeText\(d\.id\); if \(!did\) return/, 'mergedState 仍在拿对象 id 当错题键');
});

test('日期与最长单题都先过坏值闸门；未交卷导出面板已移除但仍写 void 留档', () => {
  const seg = slice('function renderResult()', 'function renderResultList');
  assert.match(seg, /const dateObj = Number\.isFinite\(dateNum\) && dateNum > 0/, '日期没有先排除 null/0');
  assert.ok(!/new Date\(Number\.isFinite\(dateNum\) && dateNum > 0 \? dateNum : r\.date\)/.test(seg),
    '仍在 new Date(null) 兜底，会显示 1970');
  assert.match(seg, /typeof r\.date === 'boolean'/, '布尔日期仍会被 Number 成 1970');
  assert.match(seg, /const dateTxt = !dateObj \|\| isNaN/, '空日期应显示 —');
  assert.match(seg, /Math\.max\(0, \.\.\.detail0\.map\(d => safeNum\(d\.seconds\)/, '最长单题仍在裸 Number');

  const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');
  assert.ok(!/introSalvage/.test(html), 'exam.html 不得再有 introSalvage 面板');
  assert.ok(!/btnExportSalvage/.test(js), 'exam.js 不得再有导出按钮');
  assert.match(js, /salvageThenClear\(saved, fixed\.reason\)/, '存档作废仍要写 void 记录');
});
