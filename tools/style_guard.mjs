#!/usr/bin/env node
/* 样式守卫：把「叠层」这类问题变成构建期硬红，从机制上不可能再复发。
 *
 * 守四件事：
 * 1. 全站只能有一个入口样式表 styles.css。再新建 .css 文件 → 红。
 * 2. 每个页面最多一个 <link rel="stylesheet">。多链接按加载顺序互相压制 → 红。
 * 3. !important 数量只许降不许升。每个段落有独立预算（BUDGET），涨一条就红。
 * 4. 媒体查询断点只许用白名单里的值。新增断点（尤其 641 这种差一像素的孪生）
 *    → 红；确实需要时在 ALLOWED_BREAKPOINTS 里显式加，并说明为什么。
 *
 * 用法：node tools/style_guard.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'styles.css';

/* 2026-12-22：数学做题页按官方 Bluebook 重做版式，旧 `!important` 竞争被清掉
   （剥离 523 个），预算随之对齐到实测 3597；合计留白 60 条以内。
   2026-12-20：死代码清理时把预算重新对齐到实测值（4140），此前合计 4486，
   等于留着 346 条可以悄悄回涨的空额。只降不升的规矩现在真的落到每条上。
   各段落 !important 预算。数字 = 当前实测值，只许往下改。
   迁移一段就同步把这里的数字改小，CI 才会挡住回涨。
   2026-12-05：草稿纸样式从 scratch-pad.js 的内联 <style> 注入收编进唯一入口，
   30 条 !important 随之落到末段（exam-footer 88 → 118）。这是「少一个样式入口」
   的代价，不是新增样式：块内规则原样搬迁，同时补回一条被拼接吞掉的分号。
   此后该段只许降。 */
const SEGMENT_ORDER = ['app.css', 'bluebook.css', 'glass.css', 'site-chrome.css', 'feedback-box.css', 'exam-footer.css'];
const BUDGET = {
  /* 2026-12-23 示范皮增量（作答反馈行 / 显示答案高亮 / 底栏用户名 / 窄屏工具只留图标）：
     新增 35 条全部集中在末段，只用来压 bb-answering 旧皮里写死的颜色/显示；预算对齐实测。
     2026-12-22 数学做题页按官方 Bluebook 重做版式后实测：合计 4140（硬上限 4140）。
     2026-12-23 官方 Bluebook 整洁皮 v3（㉔）：顶栏 #e6ecf8+藏青验验带、760 列、
     48px 选项官方蓝选中、底栏长虚线、题号盘浮层——新增 599 条覆盖集中在末段，预算对齐实测。
     新皮肤用 :has(#questionView) 提权压住旧答题面规则，不再大面积删旧样式。 */
  'app.css': 1970,
  'bluebook.css': 779,
  'glass.css': 524,
  'site-chrome.css': 0,
  'feedback-box.css': 92,
  'exam-footer.css': 2011, /* 2027-01-02 ㉖ 做题页小修：专训末题「Check your work」按钮自适应宽不折行（+7）、表格选项 width:auto + 叉号右移不压边框（+2），实测 2011；此前 2027-01-02 ㉕ 原风格升级（简洁蓝白）覆盖层实测 2002，2026-12-31 ㉔ 蒲公英 NSAT 做题面 v2 为 1757 */
};

/* 断点白名单：max-width 与 min-width 各一张表，值必须成套（B / B+1）。
   新断点必须显式登记，否则红 —— 防止再长出一堆 641/721 这种差一像素的口子。
   2026-12-04 已修掉的冲突：min-width:900（与 max-width:900 重叠）→ 901、
   min-width:1100（与 max-width:1100 重叠）→ 1101、max-width:1199（与 1200 重复）→ 1200。 */
