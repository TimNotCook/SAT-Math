/* =========================================================================
   TD_ANALYSIS — 仅依靠用户填入的答案（所选选项字母 / 填空数值）精确归因错因，
   并给出针对性改进方向。不调用任何外部模型：全部由所选答案与正确答案的
   数值关系、方程结构、题型板块规则本地推断。

   API:
     TD_ANALYSIS.analyze(q, given, text)
       q     题库记录（type/answer/section/topic/image…）
       given 用户填入的答案（MCQ 为字母，grid 为数值字符串）
       text  可选，window.TD_TEXT[q.id]（stem / choices）；缺省自动读取全局
       返回 { type, title, cause, fix }
     TD_ANALYSIS.aggregate(detail, bank, text)
       成绩明细数组（scoreSession 产物）→ 按错因类型聚合
       返回 [{ type, label, count, ids, fix }]，按次数降序
   ========================================================================= */
(function () {
  'use strict';

  /* ---------- 基础解析 ---------- */
  function num(s) {
    s = String(s == null ? '' : s).trim().replace(/[−–]/g, '-').replace(/,/g, '');
    var f = /^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/.exec(s);
    if (f && +f[2]) return +f[1] / +f[2];
    return /^-?\d+(\.\d+)?$/.test(s) ? +s : null;
  }
  /* 提取字符串中出现的全部数字（含分数），供关系比对 */
  function nums(s) {
    var out = [], re = /-?\d+(?:\.\d+)?(?:\s*\/\s*-?\d+(?:\.\d+)?)?/g, m;
    while ((m = re.exec(String(s == null ? '' : s)))) {
      var v = m[0], f = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(v);
      out.push(f ? +f[1] / +f[2] : +v);
    }
    return out;
  }
  /* 错因文案里的数字：题库 value 常见 22.333333333333332 这类浮点，
     直接拼进句子会印出十六位小数。整数原样，非整数最多两位小数。 */
  function fmtNum(v) {
    var n = typeof v === 'number' ? v : Number(v);
    if (typeof v === 'string' && v.trim() === '') return '';
    if (!isFinite(n)) return String(v == null ? '' : v);
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    return n.toFixed(2).replace(/\.?0+$/, '');
  }
  /* 展示正确答案时优先用题库的精确写法（67/3），没有才退回 value 的格式化值。 */
  function showValue(q, correct) {
    var c = String(correct == null ? '' : correct).trim();
    return c || (q && q.value != null ? fmtNum(q.value) : '');
  }
  function choiceText(q, L, text) {
    var e = text || (window.TD_TEXT || {})[q.id] || {};
    var v = (e.choices && e.choices[L]) || (q.choices && q.choices[L]);
    return v ? String(v) : '';
  }
  function near(a, b, rel) {
    return b !== 0 && Math.abs(a - b) / Math.abs(b) <= (rel || 0.08);
  }
  function ratioOf(a, b) { return b ? a / b : NaN; }

  /* ---------- 错误类型自查步骤：这类错下次怎么防 ---------- */
  var TYPE_FIX = {
    sign: '①移项、去括号、两边同乘负数时逐项变号；②解出后先查正负号，再代回原式验证两边相等。',
    reciprocal: '①先写清谁是分子谁是分母；②比例式交叉相乘 a/b=c/d → ad=bc，不换位；③斜率 m=Δy/Δx，别把横、纵坐标增量弄反。',
    factor: '①先确认是不是百分比（×100）、单位换算（×10/×1000）或缩放；②面积是边长的平方关系，别只乘一次；③换算前后各写一遍对照。',
    precision: '①草稿上分步写，中间不提前舍入；②最后一步再按题目要求处理小数；③把得数代回原题反推一遍。',
    format: '填空题只填数值或分数：整数直接写，分数写成 a/b，不带单位、汉字或多余空格。',
    eqStruct: '①把两边整理成标准式（y=mx+b 或原式形式）；②逐项核对斜率、截距、指数、底数；③代入已知点反解未知项。',
    concept: '①把题目条件逐条翻译成式子；②套对应公式并写出每一步变形；③结果代回原题检验，别只凭估算选答案。'
  };

  /* ---------- 板块练习建议库（按 section 前缀精确匹配；专项细分在前，大类在后） ---------- */
  var FIX_LIB = [
    { re: /^1\.7\.T1/, fix: '「解的个数」专项：两式化标准式后比斜率与截距——斜率不同唯一解，斜率同截距同无穷解，斜率同截距不同无解；含参数要分情况讨论。' },
    { re: /^1\.7\.T2/, fix: '一元方程专项：去分母 → 移项合并 → 求解，每步写清楚，解完代回原式。' },
    { re: /^1\.7\.T3/, fix: '两点定直线专项：m=Δy/Δx，代一个点求 b，画出来核对再选。' },
    { re: /^1\.7\.T4/, fix: '线性关系典型题：先读懂量与量的对应关系，设未知数列式，代入验证。' },
    { re: /^1\.7\.T5/, fix: '线性不等式专项：先写等式找边界，再判增减方向，端点是否包含单独验证。' },
    { re: /^1\.1/, fix: '图像题：先写成 y=mx+b，在图上找两个格点算 m=Δy/Δx，再代点求 b，逐项排除，不要目测估计。' },
    { re: /^1\.2/, fix: '一元方程：把所求量整体设为 v，去分母逐项乘到，移项必变号，解完代回原式。' },
    { re: /^1\.3/, fix: '线性模型：斜率是单位变化量、截距是初始值，结合题意解释后再选。' },
    { re: /^1\.4/, fix: '应用题：先设两个未知数，写清两句等量关系列方程组，加减消元后回代。' },
    { re: /^1\.5/, fix: '阴影区域与不等式：先定边界直线，再用原点试出满足不等式的一侧，端点看虚实圈。' },
    { re: /^1\.6/, fix: '绝对值方程：|A|=B 拆成 A=B 和 A=−B 两解，分别验根，别漏解。' },
    { re: /^2\.1/, fix: '比率与百分比：分清部分与总体，百分比=部分/总体×100%，先统一单位再算。' },
    { re: /^2\.2/, fix: '散点图：先读坐标轴刻度与单位，看整体趋势方向与强弱，离群点单独看。' },
    { re: /^2\.3/, fix: '线性与指数：每步加固定值是线性，每步乘固定倍是指数，别混；指数先找增长率底数。' },
    { re: /^2\.4/, fix: '概率：列全所有等可能结果，概率=有利结果/总数，分清放回与不放回。' },
    { re: /^2\.5/, fix: '统计量：先看清问的是均值、中位数、众数还是极差，再动手算。' },
    { re: /^2\.6/, fix: '抽样：样本要随机且能代表总体，结论只能外推到同类人群。' },
    { re: /^2\.7/, fix: '误差范围：结论落在估计值上下误差区间内表述，别超出范围。' },
    { re: /^3\.6/, fix: '高等数学专项：先辨认题型（二次 / 因式 / 有理式 / 变换），写出完整变形过程，结果代回检验。' },
    { re: /^3\.1/, fix: '多项式运算：按分配律逐项相乘，合并同类项，特别核对一次项与常数项。' },
    { re: /^3\.2/, fix: '二次 / 根式 / 分式方程：求根公式写全，增根代回检验，别漏负根。' },
    { re: /^3\.3/, fix: '二次函数图像：先定开口与顶点，代入定点求参数，留意判别式。' },
    { re: /^3\.4/, fix: '函数记号：f(a) 就是把 x 换成 a 代入；变换题先写原函数再做平移。' },
    { re: /^3\.5/, fix: '非线性建模：先定类型（二次 / 指数），代入定点求参数，注意定义域。' },
    { re: /^3\./, fix: '先确定函数类型，代入定点求参数，注意定义域与符号。' },
    { re: /^4\.1/, fix: '平行线与垂直：标出同位角、内错角、对顶角，先找相等关系再算角。' },
    { re: /^4\.2/, fix: '相似三角形：找对应角相等、对应边成比例，写清对应关系再列比例式。' },
    { re: /^4\.3/, fix: '面积与体积：公式写对，单位先统一，半径、边长别代错。' },
    { re: /^4\.4/, fix: '三角函数与单位圆：先定象限与符号，特殊角值记熟，分清角度与弧度。' },
    { re: /^4\./, fix: '把已知量标在图上，确认对应边与角后套公式，先统一单位。' }
  ];
  /* 2.7 专项下各 Topic 主题不同（T17 比率 / T18 百分比 / T19 分布 / T20 散点 /
     T21 概率 / T22 误差范围 / T23 论断评估）。只按 section 前缀 2.7 一刀切，会把
     概率题套上「误差范围」建议。先按 section 里的 T<编号> 精确匹配，再退回大类正则。 */
  var TOPIC_FIX = {
    '17': '比率、比例与单位换算：分清部分与总体，先统一单位，比例式交叉相乘 a/b=c/d → ad=bc。',
    '18': '百分比：百分比 = 部分/总体 × 100%，先确认基准量是谁，别把小数直接当成百分比。',
    '19': '分布与集中、离散度：先看清问的是均值、中位数、众数还是极差，按频数展开后再算。',
    '20': '散点图与模型：先读坐标轴刻度与单位，看整体趋势方向，离群点单独看。',
    '21': '概率与条件概率：概率 = 有利结果/总数，先列全等可能结果，分清放回与不放回、条件范围。',
    '22': '样本推断与误差范围：结论只能说总体均值落在估计值上下误差区间内，别超出范围。',
    '23': '统计论断评估：核对样本是否随机、能否代表总体，结论只外推到同类人群。'
  };
  function sectionFix(section, topic, stem) {
    var s = String(section || '');
    var t = String(topic || '') + ' ' + String(stem || '');
    var tm = /\.T(\d+)/.exec(s);
    if (tm && TOPIC_FIX[tm[1]]) return TOPIC_FIX[tm[1]];
    for (var i = 0; i < FIX_LIB.length; i++) if (FIX_LIB[i].re.test(s)) return FIX_LIB[i].fix;
    if (/斜率|截距|图像|直线/.test(t)) return '先写成 y=mx+b，对照图上两点求斜率和截距。';
    if (/百分比|比例|分数|比率/.test(t)) return '设基准量为 1，写清谁比谁，交叉相乘不跳步。';
    if (/几何|三角形|圆|角度|面积|体积/.test(t)) return '把已知量标在图上，确认对应关系后套公式，注意单位。';
    return '重练该知识点时写出完整步骤，结果代回原题检验，不要只凭估算选答案。';
  }
  /* 组合：错误类型自查步骤 + 本板块练习建议。
     题库有专属 hint（本题逐步解法）时，直接用 hint，不再套板块通用套话。 */
  function compose(type, section, topic, stem) {
    var s = sectionFix(section, topic, stem);
    return TYPE_FIX[type] ? TYPE_FIX[type].replace(/。\s*$/, '') + '；' + s : s;
  }
  function fixFor(q, type, section, topic, stem) {
    var h = String((q && q.hint) || '').trim();
    return h || compose(type, section, topic, stem);
  }

  /* ---------- 方程结构拆解（y=mx+b / 指数模型） ---------- */
  function eqParts(s) {
    s = String(s || '').replace(/\s+/g, '');
    var res = { m: null, b: null, exp: null, base: null, hasEq: s.indexOf('=') >= 0 };
    if (!res.hasEq) return res;
    var rhs = s.split('=').pop();
    var mM = rhs.match(/(-?\d*\.?\d*)\s*x/);
    if (mM) {
      var raw = mM[1];
      res.m = raw === '' || raw === '+' ? 1 : raw === '-' ? -1 : parseFloat(raw);
    }
    /* 常数项：rhs 中不依附于 x 的数字（可能在 x 前或后）；分数常数不参与数值比较 */
    var allNums = rhs.match(/[+-]?\d+\.?\d*(?:\/\d+\.?\d*)?/g) || [];
    allNums.forEach(function (v) {
      if (!/x/.test(v) && !/\//.test(v)) res.b = parseFloat(v);
    });
    /* 指数只在出现 ^ / 上标时提取，避免把普通尾数误判成指数 */
    if (/\^|ⁿ|²|³/.test(rhs)) {
      var eM = rhs.match(/\^?\{?([\dqxyz/]+)\}?$/);
      if (eM) res.exp = eM[1];
    }
    var baseM = rhs.match(/\(([\d.]+)\)/);
    if (baseM) res.base = parseFloat(baseM[1]);
    return res;
  }

  /* ---------- 英文模式：错因说明整段换成英文 ----------
     中文分支一字不动（错题回顾页是冻结区，中文文案不能被改），
     这里只在 lang=en 时把 analyze 产出的 cause/fix 换掉。
     标题由 i18n 的字典负责，不在这里重复。 */
  function isEn() {
    var w = typeof window !== 'undefined' ? window : globalThis;
    try {
      var i = w.TDI18n;
      if (i && typeof i.get === 'function') return i.get() === 'en';
    } catch (e) { }
    try {
      var ls = w.localStorage && w.localStorage.getItem('tdsat_lang');
      if (ls) return String(ls).toLowerCase().indexOf('en') === 0;
    } catch (e) { }
    try {
      return /^en/.test(String(w.document.documentElement.getAttribute('lang') || '').toLowerCase());
    } catch (e) { return false; }
  }

  /* 类型级改进建议的英文版，和 TYPE_FIX 一一对应 */
  var TYPE_FIX_EN = {
    sign: 'Flip every sign when moving terms, dropping parentheses, or multiplying/dividing by a negative; then plug the result back in and confirm both sides match.',
    reciprocal: 'Decide clearly which value is the numerator and which is the denominator; for proportions cross-multiply a/b=c/d into ad=bc; slope is rise over run, so keep Δy on top.',
    factor: 'Check whether the slip is a percentage (×100), a unit conversion (×10/×1000), or a scale factor; area scales with the square of the side length.',
    precision: 'Work step by step and do not round early; round only at the final step as the question asks, then plug the answer back in.',
    format: 'Fill-ins accept only a number or a fraction: integers as is, fractions as a/b — no units, words, or extra spaces.',
    eqStruct: 'Rewrite both sides in standard form (y=mx+b or the original structure), check slope/intercept/base/exponent term by term, and substitute a known point to solve the unknown.',
    concept: 'Translate each condition into an equation, apply the matching formula with every transformation written out, and plug the result back in instead of guessing.'
  };

  /* 按中文标题前缀匹配，返回 [英文 cause, 英文 fix]；没有匹配就返回 null 走原文。
     标题的后半截是 topic，不参与匹配。 */
  function enText(title, q, given, text) {
    var t = String(title || '');
    var correct = String(q.answer == null ? (q.value == null ? '' : fmtNum(q.value)) : q.answer).trim();
    var gt = given ? choiceText(q, given, text) : '';
    var ct = correct ? choiceText(q, correct, text) : '';
    var chosen = given + (gt ? ' (' + gt + ')' : '');
    var right = correct + (ct ? ' (' + ct + ')' : '');
    function p(pfx) { return t.indexOf(pfx) === 0; }

    if (p('未作答 · 时间分配')) return [
      'No answer was recorded — the item was likely skipped, or earlier questions used up the allotted time.',
      'Spend the first 10 seconds deciding whether to commit; if there is no path after 90 seconds, flag it and move on.'];
    if (p('作答格式或数值转换')) return [
      'Your input was “' + given + '”. Fill-ins accept only a number or a fraction (e.g., 12 or 3/4) — remove units, words, or stray spaces.',
      'Use the form the question asks for: integer, decimal, or fraction a/b — no units or words.'];
    if (p('符号判断错误')) return [
      'Your value has the opposite sign of the correct answer — a sign flip slipped when moving terms, dropping parentheses, or setting the direction.',
      TYPE_FIX_EN.sign];
    if (p('倒数或比例关系混淆') || p('倒数关系混淆')) return [
      'Your value is the reciprocal of the correct answer — the numerator and denominator got swapped.',
      TYPE_FIX_EN.reciprocal];
    if (p('倍数 / 单位换算错误')) return [
      'Your answer differs from the correct one by a factor (often ×2, ×10, ×100, or ×0.1) — common with percentages, scaling, or unit conversion.',
      TYPE_FIX_EN.factor];
    if (p('计算精度 / 算术失误')) return [
      'Your value is close but misses the grading tolerance — rounding happened mid-way, or the last arithmetic step slipped.',
      TYPE_FIX_EN.precision];
    if (p('整体符号 / 移项错误')) return [
      'Both the slope and the intercept signs are flipped — signs slipped when moving terms or multiplying both sides.',
      'When multiplying both sides by a negative, flip every term; after rewriting as y=mx+b, check each sign.'];
    if (p('斜率符号错误')) return [
      'The intercept is right but the slope sign is flipped — check the rise/fall direction or the coefficient sign.',
      'Read the slope sign off the graph, then substitute a point to confirm the coefficient.'];
    if (p('截距符号错误')) return [
      'The slope is right but the intercept sign is flipped — the constant term was not negated when moved.',
      'A constant term changes sign when moved; check the y-intercept by substituting x=0.'];
    if (p('截距计算错误')) return [
      'The slope matches but the intercept is wrong — a known point was not substituted to solve for b.',
      'Once the slope is set, substitute the known point into y=mx+b and solve for b.'];
    if (p('斜率计算错误')) return [
      'The intercept matches but the slope is wrong — the rise over run was flipped or miscounted.',
      'Slope m=Δy/Δx — use two clear points on the graph and keep rise over run.'];
    if (p('指数 / 变量位置混淆')) return [
      'The exponent or the variable position got swapped (e.g., q/4 written as 4q, x⁴ as 4^x).',
      'Check base, exponent, and variable position term by term; keep the period out of the exponent numerator.'];
    if (p('增长率底数 / 周期换算错误')) return [
      'The base or the period conversion is off (e.g., annual vs. quarterly rate, or the exponent period).',
      'Unify the time unit first: an annual rate becomes a per-period rate via (1+r)^(periods) — do not just change the base.'];
    if (p('方程形式判断错误')) return [
      'Your expression has a different structure: slope, intercept, base, or exponent does not line up with the correct one.',
      TYPE_FIX_EN.eqStruct];
    if (p('图像对应关系判断错误')) return [
      'This item has a figure; the choices differ in ways you can only see by matching them against the graph, not by reading the text.',
      'Mark intercepts, intersections, and the trend on scratch paper, narrow the choices, then pick — do not go by memory.'];
    if (p('计算或公式应用错误')) return [
      'Your value (' + given + ') does not match the correct answer (' + showValue(q, correct) + ') — the conditions were translated or the formula applied incorrectly.',
      TYPE_FIX_EN.concept];
    if (p('数值判断错误')) return [
      'You chose ' + chosen + '; the correct answer is ' + right + '. The conditions were translated or the formula applied incorrectly.',
      TYPE_FIX_EN.concept];
    if (p('概念判断错误')) return [
      'You chose ' + chosen + '; the correct answer is ' + right + '. The conditions behind this concept were not fully worked out.',
      TYPE_FIX_EN.concept];
    return null;
  }

  /* ---------- 主分析 ---------- */
  /* 对外入口：中文结果照旧，英文模式只替换 cause/fix 两段说明。 */
  function analyze(q, given, text) {
    var r = analyzeZh(q, given, text);
    if (r && isEn()) {
      var id = (q || {}).id;
      var textObj = text || (window.TD_TEXT || {})[id] || {};
      var givenStr = (given == null || typeof given === 'object' || typeof given === 'function')
        ? '' : String(given).trim();
      var en = enText(r.title, q || {}, givenStr, textObj);
      if (en) { r.cause = en[0]; r.fix = en[1]; }
    }
    return r;
  }

  function analyzeZh(q, given, text) {
    q = q || {};
    /* 成绩记录/云端合并里的作答可能是对象或数组：String({}) 会得到
       "[object Object]"，被误判成「写了答案但概念没掌握」，而结果页显示的是空答案。
       对象一律按未作答处理，和 safeText 的展示口径保持一致。 */
    given = (given == null || typeof given === 'object' || typeof given === 'function') ? '' : String(given).trim();
    text = text || (window.TD_TEXT || {})[q.id] || {};
    var correct = String(q.answer == null ? '' : q.answer).trim();
    /* 题库 topic 常带「· 第 3 题」/「· Question 3」的逐题尾巴；错因标题里
       再拼一次题号只是噪音，且 320 宽会把标题换行成三行。先剥掉。 */
    var topic = String(q.topic || '').replace(/\s*·\s*(?:Question|第)\s*\d+\s*(?:题)?$/i, ''),
        section = String(q.section || ''), stem = String(text.stem || q.stem || '');

    /* 未作答 */
    if (!given) {
      return { type: 'blank', title: '未作答 · 时间分配',
        cause: '本次没有留下答案。可能是耗时过长被跳过，或前面题占用了时间。',
        fix: '每题先花 10 秒判取舍：超过 90 秒没思路先标记跳过，留时间给会做的题。' };
    }

    /* ---- 填空题（grid） ---- */
    if (q.type === 'grid') {
      var a = num(given), b = num(q.value != null ? q.value : correct);
      if (a === null || b === null) {
        return { type: 'format', title: '作答格式或数值转换',
          cause: '你的填写是「' + given + '」。填空题只接受数值或分数（如 12、3/4），检查是否混入文字、符号或多余空格。',
          fix: '按题目要求的形式填写：整数 / 小数 / 分数；分数写成 a/b，不要带单位文字。' };
      }
      if (Math.abs(a + b) <= Math.max(1e-4, Math.abs(b) * 1e-4) && Math.abs(a - b) > Math.max(1e-3, Math.abs(b) * 1e-3)) {
        return { type: 'sign', title: '符号判断错误',
          cause: '数值绝对值接近，但正负号相反。移项、去括号或定斜率方向时符号搞错了。',
          fix: fixFor(q, 'sign', section, topic, stem) };
      }
      if (b && Math.abs(a - 1 / b) <= Math.max(1e-3, Math.abs(1 / b) * 1e-3)) {
        return { type: 'reciprocal', title: '倒数或比例关系混淆',
          cause: '你的数值接近正确答案的倒数，分子分母搞反了。',
          fix: fixFor(q, 'reciprocal', section, topic, stem) };
      }
      var r = ratioOf(a, b);
      if (b && [2, 10, 100, 0.5, 0.1, 0.01].some(function (k) { return Math.abs(r - k) < 0.03; })) {
        return { type: 'factor', title: '倍数 / 单位换算错误',
          cause: '你的答案与正确答案约相差 ' + (Math.abs(r) > 1 ? fmtNum(Math.abs(r)) : (1 / Math.abs(r)).toFixed(1)) + ' 倍，常见于百分比、缩放或单位换算。',
          fix: fixFor(q, 'factor', section, topic, stem) };
      }
      if (near(a, b, 0.08)) {
        return { type: 'precision', title: '计算精度 / 算术失误',
          cause: '数值接近但不满足判分精度，中间步骤舍入或最后一步算错。',
          fix: fixFor(q, 'precision', section, topic, stem) };
      }
      return { type: 'concept', title: '计算或公式应用错误 · ' + topic,
        cause: '你的数值（' + given + '）与正确答案（' + showValue(q, correct) + '）不一致，条件转化或公式用错。',
        fix: fixFor(q, 'concept', section, topic, stem) };
    }

    /* ---- 选择题（mcq） ---- */
    var gt = choiceText(q, given, text), ct = choiceText(q, correct, text);
    var gn = nums(gt), cn = nums(ct);

    /* 图像 / 图表题：题库注册了几何图或裁剪图的题，选项差异要对照图判断，
       先于数值与方程比对拦截（q.image 只是占位路径，不能作为图题依据） */
    var regFig = window.TD_FIG_SPECS && window.TD_FIG_SPECS[q.id];
    if (regFig) {
      return { type: 'graph', title: '图像对应关系判断错误',
        cause: '这题配有图形 / 图表，选项之间的差异要对照图才能看出来，光看文字比对不出。',
        fix: '在草稿上标出截距、交点与增减趋势，先缩小范围再选，别凭印象。' };
    }

    /* 方程形式选项：先做结构比对 */
    if (ct.indexOf('=') >= 0 && gt.indexOf('=') >= 0) {
      var A = eqParts(gt), B = eqParts(ct);
      if (A.m != null && B.m != null && A.b != null && B.b != null) {
        var mSign = Math.sign(A.m) !== Math.sign(B.m), bSign = Math.sign(A.b) !== Math.sign(B.b);
        if (mSign && bSign) return { type: 'sign', title: '整体符号 / 移项错误',
          cause: '你选的式子斜率与截距符号都反了，移项或两边同乘时符号处理有误。',
          fix: '两边同乘负数记得逐项变号；写成 y=mx+b 后逐项核对符号。' };
        if (mSign) return { type: 'sign', title: '斜率符号错误',
          cause: '截距对但斜率符号反了：增减方向判断或系数符号搞错。',
          fix: '先看图像升降定斜率正负，再代入点核对系数。' };
        if (bSign) return { type: 'sign', title: '截距符号错误',
          cause: '斜率对但截距符号反了，常数项移项时没变号。',
          fix: '常数项移项必须变号；代 x=0 读 y 截距复核。' };
        if (A.m === B.m && A.b !== B.b) return { type: 'eqStruct', title: '截距计算错误',
          cause: '斜率对得上，但常数项（截距）求错：没有把已知点代入式中解出 b。',
          fix: '斜率确定后，把已知点代入 y=mx+b，反解出截距 b。' };
        if (A.b === B.b && A.m !== B.m) return { type: 'eqStruct', title: '斜率计算错误',
          cause: '截距对但斜率求错：两点纵坐标差除以横坐标差算反或算错。',
          fix: '斜率 m=Δy/Δx，用图上两个明确的点计算，别把分子分母弄反。' };
      }
      if (A.exp && B.exp && A.exp !== B.exp) return { type: 'eqStruct', title: '指数 / 变量位置混淆',
        cause: '指数位置或变量代换搞反了（如 q/4 写成 4q、x⁴ 写成 4^x）。',
        fix: '对照题意逐项核对底数、指数与变量位置，别把周期写进指数分子。' };
      if (A.base != null && B.base != null && Math.abs(A.base - B.base) > 1e-6) return { type: 'eqStruct', title: '增长率底数 / 周期换算错误',
        cause: '增长模型的底数或周期换算有误（如年利率与季度利率、指数周期）。',
        fix: '先统一时间单位，年利率拆成每期利率：(1+r)^(期数)，别直接改底数。' };
      return { type: 'eqStruct', title: '方程形式判断错误 · ' + topic,
        cause: '你选的式子与正确式结构不同：斜率、截距、底数或指数有一项对不上。',
        fix: fixFor(q, 'eqStruct', section, topic, stem) };
    }

    /* 纯数值选项：关系比对（选项必须整体是数字，避免「图1/图2」这类编号被误算） */
    var pureNum = function (s) { return /^[−\-\u2013\d\s./()]+$/.test(String(s == null ? '' : s).trim()); };
    if (gn.length && cn.length && pureNum(gt) && pureNum(ct)) {
      var g0 = gn[0], c0 = cn[0];
      if (c0 !== 0 && Math.abs(g0 + c0) <= Math.max(1e-6, Math.abs(c0) * 1e-6) && Math.abs(g0 - c0) > 1e-6) {
        return { type: 'sign', title: '符号判断错误',
          cause: '你选的数值与正确选项符号相反，移项 / 去括号 / 定方向时变号出错。',
          fix: fixFor(q, 'sign', section, topic, stem) };
      }
      if (c0 && Math.abs(g0 - 1 / c0) <= Math.max(1e-3, Math.abs(1 / c0) * 1e-3)) {
        return { type: 'reciprocal', title: '倒数关系混淆',
          cause: '你选的数值是正确选项的倒数，分子分母搞反了。',
          fix: fixFor(q, 'reciprocal', section, topic, stem) };
      }
      var rr = ratioOf(g0, c0);
      if (c0 && [2, 10, 100, 0.5, 0.1, 0.01].some(function (k) { return Math.abs(rr - k) < 0.03; })) {
        return { type: 'factor', title: '倍数 / 单位换算错误',
          cause: '你的答案与正确答案约相差 ' + (Math.abs(rr) > 1 ? fmtNum(Math.abs(rr)) : (1 / Math.abs(rr)).toFixed(1)) + ' 倍。',
          fix: fixFor(q, 'factor', section, topic, stem) };
      }
      if (near(g0, c0, 0.08)) {
        return { type: 'precision', title: '计算精度 / 算术失误',
          cause: '数值接近但选错，中间一步算术或舍入出了错。',
          fix: fixFor(q, 'precision', section, topic, stem) };
      }
      return { type: 'concept', title: '数值判断错误 · ' + topic,
        cause: '你选 ' + given + (gt ? '（' + gt + '）' : '') + '，正确是 ' + correct + (ct ? '（' + ct + '）' : '') + '，条件转化或公式应用有误。',
        fix: fixFor(q, 'concept', section, topic, stem) };
    }

    /* 定性选项（解的个数 / I、II、III 等）：概念未到位 */
    return { type: 'concept', title: '概念判断错误 · ' + topic,
      cause: '你选 ' + given + (gt ? '（' + gt + '）' : '') + '，正确是 ' + correct + (ct ? '（' + ct + '）' : '') + '，该知识点的条件关系没有理清。',
      fix: fixFor(q, 'concept', section, topic, stem) };
  }

  /* ---------- 聚合：本次错题按错因类型分组 ---------- */
  var TYPE_LABEL = {
    sign: '符号判断错误', reciprocal: '倒数 / 比例混淆', factor: '倍数与单位换算',
    precision: '计算精度 / 算术失误', eqStruct: '方程形式判断', concept: '知识点概念未掌握',
    graph: '图像对应关系', blank: '未作答 / 时间分配', format: '作答格式', generic: '条件转化失误'
  };
  function flagKey(v){ return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isRightFlag(v){ v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  function aggregate(detail, bank, text) {
    bank = bank || (window.TD_BANK && window.TD_BANK.questions) || [];
    text = text || window.TD_TEXT || {};
    var groups = {};
    (detail || []).forEach(function (d) {
      if (isRightFlag(d.correct)) return;
      var q = d.q || bank.find(function (x) { return x.id === d.id; }) || d;
      var a = analyze(q, d.given, text[q.id]);
      var g = groups[a.type] || (groups[a.type] = { type: a.type, label: TYPE_LABEL[a.type] || a.type, count: 0, ids: [], fix: a.fix });
      g.count++; g.ids.push(d.id || q.id);
    });
    return Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return b.count - a.count; });
  }

  window.TD_ANALYSIS = { analyze: analyze, aggregate: aggregate, TYPE_LABEL: TYPE_LABEL };
})();
