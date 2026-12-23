'use strict';
/* 记录页的装配拓扑：云模块加载顺序、多路启动兜底、题干展开接线、卡内空态样式。
   这些是「文件之间怎么接 / 样式怎么落」的静态事实，Node 里没有可观测的运行时结果。
   取值归一的行为断言见 history-page.test.js。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('记录页的云模块必须先于 history-page.js 加载，且渲染有多路兜底', () => {
  const html = read('history.html');
  const at = m => html.indexOf(m);
  const page = at('history-page.js');
  assert.ok(page > 0, 'history.html 未引用 history-page.js');
  for (const m of ['cloud-config.js', 'supa-cloud.js', 'cloud-account.js']) {
    assert.ok(at(m) > 0, '缺 ' + m);
    assert.ok(at(m) < page, m + ' 必须在 history-page.js 之前，否则合并结果拿不到就渲染完了');
  }

  const s = read('history-page.js');
  assert.match(s, /if \(!box\) return/, 'render 必须容忍 histList 还不存在');
  assert.ok(s.includes("document.addEventListener('DOMContentLoaded', render)"), '缺 DOMContentLoaded 启动');
  assert.ok(s.includes("window.addEventListener('load', render)") ||
    s.includes("window.addEventListener('load', function ()"), '缺 load 兜底启动');
  /* 错题卡不能只读 q.stem：2.5 的数据集只在 TD_TEXT 里；t 分片与 u 独立 */
  assert.ok(s.includes('window.TD_TEXT && window.TD_TEXT[did]'), '错题卡未优先读 TD_TEXT 完整题干');
  assert.ok(s.includes('TEXT_LOADING'), '缺 t 分片加载状态');
  assert.ok(s.includes("loadScript('data/bank/t' + u + '.js'"), 'ensureUnit 未补载 t 分片');
  assert.ok(s.includes('if (q.unit && !textLoaded(q.unit)) ensureUnit(q.unit);'), '已找到 q 时未检查完整题干');
  /* 旧成绩单里的退役题：BANK.questions 已没有它，必须回全量题库取答案/知识点 */
  assert.match(s, /Array\.isArray\(b\.all\) && b\.all\.length \? b\.all : BANK/,
    'byId 只查活题池，旧成绩单会显示「题目暂缺 / 正确 —」');
  assert.match(s, /if \(!q && full !== BANK\)/, '全量题库找不到时没有回退当前池');
});

test('截断题干在手机上能原地展开，且字号变化后重新测量', () => {
  const s = read('history-page.js');
  assert.ok(s.includes('hist-stem-expand'), '截断题干缺少手机端原地展开入口');
  assert.match(s, /aria-expanded', open \? 'false' : 'true'/, '题干展开没有同步 aria-expanded');
  assert.ok(s.includes('data-full') && s.includes('data-short'), '题干展开没有保存全文/摘要');
  /* 题目字号（html[data-fontsize]）改了可容纳宽度，但不一定触发 resize；
     旧的整页缩放属性 data-font-scale 已下线，监听得盯现在真正生效的那个。 */
  assert.ok(s.includes('new MutationObserver'), '缺偏好属性变化后的重新测量');
  assert.ok(s.includes("attributeFilter: ['data-fontsize']"), '监听范围没有覆盖现在的题目字号属性');
  assert.match(s, /window\.requestAnimationFrame\(function \(\) \{[\s\S]*?upgradeClippedStems\(box\)/,
    '初次渲染后没有在一帧后复测');
  assert.match(s, /setTimeout\(function \(\) \{\s*if \(box\.isConnected\) upgradeClippedStems\(box\);\s*\}, 300\)/,
    '样式表/字体落定后的 300ms 复测缺失');

  /* 展开后只允许同时开一张卡 */
  assert.ok(s.includes("var bodyId = 'histBody' + idx"), '记录卡正文缺稳定 id');
  assert.ok(s.includes("aria-controls=\"' + bodyId + '\""), '记录卡按钮缺 aria-controls');
  assert.ok(s.includes("box.querySelectorAll('.hist-bar.open')"), '点击时未收起其他展开记录');
  assert.ok(s.includes('if (other !== bar) setBar(other, false);'), '其他展开记录未关闭');
});

test('卡内空态退回单列左对齐，不被整页两列网格塞进 96px 列', () => {
  const css = read('styles.css');
  assert.ok(css.includes('html body.shell-history .hist-body .hist-empty'), '缺 hist-body 作用域');
  assert.ok(css.includes('text-align:left!important'), '展开空状态仍会居中');
  assert.ok(css.includes('display:block!important'), '卡内空态没有退回单列');
  assert.ok(css.includes('grid-template-columns:none!important'), '两列网格还在，纯文本会被塞进 96px 列');
});