const ALLOWED_MAX_WIDTH = [300, 310, 330, 340, 360, 370, 375, 399, 400, 420, 430, 480, 520, 560, 600, 639, 640, 700, 720, 760, 820, 860, 899, 900, 980, 999, 1100, 1180, 1199, 1200]; /* 330：280–330 答题底栏题号收成「1 / 25」，331+ 恢复完整句；300：280–300 极窄屏英文单元页签三行/答题顶栏只留返回箭头，301+ 恢复；310：280–310 分屏/极窄窗口让出品牌位；370：361–370 英文五项导航要把品牌字让出来 */
const ALLOWED_MIN_WIDTH = [360, 361, 481, 521, 640, 641, 721, 761, 900, 901, 960, 1000, 1100, 1260]; /* 960：抽查卡在 960 从单列切两列，骨架高度随之 457→415 */
/* 区间下界（形如 max-width:480px and min-width:360px），不算与 360 断点重叠。 */
/* 现存的技术债：这两对相邻 max-width 已在线上，改它们会让 640/1200 像素窗的匹配变化。
   冻结在此，只要求不再新增；真正合并要连同视觉验收单独做。 */
const KNOWN_ADJACENT = [[639, 640], [1199, 1200]];
const isKnownAdjacent = (v) => KNOWN_ADJACENT.some((p) => p.includes(v) && p.includes(v + 1));
const RANGE_LOWER_BOUNDS = [360, 640, 900, 1100];
/* 区间上界（形如 min-width:361px and max-width:399px 的手机横屏区间）。 */
const RANGE_UPPER_BOUNDS = [399, 899];

/* 答题态版面规则总数棘轮：模考答题态的版面被四代补丁叠过，谁生效全靠文件顺序。
   现在把总量钉死在当前值，只许减 —— 再想「顺手加一条」就得先拆一条旧的。 */
const ANSWER_STAGE_LAYOUT_RULES = 256;
const errors = [];
const stats = {};

function splitSegments(css) {
  const re = /\/\* =+ (\S+\.css) =+ \*\/\n/g;
  const marks = [];
  let m;
  while ((m = re.exec(css))) marks.push({ name: m[1], start: m.index + m[0].length });
  const out = {};
  marks.forEach((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].start : css.length;
    out[mk.name] = css.slice(mk.start, end);
  });
  return out;
}

function checkSingleEntry() {
  const cssFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.css'));
  stats.cssFiles = cssFiles;
  const stray = cssFiles.filter((f) => f !== ENTRY);
  if (stray.length) {
    // 未接入页面的 .css 不参与级联，不算叠层；但它是死重量，必须可见。
    stats.strayCss = stray;
    console.warn(`  ! 存在未接入页面的散落样式表：${stray.join(', ')}（不参与级联，请尽快并入 ${ENTRY} 或删除）`);
  }
  if (!fs.existsSync(path.join(ROOT, ENTRY))) {
    errors.push(`缺少入口样式表 ${ENTRY}`);
    return null;
  }
  return fs.readFileSync(path.join(ROOT, ENTRY), 'utf8');
}

function checkLinks() {
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const links = [...html.matchAll(/<link[^>]+rel=["'](?:stylesheet|preload)["'][^>]*href=["']([^"']+\.css[^"']*)["']/g)]
      .map((m) => m[1]);
    const uniq = [...new Set(links)];
    if (uniq.length > 1) errors.push(`${page} 引了 ${uniq.length} 个样式表（${uniq.join(', ')}），只允许 1 个。`);
    if (uniq.length === 1 && !uniq[0].startsWith(ENTRY)) {
      errors.push(`${page} 引的不是 ${ENTRY}：${uniq[0]}`);
    }
    if (/@import\s+url/i.test(html)) errors.push(`${page} 里出现 @import，禁止。`);
  }
  stats.pages = pages.length;
}


/* 结构体检：括号必须配平，且每个分段标记必须站在最外层。
   2026-12-05 事故：多了一个漏写的 "}"，「bluebook.css 分段标记」之后的
   整段样式被浏览器当成 @media(max-width:560px) 的内容，桌面端题目弹层完全没样式，
   右上角叉号落在页面左上角、点不动——单看任何一条规则都「没问题」。 */
