/* TD SAT Math · Exam Suite engine
   Independent page / independent storage. The original index.html + app.js +
   question bank are READ ONLY. Nothing in this file writes tdsat_state_v1. */
(function () {
  'use strict';
  let BANK = window.TD_BANK.questions;
  const UNITS = window.TD_BANK.units, C = window.TD_EXAM_CORE, O = C.OFFICIAL;
  /* 源码直开/开发兜底会在 bank-loader 之后整块替换 window.TD_BANK；
     如果这里死抓着旧数组，按需加载完成后新题永远进不了卷。 */
  function syncBank() {
    try {
      var next = window.TD_BANK && window.TD_BANK.questions;
      if (Array.isArray(next) && next !== BANK) BANK = next;
    } catch (e) {}
  }
  /* 本文件自带的钳制工具：以前这里裸调 clamp()，而全站根本没定义它，
     IIFE 第 52 行就抛 ReferenceError，后面 btnStart 解禁那行永远到不了，
     模考页表现成「按钮灰着点不动、开场卡歪」。工具放本文件内，别再依赖外部。 */
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byId = id => BANK.find(q => q.id === id);
  /* Choice letters for a question. Source is the text-layer choices object
     (its keys, e.g. A/B/C/D). Falls back to the standard four letters so a
     question with an empty/incomplete text layer still renders clickable
     options instead of throwing (the old `O.choices` reference was undefined). */
  const optLetters = id => {
    const c = (window.TD_TEXT || {})[id], ch = (c && c.choices) || {};
    /* 题库里有 4 道题的 choices 键序是乱的（A/B/D/C），按字母排序后再渲染，
       否则选项会显示成 A、B、D、C，学生按位置对答案必错。 */
    const ks = Object.keys(ch).sort();
    return ks.length ? ks : ['A', 'B', 'C', 'D'];
  };
  /* 填空答案的唯一清洗口径：只留数字、一个小数点、一个斜杠、首位负号。
     作答页、多空题、复查页必须共用，避免复查页把 "5 meters"/"1,000" 原样落库。 */
  const capGridText = v => {
    const neg = v.charAt(0) === '-' ? '-' : '';
    const body = (neg ? v.slice(1) : v).replace(/[^0-9./]/g, '').slice(0, 5);
    return neg + body;
  };
  const gridTextOk = s => /^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/.test(s);
  /* 官方 SPR 的 Answer Preview：纯展示层，把当前输入按同一套数学格式渲染，
     3/4 显示成竖分式；半截分式（如 "3/"）按纯文本兜底，绝不碰判分逻辑。 */
  const updateSprPreview = (root, val) => {
    const el = root && root.querySelector('.spr-preview-val');
    if (!el) return;
    const s = String(val == null ? '' : val).trim();
    if (!s || s === '-' || /\/$/.test(s)) { el.textContent = s; return; }
    try { el.innerHTML = (window.TD_FIG && window.TD_FIG.fmtMath) ? window.TD_FIG.fmtMath(s) : s; }
    catch (e) { el.textContent = s; }
  };
  // Bluebook-style MM:SS clock — minutes are never wrapped into hours (70 min => "70:00").
  const fmt = ms => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  /* 成绩记录也记归属：错题本会把模考/抽查里的错题算进来，不标记的话
     同一台机器换账号后，别人的卷面错题会算到当前用户头上。 */
  function ownerNow() {
    try {
      var o = (window.TD_OWNER && window.TD_OWNER.current) ? String(window.TD_OWNER.current() || '') : '';
      return o === 'guest' ? '' : o;
    } catch (e) { return ''; }
  }
  /* 会话也有主人：同一台设备换账号后，不能把上一个账号没做完的卷恢复给下一个人。
     归属模块缺失时放行（旧页面/测试桩），不能因为缺依赖把所有卷判成别人的。 */
  function mineRecord(s) {
    try {
      return !(window.TD_OWNER && typeof window.TD_OWNER.mine === 'function') || window.TD_OWNER.mine(s);
    } catch (e) { return true; }
  }
  /* 模考与单元抽查以前共用同一个会话键：先做一半模考、再点开抽查，抽查一开考就把
     模考卷覆盖掉，换回来时上一次的作答凭空消失（审计 02-009）。
     现在按模式分键，两边各自恢复各自的卷；旧版单键只作为迁移来源读取一次。 */
  const KEY_SESSION_BASE = 'tdsat_exam_suite_session_v1';
  const KEY_SESSION_LEGACY = KEY_SESSION_BASE;
  const KEY_RESULTS = 'tdsat_exam_suite_results_v1', KEY_OLD = 'tdsat_state_v1';
  const KEY_ABANDONED = 'tdsat_exam_suite_abandoned_v1';
  /* 会话本体在 IndexedDB 里，localStorage 读不到；记录页要判断「这条未做完还能不能继续」，
     只能靠这张同步可见的小卡片。只在没交卷时存在。 */
  const KEY_LIVE = 'tdsat_exam_suite_live_v1';
  /* Per-unit opt-in for the 专项练习 / 专项复习 blocks, and the previous
     paper's ids so a fresh sitting never repeats the same questions. */
  const KEY_SPECIAL = 'tdsat_exam_special_v1';
  const KEY_LAST_PAPER = 'tdsat_exam_last_paper_v1';
  const QP = new URLSearchParams(location.search);
  /* 裸链接没有 mode（手输地址、旧书签）就地按模考启动，不再先整页加载再
     location.replace('?mode=mock')——那等于把题库/CSS/脚本全下两遍。
     只有显式传了非法 mode 才纠正，避免真的进错模式。 */
  const MODE_REQUESTED = QP.get('mode') || 'mock';
  if (MODE_REQUESTED !== 'mock' && MODE_REQUESTED !== 'quiz') { location.replace('exam.html?mode=mock' + (QP.get('unit') ? '&unit=' + encodeURIComponent(QP.get('unit')) : '')); return; }
  const MODE = MODE_REQUESTED;
  if (MODE === 'mock') document.body.classList.add('is-mock');
  /* 官方模考对齐 Bluebook：强制本页界面为英文（只影响本页，不改全站偏好），
     静态 HTML 中文标签由 i18n 字典就地翻成英文，后续动态节点由 observer 补翻。 */
  if (MODE === 'mock' && window.TDI18n && typeof window.TDI18n.force === 'function') {
    window.TDI18n.force('en');
    /* 站点导航 / skip 先于本脚本渲染，强制英文后重绘一次，否则导航短标签仍留中文。 */
    if (window.TD_NAV && typeof window.TD_NAV.render === 'function') window.TD_NAV.render();
    var sk = document.getElementById('tdSkip');
    if (sk) sk.textContent = 'Skip to content';
  }
  let QUIZ_UNIT = clamp(parseInt(QP.get('unit'), 10) || 1, 1, 4);
  /* clamp 只能兜住溢出，不能把 unit=99 静默变成「最后一个单元」；
     非法单元一律回到 Unit 1，避免分享链接/旧书签把人带错单元。 */
  if (QP.get('unit') != null && !/^[1-4]$/.test(QP.get('unit'))) QUIZ_UNIT = 1;
  /* 会话键必须按「模式 + 抽查单元 + 账号」隔离：只按模式分键，Unit 1 的卷仍会被
     Unit 2 开考覆盖（同一个 quiz 桶）；没有账号后缀，换账号后还能恢复别人的卷。
     未登录仍用旧键，保持老数据与测试桩兼容；登录账号各用各的 @o<uid> 键。 */
  const KEY_SESSION_SCOPE = KEY_SESSION_BASE + '@' + String(MODE).trim().toLowerCase()
    + (MODE === 'quiz' ? '@u' + QUIZ_UNIT : '');
  const SESSION_OWNER = ownerNow();
  const KEY_SESSION = KEY_SESSION_SCOPE + (SESSION_OWNER && SESSION_OWNER !== 'guest'
    ? '@o' + encodeURIComponent(SESSION_OWNER) : '');

  const MODE_NAME = { mock: 'SAT Math 模考', quiz: '单元抽查' };
  const OFFICIAL = MODE === 'mock';               // only the official mock may use Desmos
  /* 官方模考（mock）对齐 Bluebook 真考：整套流程界面恒为英文，不跟随站点中文偏好；
     单元抽查（quiz）仍跟随用户选的界面语言。 */
  const EN_LANG = () => MODE === 'mock' || !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en');
  const MODE_NAME_EN = { mock: 'Timed SAT Math mock', quiz: 'Unit quiz' };
  const modeName = (m) => (EN_LANG() ? (MODE_NAME_EN[m] || MODE_NAME_EN.quiz) : (MODE_NAME[m] || MODE_NAME.quiz));

  /* 抽查层一律中文：成绩页/交卷页的静态英文按钮就地换掉，模考层保持英文 */
  const QUIZ_COPY = {
    'Review Missed Questions': '查看错题',
    'Take Another Test': '再测一次',
    'Weakness Report': '薄弱点报告',
    'Question-by-Question Results': '逐题结果',
    'Units to Prioritize': '优先补强',
    'All Questions': '全部题目',
    'Incorrect Only': '只看错题',
    'SCORE REPORT': '成绩报告',
    'Keep Reviewing': '返回继续答题',
    'Submit and Lock Answers': '交卷并锁定答案',
    'Directions': '考试说明',
    'Check Answers': '检查答题',
    'CHECK YOUR WORK': '检查答题',
    'Select a question number to jump back to it, or edit answers directly in the table below. Answers are locked after you submit.':
      '点题号可直接跳回修改；也可以在下表里直接改答案。交卷后答案锁定。',
    'Question Menu': '题目导航',
    'Question': '题号',
    'Topic / Source': '题目 / 出处',
    'Status': '状态',
    'Your Answer': '你的答案',
    'Go': '跳转',
    'Back to Test': '返回答题'
  };
  function applyQuizCopy() {
    if (document.documentElement.getAttribute('data-lang') === 'en') return;
    document.querySelectorAll('#stage-result *, #stage-submit *, #stage-review *').forEach(function (el) {
      if (el.children.length) return;
      const t = (el.textContent || '').trim();
      if (QUIZ_COPY[t]) el.textContent = QUIZ_COPY[t];
    });
  }

  const UNIT_BLURB = {
    1: '线性方程与函数图像 · 一元一次方程 · 线性不等式 · 绝对值方程',
    2: '比例与百分比 · 单位换算 · 统计图表 · 数据推理',
    3: '二次函数与方程 · 指数与根式 · 多项式与因式分解',
    4: '平行线与角度 · 相交直线与对顶角 · 直线方程与夹角 · 相似三角形'
  };
  const UNIT_ART = {
    1: '<svg viewBox="0 0 176 132" width="176" height="132" fill="none" aria-hidden="true"><path d="M18 104H152" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M160 104l-6-3.2V107.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 104V30" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M46 22l-3.2 6H49.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 40H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 64H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 88H156" stroke="#edf4fc" stroke-width="1"/><path d="M76 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M106 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M136 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M52 86L144 34" stroke="#8fb3ee" stroke-width="1.8" stroke-linecap="round"/><path d="M74 73.6V104" stroke="#c4d7f3" stroke-width="1" stroke-dasharray="3 4"/><circle cx="74" cy="73.6" r="4" fill="#fff" stroke="#8fb3ee" stroke-width="1.8"/><circle cx="74" cy="73.6" r="1.3" fill="#8fb3ee"/><path d="M126 44.2V104" stroke="#c4d7f3" stroke-width="1" stroke-dasharray="3 4"/><circle cx="126" cy="44.2" r="4" fill="#fff" stroke="#8fb3ee" stroke-width="1.8"/><circle cx="126" cy="44.2" r="1.3" fill="#8fb3ee"/></svg>',
    2: '<svg viewBox="0 0 176 132" width="176" height="132" fill="none" aria-hidden="true"><path d="M18 104H152" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M160 104l-6-3.2V107.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 104V30" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M46 22l-3.2 6H49.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 40H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 64H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 88H156" stroke="#edf4fc" stroke-width="1"/><path d="M76 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M106 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M136 104V40" stroke="#edf4fc" stroke-width="1"/><rect x="48" y="78" width="16" height="26" rx="2" fill="#f5faff" stroke="#c4d7f3" stroke-width="1.5"/><rect x="76" y="64" width="16" height="40" rx="2" fill="#f5faff" stroke="#c4d7f3" stroke-width="1.5"/><rect x="104" y="50" width="16" height="54" rx="2" fill="#f5faff" stroke="#c4d7f3" stroke-width="1.5"/><rect x="132" y="34" width="16" height="70" rx="2" fill="#eaf3ff" stroke="#8fb3ee" stroke-width="1.5"/><path d="M44 84.3L158 24.6" stroke="#8fb3ee" stroke-width="1.5" stroke-dasharray="5 5" stroke-linecap="round"/><circle cx="56" cy="78" r="2.4" fill="#8fb3ee"/><circle cx="84" cy="64" r="2.4" fill="#8fb3ee"/><circle cx="112" cy="50" r="2.4" fill="#8fb3ee"/><circle cx="140" cy="34" r="2.4" fill="#8fb3ee"/></svg>',
    3: '<svg viewBox="0 0 176 132" width="176" height="132" fill="none" aria-hidden="true"><path d="M18 104H152" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M160 104l-6-3.2V107.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 104V30" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M46 22l-3.2 6H49.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 40H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 64H156" stroke="#edf4fc" stroke-width="1"/><path d="M46 88H156" stroke="#edf4fc" stroke-width="1"/><path d="M76 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M106 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M136 104V40" stroke="#edf4fc" stroke-width="1"/><path d="M32 44.8 L36 51.0 L40 56.8 L44 62.2 L48 67.2 L52 71.8 L56 76.0 L60 79.8 L64 83.2 L68 86.2 L72 88.8 L76 91.0 L80 92.8 L84 94.2 L88 95.2 L92 95.8 L96 96.0 L100 95.8 L104 95.2 L108 94.2 L112 92.8 L116 91.0 L120 88.8 L124 86.2 L128 83.2 L132 79.8 L136 76.0 L140 71.8 L144 67.2 L148 62.2 L152 56.8 L156 51.0 L160 44.8" stroke="#8fb3ee" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><path d="M96 104V36" stroke="#c4d7f3" stroke-width="1" stroke-dasharray="3 4"/><circle cx="96" cy="96" r="3" fill="#8fb3ee"/><circle cx="45" cy="64" r="3.2" fill="#fff" stroke="#8fb3ee" stroke-width="1.6"/><circle cx="147" cy="64" r="3.2" fill="#fff" stroke="#8fb3ee" stroke-width="1.6"/></svg>',
    4: '<svg viewBox="0 0 176 132" width="176" height="132" fill="none" aria-hidden="true"><path d="M18 104H152" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M160 104l-6-3.2V107.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M46 104V30" stroke="#dbe7f8" stroke-width="1.6" stroke-linecap="round"/><path d="M46 22l-3.2 6H49.2z" stroke="#dbe7f8" stroke-width="1.4" stroke-linejoin="round"/><path d="M34 104L82 30L140 104Z" stroke="#c4d7f3" stroke-width="1.8" stroke-linejoin="round" fill="#f5faff"/><path d="M82 30V104" stroke="#c4d7f3" stroke-width="1" stroke-dasharray="4 4"/><path d="M74 104V96H82" stroke="#8fb3ee" stroke-width="1.5" stroke-linejoin="round" fill="none"/><path d="M53.0 104.0 L53.0 102.7 L52.8 101.5 L52.6 100.2 L52.3 99.0 L52.0 97.8 L51.5 96.6 L51.0 95.5 L50.4 94.4 L49.7 93.3 L49.0 92.3 L48.2 91.3 L47.3 90.4 L46.4 89.6 L45.4 88.8 L44.3 88.1" stroke="#8fb3ee" stroke-width="1.4" stroke-linecap="round" fill="none"/><path d="M121.0 104.0 L121.0 102.9 L121.1 101.7 L121.3 100.6 L121.6 99.5 L121.9 98.3 L122.2 97.3 L122.7 96.2 L123.2 95.2 L123.7 94.2 L124.4 93.2 L125.0 92.3 L125.8 91.4 L126.6 90.6 L127.4 89.8 L128.3 89.0" stroke="#8fb3ee" stroke-width="1.4" stroke-linecap="round" fill="none"/><circle cx="34" cy="104" r="2.8" fill="#8fb3ee"/><circle cx="82" cy="30" r="2.8" fill="#8fb3ee"/><circle cx="140" cy="104" r="2.8" fill="#8fb3ee"/></svg>'
  };
  /* 抽查页也要跟界面语言走：原来这里只看 OFFICIAL（官方模考），
     于是英文界面的抽查成绩页，T() 一律回中文；纯文本还能靠 i18n 兜底翻，
     但含题号的拼接句（「对应错题：TD-…」）整句匹配不到，只能中英混排。 */
  /* 文案选择器：只跟用户选的界面语言走；官方模考也保持中文界面，
     题目原文仍是英文，但按钮/提示不再半英半中。 */
  const T = (zh, en) => (EN_LANG() ? en : zh);
  /* 成绩存档只留 UI 真正读的派生报告。wrongDetail 是 detail 的错题子集，
     weakTopics 与 topics 同源；两者历史页/成绩页都不读，40 份记录能白占近 1MB。 */
  function compactReport(rep) {
    const out = Object.assign({}, rep && typeof rep === 'object' && !Array.isArray(rep) ? rep : {});
    delete out.wrongDetail;
    delete out.weakTopics;
    return out;
  }
  const UNIT_EN = { 1: 'Heart of Algebra', 2: 'Problem Solving & Data Analysis', 3: 'Advanced Math', 4: 'Geometry & Trigonometry' };
  /* 「U2」是仓库里的单元号，学生看不懂；逐题回顾和单元折叠条都换成单元名。 */
  const UNIT_CN = { 1: '代数核心', 2: '问题解决与数据分析', 3: '高等数学', 4: '几何与三角' };
  function unitName(raw) {
    const k = String(raw || '').replace(/[^0-9]/g, '');
    if (!k) return '';
    return (EN_LANG() ? UNIT_EN : UNIT_CN)[k] || '';
  }
  document.querySelectorAll('.exam-modules a').forEach(a => {
    const on = a.dataset.module === MODE;
    a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page');
  });
  const save = (k, v) => {
    const raw = JSON.stringify(v);
    const put = () => {
      localStorage.setItem(k, raw);
      /* 配额临界时个别浏览器 setItem 不抛错也没落盘：读回比对一次。 */
      if (localStorage.getItem(k) !== raw) throw new Error('readback mismatch');
      if (window.TDSync) try { window.TDSync.notify(k); } catch (e2) { console.warn('同步通知未生效', e2); }
    };
    let ok = true;
    try { put(); }
    catch (e) { ok = false; console.warn('保存会话失败', e); }
    if (!ok) {
      /* 先无损压缩历史成绩、再清可再生成的草稿；仍不够时缩旧模考记录/丢同步基线。
         用户刚做的题不能因为旧缓存占满 5MB 就只活在内存里。 */
      try { if (window.TD_STORAGE && window.TD_STORAGE.free) window.TD_STORAGE.free(3, 10); } catch (e2) { }
      try { put(); ok = true; } catch (e3) { ok = false; console.warn('清理缓存后仍写不进', e3); }
    }
    return ok;
  };
  /* BigStore 的写入是异步的：localStorage.setItem 先返回成功，IndexedDB 事务
     失败后才知道。只看 save() 返回值会把「没落盘」当「已保存」，刷新即丢。 */
  function writeFailed(k) {
    try { return !!(window.TD_BIG && TD_BIG.writeState && TD_BIG.writeState(k) === 'fail'); } catch (e) { return false; }
  }
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  /* 仓库被写成对象/数组以外的东西时，别让 .forEach 把整页打崩：
     两个存取器把「形状不对」的存档一律降级成空列表/空对象。 */
  const asArr = v => (Array.isArray(v) ? v : []);
  const asObj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  /* 报告/明细数组里可能混进数组（云端合并把 [..] 写成一项）：数组也是 object，
     只判 typeof 会画出一行空字段的幽灵记录。 */
  const isRec = v => !!v && typeof v === 'object' && !Array.isArray(v);
  /* void 标记可能是字符串 'false'：truthy 会把有效成绩整条藏掉。 */
  /* 布尔标志可能是字符串 'True'/'FALSE'（旧版/手工导入）：先 trim+小写再判。 */
  const flagKey = v => (typeof v === 'string' ? v.trim().toLowerCase() : v);
  const isTrueFlag = v => (v = flagKey(v), v === true || v === 1 || v === 'true' || v === '1');
  /* 存档来自旧版本/云端合并：对象字段不能直接拼进模板或当数字算。 */
  const safeText = v => (v == null || typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean' ? '' : String(v));
  /* 布尔不是数字：true 会被 Number 成 1，旧 detail 的 seconds/points 是布尔时
     成绩页会显示假的 1 秒 / 1 分。 */
  /* 空字符串不是数字 0：云端合并/旧版把 total/correct 写成 '' 时，
     Number('')=0 会让成绩页显示「答对 0 / 0」并丢掉逐题明细里的真实结果。 */
  const safeNum = v => (v == null || typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean' || (typeof v === 'string' && !v.trim()) ? null : (isFinite(Number(v)) ? Number(v) : null));
  /* 题数/答对数是计数：小数（22.5）会让成绩页印「10 / 22.5」；当坏值，走明细兜底。 */
  /* countNum（整数题数口径）已收敛到 grade-explain.js：这里删掉本地实现，
     否则就是第二份口径躺在这里等人调用（历史上正是这么分叉的）。 */
  /* 历史错题次数不是题数：只取正有限整数，字符串 '3' 不能变成 '31'。 */
  const countOf = (v, fallback) => {
    if (v == null || typeof v === 'boolean' || typeof v === 'object') return fallback;
    const n = Number(v);
    return isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  const isRightFlag = v => (v = flagKey(v), v === true || v === 1 || v === 'true' || v === '1');
  const isWrongFlag = v => (v = flagKey(v), v === false || v === 0 || v === 'false' || v === '0');
  /* Rendered stem, used only for diagnostic feature detection. The exam core
     stays DOM-free; it never changes the text shown to the student. */
  const stemOf = q => {
    const t = (window.TD_TEXT || {})[q && q.id];
    return (t && t.stem) || (q && q.stem) || '';
  };
  function specialFlags() {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(KEY_SPECIAL)) || {}; } catch (e) { d = {}; }
    const out = {};
    UNITS.forEach(u => { out[u.id] = !!d[u.id]; });
    return out;
  }
  function writeSpecialFlags(flags) { save(KEY_SPECIAL, flags); }
  function lastPaperIds() {
    const d = load(KEY_LAST_PAPER);
    return (d && Array.isArray(d.ids)) ? d.ids : [];
  }
  function rememberPaper(paper) {
    save(KEY_LAST_PAPER, { mode: MODE, ids: (paper || []).map(x => x.id), ts: Date.now() });
  }
  /* The paper pool: all textbook questions plus the special-practice blocks of
     units the learner explicitly opted into. */
  function paperBank() { return C.examBank(BANK, specialFlags()); }
  function paperOpts() { return { stemOf: stemOf, avoidIds: lastPaperIds() }; }
  /* Imported wrong questions that matched the bank join the quiz's priority
     pool. Unmatched imports are not part of any unit bank, so they can only
     live in the wrong notebook and never enter quiz drawing. */
  const IMPORT_KEY = 'tdsat_imported_wrong_v1';
  function importedWrongIds(unitId) {
    let d;
    try { d = JSON.parse(localStorage.getItem(IMPORT_KEY)) || {}; } catch (e) { return []; }
    const ids = [];
    (Array.isArray(d.items) ? d.items : []).forEach(it => {
      if (!it || typeof it !== 'object' || !mineRecord(it)) return;
      const id = it.matchId || it.id;
      const q = id && byId(String(id));
      if (q && q.unit === unitId && ids.indexOf(q.id) < 0) ids.push(q.id);
    });
    return ids;
  }
  function oldState() {
    const s = asObj(load(KEY_OLD)), rawWrong = asObj(s.wrong), wrong = {};
    Object.keys(rawWrong).forEach(id => {
      const w = rawWrong[id];
      if (w && typeof w === 'object' && !Array.isArray(w) && mineRecord(w)) wrong[id] = w;
    });
    return { settings: Object.assign({ tmode: 'official', perQ: 95, total: 35, count: 22, order: 'mixed' }, asObj(s.settings)),
             wrong: wrong, done: asObj(s.done), history: asArr(s.history) };
  }
  /* Practice answers live in tdsat_app_v1, one independent section each.
     wrong.html counts a question as a mistake when ANY section holds an answer
     with correct===false, and treats it as corrected as soon as ANY section
     holds a correct===true answer for the same id. Mirror that exact rule here
     so the quiz intro and the wrong notebook can never disagree. Imported
     (JSON / PDF) mistakes are stored in those same section answers and are
     therefore included too. */
  const KEY_APP = 'tdsat_app_v1';
  function practiceMistakes() {
    const wrongIds = [], correctedIds = [], meta = {}, seenWrong = {}, seenCorrected = {};
    const app = load(KEY_APP);
    const sections = (app && app.sections && typeof app.sections === 'object') ? app.sections : {};
    Object.keys(sections).forEach(sec => {
      const answers = sections[sec] && sections[sec].answers;
      if (!answers || typeof answers !== 'object') return;
      Object.keys(answers).forEach(id => {
        const a = answers[id];
        if (!a || !byId(id) || !mineRecord(a)) return;  // 只收本账号的作答，换号后别人的错题不能进抽查卷
        if (isRightFlag(a.correct) && !seenCorrected[id]) { seenCorrected[id] = true; correctedIds.push(id); }
        if (isWrongFlag(a.correct)) {
          if (!seenWrong[id]) { seenWrong[id] = true; wrongIds.push(id); }
          if (!meta[id] || (a.ts || 0) > (meta[id].ts || 0)) meta[id] = { v: safeText(a.v), ts: safeNum(a.ts) || 0 };
        }
      });
    });
    return { wrongIds, correctedIds, meta };
  }
  /* Historical mistakes = original practice notebook + mistakes produced by this
     suite + current practice answers (tdsat_app_v1). Original state is never
     mutated; a later correct practice answer removes the mistake. */
  function mergedState() {
    const base = oldState(), w = {};
    Object.keys(base.wrong).forEach(id => { w[id] = Object.assign({}, base.wrong[id]); });
    asArr(load(KEY_RESULTS)).forEach(r => { if (!r || isTrueFlag(r.void) || !mineRecord(r)) return; asArr(r.detail).forEach(d => {
      if (!d || typeof d !== 'object' || isRightFlag(d.correct)) return;   // 旧/云端合并来的 detail 里可能有 null、数字
      const did = safeText(d.id); if (!did) return;             // 对象 id 会变成 "[object Object]" 这个假题号
      const x = w[did] || (w[did] = { count: 0 });
      x.count = countOf(x.count, 0) + 1; x.last = r.date || x.last;
    }); });
    const pm = practiceMistakes();
    pm.wrongIds.forEach(id => {
      const x = w[id] || (w[id] = { count: 0 });
      x.count = countOf(x.count, 0) + 1;             // never overwrite an existing field
      const m = pm.meta[id] || {};
      if (x.given == null && m.v) x.given = m.v;
      if (x.last == null && m.ts) x.last = m.ts;
    });
    pm.correctedIds.forEach(id => { delete w[id]; });  // same correction rule as wrong.html
    base.wrong = w;
    base.correctedIds = pm.correctedIds;
    return base;
  }

  let S = null, ticker = null, tickerBound = false, resultTab = 'all', lastQTs = Date.now(), navOpener = null;
  /* The stage a saved session is allowed to reveal. It stays null until the
     Start/测试 button is clicked, so a page load, refresh or module switch can
     never show answer / review / submit / result content on the main screen. */
  let resumeStage = null, startClicked = false;
  /* 留档写盘失败时原会话还在 KEY_SESSION 里：本轮不能 Start 新卷，
     否则 persist() 用新会话把唯一一份 35 分钟卷面覆盖掉。 */
  let preserveSession = false;
  /* 开场页不放任何提示条：存档作废、模块切换、恢复进度一律静默处理。 */
  let sessionExpired = false;
  /* Snapshot of the session as last observed on disk. Writes re-read the disk
     and replay only locally changed fields on top of it, so a stale tab can
     never erase answers/results another tab just saved under the same key. */
  let BASE = 'null';
  let sessionSaveWarned = false;
  let resultSaveWarned = false;
  const snap = x => { try { return String(JSON.stringify(x)); } catch (e) { return 'null'; } };
  function adopt(next) { S = next; BASE = snap(S); }

  /* =====================================================================
     Session construction
     ===================================================================== */
  function newSession() {
    syncBank();
    const st = mergedState(), cfg = st.settings;
    const s = {
      mode: MODE, sub: null, unitId: QUIZ_UNIT, stage: 'intro',
      paper: [], answers: {}, idx: 0, module: 1, path: null,
      m1Size: 0, m2Options: null, durationSec: 0, startedAt: 0, endsAt: 0, moduleEndsAt: 0,
      finished: false, locked: false, auto: false, endReason: '', result: null,
      plan: null, quizMeta: null, cfg: { tmode: cfg.tmode, perQ: cfg.perQ, total: cfg.total, count: cfg.count, order: cfg.order },
      o: ownerNow()
    };
    const pb = paperBank(), opts = paperOpts();
    if (MODE === 'mock') {
      const p = C.buildFullPaper(pb, Math.random, opts);
      const mk = (list, m) => list.map((q, i) => ({ uid: 'M' + m + '-' + String(i + 1).padStart(2, '0'), id: q.id, module: m, from: 'official', repeat: 1 }));
      s.paper = mk(p.module1, 1);
      s.m1Size = 22;
      s.m2Options = { hard: mk(p.module2.hard, 2), easy: mk(p.module2.easy, 2) };
      s.durationSec = O.totalSeconds;
      s.diagnostic = p.diagnostic;
    } else {
      const uq = pb.filter(q => q.unit === QUIZ_UNIT);
      /* Imported mistakes are placed first. Every existing tier already
         reserves at least ceil(total/3) wrong slots, so imported items are
         always prioritised and are all included while their count is below
         that share. Tier quantities themselves stay unchanged. */
      const imported = importedWrongIds(QUIZ_UNIT).filter(id => (st.correctedIds || []).indexOf(id) < 0);
      const historic = C.unitWrongIds(BANK, st, QUIZ_UNIT).filter(id => imported.indexOf(id) < 0);
      const wrongIds = imported.concat(historic);
      const plan = C.quizPlan(wrongIds, uq);
      const built = C.buildQuizPaper(pb, uq, plan, st, Math.random, opts);
      s.paper = built.instances.map(x => ({ uid: x.uid, id: x.id, module: 1, from: x.from, repeat: x.repeat }));
      s.plan = plan;
      s.quizMeta = { summary: built.summary, weakTopics: built.weakTopics.map(w => ({ key: w.key, topic: w.topic, count: w.count, ids: w.ids })), bankSize: plan.bankSize };
      s.durationSec = Math.max(1, plan.total || 0) * 120;   // 单元抽查固定：每题 2 分钟，不跟随练习时长设置
      s.diagnostic = built.diagnostic;
    }
    s.paper.forEach(x => { s.answers[x.uid] = { v: '', marked: false, spent: 0, locked: false }; });
    return s;
  }
  /* 模考开场页不需要卷面：题库 1.5MB 留到点「开始模考」再下。
     这里只造一个空壳，renderIntro 只读时长/模块等静态字段。 */
  function introOnlySession() {
    const st = mergedState(), cfg = st.settings;
    return {
      mode: MODE, sub: null, unitId: QUIZ_UNIT, stage: 'intro',
      paper: [], answers: {}, idx: 0, module: 1, path: null,
      m1Size: 0, m2Options: null, durationSec: O.totalSeconds, startedAt: 0, endsAt: 0, moduleEndsAt: 0,
      finished: false, locked: false, auto: false, endReason: '', result: null,
      plan: null, quizMeta: null, cfg: { tmode: cfg.tmode, perQ: cfg.perQ, total: cfg.total, count: cfg.count, order: cfg.order }
    };
  }

  /* 真机是全屏应用：点开始就吃掉浏览器框，退出全屏也能继续（失败静默）。 */
  function enterFullscreen() {
    try {
      var el = document.documentElement;
      if (document.fullscreenElement || !el.requestFullscreen) return;
      var p = el.requestFullscreen();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  /* 官方流程：模块开始前先给一页 Directions，计时从「开始答题」才算。
     这页不写进存档（S.stage 仍是 intro），刷新回来还是开场页，不会多跑时间。 */
  /* 抽查不是模考：说明页原本是模考的英文原文（「You have 35 minutes…」），
     而抽查是 20 题、31:40，还在英文句子里夹一颗中文按钮，读起来最别扭。
     这里按模式重新渲染：模考保持 Bluebook 英文原文，抽查用与界面同语言、
     与真实题量/时限一致的说明。 */
  function renderQuizDirections() {
    var sheet = document.querySelector('.exam-directions-sheet');
    if (!sheet || MODE === 'mock') return;
    var total = (S && S.plan && S.plan.total) || (S && S.paper && S.paper.length) || 20;
    var secs = Number(S && S.durationSec) || total * 120;
    var mm = Math.floor(secs / 60), ss = secs % 60;
    if (EN_LANG()) {
      sheet.innerHTML =
        '<h1>Directions</h1>' +
        '<p class="exam-directions-lead">This quiz tests a range of math skills. You may use a calculator on every question.</p>' +
        '<h2>Notes</h2><ul>' +
        '<li>Unless otherwise indicated, all variables and expressions represent real numbers.</li>' +
        '<li>Figures are drawn to scale, but solve each problem by reasoning rather than estimating from the figure.</li>' +
        '<li>All equations are true for real values of the variables.</li></ul>' +
        '<h2>Multiple-choice questions</h2>' +
        '<p>Choose the best answer from the four choices. If no choice looks right, choose the one that comes closest.</p>' +
        '<p class="exam-directions-clock">This quiz has <b>' + total + '</b> questions and a <b>' + mm + ':' + String(ss).padStart(2, '0') + '</b> limit. The clock starts when you press <b>Start</b>.</p>';
    } else {
      sheet.innerHTML =
        '<h1>考试说明</h1>' +
        '<p class="exam-directions-lead">本节题目覆盖多项重要数学能力，所有题目都可以使用计算器。</p>' +
        '<h2>注意</h2><ul>' +
        '<li>除非另有说明，题中所有变量与表达式都表示实数。</li>' +
        '<li>图形按比例绘制，但仍应按题意推理求解，不要从图上估读。</li>' +
        '<li>所列方程对所有实数都成立。</li></ul>' +
        '<h2>单项选择题</h2>' +
        '<p>从四个选项中选出最佳答案；若都不完全吻合，选最接近的一个。</p>' +
        '<p class="exam-directions-clock">本节共 <b>' + total + '</b> 题，限时 <b>' + mm + ':' + String(ss).padStart(2, '0') + '</b>；计时在你点「开始答题」后开始。</p>';
    }
  }
  function showDirections() {
    renderQuizDirections();
    var mins = $('dirMinutes');
    if (mins) mins.textContent = String(Math.round((O.secondsPerModule || 2100) / 60));
    showStage('directions');
    window.scrollTo(0, 0);
  }
  /* 离线首开只装了核心页时会点 Start 才发现题库没下全。把错误写在开场页上，
     并给一个直接去补包的入口；Toast 三秒就没了，用户不知道下一步做什么。 */
  function offlineBankHelp() {
    if (navigator.onLine !== false) return false;
    var note = $('introNotice');
    if (!note) return false;
    note.hidden = false;
    note.textContent = EN_LANG()
      ? 'The offline package is incomplete. Connect to the internet, then open Offline and download the full pack: '
      : '离线包不完整，题库还没下到本机。连上网络后打开离线包补全：';
    var a = document.createElement('a');
    a.href = 'offline.html';
    a.textContent = EN_LANG() ? 'Open Offline' : '打开离线包';
    note.appendChild(a);
    return true;
  }

  /* 离线时先看缓存有没有整册题库，别明知道没下全还发 12 个注定 503 的请求。
     缓存 API 不可用或判断异常时返回 true，退回原来的实际加载路径，宁可多试一次。 */
  function bankFilesCached() {
    try {
      if (!window.caches || typeof caches.match !== 'function') return Promise.resolve(true);
      var files = [];
      for (var u = 1; u <= 4; u++) {
        files.push('u' + u + '.js', 't' + u + '.js', 'f' + u + '.js');
      }
      return Promise.all(files.map(function (f) {
        return caches.match(new URL('data/bank/' + f, location.href).href).then(Boolean);
      })).then(function (hits) {
        return hits.every(Boolean);
      }).catch(function () { return true; });
    } catch (e) { return Promise.resolve(true); }
  }

  function startSession() {
    /* 只缓存了单元目录、没有题目时（离线首开，或在线时 u1 分片没到），
       Start 不能把用户带进空卷。已保存的卷（S.paper 有题）不受影响。 */
    if (MODE === 'quiz' &&
        (!S || !Array.isArray(S.paper) || !S.paper.length) &&
        (!window.TD_BANK || !window.TD_BANK.questions || !window.TD_BANK.questions.length)) {
      if (navigator.onLine === false) document.body.classList.add('bank-load-failed');
      if (navigator.onLine === false) {
        offlineBankHelp();
      } else {
        toast(EN_LANG() ? 'The question bank did not load. Check your connection and reload, or complete the pack on the Offline page.'
          : '题库没有加载成功。检查网络后刷新；也可以到「设置 → 离线」补全离线包。');
      }
      return;
    }
    syncBank();
    /* 旧卷留档没写成功时，磁盘里的原会话是唯一一份卷面。先挡在 Start 前面：
       清出空间后刷新，recoverInvalid 会再试一次留档；存储可写才放行新卷。 */
    if (preserveSession) {
      var kept = null;
      try { kept = load(KEY_SESSION); } catch (e) {}
      if (kept) {
        toast(EN_LANG() ? 'The previous test is still saved. Free up storage and reload to retry.'
          : '上一卷还没成功留档，原卷仍保存在本机；请先清理存储空间后刷新重试');
        return;
      }
      preserveSession = false;   // 原会话已被用户手动清掉，允许开新卷
    }
    /* 模考开场只下了 meta；点 Start 才拉全册，拉齐后再建卷。 */
    if (OFFICIAL && (!BANK || !BANK.length) && window.TD_LOAD_FULL_BANK) {
      var sBtn = $('btnStart');
      if (sBtn) {
        sBtn.disabled = true;
        sBtn.setAttribute('aria-busy', 'true');
        sBtn.textContent = EN_LANG() ? 'Loading question bank…' : '正在加载题库…';
      }
      var loadFull = function () {
        window.TD_LOAD_FULL_BANK().then(function () {
          if (sBtn) { sBtn.disabled = false; sBtn.removeAttribute('aria-busy'); }
          adopt(newSession()); renderIntro();
          startSession();
        }, function () {
          if (sBtn) { sBtn.disabled = false; sBtn.removeAttribute('aria-busy'); }
          renderIntro();
          if (!offlineBankHelp()) {
            toast(EN_LANG() ? 'The question bank did not load. Check your connection and try again, or complete the pack on the Offline page.' : '题库没有加载成功。检查网络后重试；也可以到「设置 → 离线」补全离线包。');
          }
        });
      };
      if (navigator.onLine === false) {
        if (sBtn) sBtn.textContent = EN_LANG() ? 'Checking offline bank…' : '正在检查离线题库…';
        return bankFilesCached().then(function (ready) {
          if (ready) { loadFull(); return; }
          if (sBtn) { sBtn.disabled = false; sBtn.removeAttribute('aria-busy'); }
          /* 检查失败也要把按钮文案从「正在检查离线题库」还原，不能停在一个假 loading。 */
          renderIntro();
          if (!offlineBankHelp()) {
            toast(EN_LANG() ? 'The offline question bank is incomplete. Download the full pack first.' : '离线题库不完整，请先补全离线包。');
          }
        });
      }
      loadFull();
      return;
    }
    /* 题库已经整册在手（源码直开、resume 预载或开发兜底）时，S 可能还是
       只有时长的空壳；直接 showDirections 会让「开始答题」拿到空卷。
       这里先补一张真卷，再进入说明页。 */
    if (!S || !Array.isArray(S.paper) || !S.paper.length) {
      adopt(newSession());
      renderIntro();
    }
    /* Explicit Start click: this is the ONLY trigger that reveals test content. */
    startClicked = true;
    sessionExpired = false;
    /* 已交卷的会话不能再被 Start 拉回答题视图：答题区是锁定态，进去只会看到
       「题都在、全灰、不能答」的残影，而成绩页才是唯一正确落点。 */
    if (S && S.finished && S.result) {
      resumeStage = null;
      S.stage = 'result';
      setStage('result'); renderResult(); window.scrollTo(0, 0);
      return;
    }
    if (resumeStage) {
      /* 开始页停着的这段时间里计时也在走（ticker 不起）。点 Start 前再判一次，
         避免「刚点开始就被判进模块二 / 直接出分」的黑箱。 */
      const late = C.sessionTimeout(S, Date.now());
      if (late === 'total') {
        finalize(true, 'time');
        return;
      }
      if (late === 'module1') {
        enterModule2();
        toast(EN_LANG() ? 'Module 1 time is up. You are now in Module 2.' : 'Module 1 时间已到，已自动进入 Module 2');
      }
      const target = resumeStage;
      resumeStage = null;
      S.stage = target;
      setStage(target);
      if (target === 'result') { renderResult(); }
      else if (target === 'review') { if (!renderReview()) return; startTicker(); }
      else if (target === 'submit') { if (!renderSubmit()) return; startTicker(); }
      else { renderAll(); startTicker(); }
      lastQTs = Date.now();
      return;
    }
    enterFullscreen();
    showDirections();
  }
  /* 「开始答题」：唯一把计时拨到 0 的入口。重复点击直接忽略。 */
  var startingRun = false;
  function beginAnsweringRun() {
    /* 开场题仍在按需加载时，Directions 的按钮已经在 DOM 里；慢网下它可能先于
       卷面就绪被点到。没有 paper 就等同一份加载 Promise，别拿空卷进答题态。 */
    if (!S || !Array.isArray(S.paper) || !S.paper.length) {
      if (startingRun || !window.__TD_FULL_BANK_PROMISE) return;
      startingRun = true;
      var waitBtn = $('btnDirContinue');
      if (waitBtn) waitBtn.setAttribute('aria-busy', 'true');
      window.__TD_FULL_BANK_PROMISE.then(function () {
        startingRun = false;
        if (waitBtn) waitBtn.removeAttribute('aria-busy');
        var tries = 0;
        (function retry() {
          if (S && Array.isArray(S.paper) && S.paper.length) { beginAnsweringRun(); return; }
          if (tries++ < 40) setTimeout(retry, 50);
        })();
      }).catch(function () {
        startingRun = false;
        if (waitBtn) waitBtn.removeAttribute('aria-busy');
        toast(EN_LANG() ? 'Question bank did not load. Check your connection and try again, or complete the pack on the Offline page.' : '题库没有加载成功。检查网络后重试；也可以到「设置 → 离线」补全离线包。');
      });
      return;
    }
    if ((S && S.startedAt) || startingRun) return;
    function run() {
      startingRun = false;
      S.startedAt = Date.now();
      S.endsAt = S.startedAt + S.durationSec * 1000;               // absolute, never reset
      S.moduleEndsAt = S.startedAt + Math.min(O.secondsPerModule, S.durationSec) * 1000;
      S.stage = 'answer'; S.idx = 0;
      persist();
      /* Record this sitting's ids so the NEXT fresh paper is guaranteed to be a
         different set of questions (the engine excludes them when possible). */
      rememberPaper(S.paper);
      lastQTs = Date.now();
      setStage('answer'); renderAll(); startTicker();
    }
    /* 题干按需加载时，必须等 text.js 真正可用再开始计时；否则空白卷面先跑 35 分钟。 */
    if (window.TD_LOAD_TEXT && !window.TD_TEXT) {
      startingRun = true;
      var b = $('btnDirContinue');
      if (b) b.setAttribute('aria-busy', 'true');
      window.TD_LOAD_TEXT().then(function (text) {
        if (b) b.removeAttribute('aria-busy');
        if (!text && !window.TD_TEXT) {
          startingRun = false;
          toast(EN_LANG() ? 'Question text did not load. Check your connection and try again.' : '题干没有加载成功，请检查网络后重试。');
          return;
        }
        run();
      });
      return;
    }
    run();
  }
  /* ---------------------------------------------------------------------
     存档兼容层
     规则见 exam-core.js 的 parseSession（纯函数，有单测）：
     能按官方 22/22 结构确定性重建就恢复，不能就作废并留档。
     绝不再「猜一个区间」——区间错了，题号和判分就是两套口径。
     --------------------------------------------------------------------- */
  function repairSaved(saved) {
    return C.parseSession(saved, {
      mode: MODE, unitId: MODE === 'quiz' ? QUIZ_UNIT : null,
      isQuestionId: id => { const q = byId(id); return !!q && (MODE !== 'quiz' || q.unit === QUIZ_UNIT); }
    });
  }

  /* 作废前留档：卷面 + 作答写进 results（void:true，不进错题统计），可导出。
     宁可多一条「未交卷」记录，也不静默清零 35 分钟。 */
  function salvageSession(session, reason) {
    if (!session || !Array.isArray(session.paper)) return null;   // 卷面为空也要留一条「这卷作废」记录
    const answers = session.answers || {};
    const detail = session.paper.map((inst, i) => {
      const inst0 = inst || {};
      const q = byId(inst0.id) || {};
      const a = answers[inst0.uid] || {};
      return {
        pos: i + 1, uid: inst0.uid, id: inst0.id, unit: q.unit || null,
        section: q.section || null, topic: q.topic || null, type: q.type || null,
        image: q.image || null, given: safeText(a.v),
        marked: isRightFlag(a.marked), spent: Math.round((safeNum(a.spent) || 0) / 1000)
      };
    });
    const now = Date.now();
    /* 作废记录要跟着卷面归属走：Unit 2 页面捡到 Unit 1 的旧卷时，
       留档不能把这张卷记成 Unit 2，否则云端档案里的单元归属是错的。 */
    const savedModeNorm = String(session.mode == null ? '' : session.mode).trim().toLowerCase();
    const savedUnit = savedModeNorm === 'quiz' && Number(session.unitId) > 0 ? Number(session.unitId) : QUIZ_UNIT;
    const rec = {
      date: now, mode: session.mode || MODE, unit: savedUnit, sub: null,
      module: session.module || 1, path: session.path || null, auto: false,
      void: true, reason: reason || 'invalid', total: detail.length,
      answered: detail.filter(d => d.given).length,
      durationSec: session.durationSec || 0,
      elapsed: session.startedAt ? Math.max(0, Math.round((Math.min(now, session.endsAt || now) - session.startedAt) / 1000)) : 0,
      startedAt: session.startedAt || null, endsAt: session.endsAt || null,
      plan: session.plan || null, detail
    };
    rec.o = ownerNow();
    const all = asArr(load(KEY_RESULTS)); all.push(rec); if (all.length > 40) all.shift();
    /* 留档写失败时绝不能紧接着删会话：否则 35 分钟卷面只留在内存里，
       刷新即永久丢失。标记在记录上，调用方据此保留原会话让用户重试。 */
    if (!save(KEY_RESULTS, all)) rec.storageWriteFailed = true;
    return rec;
  }
  function salvageThenClear(session, reason) {
    var rec = salvageSession(session, reason);
    if (rec && rec.storageWriteFailed) {
      toast('旧卷留档写入失败：本地存储不可写，原会话已保留；清出空间后刷新可重试');
      return false;
    }
    return true;
  }


  /* 运行中结构异常（理论上不可达）：同样走留档 + 重置，不给错数。 */
  function runtimeVoid() {
    if (salvageThenClear(S, 'runtime')) {
      try { localStorage.removeItem(KEY_SESSION); } catch (e) { console.warn('清除失效会话失败', e); }
    } else {
      preserveSession = true;
    }
    sessionExpired = true;
    resumeStage = null;
    adopt(newSession()); renderIntro(); setStage('intro');
  }

  /* ------------------------------------------------------------------
     UNFINISHED ARCHIVE — 模考 / 抽查中途退出时自动留档。
     只写 tdsat_exam_suite_abandoned_v1，不动答题视图与判分：
     pagehide 时若已开考且未交卷，upsert 一条未做完记录（按 startedAt
     对齐）；交卷或恢复正常会话时清除对应记录，模考记录页据此显示
     「未做完」灰条与「继续这卷」入口。
     ------------------------------------------------------------------ */
  function answeredCount() {
    let n = 0;
    for (const k in S.answers) { const a = S.answers[k]; if (a && a.v != null && String(a.v).trim() !== '') n++; }
    return n;
  }
  function archiveAbandoned() {
    if (!S || S.finished) return;
    if (!S.startedAt || S.stage === 'intro') return;   // 没开考不算未做完
    try {
      const all = asArr(load(KEY_ABANDONED));
      const rec = {
        date: Date.now(), startedAt: S.startedAt, mode: MODE, finished: false,
        /* 抽查的「继续这卷」必须知道是哪个 unit：缺 unit 会落到默认 U1，
         parseSession 再把 U3 的存档判成 unit 不匹配并作废。 */
        unitId: MODE === 'quiz' ? QUIZ_UNIT : null,
        module: S.module || 1, answered: answeredCount(), total: S.paper ? S.paper.length : 0,
        o: ownerNow(),
      };
      /* 旧版/云端把 mode 写成 'QUIZ'：严格比较会为同一卷再压一条「未做完」。 */
      const sameMode = x => String(x && x.mode || '').trim().toLowerCase() === String(rec.mode || '').trim().toLowerCase();
      const i = all.findIndex(x => x && C.sameTime(x.startedAt, rec.startedAt) && sameMode(x));
      if (i >= 0) all[i] = rec;
      else { all.push(rec); if (all.length > 40) all.shift(); }
      save(KEY_ABANDONED, all);
      try {
        localStorage.setItem(KEY_LIVE, JSON.stringify({
          startedAt: S.startedAt, mode: MODE, unitId: rec.unitId,
          finished: false, answered: rec.answered, total: rec.total, ts: Date.now(),
          o: ownerNow(),
        }));
      } catch (eLive) {}
    } catch (e) { console.warn('未做完存档失败', e); }
  }
  function clearAbandoned(startedAt) {
    if (startedAt == null) return;
    try {
      const all = asArr(load(KEY_ABANDONED));
      /* mode 可能被云端合并/手工导入写成 'QUIZ'/'Mock'：严格比较会让已交卷的
         未做完档案永远删不掉，记录页同时出现「已交卷」和「未做完」两条。 */
      const sameMode = v => String(v == null ? '' : v).trim().toLowerCase() === String(MODE).toLowerCase();
      const next = all.filter(x => !(x && C.sameTime(x.startedAt, startedAt) && sameMode(x.mode)));
      if (next.length !== all.length) save(KEY_ABANDONED, next);
    } catch (e) {}
  }
  window.addEventListener('pagehide', () => { try { archiveAbandoned(); } catch (e) {} });
  /* 手机切后台、锁屏、从桌面直接杀掉时 pagehide 不一定来，但 visibilitychange 一定先来。
     少了这一条，「未做完」档案会漏记，记录页就没有「继续这卷」的入口。 */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { try { archiveAbandoned(); } catch (e) {} }
  });

  function restoreOrIntro() {
    syncBank();
    /* 旧版把两种模式存在一个键里：只有模式对得上才迁移到本模式的新键，
       另一个模式的卷原样留在旧键里等它自己来接手，绝不覆盖。 */
    let saved = load(KEY_SESSION);
    /* 旧版登录用户还没有账号后缀：只把「属于当前账号」的旧卷迁到自己的键。
       别人的旧卷原样留着，等它自己的账号回来接手；绝不能迁移后覆盖。 */
    if (!saved && KEY_SESSION_SCOPE !== KEY_SESSION) {
      const oldMode = load(KEY_SESSION_SCOPE);
      if (oldMode && mineRecord(oldMode) && save(KEY_SESSION, oldMode)) {
        saved = oldMode;
        try { localStorage.removeItem(KEY_SESSION_SCOPE); } catch (eMig) { }
      }
    }
    if (!saved) {
      const legacy = load(KEY_SESSION_LEGACY);
      const legacyMode = String(legacy && legacy.mode || '').trim().toLowerCase();
      const legacyUnit = legacyMode === 'quiz' ? Number(legacy && legacy.unitId) : null;
      const sameScope = legacyMode === String(MODE).trim().toLowerCase()
        && (MODE !== 'quiz' || legacyUnit === QUIZ_UNIT);
      if (legacy && sameScope && mineRecord(legacy)) {
        saved = legacy;
        /* 写新键失败就保留旧键，宁可下次再迁一次，也不能先删唯一一份。 */
        if (save(KEY_SESSION, legacy)) {
          try { localStorage.removeItem(KEY_SESSION_LEGACY); } catch (eMig) { }
        }
      }
    }
    /* 存档卷面在 IndexedDB；进入 repairSaved 前必须先有全册，否则所有题号
       都会被判成「题库里没有」，一张好卷会被误作废。 */
    if (saved && OFFICIAL && (!BANK || !BANK.length) && window.TD_LOAD_FULL_BANK) {
      var startBtn = $('btnStart');
      if (startBtn) startBtn.disabled = true;
      window.TD_LOAD_FULL_BANK().then(function () {
        if (startBtn) { startBtn.disabled = false; startBtn.removeAttribute('aria-busy'); }
        restoreOrIntro();
        /* restoreOrIntro 里还可能再发一次按需加载；恢复完成后必须解禁，
           否则「继续这卷」在弱网/开发兜底下会一直灰着。 */
        if (startBtn) { startBtn.disabled = false; startBtn.removeAttribute('aria-busy'); }
      }, function () {
        if (startBtn) { startBtn.disabled = false; startBtn.removeAttribute('aria-busy'); }
        sessionExpired = true;
        if (!offlineBankHelp()) {
          toast(EN_LANG() ? 'The question bank did not load. Check your connection and reload.' : '题库没有加载成功，请检查网络后刷新。');
        }
      });
      return true;
    }
    const fixed = repairSaved(saved);
    if (fixed.status === 'ok') {
      const s = fixed.session;
      /* 旧版存档里抽查时长沿用练习设置（例如 20 题 31:40）。还没开考的抽查
         按现行口径每题 2 分钟重算，避免旧存档把开场页时限钉死成旧值。 */
      if (MODE === 'quiz' && !s.startedAt && s.plan && Number(s.plan.total) > 0) {
        s.durationSec = Number(s.plan.total) * 120;
      }
      /* 补齐后的字段写回磁盘，下一次刷新不用再修一遍 */
      save(KEY_SESSION, s);
      adopt(s);
      if ($('btnStart')) { $('btnStart').disabled = false; $('btnStart').removeAttribute('aria-busy'); }
      clearAbandoned(s.startedAt);
      lastQTs = Date.now();
      resumeStage = s.finished && s.result ? 'result'
        : (s.stage && s.stage !== 'intro' ? s.stage : 'answer');
      /* 时间已经走完的情况必须在开始页就说清楚：不能等用户点 Start 才突然
         进模块二或直接出分（那是「看起来正常」的假象）。 */
      const timeout = C.sessionTimeout(S, Date.now());
      if (timeout === 'total') {
        /* 已出分：resumeStage 必须先改成 result，否则落点仍写着 answer，
           任何一次 Start（含回退/自动化点击）都会把锁定态答题区翻出来。 */
        resumeStage = 'result';
        finalize(true, 'time');
        return true;
      }
      if (timeout === 'module1') {
        enterModule2();
        resumeStage = 'answer';
      }
      /* 刷新/重进静默恢复：点 Start 直接接着上次继续，不在开场页塞说明文字。 */
      showStage('intro');           // also hides the timer group
      renderIntro();
      /* Do not write the stored remaining time while on the start page:
         the countdown is revealed only by the Start click. */
      return true;
    }
    /* 存档存在但无法按官方结构重建：静默作废，直接给新卷。
       开场页预生成、还没开考的存档（没有 startedAt / 还停在 intro）不入留档。 */
    /* 云端合并/旧版会把 mode 写成 'MOCK'/'QUIZ'：严格比较会把它当成「别的模式」，
       既不清理也不留档，用户一点 Start 新会话就把这张卷覆盖掉。 */
    const sameSavedMode = v => String(v == null ? '' : v).trim().toLowerCase() === String(MODE).trim().toLowerCase();
    if (saved && sameSavedMode(saved.mode)) {
      const started = Number(saved.startedAt) > 0 && saved.stage && saved.stage !== 'intro';
      const canClear = started ? salvageThenClear(saved, fixed.reason) : true;
      if (canClear) {
        try { localStorage.removeItem(KEY_SESSION); } catch (e) { console.warn('清除失效会话失败', e); }
      } else {
        preserveSession = true;
      }
    }
    resumeStage = null;
    if (OFFICIAL) {
      /* 整册已经在内存里（源码直开/开发兜底/预载）时直接建卷；
         只有真正按需加载的开场页才用空壳，避免「开始答题」拿到空卷。 */
      adopt(BANK && BANK.length ? newSession() : introOnlySession());
      renderIntro(); setStage('intro'); return false;
    }
    adopt(newSession()); renderIntro(); setStage('intro'); return false;
  }
  function startTicker() {
    clearInterval(ticker); ticker = setInterval(tick, 250);
    if (!tickerBound) {                       // 幂等：反复进出考试不堆叠监听器
      document.addEventListener('visibilitychange', tick);
      window.addEventListener('focus', tick);
      tickerBound = true;
    }
    tick();
  }
  function tick() {
    if (!S || !S.startedAt || S.finished) return;   // main page keeps its preset clock
    const now = Date.now();
    const left = S.endsAt - now;
    // Official: every module has its own hard 35-minute limit. When it expires,
    // Module 1 auto-advances (answers locked) and Module 2 auto-submits.
    if (MODE === 'mock' && now >= S.moduleEndsAt) {
      if (S.module === 1) enterModule2(); else finalize(true, 'time');
      return;
    }
    const modLeft = Math.max(0, Math.min(left, S.moduleEndsAt - now));
    const main = $('clockText');
    if (main) {
      // Bluebook counts down the current module, not the whole section.
      /* 官考上没有「隐藏倒计时」这个动作，时间就一直摆着。 */
      main.textContent = fmt(MODE === 'mock' ? modLeft : left);
      $('clockLabel').textContent = T('剩余时间', 'Time Remaining');
      $('clockBox').classList.toggle('warn', modLeft <= 5 * 60 * 1000);
      $('tbTotal').textContent = MODE === 'mock'
        ? 'Section 2 of 2 · Math · Module ' + S.module + ' of 2'
        : ((EN_LANG() ? 'Unit ' + QUIZ_UNIT + ' · ' : '单元 ' + QUIZ_UNIT + ' · ')
            + fmt(Math.max(0, now - S.startedAt)) + (EN_LANG() ? ' elapsed' : ' 已用'));
      const warn = modLeft <= 5 * 60 * 1000 && modLeft > 0;
      if (warn && !tick.warned) {
        tick.warned = true;
        toast(MODE === 'mock' ? 'You have 5 minutes remaining in Module ' + S.module + '.' : '剩余 5 分钟。');
      }
      if (!warn) tick.warned = false;
    }
    if (left <= 0) finalize(true, 'time');
  }

  /* =====================================================================
     Stage machine
     ===================================================================== */
  const STAGE_LABEL = { intro: 'START', directions: 'DIRECTIONS', answer: 'ANSWER', review: 'REVIEW', submit: 'SUBMIT', result: 'RESULT' };
  /* 撤首屏门控必须等样式生效：慢网下 CSS 晚到，提前放行会把无样式页面
     整块露出来，样式一到又整体重排（实测 CLS 0.25）。styles-loader 负责广播。 */
  function releaseGate() {
    var link = null;
    try { link = document.querySelector('link[data-td-async-style]'); } catch (e) { }
    /* 样式状态未就绪、或媒体还是 print 时都不放行；两者任一成立都继续等。 */
    var styleOk = window.__TD_STYLES_READY !== false && !(link && link.media === 'print');
    if (!styleOk) {
      if (!releaseGate.since) releaseGate.since = Date.now();
      /* CSS 404 / loader 缺失时最多等 5 秒，不能把用户永久锁在骨架后。 */
      if (Date.now() - releaseGate.since <= 5000) {
        if (!releaseGate.bound) {
          releaseGate.bound = true;
          try { window.addEventListener('td:styles-ready', releaseGate); } catch (e) { }
        }
        setTimeout(releaseGate, 120);
        return;
      }
    }
    try { document.documentElement.classList.remove('td-preload'); } catch (e) { }
  }
  /* Single source of truth for visibility: the `hidden` attribute is a hard
     guarantee, so even if a stylesheet is missing the other stages cannot leak. */
  var stageHeadFocused = '';
  function showStage(name) {
    /* 首帧的加载品牌 h1 只负责骨架期；应用一接管就撤，别让它压住顶栏热区。 */
    document.body.classList.add('app-ready');
    document.querySelectorAll('.stage').forEach(v => {
      const on = v.id === 'stage-' + name;
      v.classList.toggle('active', on);
      v.hidden = !on;
    });
    /* The timer belongs to the test, not the start page. Same hard `hidden`
       guarantee as the stages, so a page load, refresh, module switch or
       bfcache restore can never leak the remaining time on the main screen. */
    const clockGroup = document.querySelector('.exam-clock-group');
    if (clockGroup) clockGroup.hidden = name === 'intro' || name === 'directions';
    document.body.classList.toggle('is-directions', name === 'directions');
    document.body.classList.toggle('bb-answering', name === 'answer');
    /* 只靠 renderIntro 撤门控不够：恢复/超时直达成绩页时不会走开场，
       结果被 td-preload 一直藏着，骨架也等不到正文。除开场外任何阶段都放行。 */
    if (name !== 'intro') releaseGate();
    /* 计算器只在答题阶段出现；模考（官方 Bluebook 本身就允许）恒可用，
       单元抽查跟「设置 → 练习 → 单元练习计算器」走：没开就整个不出现，
       不再留灰按钮（2026-12-29 Tim）。其它阶段一律收起。 */
    const calcBtn = $('btnCalculator');
    if (calcBtn) calcBtn.hidden = name !== 'answer' || !calcAllowedInMode();
    /* 开考前（开场页 / Directions）不放出「公式参考」「More」：
       More 会打开题目导航，里面直接能「Review & Submit → Submit」，
       等于没点 Start the test 就能把空的 Module 1 交掉（0/22 计入成绩）。
       工具属于考试，开考后才出现；JS 里另有二次门控。 */
    const preStart = name === 'intro' || name === 'directions';
    const refBtn = $('btnReference');
    if (refBtn) refBtn.hidden = preStart;
    const moreBtn = $('btnMore');
    if (moreBtn) moreBtn.hidden = preStart;
    $('tbStage').textContent = STAGE_LABEL[name] || name.toUpperCase();
    /* 模考页头本来就写着「Section 2, Module N: Math」，标题再放一个 Math
       就成了「Math Section 2, Module 1: Math」。标题只留 SAT。 */
    $('contextTitle').textContent = MODE === 'mock' ? 'SAT' : modeName(MODE);
    /* 390 窄屏实测：「Section 2, Module 1: Math」被省略号裁到 142px，
       Module 号看不见。窄屏换短写法，宽屏保留 Bluebook 原句。 */
    var narrowTop = !!(window.matchMedia && window.matchMedia('(max-width:520px)').matches);
    $('tbSection').textContent = MODE === 'mock'
      ? (narrowTop ? 'Sec 2 · M' + S.module + ': Math' : 'Section 2, Module ' + S.module + ': Math')
      : (EN_LANG() ? 'Unit ' + QUIZ_UNIT : '单元 ' + QUIZ_UNIT);
    /* 阶段切换等于换了一页，得让键盘和读屏知道。Check/Submit/Result 三个
       决策点的标题带 tabindex="-1"，进来就把焦点放上去（和 drill 的
       Check your work 同一套做法）；答题页不抢焦点，那里键盘要落在选项上。 */
    if (name !== stageHeadFocused) {
      stageHeadFocused = name;
      var headHost = document.getElementById('stage-' + name);
      var head = headHost && headHost.querySelector('h1[tabindex="-1"]');
      if (head) {
        try { head.focus({ preventScroll: true }); } catch (e) { head.focus(); }
      }
    }
    if (window.TDAnsShell) window.TDAnsShell.setActive(name === 'answer');
  }
  /* showStage 只把焦点交给带 tabindex 的标题（复查/交卷/成绩/Directions）。
     答题页故意不抢焦点，但「继续」和题号盘跳题后，被点的按钮已随旧层隐藏，
     焦点会掉回 body；这两个入口统一点回题干，键盘用户不用从头 Tab。 */
  function focusAnswer() {
    var stage = document.getElementById('stage-answer');
    var question = document.getElementById('question');
    if (!stage || stage.hidden || !question) return;
    if (!question.hasAttribute('tabindex')) question.setAttribute('tabindex', '-1');
    var scroller = document.querySelector('.exam-main');
    if (scroller) scroller.scrollTop = 0;
    try { question.focus({ preventScroll: true }); }
    catch (e) { try { question.focus(); } catch (e2) { } }
  }
  function setStage(name) {
    /* 初次载入/恢复会话时 activeElement 是 body，不该抢焦点；
       只有从旧 stage 里的控件切过来（点「继续」等）才把焦点送到题干。 */
    var fromStage = false;
    try {
      var active = document.activeElement;
      fromStage = !!(active && active.closest && active.closest('.stage'));
    } catch (e) { }
    S.stage = name;
    showStage(name);
    applyQuizCopy();
    persist();
    if (fromStage && name === 'answer') setTimeout(focusAnswer, 0);
  }

  /* =====================================================================
     INTRO — per-unit special-practice opt-in
     ===================================================================== */
  function renderSpecialOptions() {
    syncBank();
    const host = $('introOptions');
    if (!host) return;
    /* 官方模考 (official) 使用完整官方卷，不设专项练习开关；
       清空抽查模式才有的“组卷范围”面板，避免泄漏到模考开场页。 */
    if (OFFICIAL) { host.innerHTML = ''; return; }
    const flags = specialFlags();
    /* 「U1 专项练习」是仓库里的编号；显式双语拼，别指望词块替换去猜。 */
    const chipEN = EN_LANG();
    /* 单元抽查只从当前 unit 的 uq 组卷，别的 unit 的专项开关不会有任何效果；
       只显示当前单元，别摆一排点了没用的复选框。 */
    const scopeUnits = MODE === 'mock' ? UNITS : UNITS.filter(u => u.id === QUIZ_UNIT);
    const rows = scopeUnits.map(u => {
      const n = BANK.filter(q => q.unit === u.id && C.isSpecialQuestion(q)).length;
      if (!n) return '';
      return '<label class="exam-special-chip' + (flags[u.id] ? ' on' : '') + '">' +
        '<input type="checkbox" data-special-unit="' + u.id + '"' + (flags[u.id] ? ' checked' : '') + '>' +
        '<span>' + (chipEN ? 'Unit ' + u.id + ' · Targeted Practice' : '单元 ' + u.id + ' · 专项练习') + '</span></label>';
    }).filter(Boolean).join('');
    host.innerHTML = '<section class="exam-special-panel">' +
      '<div class="exam-special-head">组卷范围</div>' +
      '<div class="exam-special-chips">' + rows + '</div>' +
      '</section>';
    host.querySelectorAll('[data-special-unit]').forEach(cb => cb.addEventListener('change', () => {
      const f = specialFlags();
      f[cb.dataset.specialUnit] = cb.checked;
      writeSpecialFlags(f);
      /* Only an unstarted paper may be rebuilt; a live/finished session keeps
         its paper so answers and timing are never invalidated mid-test. */
      if (startClicked || resumeStage || (S && S.startedAt)) { renderSpecialOptions(); return; }
      resumeStage = null;
      try { localStorage.removeItem(KEY_SESSION); } catch (e) { console.warn('清除本地会话失败', e); }
      adopt(newSession());
      renderIntro();
    }));
  }

  function renderIntro() {
    const official = MODE === 'mock';
    /* 开场页一旦真正渲染出来，Start 就必须可点；恢复存档的异步回调
       可能比 bootRestore 的禁用逻辑晚，不能让它把按钮永久留在灰态。 */
    if (!sessionExpired && $('btnStart')) { $('btnStart').disabled = false; $('btnStart').removeAttribute('aria-busy'); }
    /* introNotice 只留启动失败那条兜底（见 exam.html 的 load 体检），正常流程不写。 */
    const preflight = $('introPreflight');
    if (preflight) preflight.hidden = !official;
    $('introTitle').textContent = official ? 'Practice Test' : modeName(MODE);
    const quizTitle = $('introQuizTitle');
    if (quizTitle) quizTitle.hidden = official;
    /* 刷新/重进是「接着考」不是「开新卷」：按钮得说人话。
       写 Start 的话，人点下去才发现计时还在跑、题号没归零，会以为系统出错。 */
    $('btnStart').textContent = resumeStage === 'result'
      ? T('查看成绩报告', 'View Score Report')
      : resumeStage
        ? T('继续这卷', 'Continue')
        : (official ? 'Start Practice Test' : T('开始单元抽查', 'Start unit quiz'));

    if (official) {
      $('introUnitPick').innerHTML = '';
      const k0 = $('introKicker');
      if (k0) { k0.hidden = false; k0.textContent = 'Timed · adaptive'; }
      const f0 = $('quizCardFacts'); if (f0) { f0.hidden = true; f0.innerHTML = ''; }
      /* 考试规则与主卡描述重复，不再单列一张规则卡；准备页只留主卡 + 考前检查。 */
      $('introParams').hidden = true;
      $('introParams').innerHTML = '';
      let mt = document.getElementById('mockCardTitle');
      const copy0 = document.querySelector('#introStartCard .mock-card-copy');
      if (copy0 && !mt) {
        mt = document.createElement('strong');
        mt.id = 'mockCardTitle'; mt.className = 'quiz-unit-name';
        mt.textContent = 'Mathematics';
        const k = document.getElementById('introKicker');
        copy0.insertBefore(mt, k ? k.nextSibling : copy0.firstChild);
        /* 复用静态占位（exam.html 里有一份同 id 的兜底文案），直接新建会在
           同一页出现两个 id 相同的节点。 */
        const md = document.getElementById('mockCardDesc') || document.createElement('p');
        md.id = 'mockCardDesc'; md.className = 'quiz-unit-desc'; md.hidden = false;
        md.textContent = 'Two modules, ' + O.questionsPerModule + ' questions each; Module 2 adapts to your performance on Module 1. A calculator and reference sheet are available throughout; answers lock after Module 2 ends.';
        mt.parentNode.insertBefore(md, mt.nextSibling);
      }
      const mf = $('quizCardFacts');
      if (mf) {
        mf.hidden = false;
        mf.classList.add('ready');
        mf.innerHTML = '<span class="quiz-fact"><b>' + O.questionsPerModule + '</b><span>questions / module</span></span>' +
          '<span class="quiz-fact"><b>' + (O.secondsPerModule / 60) + '</b><span>minutes / module</span></span>';
        /* 只有接着旧卷回来才标当前模块；新开卷的准备页不暴露模块进度。 */
        if (resumeStage) {
          mf.innerHTML += '<span class="quiz-facts-break" aria-hidden="true"></span>' +
            '<span class="quiz-module-state">Module ' + ((S && Number(S.module) === 2) ? 2 : 1) + ' of 2</span>';
        }
      }
      /* Directions 收成 details 可展开条；完整 Bluebook 原文仍在答题页左上角 Directions 弹窗里。 */
    } else {
      $('introDirections').hidden = true;
      /* 抽查不是模考：静态兜底的「Mathematics / 两模块 22 题」不能漏到这里，
         否则 20 道题的抽查页顶着一段说 22 题 × 2 模块的英文说明。 */
      ['mockCardTitle', 'mockCardDesc'].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      });
      /* 单元选择做成一条分段控件（洋葱学园那类学习站的做法），
         不再用四张占满半屏的卡：一行就能扫完，也少一层大盒子 */
      $('introUnitPick').innerHTML = '<div class="quiz-tabs" role="tablist" aria-label="' + T('选择单元', 'Choose a unit') + '">' +
        UNITS.map(u => `<button type="button" role="tab" class="quiz-tab${u.id === QUIZ_UNIT ? ' on' : ''}" data-unit="${u.id}" aria-selected="${u.id === QUIZ_UNIT}">` +
          `<span class="qt-dot" aria-hidden="true"></span><span class="qt-name">${esc(u.cn)}</span></button>`).join('') + '</div>';
      $('introUnitPick').querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => {
        const next = +b.dataset.unit;
        if (next === QUIZ_UNIT) return;
        /* 别的单元首屏只带了目录壳（没有题干/选项/答案）；必须整页换到该单元，
           否则新卷会拿 c 壳建卷，开考就是「题干文字暂缺」。整页加载反而只下
           一个单元的分片，比现场把所有单元补齐更轻。 */
        const url = new URL(location.href);
        url.searchParams.set('unit', next);
        location.assign(url.href);
      }));
      const t = S.plan;
      /* 题量与时限不再单列一排（会从卡片里漏出去）：并进主卡左侧的 facts 行。
         total 是错题总量（与错题本同数），不是必抽配额。 */
      $('introParams').innerHTML = '';
      const facts = $('quizCardFacts');
      if (facts) {
        facts.hidden = false;
        facts.classList.add('ready');
        facts.innerHTML = '<span class="quiz-fact"><b>' + t.total + '</b>' + T('道题', ' questions') + '</span>' +
          '<span class="quiz-fact"><b>' + fmt(S.durationSec * 1000) + '</b>' + T('限时', 'time limit') + '</span>';
      }
      const kicker = $('introKicker');
      if (kicker) { kicker.hidden = false; kicker.textContent = (EN_LANG() ? 'Unit ' : '单元 ') + QUIZ_UNIT; }
      if (quizTitle) quizTitle.hidden = true;
      const uu = UNITS.find(u => u.id === QUIZ_UNIT) || { cn: '' };
      if (kicker && kicker.parentNode) {
        let name = document.getElementById('quizUnitName');
        if (!name) {
          name = document.createElement('strong');
          name.id = 'quizUnitName'; name.className = 'quiz-unit-name';
          kicker.parentNode.insertBefore(name, kicker.nextSibling);
        }
        name.textContent = uu.cn;
        let desc = document.getElementById('quizUnitDesc');
        if (!desc) {
          desc = document.createElement('p');
          desc.id = 'quizUnitDesc'; desc.className = 'quiz-unit-desc';
          if (facts && facts.parentNode) facts.parentNode.insertBefore(desc, facts);
          else name.parentNode.insertBefore(desc, name.nextSibling);
        }
        /* 范围说明和下面「涵盖考点」是同一批名字，重复一遍只会显得啰嗦：这行收掉 */
        desc.remove();
        /* 右侧「涵盖考点」：只列考点名，不显示题量 */
        let scope = document.getElementById('quizScope');
        const card = document.getElementById('introStartCard');
        const copy = card && card.querySelector('.mock-card-copy');
        if (copy && !scope) {
          /* main 里再嵌 <aside> 会形成嵌套地标，读屏会把它当成第二个 complementary；
             这里只是开场卡右侧的考点清单，用普通容器 + 可见标题即可。 */
          scope = document.createElement('div');
          scope.id = 'quizScope'; scope.className = 'quiz-scope';
          copy.parentNode.insertBefore(scope, copy.nextSibling);
        }
        if (scope) {
          /* 题库里的 topic 常带「· 第 3 题」这类逐题尾巴，直接列会变成六条重复；
             先洗掉尾巴再去重，不够四条用本单元的范围名补齐（只列名字，不列题量）。 */
          const seen = [];
          const push = t => {
            t = String(t || '').trim();
            if (!t) return;
            /* 同一考点在题库里常写成「平行线与垂直」「平行线被截线所截求角」这类近义变体，
               按前三个字收口，省得列出一堆读起来一样的条目 */
            const key = t.slice(0, 3);
            if (seen.some(x => x.slice(0, 3) === key) || seen.indexOf(t) >= 0) return;
            seen.push(t);
          };
          BANK.filter(q => q.unit === QUIZ_UNIT && q.topic).forEach(q => {
            push(String(q.topic).replace(/^[0-9.]+\s*/, '').replace(/\s*·\s*第\s*\d+\s*题.*$/, '')
              .replace(/（填空）/g, '').replace(/[：:]\s*[^·]*$/, ''));
          });
          String(UNIT_BLURB[QUIZ_UNIT] || '').split('·').forEach(push);
          scope.innerHTML = '<span class="quiz-scope-h">涵盖考点</span><ul>' +
            seen.slice(0, 4).map(t => '<li><i></i>' + esc(t) + '</li>').join('') + '</ul>';
        }
        /* 主按钮收进左栏，标题/说明/数字/按钮一条竖线下来 */
        const btn = document.getElementById('btnStart');
        if (copy && btn && btn.parentNode !== copy) copy.appendChild(btn);
        /* 左栏右侧留白那一大片，用一张本单元的线稿图填住（不做标签、不写字） */
        if (copy) {
          /* 线稿图必须跟着当前单元换：以前只在第一次渲染时插一次，
             从 U1 切到 U2 还留着 U1 的直线图，四个单元看起来一模一样。 */
          let art = copy.querySelector('.unit-art');
          if (!art) {
            art = document.createElement('div');
            art.className = 'unit-art';
            art.setAttribute('aria-hidden', 'true');
            copy.appendChild(art);
          }
          art.innerHTML = UNIT_ART[QUIZ_UNIT] || '';
        }
      }
    }
    renderSpecialOptions();
    /* 抽查开场的内容要等题库 747KB 到位才齐；先让静态骨架占满最终高度，
       再把真实卡片一次性显出来，避免 114→756 的长高被记成 CLS。 */
    document.body.classList.add('intro-ready');
    releaseGate();
    $('clockText').textContent = fmt((official ? O.secondsPerModule : S.durationSec) * 1000);
    $('clockLabel').textContent = T('剩余时间', 'Time Remaining');
    $('tbTotal').textContent = official ? 'Section 2 of 2 · Math' : (EN_LANG() ? 'Unit ' + QUIZ_UNIT : '单元 ' + QUIZ_UNIT);
    paintBankPill();
  }

  /* =====================================================================
     INTRO live sync with the practice / mistake stores
     ===================================================================== */
  const MISTAKE_KEYS = [KEY_APP, KEY_OLD, KEY_RESULTS];
  function syncIntroPlan() {
    /* Only a fresh, never-started quiz intro may be recomputed. Started,
       finished, resumed or official-mock sessions must stay untouched. */
    if (OFFICIAL || startClicked || resumeStage || !S) return;
    if (S.stage !== 'intro' || S.startedAt) return;
    const fresh = newSession();
    if (snap(fresh.plan) === snap(S.plan)) return;   // plan really unchanged
    const disk = load(KEY_SESSION);
    adopt(fresh);
    renderIntro();
    /* Keep the shared session in step with the refreshed plan/paper, but never
       overwrite a session another tab has already started or finished. */
    if (!disk || (!disk.startedAt && !disk.finished)) {
      BASE = (disk && Array.isArray(disk.paper)) ? snap(disk) : 'null';
      persist();
    }
  }

  /* =====================================================================
     ANSWER
     ===================================================================== */
  function range() {
    const rg = C.sessionRange(S);
    /* 恢复时已校验过；真出现 null 说明内存里的会话被写坏了，宁可作废也不凑区间 */
    if (!rg) throw new Error('session-invalid');
    return [rg.lo, rg.hi];
  }
  const cur = () => S.paper[S.idx];
  const curQ = () => byId(cur().id);
  const curA = () => S.answers[cur().uid];
  const isLocked = uid => {
    if (S.locked || S.answers[uid].locked) return true;
    /* 后台标签页的 setInterval 会被节流到分钟级：回到前台第一次作答/写盘前，
       先用绝对截止时间补一次判定，避免“已经超时但还能改答案”的窗口。 */
    if (!S.finished && S.startedAt) {
      const timeout = C.sessionTimeout(S, Date.now());
      if (timeout === 'module1') { tick(); return true; }
      if (timeout === 'total') { finalize(true, 'time'); return true; }
    }
    return false;
  };

  function renderAll() {
    try { renderQuestion(); renderNavigator(); tick(); }
    catch (e) {
      if (e && e.message === 'session-invalid') { runtimeVoid(); return; }
      throw e;
    }
  }
  function renderQuestion() {
    const inst = cur(), q = curQ(), a = curA(), [lo, hi] = range();
    window.TD_CURRENT_QID = q.id;   /* 草稿快照按题目 id 归档，错题页才能对上 */
    const pos = S.idx - lo + 1, total = hi - lo + 1;   // 合法会话的区间由 sessionRange 保证非空
    /* 注意：这里不能叫 T —— 模块级 T(zh,en) 是文案选择器，同名会把 776 行的
       T(...) 调用变成「对象不可调用」，模考里凡是带 line-answer 开关的题直接崩。 */
    const TXT = (window.TD_TEXT || {})[q.id] || {};
    const CH = TXT.choices || {};
    const rawStem = (TXT.stem || q.stem || '题干文字暂缺。').trim() || '题干文字暂缺。';
    $('qStem').innerHTML = window.TD_FIG ? (window.TD_FIG.stemHTML ? window.TD_FIG.stemHTML(rawStem) : window.TD_FIG.fmtMath(rawStem)) : esc(rawStem);
    // geometry figure block — inserted as a sibling before #answerArea.
    // renderQuestion runs on every choice click, so clear any prior figure first.
    (function () {
      const qEl = document.getElementById('question');
      const old = qEl.querySelectorAll('.td-figure, .td-figure-pair');
      old.forEach((n) => n.remove());
      if (window.TD_FIG) {
        const fig = window.TD_FIG.showFigure(q);
        if (fig) {
          const w = document.createElement('div');
          w.innerHTML = fig;
          /* 题干写 “shown above / in the table above” 的题，表或图本来在文字上方。
             原来一律插在选项前，表格就跑到题干下面，和 above 自相矛盾（U2-15 实测）。 */
          const figAbove = /shown\s+(?:above|in\s+the\s+(?:table|graph|figure|chart|scatterplot|bar\s+(?:graph|chart))\s+above)|^\s*Note:\s*Figure not drawn to scale\./i.test(rawStem);
          qEl.insertBefore(w.firstChild, figAbove ? $('qStem') : document.getElementById('answerArea'));
        }
      }
    })();
    $('qNum').textContent = String(pos);
    /* 本模块最后一题必须给一个可见的「交卷」出口。原先 btnSubmit 在 HTML 里
       永远 hidden，Next 到 22 又置灰，学生只能先猜「More → 复查与交卷」，
       实测直接卡在最后一题。只在最后一题显示，避免平时占工具条。 */
    var submitBtn = $('btnSubmit');
    if (submitBtn) {
      submitBtn.hidden = S.idx !== hi;
      submitBtn.textContent = EN_LANG() ? 'Submit' : '交卷';
    }
    $('footerSection').textContent = MODE === 'mock' ? 'Section 2, Module ' + S.module + ' of 2'
      : (EN_LANG() ? modeName(MODE) + ' · Unit ' + QUIZ_UNIT : modeName(MODE) + ' · 单元 ' + QUIZ_UNIT);
    /* 320 的底栏被 Prev/Next 夹住，完整题号会截成「Question 22 of 2…」。
       窄屏只留「22 / 22」，信息没少，字能完整显示。 */
    var posText = window.innerWidth <= 360
      ? (EN_LANG() ? pos + ' / ' + total : pos + ' / ' + total + ' 题')
      : (EN_LANG() ? ('Question ' + pos + ' of ' + total) : ('第 ' + pos + ' / ' + total + ' 题'));
    $('questionPosition').textContent = posText;
    /* 读屏别只念「题目导航」，要带当前题号；可访问名必须原样包含屏幕上的
       posText（WCAG 2.5.3）。320 下屏幕是「1 / 22」，不能再念成
       「Question 1 of 22」。 */
    var qnav = $('btnQuestionNav');
    if (qnav) qnav.setAttribute('aria-label', posText + (EN_LANG() ? ', open question menu' : '，打开题目菜单'));

    const locked = isLocked(inst.uid), area = $('answerArea');
    area.innerHTML = '';
    if (q.type === 'mcq') {
      const figList = TXT.figure || [];
      const resolver = window.TD_CHOICE_FIGURES;
      const opt = L => {
        const raw = (CH[L] || '').trim();
        let hit = resolver ? resolver.resolve(q, L, { text: TXT }) : null;
        if (hit && hit.source === 'legacy' && raw) hit = null; /* 旧通路保持「有文字先用文字」 */
        const isFig = figList.indexOf(L) >= 0;
        const visual = !!(hit && (hit.kind === 'image' || hit.kind === 'vector'));
        return { L, raw, isFig, hit, visual };
      };
      if (!optLetters(q.id).some(L => { const it = opt(L); return it.raw || it.visual; })) {
        area.innerHTML = '<div class="drill-choices" role="radiogroup" aria-label="' + T('答案选项', 'Answer choices') + '" data-choices="missing">' +
          '<p class="drill-choice-missing" style="padding:14px 16px;border:1px dashed var(--line);border-radius:10px;color:var(--sub);margin:0">' +
          '选项缺失：这道题的选项在原书里无法识别，本题暂不可作答。</p></div>';
        return;
      }
      var choiceHtml = '<div class="drill-choices" role="radiogroup" aria-label="' + T('答案选项', 'Answer choices') + '">' + optLetters(q.id).map(L => {
        const it = opt(L), selected = a.v === L;
        let disp, cls;
        if (it.raw && !(it.hit && it.hit.source === 'field')) {
          disp = window.TD_FIG ? (window.TD_FIG.fmtChoice || window.TD_FIG.fmtMath)(it.raw, q.id) : esc(it.raw);
          cls = '';
        } else if (it.hit && it.visual) {
          disp = it.hit.html;
          cls = it.hit.cls;
        } else if (it.hit && it.hit.kind === 'missing') {
          disp = it.hit.html;
          cls = it.hit.cls;
        } else {
          disp = '<span class="drill-choice-placeholder">图形或公式选项</span>';
          cls = it.isFig ? ' is-figure is-missing' : '';
        }
        const image = it.visual ? ' is-image-option' : '';
        /* 图形选项的可访问名由 SVG 自己提供，不能被“选项 A”覆盖成四个同音按钮。 */
        const aria = it.visual && !it.raw && !(it.hit && it.hit.graph)
          ? ` aria-label="${T('选项', 'Choice')} ${L}"` : '';
        return `<div class="drill-choice-row" data-choice="${L}">` +
          `<button type="button" class="drill-choice${cls}${image}${selected ? ' is-selected' : ''}" data-choice="${L}"${it.raw && !it.visual ? ' lang="en"' : ''}${aria} role="radio" aria-checked="${selected}" ${locked ? 'disabled' : ''}>` +
          `<span class="drill-choice-letter">${L}</span><span class="drill-choice-text">${disp}</span>` +
          `</button>` +
          (window.TD_CROSSOUT ? window.TD_CROSSOUT.buttonHtml(L, window.TD_CROSSOUT.has(q.id, L), locked) : '') +
          `</div>`;
      }).join('') + '</div>';
      /* 四个选项都是小表格时按原书摆成两列（A/C 上排、B/D 下排） */
      if ((choiceHtml.match(/td-choice-table/g) || []).length >= 4) {
        const stackTbl = (window.TD_CHOICE_TABLE_STACK || {})[q.id];
        choiceHtml = choiceHtml.replace('<div class="drill-choices"', '<div class="drill-choices is-table-choices' +
          (stackTbl ? ' is-table-choices-stacked' : '') + '"');
      }
      area.innerHTML = choiceHtml;
      /* 选项每次点击都整体重画（选项里可能带图/表，局部改类名容易漏状态），
         但重画会把刚按下的按钮连同键盘焦点一起丢掉：实测键盘用户按 Space
         选完 A，焦点掉回 BODY，下一个 Tab 从页面顶端重新走一遍。所以重画后
         把焦点还给同字母的新按钮。方向键按 ARIA 单选组惯例移动并选中。 */
      const choiceBtns = Array.from(area.querySelectorAll('.drill-choice'));
      choiceBtns.forEach((button, i) => {
        button.addEventListener('click', () => {
          if (isLocked(cur().uid)) return;
          const hadFocus = document.activeElement === button;
          curA().v = button.dataset.choice;
          persist(); renderQuestion(); renderNavigator();
          if (hadFocus) {
            const again = area.querySelector('.drill-choice[data-choice="' + button.dataset.choice + '"]');
            if (again && typeof again.focus === 'function') again.focus();
          }
        });
        button.addEventListener('keydown', event => {
          const key = event.key;
          const dir = (key === 'ArrowDown' || key === 'ArrowRight') ? 1
            : (key === 'ArrowUp' || key === 'ArrowLeft') ? -1 : 0;
          if (!dir) return;
          event.preventDefault();
          const next = choiceBtns[(i + dir + choiceBtns.length) % choiceBtns.length];
          if (next && !next.disabled) { next.focus(); next.click(); }
        });
      });
      if (window.TD_CROSSOUT) window.TD_CROSSOUT.bind(area, q.id, locked);
    } else if (q.values && q.values.length > 1) {
      /* 两空 grid-in：判分（TDGrade.dualCorrect）按 "第一空, 第二空" 解析，
         模考页原来只画一个框，一旦卷面出现双空题就永远填不全。这里与讲义页对齐。 */
      const parts0 = safeText(a.v).split(/[,;]/);
      area.innerHTML = '<div class="drill-gridin drill-grid-multi">' + q.values.map((_, i) => {
        const lbl = EN_LANG() ? (i === 0 ? 'First answer' : i === 1 ? 'Second answer' : 'Answer ' + (i + 1))
                             : (i === 0 ? '第一空' : i === 1 ? '第二空' : '第 ' + (i + 1) + ' 空');
        return `<label for="gridAnswer${i}">${lbl}</label>` +
          `<input id="gridAnswer${i}" data-box="${i}" class="editable" type="text" value="${esc((parts0[i] || '').trim())}"` +
          ` autocomplete="off" spellcheck="false" inputmode="decimal" maxlength="6" ${locked ? 'disabled' : ''}>`;
      }).join('') +
        (EN_LANG()
          ? '<p class="drill-input-note"><button type="button" class="exam-spr-link">Student-produced response directions</button></p>'
          : '<p class="drill-input-note">每空可输入整数、小数或分数，例如 12、4.5 或 3/4。</p>') +
        '<p class="drill-input-warn" id="gridWarn" hidden></p></div>';
      const boxes = Array.from(area.querySelectorAll('.drill-grid-multi input'));
      boxes.forEach(n => window.TDGridKeys && window.TDGridKeys.attach(n));
      const gridWarnM = $('gridWarn');
      const capBox = capGridText;
      const commitMulti = () => {
        /* 两空题必须保留空段占位：只填第二空时落库 ",4"，不能 filter 成 "4"，
           否则 dualCorrect 按长度直接判错，连“哪一空漏填”都看不出来。 */
        const parts = boxes.map(n => n.value.trim());
        const any = parts.some(x => x !== '');
        const v = any ? parts.join(',') : '';
        curA().v = v; persist(); renderNavigator();
        const bad = parts.some(t => t && !gridTextOk(t));
        const missing = any && parts.some(t => !t);
        gridWarnM.hidden = !bad && !missing;
        gridWarnM.textContent = bad
          ? (EN_LANG() ? 'Each box accepts digits, a decimal point, a slash, or a minus sign only.' : '每一空只能写数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位')
          : (missing ? (EN_LANG() ? 'One box is still empty; both boxes are required.' : '还有一空没填；两空都填完才算作答') : '');
        boxes.forEach(n => n.classList.toggle('is-invalid', bad && !!n.value.trim()));
        boxes.forEach(n => n.classList.toggle('is-missing', missing && !n.value.trim()));
      };
      boxes.forEach(n => n.addEventListener('input', event => {
        if (isLocked(cur().uid)) return;
        const raw = event.target.value;
        const v = capBox(raw);
        if (v !== raw) event.target.value = v;
        commitMulti();
        if (v !== raw && gridWarnM.hidden) {
          gridWarnM.hidden = false;
          gridWarnM.textContent = EN_LANG()
            ? 'Each box holds 5 characters (a minus sign takes one). Extra characters were dropped.'
            : '每一空只有 5 格（负号单独占一格），多出来的字符没有记进去';
        }
      }));
    } else {
      area.innerHTML = '<div class="drill-gridin">' +
        '<div class="spr-box-wrap">' + `<input id="gridAnswer" class="editable" aria-label="${EN_LANG() ? 'Answer' : '输入答案'}" type="text" value="${esc(safeText(a.v).slice(0, 6))}" autocomplete="off" spellcheck="false" inputmode="decimal" maxlength="6" ${locked ? 'disabled' : ''}>` + '</div>' +
        (EN_LANG()
          ? '<p class="drill-input-note"><button type="button" class="exam-spr-link">Student-produced response directions</button></p>'
          : '<p class="drill-input-note">可输入整数、小数或分数，例如 12、4.5 或 3/4。</p>') +
        '<p class="drill-input-warn" id="gridWarn" hidden></p>' +
        '<div class="spr-preview" aria-hidden="true"><span class="spr-preview-label">' + (EN_LANG() ? 'Answer Preview:' : '答案预览：') + '</span><span class="spr-preview-val"></span></div></div>';
      const gridInput = $('gridAnswer'), gridWarn = $('gridWarn');
      if (gridInput && window.TDGridKeys) window.TDGridKeys.attach(gridInput);
      /* 直接限制：负号不计入长度，正文最多 5 个字符；非法字符当场剔除 */
      const capGrid = capGridText;
      const refreshGridFeedback = () => {
        if (isLocked(cur().uid)) { gridWarn.hidden = true; gridInput.classList.remove('is-invalid'); return; }
        const s = gridInput.value.trim(); let warn = '';
        if (s && /[^0-9./\-]/.test(s)) warn = EN_LANG() ? 'Each box accepts digits, a decimal point, a slash, or a minus sign only.' : '只能输入数字、小数点、斜杠和负号，不要带 %、$、逗号、字母或单位';
        else if (s && !/^-?(?:\d+(?:\.\d+)?|\.\d+|\d+\/\d+)$/.test(s)) warn = EN_LANG() ? 'Invalid format. Enter a decimal (e.g., 0.75) or a fraction (e.g., 3/4).' : '格式无效：可写小数（如 0.75）或分数（如 3/4）';
        gridWarn.hidden = !warn; gridWarn.textContent = warn;
        gridInput.classList.toggle('is-invalid', !!warn);
      };
      gridInput.addEventListener('input', event => {
        if (isLocked(cur().uid)) return;
        const raw = event.target.value;
        const v = capGrid(raw);
        if (v !== raw) event.target.value = v;
        updateSprPreview(area, event.target.value);
        curA().v = v; persist(); renderNavigator(); refreshGridFeedback();
        /* 同 drill：超 5 格被截断必须说一声，否则学生看到的内容与实际记录不一致 */
        if (v !== raw && gridWarn.hidden) {
          gridWarn.hidden = false;
          gridWarn.textContent = EN_LANG()
            ? 'The answer box holds 5 characters (a minus sign takes one). Extra characters were dropped — no %, $, commas or units.'
            : '答题卡只有 5 格（负号单独占一格），多出来的字符没有记进去；% $ 逗号这类符号也不能输入';
          gridInput.classList.add('is-invalid');
        }
      });
      refreshGridFeedback();
      updateSprPreview(area, gridInput.value);
    }
    // line-graph answer toggle (collapsed by default; does not spoil the answer)
    if (window.TD_FIG && window.TD_FIG.hasLine(q)) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'td-line-toggle';
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = T('查看图形答案 · Show graph answer', 'Show graph answer');
      const box = document.createElement('div');
      box.className = 'td-lineanswer'; box.hidden = true;
      area.appendChild(btn); area.appendChild(box);
      btn.addEventListener('click', () => {
        const open = box.hidden; box.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open && !box.dataset.filled) { box.innerHTML = window.TD_FIG.lineAnswer(q); box.dataset.filled = '1'; }
      });
    }
    $('btnMark').setAttribute('aria-pressed', String(!!a.marked));
    $('btnMark').setAttribute('aria-label', EN_LANG() ? (a.marked ? 'Unmark' : 'Mark for Review') : (a.marked ? '取消标记' : '标记本题'));
    $('btnMark').disabled = locked;
    $('markLabel').textContent = EN_LANG() ? (a.marked ? 'Marked for Review' : 'Mark for Review') : (a.marked ? '已标记' : '标记');
    $('btnSubmit').textContent = T('交卷', 'Submit');
    $('btnReview').textContent = EN_LANG() ? 'Review & Submit' : '复查与交卷';
    $('btnPrev').disabled = S.idx <= lo;
    $('btnNext').disabled = S.idx >= hi;
    $('btnPrev').querySelector('.drill-nav-label').textContent = T('上一题', 'Back');
    $('btnNext').querySelector('.drill-nav-label').textContent = T('下一题', 'Next');
    $('btnPrev').setAttribute('aria-label', EN_LANG() ? 'Back' : '上一题');
    $('btnNext').setAttribute('aria-label', EN_LANG() ? 'Next' : '下一题');
    /* 分式/根号/上划线升级成 MathML（LaTeX 式数学排版）；老浏览器里原样跳过 */
    if (window.TD_FIG && window.TD_FIG.upgradeMath) { try { window.TD_FIG.upgradeMath(document.getElementById('question')); } catch (eMML) { } }
  }
  function renderNavigator() {
    const [lo, hi] = range();
    const EN = document.documentElement.getAttribute('data-lang') === 'en';
    $('questionNavTitle').textContent = EN ? 'Question Menu' : '题目导航';
    let html = '';
    for (let i = lo; i <= hi; i++) {
      const inst = S.paper[i], a = S.answers[inst.uid];
      const answered = !!String(a.v || '').trim(), marked = !!a.marked, current = i === S.idx;
      const label = EN
        ? 'Question ' + (i - lo + 1) + ', ' + (answered ? 'answered' : 'not answered') + (marked ? ', marked for review' : '') + (current ? ', current' : '')
        : '第 ' + (i - lo + 1) + ' 题，' + (answered ? '已答' : '未答') + (marked ? '，已标记' : '') + (current ? '，当前题' : '');
      html += `<button type="button" class="${answered ? 'is-answered' : ''}${marked ? ' is-marked' : ''}${current ? ' is-current' : ''}" data-i="${i}" aria-label="${esc(label)}"${current ? ' aria-current="step"' : ''}>${i - lo + 1}</button>`;
    }
    $('questionGrid').innerHTML = html;
  }
  function openNavigator() {
    if (!S || !Array.isArray(S.paper) || !S.paper.length) return;
    try {
      if (window.TD_UI) {
        if (!openNavigator._bound) {
          TD_UI.onOther('nav', function () { closeNavigator(false); });
          openNavigator._bound = true;
        }
        TD_UI.announce('nav');
      }
    } catch (e) { }
    navOpener = document.activeElement;
    renderNavigator();
    $('questionNav').hidden = false;
    if (window.TD_UI && TD_UI.syncExpanded) TD_UI.syncExpanded('questionNav', true);
    document.body.classList.add('drill-nav-open');
    const current = $('questionGrid').querySelector('.is-current') || $('questionGrid').querySelector('button');
    if (current) current.focus();
  }
  function closeNavigator(restoreFocus) {
    $('questionNav').hidden = true;
    if (window.TD_UI && TD_UI.syncExpanded) TD_UI.syncExpanded('questionNav', false);
    document.body.classList.remove('drill-nav-open');
    if (restoreFocus && navOpener) navOpener.focus();
  }
  function accumulateTime() {
    if (!S || !S.paper[S.idx]) return;
    const a = S.answers[S.paper[S.idx].uid];
    if (a && !S.finished) a.spent = (a.spent || 0) + Math.max(0, Date.now() - lastQTs);
    lastQTs = Date.now();
  }
  function goTo(i) {
    /* 未开考（还是 intro 会话）或会话损坏时没有 paper：题号盘/上一题/下一题
       的监听器在开场页也存在（只是按钮隐藏），脚本或辅助技术一旦触发就会
       在 range() 里抛 session-invalid。这里直接当成无效操作，不抛异常。 */
    if (!S || !Array.isArray(S.paper) || !S.paper.length) return;
    const [lo, hi] = range(); i = clamp(i, lo, hi);
    if (i === S.idx) return;
    accumulateTime(); S.idx = i; persist(); renderQuestion(); renderNavigator();
    window.scrollTo(0, 0);
    var scroller = document.querySelector('.exam-main');
    if (scroller) scroller.scrollTop = 0;
  }
  /* Re-read the shared session before every write and replay only the fields
     this tab actually changed on top of it. A stale tab clicking Start can no
     longer erase the answers / score report another tab just persisted. */
  const persist = () => {
    /* 开场页还没开考：不落盘。否则每次打开模考都会在本地写一条 startedAt=0 的
       「坏存档」，下次刷新就触发一次无谓的作废流程（以前还会在页面上弹提示）。 */
    if (S && S.stage === 'intro' && !S.startedAt) return;
    const disk = load(KEY_SESSION);
    let base = null;
    try { base = JSON.parse(BASE); } catch (e) { console.warn('解析会话快照失败', e); }
    const hasPaper = x => x && typeof x === 'object' && !Array.isArray(x) && Array.isArray(x.paper);
    /* Only a LIVE session (started or finished) on disk carries another tab's
       real answers worth preserving. An unstarted intro session is disposable:
       seeding from it would silently replace our freshly built plan/paper with
       a stale one from a different unit/mode sharing the same key. */
    /* 只认「同一份卷」的活会话：mode/单元/卷面必须一致。否则上一页的模考
       （或另一个单元的抽查）会被当成同一场，把旧 paper 拼到新卷上——uid 对不上
       就直接 isLocked 崩页，uid 对上则把旧答案悄悄记到新题上。 */
    const samePaper = !!S && hasPaper(disk) && disk.mode === S.mode &&
      (S.mode !== 'quiz' || String(disk.unitId || '') === String(S.unitId || '')) &&
      snap(disk.paper) === snap(S.paper);
    const diskIsLive = samePaper && (!!disk.startedAt || !!disk.finished);
    const out = diskIsLive ? disk
      : (hasPaper(base) ? JSON.parse(JSON.stringify(base)) : {});
    if (S) {
      const changed = k => snap(S[k]) !== snap(base ? base[k] : undefined);
      const answersChanged = !!S.answers && changed('answers');
      Object.keys(S).forEach(k => {
        if (k === 'answers' && answersChanged) return;   // merged per uid below
        if (changed(k)) out[k] = S[k];
      });
      if (answersChanged) {
        const merged = Object.assign({}, out.answers || {});
        Object.keys(S.answers).forEach(uid => {
          const was = base && base.answers ? base.answers[uid] : undefined;
          if (snap(S.answers[uid]) !== snap(was)) merged[uid] = S.answers[uid];
        });
        out.answers = merged;
      }
      /* BigStore 的 IndexedDB 写入是异步的：save() 只代表排队成功，队列若在
         事务阶段失败，内存/BASE 里已经有这笔答案，磁盘却还是上一版。之后
         persist 按 BASE 做差异比较会认为「没变化」，永远补不回去；交卷时
         还可能用磁盘旧卷覆盖内存，造成无声丢答案。这里在写盘前做一次
         洞修复：内存和 BASE 都非空、磁盘却为空，说明上一笔只活在内存里。 */
      if (out.answers && S.answers) {
        const nonempty = x => !!(x && String(x.v == null ? '' : x.v).trim() !== '');
        const memAnswers = (base && base.answers) || {};
        Object.keys(S.answers).forEach(uid => {
          if (nonempty(S.answers[uid]) && nonempty(memAnswers[uid]) && !nonempty((out.answers || {})[uid])) {
            out.answers[uid] = S.answers[uid];
          }
        });
      }
    }
    const sessionSaved = save(KEY_SESSION, out) && !writeFailed(KEY_SESSION);
    if (!sessionSaved) {
      /* 写盘失败别 adopt：旧实现在这里把内存 BASE 改成没落盘的 out，
         下一次差异比较以为已经在盘上，后续改动永远补不回去。保留上次
         真正落盘的 BASE，下一次 persist 会重新把这批增量带上；同时只提示一次，
         避免每答一题弹一次。 */
      if (!sessionSaveWarned) {
        sessionSaveWarned = true;
        toast('答题进度保存失败：本地存储不可写，刷新后可能丢失', true);
      }
      return false;
    }
    sessionSaveWarned = false;
    clearStickyToastSoon();
    adopt(out);   // memory mirrors the disk value that is now current
    return true;
  };

  /* =====================================================================
     REVIEW (answers can be changed here)
     ===================================================================== */
  function renderReview() {
    if (!S || !Array.isArray(S.paper) || !S.paper.length) { runtimeVoid(); return false; }
    const [lo, hi] = range();
    const EN_UI = document.documentElement.getAttribute('data-lang') === 'en';
    const EN = EN_LANG();
    const cells = [];
    for (let i = lo; i <= hi; i++) {
      const inst = S.paper[i], a = S.answers[inst.uid];
      const answered = !!String(a.v || '').trim(), marked = !!a.marked, current = i === S.idx;
      const label = (EN_UI ? 'Question ' : '第 ') + (i - lo + 1) + (EN_UI ? ', ' : ' 题，') +
        (answered ? (EN_UI ? 'answered' : '已作答') : (EN_UI ? 'not answered' : '未作答')) +
        (marked ? (EN_UI ? ', marked' : '，已标记') : '') +
        (current ? (EN_UI ? ', current' : '，当前题') : '');
      const cls = ['rev-cell', answered ? 'is-answered' : '', marked ? 'is-marked' : '', current ? 'is-current' : ''].join(' ');
      cells.push(`<button type="button" class="${cls}" data-go="${i}" aria-label="${esc(label)}"${current ? ' aria-current="step"' : ''}>${i - lo + 1}</button>`);
    }
    $('revBody').innerHTML = cells.join('');

    const answered = cells.length && Array.from({ length: hi - lo + 1 }, (_, k) => S.answers[S.paper[lo + k].uid].v).filter(Boolean).length;
    const marked = Array.from({ length: hi - lo + 1 }, (_, k) => S.answers[S.paper[lo + k].uid].marked).filter(Boolean).length;
    const RS = EN ? ['Answered', 'Not answered', 'Marked', 'Current section'] : ['已作答', '未作答', '已标记', '当前范围'];
    $('revSummary').innerHTML = `<div class="rev-meta"><span>${RS[0]} <b>${answered}</b></span><i></i><span>${RS[1]} <b>${hi - lo + 1 - answered}</b></span><i></i><span>${RS[2]} <b>${marked}</b></span><i></i><span>${RS[3]} <b>${MODE === 'mock' ? 'Module ' + S.module : MODE_NAME[MODE]}</b></span></div>`;

    /* 复查页只做跳转回看，不在网格内嵌作答控件；改答案回到答题页。 */
    $('revBody').querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
      setStage('answer'); S.idx = +b.dataset.go; renderAll(); window.scrollTo(0, 0);
    }));
    return true;
  }
  function renderSubmit() {
    if (!S || !Array.isArray(S.paper) || !S.paper.length) { runtimeVoid(); return false; }
    const [lo, hi] = range();
    let answered = 0;
    for (let i = lo; i <= hi; i++) if (S.answers[S.paper[i].uid].v) answered++;
    $('subCount').textContent = answered + ' / ' + (hi - lo + 1);
    /* Official Bluebook: finishing Module 1 advances to Module 2 (it does NOT
       end the test); only Module 2 submission finalizes. No score or adaptive
       path is ever revealed mid-test. */
    const m1 = MODE === 'mock' && S.module === 1;
    $('subTitle').textContent = m1 ? 'Finish Module 1?' : T('确认交卷？', 'Confirm submission?');
    $('subDesc').textContent = m1
      ? (EN_LANG() ? 'Math · Module 1 of 2' : '数学 · 第 1 模块 / 共 2 模块')
      : (MODE === 'mock' ? (EN_LANG() ? 'Math · Module 2 of 2' : '数学 · 第 2 模块 / 共 2 模块')
        : T('单元抽查 · 单元 ', 'Unit quiz · Unit ') + QUIZ_UNIT + ' · ' + (hi - lo + 1) + T(' 题', ' questions'));
    $('btnSubConfirm').textContent = m1 ? 'Proceed to Module 2' : T('确认交卷并锁定答案', 'Submit and lock answers');
    const left = hi - lo + 1 - answered;
    $('subWarn').innerHTML = m1
      ? (left
        ? (EN_LANG()
          ? 'You still have ' + left + ' unanswered questions in Module 1; they will count as incorrect. You will not be able to return to Module 1 or change its answers once you move to Module 2.'
          : '第 1 模块还有 ' + left + ' 题未作答，未作答按错误计入成绩。进入第 2 模块后将不能返回第 1 模块，也不能修改第 1 模块的答案。')
        : (EN_LANG() ? 'You will not be able to return to Module 1 or change its answers once you move to Module 2.'
          : '进入第 2 模块后将不能返回第 1 模块，也不能修改第 1 模块的答案。'))
      : (left
        ? T('还有 ' + left + ' 题未作答，交卷后按错误计入成绩。',
          'You still have ' + left + ' unanswered questions; they will count as incorrect after submission.')
        : T('所有题目均已作答。交卷后计时停止、答案锁定且不可修改。',
          'All questions answered. The timer stops and answers lock after submission.'));
    return true;
  }

  /* =====================================================================
     MODULE 2 ROUTING
     ===================================================================== */
  /* 路由样本只算「题库里还找得到」的题。旧实现把 byId 返回 undefined 的题
     直接丢给 C.grade，grade(undefined) 恒 false，等于把已下架题按答错计入，
     系统性地把学生压进 easy 分支（审计 02-005）。 */
  function module2Path() {
    let correct = 0, gradeable = 0, missing = 0;
    for (let i = 0; i < S.m1Size; i++) {
      const inst = S.paper[i], q = byId(inst.id);
      if (!q) { missing++; continue; }
      gradeable++;
      if (C.grade(q, S.answers[inst.uid].v)) correct++;
    }
    const scaled = gradeable ? Math.round((correct / gradeable) * S.m1Size) : S.m1Size;
    S.routing = { correct, gradeable, missing, scaled, path: C.routeModule2(scaled) };
    return S.routing.path;
  }
  function enterModule2() {
    if (MODE !== 'mock' || S.module !== 1) return;
    const path = module2Path();
    S.path = path;
    S.paper = S.paper.concat(S.m2Options[path]);
    S.m2Options[path].forEach(x => { S.answers[x.uid] = { v: '', marked: false, spent: 0, locked: false }; });
    for (let i = 0; i < S.m1Size; i++) S.answers[S.paper[i].uid].locked = true;  // official: cannot return to Module 1
    S.module = 2; S.idx = S.m1Size; S.m2Options = null;
    S.moduleEndsAt = Math.min(S.endsAt, Date.now() + O.secondsPerModule * 1000); // never extends the 70-min clock
    persist(); setStage('answer'); renderAll(); window.scrollTo(0, 0);
    /* Official: no score, no correct count, no harder/easier reveal during the test. */
  }

  /* =====================================================================
     FINALIZE — stop clock, lock answers, build unified result
     ===================================================================== */
  function finalize(auto, reason) {
    if (!S || S.finished) return;
    clearInterval(ticker); ticker = null;
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('focus', tick);
    accumulateTime();
    // An early submit while still in Module 1 must still produce the official
    // 44-question paper: the unopened Module 2 counts as unanswered (0 points).
    if (MODE === 'mock' && S.module === 1 && S.m2Options) {
      const path = module2Path();
      S.path = path;
      const rest = S.m2Options[path];
      S.paper = S.paper.concat(rest);
      rest.forEach(x => { S.answers[x.uid] = { v: '', marked: false, spent: 0, locked: true, notOpened: true }; });
      /* 44 题整卷必须标成 Module 2：parseSession 只认「44 题 + module 2」。
         漏了这一行，Module 1 提前交卷后的成绩页刷新会被判成 shape 坏档，
         35 分钟卷面和成绩页入口一起消失。 */
      S.module = 2;
    }
    S.finished = true; S.locked = true; S.auto = !!auto; S.endReason = reason || 'manual';
    clearAbandoned(S.startedAt);
    try { localStorage.removeItem(KEY_LIVE); } catch (eLive) {}
    const detail = S.paper.map((inst, i) => {
      const inst0 = inst || {}, q = byId(inst0.id), a = (S.answers && S.answers[inst0.uid]) || {}, given = safeText(a.v);
      const ok = C.grade(q, given);
      return { pos: i + 1, uid: inst.uid, id: q.id, unit: q.unit, section: q.section, topic: q.topic,
               source: q.source, image: q.image, hint: q.hint, type: q.type, level: q.level,
               from: inst.from, correct: ok, given,
               answer: q.type === 'grid' && q.answer == null ? q.value : q.answer,
               points: ok ? 1 : 0,
               seconds: Math.round((safeNum(a.spent) || 0) / 1000), marked: isRightFlag(a.marked) };
    });
    const correct = detail.filter(d => isRightFlag(d.correct)).length;
    const est = C.estimateScore(MODE, correct, detail.length, S.path);
    const rep = C.weaknessReport(detail, UNITS, mergedState());
    const elapsed = Math.round((Math.min(Date.now(), S.endsAt) - S.startedAt) / 1000);
    const result = {
      date: Date.now(), mode: MODE, unit: QUIZ_UNIT, sub: null,
      module: S.module, path: S.path, auto: !!auto, reason: S.endReason,
      total: detail.length, correct, elapsed, durationSec: S.durationSec,
      estimate: est, detail, report: compactReport(rep), plan: S.plan, quizMeta: S.quizMeta ? { summary: S.quizMeta.summary } : null
    };
    S.result = result;
    result.o = ownerNow();
    const all = asArr(load(KEY_RESULTS)); all.push(result); if (all.length > 40) all.shift();
    let resultSaved = save(KEY_RESULTS, all) && !writeFailed(KEY_RESULTS);    // independent store; original state untouched
    /* 极端情况下（旧档案/别的键吃满）先丢最老的几条模考，换这一次成绩落盘；
       丢的是可舍弃的旧历史，正在交卷的这一份绝不能丢。 */
    while (!resultSaved && all.length > 6) { all.shift(); resultSaved = save(KEY_RESULTS, all) && !writeFailed(KEY_RESULTS); }
    /* 错题本解析期靠 tdsat_units_hint_v1 决定拉哪些单元的题库。
       模考成绩不在 sections 里，只按练习状态算 hint 会把模考错题整片漏掉：
       错题页加载了 meta 就画空态（2026-12-06 线上复现）。交卷时把 detail
       里判错的单元并进去，hint 才是全的。只并集、不覆盖，练习侧记录不丢。 */
    try {
      var HK = 'tdsat_units_hint_v1';
      var hprev = JSON.parse(localStorage.getItem(HK) || 'null') || {};
      var wset = {};
      asArr(hprev.wrong).forEach(function (u) { if (u >= 1 && u <= 4) wset[u] = 1; });
      detail.forEach(function (d) {
        if (!isRightFlag(d.correct) && String(d.given == null ? '' : d.given).trim() && d.unit >= 1 && d.unit <= 4) wset[d.unit] = 1;
      });
      localStorage.setItem(HK, JSON.stringify({ v: 1, wrong: Object.keys(wset).map(Number).sort(), answered: asArr(hprev.answered), ts: Date.now() }));
    } catch (eHintX) { }
    persist();
    /* 匿名账号在本场建立后，开考时用的 guest 键会留下半张旧卷；
       同一份卷面已经在本账号键下完成，就把那份未完成的 guest 副本清掉，
       否则退出登录后会被误判成「还能继续」，看到的是 42/44 的半卷。 */
    try {
      if (KEY_SESSION !== KEY_SESSION_SCOPE) {
        var guestCopy = load(KEY_SESSION_SCOPE);
        if (guestCopy && guestCopy.mode === S.mode && !guestCopy.finished &&
            Array.isArray(guestCopy.paper) && snap(guestCopy.paper) === snap(S.paper)) {
          localStorage.removeItem(KEY_SESSION_SCOPE);
        }
      }
    } catch (eClean) { }
    renderResult(); setStage('result'); window.scrollTo(0, 0);
    if (!resultSaved) toast('成绩保存失败：本地存储不可写，刷新后这次成绩可能丢失', true);
  }

  /* 「无需补强」这句空态原来在两个区块各写一遍，其中一个多一个句号。
     现在和记录页共用 grade-explain.js 的判断：只有真全对才敢说全对。 */
  function emptyPriority(EN) {
    const X = window.TDExplain;
    /* 结论只有 grade-explain.js 一个出口。它没加载时不许自己回一句「全部答对」——
       那正是这次要根除的第七份口径，而且会在坏网络下给用户一个假的满分结论。 */
    const f = X ? X.facts(S.result || {}, { mode: MODE }) : null;
    if (!f) return EN ? 'Priority hints unavailable right now.' : '补强建议暂时无法判断。';
    return X.emptyPriorityText(f, EN);
  }

  /* 成绩页的数据层：一次把「账」算清楚，视图层只负责画。
     卷长封顶、correct 坏值兜底、「答错 / 未作答」拆分这三件事原来在这里和
     记录页各写一份（记录页那份见 history-page.js 的 scoreParts），
     两边口径已经分叉——现在统一走 grade-explain.js 的 facts()。 */
  function resultFacts(r) {
    const detail0 = asArr(r.detail).filter(isRec);
    const f = window.TDExplain
      ? window.TDExplain.facts(r, { mode: MODE })
      /* grade-explain.js 没加载：数字一律不猜。以前这里兜成 correct:0 / pct:0，
         一张全对的卷子会被印成「0%」——比白屏更糟，用户会以为系统判错了。 */
      : { total: detail0.length, correct: 0, pct: 0, blankShown: 0, wrongShown: 0, usable: false, degraded: true };
    const est = asObj(r.estimate), rep = asObj(r.report);
    /* 报告里的数组可能混进 null / 数组 / 数字（云端合并、半截写入）：
       先按「真对象」过滤，视图层不用再判一次。 */
    const units = asArr(rep.units).filter(isRec);
    const topics = asArr(rep.topics).filter(isRec);
    const priority = asArr(rep.priority).filter(isRec);
    const rElapsed = safeNum(r.elapsed);
    const rDuration = safeNum(r.durationSec);
    return {
      facts: f, detail0,
      degraded: !!f.degraded,
      total: f.total, correct: f.correct, pct: f.pct,
      /* 「未作答」只在明细覆盖整卷时才敢独立成列：中途交卷时没碰过的题在 detail
         里同样是 correct=false、given 为空，旧口径 total-correct 把它们一起印成
         「错题数」，只答 1 题的卷面会报「错题 19」。 */
      blankCount: f.blankShown, wrongCount: f.wrongShown,
      splitBlank: f.blankShown > 0,
      elapsed: rElapsed != null && rElapsed > 0 ? rElapsed : 0,
      durationSec: rDuration != null && rDuration > 0 ? rDuration : 0,
      est, rep,
      units, topics, priority,
      /* 只有模考换算 200–800 分；越界的（999 / 0 / 负数）当「—」，与记录页同一口径。 */
      /* 200–800 与 0–44 的夹取由 grade-explain.js 单点给出（记录页共用）。 */
      scaled: window.TDExplain ? window.TDExplain.scaledOf(r) : null,
      rawTxt: (() => {
        const n = window.TDExplain ? window.TDExplain.rawOf(r) : null;
        return (n == null ? '—' : n) + ' / 44';
      })(),
      isMock: MODE === 'mock'
    };
  }

  function renderResult() {
    const r = S.result; if (!r) return;
    const EN = document.documentElement.getAttribute('data-lang') === 'en';
    const CJK = /[\u4e00-\u9fff]/;
    const F = resultFacts(r);
    const { detail0, total, correct, pct, scaled, isMock, elapsed, durationSec, est,
      units, topics, priority, rawTxt, splitBlank, wrongCount, blankCount } = F;
    const wrongLabel = splitBlank ? (EN ? 'Incorrect / Blank' : '答错 / 未答') : null;
    /* degraded：算不出真账就别印数字（见 resultFacts 的兜底）。 */
    const DASH = '—';
    const wrongCell = F.degraded ? DASH : (splitBlank ? `${wrongCount} / ${blankCount}` : `${wrongCount}`);
    /* 旧存档/云端合并可能把 mode 写成大写或漏掉：按当前页面的 MODE 兜底，
       否则单元抽查的成绩页会印成「模考」，大写记录会印成「QUIZ」。 */
    const modeRaw = safeText(r.mode).trim();
    const modeKey = modeRaw.toLowerCase();
    /* 已知 mode 按界面语言给名；记录缺 mode 用当前页面兜底；完全未知的 mode 原样留着当排查线索。 */
    const modeKnown = Object.prototype.hasOwnProperty.call(MODE_NAME, modeKey);
    const modeTxt = (modeKnown || !modeRaw) ? modeName(modeKnown ? modeKey : MODE) : modeRaw;
    /* 云端/旧版可能把 Date.now() 存成字符串；new Date('1700...') 是 Invalid，
       成绩页日期会变成 —。数字字符串先转时间戳，其他交给 Date 解析。 */
    /* date 可能是 null/0（旧存档/云端合并）：new Date(null) 会显示 1970 年。
       数字字符串先按时间戳；ISO 字符串才交给 Date 解析；空/0 一律显示「—」。 */
    /* true/false 的 Number() 是 1/0：旧记录日期是布尔时也会落进 1970。 */
    const dateNum = typeof r.date === 'boolean' || (typeof r.date === 'object' && !(r.date instanceof Date)) ? NaN : Number(r.date);
    const dateRaw = typeof r.date === 'string' ? r.date.trim() : '';
    const dateObj = Number.isFinite(dateNum) && dateNum > 0
      ? new Date(dateNum)
      : (dateRaw && !Number.isFinite(dateNum) ? new Date(dateRaw) : null);
    const dateTxt = !dateObj || isNaN(dateObj.getTime()) ? '—' : dateObj.toLocaleString(EN ? 'en-US' : 'zh-CN');
    $('resTitle').textContent = MODE === 'mock' ? 'Score Report' : (EN ? 'Practice Report' : modeTxt + ' · 成绩报告');
    const statusTxt = EN
      ? ((isTrueFlag(r.auto) ? 'Auto-submitted when time expired' : 'Submitted manually') + ' · Answers locked' +
         (MODE === 'mock' ? ' · Module 2 path: ' + (r.path === 'hard' ? 'harder' : r.path === 'easy' ? 'easier' : 'not reached') : ''))
      : ((isTrueFlag(r.auto) ? '计时归零自动交卷' : '手动交卷') + ' · 答案已锁定' +
         (MODE === 'mock' ? ' · Module 2 路径：' + (r.path === 'hard' ? 'harder' : r.path === 'easy' ? 'easier' : '未进入') : ''));
    /* 320 下整串日期+状态会在「手 / 动交卷」中间断行：日期与状态各自成块，
       中间分隔点只在 361px 以上显示，窄屏两行都从短语边界开始。 */
    const resSub = $('resSub');
    resSub.textContent = '';
    const dateSpan = document.createElement('span');
    dateSpan.className = 'res-sub-date';
    dateSpan.textContent = dateTxt;
    const sepSpan = document.createElement('span');
    sepSpan.className = 'res-sub-sep';
    sepSpan.textContent = ' · ';
    const stateSpan = document.createElement('span');
    stateSpan.className = 'res-sub-state';
    stateSpan.textContent = statusTxt;
    resSub.append(dateSpan, sepSpan, stateSpan);
    /* isMock / rawTxt 由 resultFacts() 统一给出，这里不再重算。 */
    applyQuizCopy();
    /* 同一张成绩页在「单元抽查」和「单元练习」都会出现：抽查写「练习」会让
       学员以为自己点错了卷种（页头明明写着抽查）。按当前卷种给准确名称。 */
    $('resScoreLabel').textContent = isMock ? T('预估 SAT 数学分数 · 200–800', 'Estimated SAT Math Score · 200–800')
      : MODE === 'quiz' ? T('本次抽查正确率', 'Accuracy on this quiz')
        : T('本次练习正确率', 'Accuracy on this practice');
    $('resScore').innerHTML = isMock
      ? (F.degraded || scaled == null ? DASH : scaled) + (F.degraded ? '' : '<small> / 800</small>')
      : (F.degraded ? DASH : pct + '<small>%</small>');
    const resPath = $('resPath');
    if (isMock) {
      /* 320 下整串「Raw score 0 / 44 · Adaptive path: easier」会把 easier
         单独甩到第二行；原始分与路径各自成块，窄屏从短语边界换行。 */
      const rawLabel = (EN ? 'Raw score ' : '原始分 ') + rawTxt;
      const adaptiveLabel = (EN ? 'Adaptive path: ' : '参考路径 ') + (est.path === 'easy' ? 'easier' : 'harder');
      resPath.textContent = '';
      const rawSpan = document.createElement('span');
      rawSpan.className = 'res-path-raw';
      rawSpan.textContent = rawLabel;
      const pathSep = document.createElement('span');
      pathSep.className = 'res-path-sep';
      pathSep.textContent = ' · ';
      const adaptiveSpan = document.createElement('span');
      adaptiveSpan.className = 'res-path-adaptive';
      adaptiveSpan.textContent = adaptiveLabel;
      resPath.append(rawSpan, pathSep, adaptiveSpan);
    } else {
      /* 大数字和统计表里已经有正确率、答对/总题了，副标题再报一遍只是噪音：只留题数。 */
      resPath.textContent = EN ? total + ' questions' : '共 ' + total + ' 题';
    }
    const avg = total ? Math.round(elapsed / total) : 0;
    /* seconds 可能是布尔/Infinity/对象：Number(true) 会变成 1 秒，
       Infinity 会把「最长单题」算成 Infinity。统一走 safeNum。 */
    const slow = Math.max(0, ...detail0.map(d => safeNum(d.seconds) || 0));
    const KV = EN
      ? ['Correct / Total', 'Accuracy', 'Raw score (1 pt each)', 'Total time', 'Average per question', 'Longest question', 'Incorrect', 'Time limit / Used']
      : ['答对 / 总题', '正确率', '原始分（每题 1 分）', '总用时', '平均每题', '最长单题', '错题数', '限时 / 实耗'];
    /* 单元抽查不限时、也不折算 44 题原始分。旧表把模考的 8 行原样印到抽查成绩上：
       「原始分 1 分」「限时 31:40 / 00:04」是假信息，「正确率」又与大数字重复。
       抽查只留 4 行真数据；模考继续保留完整 8 行。 */
    const scoreCell = F.degraded ? DASH : `${correct} / ${total}`;
    const pctCell = F.degraded ? DASH : `${pct}%`;
    const ptsCell = F.degraded ? DASH : `${correct}${EN ? ' pts' : ' 分'}`;
    const rows = isMock ? [
      [KV[0], scoreCell],
      [KV[1], pctCell],
      [KV[2], ptsCell],
      [KV[3], fmt(elapsed * 1000)],
      [KV[4], fmt(avg * 1000)],
      [KV[5], fmt(slow * 1000)],
      [wrongLabel || KV[6], wrongCell],
      [KV[7], `${fmt(durationSec * 1000)} / ${fmt(elapsed * 1000)}`]
    ] : [
      [KV[0], scoreCell],
      [KV[3], fmt(elapsed * 1000)],
      [KV[4], fmt(avg * 1000)],
      [wrongLabel || KV[6], wrongCell]
    ];
    $('resKV').innerHTML = rows.map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join('');
    $('resBasis').textContent = isMock
      ? (EN_LANG()
          ? 'Estimate converts raw points to the 200–800 scale. It is a practice estimate, not an official score.'
          : (typeof est.basis === 'string' && est.basis ? est.basis + '。' : '') + O.scaleNote)
      : MODE === 'quiz'
        ? (EN ? 'Unit quizzes report accuracy and the missed-question distribution only; they do not convert to an SAT score.' : '单元抽查只统计本次正确率与错题分布，不换算 SAT 分数。')
        : (EN ? 'Unit practice reports accuracy and the missed-question distribution only; it does not convert to an SAT score.' : '单元练习只统计本次正确率与错题分布，不换算 SAT 分数。');

    $('resUnits').innerHTML = units.map(u => {
      const unitKey = safeText(u.unit), nm = EN ? (UNIT_EN[unitKey] || safeText(u.name)) : safeText(u.name).replace(/\s*·\s*第\s*\d+\s*题\s*$/, '');
      const rate = safeNum(u.rate) || 0, wrong = safeNum(u.wrong) || 0, n = safeNum(u.n) || 0;
      /* u.rate 是错误率，条宽必须画错误率；旧式 1-rate 会让全错单元显示空条。 */
      return `<div class="kp-row"><span class="nm" title="${esc(nm)}">${esc(nm || '—')}</span>
      <span class="bar"><i style="width:${Math.round(rate * 100)}%;background:${rate > .5 ? 'var(--bad)' : rate > 0 ? 'var(--warn)' : 'var(--ok)'}"></i></span>
      <span class="pct">${EN ? 'Wrong ' : '错 '}${wrong}/${n}</span></div>`;
    }).join('') || `<div class="small muted">${emptyPriority(EN)}</div>`;
    /* 同一个知识点的多道错题要合并成一行，别一行一个「· 第 N 题」 */
    const cleanTopic = v => safeText(v).replace(/\s*·\s*(?:第\s*\d+\s*题|Question\s+\d+)\s*$/i, '').trim();
    const topicAgg = [];
    topics.forEach(t => {
      const nm = cleanTopic(t.name) || '—';
      let row = topicAgg.find(x => x.name === nm);
      if (!row) { row = { name: nm, wrong: 0, n: 0 }; topicAgg.push(row); }
      row.wrong += safeNum(t.wrong) || 0;
      row.n += safeNum(t.n) || 0;
    });
    topicAgg.sort((a, b) => b.wrong - a.wrong);
    $('resTopics').innerHTML = (EN ? topicAgg.filter(t => !CJK.test(t.name)) : topicAgg).slice(0, 12).map(t => {
      const nm = t.name, wrongRate = t.n ? t.wrong / t.n : 0, wrong = t.wrong, n = t.n;
      return `<div class="kp-row"><span class="nm" title="${esc(nm)}">${esc(nm || '—')}</span>
      <span class="bar"><i style="width:${Math.round(wrongRate * 100)}%;background:${wrongRate > .5 ? 'var(--bad)' : wrongRate > 0 ? 'var(--warn)' : 'var(--ok)'}"></i></span>
      <span class="pct">${T('错 ','Wrong ')}${wrong}/${n}</span></div>`;
    }).join('');
    /* 报告里的 priority/topics 是按「知识点 · 第 N 题」逐题生成的；
       直接渲染会在英文页把同一个知识点拆成十几行，还会把“Question 14”当知识点名。
       这里按清理后的名字合并，错题 id 去重，rate 重新按合计计算。 */
    const prioAgg = [];
    (EN ? priority.filter(p => !CJK.test(safeText(p.name))) : priority).forEach(p => {
      const nm = cleanTopic(p.name) || '—';
      const type = safeText(p.type) === 'unit' ? 'unit' : 'skill';
      let row = prioAgg.find(x => x.name === nm && x.type === type);
      if (!row) {
        row = { name: nm, type: type, wrong: 0, total: 0, wrongIds: [], rate: null,
          reason: safeText(p.reason), action: safeText(p.action) };
        prioAgg.push(row);
      }
      row.wrong += safeNum(p.wrong) || 0;
      row.total += safeNum(p.total) || 0;
      asArr(p.wrongIds).map(safeText).filter(Boolean).forEach(id => {
        if (row.wrongIds.indexOf(id) < 0) row.wrongIds.push(id);
      });
      row.rate = row.total ? row.wrong / row.total : (p.rate != null ? safeNum(p.rate) : null);
    });
    $('resPriority').innerHTML = prioAgg.map(p => {
      const nm = safeText(p.name) || '—', ids = asArr(p.wrongIds).map(safeText).filter(Boolean);
      const reason = EN
        ? 'Missed ' + (safeNum(p.wrong) || 0) + ' of ' + (safeNum(p.total) || 0) + (p.rate != null ? ' (' + Math.round((safeNum(p.rate) || 0) * 100) + '% missed)' : '')
        : safeText(p.reason);
      const action = EN
        ? (p.type === 'unit' ? 'Redo these missed questions first, then review the topics below in order' : 'Targeted Practice on this topic')
        : safeText(p.action);
      return `<div class="prio-item">
      <div style="flex:1"><b>${esc(nm)}</b> <span class="tiny muted">${p.type === 'unit' ? T('单元', 'Unit') : T('知识点', 'Skill')}</span>
        <div class="small muted" style="margin-top:2px">${esc(reason)}</div>
        <div class="tiny" style="margin-top:3px;color:var(--blue-strong)">${esc(action)}</div>
        <div class="tiny muted" style="margin-top:3px">${EN ? 'Missed questions: ' : '对应错题：'}${esc(ids.join(EN ? ', ' : '、')) || '—'}</div></div></div>`;
    }).join('') || `<div class="small muted">${EN ? 'No missed questions in this practice' : '本次无错题'}</div>`;
    /* result-priority: 把「复习优先级」移到分数之前——先给下一步，再给数字。DOM 层移动，阅读顺序一致 */
    (function(){var st=document.getElementById('stage-result');if(!st)return;var sc=st.querySelector('.exam-score-panel'),pr=st.querySelector('.exam-priority-panel');if(sc&&pr&&sc.parentNode&&pr.parentNode===sc.parentNode&&pr.nextElementSibling!==sc){sc.parentNode.insertBefore(pr,sc);}})();
    renderTypeSummary();
    renderResultList();
  }
  /* 有些填空的「正确答案」只有给评分用的近似小数（22.333333333333332），
     直接印出来没人认得出；超过 6 位小数的收窄一下。 */
  function tidyNum(v) {
    const s = String(v == null ? '' : v).trim();
    if (!/^-?\d+\.\d{6,}$/.test(s)) return s;
    const n = parseFloat(s);
    if (!isFinite(n)) return s;
    const cut = Math.abs(n) < 1 ? n.toFixed(4) : n.toFixed(3);
    return cut.replace(/0+$/, '').replace(/\.$/, '');
  }

  function renderResultList() {
    const r = S.result, allD = asArr(r.detail).filter(isRec);
    /* 「只看错题」不夹带未作答：没碰过的题 correct=false 但 given 为空，
       混进来会显示「你的答案 —」，让人以为答错了一道空题。 */
    const hasGiven = allD.some(d => Object.prototype.hasOwnProperty.call(d, 'given'));
    const isBlank = d => hasGiven && !String(d.given == null ? '' : d.given).trim();
    const list = resultTab === 'wrong' ? allD.filter(d => !isRightFlag(d.correct) && !isBlank(d))
      : resultTab === 'marked' ? allD.filter(d => isRightFlag(d.marked))
      : allD;
    const EN = document.documentElement.getAttribute('data-lang') === 'en';
    const AN = window.TD_ANALYSIS;
    const markedN = allD.filter(d => isRightFlag(d.marked)).length;
    const wrongN = allD.filter(d => !isRightFlag(d.correct) && !(hasGiven && !String(d.given == null ? '' : d.given).trim())).length;
    const mkCount = $('tabResMarkCount'); if (mkCount) mkCount.textContent = markedN ? String(markedN) : '';
    const mkTab = $('tabResMarked'); if (mkTab) mkTab.hidden = markedN === 0;
    const wrTab = $('tabResWrong'); if (wrTab) wrTab.hidden = wrongN === 0;
    const tabsWrap = mkTab && mkTab.parentNode; if (tabsWrap && tabsWrap.classList.contains('exam-tabs')) tabsWrap.hidden = markedN === 0 && wrongN === 0;
    $('resList').innerHTML = list.map(d => {
      const did = safeText(d.id) || '—';
      const crossed = window.TD_CROSSOUT ? window.TD_CROSSOUT.list(did) : [];
      const dUnit = safeText(d.unit) || '—', dType = safeText(d.type), dPoints = safeNum(d.points), dSeconds = safeNum(d.seconds) || 0;
      const dTopic = safeText(d.topic), dGiven = safeText(d.given), dHint = safeText(d.hint), dPos = safeText(d.pos) || '?';
      const bankQ = BANK.find(x => x.id === did) || {};
      /* 旧存档的 detail 可能是 answer:null（37 道填空只有 value，scoreSession 修复前直接透传）：
         逐题回顾的「正确答案」会印成「—」。按 answer → value → 题库 answer/value/values 兜底，
         让已经交卷的历史记录也能显示答案，而不是只有记录页能补。 */
      let dAnswer = safeText(d.answer) || safeText(d.value);
      if (!dAnswer) {
        dAnswer = safeText(bankQ.answer);
        if (!dAnswer && bankQ.type === 'grid')
          dAnswer = safeText(bankQ.value) || (Array.isArray(bankQ.values) ? bankQ.values.join(', ') : '');
      }
      const okFlag = isRightFlag(d.correct);
      /* 未作答和答错分开：同一页上方的 KV 已经把 Incorrect / Blank 分开数，
         逐题行却给空白题打红叉、还写「错因」，会被读成「这道我答错了」。 */
      const dBlank = !okFlag && isBlank(d);
      const flagTxt = okFlag ? '✓' : (dBlank ? '–' : '✗');
      const flagLabel = okFlag ? (EN ? 'Correct' : '答对') : (dBlank ? (EN ? 'Not answered' : '未作答') : (EN ? 'Incorrect' : '答错'));
      const dUnitName = unitName(dUnit);
      const meta = (dUnitName ? dUnitName + ' · ' : '') + (dType === 'grid' ? (EN ? 'Grid-in' : '填空') : (EN ? 'Multiple choice' : '选择'));
      const ptsTxt = dPoints == null ? '—' : (EN ? dPoints + ' pt' : dPoints + ' 分');
      /* 题号已经在 Q${dPos} 上报过一次了，知识点名后面再拖「· 第 12 题」只是噪音。 */
      const topicNameHtml = (raw) => esc(String(raw || '—').replace(/\s*·\s*第\s*\d+\s*题$/, ''));
      let causeHtml = '';
      /* 空白题没有作答，谈不上「错在哪」；只保留一句中性说明，避免把跳过的题
         诊断成概念错误。 */
      if (dBlank) causeHtml = `<div class="rev-cause rev-blank-note">${EN ? 'No answer recorded — skipped, or the clock ran out.' : '本题没有留下答案：跳过，或时间用完。'}</div>`;
      else {
        if (!okFlag && AN && !EN) causeHtml = `<div class="rev-cause">错因 · ${esc(AN.analyze(bankQ, dGiven, (window.TD_TEXT || {})[did]).title)}`;
        if (!okFlag && dHint && !EN) causeHtml += (causeHtml ? '<br>' : '<div class="rev-cause">') + '提示 · ' + esc(dHint);
      }
      if (causeHtml) causeHtml += '</div>';
      return `<div class="rev-item ${okFlag ? 'ok' : (dBlank ? 'blank' : 'no')}">
      <span class="rev-flag" role="img" aria-label="${flagLabel}" title="${flagLabel}">${flagTxt}</span>
      <div class="rev-main">
        <div class="rev-line1">
          <b class="rev-q">Q${esc(dPos)}</b>
          ${isRightFlag(d.marked) ? `<span class="res-mark-badge">${EN ? 'Marked' : '已标记'}</span>` : ''}
          <span class="rev-topic">${EN ? '' : topicNameHtml(dTopic)}</span>
          <span class="rev-meta">${meta} · ${ptsTxt}${d.from === 'wrong' ? (EN ? ' · Previously missed' : ' · 历史错题') : ''}</span>
        </div>
        <div class="rev-line2">${EN ? 'Time ' : '用时 '}${fmt(dSeconds * 1000)}${crossed.length ? (EN ? ' · Crossed out ' : ' · 已划掉 ') + crossed.join(', ') : ''}</div>
        <div class="rev-ans">
          <span class="rev-chip ${okFlag ? 'ok' : (dBlank ? 'blank' : 'no')}"><span class="rev-chip-label">${EN ? 'Your answer' : '你的答案'}</span><i>${esc(tidyNum(dGiven) || '—')}</i></span>
          <span class="rev-chip ok"><span class="rev-chip-label">${EN ? 'Correct answer' : '正确答案'}</span><i>${esc(tidyNum(dAnswer) || '—')}</i></span>
        </div>
        ${causeHtml}</div></div>`;
    }).join('') || `<div class="small muted">${EN ? 'No incorrect answers' : '无错题'}</div>`;
  }

  /* 本次错题按错因类型聚合：仅依据作答内容归类，给出共性改进方向 */
  function renderTypeSummary() {
    const box = $('resTypes'); if (!box) return;
    const r = S.result, AN = window.TD_ANALYSIS;
    const EN = document.documentElement.getAttribute('data-lang') === 'en';
    if (!r || !AN) return;
    const groups = AN.aggregate(asArr(r.detail).filter(isRec), BANK, window.TD_TEXT || {});
    if (!groups.length) { box.innerHTML = '<div class="small muted">' + emptyPriority(EN) + '</div>'; return; }
    box.innerHTML = groups.map(g => `<div class="prio-item"><span class="prio-lv ${'c' + g.count}">${g.count}</span>
      <div style="flex:1"><b>${esc(g.label)}</b> <span class="tiny muted">${g.ids.length}${EN ? ' questions' : ' 题'}</span>
        <div class="tiny" style="margin-top:3px;color:var(--blue-strong)">${esc(g.fix)}</div></div></div>`).join('');
  }

  /* =====================================================================
     TOOLS — verbatim Bluebook Directions / Reference; embedded Desmos
     is available in the official mock only, never in practice or quiz.
     ===================================================================== */

  /* =====================================================================
     Anti copy / paste / drag — answer page & review page
     ===================================================================== */
  function installProtection() {
    ['copy', 'cut', 'paste', 'contextmenu', 'selectstart', 'dragstart'].forEach(evt =>
      document.addEventListener(evt, e => {
        const inTool = e.target.closest && e.target.closest('#bbModalLayer, #bbCalcPanel');
        /* 账号面板里的密码框/验证码不是试题内容，必须允许正常粘贴；
           否则整页的防复制会把登录框一起锁死，也会被无障碍审计判为禁止粘贴。 */
        const inAccount = e.target.closest && e.target.closest('.td-acct-panel');
        /* 意见箱是普通表单，不是试题内容；整页防复制不能把反馈框一起锁死。 */
        const inFeedback = e.target.closest && e.target.closest('#fbPanel');
        /* 只放行「向自己的答案框粘贴」；题干、选项、图表面板仍然禁止。
           input 事件会再跑 capGridText/gridTextOk，粘贴进来的逗号、单位、
           字母仍会被清洗，不会原样落库（审计 02-002 / 02-008）。 */
        const inAnswer = e.target && e.target.closest &&
          e.target.closest('input.editable, textarea.editable, .gridmini, .drill-grid, .drill-grid-multi');
        if (inTool || inAccount || inFeedback) return; // reference sheet / Desmos / account / feedback must stay usable
        if (inAnswer && (evt === 'paste' || evt === 'selectstart')) return;
        e.preventDefault(); e.stopPropagation();
        if (evt === 'paste' || evt === 'copy' || evt === 'cut') toast(EN_LANG() ? 'Copying or pasting test content is not allowed during the test.' : '考试期间禁止复制 / 粘贴题目与选项内容');
      }, true));
    document.addEventListener('keydown', e => {
      const mod = e.metaKey || e.ctrlKey, k = (e.key || '').toLowerCase();
      const inAnswer = e.target && e.target.closest &&
        e.target.closest('input.editable, textarea.editable, .gridmini, .drill-grid, .drill-grid-multi');
      const inAccount = e.target && e.target.closest && e.target.closest('.td-acct-panel');
      const inFeedback = e.target && e.target.closest && e.target.closest('#fbPanel');
      if (inAccount || inFeedback) return;
      if (mod && k === 'v' && inAnswer) return;   // let the paste event sanitize the answer
      if (mod && ['c', 'v', 'x'].indexOf(k) >= 0) { e.preventDefault(); e.stopPropagation(); return; }
      if (mod && k === 'a' && !inAnswer) { e.preventDefault(); }
      if (mod && k === 'p') e.preventDefault();
    }, true);
    // block programmatic clipboard reads too
    try { if (navigator.clipboard) navigator.clipboard.readText = () => Promise.reject(new Error('blocked')); } catch (e) { console.warn('禁用剪贴板读取未生效', e); }
  }

  /* =====================================================================
     Events
     ===================================================================== */
  /* 「本单元 268 题」这条题库胶囊：单位词按界面语言写死，
     避免中英混排（i18n 逐节点翻译管不到拼在 HTML 里的那半个词）。 */
  /* 「本单元 268 题」这条题库胶囊整条按界面语言重写 innerHTML，而不是只改里面的某段文本：
     几个并发补丁来回覆盖 exam.html，旧结构（「本单元 <span>268</span> 题」）随时会被写回来，
     那时英文界面就剩一个孤零零的中文「题」。这里自己重建结构，HTML 被回写也能自愈。 */
  function paintBankPill() {
    const en = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en');
    const total = String(OFFICIAL ? 0 : ((UNITS.find(u => u.id === QUIZ_UNIT) || {}).total || BANK.length));
    const pill = $('bankPill');
    if (!pill) return;
    /* 这里显示的是本单元题库总量，不是本节抽出的题数；旧文案「本单元 268 题」
       和同页「本节共 20 题」并排时容易被读成互相矛盾的两个数字。 */
    pill.innerHTML = (en ? 'Bank ' : '题库 ') + '<span id="bankCount">' + total + '</span>' + (en ? '' : ' 题');
    pill.title = en
      ? 'Full question bank for this unit; the section draws a subset.'
      : '本单元题库总量；本节只抽取其中一部分。';
    /* 读屏用户看不到 title 的悬浮提示；把「本节只抽一部分」也写进可访问名，
       否则同页的题库总量和本节题数仍会被读成互相矛盾的两个数字。 */
    pill.setAttribute('aria-label', en
      ? 'Question bank: ' + total + ' questions in this unit; the section draws a subset.'
      : '本单元题库共 ' + total + ' 题；本节只抽取其中一部分。');
  }
  /* 这些提示在英文界面/模考里也要是英文：字典里已有整句翻译，但 toast 不走 DOM
     翻译（它是后插入的纯文本），所以在这里补一张精确匹配表。只影响中文原文，
     已经是英文的提示原样通过；调用点保持中文，测试和历史文案都不用改。 */
  const TOAST_EN = {
    '旧卷留档写入失败：本地存储不可写，原会话已保留；清出空间后刷新可重试': 'Couldn’t archive the old paper — local storage is not writable. The session is kept; free up space and refresh to retry.',
    '答题进度保存失败：本地存储不可写，刷新后可能丢失': 'Couldn’t save progress — local storage is not writable. Refreshing may lose it.',
    '成绩保存失败：本地存储不可写，刷新后这次成绩可能丢失': 'Couldn’t save the score — local storage is not writable. Refreshing may lose this result.',
    '剩余 5 分钟。': '5 minutes left.'
  };
  function toast(msg, sticky) {
    if (toast._sticky && !sticky) return;
    if (EN_LANG() && TOAST_EN[msg]) msg = TOAST_EN[msg];
    const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t);
    toast._gen = (toast._gen || 0) + 1;
    toast._sticky = !!sticky;
    if (sticky) return;
    toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  /* 写盘恢复后收起常驻提示要慢一拍：BigStore 的失败事件是异步来的，
     立刻收会跟事件抢跑，提示刚亮又被自己关掉。 */
  function clearStickyToastSoon() {
    if (!toast._sticky) return;
    const g = toast._gen;
    setTimeout(() => {
      if (g !== toast._gen) return;
      toast._sticky = false;
      const t = $('toast'); if (t) t.classList.remove('show');
    }, 600);
  }
  /* 异步写盘失败事件：save() 早已返回 true，必须在这里补一次可见提示。
     只认模考会话与成绩，别让设备归属/草稿的失败弹到学员脸上。 */
  window.addEventListener('td:storage-write-failed', function (ev) {
    const k = String((ev && ev.detail && ev.detail.key) || '');
    if (k.indexOf(KEY_SESSION_BASE) === 0) {
      if (!sessionSaveWarned) {
        sessionSaveWarned = true;
        toast('答题进度保存失败：本地存储不可写，刷新后可能丢失', true);
      }
    } else if (k === KEY_RESULTS) {
      if (!resultSaveWarned) {
        resultSaveWarned = true;
        toast('成绩保存失败：本地存储不可写，刷新后这次成绩可能丢失', true);
      }
    }
  });

  paintBankPill();
  /* 切语言时这条胶囊要重画：数字后面那半句「题 / questions」是拼在 HTML 里的，
     i18n 只认整段纯文本，会漏掉它，英文界面就剩一个中文「题」字。 */
  window.addEventListener('td-lang-change', () => { try { paintBankPill(); } catch (e) {} });
  $('btnStart').addEventListener('click', startSession);
  $('btnDirContinue') && $('btnDirContinue').addEventListener('click', function () { beginAnsweringRun(); });
  $('btnPrev').addEventListener('click', () => goTo(S.idx - 1));
  $('btnNext').addEventListener('click', () => goTo(S.idx + 1));
  $('btnQuestionNav').addEventListener('click', openNavigator);
  var btnMore = $('btnMore');
  if (btnMore) btnMore.addEventListener('click', openNavigator);
  $('questionNav').addEventListener('click', event => {
    if (event.target === $('questionNav') || event.target.closest('[data-nav-close]')) closeNavigator(true);
  });
  $('questionGrid').addEventListener('click', event => {
    const button = event.target.closest('button[data-i]');
    if (!button) return;
    const target = +button.dataset.i;
    closeNavigator(false);
    if (S.stage !== 'answer') setStage('answer');
    goTo(target);
    /* 题号盘关闭后焦点原本留在已隐藏的格子上，直接掉回 body。
       跳到哪题，就把读屏/键盘焦点放到哪题的题干上。 */
    setTimeout(focusAnswer, 0);
  });
  /* 题号盘是 aria-modal 浮层，Tab 必须留在盘内，不能在背景按钮里转。 */
  function navFocusables() {
    const nav = $('questionNav');
    return Array.prototype.filter.call(
      nav.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      n => !n.disabled && n.getClientRects().length > 0
    );
  }
  function trapNavTab(event) {
    const nav = $('questionNav'), list = navFocusables();
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1], active = document.activeElement;
    const inside = !!(active && nav.contains(active));
    if (event.shiftKey && (!inside || active === first)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (!inside || active === last)) { event.preventDefault(); first.focus(); }
  }
  /* 考试页与题目页共用同一套浮层：题号导航、公式参考、计算器、
     图片导入、草稿板打开时，题目已被遮住。此时 Shift+1..4 不能再落到
     背后的选项上，否则用户看不见题目却把答案划掉，刷新后仍在。 */
  function blockingLayerOpen() {
    try {
      if (document.body && document.body.classList.contains('scratch-on')) return true;
      return !!document.querySelector(
        '#questionNav:not([hidden]),#fbPanel[data-open="1"],' +
        '.td-acct-layer[data-open="1"],.bb-modal-layer:not([hidden]),' +
        '.bb-calc-panel:not([hidden]),#imgImportPanel:not([hidden]),#mwMask:not([hidden])'
      );
    } catch (e) { return false; }
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('questionNav').hidden) { event.preventDefault(); closeNavigator(true); return; }
    if (event.key === 'Tab' && !$('questionNav').hidden) { trapNavTab(event); return; }
    if (event.repeat || S.stage !== 'answer') return;
    if (blockingLayerOpen()) return;
    const letter = window.TD_CROSSOUT && window.TD_CROSSOUT.keyLetter(event);
    if (!letter || window.TD_CROSSOUT.isEditableTarget(event.target)) return;
    if (window.ScratchPad && ScratchPad.isOpen()) return;
    const q = curQ();
    if (!q || q.type !== 'mcq' || isLocked(cur().uid)) return;
    const row = $('answerArea').querySelector('.drill-choice-row[data-choice="' + letter + '"]');
    if (!row) return;
    event.preventDefault();
    window.TD_CROSSOUT.toggleRow(row, q.id, letter);
  });
    $('btnMark').addEventListener('click', () => { const a = curA(); if (!isLocked(cur().uid)) { a.marked = !a.marked; persist(); renderQuestion(); renderNavigator(); } });
  function examStarted() { return !!(S && S.startedAt); }
  function needStartFirst() { toast(EN_LANG() ? 'Press “Start the test” first.' : '先点「Start the test」开始计时。'); }
  $('btnReview').addEventListener('click', () => {
    if (!examStarted()) { needStartFirst(); return; }
    accumulateTime(); closeNavigator(); if (!renderReview()) return; setStage('review'); window.scrollTo(0, 0);
  });
  $('btnBackAnswer').addEventListener('click', () => { setStage('answer'); renderAll(); window.scrollTo(0, 0); });
  $('btnSubmit').addEventListener('click', () => { if (!examStarted()) { needStartFirst(); return; } accumulateTime(); if (!renderSubmit()) return; setStage('submit'); });
  $('btnGoSubmit').addEventListener('click', () => { if (!examStarted()) { needStartFirst(); return; } if (!renderSubmit()) return; setStage('submit'); });
  /* 官方模考里这个按钮是 Keep Reviewing（回检查页）；练习/抽查里它写的是
     「返回继续答题」，那就要真的回到题目，不能把人丢到检查页。 */
  $('btnSubBack').addEventListener('click', () => {
    if (OFFICIAL) { if (!renderReview()) return; setStage('review'); }
    else { setStage('answer'); renderAll(); }
    window.scrollTo(0, 0);
  });
  $('btnSubConfirm').addEventListener('click', () => {
    if (MODE === 'mock' && S.module === 1) { enterModule2(); return; }
    finalize(false, 'manual');
  });
  /* 工具文案跟随站点语言设置：中文/英文界面各自一致，不再一半英文一半中文。
     Directions 仅官方模考可见；计算器在抽查与模考都可用。 */
  const UI_EN = EN_LANG();
  /* 单元抽查与单元练习同一套开关：tdsat_prefs_v1.calcUnit，默认关。
     用函数声明而不是 const 箭头：setStage 可能先于这一行执行（TDZ 会直接抛）。 */
  function calcAllowedInMode() {
    if (MODE === 'mock') return true;
    try {
      const raw = localStorage.getItem('tdsat_prefs_v1');
      const p = raw ? JSON.parse(raw) : null;
      return !!(p && p.calcUnit);
    } catch (e) { return false; }
  }
  const setToolLabel = (id, en, zh) => {
    const el = $(id); if (!el) return;
    const s = el.querySelector('span') || el;
    s.textContent = UI_EN ? en : zh;
    el.setAttribute('aria-label', UI_EN ? en : zh);
  };
  try {
    window.addEventListener('td:prefs', function () {
      if (window.TD_UI && typeof window.TD_UI.closeCalculator === 'function' && !calcAllowedInMode()) {
        try { window.TD_UI.closeCalculator(); } catch (e) { }
      }
      const b = $('btnCalculator');
      if (b) b.hidden = document.body.classList.contains('bb-answering') ? !calcAllowedInMode() : true;
    });
  } catch (e) { console.warn('监听计算器设置失败', e); }
  setToolLabel('btnCalculator', 'Calculator', '计算器');
  setToolLabel('btnReference', 'Reference', '公式参考');
  setToolLabel('btnMore', 'More', '更多');
  $('clockLabel').textContent = UI_EN ? 'Remaining' : '剩余时间';
  if (!OFFICIAL) {
    $('btnDirections').hidden = true;
  } else {
    $('btnDirections').textContent = UI_EN ? 'Directions' : '考试说明';
  }
  /* 题号盘不再挂四色图例：已答＝实心蓝、当前＝蓝框、标记＝底部色条，视觉自解释。
     图例本身是「人人都懂的说明文字」，也是弹层里第二层噪音。 */
  /* app-ui.js 未加载成功时（弱网/首屏被截断）不能让整个初始化中断：
     紧跟着的答题区/计时绑定都在这个块里，一抛错整页按钮就全死。 */
  if (window.TD_UI && typeof window.TD_UI.bindTools === 'function') {
    window.TD_UI.bindTools({
      reference: 'btnReference', directions: 'btnDirections', calculator: 'btnCalculator',
      allowCalculator: true
    });
  }
  $('answerArea').addEventListener('click', event => {
    if (event.target.closest('.exam-spr-link') && window.TD_UI) window.TD_UI.openModal('dir');
  });
  $('introDirections').addEventListener('click', event => {
    if (event.target.closest('#btnIntroDirections') && window.TD_UI) window.TD_UI.openModal('dir');
  });
  document.querySelectorAll('[data-rtab]').forEach(t => t.addEventListener('click', () => {
    resultTab = t.dataset.rtab;
    /* 两个筛选按钮原来只有 .on 换颜色：读屏听到的是两颗没有任何状态的普通
       按钮，不知道当前在看「全部」还是「只看错题」。按开关语义补 aria-pressed，
       点一下和刷新后都由 DOM 属性表达当前筛选。 */
    document.querySelectorAll('[data-rtab]').forEach(x => {
      const on = x === t;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderResultList();
  }));
  /* 抽查成绩页的「查看错题」要带上本单元：不带就被错题本默认成「全部错题」，
     刚做完 U1 却先看到 U4 和模考的历史错题。模考跨单元，仍去全部。 */
  $('btnResHome').addEventListener('click', () => {
    const u = Number(S && S.unitId);
    location.href = 'wrong.html' + (S && S.mode === 'quiz' && u >= 1 && u <= 4 ? '?unit=' + u : '');
  });
  /* 同一个按钮在模考/抽查成绩页都用；静态文案「再模考一次」会让抽查用户困惑，
     按当前模式给准确的重测名称。 */
  const resAgain = $('btnResAgain');
  if (resAgain) {
    resAgain.textContent = MODE === 'mock'
      ? T('再模考一次', 'Take another practice test')
      : T('再测一次', 'Take another unit quiz');
  }
  $('btnResAgain').addEventListener('click', () => {
    const go = () => location.reload();
    try { localStorage.removeItem(KEY_SESSION); } catch (e) { console.warn('清除本地会话失败', e); }
    /* 会话主记录在 IndexedDB（big-store 异步队列）：删完立刻 reload 会把还没提交的
       delete 事务一起掐掉，重新加载时旧会话从 IDB 原样回来，「再测一次」于是变成
       「再看一次成绩报告」，按钮也停在「查看成绩报告」上，用户根本无法开新卷。
       等队列落盘再刷新；没有 big-store（IDB 被禁/原生存储）时直接刷新。 */
    let wait = null;
    try { wait = window.TD_BIG && TD_BIG.flush ? TD_BIG.flush() : null; } catch (e) { wait = null; }
    if (wait && typeof wait.then === 'function') wait.then(go, go); else go();
  });
  /* 成绩页右上角的 Exit：回题目练习首页。模考成绩页不露站点侧栏（Bluebook 全屏），
     没有这个入口就只能点「Take Another Test」——那会清掉本轮会话，不是「退出」。 */
  const resExit = $('btnResExit');
  if (resExit) {
    resExit.textContent = T('退出', 'Exit');
    resExit.addEventListener('click', () => { location.href = 'drill.html'; });
  }

  /* Exit to the previous page. Answers are auto-saved on every edit, so no
     manual save is needed; a live timed session keeps its absolute deadline,
     which we disclose rather than silently pretending it was paused. */
  function confirmLeaveLiveExam(e) {
    if (S && S.startedAt && !S.finished && S.stage !== 'intro' && S.stage !== 'result') {
      const lost = writeFailed(KEY_SESSION);
      const msg = lost
        ? (EN_LANG() ? 'Storage is not writable: your answers will be lost after exit or refresh. Exit anyway?' : '本机存储写入失败：这次作答退出或刷新后会丢失。仍要退出吗？')
        : (EN_LANG() ? 'The timer will not pause. Your answers and progress are saved. Exit the test?' : '退出后计时不会暂停，但作答与进度已自动保存。确定退出吗？');
      if (!window.confirm(msg)) {
        e.preventDefault(); return false;
      }
    }
    return true;
  }
  const exitBtn = $('btnExamExit') || $('btnAppExit');
  if (exitBtn) exitBtn.addEventListener('click', confirmLeaveLiveExam);
  /* 顶栏那个「← Exit」是 <a href="drill.html">，桌面上也一直显示；
     以前它绕过上面的确认，点一下就把人从计时中的模考里直接踢回练习首页，
     时钟还在后台走。现在同一个确认门控也管住它（取消就留在原题）。 */
  const mobileExit = $('btnMobileExamExit');
  if (mobileExit) mobileExit.addEventListener('click', confirmLeaveLiveExam);


  /* Another tab changed the shared session: adopt the newest value so our
     next write is based on it instead of a stale snapshot. The stage is only
     revealed after an explicit Start click, so this cannot leak test content
     onto the main screen. */
  window.addEventListener('storage', event => {
    if (event && event.key && event.key !== KEY_SESSION) return;
    const cur = load(KEY_SESSION);
    if (!cur || !cur.paper || !cur.paper.length || !S) return;
    /* 另一个标签页写坏/写了一半的会话不能直接灌进内存：先跑与启动恢复
       完全相同的 parseSession 形状校验。坏存档只告警、不 adopt；合法存档
       用校验后的归一化副本，别把原始对象里的脏字段带进来。 */
    const fixed = repairSaved(cur);
    if (fixed.status !== 'ok') {
      console.warn('忽略另一标签页的损坏会话', fixed.reason);
      try { toast(T('另一标签页的存档已损坏，本页保持当前进度', 'Another tab wrote a corrupted session; keeping this tab\'s progress')); } catch (e) {}
      return;
    }
    const next = fixed.session;
    Object.keys(S).forEach(k => { delete S[k]; });
    Object.keys(next).forEach(k => { S[k] = next[k]; });
    BASE = snap(next);
    resumeStage = next.finished && next.result ? 'result'
      : (next.stage && next.stage !== 'intro' ? next.stage : null);
  });

  /* Practice mistakes live in other keys written by other tabs; rebuild the
     intro plan/paper so the displayed count and the actual paper stay in sync
     without a manual refresh. */
  window.addEventListener('storage', event => {
    if (!event || !event.key || MISTAKE_KEYS.indexOf(event.key) < 0) return;
    syncIntroPlan();
  });
  window.addEventListener('focus', syncIntroPlan);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') syncIntroPlan();
  });

  /* Back/forward cache restores must not reveal a half-rendered test screen. */
  window.addEventListener('pageshow', event => {
    if (event.persisted && !startClicked && S) { showStage('intro'); renderIntro(); }
  });

  /* 草稿薄雾板：除模考外的练习/抽查都可涂画写草稿，答案区保持可直接填写。
     模考层不开草稿：按钮连同工具条一起从 DOM 移除，不留「禁用但还在」的半死控件。 */
  if (MODE === 'mock') {
    const deadBtn = $('btnScratch');
    if (deadBtn) deadBtn.remove();
  } else if (window.ScratchPad) {
    const scratchBtn = $('btnScratch');
    if (scratchBtn) {
      /* HTML 默认是英文（模考层纯英文）；练习/抽查是中文功能层，这里换回中文 */
      scratchBtn.title = '草稿板：在题目上涂画标记、写草稿，答案可直接填写';
      const lbl = scratchBtn.querySelector('span');
      if (lbl) lbl.textContent = '草稿';
      scratchBtn.hidden = false;
      ScratchPad.attach(scratchBtn);
      const answerStage = $('stage-answer');
      if (answerStage) {
        new MutationObserver(() => {
          if (answerStage.hidden) ScratchPad.close();
        }).observe(answerStage, { attributes: true, attributeFilter: ['hidden'] });
      }
    }
  } else {
    /* 草稿板脚本已改成「点了才下」（65KB 不该在首屏陪着题库走）。这里先把按钮
       亮出来、写好中文标题；首次点击由 lazy-apps.js 拉脚本并打开，脚本自己的
       autoAttach 会接管按钮。 */
    const pending = $('btnScratch');
    if (pending) {
      pending.title = '草稿板：在题目上涂画标记、写草稿，答案可直接填写';
      const lbl = pending.querySelector('span');
      if (lbl) lbl.textContent = '草稿';
      pending.hidden = false;
      const stage = $('stage-answer');
      if (stage) {
        new MutationObserver(() => {
          if (stage.hidden && window.ScratchPad) ScratchPad.close();
        }).observe(stage, { attributes: true, attributeFilter: ['hidden'] });
      }
    }
  }

  installProtection();
  /* 整张卷子在 IndexedDB 里，同步 localStorage 读不到；不等 ready 就恢复
     会把已答一半的卷判成新卷。1.5s 兜底防按钮永久禁用。 */
  var restored = false;
  function bootRestore() {
    if (restored) return;
    restored = true;
    function run() {
      try { restoreOrIntro(); } catch (e) { console.warn('恢复会话失败', e); }
      /* 真正的「全册还没到」分支会自己把按钮禁用并在回调里解；
         这里不再按 restoreOrIntro 的布尔值补刀，否则恢复成功也被灰掉。 */
      $('btnStart').disabled = false;
      $('btnStart').removeAttribute('aria-busy');
      /* 记录页的「继续这卷」带 resume=1：恢复的是答题态时直接开答，
         不让用户在同一张卷的开场页再点一次「继续这卷」。 */
      if ((resumeStage === 'answer' || resumeStage === 'review' || resumeStage === 'submit') && /[?&]resume=1(?:&|$)/.test(location.search)) {
        try { startSession(); } catch (e2) { console.warn('自动继续失败', e2); }
      }
    }
    /* 存档在 BigStore 的 IndexedDB 里，HTML 解析阶段读不到；本脚本已等 shim
       就绪，若存在存档先补题干，避免成绩页/复查页在缺 text.js 时渲染空白。 */
    var saved = null;
    try {
      saved = load(KEY_SESSION);
      /* 旧模式的卷只在归属对得上时才算本账号的，别让别人的卷触发题干加载。 */
      if (!saved && KEY_SESSION_SCOPE !== KEY_SESSION) {
        var oldScope = load(KEY_SESSION_SCOPE);
        if (oldScope && mineRecord(oldScope)) saved = oldScope;
      }
    } catch (eBoot) { saved = null; }
    if (saved && window.TD_LOAD_TEXT && !window.TD_TEXT) window.TD_LOAD_TEXT().then(run);
    else run();
  }
  if (window.TD_BIG && window.TD_BIG.ready && typeof window.TD_BIG.ready.then === 'function') {
    window.TD_BIG.ready.then(bootRestore, bootRestore);
    setTimeout(bootRestore, 1500);
  } else {
    bootRestore();
  }
  /* 模考开场只带目录，点 Start 才拉 900KB 全册；只在按下 Start（鼠标/触屏）
     或键盘聚焦时预取：打开页面但从不开始的人不再为整册买单，真正要开始的人
     仍能提前热身。省流量模式、2G/慢 2G 和离线不预取。 */
  function prefetchBankForStart() {
    try {
      if (!OFFICIAL || startClicked || resumeStage || (S && S.paper && S.paper.length) || !navigator.onLine) return;
      var conn = navigator.connection || {};
      if (conn.saveData || /2g$/.test(conn.effectiveType || '')) return;
      if (typeof window.TD_LOAD_FULL_BANK !== 'function') return;
      window.TD_LOAD_FULL_BANK().catch(function () {});
    } catch (ePre) { }
  }
  if (MODE === 'mock') {
    var startBtn = $('btnStart');
    if (startBtn) {
      startBtn.onpointerdown = prefetchBankForStart;
      startBtn.onfocus = prefetchBankForStart;
    }
  }
  /* 离线首开时题库分片可能根本没进缓存：bank-loader 只是静默失败，
     页面会永远停在“正在准备本单元”。5 秒后给一句可执行说明，
     联网刷新后正常渲染会覆盖这个兜底。 */
  if (MODE === 'quiz') {
    setTimeout(function () {
      try {
        if (navigator.onLine !== false) return;
        if (window.TD_BANK && window.TD_BANK.questions && window.TD_BANK.questions.length) return;
        document.body.classList.add('bank-load-failed');
      } catch (e) { }
    }, 5000);
  }
  // expose a tiny read-only probe for automated verification

  window.__TD_EXAM__ = {
    get state() { return S; }, core: C, finalize, enterModule2,
    /* 自动核验要读当前账号真正在用的会话键；匿名账号创建后键会带 @o 后缀。 */
    get key() { return KEY_SESSION; },
    get remaining() { return S && S.endsAt ? S.endsAt - Date.now() : 0; }
  };
})();

