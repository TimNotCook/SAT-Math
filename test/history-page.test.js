/* 记录页（history.html / history-page.js）的两条硬契约。
   2026-11-26 踩过：脚本先于云模块加载、或渲染只挂一条启动路径，
   都会让页面停在「正在读取记录…」。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('记录页的云模块必须先于 history-page.js 加载', () => {
  const h = read('history.html');
  const at = m => h.indexOf(m);
  const page = at('history-page.js');
  assert.ok(page > 0, 'history.html 未引用 history-page.js');
  ['cloud-config.js', 'supa-cloud.js', 'cloud-account.js'].forEach(m => {
    assert.ok(at(m) > 0, '缺 ' + m);
    assert.ok(at(m) < page, m + ' 必须在 history-page.js 之前，否则合并结果拿不到就渲染完了');
  });
});

test('记录页渲染有多路兜底，且不会因容器缺失抛错', () => {
  const s = read('history-page.js');
  assert.match(s, /if \(!box\) return/, 'render 必须容忍 histList 还不存在');
  /* 错题卡不能只读 q.stem：2.5 的数据集只在 TD_TEXT 里。 */
  assert.ok(s.includes('window.TD_TEXT && window.TD_TEXT[did]'), '错题卡未优先读 TD_TEXT 完整题干');
  /* t 分片与 u 独立：云端晚到的记录只触发 ensureUnit 时，也必须补 t。 */
  assert.ok(s.includes('TEXT_LOADING'), '缺 t 分片加载状态');
  assert.ok(s.includes("loadScript('data/bank/t' + u + '.js'"), 'ensureUnit 未补载 t 分片');
  assert.ok(s.includes('if (q.unit && !textLoaded(q.unit)) ensureUnit(q.unit);'), '已找到 q 时未检查完整题干');
  assert.ok(s.includes("document.addEventListener('DOMContentLoaded', render)"), '缺 DOMContentLoaded 启动');
  /* 手机上 title 提示不可用，截断题干必须能点开看全文。 */
  assert.ok(s.includes('hist-stem-expand'), '截断题干缺少手机端原地展开入口');
  assert.match(s, /aria-expanded', open \? 'false' : 'true'/, '题干展开没有同步 aria-expanded');
  assert.ok(s.includes('data-full') && s.includes('data-short'), '题干展开没有保存全文/摘要，展开后仍只有省略句');
  /* body zoom 改了可容纳宽度，但不一定触发 resize；只在渲染时量一次，
     切完字号后后半句仍可能被 clamp 裁掉而没有展开按钮。 */
  assert.ok(s.includes('new MutationObserver'), '缺偏好属性变化后的重新测量');
  assert.ok(s.includes("attributeFilter: ['data-font-scale']"),
    '监听范围没有覆盖字号偏好');
  assert.match(s, /window\.requestAnimationFrame\(function \(\) \{[\s\S]*?upgradeClippedStems\(box\)/,
    '初次渲染后没有在一帧后复测');
  assert.match(s, /setTimeout\(function \(\) \{\s*if \(box\.isConnected\) upgradeClippedStems\(box\);\s*\}, 300\)/,
    '样式表/字体落定后的 300ms 复测缺失');
  assert.ok(s.includes("window.addEventListener('load', render)") ||
    s.includes("window.addEventListener('load', function ()"), '缺 load 兜底启动');
  /* 旧成绩单里的退役题：BANK.questions 已没有它，必须回全量题库取答案/知识点。 */
  assert.match(s, /Array\.isArray\(b\.all\) && b\.all\.length \? b\.all : BANK/,
    'byId 只查活题池，旧成绩单会显示「题目暂缺 / 正确 —」');
  assert.match(s, /if \(!q && full !== BANK\)/, '全量题库找不到时没有回退当前池');
});


test('记录页：finished 是字符串 "false"/"true" 时仍按布尔处理', () => {
  const s = read('history-page.js');
  assert.ok(s.includes('function finishedFlag(v)'), '缺 finished 真值归一');
  assert.ok(s.includes('function unfinishedFlag(v)'), '缺 unfinished 假值归一');
  assert.ok(s.includes('abandonedRecord(rec)'), '状态/标题/分组必须用归一后的 false/void');
  assert.ok(s.includes('!finishedFlag(sess.finished)'), '续做判定不能把字符串 false 当已交卷');
  assert.ok(!/rec\.finished === false/.test(s), '直接 === false 会漏掉字符串 false');
});


test('记录页 num 不把布尔当数字（true 不能变 1 题/100%）', () => {
  const s = read('history-page.js');
  assert.match(s, /typeof v === 'boolean'/, 'num 缺少布尔排除');
});


test('记录页 txt 不把布尔写成 true/false 文案', () => {
  const s = read('history-page.js');
  assert.match(s, /typeof v === 'boolean' \? '' : String\(v\)/, 'txt 缺少布尔排除');
});


test('记录页日期是数组/对象时不显示 1970', () => {
  const s = read('history-page.js');
  assert.match(s, /typeof t === 'object' && !\(t instanceof Date\)/, 'fmtDate 缺少非 Date 对象排除');
});


test('记录页原始分越界（999）夹到 0–44', () => {
  /* 夹取已收敛到 grade-explain.js（成绩页共用同一个上限）：记录页只负责调用。 */
  const s = read('history-page.js');
  assert.match(s, /function rawParts\(rec\)/, '缺 rawParts');
  assert.match(s, /X\.rawOf\(rec\)/, '原始分没有走统一夹取');
  const X = require(path.join(ROOT, 'grade-explain.js'));
  assert.strictEqual(X.rawOf({ estimate: { raw: 999 } }), 44);
  assert.strictEqual(X.rawOf({ estimate: { raw: -1 } }), 0);
});


test('记录页 num 不把空字符串当 0', () => {
  /* num 的实现已收敛到 grade-explain.js（两页共用），这里直接看行为。 */
  const X = require(path.join(ROOT, 'grade-explain.js'));
  assert.strictEqual(X.num(''), null, "'' 被当成 0，旧记录会显示 0 分");
  assert.strictEqual(X.num('  '), null);
  assert.strictEqual(X.num('0'), 0);
  assert.strictEqual(X.num(true), null, '布尔被 Number 成 1');
});


test('记录页副标题不把标题里的模式名再拼一遍', () => {
  const s = read('history-page.js');
  assert.ok(s.includes('function subtitleOf(rec)'), '缺 subtitleOf');
  assert.ok(s.includes("if (mode === 'mock' || mode === 'quiz' || mode === 'jiangyi') return date;"),
    '已知模式的标题已含模式名，副标题必须只留日期');
  assert.ok(s.includes('esc(subtitleOf(rec))'), 'rowHtml 未使用 subtitleOf');
  assert.ok(!s.includes("fmtDate(rec.date) + ' · ' + (MODE_NAME[modeOf(rec)]"),
    'rowHtml 又无条件拼模式名，会出现「单元抽查 · 单元抽查」');
});

test('记录展开后的空状态左对齐，不横跨卡片居中', () => {
  const css = read('styles.css');
  assert.ok(css.includes('html body.shell-history .hist-body .hist-empty'), '缺 hist-body 作用域');
  assert.ok(css.includes('text-align:left!important'), '展开空状态仍会居中');
  /* 整页空态是「96px 图标 + 1fr 文案」两列网格，同一套 .hist-empty 被复用到
     记录卡里当一句话用时，纯文本会落进 96px 那列——1440 上每行只剩六七个字。
     卡内这条必须退回单列。 */
  assert.ok(css.includes('display:block!important'), '卡内空态没有退回单列');
  assert.ok(css.includes('grid-template-columns:none!important'), '两列网格还在，纯文本会被塞进 96px 列');
});

test('补强建议同名知识点只出现一次，不并排印两行 1.1', () => {
  const s = read('history-page.js');
  assert.match(s, /var seen = \{\}, rows = \[\];/);
  assert.match(s, /if \(seen\[key\]\) return;/);
  assert.match(s, /rows\.slice\(0, 5\)/);
  assert.ok(s.includes("var bodyId = 'histBody' + idx"), '记录卡正文缺稳定 id');
  assert.ok(s.includes("aria-controls=\"' + bodyId + '\""), '记录卡按钮缺 aria-controls');
  assert.ok(s.includes("box.querySelectorAll('.hist-bar.open')"), '点击时未收起其他展开记录');
  assert.ok(s.includes('if (other !== bar) setBar(other, false);'), '其他展开记录未关闭');
});