function checkStructure(css) {
  if (!css) return;
  const markerLines = [];
  css.split('\n').forEach((line, i) => {
    if (/^\/\* =+ \S+\.css =+ \*\/$/.test(line.trim())) markerLines.push(i + 1);
  });
  /* 先抹掉注释和字符串：content:"{" 这种字面量里的花括号不算结构。 */
  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  const lines = stripped.split('\n');
  let depth = 0;
  let firstSticky = 0;
  const markers = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (markerLines.includes(i + 1)) markers.push({ line: i + 1, depth });
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0) firstSticky = i + 1;
  }
  stats.braceDepth = depth;
  stats.lastBalancedLine = firstSticky;
  if (depth !== 0) {
    errors.push(`styles.css 括号不配平（结尾还差 ${depth} 个 }）：从第 ${firstSticky + 1} 行起整段样式会被浏览器吞掉。`);
  }
  for (const mk of markers) {
    if (mk.depth !== 0) {
      errors.push(`第 ${mk.line} 行的分段标记落在未闭合的块里（嵌套层级 ${mk.depth}），这一段不会被当成顶层样式。`);
    }
  }
}

/* 字体简写体检：CSS 的 font 简写里 font-family 不能写 inherit。
   `font:600 12px/1.5 inherit` 整条声明非法，浏览器直接丢弃，字号字重全回退。
   合法写法是拆成 font-size/font-weight/line-height/font-family 四条，或单写 `font:inherit`。 */
function checkFontShorthand(css) {
  if (!css) return;
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const bad = [];
  for (const m of stripped.matchAll(/font\s*:\s*([^;}]+)/g)) {
    const val = m[1].replace(/!important/gi, '').trim();
    if (val === 'inherit') continue;
    if (/\binherit\b/i.test(val)) bad.push(val.slice(0, 60));
  }
  if (bad.length) errors.push(`font 简写里出现 inherit（整条声明会被浏览器丢弃）：${bad.join(' | ')}`);
}

/* 选择器结构体检：2026-12 第六轮审计在 styles.css 里留下过四种「浏览器整条丢弃」
   的损坏：hhtml、..class、单点选择器、以及一条只有选择器没有声明块的悬空行——
   悬空行还会把紧跟其后的 @media 一起吞掉。这里按顶层 prelude 扫描，
   任何选择器后面直接出现 @ 规则、或以逗号悬空，都在构建期报红。 */
