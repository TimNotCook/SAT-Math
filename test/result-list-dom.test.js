/* test/result-list-dom.test.js — 成绩页逐题回顾不许嵌套
 *
 * 模板里一旦少一个 </div>，44 条 rev-item 会互相嵌套，390 档实测
 * scrollWidth 4236 / clientWidth 390，整页横向飞出屏幕。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
/* 本文件是 ESM：要跑跨文件的行为断言时用 createRequire 拿 CommonJS 版本。 */
const require = createRequire(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const js = readFileSync(resolve(ROOT, 'exam.js'), 'utf8');

test('成绩页 rev-item 模板必须同时闭合 body 与 rev-item', () => {
  const seg = js.slice(js.indexOf('function renderResultList'), js.indexOf('/* 本次错题按错因类型聚合'));
  assert.match(seg, /\$\{causeHtml\}\s*<\/div><\/div>`/,
    'rev-item 模板少一个闭合 div，会把后面每一条都嵌进上一条');
});


test('成绩页 priority 缺 level / 报告字段是对象时不裸调 toLowerCase', () => {
  const seg = js.slice(js.indexOf('function resultFacts('), js.indexOf('function renderResultList'));
  /* 2026-11-28：那条「P0」小方框徽标已删（内部优先级编号 + 带框牌子，用户看不懂）。
     level 不再上屏，但保留下面的裸调用守卫，防止有人重新加回时打崩成绩页。 */
  assert.ok(!/p\.level\.toLowerCase\(\)/.test(seg), 'priority.level 还有裸 toLowerCase');
  assert.ok(!/class="prio-lv/.test(seg), '不要再往成绩页塞 P0/P1 编号徽标');
  assert.match(seg, /asArr\(rep\.units\)\.filter/, 'report.units 没过滤 null/非对象条目');
  assert.match(seg, /asArr\(rep\.topics\)\.filter/, 'report.topics 没过滤 null/非对象条目');
  assert.match(seg, /asArr\(rep\.priority\)\.filter/, 'report.priority 没过滤 null/非对象条目');
});

test('成绩页逐题列表对对象字段用 safeText/safeNum 降级', () => {
  const seg = js.slice(js.indexOf('function renderResultList'), js.indexOf('/* 本次错题按错因类型聚合'));
  assert.match(seg, /const did = safeText\(d\.id\)/, '逐题列表还在裸用 d.id');
  assert.match(seg, /const dUnit = safeText\(d\.unit\)/, '逐题列表还在裸用 d.unit');
  assert.match(seg, /dSeconds = safeNum\(d\.seconds\)/, '逐题列表还在裸算 d.seconds');
});

test('成绩合并跳过对象题号，不制造假错题', () => {
  const seg = js.slice(js.indexOf('function mergedState()'), js.indexOf('function newSession'));
  assert.match(seg, /const did = safeText\(d\.id\); if \(!did\) return/,
    'mergedState 仍在拿对象 id 当错题键');
});


test('未交卷导出面板已整体移除，开场页不再有 salvage 区块', () => {
  const html = readFileSync(resolve(ROOT, 'exam.html'), 'utf8');
  assert.ok(!/introSalvage/.test(html), 'exam.html 不得再有 introSalvage 面板');
  assert.ok(!/btnExportSalvage/.test(js), 'exam.js 不得再有导出按钮');
  /* 静默作废仍然要留档：results 里的 void 记录这条账不能删。 */
  assert.match(js, /salvageThenClear\(saved, fixed\.reason\)/, '存档作废仍要写 void 记录');
});

test('成绩页：明细/units/topics/priority 里的数组条目按幽灵记录过滤', () => {
  assert.match(js, /const isRec = v => !!v && typeof v === 'object' && !Array\.isArray\(v\)/,
    '缺少排除数组的 isRec 判定');
  const seg = js.slice(js.indexOf('function resultFacts('), js.indexOf('function renderResultList'));
  assert.match(seg, /const detail0 = asArr\(r\.detail\)\.filter\(isRec\)/, 'detail 还只判 typeof');
  assert.match(seg, /const units = asArr\(rep\.units\)\.filter\(isRec\)/, 'units 还只判 typeof');
  assert.match(seg, /const topics = asArr\(rep\.topics\)\.filter\(isRec\)/, 'topics 还只判 typeof');
  assert.match(seg, /const priority = asArr\(rep\.priority\)\.filter\(isRec\)/, 'priority 还只判 typeof');
});

test('成绩页：detail.correct 是字符串 "false" 时不能按 truthy 当答对', () => {
  /* 0 号事故（2026-11-28）：'false' 是 truthy，整条错题从统计里消失。
     口径已搬进 grade-explain.js，这里直接喂字符串看结论，不再 grep 字符串。 */
  const X = require(resolve(ROOT, 'grade-explain.js'));
  const f = X.facts({ mode: 'quiz', total: 2, correct: 1, detail: [
    { id: 'Q1', correct: 'false', given: 'B' }, { id: 'Q2', correct: 'TRUE', given: 'A' },
  ] });
  assert.strictEqual(f.correct, 1, "'false' 被当成答对了");
  assert.strictEqual(f.wrong, 1, "'false' 那条没有算成错题");
  const listSeg = js.slice(js.indexOf('function renderResultList'), js.indexOf('/* 本次错题按错因类型聚合'));
  assert.match(listSeg, /const okFlag = isRightFlag\(d\.correct\)/, '逐题列表没有把 correct 归一成 okFlag');
  assert.ok(!/d\.correct \?/.test(listSeg), '逐题列表还在按 truthy 渲染对勾/颜色');
  assert.ok(!/filter\(d => !d\.correct\)/.test(listSeg), '错题 tab 还在按 truthy 过滤');
});

test('成绩页：date 为 null/0 时不显示 1970 年假时间', () => {
  const seg = js.slice(js.indexOf('function renderResult()'), js.indexOf('function renderResultList'));
  assert.match(seg, /const dateObj = Number\.isFinite\(dateNum\) && dateNum > 0/, '日期没有先排除 null/0');
  assert.ok(!/new Date\(Number\.isFinite\(dateNum\) && dateNum > 0 \? dateNum : r\.date\)/.test(seg),
    '仍在 new Date(null) 兜底，会显示 1970');
  assert.match(seg, /typeof r\.date === 'boolean'/, '布尔日期仍会被 Number 成 1970');
  assert.match(seg, /const dateTxt = !dateObj || isNaN/, '空日期应显示 —');
});


test('成绩页 safeNum 不把布尔当数字（true 不能变 1 秒/1 分）', () => {
  assert.match(js, /const safeNum = v => \(.*typeof v === 'boolean'/, 'safeNum 缺少布尔排除');
});


test('成绩页 total 小于 detail 条数时按明细题数显示，不印成半张卷', () => {
  const X = require(resolve(ROOT, 'grade-explain.js'));
  const d = Array.from({ length: 44 }, (_, i) => ({ id: 'Q' + i, correct: true }));
  const f = X.facts({ mode: 'mock', total: 22, correct: 22, detail: d });
  assert.strictEqual(f.total, 44, 'total 没有以 detail 条数为下限，22/44 会被印成 22 题');
  /* correct 仍以记录写的 22 为准（明细全对不代表记录没写错），只保证分母不被压小。 */
  assert.strictEqual(f.correct, 22);
  assert.strictEqual(f.pct, 50);
});

test('成绩页 total/correct/elapsed 不再把布尔 Number 成 1', () => {
  const X = require(resolve(ROOT, 'grade-explain.js'));
  /* total/correct 是布尔时 Number(true)=1：会印出假的 100% / 1 题。 */
  const f = X.facts({ mode: 'quiz', total: true, correct: true, detail: [{ id: 'Q1', correct: true }] });
  assert.strictEqual(f.total, 1, '布尔 total 被 Number 成 1 题');
  assert.strictEqual(f.correct, 1);
  const seg = js.slice(js.indexOf('function resultFacts('), js.indexOf('function renderResultList'));
  assert.match(seg, /const rElapsed = safeNum\(r\.elapsed\)/, '用时仍在裸 Number');
});


test('成绩页最长单题用 safeNum，布尔/Infinity 不能污染统计', () => {
  const seg = js.slice(js.indexOf('function renderResult()'), js.indexOf('function renderResultList'));
  assert.match(seg, /Math\.max\(0, \.\.\.detail0\.map\(d => safeNum\(d\.seconds\)/, '最长单题仍在裸 Number');
});


test('成绩页 safeText 不把布尔写成 true/false 文案', () => {
  assert.match(js, /const safeText = v => \(.*typeof v === 'boolean'/, 'safeText 缺少布尔排除');
});


test('成绩页 scaled 越界（999/0/负数/小数）不显示 999 / 800', () => {
  const X = require(resolve(ROOT, 'grade-explain.js'));
  for (const bad of [999, 0, -5, 555.5, 'abc', true]) {
    assert.strictEqual(X.scaledOf({ estimate: { scaled: bad } }), null, 'scaled=' + String(bad) + ' 没被拦掉');
  }
  assert.strictEqual(X.scaledOf({ estimate: { scaled: 740 } }), 740);
  assert.strictEqual(X.scaledOf({ estimate: { scaled: '530' } }), 530);
});


test('成绩页原始分越界（999）夹到 0–44', () => {
  const X = require(resolve(ROOT, 'grade-explain.js'));
  assert.strictEqual(X.rawOf({ estimate: { raw: 999 } }), 44);
  assert.strictEqual(X.rawOf({ estimate: { raw: -3 } }), 0);
  assert.strictEqual(X.rawOf({ estimate: { raw: 3.7 } }), null, '小数原始分当坏值，不印 3.7 / 44');
  assert.strictEqual(X.rawOf({ estimate: { raw: 31 } }), 31);
});


test('成绩页 safeNum 不把空字符串当 0', () => {
  const seg = js.slice(js.indexOf('const safeNum'), js.indexOf('const isRightFlag'));
  assert.match(seg, /typeof v === 'string' && !v\.trim\(\)/, 'safeNum 未排除空字符串');
});