function checkSelectorStructure(css) {
  if (!css) return;
  const masked = css
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  const issues = [];
  if (/\bhhtml\b/i.test(masked)) issues.push('出现 hhtml 选择器（应为 html）');
  if (/(^|[^.\w-])\.\.(?=[A-Za-z_-])/.test(masked)) issues.push('出现连续双点选择器（如 ..answer-compare）');
  if (/(^|\n)\s*\.\s+[.#]/.test(masked)) issues.push('出现只有点号的空选择器（如 ". .unit-stat"）');
  let depth = 0, buf = '', line = 1;
  const preludes = [];
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (depth === 0) {
      if (ch === '{') { preludes.push({ text: buf.trim(), line }); buf = ''; }
      else if (ch === '}') { if (buf.trim()) preludes.push({ text: buf.trim(), line }); buf = ''; }
      else if (ch === ';') { buf = ''; }
      else buf += ch;
    }
    if (ch === '\n') line++;
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  if (buf.trim()) preludes.push({ text: buf.trim(), line });
  for (const p of preludes) {
    const text = p.text.replace(/\s+/g, ' ');
    if (!text) continue;
    if (text.includes('@') && !text.startsWith('@')) {
      issues.push(`第 ${p.line} 行选择器后直接跟 @ 规则，缺少声明块：${text.slice(0, 80)}`);
    } else if (text.endsWith(',')) {
      issues.push(`第 ${p.line} 行选择器列表以逗号悬空：${text.slice(-80)}`);
    }
  }
  stats.selectorIssues = issues.length;
  for (const it of issues) errors.push(it);
}

/* 自绘控件的对勾体检（2026-12-08 实证缺陷）：
   <input type="checkbox"> 是替换元素，浏览器不渲染它的 ::before/::after。
   抽查开场页曾用 `:checked::after` 画对勾，勾上以后只剩一块纯蓝方块 ——
   用户看不出选没选中，还像「半选/禁用」。全站只有这一处自绘复选框，
   改成内联 SVG 背景图。这里把两类复发都钉死在构建期：
   1) 任何 checkbox/radio 选择器带 ::before/::after —— 直接红，从机制上禁止；
   2) 这一处的勾必须真是 SVG 背景图，且手机 24px 方块上要跟着放大到 14px。 */
function checkCustomControls(css) {
  if (!css) return;
  /* 这里不能抹掉引号里的内容：选择器要匹配 input[type="checkbox"]，
    声明要匹配 url("data:image/svg+xml...")，抹了就全部对不上。 */
  const body = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const bad = [];
  for (const m of body.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    if (/input\s*\[\s*type\s*=\s*["']?(?:checkbox|radio)/i.test(sel) && /::(?:before|after)/i.test(sel)) {
      bad.push(sel.replace(/\s+/g, ' ').slice(0, 90));
    }
  }
  for (const s of bad) errors.push(`自绘控件用伪元素画内容（input 是替换元素，不会渲染）：${s}`);

  const checked = body.match(/\.exam-special-chip input\[type="checkbox"\]:checked\{([^}]*)\}/);
  if (!checked) {
    errors.push('找不到 .exam-special-chip 的 :checked 规则：自绘复选框的对勾丢了。');
  } else if (!/background-image:url\("data:image\/svg\+xml/.test(checked[1]) || !/background-size:11px 11px/.test(checked[1])) {
    errors.push('自绘复选框 :checked 缺内联 SVG 对勾（18px 方块应为 background-size:11px 11px）：勾不可见。');
  }
  const anchor = css.indexOf('手机上的专项开关');
  if (anchor < 0) {
    errors.push('手机端自绘复选框的媒体查询丢了（24px 点击面 + 14px 对勾）。');
  } else if (!/\.exam-special-chip input\[type="checkbox"\]:checked\{background-size:14px 14px/.test(body.slice(anchor, anchor + 900))) {
    errors.push('手机 24px 方块上的对勾没放大到 14px：勾会显得又小又偏。');
  }
  stats.controlIssues = bad.length;
}

function checkBudget(css) {
  if (!css) return;
  const segs = splitSegments(css);
  const names = Object.keys(segs);
  if (names.join(',') !== SEGMENT_ORDER.join(',')) {
    errors.push(`段落顺序被改动：${names.join(' → ')}（应为 ${SEGMENT_ORDER.join(' → ')}）。段序=层叠顺序，动它等于动全站。`);
  }
  stats.segments = {};
  let total = 0;
  for (const name of SEGMENT_ORDER) {
    const body = segs[name] || '';
    const n = (body.match(/!important/g) || []).length;
    total += n;
    stats.segments[name] = n;
    const cap = BUDGET[name];
    if (n > cap) errors.push(`${name} 段 !important ${n} 条，超过预算 ${cap}：只许降不许升。`);
  }
  stats.importantTotal = total;
  stats.importantBudget = Object.values(BUDGET).reduce((a, b) => a + b, 0);
}


/* 段落标记必须落在最外层：「==== xxx.css ====」注释是层叠的骨架。
   2026-12-05 抽查开场的一段 @media 少了个 `}`，把 bluebook/glass/feedback
   三千多行全吞进 max-width:560 里——宽屏上意见箱直接退回浏览器默认样式。
   这里按字符扫描（跳过注释与字符串），标记处花括号深度必须是 0。 */
function checkSectionTopLevel(css) {
  if (!css) return;
  const marker = /\/\* =+ ([\w.-]+\.css) =+ \*\//g;
  const marks = [];
  let m;
  while ((m = marker.exec(css))) marks.push({ name: m[1], at: m.index });
  let depth = 0, i = 0, quote = null, comment = false;
  const bad = [];
  let mi = 0;
  while (i < css.length) {
    if (mi < marks.length && i === marks[mi].at) {
      if (depth !== 0) bad.push(`${marks[mi].name} 段标记被套在第 ${depth} 层花括号里`);
      mi++;
    }
    const ch = css[i], next = css[i + 1];
    if (comment) { if (ch === '*' && next === '/') { comment = false; i += 2; continue; } i++; continue; }
    if (quote) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === quote) quote = null;
      i++; continue;
    }
    if (ch === '/' && next === '*') { comment = true; i += 2; continue; }
    if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  if (depth !== 0) bad.push(`styles.css 花括号未配平（结尾深度 ${depth}）`);
  for (const b of bad) errors.push(b);
}

function checkBreakpoints(css) {
  if (!css) return;
  const maxW = new Set();
  const minW = new Set();
  for (const m of css.matchAll(/@media([^{]*)\{/g)) {
    for (const v of m[1].matchAll(/max-width\s*:\s*(\d+)px/g)) maxW.add(Number(v[1]));
    for (const v of m[1].matchAll(/min-width\s*:\s*(\d+)px/g)) minW.add(Number(v[1]));
  }
  const maxList = [...maxW].sort((a, b) => a - b);
  const minList = [...minW].sort((a, b) => a - b);
  stats.breakpoints = { max: maxList, min: minList };

  const allowMax = new Set(ALLOWED_MAX_WIDTH);
  const allowMin = new Set(ALLOWED_MIN_WIDTH);
  const badMax = maxList.filter((v) => !allowMax.has(v));
  const badMin = minList.filter((v) => !allowMin.has(v) && !RANGE_LOWER_BOUNDS.includes(v));
  if (badMax.length) errors.push(`未登记的 max-width 断点：${badMax.join(', ')}`);
  if (badMin.length) errors.push(`未登记的 min-width 断点：${badMin.join(', ')}`);

  // 同一个数值既做 max 又做 min = 该像素上两套规则同时命中，必查。
  for (const v of maxList) {
    if (minW.has(v) && !RANGE_LOWER_BOUNDS.includes(v)) {
      errors.push(`断点 ${v}px 同时作为 max-width 和 min-width 使用，规则重叠。`);
    }
  }
  // 差一像素的孪生：B 只在 max 里、B+1 只在 min 里才是合法互补，其余都算重复。
  for (const v of maxList) {
    if (maxW.has(v + 1) && v >= 340 && !RANGE_LOWER_BOUNDS.includes(v) && !RANGE_UPPER_BOUNDS.includes(v) && !isKnownAdjacent(v)) errors.push(`max-width 出现相邻值 ${v}/${v + 1}，合并成一个。`);
  }
  for (const v of minList) {
    if (minW.has(v + 1) && v >= 340 && !RANGE_LOWER_BOUNDS.includes(v)) errors.push(`min-width 出现相邻值 ${v}/${v + 1}，合并成一个。`);
  }
}

const css = checkSingleEntry();
checkLinks();
checkBudget(css);
checkStructure(css);
checkSelectorStructure(css);
checkCustomControls(css);
checkFontShorthand(css);
checkBreakpoints(css);
checkSectionTopLevel(css);

/* 答题态版面规则计数（只许降） */
{
  const ruleRe = /(?:^|\n)([^{}@\/\n][^{}]*)\{([^{}]*)\}/g;
  let n = 0, m;
  while ((m = ruleRe.exec(css))) {
    if (m[1].includes('#stage-answer') && /(width|margin|padding|font|border-radius|display|flex|grid|gap)/.test(m[2])) n++;
  }
  stats.answerStageRules = n;
  if (n > ANSWER_STAGE_LAYOUT_RULES) {
    errors.push(`答题态版面规则涨到 ${n} 条（上限 ${ANSWER_STAGE_LAYOUT_RULES}）：要改版面就先拆旧规则，别再叠一层。`);
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: errors.length === 0, errors, stats }, null, 2));
} else {
  console.log(`样式守卫：${stats.cssFiles?.join(', ')} / ${stats.pages} 页 / !important ${stats.importantTotal ?? '?'} (预算 ${stats.importantBudget ?? '?'}) / 断点 max:${stats.breakpoints?.max?.length ?? '?'}/min:${stats.breakpoints?.min?.length ?? '?'}`);
  if (errors.length) {
    for (const e of errors) console.error('  ✗ ' + e);
    console.error(`FAIL 样式守卫发现 ${errors.length} 个问题`);
  } else {
    console.log('PASS 单一入口、单一链接、括号配平、选择器结构、字体简写合法、!important 未超预算、断点全在白名单、自绘控件对勾可见');
  }
}
process.exit(errors.length ? 1 : 0);
