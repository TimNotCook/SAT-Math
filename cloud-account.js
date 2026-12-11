/* TD SAT Math — 独立账号系统（Supabase 邮箱登录，唯一通道）。
 *
 * 登录后每个账号拥有完全独立的学习档案：进度自动保存、切换账号自动切换档案，
 * 用户无需理解"云端 / 备份 / 恢复 / 同步"，也不需要点任何保存按钮。
 * 昵称由用户在设置里自定义，界面上不展示邮箱。
 *
 * 当前过渡形态：邮件链接登录。填邮箱 → 点「发送登录邮件」→ 收信 → 点邮件里的
 * 登录按钮 → 回站自动登录；首次登录自动建档。不设口令、不用账号名、不接第三方令牌。
 * [BLOCKED-BY-EXTERNAL] 6 位数字验证码版本待自定义 SMTP + 邮件模板加 {{ .Token }} 后切回，
 * 前端验码接口保留在 supa-cloud.js，面板不接这条路径。
 *
 * 档案归属：本机 localStorage 始终是当前账号档案的工作副本。
 *   tdprofile_v1       （不参与同步）记录 { owner, lastSynced }
 *   tdprofile_draft_v1 暂存"切换账号前，旧账号尚未保存的本机增量"
 * 自动保存：拦截 localStorage.setItem 的 tdsat_* 写入（1.5s 防抖）、
 *   页面隐藏 / 关闭时、以及 10s 兜底轮询；只在内容变化时静默写入。
 * 只同步 tdsat_* 做题数据；外观偏好 tdsat_prefs_v1 只留在这台设备。
 */
(function () {
  'use strict';

  var SB = window.TDSUPA || null;   // Supabase 通道：cloud-config 里填了 url + anonKey 才存在
  /* 账号脚本可能被页面调整到 supa-cloud.js 之前；等全量脚本 ready 再补一次，
     点登录时通道已经就位，不能因为加载顺序把登录弄丢。 */
  var stateBound = false;
  /* 页面加载时还带着上次的会话，最后却没登进来 —— 说明 refresh_token 已失效。
     此刻界面是「未登录」，但用户并没有主动退出，得给一句解释。 */
  var authAtBoot = false;
  try { authAtBoot = !!localStorage.getItem('tdsat_auth_v1'); } catch (eBoot) { }
  /* 会话不是用户自己退的，而面板是在失效之后才被打开的：
     状态栏每次重画都会写回「未登录」，所以要把这条提示留成状态，
     不能只 setStatus 一次。 */
  var expiredNotice = false;
  /* 2026-12-02 修：supa-cloud 的 window.TDSUPA 是在它异步 boot 完成后才挂上的，
     业务脚本按顺序注入并不代表 boot 已完成。旧实现 boot() 里只绑一次 onState，
     那一刻 SB 还是 null，于是注册/登录成功后会话已写进 localStorage，面板却一直
     停在「未登录」、连「退出登录」都不出现。谁先交出 SB，谁就把监听绑上；
     onState 内部会 replay 当前用户，晚绑也能补回状态。 */
  function bindState() {
    if (stateBound || !SB || typeof SB.onState !== 'function') return;
    stateBound = true;
    try { SB.onState(function (u) { onState(u); }); } catch (e) { stateBound = false; }
  }
  function refreshSB() {
    var before = SB, wasReady = !!(before && before.available && before.available());
    SB = window.TDSUPA || SB;
    bindState();
    var nowReady = !!(SB && SB.available && SB.available());
    /* 设置面板可能在 supa-cloud.js 还没跑完、或云端地址还没配上时就渲染了
       “登录暂时不可用”；通道后到 / 变成可用都要重画一次，不能让失败状态
       一直挂到用户手动刷新。 */
    if ((!before || (!wasReady && nowReady)) && SB && ui && activeTab === 'account' &&
        ui.layer && ui.layer.getAttribute('data-open') === '1') {
      try { renderBody(); } catch (e) { /* 重画失败不影响已有面板 */ }
    }
  }
  document.addEventListener('td:apps-ready', refreshSB);
  /* TDSUPA 可能比 apps-ready 更晚：每 0.5s 试一次，绑上就停，最多 20s。 */
  (function () {
    var tries = 0;
    var t = setInterval(function () {
      refreshSB();
      if (stateBound || ++tries > 40) clearInterval(t);
    }, 500);
  })();
  var sbRetryTimer = null;
  var sbLoadExpired = false;
  /* 账号链路失败的三种成因，对应三个码。用码而不是一句“暂时不可用”，
     用户报障时能直接说“我这是 E-ACCT-01”，我们也不必再猜。 */
  function acctFailure() {
    var reg = {};
    try { reg = window.__TD_LOAD_FAIL || {}; } catch (e) { reg = {}; }
    var miss = ['cloud-config.js', 'supa-cloud.js'].filter(function (n) { return reg[n]; });
    if (miss.length) return { code: 'E-ACCT-01', script: miss.join(' / ') };
    if (navigator.onLine === false) return { code: 'E-ACCT-03', script: '' };
    return { code: 'E-ACCT-02', script: '' };
  }
  /* 面板内自救：重新插入账号链路脚本，成功就接着用，失败就再报一次码。 */
  function retryAccountModule(btn) {
    if (btn) { btn.disabled = true; btn.setAttribute('data-busy', '1'); }
    var loader = window.tdReloadScript;
    if (typeof loader !== 'function') { location.reload(); return; }
    sbLoadExpired = false;
    Promise.all(['cloud-config.js', 'supa-cloud.js'].map(function (n) { return loader(n); }))
      .then(function (rs) {
        refreshSB();
        if (rs.indexOf(false) < 0 && SB && SB.available && SB.available()) {
          try { renderBody(); } catch (e) { }
          return;
        }
        sbLoadExpired = true;
        try { renderBody(); } catch (e) { }
      })
      .catch(function () { sbLoadExpired = true; try { renderBody(); } catch (e) { } });
  }
  /* 脚本失败事件：不必等满 60 秒轮询，立刻把面板切成“可诊断 + 可重试”。 */
  function onScriptFailed(ev) {
    var d = ev && ev.detail || {};
    var n = String(d.src || '').split('/').pop().split('?')[0];
    if (!/cloud-config\.js|supa-cloud\.js/.test(n)) return;
    if (activeTab !== 'account' || !ui || !ui.layer || ui.layer.getAttribute('data-open') !== '1') return;
    sbLoadExpired = true;
    try { renderBody(); } catch (e) { }
  }
  try { window.addEventListener('td:script-failed', onScriptFailed); } catch (e) { }
  // 数据通道优先级：只有 Supabase 一条。
  /* 会话缓存失效广播：answer-cloud / draft-cloud 各自缓存会话 Promise 5 分钟，
     登出或切号后必须立刻作废，否则新账号会拿旧 uid 上传（审计 04-003）。 */
  function notifyAuthChanged(kind) {
    try {
      window.dispatchEvent(new CustomEvent('td:auth-changed', { detail: { kind: kind, at: Date.now() } }));
    } catch (e) { }
  }
  function auth() {
    if (SB && SB.available && SB.available()) return SB;
    return null;
  }
  var SNAP_PREFIX = 'tdsat_';
  // 不同步到云端的本机键：
  // - 外观偏好（prefs / 主题 / 语言）：这是「这台设备」的显示选择，不该被别的设备改掉；
  // - 登录会话（access/refresh token 绝不能进档案，否则既泄露到云端，
  //   又会在 applyPayload 清空 tdsat_* 时把刚登录的会话一起删掉 → 刷新退登录）；
  // - 重置密码标记：这是「这次点击」的临时状态。之前它跟着档案同步，
  //   在另一台设备登录时会凭空冒出一句「已经通过重置链接登录」，吓得人以为账号出问题；
  // - 启动重试计数 / 写盘探针：纯本机诊断键。
  var NO_SYNC = {
    'tdsat_prefs_v1': 1, 'tdsat_auth_v1': 1,
    'tdsat_lang': 1, 'tdsat_theme': 1, 'tdsat_rail_tint': 1,
    'tdsat_recovery_v1': 1, 'tdsat_boot_retry_v1': 1, 'tdsat_write_probe__': 1,
    'tdsat_guest_owner_v1': 1,
    '__tdsat_write_probe__': 1,
    /* 本机答案日志：只属于这台设备，用来在主状态被云端旧档整份替换后把答案补回来。
       以前它在同步集合里，applyPayload 的「先清后写」会连它一起删掉——用户刚填的
       答案在主状态里没了、连备份也没了，这就是「答案凭空消失」的直接成因。 */
    'tdsat_ans_journal_v1': 1,
    /* 云端上一版的本地留档：每次拉云先存一份，找回与排障时用。 */
    'tdsat_cloud_backup_v1': 1,
    /* 本机影子快照（历史上最全的一份作答）：换了设备没有意义，只在这台机器上兜底。 */
    'tdsat_ans_shadow_v1': 1,
    /* 设备级状态一律不上云：匿名账号凭据只属于这台机器，传上去等于把密码写进
       云端；时间点快照是本机兜底（全量 ×10），传上去只会把 payload 撑大。 */
    'tdsat_ans_cloud_state_v1': 1, 'tdsat_ans_cloud_count_v1': 1,
    'tdsat_ans_cloud_remote_count_v1': 1, 'tdsat_ans_cloud_last_v1': 1,
    /* 反馈待发队列是用户写给站长的原文，可能含个人信息；邮箱确权等待里有真实邮箱。
       两者都只属于这台设备，不能跟着档案上云，也不能被云端整份替换误删。 */
    'tdsat_fb_queue_v1': 1, 'tdsat_mail_wait_v1': 1
  };
  /* 带后缀/前缀的键按规则排除，避免每加一个键就漏一个。 */
  var NO_SYNC_PREFIX = ['tdsat_snap_', 'tdsat_anon_', 'tdsat_ans_cloud_'];
  function isNoSync(k) {
    if (!k) return false;
    if (NO_SYNC[k]) return true;
    for (var i = 0; i < NO_SYNC_PREFIX.length; i++) {
      if (k.indexOf(NO_SYNC_PREFIX[i]) === 0) return true;
    }
    return false;
  }
  var PROFILE_KEY = 'tdprofile_v1';
  var DRAFT_KEY = 'tdprofile_draft_v1';
  /* 登出前最后一次"已确认写进云端"的本机状态。登录别的账号时拿它做基线，
     只有基线之后以游客身份改动过的部分才是"无主增量"，不会被整份替换掉。 */
  var BASE_KEY = 'tdprofile_base_v1';
  /* 登出后写下的「本机现在算谁的基线」。只有登出过、确实以游客身份改过，
     这段差才算无主增量；登录着 A 直接切 B 时不能把 A 没同步的答案并进 B。 */
  var GUEST_KEY = 'tdsat_guest_owner_v1';
  var DEFAULT_NICK = '同学';
  /* 没设昵称时显示什么：跟着界面语言走。英文界面里冒出一个「同学」，
     读起来像漏翻的半截中文；已经存过昵称的用户不受影响（那是人家自己的名字）。 */
  function defaultNick() {
    try {
      if (window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en') return 'Student';
    } catch (e) { /* 语言模块没加载就按中文 */ }
    return DEFAULT_NICK;
  }

  var user = null;
  var nickname = '';
  var prof = { owner: '', lastSynced: '' };
  var busy = false;
  var saving = false;
  var pendingSave = false;
  var pushTimer = null;
  var cloudRetryTimer = null;
  var cloudRetryDelay = 0;
  var ui = null;
  var otpSent = false;
  var otpEmail = '';
  var pwdEmail = '';
  var loginMode = 'password';   // password | link | code | reset
  var needConfirm = false;      // 上次登录被“邮箱未确认”挡住，登录页给重发入口
  var confirmCooldown = 0;      // 重发确认信也走 60 秒冷却，别一着急连点五封
  var confirmTimer = null;
  var recoveryOpened = false;   // 重置链接回来只自动开一次面板
  var codeSent = false;
  /* 邮件链接、重置、验证码是三条独立通道，冷却也该各算各的：发过登录链接
     不该把“发送重置链接”也锁 60 秒。value 是剩余秒数，timer 每秒一起减。 */
  var otpCooldowns = { link: 0, reset: 0, code: 0 };
  var otpCountdownTimer = null;
  var activeTab = 'account'; // account | appearance | practice | about

  /* ---------- preferences（外观，只存这台设备） ---------- */
  var PREFS_KEY = 'tdsat_prefs_v1';
  var prefs = { fontScale: 'normal', compact: false, calcUnit: false };
  /* 偏好也可能是字符串 'false'：!! 会把它当开启，紧凑布局/计算器单位被误开。 */
  function flagKey(v) { return typeof v === 'string' ? v.trim().toLowerCase() : v; }
  function isTrueFlag(v) { v = flagKey(v); return v === true || v === 1 || v === 'true' || v === '1'; }
  function loadPrefs() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') {
        prefs.fontScale = p.fontScale || 'normal';
        prefs.calcUnit = isTrueFlag(p.calcUnit);
        prefs.compact = isTrueFlag(p.compact);
      } }
    } catch (e) { console.warn('读取外观偏好失败', e); }
  }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { console.warn('保存外观偏好失败', e); }
    applyPrefs();
  }
  function applyPrefs() {
    var root = document.documentElement;
    root.setAttribute('data-compact', prefs.compact ? '1' : '0');
    root.setAttribute('data-font-scale', prefs.fontScale || 'normal');
  }
  loadPrefs();
  applyPrefs();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyPrefs);

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function hash(str) {
    var h = 5385, i = str.length;
    while (i) h = (h * 33) ^ str.charCodeAt(--i);
    return (h >>> 0).toString(36) + ':' + str.length;
  }
  // 归一化：只保留参与同步的 tdsat_* 键，且按键排序，保证本机与档案的指纹可比。
  function canon(obj) {
    var out = {};
    Object.keys(obj || {}).filter(function (k) {
      return k.indexOf(SNAP_PREFIX) === 0 && !isNoSync(k);
    }).sort().forEach(function (k) { out[k] = obj[k]; });
    return out;
  }
  function hashOf(obj) { return hash(JSON.stringify(canon(obj))); }
  /* 按账号分键的模考卷只同步「当前登录账号自己的」。同一台设备上可能留着
     上一个账号的会话键；把它并进新账号的云档，等于把别人的答卷上传到另一个
     账号，既越权也白占配额。旧的无后缀键保留，交给页面按归属迁移。 */
  function profileOwnerId() {
    try {
      var p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
      var s = String((p && p.owner) || '').trim();
      return s && s !== 'guest' ? s : '';
    } catch (e) { return ''; }
  }
  function foreignScopedSession(k) {
    var m = /^tdsat_exam_suite_session_v1(?:@[^@]*)?@o([^@]+)$/.exec(k || '');
    if (!m) return false;
    var owner = '';
    try { owner = decodeURIComponent(m[1]); } catch (e) { return true; }
    return owner !== profileOwnerId();
  }
  function snapshot() {
    var out = {}, i, k;
    try {
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (k && k.indexOf(SNAP_PREFIX) === 0 && !isNoSync(k) && !foreignScopedSession(k)) out[k] = localStorage.getItem(k);
      }
    } catch (e) {
      /* 读不到 ≠ 空档案：Safari 无痕/禁用站点数据时 localStorage.length 或 key()
         会抛。旧实现返回 {}，登录后 localHash 变成空档案哈希，和 lastSynced
         不等就会 silentPush 一份空 payload 上云，把账号里唯一的好档案冲掉。
         这里用 null 明确表示「本机快照不可读」，上层拒绝推送/暂存。 */
      return null;
    }
    return out;
  }
  function localHash() { var s = snapshot(); return s == null ? null : hashOf(s); }
  /* 状态栏/报错是动态写 textContent 的，i18n 的 MutationObserver 只能翻
     「整句恰好有词条」的文本；含邮箱的句子永远匹配不上。这里在落 DOM 前
     先过一次词典，动态句用 {email} 这类占位符先翻译、再替换。 */
  function trText(s) {
    var api = window.TDI18n;
    var raw = String(s == null ? '' : s);
    /* TDI18n.t 是无条件查英文词典的；中文模式必须先看 getLang，否则状态栏
       会整片变成英文。 */
    try {
      if (!api || !api.t) return raw;
      if (api.get && api.get() !== 'en') return raw;
      return api.t(raw);
    } catch (e) { return raw; }
  }
  function trTpl(tpl, vars) {
    var out = trText(tpl);
    var o = vars || {};
    Object.keys(o).forEach(function (k) { out = out.split('{' + k + '}').join(String(o[k])); });
    return out;
  }
  function setStatus(text, kind) {
    if (!ui || !ui.status) return;
    ui.status.textContent = trText(text);
    ui.status.setAttribute('data-kind', kind || 'plain');
  }
  function setError(text) {
    if (!ui || !ui.error) return;
    text = trText(text);
    /* 先显出来再写文字：live region 在 hidden 状态下改内容不会播报，
       读屏用户提交后只会听到沉默。 */
    if (text) { ui.error.hidden = false; ui.error.textContent = text; return; }
    ui.error.textContent = '';
    ui.error.hidden = true;
  }
  function setBusy(on) {
    busy = !!on;
    if (!ui) return;
    var nodes = ui.root.querySelectorAll('[data-busy]');
    for (var i = 0; i < nodes.length; i++) nodes[i].disabled = !!on;
  }
  // 界面上的名称：只用昵称，绝不回退到邮箱。
  function displayName() {
    var n = String(nickname || '').trim();
    /* 旧版自动建档把默认昵称写死成「同学」并同步到云端；英文界面不能把它当成
       用户自己起的名字显示（头像首字也会变成「同」）。等于默认值就当没设过。 */
    if (!n || n === DEFAULT_NICK) return defaultNick();
    return n;
  }

  // 设置齿轮图标（内联 SVG，无需外部图标字体）
  function setBtnIcon(btn) {
    if (!btn) return;
    /* 入口文字跟用户选择的界面语言走：模考正文英文，但站点设置不该被一起换语言。 */
    var label = '设置';
    try { if (window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en') label = 'Settings'; } catch (e) {}
    // Bluebook 顶栏风格：细线描边图标 + 文字标签（同 Reference / 退出）。
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
      'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><circle cx="12" cy="12" r="3"></circle>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg><span>' + label + '</span>';
    btn.setAttribute('aria-label', label); btn.setAttribute('aria-haspopup', 'dialog'); if (!btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', 'false'); btn.title = label;
  }
  function isPhoneAccount(v) {
    var s = String(v || '').trim();
    /* 手机号可能带国家码、空格、横线、括号：面板里填 +1 (415) 555-0123
       也是合法输入。先只放过电话字符，再按数字个数判断，别把它误判成
       邮箱，否则密码错误提示会叫用户去查邮箱。 */
    if (!/^\+?\s*[\d(][\d\s().-]*$/.test(s)) return false;
    var digits = s.replace(/[^\d]/g, '');
    return digits.length >= 7 && digits.length <= 15;
  }
  /* 登录/注册失败时的提示：英文界面必须整句英文。这里不用词典逐字替换，
     因为句子里夹着账号类型（邮箱/手机号）和动态拼接，逐词替换会剩下半句中文。 */
  function friendlyError(e, account) {
    var c = e && e.code, m = e && e.message;
    var en = langEn();
    if (c === 'auth/invalid-email') return en ? 'That email doesn\'t look right — check it and try again.' : '邮箱格式不正确，请检查后再试。';
    if (c === 'auth/weak-password') return en ? 'Password is too short — pick a longer one and try again.' : '密码太短或强度不够，换一个更长一点的密码再试。';
    if (c === 'auth/same-password') return en ? 'New password must differ from the old one — pick another.' : '新密码不能和旧密码一样，换一个再保存。';
    if (c === 'auth/signup-disabled') return en ? 'Sign-up is closed right now — try again later.' : '当前暂未开放新账号注册，请稍后再试。';
    if (c === 'auth/phone-signup-closed') return en ? 'Phone sign-up needs an SMS code, which isn\'t available yet — use email instead. Existing phone accounts can still sign in.' : '手机号注册需要短信验证，当前暂未开通；请改用邮箱注册。已有手机号账号可以直接登录。';
    if (c === 'auth/phone-signup-no-session') return en ? 'Phone sign-up didn\'t finish signing you in — try again in a moment, or sign up with email instead.' : '手机号注册没有直接登录成功；这个号码没有可收确认邮件的邮箱，请稍后重试，或改用邮箱注册。';
    if (c === 'auth/invalid-credential') {
      return en
        ? (isPhoneAccount(account) ? 'Phone number' : 'Email') + ' or password is wrong.'
        : (isPhoneAccount(account) ? '手机号' : '邮箱') + '或密码不对。';
    }
    if (c === 'auth/email-already-in-use') {
      if (isPhoneAccount(account)) {
        return en ? 'That phone number is already registered — just tap Sign in.'
          : '这个手机号已经注册过了，直接点「登录」。';
      }
      /* 邮箱账号可能是当年用邮件链接建的，根本没设过密码；只说“点登录”
         会把人卡在密码框里。给出“有密码/没密码”两条实际可走的路。 */
      return en
        ? 'That email is already registered. If you set a password, sign in; if not, use “Email link sign-in” or “Forgot password” below.'
        : '这个邮箱已经注册过了。设过密码就直接登录；没设过密码，用下面的「改用邮箱链接登录」或「忘记密码」。';
    }
    /* supa-cloud 把 GoTrue 的 Email not confirmed 归一成带 -ed 的码；
       这里原来只认少一个 ed 的拼写，用户会直接看到英文技术错误。 */
    if (c === 'auth/email-confirm-required') {
      return en ? 'Account created, but the email isn\'t confirmed yet: open the link in your inbox (check spam too), then sign in.' : '注册成功，但邮箱还没确认：先去邮件里点确认链接（垃圾箱也翻一下），再回来登录。';
    }
    if (c === 'auth/email-not-confirmed' || c === 'auth/email-not-confirm') {
      return en ? 'Email isn\'t verified yet: open the link in your inbox (check spam too), then sign in.' : '邮箱还没有验证：先去邮件里点确认链接（垃圾箱也翻一下），再回来登录。';
    }
    if (c === 'auth/otp-unavailable') {
      return en ? 'The email-code channel is temporarily down — use the email sign-in link or your password instead.'
        : '验证码通道暂时不可用（发信服务没回话），请改用「邮箱链接登录」或密码登录。';
    }
    if (c === 'auth/invalid-code') return en ? 'That sign-in link is expired or wrong — send a new one.' : '登录链接已失效或邮件有误，请重新发送登录邮件。';
    if (c === 'auth/too-many-requests') return en ? 'Too many attempts — wait a minute and try again.' : '操作太频繁了，等一分钟再试。';
    if (c === 'auth/network-request-failed') return en ? 'Network problem — check your connection and try again.' : '网络异常，请检查连接后重试。';
    if (c === 'auth/internal-error') return en ? 'The sign-in service hit an error — reload the page and try again.' : '登录服务返回异常，请刷新页面后重试。';
    var lm = String(m || '').toLowerCase();
    if (lm.indexOf('does not match') >= 0 || lm.indexOf('verification code') >= 0 || lm.indexOf('token') >= 0 || lm.indexOf('expired') >= 0) {
      return en ? 'That sign-in link is expired or wrong — send a new one.' : '登录链接已失效或邮件有误，请重新发送登录邮件。';
    }
    if (lm.indexOf('failed to fetch') >= 0 || lm.indexOf('request failed') >= 0) return en ? 'Can\'t reach the sign-in service — check your network and try again.' : '登录服务暂时连不上，请检查网络后重试。';
    /* supa-cloud 自己抛的校验提示是中文，必须原样给用户；未归一的 Supabase
       原文可能是英文甚至“Database error saving new user”这类内部信息，才收成
       一句可行动的提示，细节留给控制台。 */
    if (/[\u4e00-\u9fa5]/.test(String(m || ''))) {
      /* 英文界面：这些中文提示多半在词典里有；词典里没有就保留原文，
         总比把技术错误丢给用户强。 */
      if (en && window.TDI18n && window.TDI18n.t) return window.TDI18n.t(m);
      return m;
    }
    if (m) { try { console.warn('账号操作失败：', m); } catch (e) {} }
    return en ? 'Something went wrong — try again in a moment.' : '操作失败，请稍后重试。';
  }

  /* ---------- 档案归属 / 暂存 ---------- */
  function loadProf() {
    try {
      var raw = localStorage.getItem(PROFILE_KEY);
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') {
        prof.owner = p.owner || '';
        prof.lastSynced = p.lastSynced || '';
      } }
    } catch (e) { console.warn('读取档案归属失败', e); }
  }
  function saveProf() {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(prof)); } catch (e) { console.warn('保存档案归属失败', e); }
  }
  /* 草稿按账号分槽：A→B→C 连续切号时，不能用一个单槽把 A 的未同步增量
     覆盖掉。旧格式 {uid,payload} 仍能读；新格式 {v:2,items:{uid:{payload,ts}}}，
     读写都保持向后兼容。解析失败一律当空槽，后续写入会换成新格式。 */
  function draftsFromRaw(raw) {
    try {
      var o = raw ? JSON.parse(raw) : null;
      if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
      if (o.v === 2 && o.items && typeof o.items === 'object' && !Array.isArray(o.items)) return o.items;
      if (typeof o.uid === 'string') {
        var one = {}; one[o.uid] = { payload: o.payload, ts: o.ts || 0 }; return one;
      }
      return {};
    } catch (e) { return {}; }
  }
  function loadDraft(uid) {
    try {
      var items = draftsFromRaw(localStorage.getItem(DRAFT_KEY));
      var key = uid || (Object.keys(items).length === 1 ? Object.keys(items)[0] : '');
      if (!key || !items[key]) return null;
      return { uid: key, payload: items[key].payload, ts: items[key].ts || 0 };
    } catch (e) { return null; }
  }
  function saveDraft(uid, payload) {
    if (!uid || payload == null) return false;
    try {
      var items = draftsFromRaw(localStorage.getItem(DRAFT_KEY));
      items[uid] = { payload: payload, ts: Date.now() };
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 2, items: items }));
      return true;
    } catch (e) { console.warn('保存草稿失败', e); return false; }
  }
  function clearDraft(uid) {
    try {
      var items = draftsFromRaw(localStorage.getItem(DRAFT_KEY));
      if (uid) delete items[uid]; else items = {};
      if (Object.keys(items).length) localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 2, items: items }));
      else {
        try { localStorage.removeItem(DRAFT_KEY); }
        catch (e) {
          /* 某些实现 removeItem 被禁用但 setItem 可用：留一个空槽也比留旧草稿好，
             否则下次登录会把已经应用过的旧草稿再盖回本机。 */
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 2, items: {} }));
        }
      }
      return true;
    } catch (e) { console.warn('清除草稿失败', e); return false; }
  }
  /* 应用一份云端/草稿档案：把成功/失败返回给调用方。
     账号分支必须看这个返回值，不能“调用完就当打开了”。 */
  /* ---------- 云端上一版的本机留档 ----------
     推送是整份覆盖：一台旧设备/一次失败的推送把云端换成更旧的快照后，云端
     唯一的好数据就没了。每次推送前把「这次看到的云端」增量合并进本机留档，
     以后既能一键找回，也能排查到底哪一版丢了什么。只留答案相关的键，
     草稿图（MB 级）不进备份。 */
  var BACKUP_KEY = 'tdsat_cloud_backup_v1';
  var REMOTE_COUNT_KEY = 'tdsat_ans_cloud_remote_count_v1';
  function answerCountOfRaw(raw) {
    try {
      if (typeof raw !== 'string' || !raw) return 0;
      var d = JSON.parse(raw), n = 0;
      Object.keys(d.sections || {}).forEach(function (k) {
        Object.keys((d.sections[k] || {}).answers || {}).forEach(function (q) {
          var a = d.sections[k].answers[q];
          var v = a && typeof a === 'object' ? a.v : a;
          if (v != null && String(v).trim()) n++;
        });
      });
      return n;
    } catch (e) { return 0; }
  }
  /* 云端这一份里到底有几条作答：只看答案，不数别的键，避免把草稿算进去。 */
  function cloudCountOf(cloud) {
    try {
      var raw = cloud && cloud['tdsat_app_v1'];
      if (typeof raw !== 'string') return -1;
      var d = JSON.parse(raw);
      var n = 0;
      Object.keys(d.sections || {}).forEach(function (k) {
        Object.keys((d.sections[k] || {}).answers || {}).forEach(function (q) { n++; });
      });
      return n;
    } catch (e) { return -1; }
  }
  var BACKUP_KEYS = ['tdsat_app_v1', 'tdsat_progress_save_v1', 'tdsat_exam_suite_session_v1', 'tdsat_exam_suite_results_v1'];
  function saveCloudBackup(cloud) {
    if (!isPlainObj(cloud)) return 0;
    try {
      var slim = {};
      BACKUP_KEYS.forEach(function (k) { if (typeof cloud[k] === 'string') slim[k] = cloud[k]; });
      /* 登录账号的会话键带 @o<uid> 后缀，不在固定清单里；漏掉它，换设备后
         正在做的模考不会被备份。 */
      Object.keys(cloud).forEach(function (k) {
        if (/^tdsat_exam_suite_session_v1@/.test(k) && !foreignScopedSession(k) && typeof cloud[k] === 'string') slim[k] = cloud[k];
      });
      if (!Object.keys(slim).length) return 0;
      var prev = null;
      try { var raw = localStorage.getItem(BACKUP_KEY); if (raw) prev = JSON.parse(raw); } catch (ePrev) { }
      if (prev && isPlainObj(prev.payload)) {
        var oldP = prev.payload, merged = {};
        Object.keys(Object.assign({}, slim, oldP)).forEach(function (k) {
          if (typeof slim[k] !== 'string') { if (typeof oldP[k] === 'string') merged[k] = oldP[k]; return; }
          if (typeof oldP[k] !== 'string' || slim[k] === oldP[k]) { merged[k] = slim[k]; return; }
          try { merged[k] = JSON.stringify(deepMerge(JSON.parse(slim[k]), JSON.parse(oldP[k]))); }
          catch (eMerge) { merged[k] = slim[k]; }
        });
        slim = merged;
      }
      localStorage.setItem(BACKUP_KEY, JSON.stringify({ savedAt: Date.now(), payload: slim }));
      return 1;
    } catch (e) { console.warn('保存云端备份失败', e); return 0; }
  }

  /* 应用一份云端/草稿档案：统一加抑制同步，并把成功/失败返回给调用方。
     opts.repair === false 用于「切到另一个账号」：那份替换是故意的清空，
     不能把上一个账号的答案补进来。 */
  function applyArchive(payload, opts) {
    var ok = applyPayload(payload);
    /* 整份替换会把主状态换成云端那份：云端若比本机旧（另一台设备没同步、
       上次推送半途失败），刚填的答案就从磁盘上消失了。本机答案日志已从同步
       集合里摘出来，不受这次替换影响——立刻用它把答案补回主状态，只加不减。 */
    if (ok && !(opts && opts.repair === false)) {
      try {
        var n = (window.TD_APP && TD_APP.repairFromJournal) ? TD_APP.repairFromJournal() : 0;
        if (n) console.info('云端档案覆盖后，已从本机日志补回 ' + n + ' 条作答');
      } catch (e) { console.warn('覆盖后补回答题失败', e); }
    }
    return ok;
  }
  /* 应用一份本地草稿：只有整份写回成功才清草稿。坏载荷（数组、或某个快照值
     不是字符串、本地存储不可写）会返回 false，草稿原样保留，供后续恢复/排查。 */
  function applyDraft(draft) {
    if (!draft) return false;
    var ok = applyArchive(draft.payload);
    if (ok) clearDraft(draft.uid);
    return ok;
  }

  // 用档案内容整体替换本机副本；本机外观偏好保持不变。
  /* 档案载荷必须是普通对象：云端/本地草稿被写成数组或字符串时，
     canon() 会筛出 0 个快照键，但下面已经先把本机 tdsat_* 全删了——
     结果“恢复成功”地清空整份进度。坏载荷一律拒绝，连一个键都不动。 */
  function isPlainPayload(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function applyPayload(payload) {
    if (!isPlainPayload(payload)) return false;
    /* 云端快照值必须是 localStorage 能原样写回的字符串。顶层是对象、里面某个
       tdsat_* 却是对象/数字/null 时，旧实现会先清空本机再把这些键静默跳过，
       用户进度被清空且无法恢复。形状不对就整份拒绝，一个键都不动。 */
    var clean = canon(payload || {});
    var badValue = Object.keys(clean).some(function (key) { return typeof clean[key] !== 'string'; });
    if (badValue) return false;
    /* 先试写一个探针键：Safari 无痕/配额满/只读存储时 setItem 会抛错，旧实现
       仍然先把本机 tdsat_* 全删掉，然后每个写入都失败并被 catch 吞掉，最后
       返回“成功”。探针失败时一个键都不动，宁可让用户继续用本机进度。 */
    try {
      localStorage.setItem('__tdsat_write_probe__', '1');
      localStorage.removeItem('__tdsat_write_probe__');
    } catch (e) {
      console.warn('本地存储不可写，拒绝整份替换', e);
      return false;
    }
    var keep = {}, k;
    try {
      for (var iK = 0; iK < localStorage.length; iK++) {
        k = localStorage.key(iK);
        if (!k || !isNoSync(k)) continue;
        var v = localStorage.getItem(k);
        if (v != null) keep[k] = v;
      }
    } catch (e) { console.warn('读取本地存储失败', e); }
    var cur = snapshot();
    if (cur == null) {
      /* 读不到本机快照 ≠ 本机是空档案：此时无法知道哪些键会被覆盖，
         整份替换会把看不见的本机进度永久清掉。直接拒绝，保留原状。 */
      console.warn('本地快照不可读，拒绝整份替换');
      return false;
    }
    /* 先记下这次可能写到的键：回滚时即使 snapshot() 中途读失败，也能把这些
       半成品键删掉，不会留下一份“云端写了一半 + 本机旧档”的混合状态。 */
    var written = Object.keys(clean).concat(Object.keys(keep));
    var failed = false;
    Object.keys(cur).forEach(function (key) { try { localStorage.removeItem(key); } catch (e) { console.warn('清除本地存储失败', e); } });
    Object.keys(clean).forEach(function (key) {
      try { if (typeof clean[key] === 'string') localStorage.setItem(key, clean[key]); }
      catch (e) { failed = true; console.warn('写入本地存储失败', e); }
    });
    Object.keys(keep).forEach(function (key) {
      try { localStorage.setItem(key, keep[key]); } catch (e) { failed = true; console.warn('写入本地存储失败', e); }
    });
    if (failed) {
      /* 写到一半失败（例如配额在复制大档案时才满）：把刚才的旧快照写回去，
         不让“恢复”变成半份新档 + 半份空档。written 不依赖再次读盘，
         读失败时也不会留下半成品键。 */
      written.forEach(function (key) { try { localStorage.removeItem(key); } catch (e) {} });
      try { Object.keys(snapshot()).forEach(function (key) { try { localStorage.removeItem(key); } catch (e) {} }); } catch (e) {}
      Object.keys(cur).forEach(function (key) { try { localStorage.setItem(key, cur[key]); } catch (e) { console.warn('回滚本地存储失败', e); } });
      Object.keys(keep).forEach(function (key) { try { localStorage.setItem(key, keep[key]); } catch (e) { console.warn('回滚本地存储失败', e); } });
      return false;
    }
    return true;
  }

  /* 对象级深合并：键取并集；带数字时间戳 ts 的叶子（答题记录 {v,correct,ts}、
     最近题 {mode,ids,ts}、进度标记 {sec,qid,ts} 等）按"最后写入者赢"取较新的
     那份，绝不因"本机优先"而让旧答案覆盖新答案；数组取并集去重，不再整段丢弃
     云端；其余无时间戳的轻量 UI 状态（cursor / completed / marks 等，不涉及判分）
     冲突时仍以本机为准。仅用于"首次登录、本机进度无归属"的场景。 */
  function isPlainObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  /* 时间戳可能是原生数字，也可能是旧版/手工导入写的数字字符串（'1700…'）。
     以前只认 typeof === 'number'：字符串 ts 的旧答案会在深合并里靠「本机优先」
     赢过云端更新的答案，记录数组也会因签名不同叠出重复条目。 */
  function stampNum(v) {
    if (v == null || v === '' || typeof v === 'boolean' || typeof v === 'object') return null;
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : null;
  }
  function itemSig(x) {
    if (isPlainObj(x)) {
      var d = stampNum(x.date); if (d != null) return 'd:' + d;
      var t = stampNum(x.ts); if (t != null) return 't:' + t;
      if (x.id != null) return 'i:' + x.id;
      if (x.uid != null) return 'u:' + x.uid;
    }
    return 'j:' + JSON.stringify(x);
  }
  function mergeArrays(a, b) {
    var out = (a || []).slice(), seen = {};
    out.forEach(function (x) { seen[itemSig(x)] = 1; });
    (b || []).forEach(function (x) {
      var k = itemSig(x);
      if (!seen[k]) { seen[k] = 1; out.push(x); }
    });
    return out;
  }
  function deepMerge(lo, co) {
    if (lo === undefined) return co;
    if (co === undefined) return lo;
    // 版本化叶子：两边都带可解析 ts → 较新的那份胜出（最后写入者赢）。
    if (isPlainObj(lo) && isPlainObj(co)) {
      var lt = stampNum(lo.ts), ct = stampNum(co.ts);
      if (lt != null && ct != null) return ct > lt ? co : lo;
    }
    if (Array.isArray(lo) || Array.isArray(co)) {
      if (Array.isArray(lo) && Array.isArray(co)) return mergeArrays(lo, co);
      /* 一边是数组、一边是对象：数组那侧按本项目所有状态容器的约定都是坏形状
         （sections / answers / marks 被旧版写成 []）。以前这里总返回数组，
         云端一个坏 [] 就能把本机整段 answers 顶掉；保留非数组那侧。 */
      return Array.isArray(lo) ? co : lo;
    }
    if (isPlainObj(lo) && isPlainObj(co)) {
      var out = {};
      Object.keys(Object.assign({}, lo, co)).forEach(function (k) {
        out[k] = deepMerge(lo[k], co[k]);
      });
      return out;
    }
    /* 一边是普通对象、另一边是标量/null：快照容器（sections/answers/marks）
       的标量那侧是坏形状，保留对象那侧。以前最后一句无条件 `return lo`：
       本机 tdsat_app_v1 被写成 "null"（合法 JSON、形状不对）时，会顶掉云端
       完好的整份进度，再被 silentPush 推上去，账号里唯一的好数据就没了。 */
    if (isPlainObj(co)) return co;
    if (isPlainObj(lo)) return lo;
    return lo;
  }
  /* 首次登录一个已有档案的账号时，把本机"无主"做题记录并入该档案，
     保证一条都不丢；冲突以本机为准。切换账号（owner 是别的 uid）不走这里。 */
  /* 「一锅端」键：整份对象是同一台设备上的同一次会话/同一个存档，
     逐字段深合并只会拼出半张卷子（paper 并集、answers 交错、stage 打架）。
     这类键按时间戳整份取新，绝不拼接。 */
  var ATOMIC_KEYS = { 'tdsat_exam_suite_session_v1': 'startedAt', 'tdsat_progress_save_v1': 'savedAt' };
  /* 会话现在按账号分键（…@mock@o<uid>），也必须整份取新。逐字段深合并
     会把两张卷的 paper/answers 拼成一张不存在的卷。 */
  function atomicStampOf(k) {
    if (ATOMIC_KEYS[k]) return ATOMIC_KEYS[k];
    return /^tdsat_exam_suite_session_v1(?:@|$)/.test(k) ? 'startedAt' : '';
  }
  function pickAtomic(localRaw, cloudRaw, stampKey) {
    var lo = null, co = null;
    try { lo = JSON.parse(localRaw); } catch (e) {}
    try { co = JSON.parse(cloudRaw); } catch (e) {}
    if (!co || typeof co !== 'object') return localRaw;
    if (!lo || typeof lo !== 'object') return cloudRaw;
    var lt = Number(lo[stampKey]) || 0, ct = Number(co[stampKey]) || 0;
    return ct > lt ? cloudRaw : localRaw;   // 平手取本机，和深合并的本地优先一致
  }
  /* 练习进度（tdsat_progress_save_v1）按「小节」拆开合：两台设备各做了什么小节
     都要留下。旧实现把它当「一锅端」整份取 savedAt 更新的那份，B 设备后保存
     一次就把 A 刚做的另一个小节整段冲掉（实测云端真的只剩 B 那一节）。
     answers / wrongLog 里每条作答都有 ts，按 ts 取新；cursor 之类的界面位置
     跟更新的那份走；summary 按并集重算。 */
  function mergeTsMap(a, b) {
    var x = isPlainObj(a) ? a : {}, y = isPlainObj(b) ? b : {}, out = {};
    Object.keys(Object.assign({}, x, y)).forEach(function (uid) {
      var ea = x[uid], eb = y[uid];
      if (ea === undefined) { out[uid] = eb; return; }
      if (eb === undefined) { out[uid] = ea; return; }
      var ta = isPlainObj(ea) ? (Number(ea.ts) || 0) : 0;
      var tb = isPlainObj(eb) ? (Number(eb.ts) || 0) : 0;
      out[uid] = tb > ta ? eb : ea;
    });
    return out;
  }
  function mergeProgressRaw(localRaw, cloudRaw) {
    var lo = null, co = null;
    try { lo = JSON.parse(localRaw); } catch (e) {}
    try { co = JSON.parse(cloudRaw); } catch (e) {}
    if (!isPlainObj(lo) || !isPlainObj(co)) return pickAtomic(localRaw, cloudRaw, 'savedAt');
    var base = (Number(co.savedAt) || 0) >= (Number(lo.savedAt) || 0) ? co : lo;
    var out = JSON.parse(JSON.stringify(base));
    var ls = isPlainObj(lo.sections) ? lo.sections : {};
    var cs = isPlainObj(co.sections) ? co.sections : {};
    var secs = {};
    Object.keys(Object.assign({}, ls, cs)).forEach(function (sec) {
      var a = ls[sec], c = cs[sec];
      if (!isPlainObj(a)) { secs[sec] = c; return; }
      if (!isPlainObj(c)) { secs[sec] = a; return; }
      var put = JSON.parse(JSON.stringify((Number(c.savedAt) || 0) >= (Number(a.savedAt) || 0) ? c : a));
      put.answers = mergeTsMap(a.answers, c.answers);
      put.wrongLog = mergeTsMap(a.wrongLog, c.wrongLog);
      put.marks = mergeTsMap(a.marks, c.marks);
      secs[sec] = put;
    });
    out.sections = secs;
    if (isPlainObj(out.summary)) {
      var total = Number(out.summary.total) || 0, answered = 0, correct = 0;
      Object.keys(secs).forEach(function (sec) {
        var ans = isPlainObj(secs[sec] && secs[sec].answers) ? secs[sec].answers : {};
        Object.keys(ans).forEach(function (uid) { answered++; if (ans[uid] && ans[uid].correct) correct++; });
      });
      out.summary = {
        total: total,
        answered: answered,
        unanswered: Math.max(total - answered, 0),
        correct: correct,
        percent: answered ? Math.round(correct * 100 / answered) : 0,
      };
    }
    out.savedAt = Math.max(Number(lo.savedAt) || 0, Number(co.savedAt) || 0) || out.savedAt;
    return JSON.stringify(out);
  }
  function mergeLocalWithCloud(cloudPayload) {
    var local = snapshot() || {};
    var out = canon(cloudPayload);
    Object.keys(local).forEach(function (k) {
      if (!(k in out)) { out[k] = local[k]; return; }
      if (out[k] === local[k]) return;
      if (k === 'tdsat_progress_save_v1') { out[k] = mergeProgressRaw(local[k], out[k]); return; }
      var atomic = atomicStampOf(k);
      if (atomic) { out[k] = pickAtomic(local[k], out[k], atomic); return; }
      try {
        var lo = JSON.parse(local[k]), co = JSON.parse(out[k]);
        var mg = deepMerge(lo, co);
        /* 作答主状态的 last 是「用户正停在哪道题」，不是历史数据：合并本机
           和云端/文件后，deepMerge 会采用云端那份 last，从文件恢复/云恢复
           就会把刷新后的练习页跳回旧题，用户刚做到的位置看起来被回退了。
           本机有 last 就保留本机的；空设备（本机没有 last）才用恢复的那份。 */
        if (k === 'tdsat_app_v1' && isPlainObj(lo) && isPlainObj(lo.last) && lo.last.sec) mg.last = lo.last;
        out[k] = JSON.stringify(mg);
      } catch (e) {
        /* 两边至少有一份不是合法 JSON：别让坏的那份覆盖好的那份。
           本机半截存档 + 云端完好时，以前的实现会把坏值写回 out[k]，
           接着被 silentPush 推上云，等于把账号里的好数据冲掉。 */
        var coOk = true;
        try { JSON.parse(out[k]); } catch (e2) { coOk = false; }
        out[k] = coOk ? out[k] : local[k];
      }
    });
    return pruneDeletedByBase(out);
  }

  /* 删除的传播：合并本身是「并集 + 时间戳取新」，本机删掉的答案/标记在云端还在，
     合并时会被并回来——用户删了又回来，永远删不干净（审计 04-004）。
     这里用上次同步基线做三方对比：基线里有、本机现在没有 = 用户删的，
     就从合并结果里摘掉。没有基线、或本机整份快照不可读时一律不做推断，
     宁可不删也不能误删云端数据。 */
  function pruneNode(baseV, localV, outV) {
    if (isPlainObj(baseV) && isPlainObj(localV) && isPlainObj(outV)) {
      var res = {};
      Object.keys(outV).forEach(function (k) { res[k] = outV[k]; });
      Object.keys(baseV).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(localV, k)) { delete res[k]; return; }
        if (Object.prototype.hasOwnProperty.call(outV, k)) res[k] = pruneNode(baseV[k], localV[k], outV[k]);
      });
      return res;
    }
    if (Array.isArray(baseV) && Array.isArray(localV) && Array.isArray(outV)) {
      var kept = {};
      localV.forEach(function (x) { kept[itemSig(x)] = 1; });
      var dead = {};
      baseV.forEach(function (x) { var g = itemSig(x); if (!kept[g]) dead[g] = 1; });
      if (!Object.keys(dead).length) return outV;
      return outV.filter(function (x) { return !dead[itemSig(x)]; });
    }
    return outV;
  }
  function pruneDeletedByBase(out) {
    var base = loadBase();
    if (!base || !isPlainPayload(base.payload)) return out;
    var local = snapshot();
    if (!local) return out;
    Object.keys(base.payload).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(local, k)) return;
      if (!Object.prototype.hasOwnProperty.call(out, k)) return;
      var b, l, o;
      try { b = JSON.parse(base.payload[k]); } catch (e) { return; }
      try { l = JSON.parse(local[k]); } catch (e2) { return; }
      try { o = JSON.parse(out[k]); } catch (e3) { return; }
      try { out[k] = JSON.stringify(pruneNode(b, l, o)); } catch (e4) { }
    });
    return out;
  }

  /* ---------- 登出后的"游客增量"：与最后一次已同步基线做差分 ---------- */
  function clearGuestMark() { try { localStorage.removeItem(GUEST_KEY); } catch (e) { /* 写不进去就留着，下次再来 */ } }
    function loadBase() {
    try {
      var raw = localStorage.getItem(BASE_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || !isPlainPayload(o.payload)) return null;
      return o;
    } catch (e) { return null; }
  }
  function saveBase(payload, owner) {
    try {
      if (!isPlainPayload(payload) || !Object.keys(payload).length) return false;
      localStorage.setItem(BASE_KEY, JSON.stringify({ owner: owner || '', ts: Date.now(), payload: payload }));
      return true;
    } catch (e) { console.warn('保存同步基线失败', e); return false; }
  }
  function clearBase() { try { localStorage.removeItem(BASE_KEY); } catch (e) { /* 忽略 */ } }

  /* 只取"基线里没有 / 比基线新"的部分；返回 undefined 表示这份子树没有增量。 */
  function diffTree(base, local) {
    if (local === undefined) return undefined;
    if (base === undefined) return local;
    if (isPlainObj(local) && isPlainObj(base)) {
      var lt = stampNum(local.ts), bt = stampNum(base.ts);
      if (lt != null && bt != null) return lt > bt ? local : undefined;
      var out = {}, any = false;
      Object.keys(local).forEach(function (k) {
        var d = diffTree(base[k], local[k]);
        if (d !== undefined) { out[k] = d; any = true; }
      });
      return any ? out : undefined;
    }
    if (Array.isArray(local) && Array.isArray(base)) {
      var seen = {};
      base.forEach(function (x) { seen[itemSig(x)] = 1; });
      var extra = local.filter(function (x) { return !seen[itemSig(x)]; });
      return extra.length ? extra : undefined;
    }
    if (local === base) return undefined;
    return local;
  }
  /* 整份存档的增量：基线缺失时返回 null（无从判断，交给原有分支）。 */
  function guestDelta(basePayload, localPayload) {
    if (!isPlainPayload(basePayload) || !isPlainPayload(localPayload)) return null;
    var out = {}, any = false;
    Object.keys(localPayload).forEach(function (k) {
      if (!(k in basePayload)) { out[k] = localPayload[k]; any = true; return; }
      if (localPayload[k] === basePayload[k]) return;
      try {
        var lo = JSON.parse(localPayload[k]), bo = JSON.parse(basePayload[k]);
        var d = diffTree(bo, lo);
        if (d !== undefined) { out[k] = JSON.stringify(d); any = true; }
      } catch (e) { out[k] = localPayload[k]; any = true; }
    });
    return any ? out : null;
  }
  /* 把增量并进目标档案（增量那侧按 ts 较新胜出；目标独有内容原样保留）。 */
  function mergeIntoPayload(target, add) {
    var out = canon(target || {});
    if (!isPlainPayload(add)) return out;
    Object.keys(add).forEach(function (k) {
      var raw = add[k];
      if (typeof raw !== 'string') return;
      if (!(k in out)) { out[k] = raw; return; }
      if (out[k] === raw) return;
      var atomic = atomicStampOf(k);
      if (atomic) { out[k] = pickAtomic(raw, out[k], atomic); return; }
      try {
        out[k] = JSON.stringify(deepMerge(JSON.parse(raw), JSON.parse(out[k])));
      } catch (e) {
        var addOk = true;
        try { JSON.parse(raw); } catch (e2) { addOk = false; }
        out[k] = addOk ? raw : out[k];
      }
    });
    return out;
  }

  /* 刷新前先把 big-store 的 IndexedDB 队列落盘，再刷新。
     档案合并、导入备份、登录会话都是大键：setItem 返回时事务还没提交，
     立刻 reload 会把队列一起掐掉——刷新回来档案还是旧的，用户看到
     「已恢复」却什么都没恢复。最多等 1.8s 兜底；没有 big-store
     （IDB 被禁、隐私模式）时直接刷。 */
  function reloadWhenDiskSettled(msg, delay) {
    if (msg) setStatus(msg, 'ok');
    var fired = false;
    var go = function () {
      if (fired) return;
      fired = true;
      try { location.reload(); } catch (e) { }
    };
    setTimeout(function () {
      var wait = null;
      try { wait = window.TD_BIG && TD_BIG.flush ? TD_BIG.flush() : null; } catch (e) { wait = null; }
      if (wait && typeof wait.then === 'function') {
        wait.then(go, go);
        setTimeout(go, 1800);
      } else {
        go();
      }
    }, delay == null ? 450 : delay);
  }
  function reloadSoon(msg) {
    reloadWhenDiskSettled(msg || '正在打开你的学习档案…', 450);
  }

  /* ---------- 自动保存引擎（用户全程无感） ---------- */
  async function silentPush(opts) {
    var A = auth();
    if (!user || !A) return false;
    var startUid = user.uid;
    if (saving) {
      /* 2026-12-02 修：登录后 afterSignIn 的首次推送常和自动保存撞在一起，
         旧实现直接 return false，调用方据此显示「暂时无法保存进度」，
         用户刚注册就看到红色警告，实际几秒后就推成功了。等当前这轮结束再补一次。 */
      pendingSave = true;
      /* 登出不能陪着一次卡住的保存等 18 秒；传入 fast 时最多等 3 秒，
         宁可这一轮不推，也要让“退出登录”真的退出去。 */
      var waitN = (opts && opts.fast) ? 20 : 120;
      for (var w = 0; w < waitN && saving; w++) {
        await new Promise(function (r) { setTimeout(r, 150); });
      }
      if (saving) return false;
      return silentPush(opts);
    }
    saving = true;
    try {
      var snap = snapshot();
      /* 本机 5MB 配额写满时快照可能读不出来：这不是网络失败，必须单独说清楚，
         否则用户只会看到“账号进度同步暂时失败”，不知道要导出/清理本机空间。 */
      if (!snap) {
        window.__tdCloudLastError = { status: 0, code: 'LOCAL_SNAPSHOT_EMPTY', message: '本机快照读取失败（可能是存储配额已满）', at: Date.now() };
        scheduleCloudRetry();
        return false;
      }
      /* 两台设备同时在线（手机+电脑）时，各自整份覆盖云端会互相冲掉：A 刚做
         的第 5 题会被 B 那份没刷新过的快照盖掉。推之前先拉一次云端，变了就
         按 ts 合进来再推——代价是每次保存多一个 GET，换"另一台设备的题不丢"。
         拉取失败不该阻断保存：按本机照旧推，下次变化时还会再合。 */
      var pulled = null, pullOk = false;
      try { pulled = await A.getArchive(); pullOk = true; } catch (ePull) { pulled = null; }
      /* 拉档期间用户切了账号/退出：这份云端档案已经不属于当前会话，
         不能再拿它覆盖本机。 */
      if (!user || user.uid !== startUid) return false;
      var pulledRaw = pulled && pulled.payload ? pulled.payload : null;
      /* 云端另外存着「上一次上传的那一份」。canon 只认 tdsat_*，所以它不进合并、
         不影响指纹，只在云端主状态被写坏/写空时顶上来。 */
      var prevRaw = (pulledRaw && typeof pulledRaw['cloudprev_1_v1'] === 'string') ? pulledRaw['cloudprev_1_v1'] : '';
      var cloudNow = pulledRaw ? canon(pulledRaw) : null;
      if (cloudNow && answerCountOfRaw(cloudNow['tdsat_app_v1']) === 0 && prevRaw) {
        try {
          if (answerCountOfRaw(prevRaw) > 0) {
            cloudNow['tdsat_app_v1'] = prevRaw;
            try { console.info('云端主档是空的，用上一版顶上'); } catch (eL) { }
          }
        } catch (ePrev) { }
      }
      if (cloudNow && Object.keys(cloudNow).length) {
        saveCloudBackup(cloudNow);
        /* 记下云端此刻的条数，面板才能拿它和本机对账。 */
        try {
          var rc = cloudCountOf(cloudNow);
          if (rc >= 0) localStorage.setItem(REMOTE_COUNT_KEY, String(rc));
        } catch (eRC) { }
      }
      /* 2026-12-02 修：旧条件是「云端 ≠ 上次同步」，只防另一台设备改过云端。
         但本机也可能变小——配额清理、找回旧备份、手工清缓存都会让本地少几题，
         这时云端明明有而本地没有，旧逻辑判定「云端没变」直接跳过合并，
         接着把这份残缺快照整份推上去，云端那些题就被冲掉了。
         改成拿云端和「即将推送的这份」比：一样才跳过，不一样就必须先并。
         本机本来就是云端的超集时，并完等于本机，不会多写一次 localStorage。 */
      if (cloudNow && Object.keys(cloudNow).length && hashOf(cloudNow) !== hashOf(snap)) {
        var mergedNow = mergeLocalWithCloud(cloudNow);
        if (hashOf(mergedNow) !== hashOf(snap) && applyArchive(mergedNow)) {
          snap = snapshot() || mergedNow;
        }
      }
      /* 把云端此刻的主档作为「上一版」一起存：下次万一写坏，还有一份可退。
         主档没变化时也要把旧的那份带回去，否则一次空推就把退路抹掉了。 */
      try {
        var prevToSave = '';
        if (pulledRaw && typeof pulledRaw['cloudprev_1_v1'] === 'string') prevToSave = pulledRaw['cloudprev_1_v1'];
        if (pulledRaw && typeof pulledRaw['tdsat_app_v1'] === 'string' && pulledRaw['tdsat_app_v1'] !== snap['tdsat_app_v1']) {
          prevToSave = pulledRaw['tdsat_app_v1'];
        }
        if (prevToSave && prevToSave !== snap['tdsat_app_v1']) snap['cloudprev_1_v1'] = prevToSave;
      } catch (eSetPrev) { }
      /* 空本机绝不覆盖有数据的云端：换设备、清缓存、无痕窗口里第一次登录时
         本机是空的，一次空推就会把账号里全部答案抹掉——这就是「刚填的答案没了」。
         云端读不到时也不推：宁可这一轮不保存，不能赌。 */
      var localCnt = answerCountOfRaw(snap['tdsat_app_v1']);
      /* pullOk 且没有行/空载荷 = 账号本来就是空的（条数 0），不是「读不到」。
         旧实现把 {} 当 -1，于是全新账号首次登录永远提示“暂时无法保存进度”。
         只有请求本身失败才保持 -1。 */
      var cloudCnt = cloudNow ? cloudCountOf(cloudNow) : (pullOk ? 0 : -1);
      if (cloudCnt < 0) cloudCnt = 0;
      if (localCnt === 0) {
        if (cloudCnt > 0) {
          try { console.info('本机为空、云端有 ' + cloudCnt + ' 条：先按云端来，不覆盖'); } catch (eL2) { }
          /* 2026-12-02 修：旧实现只拒绝推送、不把云端落回本机，用户明明登录着
             有档案，面板却一直红字「暂时无法保存进度」，做题记录也一直空着。
             既然确认云端可读且有内容，就把云端档案取回本机再收工。 */
          if (applyArchive(cloudNow)) {
            prof.owner = startUid;
            prof.lastSynced = localHash(); saveProf();
            saveBase(snapshot(), startUid);
            return true;
          }
          window.__tdCloudLastError = { status: 0, code: 'LOCAL_APPLY_FAILED', message: '云端档案取不回来：本机存储可能已满', at: Date.now() };
          scheduleCloudRetry();
          return false;
        }
        if (cloudCnt < 0) {
          window.__tdCloudLastError = { status: 0, code: 'CLOUD_UNREADABLE', message: '云端暂时读不到，为防覆盖先不保存', at: Date.now() };
          scheduleCloudRetry();
          return false;
        }
      }
      var h = hashOf(snap);
      /* 04-007：带基线时间戳做条件写；冲突就重新拉取并合并一次，再重试。
         最多重试一次：第二次仍冲突说明另一台在持续写，宁可本轮失败交给
         后台重试，也不无限循环把两台设备卡死。 */
      var baseAt = pulled && pulled.updated_at ? pulled.updated_at : '';
      var pushTries = 0;
      for (;;) {
        try {
          await A.pushProgress(snap, baseAt);
          break;
        } catch (ePush) {
          if (!ePush || ePush.code !== 'PROGRESS_CONFLICT' || pushTries++ >= 1) throw ePush;
          var fresh = await A.getArchive();
          if (fresh && fresh.payload && Object.keys(fresh.payload).length) {
            var mergedFresh = mergeLocalWithCloud(fresh.payload);
            if (hashOf(mergedFresh) !== hashOf(snap) && applyArchive(mergedFresh)) snap = snapshot() || mergedFresh;
          }
          baseAt = fresh && fresh.updated_at ? fresh.updated_at : '';
        }
      }
      /* 推上去的是 startUid 的档案：如果这期间已退出/切号，不能再把
         owner 和基线写到新会话名下。 */
      if (!user || user.uid !== startUid) return false;
      prof.owner = startUid;
      prof.lastSynced = h;
      saveProf();
      /* 这一步写成功了，云端此刻 = snap：把它记成"游客增量"的基线。 */
      saveBase(snap, startUid);
      return true;
    } catch (e) {
      /* 别再无声失败。把 status / code / message 留下来，提示条和重试按钮
         才能告诉用户真正卡在哪，而不是永远一句「检查登录或网络」。 */
      try {
        window.__tdCloudLastError = {
          status: Number(e && e.status) || 0,
          code: String((e && e.code) || ''),
          message: String((e && e.message) || e || '未知错误').slice(0, 160),
          at: Date.now()
        };
        console.warn('账号进度同步暂时失败', e);
      } catch (e2) { }
      /* 所有失败出口都排一次退避重试：包括登录后首次补推、页面恢复后的
         补推，以及后台定时重试本身。成功路径会清掉定时器。 */
      scheduleCloudRetry();
      return false;
    } finally {
      saving = false;
      if (pendingSave) { pendingSave = false; schedulePush(); }
    }
  }
  /* 云端没写成功必须让用户看见：否则页面一切正常，答案却没上云。 */
  var syncBaseTitle = '';
  function syncTitle(bad) {
    try {
      if (!syncBaseTitle) syncBaseTitle = String(document.title || 'SAT Math').replace(/^⚠ 未同步 · /, '');
      document.title = (bad ? '⚠ 未同步 · ' : '') + syncBaseTitle;
    } catch (e) { }
  }
  function cloudErrReason(err) {
    var status = Number(err && err.status) || 0;
    var msg = String((err && err.message) || err || '');
    if (!status && /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION|network error/i.test(msg)) {
      return '浏览器到云端的连接被中断（代理 / VPN / 安全 DNS / 扩展拦截）';
    }
    if (status === 401) return '登录凭证已失效，需要重新登录一次';
    if (status === 403) return '云端拒绝了这次写入（账号权限或 RLS 异常）';
    if (status >= 500) return '云端服务暂时不可用（' + status + '）';
    if (status) return '服务端返回 ' + status + (err && err.code ? '（' + err.code + '）' : '');
    return (err && err.code) ? String(err.code) : '网络未连通';
  }
  /* 换机包只带走作答本身：登录会话、待确认邮箱、设备归属标记、意见箱
     待发内容和内部缓存都不该复制到用户会分享/同步的 JSON 里。 */
  var BACKUP_SKIP = {
    tdsat_auth_v1:1, tdsat_mail_wait_v1:1, tdsat_ans_journal_v1:1,
    tdsat_ans_shadow_v1:1, tdsat_cloud_backup_v1:1, tdsat_guest_owner_v1:1,
    tdsat_owner_device_v1:1, tdsat_owner_stamped_v1:1, tdsat_recovery_v1:1,
    tdsat_boot_retry_v1:1, tdsat_write_probe__:1, tdsat_signup_guard_v1:1,
    tdsat_signup_human_v1:1, tdsat_auth_notice_v1:1, tdsat_fb_queue_v1:1,
    /* 派生单元索引不是作答：只会在导入后给出过期提示，不该跟着换机包走。 */
    tdsat_units_hint_v1:1
  };
  /* 快照、匿名凭据、云缓存和恢复/回滚/坏档留底都是内部副本，不是作答；
     和文件夹自动备份用同一条命名规则，避免三个导出入口各漏一批。 */
  var BACKUP_SKIP_RE = /^tdsat_(snap|anon|ans_cloud)|_(bad|recover_backup|pre_rollback)_/;
  /* 草稿/笔迹不是答案；它们有自己的云端同步，不该把换机包撑大或跨账号带走。 */
  var DRAFT_RE = /^tdsat_(draft_v1_|draft_vec_v1_|draft_index_v1|draft_vec_index_v1|scratch_)/;
  function backupBlocked(k){
    if (!k) return true;
    /* 单题钉子是作答本身，不是内部状态：主状态写盘失败时只剩它，
       备份若把它按“非 tdsat_ 前缀”一起丢掉，换机就正好丢最后一笔。 */
    if (k.indexOf('tdpin_@@') === 0) return false;
    if (k.indexOf('tdsat_') !== 0) return true;
    if (DRAFT_RE.test(k)) return true;
    if (BACKUP_SKIP[k]) return true;
    return BACKUP_SKIP_RE.test(k);
  }
  /* 导出只带当前账号自己的作答。共享设备上 A 退出、B 登录后，
     整份 localStorage 里仍留着 A 的错题/成绩/导入题；原实现会把它们
     一起写进 B 下载的 JSON。这里按记录自带的 o 过滤，旧的无主记录
     仍按设备归属判断（TD_OWNER.mine 的同一口径），不改变单人设备的结果。 */
  function ownedBackupValue(k, raw) {
    var C = '';
    try { C = (window.TD_OWNER && TD_OWNER.current) ? String(TD_OWNER.current() || '') : ''; } catch (e) { C = ''; }
    function mine(x) {
      try { return !(window.TD_OWNER && typeof TD_OWNER.mine === 'function') || TD_OWNER.mine(x); }
      catch (e) { return true; }
    }
    function walk(v) {
      if (Array.isArray(v)) {
        var arr = [];
        for (var i = 0; i < v.length; i++) {
          var one = walk(v[i]);
          if (one !== undefined) arr.push(one);
        }
        return arr;
      }
      if (v && typeof v === 'object') {
        /* 兼容旧记录用 owner 而不是 o 的写法；容器对象没有归属字段，不能整块删。 */
        var recOwner = v.o == null ? v.owner : v.o;
        if (recOwner && !mine(v)) return undefined;
        var out = {};
        Object.keys(v).forEach(function (key) {
          var one = walk(v[key]);
          if (one !== undefined) out[key] = one;
        });
        return out;
      }
      return v;
    }
    /* 单题钉子是字符串，记录前缀里的账号；没有前缀的旧钉子留给设备归属。 */
    if (k.indexOf('tdpin_@@') === 0) {
      var m = /^#O([^#]*)#/.exec(String(raw || ''));
      if (m && C && m[1] && m[1] !== C) return undefined;
      return raw;
    }
    /* 按账号分键的模考/抽查/讲义会话：别人的整份会话连题目和答案都不要带。 */
    if (/^tdsat_exam_suite_session_v1(?:@|$)/.test(k) && foreignScopedSession(k)) return undefined;
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return raw; }
    var filtered = walk(parsed);
    if (filtered === undefined) return undefined;
    try { return JSON.stringify(filtered); } catch (e) { return raw; }
  }
  /* 一键导出本机全部作答，不进云端也能落盘。用于本机 5MB 配额紧张或云端被
     代理拦截时先保住数据；导出的 JSON 可以原样导回，不依赖登录。 */
  function exportLocalBackup() {
    try {
      var out = { app: 'SAT-Math', exportedAt: new Date().toISOString(), keys: {} };
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        /* 04-005：导出是给用户换机/排障用的进度备份，不能把可登录凭据一起打包。
           会话、匿名账号钥匙、云答案缓存一律不带出门；需要迁移钥匙时单独提示用户
           在本机查看，不写进普通备份文件。 */
        if (!backupBlocked(k)) {
          var own = ownedBackupValue(k, localStorage.getItem(k));
          if (own !== undefined) out.keys[k] = own;
        }
      }
      var blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
      var a = document.createElement('a');
      var d = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      a.href = URL.createObjectURL(blob);
      a.download = 'SAT-Math-本机备份-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); try { a.parentNode.removeChild(a); } catch (e) { } }, 3000);
    } catch (e) { console.warn('导出本机备份失败', e); }
  }
  /* 04-013：导出文件必须能导回。只接受本站备份结构，拒收会话/匿名钥匙，
     避免把别人的登录态或凭据灌进本机；写入失败逐键计数，不谎报“已恢复”。 */
  function importLocalBackupText(text) {
    var obj;
    try { obj = JSON.parse(String(text || '')); } catch (e) { return { ok: false, msg: '文件不是合法 JSON' }; }
    /* 兼容三种本站备份：设置页导出的 {app,keys}、文件夹自动备份的 {app,keys}，
       以及找回页导出的 {localStorage,indexedDB}。以前只认第一种，用户从找回页
       下载的文件拿到设置里导入会被判成“不是本站备份”。 */
    var bag = {}, hasBag = false;
    function take(src) {
      if (!src || typeof src !== 'object' || Array.isArray(src)) return;
      Object.keys(src).forEach(function (k) { bag[k] = src[k]; });
      hasBag = true;
    }
    if (obj) {
      take(obj.indexedDB);
      take(obj.localStorage);
      take(obj.keys);
    }
    /* 本站自己有两个导出入口：「下载备份」写 app='SAT-Math'，同面板云备份行的
       「导出文件」写 app='SAT Math'（带空格）。这里以前只认前者，用户用「导出文件」
       备份、再拿到「选择备份文件」恢复，会被判「这不是 SAT-Math 的本机备份文件」——
       自己的备份救不回自己。两种写法都认；其他 app 仍然拒收。 */
    var appTag = obj && obj.app ? String(obj.app).replace(/[-\s]/g, '').toLowerCase() : '';
    if (!obj || (appTag && appTag !== 'satmath') || !hasBag) {
      return { ok: false, msg: '这不是 SAT-Math 的本机备份文件' };
    }
    /* 空壳备份不能报“已恢复”：{app, keys:{}} 或 {localStorage:{}} 会通过上面的
       结构校验，却一个键也写不进去；旧逻辑返回 ok:true、imported:0，界面照样
       显示“已导入 0 个键，正在刷新”，用户以为数据回来了，实际没有。 */
    if (!Object.keys(bag).length) {
      return { ok: false, msg: '备份里没有可导入的数据' };
    }
    /* 04-014：导入是「补齐」，不是「覆盖」。旧实现逐键 setItem，把本机更新的
       作答/成绩/讲义整份换成备份里的旧版本——换机或排障时反而静默丢掉新进度。
       作答类三键改为合并：已有的答案一条不改，只补本机缺的题；成绩按内容去重
       后追加；讲义的交卷标记只补缺。正在作答的会话如果本机已有一份，就不动它，
       免得导入把用户当前这张卷子顶掉。 */
    var MERGE_KEYS = { 'tdsat_app_v1': 1, 'tdsat_exam_suite_results_v1': 1, 'tdsat_jiangyi_v1': 1 };
    function nonEmpty(v) { return v != null && /[A-Za-z0-9]/.test(String(v)); }
    function plainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
    function copyObj(o) { var out = {}; if (plainObj(o)) Object.keys(o).forEach(function (k) { out[k] = o[k]; }); return out; }
    function mergeAnswers(cur, inc) {
      var out = copyObj(cur);
      Object.keys(plainObj(inc) ? inc : {}).forEach(function (q) {
        var keep = out[q];
        if (!keep || !nonEmpty(keep && keep.v)) out[q] = inc[q];
      });
      return out;
    }
    function mergeApp(cur, inc) {
      var out = copyObj(cur);
      var cs = plainObj(cur.sections) ? cur.sections : {};
      var is = plainObj(inc.sections) ? inc.sections : {};
      var secs = copyObj(cs);
      Object.keys(is).forEach(function (id) {
        var a = plainObj(secs[id]) ? secs[id] : {};
        var b = plainObj(is[id]) ? is[id] : {};
        var one = copyObj(a);
        one.answers = mergeAnswers(a.answers, b.answers);
        one.marks = copyObj(b.marks);
        Object.keys(plainObj(a.marks) ? a.marks : {}).forEach(function (q) { one.marks[q] = a.marks[q]; });
        one.wrongLog = copyObj(b.wrongLog);
        Object.keys(plainObj(a.wrongLog) ? a.wrongLog : {}).forEach(function (q) { one.wrongLog[q] = a.wrongLog[q]; });
        one.completed = !!a.completed || !!b.completed;
        if (one.cursor == null) one.cursor = b.cursor;
        secs[id] = one;
      });
      out.sections = secs;
      return out;
    }
    function mergeJiangyi(cur, inc) {
      var out = copyObj(cur);
      out.answers = mergeAnswers(cur.answers, inc.answers);
      out.submitted = copyObj(inc.submitted);
      Object.keys(plainObj(cur.submitted) ? cur.submitted : {}).forEach(function (s) { out.submitted[s] = cur.submitted[s]; });
      return out;
    }
    function mergeResults(cur, inc) {
      var out = Array.isArray(cur) ? cur.slice() : [];
      var seen = {};
      out.forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        seen[[r.date, r.mode, r.board, r.section, r.unit, r.total, r.correct, r.answered].join('|')] = 1;
      });
      (Array.isArray(inc) ? inc : []).forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        var sig = [r.date, r.mode, r.board, r.section, r.unit, r.total, r.correct, r.answered].join('|');
        if (seen[sig]) return;
        seen[sig] = 1; out.push(r);
      });
      out.sort(function (x, y) { return (Number(x && x.date) || 0) - (Number(y && y.date) || 0); });
      return out;
    }
    var okN = 0, failed = 0, skipped = 0;
    Object.keys(bag).forEach(function (k) {
      if (backupBlocked(k)) { skipped++; return; }
      var v = bag[k];
      if (typeof v !== 'string') { skipped++; return; }
      /* 正在作答的会话：本机已有一份就保留本机那份，别让旧备份顶掉当前卷子。 */
      if (k.indexOf('tdsat_exam_suite_session') === 0) {
        var hasLive = false;
        try { hasLive = !!localStorage.getItem(k); } catch (eL) { hasLive = false; }
        if (hasLive) { skipped++; return; }
      }
      if (MERGE_KEYS[k]) {
        var curRaw = null;
        try { curRaw = localStorage.getItem(k); } catch (eC) { curRaw = null; }
        if (curRaw) {
          var curObj = null, incObj = null;
          try { curObj = JSON.parse(curRaw); } catch (eP1) { curObj = null; }
          try { incObj = JSON.parse(v); } catch (eP2) { incObj = null; }
          /* 任一份读不懂就不动本机：宁可少导一个键，也不拿坏数据覆盖好数据。 */
          if (!curObj || !incObj) { skipped++; return; }
          try {
            v = JSON.stringify(k === 'tdsat_app_v1' ? mergeApp(curObj, incObj)
              : k === 'tdsat_jiangyi_v1' ? mergeJiangyi(curObj, incObj)
                : mergeResults(curObj, incObj));
          } catch (eM) { skipped++; return; }
        }
      }
      try { localStorage.setItem(k, v); okN++; } catch (e) { failed++; }
    });
    return { ok: failed === 0, imported: okN, failed: failed, skipped: skipped };
  }
  function pickLocalBackup() {
    var en = langEn();
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.setAttribute('aria-label', en ? 'Choose a JSON backup file' : '选择 JSON 备份文件');
    inp.style.display = 'none';
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        var r = importLocalBackupText(fr.result);
        if (!r.ok) { setStatus(r.msg || (en ? 'Import failed: ' + r.failed + ' keys could not be written' : '导入失败：' + r.failed + ' 个键写不进去'), 'warn'); return; }
        /* 导入写的是整份备份（含 tdsat_app_v1 这类大键），落盘要走 IDB 队列。
           原先固定 1s 后刷新，弱机/大备份下队列没提交完就被 reload 掐掉，
           刷新回来还是导入前的进度。reloadSoon 会先 flush 再刷。 */
        reloadSoon(trTpl('已导入 {n} 个键（跳过 {skipped} 个凭据/损坏项），正在刷新…', { n: r.imported, skipped: r.skipped }));
      };
      fr.onerror = function () { setStatus('读取备份文件失败', 'warn'); };
      fr.readAsText(f);
      try { inp.parentNode && inp.parentNode.removeChild(inp); } catch (e) { }
    });
    document.body.appendChild(inp); inp.click();
  }

  /* 浏览器到云端到底通不通：用不需要登录的两个地址分别测。
     两条结果放在提示条里，用户不用开控制台也能看到真正的断点。 */
  function runCloudDiag(box) {
    function probe(url, opt) {
      return new Promise(function (resolve) {
        var t = setTimeout(function () { resolve({ ok: false, msg: '超时' }); }, 9000);
        fetch(url, Object.assign({ cache: 'no-store', mode: 'cors' }, opt || {})).then(function (r) {
          clearTimeout(t); resolve({ ok: true, status: r.status });
        }).catch(function (e) {
          clearTimeout(t); resolve({ ok: false, msg: cloudErrReason(e) });
        });
      });
    }
    box.textContent = '正在诊断…';
    var cfg = (window.TD_CLOUD_CONFIG && TD_CLOUD_CONFIG.supabase) || {};
    Promise.all([
      probe((cfg.url || '') + '/auth/v1/health', { headers: { apikey: cfg.anonKey || '' } }),
      probe('version.json?diag=' + Date.now())
    ]).then(function (r) {
      var sb = r[0], gh = r[1];
      var line = 'Supabase：' + (sb.ok ? '可达（' + sb.status + '）' : '失败（' + sb.msg + '）') +
        ' ｜ 本站：' + (gh.ok ? '可达' : '失败（' + gh.msg + '）');
      var advice = '';
      if (!sb.ok && gh.ok) advice = '判断：代理 / VPN / 安全 DNS / 浏览器扩展只掐断了 Supabase。请把 supabase.co 设为直连，或暂时关闭代理扩展；也可先用 Safari 打开本站。';
      else if (!sb.ok && !gh.ok) advice = '判断：这台机器整体断网。连上网络后会在后台自动补传。';
      else if (sb.ok) advice = '判断：网络可达，问题在登录态。请点「重新登录」后再试。';
      box.textContent = line + '。' + advice;
    });
  }
  /* 云端失败不再弹底部通栏红条：那条 fixed 横幅会压住答题区，是页面里的
     第二层浮层（polish.js 甚至专门写了 CSS 去永久隐藏它），两层代码互相抵消。
     现在只做一件事：把「未同步」标在右上角状态点上，答案照旧自动重试；
     排查用的 runCloudDiag / exportLocalBackup 留在控制台与测试里。 */
  function cloudFailWarn() {
    try { syncTitle(true); } catch (e) { }
  }
  /* 失败后不能等下一次「有新答案」才重试：用户可能刚做完最后一题就停手，
     那次失败会永远悬着。指数退避一直重试，联网/登录恢复后自动补上。 */
  function scheduleCloudRetry() {
    if (cloudRetryTimer || !user || !auth()) return;
    cloudRetryDelay = cloudRetryDelay ? Math.min(cloudRetryDelay * 2, 60000) : 2000;
    cloudRetryTimer = setTimeout(async function () {
      cloudRetryTimer = null;
      if (!user || !auth()) return;
      var ok = await silentPush();
      if (ok) {
        cloudRetryDelay = 0;
        setStatus('云端已恢复同步', 'ok');
        syncTitle(false);
        return;
      }
      scheduleCloudRetry();
    }, cloudRetryDelay);
  }
  function schedulePush() {
    if (!user || !auth()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(async function () {
      pushTimer = null;
      if (!user || localHash() === prof.lastSynced) return;
      var ok = await silentPush();
      setStatus(ok ? '进度已自动保存' : '暂时无法保存进度，正在自动重试', ok ? 'ok' : 'warn');
      if (ok) {
        cloudRetryDelay = 0;
        syncTitle(false);
      } else {
        cloudFailWarn();
        scheduleCloudRetry();
      }
    }, 300);
  }
  /* 立刻推一次：切后台/关页面时不再等 300ms 的防抖，减少刚做完就关页面的丢失。 */
  function flushPush() {
    if (!user || !auth()) return;
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (localHash() === prof.lastSynced) return;
    silentPush();
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushPush);
    window.addEventListener('online', function () {
      cloudRetryDelay = 0;
      if (cloudRetryTimer) { clearTimeout(cloudRetryTimer); cloudRetryTimer = null; }
      schedulePush();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushPush();
      else if (cloudRetryTimer) scheduleCloudRetry();
    });
  }
  function onLocalWrite(k) {
    /* 自动设备云档案已经接管未登录场景，不再弹「还没云端账号」的蓝条。 */
    if (!user || !auth()) return;
    if (typeof k !== 'string' || k.indexOf(SNAP_PREFIX) !== 0 || NO_SYNC[k]) return;
    schedulePush();
  }
  // 云同步通知总线：各写入点在 localStorage.setItem 后显式调用 window.TDSync.notify(key)。
  // 替代旧方案（改写 Storage.prototype 全局劫持所有本地写入）——不再有全局 API 劫持。
  function exposeNotify() {
    try { window.TDSync = { notify: onLocalWrite }; } catch (e) { console.warn('注册同步通知未生效', e); }
  }

  /* 登录成功后：自动决定"切到该账号档案 / 归档本机进度 / 拉取别的设备进度"，
     全部后台完成，不弹确认、不让用户做选择。 */
  async function afterSignIn() {
    var A = auth();
    if (!user || !A) return;
    var uid = user.uid;
    /* 登录后的档案合并会连着好几个 await；这期间用户完全可能点退出、
       或点另一个账号的邮件链接。旧实现不复查 user，退出了还继续用旧 uid
       写 owner、清游客标记、推云端，最后把「已退出」的界面又改回已登录，
       或者把新账号的游客标记清掉。每个 await 后都必须确认人还是同一个。 */
    function stillIn() { return !!(user && user.uid === uid); }
    loadProf();
    var archive = null;
    try { archive = await A.getArchive(); }
    catch (e) {
      /* 续期被服务端拒绝时 token() 会 emit(null)，onState 已经把界面退回
         登录页；这里再把“读取档案失败”盖上去，用户会以为登录成功但档案坏了。 */
      if (!user) return;
      setStatus('暂时无法读取你的学习档案，这台设备上的进度不受影响', 'warn');
      renderBody();
      return;
    }

    /* 昵称：档案 > Auth displayName > 默认「同学」；首次自动建档，永不显示邮箱。 */
    var cloudNick = archive && archive.nickname ? archive.nickname : '';
    nickname = cloudNick || (user && user.displayName) || '';
    if (!nickname) nickname = defaultNick();
    try { user._nick = nickname; } catch (e) { console.warn('写入昵称未生效', e); }
    if (cloudNick !== nickname) {
      try { await A.updateNickname(nickname); } catch (e) { /* 下次登录会重试 */ }
      if (!stillIn()) return;
    }
    try { if (user && !user.displayName) user.displayName = nickname; } catch (e) { console.warn('写入昵称未生效', e); }

    var cloudPayload = archive && archive.payload ? canon(archive.payload) : null;
    var cloudHash = cloudPayload && Object.keys(cloudPayload).length ? hashOf(cloudPayload) : '';
    var lh = localHash();

    /* 登出后以游客身份做的题：与「最后一次确认写进云端」的本机基线比差，
       得到这段无主的增量。登录任何账号都先把它并进去——以前切号分支直接整份
       换成该账号的档案，游客记录就这么被"刷新"掉了。 */
    var baseRec = loadBase();
    /* 只有「登出过、之后一直以游客身份」才存在无主增量。旧实现无条件拿
       基线做差：B 还登录着就去点 A 的邮件链接时，B 刚做没同步的题会被当成
       游客增量并进 A 的云端档案——等于把 B 的答案串给 A。 */
    var guestMode = false;
    try { guestMode = localStorage.getItem(GUEST_KEY) === (prof.owner || '') && !!prof.owner; } catch (eG) { }
    if (!prof.owner) guestMode = true;
    var guestAdd = (guestMode && baseRec) ? guestDelta(baseRec.payload, snapshot() || {}) : null;

    /* 回到旧账号时，先恢复"登出后以游客身份做题"留下的增量，保证零丢失。 */
    var draft = loadDraft(uid);
    if (draft && draft.uid === uid && isPlainPayload(draft.payload) && Object.keys(draft.payload).length) {
      /* 草稿也要过 applyPayload 的整份校验。旧实现不看返回值：载荷里只要
         有一个非字符串快照值，applyPayload 会拒绝（本机不动），这里却照样
         clearDraft(draft.uid) 并 silentPush——把用户登出后以游客身份做的唯一一份
         增量直接删掉。失败时保留草稿，不覆盖本机，也不再自动推云端。 */
      if (!applyDraft(draft)) {
        setStatus('本地暂存档案形状异常，已保留未合并，本机进度不受影响', 'warn');
        renderBody();
        return;
      }
      /* 草稿已经合并到本机，但写回云端失败时不能把 lastSynced 记成本地哈希：
         否则下次登录会以为云端已同步，草稿增量永远不再上传。 */
      var draftPushed = await silentPush();
      if (!stillIn()) return;
      prof.owner = uid;
      if (!draftPushed) {
        saveProf();
        setStatus('本地暂存已合并到本机，但暂时无法写回云端，联网后会自动重试', 'warn');
        renderBody();
        reloadSoon('正在打开你的学习档案…');
        return;
      }
      saveProf();
      clearGuestMark();
      renderBody();
      reloadSoon('正在打开你的学习档案…');
      return;
    }

    if (prof.owner === uid) {
      /* 同一账号：以变化为准，全自动，不提示、不让用户做选择。 */
      if (lh !== prof.lastSynced) {
        /* 本机动过、云端也可能被别的设备动过：先按 ts 合并再推。
           旧实现直接 silentPush 整份本机，另一台设备刚做的题会被这台机器盖掉。 */
        var cloudChangedToo = !!(cloudPayload && Object.keys(cloudPayload).length && cloudHash && cloudHash !== prof.lastSynced);
        if (cloudChangedToo) {
          var bothMerged = mergeLocalWithCloud(cloudPayload);
          if (guestAdd) bothMerged = mergeIntoPayload(bothMerged, guestAdd);
          if (hashOf(bothMerged) !== lh) {
            if (!applyArchive(bothMerged)) {
              setStatus('云端档案内容异常，已保留本机进度，未覆盖', 'warn');
              renderBody();
              return;
            }
          }
        }
        var ok = await silentPush();
        clearGuestMark();
        setStatus(ok ? '进度已自动保存' : '暂时无法保存进度，联网后会自动重试', ok ? 'ok' : 'warn');
      } else if (cloudHash && cloudHash !== prof.lastSynced) {
        /* 云端档案被 applyPayload 拒绝时（值形状坏/本机存储不可写），旧实现
           照样更新 lastSynced 并提示“已打开你在其他设备上的进度”——其实本机
           一个字节都没变，还把云端哈希记成本地已同步，后续不再重试。 */
        if (!applyArchive(cloudPayload)) {
          setStatus('云端档案内容异常，已保留本机进度，未覆盖', 'warn');
          renderBody();
          return;
        }
        prof.lastSynced = localHash(); saveProf();
        renderBody();
        reloadSoon('已打开你在其他设备上的进度');
        return;
      } else {
        prof.lastSynced = lh; saveProf();
        setStatus('进度已自动保存', 'ok');
      }
    } else {
      /* 切换到另一个账号 / 首次登录：绝不把 A 的进度串给 B。 */
      if (prof.owner && prof.owner !== 'guest' && lh !== prof.lastSynced) {
        /* 从 A 切到 B 之前必须先把 A 未同步的增量暂存下来。saveDraft 写失败
           （Safari 无痕/配额满/只读存储）时如果继续，下面 applyArchive 清掉
           A 的本机副本，A 的增量就永久没了。失败就取消这次切换。 */
        /* 暂存给旧账号的草稿只能是"旧账号自己的"那份：登出后以游客身份做的题
           已经由 guestAdd 送去新账号，如果整份本地快照都塞进草稿，等用户以后
           回到旧账号时这些游客答案会被再并一次，凭空多出一批没做过的作答。
           基线属于旧账号时就用基线（= 最后一次确认写进云端的那份）。 */
        /* 游客改过：草稿只存旧账号自己的基线，游客那部分由 guestAdd 带走，
           回到旧账号时才不会把游客答案重复并一次。
           账号还登录着直接切号：草稿必须是当前快照，否则刚做没同步的题
           既不在云端也没进草稿，切过去就丢了。 */
        var draftSrc = (guestMode && baseRec && baseRec.owner && baseRec.owner === prof.owner)
          ? baseRec.payload : snapshot();
        if (!saveDraft(prof.owner, draftSrc)) {
          try { await A.signOut(); } catch (e) { /* 本地会话清不掉就只保留本机 */ }
          user = null; nickname = '';
          setStatus('本机存储不可写，无法暂存当前账号进度，已取消切换；本机进度未受影响', 'warn');
          renderBody();
          return;
        }
      }
      var fresh = !prof.owner || prof.owner === 'guest';
      /* 只有「本机基线也是无主/游客」时，才把整份本机进度带进新账号。
         上一账号退出后 prof.owner 会变成 guest，但 baseRec 仍记着 A；这时若
         仍然 mergeLocalWithCloud / silentPush 整份本机，就会把 A 的作答并进
         B 的档案。游客期间的新增由 guestAdd 单独带走，不需要也不允许整份并。 */
      var carryLocal = fresh && (!baseRec || !baseRec.owner || baseRec.owner === 'guest');
      if (cloudPayload && Object.keys(cloudPayload).length) {
        // 该账号已有档案 → 切过去。首次登录且本机有"无主"进度时先并入，避免丢题。
        var target = (carryLocal && Object.keys(snapshot() || {}).length)
          ? mergeLocalWithCloud(cloudPayload) : cloudPayload;
        if (guestAdd) target = mergeIntoPayload(target, guestAdd);
        // canon()/mergeLocalWithCloud() 每次返回新对象，引用比较永远为真；
        // 改为内容指纹比对，只有真的发生了合并（内容有差异）才回传，避免无谓覆盖。
        var merged = hashOf(target) !== cloudHash;
        /* 应用失败时绝不能继续：下面会把 owner 改成新账号，还会把本机快照
           silentPush 上去——等于用 A 的进度覆盖 B 的云端档案。失败就退出
           这次登录，保留本机进度，不跨账号写入。 */
        if (!applyArchive(target)) {
          try { await A.signOut(); } catch (e) { /* 本地会话已清不掉就只保留本机 */ }
          user = null; nickname = '';
          setStatus('云端档案内容异常，已退出该账号；本机进度未受影响', 'warn');
          renderBody();
          return;
        }
        prof.owner = uid; saveProf();
        /* 归属认领：本机「无主/游客」的作答改记为这个账号。换账号时对方带 uid
           的记录不动，错题本据此只收本人的（见 owner-tag.js）。 */
        try { if (window.TD_OWNER && TD_OWNER.adopt) TD_OWNER.adopt(uid); } catch (e) { }
        if (merged) {
          /* 并集写回云端失败时，lastSynced 只能停在云端旧哈希；否则本地会
             被误认为已经同步，另一台设备永远收不到这次并集。 */
          var mergedPushed = await silentPush();
          if (!stillIn()) return;
          if (!mergedPushed) {
            prof.lastSynced = cloudHash || '';
            saveProf();
            setStatus('云端档案已合并到本机，但暂时无法写回云端，联网后会自动重试', 'warn');
            renderBody();
            reloadSoon('正在打开你的学习档案…');
            return;
          }
        } else {
          prof.lastSynced = localHash(); saveProf();
          /* 云端本来就是最新的、不需要回传时也要把基线落到这个账号上：
             否则基线还停在旧账号，下次登出时会把新账号的整份内容当成游客增量。 */
          saveBase(snapshot(), uid);
        }
        clearGuestMark();
        renderBody();
        reloadSoon('正在打开你的学习档案…');
        return;
      } else if (fresh && carryLocal) {
        // 首次在这台设备使用该账号 → 把已有「无主/游客」记录归到它名下
        var ok2 = await silentPush();
        if (!stillIn()) return;
        prof.owner = uid; saveProf();
        /* 归属认领：本机「无主/游客」的作答改记为这个账号。换账号时对方带 uid
           的记录不动，错题本据此只收本人的（见 owner-tag.js）。 */
        try { if (window.TD_OWNER && TD_OWNER.adopt) TD_OWNER.adopt(uid); } catch (e) { }
        /* 推送失败时也钉住基线：本机这份内容从此算这个账号的，不能再当游客增量。 */
        if (!ok2) saveBase(snapshot(), uid);
        clearGuestMark();
        setStatus(ok2 ? '已为你建立专属学习档案' : '暂时无法保存进度，联网后会自动重试', ok2 ? 'ok' : 'warn');
      } else {
        // 新账号、本机副本属于别的账号 → 干净起点，不串档；
        // 唯一例外：登出后当游客做的那部分要跟着这次登录走，不能被清掉。
        /* applyPayload 在本地存储不可写/只读时会返回 false；旧实现不看
           返回值，照样把 owner 改成新账号并 silentPush，等于用 A 的本机进度
           覆盖 B 的空档案。失败就退出这次登录，本机进度原样保留。 */
        /* 切号是故意的清空：repair:false 不把上一个账号的答案补回来，并清掉
           本机答案日志，避免 A 的作答以后被当成 B 的。 */
        try { if (window.TD_APP && TD_APP.clearJournal) TD_APP.clearJournal(); } catch (eClear) { }
        /* 上一账号的存档槽与云端上一版备份同样属于它，留着会让新账号的「找回」
           把别人的答案补进来。 */
        try { localStorage.removeItem('tdsat_cloud_backup_v1'); localStorage.removeItem('tdsat_progress_save_v1'); localStorage.removeItem('tdsat_ans_shadow_v1'); } catch (eBak) { }
        if (!applyArchive(guestAdd || {}, { repair: false })) {
          try { await A.signOut(); } catch (e) { /* 本地会话已清不掉就只保留本机 */ }
          user = null; nickname = '';
          setStatus('本机存储不可写，已退出该账号；本机进度未受影响', 'warn');
          renderBody();
          return;
        }
        prof.owner = uid; prof.lastSynced = localHash(); saveProf();
        clearGuestMark();
        /* 归属认领：本机「无主/游客」的作答改记为这个账号。换账号时对方带 uid
           的记录不动，错题本据此只收本人的（见 owner-tag.js）。 */
        try { if (window.TD_OWNER && TD_OWNER.adopt) TD_OWNER.adopt(uid); } catch (e) { }
        var ok3 = await silentPush();
        if (!stillIn()) return;
        if (!ok3) saveBase(snapshot(), uid);
        renderBody();
        reloadSoon('正在打开你的学习档案…');
        return;
      }
    }
    renderBody();
  }

  /* ---------- 登录动作（邮件链接） ---------- */
  function otpCoolLeft() {
    return otpCooldowns[loginMode === 'code' ? 'code' : loginMode === 'reset' ? 'reset' : 'link'] || 0;
  }
  function sendBtnLabel() {
    var n = otpCooldowns.link;
    if (n > 0) return trTpl('重新发送 ({seconds}s)', { seconds: n });
    return trText(otpSent ? '重新发送' : '发送登录邮件');
  }

  function startOtpCooldown(mode) {
    var m = mode || (loginMode === 'code' ? 'code' : loginMode === 'reset' ? 'reset' : 'link');
    otpCooldowns[m] = 60;
    if (otpCountdownTimer) { clearInterval(otpCountdownTimer); otpCountdownTimer = null; }
    otpCountdownTimer = setInterval(function () {
      var any = false;
      ['link', 'reset', 'code'].forEach(function (k) {
        if (otpCooldowns[k] > 0) otpCooldowns[k] -= 1;
        if (otpCooldowns[k] > 0) any = true;
      });
      if (!any) { clearInterval(otpCountdownTimer); otpCountdownTimer = null; }
      if (ui && ui.otpSendBtn) {
        ui.otpSendBtn.disabled = busy || otpCoolLeft() > 0;
        ui.otpSendBtn.textContent = (loginMode === 'code' ? codeBtnLabel()
          : loginMode === 'reset' ? resetBtnLabel() : sendBtnLabel());
      }
    }, 1000);
  }

  function syncOtpSendBtn() {
    if (!ui || !ui.otpSendBtn) return;
    ui.otpSendBtn.disabled = busy || otpCoolLeft() > 0;
    /* 三种模式共用这一个按钮；以前一律写 sendBtnLabel()，验证码模式发完
       码按钮会变成「发送登录邮件」，用户以为跳错页面。 */
    ui.otpSendBtn.textContent = loginMode === 'code' ? codeBtnLabel()
      : loginMode === 'reset' ? resetBtnLabel() : sendBtnLabel();
  }
  function confirmBtnLabel() {
    return confirmCooldown > 0
      ? trTpl('重新发送 ({seconds}s)', { seconds: confirmCooldown })
      : '没收到确认邮件？重新发送';
  }
  function syncConfirmBtn() {
    if (!ui || !ui.resendConfirmBtn) return;
    ui.resendConfirmBtn.disabled = busy || confirmCooldown > 0;
    ui.resendConfirmBtn.textContent = confirmBtnLabel();
  }
  function startConfirmCooldown() {
    confirmCooldown = 60;
    if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
    confirmTimer = setInterval(function () {
      confirmCooldown -= 1;
      if (confirmCooldown < 0) confirmCooldown = 0;
      if (confirmCooldown <= 0) { clearInterval(confirmTimer); confirmTimer = null; }
      syncConfirmBtn();
    }, 1000);
  }

  function readEmail() { return ui && ui.email ? ui.email.value.trim() : ''; }
  function readPw() { return ui && ui.pw ? ui.pw.value : ''; }
  /* 注册只收邮箱：先自己看一眼格式，别把明显缺 @ 的串发给服务端再等一圈
     “邮箱格式不正确”。宽严和 supa-cloud 的 validEmail 保持一致，最大 254。 */
  function looksLikeEmail(v) {
    var s = String(v || '').trim();
    return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  }
  /* 和 supa-cloud 的 pwProblem 同一个口径：Supabase/bcrypt 限 72 字节。 */
  function pwBytes(v) {
    var s = String(v || '');
    try { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length; }
    catch (e) { /* 极老浏览器兜底 */ }
    try { return encodeURIComponent(s).replace(/%[A-F0-9]{2}/g, 'x').length; } catch (e) { return s.length; }
  }

  async function doSetPassword(pw, pw2) {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    if (!pw || pw.length < 8) { setError('密码至少 8 位。'); if (ui && ui.pw) ui.pw.focus(); return; }
    if (pwBytes(pw) > 72) { setError('密码太长了，请删短一点再试（中文和表情占的空间更多）。'); if (ui && ui.pw) ui.pw.focus(); return; }
    if (pw2 !== undefined && pw !== pw2) { setError('两次输入的新密码不一致，请重新确认。'); if (ui && ui.pw2) ui.pw2.focus(); return; }
    if (!SB || !SB.setPassword) { setError('登录模块未加载，请刷新页面重试。'); return; }
    var ok = false;
    try {
      setBusy(true); setError('');
      await SB.setPassword(pw);
      if (SB.clearRecovery) SB.clearRecovery();
      ok = true;
    } catch (e) { setError(friendlyError(e)); }
    finally { setBusy(false); renderBody(); }
    if (ok) {
      if (SB && SB.revokeOthersFailed && SB.revokeOthersFailed()) {
        setStatus('密码已保存，但其他设备上的旧登录没能全部失效；请在那几台设备上退出后重新登录。', 'warn');
      } else setStatus('密码已保存，下次可以用这个账号登录。', 'ok');
    }
  }

  function loginSuccess(msg) {
    if (SB && SB.sessionWriteFailed && SB.sessionWriteFailed()) {
      setStatus('登录成功，但浏览器存储不可写；刷新后需要重新登录。', 'warn');
    } else setStatus(msg, 'ok');
  }
  async function doSignInPwd() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    var email = readEmail(), pw = readPw();
    /* 恢复码是「邮箱 / 密码」一整串，用户十有八九会直接粘进邮箱框。
       这里自动拆成两行再登录，省掉「先删一半、再粘另一半」的折腾。 */
    if (!pw && /@/.test(email) && email.indexOf(' / ') > 0) {
      var parts = email.split(' / ');
      var pe = (parts[0] || '').trim(), pp = (parts[1] || '').trim();
      if (pe && pp.length >= 8) {
        email = pe; pw = pp;
        try {
          if (ui && ui.email) ui.email.value = pe;
          if (ui && ui.pw) ui.pw.value = pp;
        } catch (e) { }
      }
    }
    if (!email) { setError('请先填写邮箱或手机号。'); if (ui && ui.email) ui.email.focus(); return; }
    if (!pw) { setError('请输入密码。'); if (ui && ui.pw) ui.pw.focus(); return; }
    if (!SB || !SB.available()) { setError('登录模块未加载，请刷新页面重试。'); return; }
    var failed = false;
    try {
      setBusy(true); setError(''); needConfirm = false;
      pwdEmail = email;
      await SB.signInPassword(email, pw);
      notifyAuthChanged('signin');
      /* 登录成功说明人已经进来了；「去邮箱确认」的牌子留着只会误导。 */
      if (mailWait) mailWaitClear();
      loginSuccess('登录成功，正在读取你的学习档案…');
    } catch (e) {
      failed = true;
      setError(friendlyError(e, email));
      if (e && (e.code === 'auth/email-not-confirmed' || e.code === 'auth/email-confirm-required')) needConfirm = true;
    }
    finally {
      setBusy(false); renderBody();
      /* renderBody 重建表单后焦点会掉回 body：密码错时把光标送回密码框，
         邮箱未确认时直接落到「重发确认信」按钮，键盘用户不用从头 Tab。 */
      if (failed) setTimeout(function () {
        if (needConfirm && ui && ui.resendConfirmBtn) ui.resendConfirmBtn.focus();
        else if (needConfirm && ui && ui.email) ui.email.focus();
        else if (ui && ui.pw) { ui.pw.focus(); try { ui.pw.select(); } catch (e) { /* 选中失败不影响输入 */ } }
      }, 0);
    }
  }

  async function doResendConfirm() {
    if (busy) return;
    var email = readEmail();
    var rateLimited = false;
    var sent = false;
    if (!email) { setError('请先填写邮箱。'); if (ui && ui.email) ui.email.focus(); return; }
    if (!looksLikeEmail(email)) {
      setError('邮箱格式不正确，请检查后再重发。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (!SB || !SB.resendConfirmation) { setError('登录模块未加载，请刷新页面重试。'); return; }
    try {
      setBusy(true); setError('');
      await SB.resendConfirmation(email);
      startConfirmCooldown();
      sent = true;
      renderBody();
      setStatus(trTpl('确认邮件已重新发送到 {email}；几分钟内没收到就翻一下垃圾箱。', { email: email }), 'ok');
    } catch (e) {
      setError(friendlyError(e, email));
      rateLimited = e && e.code === 'auth/too-many-requests';
    }
    finally {
      setBusy(false); syncConfirmBtn();
      /* 重绘后按钮被换成冷却态，焦点会掉到 body；送回邮箱框，键盘用户知道邮件发给了谁。 */
      if (sent) setTimeout(function () { if (ui && ui.email) ui.email.focus(); }, 0);
    }
    /* 服务端已经按频率挡住了：本地也立刻进冷却，不然用户会以为按钮没反应
       继续连点，只会继续撞 429。 */
    if (rateLimited) startConfirmCooldown();
  }
  async function doSignUpPwd() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    /* 注册必须是真人按的：控制台里 .click() 或脚本派发的事件拿不到可信标记。 */
    if (loginMode === 'signup' && !(signupGuard && signupGuard.trusted)) {
      setError(trText('这次点击不是真人操作，注册已拦截。'));
      return;
    }
    var email = readEmail(), pw = readPw();
    var pw2 = ui && ui.pw2 ? ui.pw2.value : '';
    /* 报错要落到具体那一格：手机上只弹一句红字，键盘还停在上一个框，
       用户得自己找是哪一栏错了。 */
    if (!email) {
      setError(loginMode === 'signup' ? '请先填写邮箱。' : '请先填写邮箱或手机号。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (loginMode === 'signup' && !looksLikeEmail(email)) {
      /* 2026-12-02 修：注册框里直接填手机号，旧逻辑回「邮箱格式不正确」，
         用户会以为号码输错了、反复改数字。明确告诉他通道没开通。 */
      setError(isPhoneAccount(email)
        ? friendlyError({ code: 'auth/phone-signup-closed' })
        : '邮箱格式不正确，请检查后再试。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (pw.length < 8) { setError('密码至少 8 位。'); if (ui && ui.pw) ui.pw.focus(); return; }
    if (pwBytes(pw) > 72) { setError('密码太长了，请删短一点再试（中文和表情占的空间更多）。'); if (ui && ui.pw) ui.pw.focus(); return; }
    if (ui && ui.pw2 && pw !== pw2) {
      setError('两次输入的密码不一致，请重新确认。');
      ui.pw2.focus();
      return;
    }
    if (loginMode === 'signup') {
      /* 人机验证 → 提交冷却 → 一次性邮箱域名，三关都在发请求之前。 */
      if (automationTrap()) {
        setError(trText('检测到自动化脚本环境，注册已拦截。请用普通浏览器手动打开本站。'));
        return;
      }
      var chk = checkChallenge();
      if (!chk.ok) {
        setError(chk.msg);
        if (chk.refresh) refreshChallenge();
        if (signupGuard && signupGuard.input) signupGuard.input.focus();
        return;
      }
      if (signupGuard && signupGuard.supported && !humanProof()) {
        setError(trText('还差一步：按下面的按钮，用本机指纹 / 面容 / 设备密码确认是本人。'));
        if (signupGuard.humanBtn) signupGuard.humanBtn.focus();
        return;
      }
      var waitPost = guardPostLeft();
      if (waitPost > 0) {
        setError(trTpl('刚提交过一次注册请求，请等 {n} 秒再试。', { n: Math.ceil(waitPost / 1000) }));
        return;
      }
      if (disposableMail(email)) {
        setError(trText('临时邮箱（一次性地址）不能注册，请用常用邮箱。'));
        if (ui && ui.email) ui.email.focus();
        return;
      }
      guardMarkPost();
    }
    if (!SB || !SB.available()) { setError('登录模块未加载，请刷新页面重试。'); return; }
    try {
      setBusy(true); setError('');
      pwdEmail = email;
      var hp = humanProof();
      await SB.signUpPassword(email, pw, null, hp ? { human_proof: hp.id } : null);
      /* 号建好了，但「建号」不等于「真人」。下一步是把这一层交回收件箱：
         先发一封登录链接到刚填的邮箱，发得出去才撤掉本地会话——撤早了、
         信又没发出去，人就卡在门外进不去自己的账号。 */
      var mailed = false;
      try {
        if (SB.sendMailLink) { await SB.sendMailLink(email); mailed = true; }
      } catch (e) { mailed = false; }
      if (mailed) {
        try { await SB.signOut(); } catch (e) { /* 撤不掉也继续，链接点回来照样有会话 */ }
        try { notifyAuthChanged('signout'); } catch (e) { }
        mailWaitStart(email);
        pwdEmail = email;
        loginMode = 'signup';
        setBusy(false);
        setError('');
        renderBody();
        setStatus(trText('验证邮件已发出，去邮箱点一下链接就完成注册。'), 'ok');
        return;
      }
      /* 发信被限流/断网：不能因此把人挡在门外，先按原样登录。
         Supabase 自带发信是按小时给全站算配额的，注册高峰发不出去是常态，
         所以只说明事实，不把责任推给用户，也不许愿一个并不存在的按钮。 */
      loginSuccess('账号已建立，正在读取你的学习档案…');
      setStatus(trText('注册成功。验证邮件这会儿没能发出去（本站发信额度用完了），不影响使用。'), 'warn');
    } catch (e) {
      /* 注册请求断网/超时是最尴尬的状态：服务端可能已经建好号，但响应没回来。
         这时如果只报“网络异常”，用户再点一次会撞号、被切去登录，等于白填。
         先用同一组邮箱密码试一次登录：号真建好了就直接进；没建好再报原错误。 */
      /* raw() 把所有断网/超时/连接被重置都归一成 status=0；浏览器里的
         TypeError 文案是英文 “Failed to fetch”，不能靠中文关键词认。 */
      var netFail = e && e.status === 0;
      if (netFail && SB && SB.signInPassword) {
        try {
          await SB.signInPassword(email, pw);
          loginSuccess('账号已建立，正在读取你的学习档案…');
          return;
        } catch (e2) {
          /* 04-006：注册响应丢了，但账号很可能已建好、只差邮件确认。
             二次登录撞确认限制时必须明确切到“去点确认信”，不能仍显示网络错误。 */
          if (e2 && (e2.code === 'auth/email-not-confirmed' || e2.code === 'auth/email-confirm-required')) {
            pwdEmail = email; loginMode = 'password'; needConfirm = true;
            try { startConfirmCooldown(); } catch (e3) { }
            setError('账号可能已经建立，但还需要邮箱确认。请查收确认邮件，点完链接再回来登录；不要重复注册。');
            setTimeout(function () { if (ui && ui.resendConfirmBtn) ui.resendConfirmBtn.focus(); else if (ui && ui.email) ui.email.focus(); }, 0);
            return;
          }
          /* 二次登录仍失败：保留网络错误，同时给用户“可能已建号”的判断依据。 */
          setError(trTpl('{msg} 如果稍后能用同一组邮箱密码登录，说明账号已经建立，不要重复注册。', { msg: friendlyError(e, email) }));
          return;
        }
      }
      setError(friendlyError(e, email));
      /* 账号已经建好、只差邮件确认：把面板切回登录，确认完直接点登录；
         留在注册页会让人以为没注册成功又点一次。 */
      if (e && (e.code === 'auth/email-confirm-required' ||
                e.code === 'auth/email-already-in-use')) {
        /* 提示里写「直接点登录」，注册页却没有登录按钮；把面板切回登录，
           用户输密码就能进，不必再找返回键。 */
        pwdEmail = email; loginMode = 'password';
        needConfirm = (e.code === 'auth/email-confirm-required');
        /* 注册请求本身已经发了一封确认信，刚跳回登录页不该再让人立刻重发一封；
           先按 60 秒冷却显示，收不到再点。 */
        if (e.code === 'auth/email-confirm-required') startConfirmCooldown();
        /* renderBody 会整块重建表单，原按钮被移走，焦点掉回 body。
           切回登录页后把焦点送回邮箱框，键盘用户不用从头 Tab。 */
        setTimeout(function () { if (ui && ui.email) ui.email.focus(); }, 0);
      }
    }
    finally { setBusy(false); renderBody(); }
  }

  async function doSendLink() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    var email = ui && ui.email ? ui.email.value.trim() : '';
    if (!email) { setError('请先填写邮箱。'); if (ui && ui.email) ui.email.focus(); return; }
    if (!looksLikeEmail(email)) {
      setError(isPhoneAccount(email)
        ? '手机号请用密码登录，登录邮件只发到邮箱。'
        : '邮箱格式不正确，请检查后再发送登录邮件。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (!SB || !SB.available()) { setError('登录模块未加载，请刷新页面重试。'); return; }
    var sent = false, rateLimited = false;
    try {
      setBusy(true); setError('');
      otpEmail = email;
      await (SB.sendMagicLink || SB.sendOtp)(email);
      otpSent = true;
      sent = true;
      startOtpCooldown(loginMode);
      renderBody(); // 重绘会把状态栏重置成「未登录」，所以提示必须写在它之后
      setStatus(trTpl('已发送到 {email}，点邮件里的登录按钮即可完成登录。链接只能用一次，请尽快点击（也可以在垃圾箱里找一下）。', { email: email }), 'ok');
    } catch (e) {
      setError(friendlyError(e));
      rateLimited = e && e.code === 'auth/too-many-requests';
    }
    finally {
      setBusy(false); syncOtpSendBtn();
      if (sent) setTimeout(function () { if (ui && ui.email) ui.email.focus(); }, 0);
      if (rateLimited) startOtpCooldown(loginMode);
    }
  }

  /* ---------- 登录动作（重置密码） ---------- */
  async function doSendReset() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    var email = ui && ui.email ? ui.email.value.trim() : '';
    if (!email) { setError('请先填写注册时用的邮箱。'); if (ui && ui.email) ui.email.focus(); return; }
    if (!looksLikeEmail(email)) {
      setError(isPhoneAccount(email)
        ? '重置链接只发到邮箱。手机号账号没有短信重置；如果还处于登录状态，请在设置里改密码。'
        : '邮箱格式不正确，请检查后再发送重置链接。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (!SB || !SB.sendRecovery) { setError('登录模块未加载，请刷新页面重试。'); return; }
    var ok = false, limited = false;
    try {
      setBusy(true); setError('');
      pwdEmail = email;
      await SB.sendRecovery(email);
      startOtpCooldown(loginMode);   // 60 秒内不许连点，否则会被服务端按频率挡回来
      ok = true;
    } catch (e) {
      setError(friendlyError(e));
      limited = e && e.code === 'auth/too-many-requests';
    }
    finally { setBusy(false); renderBody(); }
    if (limited) startOtpCooldown(loginMode);
    if (ok) {
      setStatus(trTpl('重置链接已发到 {email}，点邮件里的按钮就回到这里设新密码（垃圾箱也翻一下）。', { email: email }), 'ok');
      setTimeout(function () { if (ui && ui.email) ui.email.focus(); }, 0);
    }
  }

  /* ---------- 登录动作（邮箱验证码） ---------- */
  function readCode() {
    return ui && ui.code ? String(ui.code.value || '').replace(/[^\d]/g, '').slice(0, 6) : '';
  }

  function resetBtnLabel() {
    var n = otpCooldowns.reset;
    if (n > 0) return trTpl('重新发送 ({seconds}s)', { seconds: n });
    return trText('发送重置链接');
  }

  function codeBtnLabel() {
    var n = otpCooldowns.code;
    if (n > 0) return trTpl('重新获取 ({seconds}s)', { seconds: n });
    return trText(codeSent ? '重新获取' : '获取验证码');
  }

  function syncCodeBtn() {
    if (!ui || !ui.otpSendBtn) return;
    ui.otpSendBtn.disabled = busy || otpCoolLeft() > 0;
    ui.otpSendBtn.textContent = codeBtnLabel();
  }

  async function doSendCode() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    var email = readEmail();
    if (!email) { setError('请先填写邮箱。'); if (ui && ui.email) ui.email.focus(); return; }
    if (!looksLikeEmail(email)) {
      setError(isPhoneAccount(email)
        ? '手机号请用密码登录，验证码只发到邮箱。'
        : '邮箱格式不正确，请检查后再获取验证码。');
      if (ui && ui.email) ui.email.focus();
      return;
    }
    if (!SB || !SB.codeReady || !SB.codeReady()) { setError('验证码通道尚未启用，请用密码或邮件链接登录。'); return; }
    var sent = false, rateLimited = false;
    try {
      setBusy(true); setError('');
      /* 发码是「函数 → 中继 → 对端 MX」三段跳，冷启动时要好几秒。
         先写一句进行中，别让用户盯着一个不动的界面以为没点上。 */
      setStatus('正在发送验证码…', 'plain');
      await SB.sendEmailCode(email);
      /* 发送成功后才记“码发给谁”；失败时保留上一个有效地址，避免把
         一次限流失败误当成已发到新邮箱。 */
      otpEmail = email;
      codeSent = true;
      sent = true;
      startOtpCooldown(loginMode);
      renderBody(); // 重绘会把状态栏重置成「未登录」，所以提示必须写在它之后
      setStatus(trTpl('验证码已发到 {email}，收 6 位数字填到下面；没收到先翻垃圾箱。', { email: email }), 'ok');
    } catch (e) {
      setError(friendlyError(e));
      /* 2026-12-02 修：发码失败后状态栏一直停在「正在发送验证码…」，红字下面
         还写着“正在发送”，用户以为再等等就好。失败要立刻改口。 */
      setStatus(codeSent ? '验证码没发出去，刚才那条还有效的话可以继续填' : '验证码没发出去，请改用邮箱链接或密码登录', 'warn');
      rateLimited = e && e.code === 'auth/too-many-requests';
    }
    finally {
      setBusy(false); syncCodeBtn();
      if (sent) setTimeout(function () {
        if (ui && ui.code) ui.code.focus();
        else if (ui && ui.email) ui.email.focus();
      }, 0);
      else if (rateLimited) {
        startOtpCooldown(loginMode);
        setTimeout(function () { if (ui && ui.email) ui.email.focus(); }, 0);
      }
    }
  }

  async function doVerifyCode() {
    if (busy) return;   // 按钮禁用后回车仍能触发，防重复登录/重复发信
    var email = readEmail(), code = readCode();
    if (!email) { setError('请先填写邮箱。'); if (ui && ui.email) ui.email.focus(); return; }
    /* 验证码只对发送时那个邮箱有效。邮箱框是可编辑的，只改邮箱不重发码
       会让 verifyOtp 去校验一个从没收到码的地址，用户只看到“验证码错误”。 */
    if (otpEmail && email !== otpEmail) {
      setError(trTpl('验证码已发到 {email}；要换邮箱请重新获取。', { email: otpEmail }));
      if (ui && ui.email) { ui.email.focus(); try { ui.email.select(); } catch (e) { /* 忽略 */ } }
      return;
    }
    if (code.length !== 6) {
      setError('请输入邮件里的 6 位数字验证码。');
      if (ui && ui.code) ui.code.focus();
      return;
    }
    if (!SB || !SB.verifyOtp) { setError('登录模块未加载，请刷新页面重试。'); return; }
    var failed = false;
    try {
      setBusy(true); setError('');
      await SB.verifyOtp(otpEmail || email, code);
      loginSuccess('登录成功，正在读取你的学习档案…');
    } catch (e) {
      failed = true;
      var codeMsg = e && e.code === 'auth/invalid-code'
        ? '验证码不对或已过期，请重新获取。' : friendlyError(e);
      setError(codeMsg);
    }
    finally {
      setBusy(false); renderBody();
      if (failed) setTimeout(function () {
        if (ui && ui.code) { ui.code.focus(); try { ui.code.select(); } catch (e) { /* 忽略 */ } }
        else if (ui && ui.email) ui.email.focus();
      }, 0);
    }
  }

  async function saveNickname(name) {
    var clean = String(name == null ? '' : name).trim().slice(0, 24);
    if (!clean) { setError('昵称不能为空。'); return; }
    var A = auth();
    if (!user || !A) { setError('请先登录。'); return; }
    try {
      setBusy(true); setError('');
      var saved = await A.updateNickname(clean);
      nickname = saved;
      try { user.displayName = saved; } catch (e) { console.warn('写入昵称未生效', e); }
      setStatus('昵称已保存', 'ok');
      renderBody();
    } catch (e) {
      setError('昵称未能保存：' + friendlyError(e));
    } finally { setBusy(false); }
  }
  function waitMs(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }
  async function doSignOut() {
    setBusy(true);
    /* 退出是本地动作，必须先保证能完成：云端对账/推送再慢也只能等几秒。
       旧实现无限等 silentPush，登录后的首次推送一旦卡住，“退出登录”
       就永远停在“正在退出登录…”，会话也没被清掉。 */
    var logoutDeadline = waitMs(5000);
    /* 退出前要先把本机进度跟云端对账、推上去，再清会话，这几步串起来能到好几秒。
       先写一句「正在退出登录…」，否则用户点完只看到按钮变灰、状态还写着已登录。 */
    setStatus('正在退出登录…', 'plain');
    var cleared = true;
    /* 登出前先跟云端对一次账：本机可能停在旧状态，直接 silentPush 整份本机
       会把另一台设备刚做的题冲掉。先按 ts 合并，再推合并结果。 */
    try {
      var outArchive = await Promise.race([auth().getArchive(), logoutDeadline]);
      var outCloud = outArchive && outArchive.payload ? canon(outArchive.payload) : null;
      if (outCloud && Object.keys(outCloud).length) {
        var outMerged = mergeLocalWithCloud(outCloud);
        if (hashOf(outMerged) !== localHash() && !applyArchive(outMerged)) {
          console.warn('登出前合并云端档案失败，保留本机进度');
        }
      }
    } catch (e) { /* 离线/读不到云端：保持本机，下面照常尝试推送 */ }
    try {
      await Promise.race([silentPush({ fast: true }), waitMs(3000)]);
    } catch (e) { /* 离线/卡住时下次登录会补 */ }
    /* 登出的这一刻，本机内容都算"已归属当前账号"（没推上去的会留在它自己的
       草稿里）。这里固定一次基线：之后游客再做的才叫无主增量，登录别的账号
       时只把这部分带过去，不会把 A 没同步完的答案串给 B。 */
    saveBase(snapshot(), prof.owner);
    /* 从现在起，本机改动如果没有账号，才算"游客增量"。登录着直接切号时
       这个标记不存在，切号分支就不会拿旧账号的未同步答案去污染新账号。 */
    try { localStorage.setItem(GUEST_KEY, prof.owner || ''); } catch (eG) { /* 存不了就按没有游客增量处理 */ }
    try { cleared = await auth().signOut(); } catch (e) { cleared = false; }
    notifyAuthChanged('signout');
    user = null; nickname = '';
    // owner 保持原 uid：本机副本仍属于该账号，登录别的账号时才会切档。
    otpSent = false;
    /* 退出后回到登录页。注册过程中点退出、或注册成功后再退出，loginMode
       还停在 signup，会把「注册新账号」表单又摆出来，像账号没退干净。 */
    loginMode = 'password';
    /* 共享设备上别把上一个人的“等确认/重发冷却”留给下一个人：邮箱可以
       预填，但重发确认信这种会向那个邮箱发信的入口必须收掉。 */
    needConfirm = false;
    confirmCooldown = 0;
    if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
    /* 邮箱是个人标识，不该在共享设备上留给下一个人；重置标记也要复位，
       否则下一个人从重置链接回来会以为面板已经开过。 */
    pwdEmail = '';
    otpEmail = '';
    recoveryOpened = false;
    try { sessionStorage.removeItem('tdsat_recovery_opened'); } catch (e) { /* 存储不可用就算了 */ }
    /* 邮件链接/验证码/重置共用的 60 秒冷却也不能跨账号留着：上一个人刚发过，
       下一个人刚打开登录页就看到按钮被禁用，还会把“重新获取”当成自己点过。 */
    otpCooldowns = { link: 0, reset: 0, code: 0 };
    codeSent = false;
    if (otpCountdownTimer) { clearInterval(otpCountdownTimer); otpCountdownTimer = null; }
    expiredNotice = false;   // 用户自己点的退出，别复用“会话失效”的提示
    setError(''); setBusy(false); renderBody();
    /* 顺序不能反：未登录时 renderBody 会把状态栏重置成「未登录」，退出结果
       和“浏览器拒绝清缓存、刷新可能又登回去”的警告必须写在它之后。
       旧顺序把这条安全警告也一起盖掉了。 */
    if (cleared === false) setStatus('当前页面已退出，但浏览器拒绝清除登录缓存；刷新后可能仍处于登录状态，请先清出空间再退出', 'warn');
    else setStatus('已退出登录 · 进度仍保留在这台设备', 'plain');
  }
  /* 从「重置密码」链接回来的：直接把设置面板打开在账户页，
     否则人点了邮件里的按钮只看到首页，根本不知道去哪儿设新密码。
     只在这个标签页里开一次——没设密码就走开的人，之后每次翻页不该被弹窗拦。 */
  function openAuthNoticeOnce() {
    if (!ui || !SB || !SB.takeAuthNotice) return;
    var notice = SB.takeAuthNotice();
    if (!notice) return;
    /* 失效的是确认信就回登录页并露出「重发确认信」；失效的是重置信就直接
       开重置表单。否则用户会被留在注册页，看着一句“回登录页”却找不到入口。 */
    if (/^邮箱确认链接/.test(notice)) { loginMode = 'password'; needConfirm = true; }
    else if (/^重置密码链接/.test(notice)) { loginMode = 'reset'; }
    /* 和普通打开走同一条路：不然邮件链接失效时只把层显示出来，焦点还留在
       body 上，背景也照样能滚。 */
    openPanel('account');
    setError(notice);
  }

  function openRecoveryOnce() {
    if (recoveryOpened || !ui) return;
    if (!SB || !SB.recoveryPending || !SB.recoveryPending() || !user) return;
    try {
      if (sessionStorage.getItem('tdsat_recovery_opened') === '1') return;
      sessionStorage.setItem('tdsat_recovery_opened', '1');
    } catch (e) { /* 存储不可用就按每次开 */ }
    recoveryOpened = true;
    openPanel('account');
  }

  /* 打开面板的唯一入口：开完必须把焦点送进面板。
     只把 data-open 置 1 时焦点仍留在 body 上，键盘用户按 Tab 会直接跑到
     遮罩后面的页面里（aria-modal 写着 true，实际却能被绕过），读屏也会念错上下文。 */
  var bodyLockPrev = null;
  /* 面板是浮层，背后页面不能跟着手指滚。移动端尤其明显：在注册表单上
     一划，底下的首页/题目跟着走，关掉面板后人已经不在原位。 */
  function lockBodyScroll() {
    if (!document.body) return;
    if (bodyLockPrev === null) bodyLockPrev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  function unlockBodyScroll() {
    if (!document.body || bodyLockPrev === null) return;
    document.body.style.overflow = bodyLockPrev;
    bodyLockPrev = null;
  }
  function openPanel(tab) {
    if (!ui || !ui.layer) return;
    bindLayerHook();
    /* 打开时再取一次通道：脚本晚到、或页面从 bfcache 回来，SB 都可能是旧的 null。 */
    refreshSB();
    /* 如果打开得早（题库还在载入），通道脚本可能根本没跑完；短轮询等到它上线，
       再重画当前账户页，别让“账号模块未加载”一直挂到用户刷新。 */
    sbLoadExpired = false;
    /* 不只看 TDSUPA 在不在：它可能已经被创建，但 cloud-config 还没跑完，
       available() 仍是 false。这种半成品状态也要继续等，不能一打开就判死。 */
    if (!SB || !SB.available || !SB.available()) {
      if (sbRetryTimer) clearInterval(sbRetryTimer);
      var tries = 0;
      sbRetryTimer = setInterval(function () {
        refreshSB();
        tries++;
        if (SB && SB.available && SB.available()) {
          clearInterval(sbRetryTimer); sbRetryTimer = null;
          if (ui && ui.layer && ui.layer.getAttribute('data-open') === '1') {
            try { renderBody(); } catch (e) {}
          }
          return;
        }
        if (tries >= 120) { /* 60 秒还没就绪：明确失败，不再一直“加载中” */
          clearInterval(sbRetryTimer); sbRetryTimer = null;
          sbLoadExpired = true;
          if (ui && ui.layer && ui.layer.getAttribute('data-open') === '1') {
            try { renderBody(); } catch (e) {}
          }
        }
      }, 500);
    }
    if (tab) activeTab = tab;
    /* 单层总线：开设置前先让题号盘/草稿/公式表/意见箱收到广播并自行关闭。 */
    if (window.TD_UI) {
      if (!openPanel._bound) { window.TD_UI.onOther('account', closePanel); openPanel._bound = true; }
      window.TD_UI.announce('account');
    } else {
      window.dispatchEvent(new CustomEvent('td:one-layer', { detail: { id: 'account' } }));
    }
    ui.layer.setAttribute('data-open', '1');
    if (ui.btn) ui.btn.setAttribute('aria-expanded', 'true');
    lockBodyScroll();
    renderBody();
    var panel = ui.root.querySelector('.td-acct-panel');
    var x = panel && panel.querySelector('.td-acct-x');
    try {
      if (x && x.focus) x.focus();
      else if (panel) { panel.setAttribute('tabindex', '-1'); panel.focus(); }
    } catch (e) { console.warn('面板初次聚焦失败', e); }
  }
  /* 面板内的可聚焦元素（当前真实可见、未禁用），用于 Tab 首尾回绕。 */
  function panelFocusables() {
    var panel = ui && ui.root && ui.root.querySelector('.td-acct-panel');
    if (!panel) return [];
    return Array.prototype.filter.call(
      panel.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.disabled && n.getClientRects().length > 0; }
    );
  }

  /* 面板只有一条关闭路径：X、点遮罩、按 Esc 都走这里，
     关掉之后焦点回到入口按钮，键盘用户不会掉到页面开头。 */
  function closePanel() {
    if (!ui || !ui.layer) return;
    if (sbRetryTimer) { clearInterval(sbRetryTimer); sbRetryTimer = null; }
    if (signupGuard && signupGuard.timer) { clearInterval(signupGuard.timer); signupGuard.timer = 0; }
    ui.layer.setAttribute('data-open', '0');
    if (ui.btn) ui.btn.setAttribute('aria-expanded', 'false');
    /* 关掉面板时把上次的报错清掉：否则用户隔天再打开，注册页还挂着
       “密码或邮箱不对”，像是刚才又输错了一次。 */
    setError('');
    unlockBodyScroll();
    if (ui.btn && ui.btn.focus) ui.btn.focus();
  }

  /* 与题号盘/草稿/计算器/意见箱共用一条互斥协议（app-ui.js 的 TD_UI）。
     设置面板曾经是唯一不接这条协议的浮层，可以和它们叠在一起。 */
  var closeSettingsLayer = function () {
    if (ui && ui.layer && ui.layer.getAttribute('data-open') === '1') closePanel();
  };
  var layerHookBound = false;
  function bindLayerHook() {
    /* 这脚本可能比 app-ui.js 先执行（preload/动态注入）：先挂回退事件；
       等 TD_UI 真出现后，第一次打开面板时再补挂正式协议，不能因为 bound 就跳过。
       正式协议在 openPanel 里只注册一次（onOther('account')），这里不再重复注册，
       否则 'settings' 是一个没人广播的孤儿 id。 */
    if (window.TD_UI && TD_UI.onOther) return;
    if (layerHookBound) return;
    layerHookBound = true;
    window.addEventListener('td:one-layer', function (e) {
      var id = e.detail && typeof e.detail === 'object' ? e.detail.id : e.detail;
      if (id !== 'account') closeSettingsLayer();
    });
  }
  bindLayerHook();

  function onState(u) {
    var was = user;
    var afterP = null;
    user = u || null;
    if (user) {
      expiredNotice = false;
      setError('');   // 登录成功后别把上一次的“密码不对”留在档案块上方
      needConfirm = false;
      if (ui) ui.btn.setAttribute('data-on', '1');
      if (!was || was.uid !== user.uid) afterP = afterSignIn();
      else renderBody();
      openRecoveryOnce();
      /* 邮件链接登录不经过 loginSuccess()，隐私模式下会话写不进
         localStorage 时这里必须给一句警告，否则用户刷新一次就莫名退出。 */
      if (SB && SB.sessionWriteFailed && SB.sessionWriteFailed()) {
        var storageWarn = '登录成功，但浏览器存储不可写；刷新后需要重新登录。';
        setStatus(storageWarn, 'warn');
        /* afterSignIn 是异步的，档案读取/合并结束后会再写状态，可能把这句
           警告盖掉；等它落定后再按真实存储状态补一次。 */
        if (afterP && typeof afterP.then === 'function') {
          var reapply = function () {
            /* 档案初始化可能比会话过期慢：这时 user 已经清空，不能再把
               “登录成功”的警告补回登录页。 */
            if (user && SB && SB.sessionWriteFailed && SB.sessionWriteFailed()) setStatus(storageWarn, 'warn');
          };
          afterP.then(reapply, reapply);
        }
      }
    } else {
      nickname = '';
      if (ui) ui.btn.setAttribute('data-on', '0');
      /* 会话过期/在别处退出也回到登录页，别把注册或重置表单留在面板上。 */
      if (was) loginMode = 'password';
      if (was) {
        /* 不只是模式：上一账号的邮箱、等确认/重发冷却、重置面板标记都属于
           个人信息。会话结束时不清，下一个人在同一台设备上会看到上一个人的
           邮箱，甚至能点“重发确认信”往那个地址发信。 */
        needConfirm = false;
        confirmCooldown = 0;
        if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
        pwdEmail = '';
        otpEmail = '';
        recoveryOpened = false;
        try { sessionStorage.removeItem('tdsat_recovery_opened'); } catch (e) { /* 忽略 */ }
        otpCooldowns = { link: 0, reset: 0, code: 0 };
        codeSent = false;
        otpSent = false;
        if (otpCountdownTimer) { clearInterval(otpCountdownTimer); otpCountdownTimer = null; }
        setError('');
      }
      /* 先重绘再写提示：未登录重绘会把状态栏改成「未登录」，会话过期
         的退出提示写在前面会被吞掉，用户以为只是页面自己刷新了一下。 */
      renderBody();
      /* 会话过期 / 在别的标签页被退出 / 下次打开时 refresh_token 已失效：
         界面都已经是「未登录」，之后做的题就是游客进度，必须打游客标记，
         登录下一个账号时才带得走。正常登出已经打过，这里只补缺失的。 */
      var hadGuestMark = false;
      try { hadGuestMark = !!localStorage.getItem(GUEST_KEY); } catch (eM) { }
      try { if (!hadGuestMark && prof.owner) localStorage.setItem(GUEST_KEY, prof.owner); } catch (eE) { }
      /* 正常登出一定会留下游客标记；没有标记却有上一个账号的档案，
         说明这次是「打开页面时 refresh_token 已经失效」，不是用户自己退的。 */
      var expiredOnBoot = !was && !hadGuestMark && !!prof.owner;
      if (was || authAtBoot || expiredOnBoot) {
        /* 这不是用户主动点的退出，别写成「已退出登录」让人以为账号被踢了。 */
        expiredNotice = true;
        setStatus('登录状态已失效（过期或已在别处退出）· 进度仍保留在这台设备', 'warn');
      }
      authAtBoot = false;
    }
    openAuthNoticeOnce();
  }

  /* ---------- UI ---------- */
  function buildUI() {
    var css = document.createElement('style');
    css.textContent = [
      '.td-acct-btn{margin-left:2px;flex:none}',
      /* 幽灵图标按钮：无边框、无底色，颜色跟导航文字一致；hover 才淡背景。
         用 !important 覆盖 bluebook.css 里旧的描边按钮样式。 */
      '.td-acct-icon-btn,.appbar-inner .td-acct-icon-btn,.appbar .td-acct-icon-btn{',
      'display:inline-flex!important;align-items:center;gap:6px;justify-content:center;',
      'width:auto!important;height:auto!important;padding:6px 9px;border:0!important;border-radius:6px;',
      'background:transparent!important;color:#51648a!important;',
      'font:inherit!important;font-size:13px!important;font-weight:500!important;',
      'box-shadow:none!important;cursor:pointer;flex:0 0 auto;line-height:1.2;white-space:nowrap}',
      '.td-acct-icon-btn svg{display:block;width:16px;height:16px;stroke-width:1.6}',
      '.td-acct-icon-btn:hover,.appbar-inner .td-acct-icon-btn:hover{',
      'color:var(--navy,#12233f)!important;background:var(--wash,#eef4fd)!important}',
      '.td-acct-icon-btn[data-on="1"],.appbar-inner .td-acct-icon-btn[data-on="1"]{',
      'color:#51648a!important;background:transparent!important}',
      '.drill-context-right .td-acct-btn.ctx-settings[data-on="1"]{background:transparent!important;color:#51648a!important}',
      '.td-acct-layer{position:fixed;inset:0;z-index:var(--z-modal,70);display:none;align-items:center;justify-content:center;',
      'background:var(--veil,rgba(18,35,63,.45));padding:20px}',
      '.td-acct-layer[data-open="1"]{display:flex}',
      '.td-acct-panel{width:min(430px,100%);max-height:88vh;max-height:calc(100dvh - 40px);overflow:auto;overscroll-behavior:contain;background:var(--paper,#fff);',
      'border:1px solid var(--line,#d2e0f1);border-radius:12px;box-shadow:var(--shadow-3,0 16px 40px rgba(18,35,63,.18));',
      'padding:22px;color:var(--ink,#12233f);font-size:14px}',
      '.td-set-tabs{display:flex;gap:2px;border-bottom:1px solid var(--line,#d2e0f1);margin-bottom:16px}',
      '.td-set-tab{flex:1;min-width:44px;white-space:nowrap;font:inherit;font-size:13px;font-weight:600;padding:9px 4px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;',
      'border:0;border-bottom:2px solid transparent;background:transparent;color:var(--sub,#51648a)}',
      /* 面板固定 430px，六个英文页签等分后每格只有约 64px；Appearance 本身
         就超过 70px，桌面端会挤成「AccountAppearanceLanguage」一整串。
         中文两字不受影响；英文统一三列两行，和窄屏的断行方式保持一致。 */
      'html[lang="en"] .td-set-tabs{flex-wrap:wrap;row-gap:2px}',
      'html[lang="en"] .td-set-tab{flex:0 0 calc(33.333% - 2px);white-space:normal;line-height:1.25;padding:8px 4px}',
      '.td-set-tab:hover{color:var(--blue,#2563eb)}',
      '.td-set-tab[data-active="1"]{color:var(--blue,#2563eb);border-bottom-color:var(--blue,#2563eb)}',
      /* 320/390：六个页签排成一行，每个至少 44×44 触控面，不再折成两排。
         320 宽度下 6×44 + 5×2px 间距 = 274px，仍塞得进 278px 内容区；
         英文超出部分可滑；登录/注册/邮箱链接仍在一屏内。 */
      '@media(max-width:400px){.td-set-tabs{gap:0;flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none}.td-set-tabs::-webkit-scrollbar{display:none}.td-set-tab{flex:0 0 auto;min-width:44px;font-size:12px;letter-spacing:0;padding:7px 5px}}',
      /* 英文标签比中文长，320 单行会把 Appearance/Practice 截成半截词；英文仍排两行，中文单行。 */
      '@media(max-width:400px){html[lang="en"] .td-set-tabs{flex-wrap:wrap;overflow:visible}html[lang="en"] .td-set-tab{flex:0 0 calc(33.333% - 2px);padding:7px 2px}}',
      /* 280 分屏：内容区只剩 194px，中文六标签排一行也会把「关于」裁成「关」。
         300px 以下改为三列两行，所有页签完整可点，不靠隐藏滚动条。 */
      '@media(max-width:300px){.td-set-tabs{flex-wrap:wrap;overflow:visible}.td-set-tab{flex:0 0 calc(33.333% - 2px);padding:7px 2px}}',
      /* 280/320 英文：三列只剩约 65–76px，Appearance 与 Language 会贴成一串。
         不拆成三行（会把底部按钮切掉）：把面板两侧留白从 20/22 收到 10/16，
         每列多出约 12px，三列两行仍能读出每个词。 */
      '@media(max-width:340px){.td-acct-layer{padding:10px}.td-acct-panel{padding:16px;max-height:calc(100dvh - 20px)}html[lang="en"] .td-set-tab{flex:0 0 calc(33.333% - 2px);padding:7px 3px}}',
      /* 大字号用 body zoom 放大页面，100dvh 的 max-height 也会被一起放大：
         390×844 上面板实测 843px，标题顶到 y=1、底部按钮贴屏；320×700 更直接顶出屏幕。
         给大字号的面板留 120px 的视口余量，让它在缩放后仍能完整居中并内部滚动。 */
      '@media(max-width:900px){html[data-font-scale="large"] .td-acct-panel{max-height:calc(100dvh - 120px)}}',
      /* 大字号下六个中文页签在 320 的 266px 内容区里放不下，单行滚动会把「关于」藏掉；
         改成三列两行，六个页签全部完整可见。390 单行仍放得下，不折行。 */
      '@media(max-width:360px){html[data-font-scale="large"] .td-set-tabs{flex-wrap:wrap;overflow:visible}html[data-font-scale="large"] .td-set-tab{flex:0 0 calc(33.333% - 2px);padding:7px 2px}}',
      /* 面板最宽 430px，扣掉 padding 后内容只有约 306px；原来到 360px 才堆叠，
         手机（390/414）和窄面板里说明文字被两个按钮挤成三四字一行。改成 560px 前就堆叠：
         说明占满整行，按钮换到下一行按自然宽度排。 */
      '@media(max-width:560px){.td-set-row{flex-direction:column;align-items:flex-start;gap:8px}.td-set-row>div:first-child{width:100%}.td-set-seg,.td-set-switch{align-self:flex-start}.td-set-row .td-acct-btn,.td-set-row .td-acct-btn2{flex:0 0 auto}}',
      '.td-set-row{display:flex;align-items:center;justify-content:space-between;gap:12px;',
      'padding:11px 0;border-bottom:1px solid var(--line-soft,#eef3fb)}',
      '.td-set-row:last-child{border-bottom:0}',
      /* 本机存储这行有三个元素（说明、占用、按钮），横向 flex 会把说明挤成
         三四个字一行。它就是一块竖向信息区，单独走 block，占用分两行显示。 */
      '.td-storage-row{display:block!important}',
      '.td-storage-row .td-acct-storage-usage{font-size:13px!important;line-height:1.7!important;opacity:1!important;margin:6px 0 10px!important;white-space:pre-line;color:var(--sub,#51648a)}',
      '.td-storage-row .td-acct-storage-usage b{color:var(--ink,#12233f);font-weight:650}',
      '.td-storage-bar{height:8px;border-radius:99px;background:#e9eff8;overflow:hidden;margin:9px 0 2px}',
      '.td-storage-bar i{display:block;height:100%;width:0;min-width:2px;border-radius:99px;background:#2f6fed;transition:width .25s ease}',
      '.td-storage-bar[data-level=warn] i{background:#d98a13}',
      /* 设置页先给「现在要做什么」，诊断数字和钥匙收进折叠层，别让普通用户看运维台。 */
      '.td-advanced{margin-top:14px;border-top:1px solid var(--line-soft,#eef3fb);padding-top:6px}',
      '.td-advanced summary{list-style:none;cursor:pointer;font-size:12px;font-weight:600;color:var(--sub,#51648a);padding:7px 0;display:flex;align-items:center;gap:6px}',
      '.td-advanced summary::-webkit-details-marker{display:none}',
      '.td-advanced summary::before{content:"▸";font-size:11px;color:#7c8db0}',
      '.td-advanced[open] summary::before{content:"▾"}',
      '.td-adv-body{padding-top:2px}',
      '.td-storage-bar[data-level=bad] i{background:#d33b3b}',
      '.td-storage-row .td-acct-btn2{margin-top:2px}',
      '.td-set-label{font-size:13.5px;font-weight:600;color:var(--ink,#12233f)}',
      '.td-set-desc{font-size:12px;color:var(--sub,#51648a);margin-top:2px;line-height:1.5}',
      '.td-set-seg{display:flex;gap:0;border:1px solid var(--line,#d2e0f1);border-radius:6px;overflow:hidden;flex:none}',
      '.td-set-seg button{font:inherit;font-size:12px;font-weight:600;padding:6px 11px;min-height:44px;min-width:44px;',
      'display:inline-flex;align-items:center;justify-content:center;cursor:pointer;',
      'border:0;background:transparent;color:var(--sub,#51648a)}',
      /* 选中态原来是整块实心强调色，跟站里其它分段控件（白底 + 强调字）两套语言，
         一屏里「浅色 / 暗黑」「小 / 标准 / 大」像两颗按钮。改成浅底 + 强调字 + 细边。 */
      '.td-set-seg button[data-active="1"]{background:var(--blue-soft,#eef2f7);color:var(--blue-strong,#12233f);',
      'box-shadow:inset 0 0 0 1px var(--blue-line,#c9d6e5)}',
      'html[data-theme="dark"] .td-set-seg button[data-active="1"]{background:rgba(120,160,255,.14);color:#9dc0ff;',
      'box-shadow:inset 0 0 0 1px rgba(120,160,255,.34)}',
      /* 触控热区 44×44，视觉轨道仍是 40×22；别让 22px 的按钮逼用户用指甲点。 */
      '.td-set-switch{position:relative;width:44px;height:44px;flex:none;padding:0;',
      'border:0;background:transparent;cursor:pointer}',
      '.td-set-switch::before{content:"";position:absolute;left:2px;top:11px;width:40px;height:22px;',
      'border-radius:11px;background:var(--line-strong,#bcd0e8);transition:background .15s}',
      /* 关闭态沿用亮色那条浅蓝灰，暗色下是块亮白色，看着像「已开启」，反着读。 */
      'html[data-theme="dark"] .td-set-switch::before{background:rgba(255,255,255,.17)}',
      '.td-set-switch[data-on="1"]::before{background:var(--blue-strong,#12233f)}',
      'html[data-theme="dark"] .td-set-switch[data-on="1"]::before{background:#4d8dff}',
      '.td-set-switch::after{content:"";position:absolute;top:13px;left:4px;width:18px;height:18px;',
      'border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .15s}',
      '.td-set-switch[data-on="1"]::after{transform:translateX(18px)}',
      '[data-theme="dark"] .td-set-switch[data-on="1"]::after{background:#1c1c1e}',
      /* 上面那条媒体查询写在基础 .td-set-row 之前，同权重会被 align-items:center 盖掉，
         窄屏里文字占满行、按钮却还是居中吊在下面。这里放在基础规则之后用 !important 收口。 */
      '@media(max-width:560px){html body .td-set-row{flex-direction:column!important;align-items:flex-start!important;gap:8px!important}html body .td-set-row>div:first-child{width:100%!important}html body .td-set-row .td-acct-btn,html body .td-set-row .td-acct-btn2{align-self:flex-start!important}}',
      /* 面板内容（高级区）会比一屏高；标题和关闭键吸顶，滚到底也能关，
         不用只靠点面板外那 10px 的背板。头部不再用负 margin + 正 padding：
         那样吸顶后视觉位置比文档流低 22px，关闭键会压住右侧「关于」页签。 */
      '.td-acct-head{display:flex;align-items:flex-start;gap:12px;margin:0 0 14px;position:sticky;top:0;z-index:3;background:var(--paper,#fff);border-radius:12px 12px 0 0}',
      /* 吸顶头部上方那 22px 是面板的 padding，滚动时内容会被裁进这块条带里，
         于是「设置」标题上方会浮出半行字（手机上尤其明显）。
         用伪元素把这条带子涂成和头部同一个底色，补住缺口；不改 margin，
         免得关闭键又压住右边的「关于」页签（见 settings-tabs-wrap 测试）。 */
      '.td-acct-head::before{content:"";position:absolute;left:-23px;right:-23px;top:-23px;height:23px;background:inherit;border-radius:12px 12px 0 0;pointer-events:none}',
      '.td-acct-head h2{font-size:17px;margin:0;flex:1;line-height:1.35}',
      /* 关闭键和意见箱的 .fb-x 是同一个角色，外形必须一致：44px 圆形触控面 + 悬停底色。
         以前这里是 0 圆角的透明按钮，弹层打开时焦点自动落在它身上，蓝色焦点框就成了
         一个又大又空的方块，看着像没写样式的占位元素。 */
      '.td-acct-x{border:0;background:transparent;font-size:22px;line-height:1;cursor:pointer;color:var(--sub,#51648a);padding:0;width:44px;height:44px;min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;border-radius:50%;transition:background-color .15s,color .15s}',
      '.td-acct-x:hover{background:var(--wash,#eef4fd);color:var(--ink,#12233f)}',
      /* 暗色的 --wash 是 #0e0e13，比卡片 #1c1c1e 还深，直接用它悬停会像挖了个洞。 */
      'html[data-theme="dark"] .td-acct-x:hover{background:rgba(255,255,255,.09);color:#f2f4f8}',
      '.td-acct-status{font-size:12.5px;padding:8px 10px;border-radius:6px;background:var(--wash,#eef4fd);',
      'color:var(--sub,#51648a);margin-bottom:12px;line-height:1.5}',
      '.td-acct-status[data-kind="ok"]{background:var(--ok-soft,#e7f6ee);color:var(--ok,#157a52)}',
      '.td-acct-status[data-kind="warn"]{background:var(--warn-soft,#fbf3e2);color:var(--warn,#b07a12)}',
      '.td-acct-err{font-size:12.5px;padding:8px 10px;border-radius:6px;background:var(--bad-soft,#fdecea);',
      'color:var(--bad,#c0392b);margin-bottom:12px;line-height:1.5;text-wrap:balance}',
      '.td-acct-field{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}',
      '.td-acct-field label{font-size:12.5px;color:var(--sub,#51648a)}',
      '.td-acct-input{font:inherit;font-size:14px;padding:9px 11px;border:1px solid var(--line-strong,#bcd0e8);',
      'border-radius:6px;color:var(--ink,#12233f);background:var(--paper,#fff);width:100%;box-sizing:border-box}',
      '.td-acct-input:focus{outline:2px solid var(--blue-soft,#e8f0fe);border-color:var(--blue,#2563eb)}',
      '.td-acct-verify{margin:2px 0 12px}',
      '.td-acct-verify-lab{font-size:12.5px;color:var(--sub,#51648a);margin-bottom:6px}',
      '.td-acct-verify-row{display:flex;gap:10px;align-items:center}',
      '.td-acct-verify-img{flex:0 0 auto;border:1px solid var(--line-strong,#bcd0e8);border-radius:8px;',
      'cursor:pointer;background:var(--paper,#fff);display:block}',
      '.td-acct-verify-input{flex:1 1 auto;min-width:0;letter-spacing:.14em;text-transform:uppercase}',
      '.td-acct-verify-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}',
      '.td-acct-verify-foot .td-acct-linkbtn {margin:0;padding:0}',
      '.td-acct-human{margin:2px 0 12px;display:flex;flex-direction:column;gap:6px}',
      '.td-acct-human-btn{width:100%;justify-content:center}',
      /* 验证完成后的静态标签：不走按钮样式，免得和暗色那串 !important 打架。 */
      '.td-acct-human-ok{display:block;box-sizing:border-box;padding:9px 12px;border-radius:6px;',
      'border:1px solid rgba(37,99,235,.45);background:rgba(37,99,235,.10);color:#2563eb;',
      'font-size:13px;font-weight:600;text-align:center}',
      'html[data-theme="dark"] .td-acct-human-ok{border-color:rgba(79,139,240,.55);',
      'background:rgba(37,99,235,.18);color:#9fc0ff}',
      '.td-acct-human-hint{font-size:11.5px;color:var(--faint,#8a99ae)}',
      /* 邮箱确权面板：地址要一眼看清（用户要核对是不是自己那个），步骤要轻。 */
      '.td-acct-mailaddr{margin:2px 0 10px;padding:9px 11px;border-radius:6px;',
      'border:1px solid var(--line-strong,#bcd0e8);background:rgba(37,99,235,.06);',
      'font-size:14px;font-weight:600;color:var(--ink,#12233f);word-break:break-all}',
      '.td-acct-mailsteps{display:flex;flex-direction:column;gap:4px;margin-bottom:12px}',
      '.td-acct-mailstep{font-size:12.5px;color:var(--sub,#51648a);line-height:1.5}',
      'html[data-theme="dark"] .td-acct-mailaddr{background:rgba(37,99,235,.16)}',
      '.td-acct-verify-hint{font-size:11.5px;color:var(--faint,#8a99ae)}',
      '@media(max-width:520px){html body .td-acct-verify-input{font-size:16px}}',
      /* iOS Safari 对 font-size <16px 的输入框会在聚焦时自动放大页面。
         注册表单本来就在浮层里，一放大就错位、密码框还可能跑到键盘下面。
         窄屏把输入字号抬到 16px，视觉上只大一点，换来键盘弹出不跳版。 */
      '@media(max-width:520px){.td-acct-input{font-size:16px!important}}',
      '.td-acct-btn2{font:inherit;font-size:13px;font-weight:600;padding:9px 14px;min-height:44px;border-radius:6px;cursor:pointer;',
      'border:1px solid var(--blue,#2563eb);background:var(--blue,#2563eb);color:#fff;white-space:nowrap}',
      '.td-acct-btn2[data-neutral="1"]{background:transparent;color:var(--ink,#12233f);border-color:var(--line-strong,#bcd0e8)}',
      '.td-acct-btn2:disabled{opacity:.55;cursor:default}',
      '.td-acct-btn--wide{width:100%;margin-bottom:10px}',
      '.td-acct-actions--stack{flex-direction:column;gap:8px}',
      /* 主按钮跟站内 #btnStart 同一套语言：白纸底 + 强调蓝描边 + 蓝字（胶囊）。
         原来这里是一块实心 #2563eb，站里唯一一处实心蓝，跟「开始单元抽查」并排放着像两个产品；
         暗色下实心蓝更跳。改成同一套线框胶囊，暗色走深底浅蓝。 */
      '.td-acct-primary{background:var(--paper,#fff)!important;border:1px solid #2563eb!important;color:#2563eb!important;',
      'border-radius:999px!important;min-height:44px!important;padding:11px 18px!important;font-weight:650!important;',
      'box-shadow:none!important}',
      '.td-acct-primary:hover{background:rgba(37,99,235,.07)!important;box-shadow:none!important}',
      '.td-acct-primary:active{transform:translateY(1px)}',
      '.td-acct-primary:disabled{opacity:.55!important}',
      'html[data-theme="dark"] .td-acct-primary{background:#15171c!important;border-color:#4d8dff!important;color:#9dc0ff!important}',
      'html[data-theme="dark"] .td-acct-primary:hover{background:#1b1e24!important;border-color:#4d8dff!important}',
      '.td-acct-linkbtn{display:flex;align-items:center;min-height:44px;margin:4px 0 0;padding:8px 0;border:0;background:transparent;color:#2563eb;font:inherit;font-size:12.5px;font-weight:600;text-align:left;cursor:pointer}',
      '.td-acct-linkbtn:hover{text-decoration:underline}',
      '.td-acct-legallinks{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line-soft,#eef3fb)}',
      '.td-acct-diag{margin-top:12px;padding-top:10px;border-top:1px dashed var(--line-soft,#eef3fb)}',
      '.td-acct-diag .td-acct-note{margin:0}',
      '.td-acct-diagtext{width:100%;margin-top:8px;padding:8px;border:1px solid var(--line,#dbe3ef);border-radius:8px;background:transparent;color:inherit;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical;min-height:104px}',
      '.td-acct-legallinks a{display:inline-flex;align-items:center;min-height:32px;color:var(--link,#2563eb);font-size:12.5px;font-weight:600;text-decoration:none}',
      '.td-acct-legallinks a:hover{text-decoration:underline}',
      /* 次要动作（从云端恢复）：不上底色，避免一屏四五个蓝色胶囊堆在一起 */
      '.td-acct-link{background:none;border:0;padding:4px 6px;color:#2563eb;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}',
      '.td-acct-link:hover{text-decoration:underline}',
      '.td-otp-row{display:flex;gap:8px;align-items:flex-end;margin-bottom:10px}',
      '.td-otp-row .td-acct-field{flex:1;margin-bottom:0}',
      '.td-otp-send{white-space:nowrap;height:36px;padding:0 12px;font-size:13px}',
      '.td-nick-row+.td-acct-note{margin-top:8px}',
      '.td-acct-note+.td-nick-row{margin-top:14px}',
      '.td-acct-note{font-size:12px;color:var(--sub,#51648a);line-height:1.6;margin:14px 0 0}',
      '.td-acct-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}',
      '.td-acct-mini{font-size:12px;line-height:1;color:#6b7280;background:none;border:0;min-height:32px;min-width:44px;padding:6px 8px;border-radius:8px;cursor:pointer}',
      '.td-acct-mini:hover{color:#111}',
      /* 触屏设置页的分段键、次要按钮和法务链接原来只有 32px 高；
         设置面板不是正文，不能拿行内链接豁免，统一抬到 44px。 */
      '@media (hover:none),(pointer:coarse){.td-set-seg button{min-height:44px;min-width:44px;padding:0 12px}.td-acct-mini{min-height:44px}.td-acct-legallinks a{min-height:44px;min-width:44px}}',
      '.td-acct-who{font-size:13px;font-weight:600;margin-bottom:4px;word-break:break-all}',
      /* 个人档案头部 + 昵称编辑 */
      '.td-prof{display:flex;align-items:center;gap:12px;padding:2px 0 14px;',
      'border-bottom:1px solid var(--line-soft,#eef3fb);margin-bottom:14px}',
      '.td-prof-av{width:42px;height:42px;border-radius:50%;flex:none;display:flex;',
      'align-items:center;justify-content:center;background:var(--blue-soft,#e8f0fe);',
      'color:var(--blue,#2563eb);font-size:17px;font-weight:700}',
      '.td-prof-name{font-size:16px;font-weight:700;color:var(--ink,#12233f);line-height:1.35;word-break:break-all}',
      '.td-prof-sub{font-size:12px;color:var(--sub,#51648a);margin-top:2px}',
      '.td-nick-row{display:flex;gap:8px;align-items:flex-end;margin-bottom:6px}',
      '.td-nick-row .td-acct-field{flex:1;min-width:0;margin-bottom:0}',
      '.td-nick-save{flex:none;height:38px}',
      /* 紧凑模式：收紧留白与行高，让一屏看到更多内容 */
      'html[data-compact="1"] .drill-select-inner,html[data-compact="1"] .drill-result-inner{',
      'max-width:none!important;padding-top:16px!important}',
      'html[data-compact="1"] .drill-select-h,html[data-compact="1"] .drill-result-h{font-size:26px!important}',
      'html[data-compact="1"] .drill-unit-button{padding:12px!important}',
      'html[data-compact="1"] .appbar-inner,html[data-compact="1"] .drill-context,',
      'html[data-compact="1"] .drill-questionbar-inner{min-height:48px!important}',
      /* 紧凑模式原只收紧了选题页/结果页/顶栏，做题页间距没变，开关承诺的“一屏更多题目”落空。
         这里做题页补三处：上边距 26→14、题干下间距 26→16、选项间距 12→6。只动留白。 */
      'html[data-compact="1"] body:has(#questionView:not([hidden])) .drill-main{padding-top:14px!important;padding-bottom:96px!important}',
      'html[data-compact="1"] body:has(#questionView:not([hidden])) .drill-stem{margin-bottom:16px!important}',
      'html[data-compact="1"] body:has(#questionView:not([hidden])) .drill-choices{gap:6px!important}',
      /* 讲义做题页(#jyQuiz)是另一套容器：上面三条只挂 #questionView，
         实测开了紧凑模式讲义页间距与页高一字不差（题干 26px、上边距 20px、
         页高 1275px 均不变），开关承诺的「一屏更多题」在讲义里落空。 */
      'html[data-compact="1"] body:has(#jyQuiz:not([hidden])) .drill-main{padding-top:14px!important;padding-bottom:72px!important}',
      'html[data-compact="1"] body:has(#jyQuiz:not([hidden])) .drill-stem{margin-bottom:16px!important}',
      'html[data-compact="1"] body:has(#jyQuiz:not([hidden])) .drill-question{padding-top:18px!important;padding-bottom:18px!important}',
      /* 齿轮图标要显示出来：bluebook.css 有 .td-acct-icon-btn svg{display:none!important}
         的旧规则，把设置按钮的图标在所有页面都藏掉了，只剩一行小字「设置」，
         新用户根本找不到入口。这里只在设置按钮上把图标放回来。 */
      '.drill-context-right .td-acct-btn.ctx-settings svg,' +
      '.exam-toolbar-actions .td-acct-btn.ctx-settings svg{display:block!important;width:16px;height:16px;stroke-width:1.6}',
      /* 模考/抽查工具条：app.css 把设置收成 38px 幽灵方块（font-size:0 +
         ::before 塞 11px 小字），跟「参考表 / 计算器」完全两种风格，用户反馈
         找不到入口。这里用同等特异性（:has(#id)）+ 更晚注入赢回来，恢复成
         同排一致的文字按钮：齿轮图标 + 13px 文字，hover 同参考表。 */
      'html body.exam-page:has(#stage-answer:not([hidden])) .exam-toolbar-actions .ctx-settings{font-size:13px!important;font-weight:500!important;' +
      'gap:6px!important;width:auto!important;min-width:0!important;height:auto!important;min-height:0!important;' +
      'padding:6px 9px!important;color:#2b3442!important;line-height:1.2!important;white-space:nowrap;order:0!important}',
      'html body.exam-page:has(#stage-answer:not([hidden])) .exam-toolbar-actions .ctx-settings::before{content:none!important}',
      'html body.exam-page:has(#stage-answer:not([hidden])) .exam-toolbar-actions .ctx-settings:hover{border-color:#e4e9f1!important;background:#f6f9ff!important;color:#1d4ed8!important}',
      '@media(max-width:640px){html body.exam-page:has(#stage-answer:not([hidden])) .exam-toolbar-actions .ctx-settings{width:auto!important;min-width:0!important;height:auto!important;min-height:0!important;padding:5px 8px!important}}',
      /* 做题视图顶栏版：跟 Reference / 退出 同一排的幽灵按钮 */
      '.drill-context-right .td-acct-btn.ctx-settings{padding:6px 8px!important;margin:0 2px 0 0!important}',
      '@media(max-width:640px){.td-acct-btn{font-size:12px;padding:5px 9px}}',
      /* 568px 矮屏：英文注册面板比中文高出约 57px，底部「Back to sign in」
         和说明会被切掉。只压缩留白，不改字号：面板内边距、标题/页签/状态/
         字段间距和各输入框上下内边距一起收，英文 320/390 都能完整放下。 */
      '@media(max-height:640px){',
      '.td-acct-panel{padding:14px}',
      '.td-acct-head{margin-bottom:8px}',
      '.td-set-tabs{margin-bottom:10px}',
      '.td-set-tab{padding:5px 6px}',
      '.td-acct-status{margin-bottom:8px}',
      '.td-acct-field{margin-bottom:8px}',
      '.td-acct-input{padding:7px 9px}',
      '.td-acct-actions{margin-bottom:8px}',
      '}',
      /* 320×568 英文验证码内容 574px，比面板高 12px，需要在面板内滚动；
         只对 340 以下再收 12px，中文和 390 宽不受影响。 */
      '@media(max-height:640px) and (max-width:340px){',
      '.td-acct-panel{padding:10px}',
      '.td-acct-head{margin-bottom:6px}',
      '.td-acct-status{margin-bottom:6px}',
      '}',
      /* 280×653：不是矮屏（653>640），但内容 646px 刚好比面板多 35px，
         底部「改用邮箱链接登录」只露出半行，看起来像被裁掉。按宽度再收一轮
         留白，不改字号和可点高度，让未登录首屏完整收在面板里。 */
      '@media(max-width:340px){',
      '.td-acct-panel{padding:10px}',
      '.td-acct-head{margin-bottom:6px}',
      '.td-set-tabs{margin-bottom:8px}',
      '.td-acct-status{margin-bottom:6px}',
      '.td-acct-field{margin-bottom:7px}',
      '.td-acct-input{padding:7px 8px}',
      '.td-acct-actions{margin-bottom:8px}',
      '}'
    ].join('');
    document.head.appendChild(css);

    var layer = el('div', 'td-acct-layer');
    layer.id = 'td-acct-layer';
    layer.setAttribute('data-open', '0');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    /* 对话框的可访问名必须跟着界面语言走；把标题本身作为 aria-labelledby，
       i18n 改写标题时读屏名称一起变，不再固定成中文「设置」。 */
    layer.setAttribute('aria-labelledby', 'td-set-title');
    var panel = el('div', 'td-acct-panel');
    var head = el('div', 'td-acct-head');
    var setTitle = el('h2', '', '设置');
    setTitle.id = 'td-set-title';
    head.appendChild(setTitle);
    var x = el('button', 'td-acct-x', '×');
    x.type = 'button'; x.setAttribute('aria-label', '关闭');
    x.onclick = function () { closePanel(); };
    head.appendChild(x);
    panel.appendChild(head);
    // 标签栏：账户 / 外观 / 关于
    var tabs = el('div', 'td-set-tabs');
    /* 读屏用户听到的是一排没有任何状态的普通按钮：不知道哪一页是当前页，
       也不知道这里是个页签组。按 ARIA tabs 模式补齐角色、选中态和左右键切换；
       键盘只让当前页签进 Tab 序列（roving tabindex），和其它页签组一致。 */
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '设置分类');
    /* 模考页是英文 Bluebook 界面，语言由页面强制英文；「语言」页签在那儿点了也没用，
       干脆不摆出来（宁可不显示，也不做一个点了不生效的开关）。 */
    var tabDefs = [['account', '账户'], ['appearance', '外观'], ['language', '语言'], ['practice', '练习'], ['offline', '离线'], ['about', '关于']];
    if (document.body && document.body.classList.contains('is-mock')) {
      tabDefs = tabDefs.filter(function (p) { return p[0] !== 'language'; });
    }
    if (activeTab === 'language' && tabDefs.every(function (p) { return p[0] !== 'language'; })) activeTab = 'account';
    function activateTab(key, focus) {
      activeTab = key; setError(''); renderBody();
      if (!focus || !ui) return;
      var t = ui.tabs.querySelector('[data-tab="' + key + '"]');
      if (t) t.focus();
    }
    function onTabKey(e) {
      var k = e.key;
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      e.preventDefault();
      var list = ui.tabs.querySelectorAll('[data-tab]');
      if (!list.length) return;
      var i = 0;
      for (var j = 0; j < list.length; j++) if (list[j] === e.currentTarget) i = j;
      var n = k === 'Home' ? 0 : (k === 'End' ? list.length - 1
        : (i + (k === 'ArrowRight' ? 1 : -1) + list.length) % list.length);
      var t = list[n];
      if (t) activateTab(t.getAttribute('data-tab'), true);
    }
    tabDefs.forEach(function (pair) {
      var t = el('button', 'td-set-tab', pair[1]);
      t.type = 'button';
      t.id = 'tdSetTab-' + pair[0];
      t.setAttribute('role', 'tab');
      t.setAttribute('data-tab', pair[0]);
      t.setAttribute('aria-controls', 'tdSetPanel');
      t.setAttribute('aria-selected', 'false');
      t.tabIndex = -1;
      t.onclick = function () { activateTab(pair[0], false); };
      t.addEventListener('keydown', onTabKey);
      tabs.appendChild(t);
    });
    panel.appendChild(tabs);
    var status = el('div', 'td-acct-status');
    /* 状态与错误都是「异步冒出来的一句话」：读屏默认不会念，键盘用户提交后
       只听到一片安静，以为按钮没生效。给它们 live region，变化时才播报。 */
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    var err = el('div', 'td-acct-err'); err.hidden = true;
    err.setAttribute('role', 'alert');
    err.setAttribute('aria-live', 'assertive');
    /* 密码框必须在 form 里，Chrome 密码管理器和读屏才知道这是登录表单；
       原来一整个面板是 div，控制台一直报 Password field is not contained in a form。
       form 本身不能挂 tabpanel（axe: aria-allowed-role），所以 role 放外层 div，
       form 只负责表单语义。所有按钮都显式 type=button，Enter 已有按键处理；
       这里只拦掉原生提交，避免刷新。 */
    var tabPanel = el('div');
    tabPanel.id = 'tdSetPanel';
    tabPanel.setAttribute('role', 'tabpanel');
    tabPanel.setAttribute('aria-labelledby', 'tdSetTab-' + activeTab);
    var body = el('form');
    body.setAttribute('novalidate', '1');
    body.addEventListener('submit', function (e) { e.preventDefault(); });
    tabPanel.appendChild(body);
    panel.appendChild(status); panel.appendChild(err); panel.appendChild(tabPanel);
    layer.appendChild(panel);
    layer.addEventListener('click', function (e) { if (e.target === layer) closePanel(); });
    document.addEventListener('keydown', function (e) {
      if (layer.getAttribute('data-open') !== '1') return;
      if (e.key === 'Escape') { e.preventDefault(); closePanel(); return; }
      if (e.key !== 'Tab') return;
      var f = panelFocusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      var inside = !!(a && layer.contains(a));
      if (e.shiftKey && (!inside || a === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || a === last)) { e.preventDefault(); first.focus(); }
    });
    document.body.appendChild(layer);

    var btn = el('button', 'td-acct-btn td-acct-icon-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', '设置');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'td-acct-layer');
    btn.setAttribute('aria-expanded', 'false');
    btn.title = '设置';
    setBtnIcon(btn);
    btn.onclick = function () { openPanel(); };

    ui = { root: layer, layer: layer, btn: btn, status: status, error: err, body: body, tabPanel: tabPanel, tabs: tabs };
    return btn;
  }

  /* ==================== 注册人机验证 ====================
     2026-12-05 负责人要求：注册要一道验证码，挡住批量注册和手动捣蛋。
     现状是不能依赖邮件验证码——站长发信中继未接，/functions/v1/otp 稳定 503；
     也不能开 Supabase 后台的 CAPTCHA（要控制台权限）。所以这里做本机侧闸门：
     图形码 + 最短作答时间 + 失败锁定 + 提交冷却，另外拦一次性邮箱域名。
     它挡住的是「打开注册页乱点/脚本填表」，服务端那层还有 Supabase 的邮箱确认。 */
  var SIGNUP_GUARD_KEY = 'tdsat_signup_guard_v1';
  /* 真人证明：用本机的指纹 / 面容 / 设备密码做一次 WebAuthn 用户验证。
     指纹数据不出设备，我们只留一个随机凭证 id 和确认时间；AI 和脚本
     没法代替人按手指，这是不依赖第三方验证码服务也能做到的“真人”闸门。 */
  var SIGNUP_HUMAN_KEY = 'tdsat_signup_human_v1';
  var SIGNUP_HUMAN_TTL = 10 * 60 * 1000;
  var SIGNUP_CODE_AB = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  var SIGNUP_DISPOSABLE = ['mailinator','guerrillamail','10minutemail','tempmail','temp-mail','yopmail','trashmail','sharklasers','getnada','dispostable','maildrop','fakeinbox','throwawaymail','spam4','mytemp','mailnesia','moakt','tempr','emailondeck','burnermail'];
  var signupGuard = null;

  function guardState() {
    try { return JSON.parse(localStorage.getItem(SIGNUP_GUARD_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function guardSave(o) {
    try { localStorage.setItem(SIGNUP_GUARD_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function guardLockLeft() {
    var st = guardState(), now = Date.now();
    if (st.until && st.until > now) return st.until - now;
    return 0;
  }
  function guardFail() {
    var st = guardState(), now = Date.now();
    /* 10 分钟内累计 5 次错码 → 锁 10 分钟。计数按滑动窗口重置，免得一次手滑永久背锅。 */
    if (!st.win || now - st.win > 10 * 60 * 1000) { st.win = now; st.fails = 0; }
    st.fails = (st.fails || 0) + 1;
    if (st.fails >= 5) { st.until = now + 10 * 60 * 1000; st.fails = 0; st.win = now; }
    guardSave(st);
  }
  function guardPass() {
    var st = guardState();
    st.fails = 0; st.until = 0; st.win = 0;
    guardSave(st);
  }
  function guardPostLeft() {
    var st = guardState(), now = Date.now();
    if (st.lastPost && now - st.lastPost < 60 * 1000) return 60 * 1000 - (now - st.lastPost);
    return 0;
  }
  function guardMarkPost() {
    var st = guardState();
    st.lastPost = Date.now();
    guardSave(st);
  }
  function disposableMail(mail) {
    /* 按域名标签比，不按整串比：yopmail 有 .fr/.net，还常见 sub.yopmail.com
       这种子域。任何一个标签命中品牌名就算一次性邮箱。 */
    var d = String(mail || '').split('@')[1] || '';
    var labels = d.toLowerCase().split('.');
    for (var i = 0; i < SIGNUP_DISPOSABLE.length; i++) {
      if (labels.indexOf(SIGNUP_DISPOSABLE[i]) >= 0) return true;
    }
    return false;
  }
  /* 自动化环境：Playwright/Puppeteer 一类真会去点按钮的浏览器会带这些痕迹。
     挡不住愿意改 UA 的高手，但能把“随手写个脚本刷注册”的成本抬起来。 */
  function automationTrap() {
    try {
      if (navigator.webdriver) return 'automated';
      var ua = navigator.userAgent || '';
      if (/HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium/i.test(ua)) return 'automated';
      if (window.__nightmare || window.callPhantom || window._phantom) return 'automated';
      if (!navigator.languages || !navigator.languages.length) return 'automated';
    } catch (e) {}
    return '';
  }
  /* 浏览器给真人操作合成的事件 isTrusted 一定是 true；控制台里 .click()、
     脚本直接 set value 再派发的事件一律是 false。简单脚本刷注册就卡在这。 */
  function trustedEvent(e) {
    return !!e && e.isTrusted === true;
  }
  function humanApiReady() {
    return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  }
  function humanSupported() {
    if (!humanApiReady()) return Promise.resolve(false);
    if (!window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
    try {
      return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then(function (v) { return !!v; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function b64url(buf) {
    var b = new Uint8Array(buf || new ArrayBuffer(0)), out = '';
    for (var i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
    return btoa(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function humanProof() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(SIGNUP_HUMAN_KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || !raw.id) return null;
    if (Date.now() - (raw.at || 0) > SIGNUP_HUMAN_TTL) return null;
    return raw;
  }
  function humanSave(id, mail) {
    try { localStorage.setItem(SIGNUP_HUMAN_KEY, JSON.stringify({ id: id, at: Date.now(), mail: String(mail || '') })); } catch (e) {}
  }
  /* 让系统弹一次指纹 / 面容 / PIN。用户取消或设备不支持都会抛错，调用处按情况提示。 */
  async function proveHuman(mail) {
    if (!humanApiReady()) { var e0 = new Error('unsupported'); e0.code = 'human/unsupported'; throw e0; }
    var challenge = new Uint8Array(32), uid = new Uint8Array(16);
    var c = window.crypto || window.msCrypto;
    c.getRandomValues(challenge);
    c.getRandomValues(uid);
    var cred;
    try {
      cred = await navigator.credentials.create({ publicKey: {
        challenge: challenge,
        /* rp.id 只能是域名：localhost / 127.0.0.1 这种填进去会直接 SecurityError，
           本机调试时省略 id，由浏览器按当前源自己定。 */
        rp: { name: 'SAT Math', id: /\./.test(location.hostname) && !/^[\d.]+$/.test(location.hostname) ? location.hostname : undefined },
        user: { id: uid, name: String(mail || 'student'), displayName: String(mail || 'SAT Math 学生') },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000,
        attestation: 'none'
      } });
    } catch (err) {
      var e = new Error(String((err && err.name) || 'Error'));
      e.code = (err && err.name === 'NotAllowedError') ? 'human/cancelled' : 'human/failed';
      throw e;
    }
    if (!cred || !cred.rawId) { var e2 = new Error('empty'); e2.code = 'human/failed'; throw e2; }
    humanSave(b64url(cred.rawId), mail);
    return b64url(cred.rawId);
  }
  function signupCode() {
    var out = '', buf = new Uint32Array(4);
    try { (window.crypto || window.msCrypto).getRandomValues(buf); }
    catch (e) { for (var j = 0; j < 4; j++) buf[j] = Math.floor(Math.random() * 4294967296); }
    for (var i = 0; i < 4; i++) out += SIGNUP_CODE_AB.charAt(buf[i] % SIGNUP_CODE_AB.length);
    return out;
  }
  function paintCode(canvas, code) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 128, h = 44;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    ctx.fillStyle = dark ? '#1b1d22' : '#f2f5fa';
    ctx.fillRect(0, 0, w, h);
    /* 干扰线：错位两条，避免真的把字符盖死。 */
    for (var i = 0; i < 4; i++) {
      ctx.strokeStyle = dark ? 'rgba(140,160,190,.45)' : 'rgba(90,120,170,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.bezierCurveTo(Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h);
      ctx.stroke();
    }
    var palette = dark ? ['#dfe6f2', '#9fc0ff', '#e6d5a8', '#b9e2c6'] : ['#20304a', '#1d4ed8', '#8a5a10', '#1f6b45'];
    for (var k = 0; k < code.length; k++) {
      ctx.save();
      ctx.translate(18 + k * 28, 28);
      ctx.rotate((Math.random() - 0.5) * 0.42);
      ctx.font = 'bold ' + (22 + Math.floor(Math.random() * 4)) + 'px ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
      ctx.fillStyle = palette[k % palette.length];
      ctx.fillText(code.charAt(k), -8, 0);
      ctx.restore();
    }
    for (var d = 0; d < 26; d++) {
      ctx.fillStyle = dark ? 'rgba(200,215,240,.25)' : 'rgba(60,90,140,.18)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
    }
  }
  function refreshChallenge() {
    if (!signupGuard) return;
    signupGuard.code = signupCode();
    signupGuard.at = Date.now();
    signupGuard.input.value = '';
    paintCode(signupGuard.canvas, signupGuard.code);
  }
  function checkChallenge() {
    if (!signupGuard || !signupGuard.input) return { ok: false, msg: trText('验证码没画出来，请关掉面板重开一次。') };
    var lock = guardLockLeft();
    if (lock > 0) {
      return { ok: false, msg: trTpl('验证码错得太多，这台设备被锁 {n} 分钟；稍后再试，或换台设备。', { n: Math.ceil(lock / 60000) }) };
    }
    if (signupGuard.scripted) return { ok: false, msg: trText('验证码像是脚本填的，请自己看着图片敲一遍。'), refresh: true };
    var typed = String(signupGuard.input.value || '').replace(/\s/g, '').toUpperCase();
    if (!typed) return { ok: false, msg: trText('请把图片里的 4 位验证码填进来。') };
    /* 生成后 700ms 内就填完 = 不是人；不给过，也不计入失败（可能只是手快粘贴失败）。 */
    if (Date.now() - signupGuard.at < 700) return { ok: false, msg: trText('慢一点，看清图片里的字符再填。') };
    if (typed !== signupGuard.code) {
      guardFail();
      return { ok: false, msg: trText('验证码不对，已经换了一张，再看一眼。'), refresh: true };
    }
    guardPass();
    return { ok: true };
  }

  /* ---------- 注册后的邮箱确权 ---------- */
  /* 图形码挡的是「随手刷」，挡不住「有脚本、有代理、能批量填表」的人。
     真正的门槛在收件箱：注册完把本地会话撤掉，必须去邮箱点一下那封登录链接，
     回来才重新有会话。批量注册的机器拿不到收件箱，账号建了也用不了。
     发信走 Supabase 自带通道（实测 6 秒到件，回跳带 #access_token），
     不依赖任何自建中继——那条中继一直是 503。 */
  var MAIL_WAIT_KEY = 'tdsat_mail_wait_v1';
  var MAIL_RESEND_GAP = 60 * 1000;
  var MAIL_WAIT_TTL = 24 * 3600 * 1000;
  var mailWait = mailWaitLoad();
  function mailWaitSave() {
    try {
      if (mailWait) localStorage.setItem(MAIL_WAIT_KEY, JSON.stringify(mailWait));
      else localStorage.removeItem(MAIL_WAIT_KEY);
    } catch (e) { /* 存不下只影响刷新后还提不提示，不影响验证本身 */ }
  }
  function mailWaitLoad() {
    try {
      var raw = localStorage.getItem(MAIL_WAIT_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.mail) return null;
      /* 挂了一天还显示「去邮箱确认」只会让人以为站点坏了，自动收掉。 */
      if (!(Date.now() - Number(o.at || 0) < MAIL_WAIT_TTL)) return null;
      return { mail: String(o.mail), at: Number(o.at) || 0 };
    } catch (e) { return null; }
  }
  function mailWaitStart(mail) {
    mailWait = { mail: String(mail || ''), at: Date.now() };
    mailWaitSave();
    return mailWait;
  }
  function mailWaitClear() { mailWait = null; mailWaitSave(); }
  /* 同一地址 60 秒内只发一封：Supabase 对同一邮箱就是 60 秒冷却，抢跑只会拿到 429。 */
  function mailWaitLeft() {
    if (!mailWait) return 0;
    return Math.max(0, Number(mailWait.at || 0) + MAIL_RESEND_GAP - Date.now());
  }

  function field(labelText, inputType, placeholder, autocomplete) {
    var f = el('div', 'td-acct-field');
    var lab = el('label', '', labelText);
    var input = el('input', 'td-acct-input');
    input.type = inputType;
    input.placeholder = placeholder;
    if (autocomplete) input.autocomplete = autocomplete;
    /* 用户开始改字段就把上一次的报错收掉。否则“邮箱已注册”会一直挂在
       新填的邮箱上方，改完看着像还是错的。 */
    input.addEventListener('input', function () { setError(''); });
    lab.appendChild(input); f.appendChild(lab);
    return { box: f, input: input };
  }


  function renderAccountTab() {
    var b = ui.body;
    ui.email = null; ui.otpSendBtn = null; ui.resendConfirmBtn = null; ui.pw = null; ui.pw2 = null; ui.code = null;
    /* 断网时不是“账号模块坏了”，而是云端登录本来就要联网；说清楚，
       别让人以为脚本丢了、或者记录要没了。 */
    if (navigator.onLine === false && !user) {
      setStatus('离线模式 · 登录需联网', 'warn');
      b.appendChild(el('p', 'td-acct-note', '当前没有网络。登录和云端同步需要联网；断网时做题与进度照常保存在本机。'));
      return;
    }
    if (user) {
      var p = el('div', 'td-prof');
      var initial = (displayName().trim().charAt(0) || defaultNick()).toUpperCase();
      p.appendChild(el('div', 'td-prof-av', initial));
      var info = el('div');
      info.appendChild(el('div', 'td-prof-name', displayName()));
      var acct = (SB && SB.maskAccount && user.email) ? SB.maskAccount(user.email) : '';
      info.appendChild(el('div', 'td-prof-sub', acct || '你的专属学习档案'));
      p.appendChild(info);
      b.appendChild(p);

      var f = field('昵称', 'text', '给自己起个名字', 'off');
      f.input.value = displayName();
      f.input.maxLength = 24;
      var rowBox = el('div', 'td-nick-row');
      rowBox.appendChild(f.box);
      var save = el('button', 'td-acct-btn2 td-nick-save', '保存');
      save.type = 'button'; save.setAttribute('data-busy', '1');
      save.onclick = function () { saveNickname(f.input.value); };
      f.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') saveNickname(f.input.value);
      });
      rowBox.appendChild(save);
      b.appendChild(rowBox);
      b.appendChild(el('p', 'td-acct-note', '昵称只用于显示，不参与登录。'));
      ui.nameInput = f.input;

      var recovering = !!(SB && SB.recoveryPending && SB.recoveryPending());
      if (recovering) {
        b.appendChild(el('p', 'td-acct-note',
          '已经通过重置链接登录，在下面设一个新密码就完成重置。'));
      }
      if (SB && SB.setPassword) {
        var pwField = field('登录密码', 'password', '至少 8 位，设好后可换设备登录', 'new-password');
        var pw2Field = field('确认新密码', 'password', '再输一次', 'new-password');
        pwField.input.maxLength = 72;
        pw2Field.input.maxLength = 72;
        ui.pw = pwField.input;
        ui.pw2 = pw2Field.input;
        b.appendChild(pwField.box);
        b.appendChild(pw2Field.box);
        var pwRow = el('div', 'td-acct-actions');
        var pwSave = el('button', 'td-acct-btn2 td-acct-btn--wide', '保存密码');
        pwSave.setAttribute('data-neutral', '1');
        pwSave.type = 'button'; pwSave.setAttribute('data-busy', '1');
        pwSave.onclick = function () { doSetPassword(pwField.input.value, pw2Field.input.value); };
        /* 改密和注册一样分两步：第一格回车先跳确认格，别在还没填确认时
           就提交出一句“两次不一致”。确认格回车才真正保存。 */
        pwField.input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); pw2Field.input.focus(); }
        });
        pw2Field.input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') doSetPassword(pwField.input.value, pw2Field.input.value);
        });
        pwRow.appendChild(pwSave);
        b.appendChild(pwRow);
        b.appendChild(el('p', 'td-acct-note',
          '设好密码后，换设备可以直接用邮箱或手机号 + 密码登录，不必等邮件。'));
      }

      var acts = el('div', 'td-acct-actions');
      var out = el('button', 'td-acct-btn2', '退出登录');
      out.type = 'button'; out.setAttribute('data-neutral', '1'); out.setAttribute('data-busy', '1');
      /* renderBody 是在登录请求进行中重画的：新节点没经过 setBusy，
         会短暂变成可点的“退出登录”，点下去等于在登录合并中途退出。
         建出来就按当前 busy 状态定死，别让它闪一下。 */
      out.disabled = busy;
      out.onclick = doSignOut;
      acts.appendChild(out); b.appendChild(acts);
      b.appendChild(el('p', 'td-acct-note', '进度自动保存，换设备登录后接着练。'));
      return;
    }

    if (!SB || !SB.available || !SB.available()) {
      /* 刚打开设置时账号脚本常常还在队列里：先讲“还在加载”，
         等不到再讲“不可用”，不要一上来就判死。 */
      if (navigator.onLine !== false && !sbLoadExpired && (!SB || !SB.available || !SB.available())) {
        setStatus('账号模块还在加载…', 'plain');
        b.appendChild(el('p', 'td-acct-note', '账号脚本还在下载，稍等几秒；做题与进度照常保存，不受影响。'));
        return;
      }
      /* 走到这里必须说清楚“为什么不可用”，三种成因给三个码：
         脚本根本没下来（离线缓存缺文件）/ 脚本下来了但通道没起 / 现在离线。
         统一说一句“暂时不可用”，用户唯一能做的就是关掉面板，等于放弃账号功能。 */
      var why = acctFailure();
      setStatus('登录暂时不可用', 'warn');
      if (why.code === 'E-ACCT-01') {
        b.appendChild(el('p', 'td-acct-note',
          '账号脚本没下载下来（离线缓存里可能缺这个文件）。点下面的按钮重新加载账号模块，做题照常可用。'));
      } else if (why.code === 'E-ACCT-03') {
        b.appendChild(el('p', 'td-acct-note',
          '当前处于离线状态，账号功能需要联网；做题与进度照常保存，不受影响。'));
      } else {
        b.appendChild(el('p', 'td-acct-note',
          '账号模块已下载，但云端通道还没就绪。点下面的按钮重新加载；仍不行就刷新页面，做题照常可用。'));
      }
      var codeLine = el('p', 'td-acct-code', '错误码：');
      codeLine.appendChild(document.createTextNode(why.code + (why.script ? ' · ' + why.script : '')));
      b.appendChild(codeLine);
      if (why.code !== 'E-ACCT-03') {
        var retryRow = el('div', 'td-acct-actions');
        var retryBtn = el('button', 'td-acct-btn2 td-acct-btn--wide', '重新加载账号模块');
        retryBtn.type = 'button';
        retryBtn.onclick = function () { retryAccountModule(retryBtn); };
        retryRow.appendChild(retryBtn);
        b.appendChild(retryRow);
      }
      return;
    }

    /* 两条入口：默认邮箱 / 手机号 + 密码（注册即用，完全不走邮件投递），
       备用邮件链接（邮件能收到的人可以用，点开回站自动登录）。 */
    var seed = pwdEmail || otpEmail;

    if (loginMode === 'reset') {
      var emReset = field('邮箱', 'email', '注册时用的邮箱', 'email');
      if (seed) emReset.input.value = seed;
      ui.email = emReset.input;
      b.appendChild(el('div', 'td-acct-who', '重置密码'));
      b.appendChild(emReset.box);
      var resetRow = el('div', 'td-acct-actions');
      var resetBtn = el('button', 'td-acct-btn2 td-acct-btn--wide td-acct-primary', resetBtnLabel());
      resetBtn.type = 'button'; resetBtn.setAttribute('data-busy', '1');
      if (otpCooldowns.reset > 0) resetBtn.disabled = true;
      ui.otpSendBtn = resetBtn;
      resetBtn.onclick = doSendReset;
      resetRow.appendChild(resetBtn);
      b.appendChild(resetRow);
      emReset.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSendReset(); });
      /* 地址打错了不该被上一条地址的 60 秒冷却锁死；换地址就允许重发。 */
      emReset.input.addEventListener('input', function () {
        otpCooldowns.reset = 0;
        syncOtpSendBtn();
      });
      var backReset = el('button', 'td-acct-linkbtn', '返回登录');
      backReset.type = 'button';
      backReset.onclick = function () { loginMode = 'password'; setError(''); renderBody(); };
      b.appendChild(backReset);
      var resetNote = el('p', 'td-acct-note', '');
      resetNote.appendChild(el('span', 'td-acct-note-line', '重置链接只发到邮箱。'));
      resetNote.appendChild(el('span', 'td-acct-note-line', '手机号账号没有短信重置；'));
      resetNote.appendChild(el('span', 'td-acct-note-line', '如果还处于登录状态，请在设置里改密码。'));
      b.appendChild(resetNote);
      return;
    }

    if (loginMode === 'link') {
      var emLink = field('邮箱', 'email', 'you@example.com', 'email');
      if (seed) emLink.input.value = seed;
      ui.email = emLink.input;
      b.appendChild(el('div', 'td-acct-who', '邮箱链接登录'));
      b.appendChild(emLink.box);
      /* 换了邮箱就不再是“刚给这个地址发过”，按钮回到「发送登录邮件」。 */
      emLink.input.addEventListener('input', function () {
        otpSent = false;
        otpCooldowns.link = 0;
        syncOtpSendBtn();
      });
      var linkRow = el('div', 'td-acct-actions');
      var sendBtn = el('button', 'td-acct-btn2 td-acct-btn--wide td-acct-primary', sendBtnLabel());
      sendBtn.type = 'button';
      sendBtn.setAttribute('data-busy', '1');
      if (otpCooldowns.link > 0) sendBtn.disabled = true;
      sendBtn.onclick = doSendLink;
      ui.otpSendBtn = sendBtn;
      linkRow.appendChild(sendBtn);
      b.appendChild(linkRow);
      emLink.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSendLink(); });
      var back = el('button', 'td-acct-linkbtn', '改用邮箱 / 手机号 + 密码登录');
      back.type = 'button';
      back.onclick = function () { loginMode = 'password'; setError(''); renderBody(); };
      b.appendChild(back);
      var linkNote = el('p', 'td-acct-note', '');
      linkNote.appendChild(el('span', 'td-acct-note-line', '邮件里的按钮只能用一次，几分钟内有效；'));
      linkNote.appendChild(el('span', 'td-acct-note-line', '收不到就去垃圾箱翻一下。'));
      b.appendChild(linkNote);
      return;
    }

    if (loginMode === 'code') {
      var emCode = field('邮箱', 'email', 'you@example.com', 'email');
      if (seed) emCode.input.value = seed;
      ui.email = emCode.input;
      b.appendChild(el('div', 'td-acct-who', '邮箱验证码'));
      b.appendChild(emCode.box);
      /* 换邮箱后旧码失效，也不再等旧地址的冷却。 */
      emCode.input.addEventListener('input', function () {
        /* 只清本地冷却和“已发”提示，不清 otpEmail：改了邮箱但没重发码时，
           doVerifyCode 还要靠它认出“码发给的是旧地址”，给明确的重发提示。 */
        codeSent = false;
        otpCooldowns.code = 0;
        syncOtpSendBtn();
      });

      var sendCode = el('button', 'td-acct-btn2 td-acct-btn--wide', codeBtnLabel());
      sendCode.type = 'button';
      sendCode.setAttribute('data-busy', '1');
      sendCode.setAttribute('data-neutral', '1');
      if (otpCooldowns.code > 0) sendCode.disabled = true;
      sendCode.onclick = doSendCode;
      ui.otpSendBtn = sendCode;
      b.appendChild(sendCode);

      var codeField = field('验证码', 'text', '邮件里的 6 位数字', 'one-time-code');
      codeField.input.inputMode = 'numeric';
      codeField.input.maxLength = 6;
      codeField.input.autocomplete = 'one-time-code';
      ui.code = codeField.input;
      b.appendChild(codeField.box);

      var codeRow = el('div', 'td-acct-actions');
      var verifyBtn = el('button', 'td-acct-btn2 td-acct-btn--wide td-acct-primary', '登录');
      verifyBtn.type = 'button'; verifyBtn.setAttribute('data-busy', '1');
      verifyBtn.onclick = doVerifyCode;
      codeRow.appendChild(verifyBtn);
      b.appendChild(codeRow);

      codeField.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doVerifyCode(); });

      var backPwd = el('button', 'td-acct-linkbtn', '改用邮箱 / 手机号 + 密码登录');
      backPwd.type = 'button';
      backPwd.onclick = function () { loginMode = 'password'; setError(''); renderBody(); };
      b.appendChild(backPwd);
      var otpNote = el('p', 'td-acct-note', '');
      otpNote.appendChild(el('span', 'td-acct-note-line', '验证码就在邮件正文里，有效期 1 小时；'));
      otpNote.appendChild(el('span', 'td-acct-note-line', '收不到先去垃圾箱翻一下。'));
      b.appendChild(otpNote);
      return;
    }

    if (loginMode === 'signup') {
      /* 刚注册完、还等着去邮箱点链接：这时再把注册表摆出来只会引人重复注册。 */
      if (mailWait) { renderMailWait(b); return; }
      /* 手机号注册暂未开放（要短信验证），注册框就只写邮箱：
         摆一个「邮箱或手机号」再弹「暂未开通」等于假入口。 */
      /* 邮箱框必须用 email 类型：手机键盘会切到 @ 键，也不会把首字母自动
         大写（Gmail 一般不分大小写，但自动补成 Tim@ 看着像另一个账号）。 */
      var emSign = field('邮箱', 'email', 'you@example.com', 'email');
      emSign.input.inputMode = 'email';
      emSign.input.autocapitalize = 'none';
      emSign.input.spellcheck = false;
      emSign.input.maxLength = 254;
      if (seed) emSign.input.value = seed;
      ui.email = emSign.input;
      b.appendChild(el('div', 'td-acct-who', '注册新账号'));
      b.appendChild(emSign.box);

      var pwSign = field('设置密码', 'password', '至少 8 位', 'new-password');
      pwSign.input.maxLength = 72;
      ui.pw = pwSign.input;
      b.appendChild(pwSign.box);

      var pwSign2 = field('确认密码', 'password', '再输一次', 'new-password');
      pwSign2.input.maxLength = 72;
      ui.pw2 = pwSign2.input;
      b.appendChild(pwSign2.box);

      /* 人机验证：图形码点一下换一张。注册提交时校验，不通过不发注册请求。 */
      var vWrap = el('div', 'td-acct-verify');
      vWrap.appendChild(el('div', 'td-acct-verify-lab', trText('人机验证')));
      var vRow = el('div', 'td-acct-verify-row');
      var vCanvas = document.createElement('canvas');
      vCanvas.className = 'td-acct-verify-img';
      vCanvas.setAttribute('role', 'img');
      vCanvas.setAttribute('aria-label', trText('图片验证码，点一下换一张'));
      vCanvas.title = trText('看不清？点一下换一张');
      vRow.appendChild(vCanvas);
      var vInput = el('input', 'td-acct-input td-acct-verify-input');
      vInput.type = 'text';
      vInput.placeholder = trText('4 位码');
      /* 图形码输入框没有 <label> 可包（左边是 canvas），placeholder 又不能
         当读屏名称；补一个明确的 aria-label，并把下方防刷说明挂成描述。 */
      vInput.setAttribute('aria-label', trText('人机验证码'));
      vInput.setAttribute('aria-describedby', 'td-acct-verify-hint');
      vInput.setAttribute('aria-required', 'true');
      vInput.maxLength = 6;
      vInput.autocomplete = 'off';
      vInput.autocapitalize = 'characters';
      vInput.spellcheck = false;
      vInput.addEventListener('input', function (e) {
        vInput.value = String(vInput.value || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
        /* 真人打字触发的事件 isTrusted 为 true；脚本直接设 value 再派发 input 是 false。 */
        if (signupGuard && trustedEvent(e)) { signupGuard.scripted = false; signupGuard.sawInput = true; }
        setError('');
      });
      /* 不让脚本/剪贴板一键过闸；手打 4 个字符本来也不费事。 */
      vInput.addEventListener('paste', function (e) { e.preventDefault(); });
      vRow.appendChild(vInput);
      vWrap.appendChild(vRow);
      var vFoot = el('div', 'td-acct-verify-foot');
      var vHint = el('span', 'td-acct-verify-hint', trText('挡住批量注册用，填错会换一张'));
      vHint.id = 'td-acct-verify-hint';
      vFoot.appendChild(vHint);
      var vSwap = el('button', 'td-acct-linkbtn', trText('换一张'));
      vSwap.type = 'button';
      vSwap.onclick = function () { refreshChallenge(); vInput.focus(); };
      vFoot.appendChild(vSwap);
      vWrap.appendChild(vFoot);
      b.appendChild(vWrap);
      /* 注册前的法务告知：协议不是装饰，必须在提交按钮之前可见。
         中英文分开取词；链接在新标签打开，避免把正在填的表单冲掉。 */
      var legal = el('p', 'td-acct-note td-acct-legal', trText('注册即表示同意') + ' ');
      var legalTerms = el('a', '', trText('使用条款'));
      legalTerms.href = 'terms.html'; legalTerms.target = '_blank'; legalTerms.rel = 'noopener';
      var legalPrivacy = el('a', '', trText('隐私说明'));
      legalPrivacy.href = 'privacy.html'; legalPrivacy.target = '_blank'; legalPrivacy.rel = 'noopener';
      legal.appendChild(legalTerms);
      legal.appendChild(document.createTextNode(trText(' 和 ')));
      legal.appendChild(legalPrivacy);
      legal.appendChild(document.createTextNode(trText('。注册后会向该邮箱发送验证邮件；邮箱同时作为同步账号标识，请使用你能长期控制的邮箱。')));
      b.appendChild(legal);
      signupGuard = { code: '', at: 0, input: vInput, canvas: vCanvas, scripted: false, sawInput: false };
      /* 脚本常见的两条路：直接给 value 赋值，或者 sendKeys 前先 setAttribute。
         每隔一帧比对一次，值不是靠可信输入事件进来的就记一笔。 */
      var lastVal = '';
      var guardTimer = setInterval(function () {
        /* 面板关闭或重开注册页后，旧的轮询必须自己停掉；否则每打开一次
           就多一个 250ms 定时器，久了白耗 CPU。 */
        if (!signupGuard || signupGuard.input !== vInput) {
          clearInterval(guardTimer);
          return;
        }
        if (vInput.value !== lastVal) {
          /* 真人敲一个字一定会带一个可信 input 事件；脚本直接赋 value 不会。
             软键盘（iOS）不保证有 keydown，所以只认 input，不认 keydown。 */
          if (!signupGuard.sawInput) signupGuard.scripted = true;
          lastVal = vInput.value;
        }
        signupGuard.sawInput = false;
      }, 250);
      signupGuard.timer = guardTimer;
      refreshChallenge();
      vCanvas.addEventListener('click', function () { refreshChallenge(); vInput.focus(); });

      /* 真人确认：按钮点下去由系统弹指纹/面容/PIN。不支持的设备退回邮箱确认，
         不做硬拦，否则老平板、没配 Hello 的 Windows 会彻底注册不了。 */
      var vHuman = el('div', 'td-acct-human');
      var hBtn = el('button', 'td-acct-btn2 td-acct-human-btn', trText('用指纹 / 面容 / PIN 确认是本人'));
      hBtn.type = 'button';
      /* 中性描边，不能跟下面的「注册并登录」抢成两个蓝色主按钮。 */
      hBtn.setAttribute('data-neutral', '1');
      /* 验证完成后换成一块静态标签：暗色主题里 .td-acct-btn2 有一串 !important，
         再往上叠按钮态只会打架。 */
      var hOk = el('div', 'td-acct-human-ok', '');
      hOk.hidden = true;
      var hHint = el('div', 'td-acct-human-hint', trText('只在本机确认，指纹和面容不会上传，也不保存。'));
      vHuman.appendChild(hBtn);
      vHuman.appendChild(hOk);
      vHuman.appendChild(hHint);
      b.appendChild(vHuman);
      signupGuard.humanBtn = hBtn;
      signupGuard.humanHint = hHint;
      signupGuard.supported = false;
      var paintHuman = function (state) {
        if (state === 'proven') {
          hBtn.hidden = true;
          hOk.hidden = false;
          hOk.textContent = '✓ ' + trText('已验证：这台设备已确认是本人');
          hHint.textContent = trText('10 分钟内有效，不用再按一次。');
        } else if (state === 'unsupported') {
          hBtn.hidden = true;
          hOk.hidden = true;
          hHint.textContent = trText('这台设备没有指纹 / 面容验证，只能走图形码这一层；换成平板或手机更稳妥。');
        } else {
          hBtn.hidden = false;
          hOk.hidden = true;
          hBtn.disabled = false;
          hBtn.textContent = trText('用指纹 / 面容 / PIN 确认是本人');
          hHint.textContent = trText('只在本机确认，指纹和面容不会上传，也不保存。');
        }
      };
      if (humanProof()) paintHuman('proven');
      humanSupported().then(function (ok) {
        signupGuard.supported = ok;
        paintHuman(ok ? (humanProof() ? 'proven' : 'idle') : 'unsupported');
      });
      hBtn.onclick = async function () {
        hBtn.disabled = true;
        hBtn.textContent = trText('等待系统确认…');
        setError('');
        try {
          await proveHuman(readEmail() || pwdEmail);
          paintHuman('proven');
        } catch (err) {
          hBtn.disabled = false;
          hBtn.textContent = trText('用指纹 / 面容 / PIN 确认是本人');
          if (err && err.code === 'human/cancelled') setError(trText('没有确认成功。点按钮后再按一次手指或输入设备密码。'));
          else if (err && err.code === 'human/unsupported') { signupGuard.supported = false; paintHuman('unsupported'); }
          else setError(trText('这台设备没能完成指纹 / 面容确认，可以换一台设备，或稍后再试。'));
        }
      };

      var signRow = el('div', 'td-acct-actions');
      var signBtn = el('button', 'td-acct-btn2 td-acct-btn--wide td-acct-primary', '注册并登录');
      signBtn.type = 'button'; signBtn.setAttribute('data-busy', '1');
      /* capture 阶段先记下这次点击是不是可信事件，onclick 里再判。 */
      signBtn.addEventListener('click', function (e) {
        if (signupGuard) signupGuard.trusted = trustedEvent(e);
      }, true);
      signBtn.onclick = doSignUpPwd;
      signRow.appendChild(signBtn);
      b.appendChild(signRow);

      var backSign = el('button', 'td-acct-linkbtn', '返回登录');
      backSign.type = 'button';
      backSign.onclick = function () { pwdEmail = readEmail() || pwdEmail; loginMode = 'password'; setError(''); renderBody(); };
      b.appendChild(backSign);

      /* 回车顺序：邮箱 → 密码 → 确认密码 → 提交。原来在「设置密码」格一回车
         就提交，确认格还空着，立刻弹“两次输入的密码不一致”，像是用户填错。 */
      emSign.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); pwSign.input.focus(); }
      });
      pwSign.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); pwSign2.input.focus(); }
      });
      pwSign2.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') doSignUpPwd();
      }, true);
      b.appendChild(el('p', 'td-acct-note', '注册后请去邮箱点验证链接；没收到就翻一下垃圾箱。'));
      return;
    }

    /* 标签已经写着「邮箱或手机号」，placeholder 再写一遍是废话；
     这里给一个格式示例，用户一眼知道该填什么样子。 */
    var em = field('邮箱或手机号', 'text', 'you@example.com', 'username');
    /* 这一格同时收邮箱和手机号，不能用 type=email；但 text 在手机上会把
       首字母自动大写，邮箱就登不进去了。统一关掉自动大写和拼写检查。 */
    em.input.autocapitalize = 'none';
    em.input.spellcheck = false;
    /* 这一格同时收邮箱和手机号：email 键盘上数字和 @ 都在，比通用 text
       键盘少一层切换；autocorrect 在 iOS 上独立于 spellcheck，必须一起关，
       否则邮箱前缀会被悄悄改写。回车继续走已有的「邮箱 → 密码」顺序。 */
    em.input.inputMode = 'email';
    em.input.setAttribute('autocorrect', 'off');
    em.input.setAttribute('enterkeyhint', 'next');
    if (seed) em.input.value = seed;
    ui.email = em.input;
    /* “没收到确认邮件？”是绑在上一次提交的邮箱上的。用户把邮箱改掉，
       这条入口和它的冷却就不该继续留着——否则会把确认信发到另一个地址，
       还先被上一个地址的 60 秒冷却挡住。改邮箱即收掉，重新登录再出现。 */
    em.input.addEventListener('input', function () {
      if (!needConfirm) return;
      needConfirm = false;
      confirmCooldown = 0;
      if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
      if (ui && ui.resendConfirmBtn && ui.resendConfirmBtn.parentNode) {
        ui.resendConfirmBtn.parentNode.removeChild(ui.resendConfirmBtn);
        ui.resendConfirmBtn = null;
      }
    });
    b.appendChild(em.box);

    /* 标签就是「密码」，placeholder 再写一遍「密码」是纯噪音，留空。 */
    var pw = field('密码', 'password', '', 'current-password');
    ui.pw = pw.input;
    b.appendChild(pw.box);

    var forgot = el('button', 'td-acct-linkbtn', '忘记密码？');
    forgot.type = 'button';
    forgot.onclick = function () {
      pwdEmail = readEmail() || pwdEmail;
      loginMode = 'reset'; setError(''); renderBody();
    };
    b.appendChild(forgot);

    /* 被“邮箱未确认”挡回来的人，先给一条能自救的路：重发确认信。
       没有这个入口，第一封信丢了就永远进不了账号。 */
    if (needConfirm && SB && SB.resendConfirmation) {
      var resendConfirm = el('button', 'td-acct-linkbtn', '没收到确认邮件？重新发送');
      resendConfirm.type = 'button';
      resendConfirm.setAttribute('data-busy', '1');
      resendConfirm.onclick = doResendConfirm;
      ui.resendConfirmBtn = resendConfirm;
      resendConfirm.textContent = confirmBtnLabel();
      if (confirmCooldown > 0) resendConfirm.disabled = true;
      b.appendChild(resendConfirm);
    }

    var actions = el('div', 'td-acct-actions td-acct-actions--stack');
    var signIn = el('button', 'td-acct-btn2 td-acct-btn--wide td-acct-primary', '登录');
    signIn.type = 'button'; signIn.setAttribute('data-busy', '1');
    signIn.onclick = doSignInPwd;
    actions.appendChild(signIn);

    var signUp = el('button', 'td-acct-btn2 td-acct-btn--wide', '注册新账号');
    signUp.type = 'button'; signUp.setAttribute('data-busy', '1');
    signUp.setAttribute('data-neutral', '1');
    signUp.onclick = function () {
      /* 注册只收邮箱。登录框里填的是手机号时不能把它塞进注册邮箱框，
         否则用户点「注册新账号」第一眼就被告知“邮箱格式不正确”。 */
      var typed = readEmail();
      pwdEmail = looksLikeEmail(typed) ? typed
        : (looksLikeEmail(pwdEmail) ? pwdEmail : '');
      loginMode = 'signup'; setError(''); renderBody();
    };
    actions.appendChild(signUp);
    b.appendChild(actions);

    em.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSignInPwd(); });
    pw.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSignInPwd(); });

    var onlyLink = el('button', 'td-acct-linkbtn', '改用邮箱链接登录');
    onlyLink.type = 'button';
    onlyLink.onclick = function () { loginMode = 'link'; setError(''); renderBody(); };
    b.appendChild(onlyLink);

    /* 验证码入口只在服务端真的能发码时出现（cloud-config 里 otpCode 打开）。 */
    if (SB && SB.codeReady && SB.codeReady()) {
      var toCode = el('button', 'td-acct-linkbtn', '改用邮箱验证码登录');
      toCode.type = 'button';
      toCode.onclick = function () { loginMode = 'code'; setError(''); renderBody(); };
      b.appendChild(toCode);
    }

  }

  /* 注册后的「去邮箱点一下」面板。只讲三件事：信发到哪个地址、去信箱做什么、
     没收到怎么办。倒计时和重发都绑定同一个 60 秒冷却，跟服务端限流对齐。 */
  function renderMailWait(b) {
    var mail = mailWait ? mailWait.mail : '';
    b.appendChild(el('div', 'td-acct-who', trText('去邮箱点一下')));
    b.appendChild(el('p', 'td-acct-note', trText('验证邮件已发送。点开信里的按钮回到本站，就完成注册并自动登录。')));
    var addr = el('div', 'td-acct-mailaddr', mail);
    b.appendChild(addr);
    var steps = el('div', 'td-acct-mailsteps');
    [trText('打开邮箱，找主题是登录链接的信；没看到就翻一下垃圾箱'),
     trText('点信里的按钮，浏览器会回到本站并自动登录'),
     trText('没收到？等倒计时走完可以重发一封')
    ].forEach(function (t, i) {
      steps.appendChild(el('div', 'td-acct-mailstep', (i + 1) + ' · ' + t));
    });
    b.appendChild(steps);

    var resend = el('button', 'td-acct-btn2 td-acct-btn--wide', '');
    resend.type = 'button';
    resend.setAttribute('data-busy', '1');
    resend.onclick = doResendMail;
    var paintResend = function () {
      var left = mailWaitLeft();
      resend.textContent = left > 0
        ? trTpl('{n} 秒后可重发', { n: Math.ceil(left / 1000) })
        : trText('重新发送验证邮件');
      resend.disabled = left > 0;
    };
    paintResend();
    b.appendChild(resend);
    /* 每秒只改这一行字；表单不重建，光标和滚动位置都不动。 */
    var tick = setInterval(function () {
      if (!resend.isConnected) { clearInterval(tick); return; }
      if (!mailWait) { clearInterval(tick); return; }
      paintResend();
    }, 1000);

    var backSign = el('button', 'td-acct-linkbtn', trText('返回登录'));
    backSign.type = 'button';
    backSign.onclick = function () {
      /* 已经点过链接、或干脆不想验证了：回到登录，别把人锁在这个面板里。 */
      var m = mailWait ? mailWait.mail : '';
      mailWaitClear();
      pwdEmail = m || pwdEmail;
      loginMode = 'password';
      setError('');
      renderBody();
    };
    b.appendChild(backSign);
    b.appendChild(el('p', 'td-acct-note', trText('换邮箱重注册：等一天后再注册会重复建号，请直接用原来的邮箱登录。')));
  }

  async function doResendMail() {
    if (busy) return;
    if (!mailWait) return;
    var left = mailWaitLeft();
    if (left > 0) { setError(trTpl('刚发过一封，请等 {n} 秒再重发。', { n: Math.ceil(left / 1000) })); return; }
    if (!SB || !SB.sendMailLink) { setError('登录模块未加载，请刷新页面重试。'); return; }
    try {
      setBusy(true); setError('');
      await SB.sendMailLink(mailWait.mail);
      mailWaitStart(mailWait.mail);
      setStatus(trText('验证邮件已重新发送。'), 'ok');
    } catch (e) {
      /* 429 在这里不是「你点太快」，而是全站这一小时的信发完了；
         笼统写「操作太频繁」会让人反复点，越点越等不到。 */
      if (e && e.code === 'auth/too-many-requests') {
        setError(trText('本站这一小时的验证邮件额度用完了，过一个小时再试；这段时间用邮箱 + 密码照样能登录。'));
      } else setError(friendlyError(e, mailWait.mail));
    } finally {
      setBusy(false);
      renderBody();
    }
  }

  function row(label, desc) {
    var r = el('div', 'td-set-row');
    var left = el('div');
    left.appendChild(el('div', 'td-set-label', label));
    if (desc) left.appendChild(el('div', 'td-set-desc', desc));
    r.appendChild(left);
    return r;
  }

  function renderAppearanceTab() {
    var b = ui.body;
    // 主题（从右下角浮动球收进设置）：读写 theme.js 暴露的单一数据源
    var r0 = row('主题', '淡奶白或暗黑，立即生效并保存。');
    var seg0 = el('div', 'td-set-seg');
    seg0.setAttribute('role', 'group');
    seg0.setAttribute('aria-label', trText('主题'));
    var getTheme = (window.TDGetTheme || function(){ return 'dark'; });
    var curT = getTheme();
    [['light','浅色'],['dark','暗黑']].forEach(function(pair){
      var btn = el('button','',pair[1]);
      btn.type='button';
      if (curT===pair[0]) btn.setAttribute('data-active','1');
      btn.setAttribute('aria-pressed', curT===pair[0] ? 'true' : 'false');
      btn.onclick=function(){
        if (window.TDSetTheme) window.TDSetTheme(pair[0]);
        else { try{localStorage.setItem('tdsat_theme',pair[0])}catch(e){console.warn('保存主题失败',e)} document.documentElement.setAttribute('data-theme',pair[0]); try{onLocalWrite('tdsat_theme')}catch(e){console.warn('同步主题未生效',e)} }
        renderBodyKeepFocus();
      };
      seg0.appendChild(btn);
    });
    r0.appendChild(seg0); b.appendChild(r0);

    var rTint = row('侧栏颜色', '默认白底；换色只影响左侧导航，文字和选中态会自动配深浅。只保存在这台设备。');
    rTint.classList.add('td-tint-set');
    var tintRow = el('div', 'td-tint-row');
    tintRow.setAttribute('role', 'group');
    tintRow.setAttribute('aria-label', trText('侧栏颜色'));
    var curTint = (window.TDGetRailTint ? window.TDGetRailTint() : '');
    var tintEN = false;
    try { tintEN = !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en'); } catch (e) {}
    var tintPresets = [['', '白（默认）'], ['#f4f5f7', '浅灰'], ['#f6f1e7', '米白'], ['#eef4ff', '雾蓝'], ['#12233f', '藏青'], ['#151619', '墨黑']];
    var presetVals = tintPresets.map(function (p) { return p[0]; });
    tintPresets.forEach(function (pair) {
      var dot = el('button', 'td-tint-dot');
      dot.type = 'button';
      dot.title = pair[1];
      dot.setAttribute('aria-label', (tintEN ? 'Sidebar color: ' : '侧栏颜色：') + (tintEN ? trText(pair[1]) : pair[1]));
      dot.setAttribute('aria-pressed', pair[0] === curTint ? 'true' : 'false');
      if (!pair[0]) { dot.setAttribute('data-default', '1'); dot.style.setProperty('--tint', '#ffffff'); }
      else dot.style.setProperty('--tint', pair[0]);
      if (pair[0] === curTint) dot.setAttribute('data-active', '1');
      dot.onclick = function () {
        if (window.TDSetRailTint) window.TDSetRailTint(pair[0]);
        renderBodyKeepFocus();
      };
      tintRow.appendChild(dot);
    });
    /* 选的是预设（藏青/墨黑…）时，取色器不该把自己染成那个预设色、标签也不该写
       「自定义 #12233f」：读起来像自定义色等于预设色。只有真的自定义时才高亮并显示 hex。 */
    var customTint = !!(curTint && presetVals.indexOf(curTint) < 0);
    var pickWrap = el('label', 'td-tint-pickwrap');
    var pick = document.createElement('input');
    pick.type = 'color'; pick.className = 'td-tint-pick';
    pick.value = customTint ? curTint : '#ffffff';
    pick.setAttribute('aria-label', (tintEN ? 'Custom sidebar color' : '自定义侧栏颜色') + (customTint ? ' ' + curTint : ''));
    if (customTint) pickWrap.setAttribute('data-active', '1');
    pick.addEventListener('input', function () {
      if (window.TDSetRailTint) window.TDSetRailTint(pick.value);
    });
    pick.addEventListener('change', function () { renderBodyKeepFocus(); });
    pickWrap.appendChild(pick);
    pickWrap.appendChild(el('span', '', (tintEN ? 'Custom' : '自定义') + (customTint ? ' ' + curTint : '')));
    tintRow.appendChild(pickWrap);
    rTint.appendChild(tintRow); b.appendChild(rTint);

    var r1 = row('字号', '调整全站文字大小，立即生效并保存。');
    var seg = el('div', 'td-set-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', trText('字号'));
    [['small', '小'], ['normal', '标准'], ['large', '大']].forEach(function (pair) {
      var btn = el('button', '', pair[1]);
      btn.type = 'button';
      if (prefs.fontScale === pair[0]) btn.setAttribute('data-active', '1');
      btn.setAttribute('aria-pressed', prefs.fontScale === pair[0] ? 'true' : 'false');
      btn.onclick = function () { prefs.fontScale = pair[0]; savePrefs(); renderBodyKeepFocus(); };
      seg.appendChild(btn);
    });
    r1.appendChild(seg); b.appendChild(r1);

    var r2 = row('紧凑模式', '收紧页面留白，一屏显示更多题目。');
    var sw = el('button', 'td-set-switch');
    sw.type = 'button';
    sw.setAttribute('data-on', prefs.compact ? '1' : '0');
    sw.setAttribute('aria-label', '紧凑模式');
    /* 开关是 button，读屏软件靠 role=switch + aria-checked 才知道它「开/关」，
       只有 data-on 属性对外不可见。 */
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', prefs.compact ? 'true' : 'false');
    sw.onclick = function () { prefs.compact = !prefs.compact; savePrefs(); renderBodyKeepFocus(); };
    r2.appendChild(sw); b.appendChild(r2);

  }

  function renderLanguageTab() {
    var b = ui.body;
    var r = row('语言');
    var seg = el('div', 'td-set-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', trText('语言'));
    var get = (window.TDI18n && window.TDI18n.get) ? window.TDI18n.get : function () { return 'zh'; };
    var cur = get();
    [['zh', '中文'], ['en', 'English']].forEach(function (pair) {
      var btn = el('button', '', pair[1]);
      btn.type = 'button';
      if (cur === pair[0]) btn.setAttribute('data-active', '1');
      btn.setAttribute('aria-pressed', cur === pair[0] ? 'true' : 'false');
      btn.onclick = function () {
        if (window.TDI18n && window.TDI18n.set) window.TDI18n.set(pair[0]);
        else { try { localStorage.setItem('tdsat_lang', pair[0]); } catch (e) { console.warn('保存语言失败', e); } }
        renderBodyKeepFocus();
      };
      seg.appendChild(btn);
    });
    r.appendChild(seg); b.appendChild(r);
    b.appendChild(el('p', 'td-acct-note', '只切换界面文字；题目、讲义原文与你的作答记录不变。'));
  }

  function renderPracticeTab() {
    var b = ui.body;
    var r0 = row('单元练习计算器', '打开后，单元练习答题页也会显示计算器按钮；关闭则只有专项训练、单元抽查与模考可用。');
    var sw = el('button', 'td-set-switch');
    sw.type = 'button';
    sw.setAttribute('data-on', prefs.calcUnit ? '1' : '0');
    sw.setAttribute('aria-label', '单元练习计算器');
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', prefs.calcUnit ? 'true' : 'false');
    sw.onclick = function () {
      prefs.calcUnit = !prefs.calcUnit;
      savePrefs();
      try { window.dispatchEvent(new CustomEvent('td:prefs')); } catch (e) { console.warn('通知计算器设置失败', e); }
      renderBodyKeepFocus();
    };
    r0.appendChild(sw); b.appendChild(r0);

    var advBody = el('div', 'td-adv-body');
    var adv = el('details', 'td-advanced');
    var advSum = el('summary', '', '高级：本机存储、找回与云端钥匙');
    adv.appendChild(advSum); adv.appendChild(advBody);

    /* 本机存储：草稿/笔迹/离线缓存搬进 IndexedDB 与 SW 缓存后，配额按磁盘算
       （几百 MB 起步），不再是 5MB 时代。这里给两件事：一条实时水位
       （应用数据估算 + 浏览器站点配额），一个「一键清理全部缓存」——
       先把草稿尽力搬上云端，再按「草稿 → 笔迹 → 同步基线 → SW 离线缓存」
       一次清空，并把释放量显示在按钮上。答题记录、作答、成绩永远不动。 */
    var EN_UI = langEn();
    var r1 = row(EN_UI ? 'On-device storage' : '本机存储',
      EN_UI ? 'Scratch work, strokes and offline cache share this device\u2019s space. When it fills up, the oldest scratch work is cleared first; back drafts up to the cloud before clearing. Answer records are never touched.'
            : '草稿、笔迹和离线缓存共用本机空间，满了会自动清理旧草稿。清理前先把草稿备份到云端；答题记录不会动。');
    r1.classList.add('td-storage-row');
    function fmtBytes(n) {
      n = Number(n) || 0;
      if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
      if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      /* 字符估算几十字节时显示「49 B」只会让人困惑，统一从 KB 起步。 */
      return n > 0 ? '<1 KB' : '0 KB';
    }
    function escHTML(v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    }
    var usageBar = el('div', 'td-storage-bar', '');
    usageBar.setAttribute('data-level', 'ok');
    usageBar.innerHTML = '<i></i>';
    var usageLine = el('div', 'td-acct-storage-usage', '');
    function updateUsage() {
      var p = (window.TD_BIG && typeof window.TD_BIG.estimate === 'function') ? window.TD_BIG.estimate() : Promise.resolve(null);
      p.then(function (est) {
        var chars = 0;
        try { chars = (window.TD_STORAGE && TD_STORAGE.totalUsage) ? TD_STORAGE.totalUsage() : 0; } catch (e) { }
        var appLine = (EN_UI ? 'App data about <b>' : '应用数据约 <b>') + fmtBytes(chars) + '</b>';
        var browserLine = '';
        var pct = 0;
        if (est && est.usage && est.quota) {
          pct = Math.max(0, Math.min(100, Number(est.usage) / Number(est.quota) * 100));
          var level = pct >= 85 ? 'bad' : (pct >= 60 ? 'warn' : 'ok');
          var levelText = EN_UI
            ? (pct >= 85 ? 'Nearly full \u2014 clear some' : (pct >= 60 ? 'Getting low' : 'Plenty of room'))
            : (pct >= 85 ? '空间紧张，建议清理' : (pct >= 60 ? '余量偏少' : '余量充足'));
          var shownPct = pct > 0 && pct < 1 ? '<1' : String(Math.round(pct));
          browserLine = EN_UI
            ? 'Site using <b>' + fmtBytes(est.usage) + '</b> / ' + fmtBytes(est.quota) + ' (' + shownPct + '%) \u00b7 ' + levelText
            : '站点已用 <b>' + fmtBytes(est.usage) + '</b> / ' + fmtBytes(est.quota) + '（' + shownPct + '%） \u00b7 ' + levelText;
          try {
            usageBar.style.display = '';
            usageBar.setAttribute('data-level', level);
            usageBar.querySelector('i').style.width = Math.max(2, pct) + '%';
          } catch (e5) { }
        } else if (est && est.usage) {
          browserLine = (EN_UI ? 'Site using <b>' : '站点已用 <b>') + fmtBytes(est.usage) + '</b>';
        } else {
          browserLine = EN_UI ? 'Site usage isn\u2019t readable right now' : '站点占用暂时读不到';
        }
        /* 让「到底是哪一层满了」一眼可见：大仓库（IndexedDB）没起来时，
           草稿只能挤 5MB 的 localStorage，那是无底洞，必须显示原因。 */
        try {
          var big = window.TD_BIG;
          if (big && typeof big.enabled === 'function') {
            appLine += EN_UI
              ? (big.enabled() ? ' \u00b7 large store on' : (' \u00b7 large store off' + (big.lastError ? ' (' + escHTML(big.lastError) + ')' : '')))
              : (big.enabled() ? ' · 大仓库已启用' : (' · 大仓库未启用' + (big.lastError ? '（' + escHTML(big.lastError) + '）' : '')));
          }
        } catch (e6) { }
        usageLine.innerHTML = browserLine ? appLine + '<br>' + browserLine : appLine;
        usageLine.title = EN_UI
          ? 'App data is estimated from the current bank and drafts; site usage is the disk quota the browser reports.'
          : '应用数据是按当前题库和草稿估算的字符量；站点占用取浏览器分配的磁盘配额。';
      });
    }
    updateUsage();
    r1.appendChild(usageBar);
    r1.appendChild(usageLine);
    var clean = el('button', 'td-acct-btn2 td-acct-clean', EN_UI ? 'Clear cached files' : '清理缓存（保留答题）');
    clean.type = 'button';
    /* 清缓存不是主操作：做成描边次要按钮，避免和「草稿搬去云端」抢同一个视觉权重。 */
    clean.setAttribute('data-neutral', '1');
    clean.onclick = function () {
      clean.disabled = true;
      clean.textContent = EN_UI ? 'Clearing…' : '正在清理…';
      var p = (window.TD_STORAGE && typeof TD_STORAGE.freeAll === 'function')
        ? TD_STORAGE.freeAll() : Promise.resolve(null);
      p.then(function (r) {
        clean.disabled = false;
        if (!r) { clean.textContent = EN_UI ? 'Storage module not ready — reload and try again' : '清理模块未就绪，刷新页面后再试'; return; }
        var parts = [];
        if (r.freed > 0) parts.push(EN_UI ? 'Freed about ' + fmtBytes(r.freed) + ' of cache' : '已清理约 ' + fmtBytes(r.freed) + ' 缓存');
        else parts.push(EN_UI ? 'No cache to clear' : '没有可清理的缓存');
        if (r.swEntries) parts.push(EN_UI ? 'including ' + r.swEntries + ' offline items' : '含离线缓存 ' + r.swEntries + ' 项');
        if (r.cloud) parts.push(EN_UI ? 'Drafts were backed up first' : '草稿已先备份到云端');
        clean.textContent = parts.join(EN_UI ? ', ' : '，');
        updateUsage();
        /* 离线包刚被清掉：联网时让 SW 在后台把整包悄悄补回来。 */
        try {
          if (navigator.serviceWorker && navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'warm-offline', full: false });
          }
        } catch (e) { }
      }, function () {
        clean.disabled = false;
        clean.textContent = EN_UI ? 'Cleanup failed — try later' : '清理失败，稍后再试';
      });
    };
    r1.appendChild(clean);
    /* 草稿本体其实早就在 Supabase Storage 里了，本机还留 JPEG/矢量/笔迹好几份。
       这个按钮把「云端已存」的题的本地副本清掉，等于把草稿整柜搬去云端。 */
    var move = el('button', 'td-acct-btn2', EN_UI ? 'Move scratch work to cloud' : '草稿搬去云端');
    move.type = 'button';
    move.onclick = function () {
      if (!window.TD_DRAFT_CLOUD || !TD_DRAFT_CLOUD.dropLocalCopies) {
        move.textContent = EN_UI ? 'Cloud move is unavailable right now' : '云端搬家暂时不可用';
        return;
      }
      move.disabled = true;
      move.textContent = EN_UI ? 'Moving…' : '正在搬…';
      TD_DRAFT_CLOUD.dropLocalCopies().then(function (r) {
        move.disabled = false;
        if (!r || r.needLogin) { move.textContent = EN_UI ? 'Sign in first' : '请先登录再搬'; return; }
        move.textContent = r.cleared ? (EN_UI ? 'Moved to cloud' : '已搬上云端') : (EN_UI ? 'No local copy left' : '本机已无副本');
      }, function () { move.disabled = false; move.textContent = EN_UI ? 'Move failed — try later' : '搬家失败，稍后再试'; });
    };
    r1.appendChild(move); r1.appendChild(clean); advBody.appendChild(r1);

    /* 答案找回：云端旧档覆盖 / 浏览器清理数据 / 配额写盘失败之后，
       把本机日志、存档槽、云端上一版备份里的作答「只补不减」地合回主状态。 */
    var rRec = row(EN_UI ? 'Restore my answers' : '找回我的答案', EN_UI ? 'If an older profile or browser cleanup removed progress, fill missing answers back from local backups. Only gaps are filled; existing answers are unchanged.' : '进度被旧档案覆盖或浏览器清理时，从本机备份把缺的作答补回来；只补空缺，不改动已有的答案。');
    var recBtn = el('button', 'td-acct-btn2', EN_UI ? 'Restore now' : '开始找回');
    recBtn.type = 'button';
    recBtn.onclick = function () {
      var res = null;
      try { res = (window.TD_APP && TD_APP.recoverAll) ? TD_APP.recoverAll() : null; } catch (e) { res = null; }
      if (!res) { setStatus(EN_UI ? 'Recovery module not ready — reload and try again' : '找回模块未加载，刷新页面后再试', 'warn'); return; }
      if (res.total) {
        try { if (window.TD_APP && window.TD_APP.save) window.TD_APP.save(); } catch (e) { }
        try { console.info('Recovered answers: journal ' + res.journal + ' · archive ' + res.archive + ' · cloud backup ' + res.cloud); } catch (e) { }
        setStatus(EN_UI ? 'Answers restored from local backups — refresh to see them' : '已从本机备份找回作答，刷新页面即可看到', 'ok');
      } else {
        setStatus(EN_UI ? 'Nothing to restore — this device already has the fullest copy' : '没有可找回的作答，这台设备上的进度已经是最全的一份', 'plain');
      }
    };
    rRec.appendChild(recBtn); advBody.appendChild(rRec);

    /* 04-013：导出的 JSON 必须有导出与导回入口；换机/清缓存后不靠客服。
       之前只画了「导入」，exportLocalBackup 成了只能从控制台摸到的死代码。 */
    var rExp = row(EN_UI ? 'Export local backup' : '导出本机备份', EN_UI ? 'Download the current account\'s answers from this browser as a SAT-Math JSON. Other accounts, sign-in sessions and anonymous credentials are never included.' : '把这台浏览器里「当前账号」的作答下载成 SAT-Math JSON。别的账号、登录会话与匿名凭据不会写进文件。');
    var expBtn = el('button', 'td-acct-btn2', EN_UI ? 'Download backup' : '下载备份');
    expBtn.type = 'button';
    expBtn.setAttribute('data-neutral', '1');
    expBtn.onclick = exportLocalBackup;
    rExp.appendChild(expBtn); advBody.appendChild(rExp);

    var rImp = row(EN_UI ? 'Import a local backup' : '导入本机备份', EN_UI ? 'Choose a SAT-Math JSON exported earlier. Sign-in sessions and anonymous credentials are skipped; refresh after import.' : '选择之前导出的 SAT-Math JSON；会跳过登录会话与匿名凭据，导入后刷新页面生效。');
    var impBtn = el('button', 'td-acct-btn2', EN_UI ? 'Choose backup file' : '选择备份文件');
    impBtn.type = 'button';
    impBtn.setAttribute('data-neutral', '1');
    impBtn.onclick = pickLocalBackup;
    rImp.appendChild(impBtn); advBody.appendChild(rImp);

    /* 云端自动留底：未登录时 answer-cloud.js 会自己建一个匿名档案并上传作答。
       这件事发生前不给开关的话，用户想「就不上云」只能去 GitHub 私有报告；
       隐私说明第 226/230 条写的是同一件事，界面必须有对应入口。 */
    var cloudApi = null;
    try { cloudApi = window.TD_ANSWER_CLOUD || null; } catch (eCloud) { cloudApi = null; }
    var rCloud = row(EN_UI ? 'Automatic cloud backup' : '云端自动留底', '');
    var cloudDesc = el('div', 'td-set-desc', '');
    cloudDesc.setAttribute('aria-live', 'polite');
    var cloudBtn = el('button', 'td-acct-btn2', '');
    cloudBtn.type = 'button';
    cloudBtn.setAttribute('data-neutral', '1');
    function paintCloud() {
      var off = !!(cloudApi && cloudApi.cloudOff && cloudApi.cloudOff());
      cloudDesc.textContent = off
        ? (EN_UI
          ? 'Off. While signed out, answers stay on this device only: no anonymous profile is created and nothing is uploaded. Turn it back on before switching devices or clearing browser data.'
          : '已关闭：未登录时作答只留在这台设备，不再建匿名档案、也不自动上传。换机或清缓存前记得先打开，或用上面的「导出本机备份」。')
        : (EN_UI
          ? 'While signed out, answers are backed up to an anonymous cloud profile with a system-generated email, so a cleared cache or a new device can restore them. Signed-in accounts are unaffected. Turning this off keeps everything local.'
          : '未登录时，作答会备份到一个匿名云端档案（邮箱由程序生成、不发信），清缓存或换设备可找回。已登录账号不受影响；关掉则只留在这台设备。');
      cloudBtn.textContent = off
        ? (EN_UI ? 'Turn on' : '打开自动留底')
        : (EN_UI ? 'Turn off' : '关闭自动留底');
      cloudBtn.disabled = !cloudApi || !cloudApi.setCloudOff;
      cloudBtn.setAttribute('data-on', off ? '0' : '1');
      if (!cloudDesc.parentNode) rCloud.firstChild.appendChild(cloudDesc);
      if (!cloudBtn.parentNode) rCloud.appendChild(cloudBtn);
    }
    cloudBtn.onclick = function () {
      if (!cloudApi || !cloudApi.setCloudOff) { paintCloud(); return; }
      var wantOff = !cloudApi.cloudOff();
      var nowOff = cloudApi.setCloudOff(wantOff);
      paintCloud();
      if (nowOff !== wantOff) {
        setStatus(EN_UI
          ? 'Setting not saved: device storage is not writable. Free up space and try again.'
          : '设置没保存：本机存储不可写，请清出空间后再试。', 'warn');
        return;
      }
      setStatus(nowOff
        ? (EN_UI ? 'Automatic cloud backup is off — answers stay on this device' : '已关闭云端自动留底，作答只留在这台设备')
        : (EN_UI ? 'Automatic cloud backup is on again' : '已重新打开云端自动留底'), nowOff ? 'plain' : 'ok');
    };
    paintCloud();
    advBody.appendChild(rCloud);

    /* 文件夹自动备份原本只有脚本、没有入口：新用户永远选不到目录，
       老用户授权过的目录又无法关闭。这里把它接到「高级」里，并给出关闭权；
       文件只包含本机作答（folder-backup.js 会过滤登录/匿名/云同步键）。 */
    var folderApi = null;
    var folderFinished = false;
    try { folderApi = window.tdsatFolderBackup || null; } catch (eFolder) { folderApi = null; }
    var rFolder = row(EN_UI ? 'Auto-backup to a folder' : '自动备份到文件夹', '');
    var folderDesc = el('div', 'td-set-desc', '');
    folderDesc.setAttribute('aria-live', 'polite');
    var folderActions = el('div', 'td-acct-actions');
    try { folderActions.style.justifyContent = 'flex-start'; } catch (eFolderCss) { }
    var folderChoose = el('button', 'td-acct-btn2', '');
    folderChoose.type = 'button';
    folderChoose.setAttribute('data-neutral', '1');
    var folderOff = el('button', 'td-acct-btn2', '');
    folderOff.type = 'button';
    folderOff.setAttribute('data-neutral', '1');

    function paintFolder() {
      var st = (folderApi && folderApi.state) ? folderApi.state() : null;
      var hasDir = !!(st && st.dir);
      var unsupported = !!(st && st.supported === false);
      var folderPending = !folderApi && !folderFinished && !!document.querySelector('script[src*="folder-backup.js"]');
      folderDesc.textContent = !folderApi
        ? (folderPending
          ? (EN_UI ? 'Loading backup module…' : '正在加载备份模块…')
          : (EN_UI ? 'Backup module did not load. Refresh and try again.' : '备份模块没加载成功，刷新后重试。'))
        : unsupported
          ? (EN_UI ? 'Folder backup needs Chrome or Edge. Safari and Firefox can use “Export local backup” instead.' : '当前浏览器不支持文件夹自动备份；请用 Chrome / Edge，Safari / Firefox 可先用“导出本机备份”。')
          : (st && st.lastError)
            ? st.lastError
            : hasDir
              ? (EN_UI ? 'Backing up to: ' + st.dir + ' · current account only; credentials excluded.' : '正在备份到：' + st.dir + ' · 只写当前账号，不写登录会话或匿名凭据。')
              : (EN_UI ? 'Optional. On Chrome/Edge, pick a synced folder; the current account’s answers are written as JSON after changes. Other accounts and credentials are excluded.' : '可选。Chrome / Edge 选一个同步文件夹，答题后只把当前账号的 JSON 写进去；别的账号、登录会话与匿名凭据不会写入。');
      folderChoose.textContent = hasDir
        ? (EN_UI ? 'Change folder' : '更换文件夹')
        : (EN_UI ? 'Choose folder' : '选择文件夹');
      folderChoose.disabled = !folderApi || unsupported;
      folderOff.textContent = EN_UI ? 'Turn off' : '关闭自动备份';
      folderOff.disabled = !hasDir;
      if (!folderDesc.parentNode) rFolder.firstChild.appendChild(folderDesc);
      if (!folderActions.parentNode) rFolder.appendChild(folderActions);
      if (!folderChoose.parentNode) folderActions.appendChild(folderChoose);
      if (!folderOff.parentNode) folderActions.appendChild(folderOff);
      folderOff.style.display = hasDir ? '' : 'none';
    }

    folderChoose.onclick = function () {
      if (!folderApi || !folderApi.choose) { paintFolder(); return; }
      folderChoose.disabled = true;
      var p = folderApi.choose();
      if (p && p.then) p.then(function () { folderChoose.disabled = false; paintFolder(); }, function () { folderChoose.disabled = false; paintFolder(); });
      else { folderChoose.disabled = false; paintFolder(); }
    };
    folderOff.onclick = function () {
      if (!folderApi || !folderApi.disable) return;
      folderOff.disabled = true;
      var p = folderApi.disable();
      if (p && p.then) p.then(function () { paintFolder(); }, function () { paintFolder(); });
      else paintFolder();
    };
    if (!folderApi) {
      /* folder-backup 不占首屏：设置一打开先预载，用户滚到这一行时已就绪。
         目录选择必须在按钮点击手势里发生，不能等用户点了才异步下载再弹选择器。 */
      if (window.TD_LOAD_APP) {
        window.TD_LOAD_APP('folder-backup.js').then(function (ok) {
          folderFinished = true;
          if (ok) { try { folderApi = window.tdsatFolderBackup || folderApi; } catch (eLoad) { } }
          paintFolder();
        }, function () { folderFinished = true; paintFolder(); });
      }
      setTimeout(function () {
        if (folderFinished) return;
        folderFinished = true;
        try { folderApi = window.tdsatFolderBackup || folderApi; } catch (eWait) { }
        paintFolder();
      }, 10000);
    }
    paintFolder();
    advBody.appendChild(rFolder);

    /* 云端备份：答案包单列一条云通道（WorkBuddy Storage），本机那 ~5MB 不再
       决定答案能存多少；每天另留一份快照，保留最近 12 天。与 Supabase 的账号
       进度互不依赖——一边被覆盖，另一边还在。 */
    var cs = null;
    try { cs = (window.TD_ANSWER_CLOUD && TD_ANSWER_CLOUD.status) ? TD_ANSWER_CLOUD.status() : null; } catch (e) { cs = null; }
    var en = langEn();
    /* 先拿本机云端账号的真实状态，后面判断 needLogin 到底是“另一条通道要登录”还是“真的没登录”。 */
    var an2 = null;
    try { an2 = (window.TD_ANSWER_CLOUD && TD_ANSWER_CLOUD.anonState) ? TD_ANSWER_CLOUD.anonState() : null; } catch (eAn) { an2 = null; }
    var cDesc = en
      ? 'Syncs automatically after every answer — restore on any device.'
      : '每答一题自动上云，换设备也能找回。';
    if (cs && cs.at) {
      var ct = new Date(cs.at);
      var pad2 = function (n) { return n < 10 ? '0' + n : '' + n; };
      var when = pad2(ct.getMonth() + 1) + '-' + pad2(ct.getDate()) + ' ' + pad2(ct.getHours()) + ':' + pad2(ct.getMinutes());
      /* needLogin 不是失败：豆包那条通道要登录，但本机云端账号一直在同步。
         写成“失败”只会让用户以为答案没存上。中英共用一套判断，别再漂移。 */
      var okTxt = cs.ok ? Math.max(1, Math.round(cs.bytes / 1024)) + ' KB'
        : (cs.err === 'needLogin'
          ? ((an2 && an2.ok)
            ? (en ? 'synced via the device cloud account' : '已通过本机云端账号同步')
            : (en ? 'sign-in expired — sign in again' : '登录已失效，请重新登录'))
          : (en ? 'failed: ' + (cs.err || 'unknown') : '失败：' + (cs.err || '未知原因')));
      cDesc = (en ? 'Last backup: ' : '上次备份：') + when + ' · ' + okTxt;
    }
    /* 匿名账号的真实状态比 WorkBuddy 那个「需要登录」更能说明问题：
       开通了就告诉用户会自动同步，没开通就把原因摆出来——别让人以为已经存好了。 */
    if (!(cs && cs.at)) {
      if (an2 && an2.ok) {
        cDesc = en ? 'Cloud account active — syncing automatically.'
          : '云端账号已开通，正在自动同步。';
      } else if (an2 && an2.err) {
        cDesc = (en ? 'Cloud account not ready: ' : '云端账号还没开通：') + an2.err + (en ? ' (retrying automatically)' : '（会自动重试）');
      }
    }
    /* 本机/云端的条数只适合诊断，不再塞进首屏说明；首屏只回答「最近备份成没成」。 */
    var rC = row('云端备份', cDesc);
    /* 这一行按钮多，横排会互相挤：改成「说明在上、按钮在下」，按钮组占满整行。 */
    try { rC.style.flexDirection = 'column'; rC.style.alignItems = 'stretch'; } catch (eRow) { }
    var actsC = el('div', 'td-acct-actions');
    try { actsC.style.justifyContent = 'flex-start'; } catch (eActs) { }
    var cB = el('button', 'td-acct-btn2', '立即备份');
    cB.type = 'button';
    cB.onclick = function () {
      if (!window.TD_ANSWER_CLOUD) { cB.textContent = en ? 'Cloud module not loaded' : '云端模块未加载'; return; }
      /* 匿名/邮箱账号是真正在同步的那条通道；WorkBuddy 那条要豆包登录，
         点它只会得到「请先登录」。这里按实际通道走。 */
      var anonNow = null;
      try { anonNow = TD_ANSWER_CLOUD.anonState ? TD_ANSWER_CLOUD.anonState() : null; } catch (eA) { anonNow = null; }
      var hasSess = false;
      try { hasSess = !!JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (eS) { hasSess = false; }
      if ((anonNow && anonNow.ok) || hasSess) {
        cB.disabled = true; cB.textContent = en ? 'Syncing…' : '正在同步…';
        try { if (window.TDSync && TDSync.notify) TDSync.notify('tdsat_app_v1'); } catch (eN) { }
        setTimeout(function () {
          cB.disabled = false;
          var m = 0;
          try { m = (window.TD_APP && TD_APP.countAnswers) ? TD_APP.countAnswers(TD_APP.state) : 0; } catch (eM) { m = 0; }
          cB.textContent = en ? 'Synced ' + m + ' answers' : '已同步 ' + m + ' 条';
        }, 1500);
        return;
      }
      cB.disabled = true; cB.textContent = en ? 'Backing up…' : '正在备份…';
      TD_ANSWER_CLOUD.backupNow('manual').then(function (r) {
        cB.disabled = false;
        if (r && r.ok) cB.textContent = r.bytes ? (en ? 'Backed up ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB' : '已备份 ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB') : (en ? 'Already up to date' : '已是最新');
        else if (r && r.shrink) cB.textContent = en ? 'Cloud has more answers — kept as is' : '云端已有更全的一份，没有覆盖';
        else if (r && r.needLogin) cB.textContent = en ? 'Sign in first' : '请先登录';
        else if (r && r.empty) cB.textContent = en ? 'No answers yet' : '还没有作答';
        else cB.textContent = en ? 'Backup failed, try later' : '备份失败，稍后再试';
      }, function () { cB.disabled = false; cB.textContent = en ? 'Backup failed, try later' : '备份失败，稍后再试'; });
    };
    var cR = el('button', 'td-acct-link', '从云端恢复');
    cR.type = 'button';
    cR.onclick = function () {
      if (!window.TD_ANSWER_CLOUD) { cR.textContent = en ? 'Cloud module not loaded' : '云端模块未加载'; return; }
      var anonR = null;
      try { anonR = TD_ANSWER_CLOUD.anonState ? TD_ANSWER_CLOUD.anonState() : null; } catch (eAR) { anonR = null; }
      var sessR = false;
      try { sessR = !!JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (eSR) { sessR = false; }
      if ((anonR && anonR.ok) || sessR) {
        cR.disabled = true; cR.textContent = en ? 'Merging…' : '正在合并…';
        var before = 0;
        try { before = TD_APP.countAnswers(TD_APP.state); } catch (eB) { before = 0; }
        try { if (window.TDSync && TDSync.notify) TDSync.notify('tdsat_app_v1'); } catch (eN2) { }
        setTimeout(function () {
          cR.disabled = false;
          var after = 0;
          try { after = TD_APP.countAnswers(TD_APP.state); } catch (eA2) { after = 0; }
          cR.textContent = after > before
            ? (en ? 'Added ' + (after - before) + ' from cloud' : '从云端补回 ' + (after - before) + ' 条')
            : (en ? 'Cloud has nothing newer' : '云端没有更全的一份');
        }, 2500);
        return;
      }
      cR.disabled = true; cR.textContent = en ? 'Reading…' : '正在读取…';
      TD_ANSWER_CLOUD.restore().then(function (r) {
        cR.disabled = false;
        if (r && r.ok && r.n) cR.textContent = en ? 'Restored ' + r.n : '补回 ' + r.n + ' 条';
        else if (r && r.ok) cR.textContent = en ? 'Cloud has nothing newer' : '云端没有更全的一份';
        else if (r && r.needLogin) cR.textContent = en ? 'Sign in first' : '请先登录';
        else cR.textContent = en ? 'Read failed, try later' : '读取失败，稍后再试';
      }, function () { cR.disabled = false; cR.textContent = en ? 'Read failed, try later' : '读取失败，稍后再试'; });
    };
    var retryBtn = null;
    /* 只有真的失败过（有原因）才给重试；刚打开页面还没建号的那几秒不算失败。 */
    if (an2 && !an2.ok && an2.err) {
      var rt = el('button', 'td-acct-link', en ? 'Retry' : '重试');
      retryBtn = rt;
      rt.type = 'button';
      rt.onclick = function () {
        if (rt.disabled) return;
        rt.disabled = true; rt.textContent = en ? 'Retrying…' : '正在重试…';
        Promise.resolve(window.TD_ANSWER_CLOUD && TD_ANSWER_CLOUD.anonBoot ? TD_ANSWER_CLOUD.anonBoot() : { ok: false })
          .then(function (r) {
            if (r && r.ok) { rt.textContent = en ? 'Done' : '已开通'; reloadWhenDiskSettled(null, 0); }
            else { rt.disabled = false; rt.textContent = (en ? 'Still failing: ' : '仍失败：') + ((r && r.err) || '?'); }
          }, function () { rt.disabled = false; rt.textContent = en ? 'Still failing' : '仍失败'; });
      };
    }
    /* 自己手里也留一份：导出成文件，换电脑、换浏览器、甚至云端全挂了都能导回来。 */
    var cE = el('button', 'td-acct-mini', en ? 'Export file' : '导出文件');
    cE.type = 'button';
    cE.onclick = function () {
      if (cE.disabled) return;
      try {
        var pack = { app: 'SAT Math', v: 1, at: new Date().toISOString(), keys: snapshot() || {} };
        var blob = new Blob([JSON.stringify(pack)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        var d = new Date();
        var pad = function (n) { return String(n).length < 2 ? '0' + n : String(n); };
        a.href = url;
        a.download = 'satmath-backup-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { } }, 900);
        cE.textContent = (en ? 'Exported ' : '已导出 ') + Object.keys(pack.keys).length + (en ? ' items' : ' 项');
      } catch (e) { cE.textContent = en ? 'Export failed' : '导出失败'; }
    };
    var cI = el('button', 'td-acct-mini', en ? 'Restore file' : '从文件恢复');
    cI.type = 'button';
    var cFile = document.createElement('input');
    cFile.type = 'file';
    cFile.accept = '.json,application/json';
    cFile.setAttribute('aria-label', en ? 'Choose a JSON backup file' : '选择 JSON 备份文件');
    cFile.style.display = 'none';
    cFile.onchange = function () {
      var f = cFile.files && cFile.files[0];
      if (!f) return;
      cI.textContent = en ? 'Reading…' : '正在读取…';
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var data = JSON.parse(String(rd.result || '{}'));
          var keys = data && data.keys && typeof data.keys === 'object' ? data.keys : null;
          if (!keys && data && typeof data['tdsat_app_v1'] === 'string') keys = data;
          /* 找回页「导出完整备份」是另一种结构：{localStorage, indexedDB} 分段。
             以前这里只认 {keys}，用户从找回页导出的文件在设置里恢复会直接报
             「这个文件读不出答案」——自己的备份救不回自己。两种格式都收。 */
          if (!keys && data && (data.indexedDB || data.localStorage) && typeof data === 'object') {
            keys = {};
            ['localStorage', 'sessionStorage', 'indexedDB'].forEach(function (sec) {
              var bag = data[sec];
              if (!bag || typeof bag !== 'object') return;
              Object.keys(bag).forEach(function (k) {
                if (typeof bag[k] === 'string' && bag[k] && !(k in keys)) keys[k] = bag[k];
              });
            });
          }
          if (!keys) throw new Error('bad file');
          var clean = canon(keys);
          if (!Object.keys(clean).length) throw new Error('empty');
          var merged = mergeLocalWithCloud(clean);
          if (!applyArchive(merged)) throw new Error('write refused');
          /* 作答真正躺在「单题钉子 / 日志 / 影子 / 时间点快照」里，这几类不参与同步，
             canon() 会整段丢掉。只恢复 tdsat_ 快照的话用户看到的是“恢复成功但一道题都没有”。
             把文件里的这些载体补进来（本机已有就不动），再走一次官方找回，只填空白。 */
          try {
            var extras = {};
            Object.keys(keys).forEach(function (k) {
              if (/^tdpin_@@/.test(k) || /^tdsat_snap_/.test(k) || k === 'tdsat_ans_journal_v1' || k === 'tdsat_ans_shadow_v1') extras[k] = keys[k];
            });
            Object.keys(extras).forEach(function (k) {
              try { if (localStorage.getItem(k) == null) localStorage.setItem(k, extras[k]); } catch (eX) { }
            });
            if (window.TD_APP && TD_APP.recoverAll) TD_APP.recoverAll();
            if (window.TD_APP && TD_APP.save) TD_APP.save();
          } catch (eRecover) { console.warn('恢复后补回答题失败', eRecover); }
          cI.textContent = en ? 'Restored' : '已恢复';
          var done = function () { try { location.reload(); } catch (e) { } };
          try {
            if (window.TD_BIG && TD_BIG.flush) TD_BIG.flush().then(done, done);
            else setTimeout(done, 700);
          } catch (eFlush) { setTimeout(done, 700); }
        } catch (e) { cI.textContent = en ? 'Not a backup file' : '这个文件读不出答案'; }
      };
      rd.onerror = function () { cI.textContent = en ? 'Read failed' : '读取失败'; };
      rd.readAsText(f);
    };
    cI.onclick = function () { cFile.click(); };
    actsC.appendChild(cB); actsC.appendChild(cR); actsC.appendChild(cE); actsC.appendChild(cI); actsC.appendChild(cFile);
    /* 重试只在真失败时出现，放行尾，不抢主按钮的位置。 */
    if (retryBtn) actsC.appendChild(retryBtn);
    rC.appendChild(actsC); b.appendChild(rC);

    /* 匿名账号是自动开的，钥匙只存在本机：清一次浏览器数据就等于把云档锁在门外。
       把钥匙摆到面板上，能截图、能一键复制——这是「换设备也找得回」的唯一凭据。 */
    var anon = null;
    try { anon = (window.TD_ANSWER_CLOUD && TD_ANSWER_CLOUD.anonState) ? TD_ANSWER_CLOUD.anonState() : null; } catch (e) { anon = null; }
    if (anon && anon.ok && anon.email) {
      var acc2 = null;
      try { acc2 = JSON.parse(localStorage.getItem('tdsat_anon_acct_v1') || 'null'); } catch (e) { acc2 = null; }
      var pass = (acc2 && acc2.pass) ? String(acc2.pass) : '';
      /* 页面上只给邮箱和掩码：完整密码只留在本机存储和「复制」剪贴板里。
         以前直接把 email / password 印在设置页，截图、投屏、旁边的人都能登录。 */
      var code = pass ? (anon.email + ' / ' + pass) : anon.email;
      var masked = pass ? (anon.email + ' / ••••••••') : anon.email;
      var rK = row(en ? 'Cloud key' : '云端钥匙', (en
        ? 'A cloud account was created automatically — the password is hidden here. Use Copy to put the full key on the clipboard when moving to another device: '
        : '已自动为你开了云端账号，密码不在页面上明文显示。换设备时点「复制」，把完整账号和密码带到新设备登录：') + masked);
      var kC = el('button', 'td-acct-link', en ? 'Copy' : '复制');
      kC.type = 'button';
      kC.onclick = function () {
        var done = function (ok) { kC.textContent = ok ? (en ? 'Copied' : '已复制') : (en ? 'Copy failed' : '复制失败'); };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); });
          } else { done(false); }
        } catch (e) { done(false); }
      };
      var kL = el('button', 'td-acct-link', en ? 'Sign in with it' : '用它登录');
      kL.type = 'button';
      kL.onclick = function () {
        if (kL.disabled) return;
        kL.disabled = true; kL.textContent = en ? 'Signing in…' : '正在登录…';
        var S = window.TDSUPA;
        var px = (S && S.signInPassword) ? Promise.resolve(S.signInPassword(anon.email, (acc2 && acc2.pass) || ''))
          : Promise.reject(new Error('登录模块未加载'));
        px.then(function () { kL.textContent = en ? 'Signed in' : '已登录'; /* 会话也是大键：落盘后再刷，别让用户刷回来又变回未登录。 */ reloadWhenDiskSettled(null, 0); },
          function () { kL.disabled = false; kL.textContent = en ? 'Sign-in failed' : '登录失败'; });
      };
      rK.appendChild(kC); rK.appendChild(kL); advBody.appendChild(rK);
    }
    /* 容量不再是玄学：把「已存多少、还能放多少人」直接写出来。
       答案包是纯文本（一人几十 KB），免费额度就够放上万人；
       真正的天花板从来不是 5MB，而是没人告诉用户还剩多少。 */
    var packKB = 0;
    try {
      var pk = (window.TD_APP && TD_APP.answerPack) ? JSON.stringify(TD_APP.answerPack()) : '';
      packKB = Math.max(0, Math.round(pk.length / 1024));
    } catch (ePack) { packKB = 0; }
    /* 45 KB 是拍脑袋，73 KB 是全题库做满的实测值：宁可低估容量，也不吹。 */
    var capMB = 1000, avgKB = 75;
    var capPeople = Math.floor((capMB * 1024) / Math.max(1, avgKB));
    var capTxt = capPeople >= 10000
      ? (en ? (Math.round(capPeople / 1000) + ',000') : ((Math.round(capPeople / 1000) / 10) + ' 万'))
      : String(capPeople);
    advBody.appendChild(row(en ? 'Cloud capacity' : '云端容量', en
      ? 'This account holds ' + packKB + ' KB. The free plan is 1000 MB — enough for about ' + capTxt + ' people with every question answered (75 KB each, measured). Answers are small text; the old 5 MB ceiling only ever capped drafts on this device.'
      : '这个账号已存 ' + packKB + ' KB。云端免费额度 1000 MB，按「做满全题库」约 75 KB/人（实测 73 KB）估算，能放下约 ' + capTxt + '人的完整作答。答案是小文本，原来那个 5MB 只限制本机草稿，不限制云端。'));
    b.appendChild(adv);
  }

  /* 说明页按当前界面语言直接出整句：节点里混着换行和数字时，
     逐词替换的词典翻不动，英文模式下会剩半句中文。 */
  function langEn() {
    return !!(window.TDI18n && window.TDI18n.get && window.TDI18n.get() === 'en');
  }

  function renderOfflineTab() {
    var b = ui.body;
    var en = langEn();
    b.appendChild(el('p', 'td-acct-note', en
      ? 'Check what is already stored, or download the whole site once so practice, quizzes, practice tests, wrong answers, history and notes still open without a network.'
      : '可以查看已经存了哪些内容，或一次性补全整站离线包；补全后断网也能打开练习、单元抽查、模考、错题、记录和讲义。'));
    var r = row(en ? 'Offline availability' : '离线可用', en
      ? 'Check cached files, fill in missing ones, or download the core site once and keep practicing offline.'
      : '检查已缓存的文件、补齐缺的部分，或一次性补全核心页面离线包，断网也能继续练。');
    var a = el('a', 'td-acct-btn2', en ? 'Open' : '打开离线页');
    a.href = 'offline.html';
    a.style.textDecoration = 'none';
    r.appendChild(a);
    b.appendChild(r);
  }

  function renderAboutTab() {
    var b = ui.body;
    var en = langEn();
    b.appendChild(el('div', 'td-acct-who', 'SAT Math'));
    b.appendChild(el('p', 'td-acct-note', en
      ? 'Practice · Unit Quiz · Wrong Answers · Practice Test'
      : '题目练习 · 单元抽查 · 错题回顾 · 模考'));
    b.appendChild(el('p', 'td-acct-note', en
      ? 'Each signed-in user gets a separate study profile; progress saves and follows automatically.'
      : '登录后每位用户都有独立的学习档案，进度自动保存、自动跟随。'));
    b.appendChild(el('p', 'td-acct-note', en
      ? 'Signing in here is optional — practice, practice tests and on-device progress work without an account; image recognition needs a separate WorkBuddy Cloud sign-in.'
      : '登录完全自愿，不登录也能做题、模考和保存本机进度；图片识别需单独登录 WorkBuddy Cloud。'));
    /* 冒名风险：站名里带 SAT，界面上又有「官方模考」这类内部说法，
       用户容易以为与 College Board 有关系。关于页必须有一句明确否认，
       和 about.html / exam.html 的口径一致。 */
    b.appendChild(el('p', 'td-acct-note td-acct-disclaimer', en
      ? 'Independent practice tool. Not affiliated with or endorsed by College Board; questions and score estimates are not official.'
      : '本站是独立练习工具，与 College Board 无隶属关系、未获其背书，题目与估分都不代表官方。'));
    /* 答题页的浮动意见箱在手机上会压住选项，已隐藏；这里是稳定替代入口。
       feedback-box.js 是 lazy 脚本，不能只在点击时调 window.TDFeedback：
       第一次点「意见反馈」时它还没下载，直接调会静默失败（设置关了、意见箱没开）。 */
    var fbBtn = el('button', 'td-acct-linkbtn', en ? 'Send feedback' : '意见反馈');
    fbBtn.type = 'button';
    function openFeedback() {
      closePanel();
      setTimeout(function () { if (window.TDFeedback) window.TDFeedback.open(); }, 80);
    }
    fbBtn.onclick = function () {
      if (window.TDFeedback) { openFeedback(); return; }
      var load = window.TD_LOAD_APP;
      if (typeof load !== 'function') {
        setStatus('err', en ? 'Feedback could not load. Refresh and try again.' : '意见箱没加载成功，刷新后再试。');
        return;
      }
      fbBtn.disabled = true;
      load('feedback-box.js').then(function (ok) {
        fbBtn.disabled = false;
        if (ok && window.TDFeedback) openFeedback();
        else setStatus('err', en ? 'Feedback could not load. Refresh and try again.' : '意见箱没加载成功，刷新后再试。');
      }, function () {
        fbBtn.disabled = false;
        setStatus('err', en ? 'Feedback could not load. Refresh and try again.' : '意见箱没加载成功，刷新后再试。');
      });
    };
    b.appendChild(fbBtn);
    /* 诊断：构建号 + 本机最近脚本错误，一键复制。
       线上没有错误上报通道，用户报「白屏 / 按钮没反应」时这是唯一的现场；
       TD_ERRLOG 只读 sessionStorage，关标签即清，不外传任何数据。 */
    (function () {
      var log = window.TD_ERRLOG;
      var buildId = (log && log.build) || 'unknown';
      var errs = log && typeof log.count === 'function' ? log.count() : 0;
      var diag = el('div', 'td-acct-diag');
      diag.appendChild(el('p', 'td-acct-note', en
        ? 'Build ' + buildId + (errs ? ' · ' + errs + ' script error(s) on this device' : ' · no script errors on this device')
        : '版本 ' + buildId + (errs ? ' · 本机记录 ' + errs + ' 条脚本错误' : ' · 本机没有脚本错误')));
      if (!log) { b.appendChild(diag); return; }
      var copy = el('button', 'td-acct-linkbtn', en ? 'Copy diagnostics' : '复制诊断信息');
      copy.type = 'button';
      var shown = null;
      function done(ok) {
        /* 失败说明不放顶部状态条：小屏上它会被滚出面板顶边，只剩半行。
           改成紧贴文本框的一句提示，用户看到文本就同时看到怎么带走。 */
        setStatus(ok ? (en ? 'Diagnostics copied — paste it in your bug report' : '诊断信息已复制，可直接粘贴反馈') : '', ok ? 'ok' : 'plain');
      }
      /* 有些浏览器（隐私模式 / 无头环境）两者都拒绝；这时把文本摊开，至少能手动带走。 */
      function reveal(txt) {
        if (shown) return;
        var note = el('p', 'td-acct-note', en
          ? 'This browser blocked automatic copy. Select the text below and copy it manually.'
          : '浏览器拒绝了自动复制，请手动全选下面这段文本复制。');
        /* 顶部状态条这次不显示（小屏会滚出顶边），失败原因挂成 live region 让读屏也能听到。 */
        note.setAttribute('role', 'status');
        diag.appendChild(note);
        shown = document.createElement('textarea');
        shown.className = 'td-acct-diagtext';
        shown.value = txt;
        shown.setAttribute('readonly', '');
        shown.setAttribute('aria-label', en ? 'Diagnostics text' : '诊断信息文本');
        shown.rows = 6;
        diag.appendChild(shown);
      }
      function fallback(txt) {
        try {
          var ta = document.createElement('textarea');
          ta.value = txt;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
          document.body.appendChild(ta);
          ta.select();
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
          document.body.removeChild(ta);
          if (!ok) { reveal(txt); try { shown.focus(); shown.select(); } catch (e5) {} }
          done(!!ok);
        } catch (e3) { reveal(txt); done(false); }
      }
      copy.onclick = function () {
        var txt = '';
        try { txt = log.dump(); } catch (e4) { done(false); return; }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { fallback(txt); });
        } else {
          fallback(txt);
        }
      };
      diag.appendChild(copy);
      b.appendChild(diag);
    })();

    /* 做题页是整屏布局，站点页脚不出现；如果「关于」里再没有法务链接，
       用户从练习界面根本到不了隐私说明/使用条款。这里放一组常驻文本链接，
       和站点页脚同一套页面，不依赖当前页有没有 footer。 */
    var legal = el('div', 'td-acct-legallinks');
    var links = [
      ['about.html', en ? 'About' : '关于本站'],
      ['privacy.html', en ? 'Privacy' : '隐私说明'],
      ['terms.html', en ? 'Terms' : '使用条款'],
      ['licenses.html', en ? 'Licenses & notices' : '许可与声明']
    ];
    links.forEach(function (pair) {
      var a = el('a', '', pair[1]);
      a.href = pair[0];
      legal.appendChild(a);
    });
    var gh = el('a', '', 'GitHub');
    gh.href = 'https://github.com/TimNotCook/SAT-Math';
    gh.target = '_blank';
    gh.rel = 'noopener noreferrer';
    legal.appendChild(gh);
    b.appendChild(legal);
  }

  /* 设置项切换后会 renderBody() 重建面板；如果不把焦点搬回去，
     键盘/读屏用户每次改主题或字号都会掉到页面开头，得重新 Tab 十几下。 */
  function captureBodyFocus() {
    try {
      var a = document.activeElement;
      if (!ui || !ui.body || !a || !ui.body.contains(a)) return null;
      var path = [], n = a;
      while (n && n !== ui.body) {
        var p = n.parentNode;
        if (!p) return null;
        path.unshift(Array.prototype.indexOf.call(p.children, n));
        n = p;
      }
      return n === ui.body ? path : null;
    } catch (e) { return null; }
  }
  function restoreBodyFocus(path) {
    if (!path || !ui || !ui.body) return;
    try {
      var n = ui.body;
      for (var i = 0; i < path.length; i++) {
        n = n.children[path[i]];
        if (!n) return;
      }
      if (n && typeof n.focus === 'function') {
        try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
      }
    } catch (e) { }
  }
  function renderBodyKeepFocus() {
    var path = captureBodyFocus();
    renderBody();
    restoreBodyFocus(path);
  }

  function renderBody() {
    if (!ui) return;
    var b = ui.body;
    b.textContent = '';
    setBtnIcon(ui.btn);
    ui.btn.setAttribute('data-on', user ? '1' : '0');
    var tabs = ui.tabs.querySelectorAll('[data-tab]');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === activeTab;
      if (on) tabs[i].setAttribute('data-active', '1');
      else tabs[i].removeAttribute('data-active');
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      tabs[i].tabIndex = on ? 0 : -1;
    }
    ui.tabPanel.setAttribute('aria-labelledby', 'tdSetTab-' + activeTab);
    if (activeTab === 'account') {
      if (!user) setStatus(expiredNotice
        ? '登录状态已失效（过期或已在别处退出）· 进度仍保留在这台设备'
        : '未登录 · 作答自动备份到云端设备档案', expiredNotice ? 'warn' : 'plain');
      renderAccountTab();
    } else if (activeTab === 'appearance') {
      setStatus('外观偏好自动保存在这台设备', 'plain');
      renderAppearanceTab();
    } else if (activeTab === 'language') {
      setStatus('语言偏好自动保存在这台设备', 'plain');
      renderLanguageTab();
    } else if (activeTab === 'practice') {
      setStatus('练习偏好自动保存在这台设备', 'plain');
      renderPracticeTab();
    } else if (activeTab === 'offline') {
      setStatus('离线缓存保存在这台设备', 'plain');
      renderOfflineTab();
    } else if (activeTab === 'about') {
      setStatus('关于本站、账号与联系方式', 'plain');
      renderAboutTab();
    }
  }

  /* 验证码入口是「探活回来才敢露」的：面板先开、探活后到，这里补一次重画。 */
  document.addEventListener('tdsupa-code-relay', function (ev) {
    if (!ev || !ev.detail || ev.detail.ok !== true) return;
    if (!ui || activeTab !== 'account' || loginMode !== 'password') return;
    var panel = ui.body && ui.body.parentNode;
    if (!panel || !panel.querySelectorAll) return;
    var links = panel.querySelectorAll('.td-acct-linkbtn');
    for (var i = 0; i < links.length; i++) {
      if (links[i].textContent.indexOf('验证码') >= 0) return;
    }
    renderBody();
  });

  function mountButton(btn) {
    function vis(el) {
      if (!el || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      var cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    }
    function host() {
      /* 模考开场/成绩页：页头右侧那排（返回题目练习左边）是唯一在首屏稳定可见的容器。
         先认它，避免 exam-context-tools 在开场被 CSS 藏掉时把齿轮挂成 0×0。 */
      var mockHead = document.querySelector('.mock-head-actions');
      if (vis(mockHead)) return { node: mockHead, cls: 'mock-head-settings', first: true };
      // 顶部导航右侧（site-nav.js 渲染的 .appbar-actions）：列表视图下唯一稳定可见的导航容器。
      // 模考/抽查页：答题开始后整条 #appnav 被藏，若一开始就把齿轮挂进 #appnav，
      // 作答态它就成了无容器的绝对定位残影（实测压在计时器「31:38」上）。
      // 所以考试页一律挂顶栏右侧那排工具（公式参考 / 更多），与状态无关。
      var examCtxNow = document.querySelector('.exam-context-tools');
      if (examCtxNow && document.body.classList.contains('exam-page') && vis(examCtxNow)) {
        return { node: examCtxNow, cls: 'ctx-settings', first: false };
      }
      var bar = document.querySelector('#appnav .appbar-actions');
      /* 列表页这颗容器可能只有一条 hidden 的「退出」链接，量出来是 0×0，
         vis() 会判它不可用，齿轮就 park 到右下角压住最后一张卡。容器还在，
         把齿轮插进去它就有宽度了；只有 display:none（侧栏收起/考试态）才放弃。 */
      var barHost = bar && bar.parentElement;
      if (barHost && barHost.offsetParent !== null && getComputedStyle(barHost).display !== 'none') {
        return { node: bar, cls: 'ctx-settings', first: true };
      }
      // 模考/抽查的 Directions 与作答态：顶栏右侧那一排（公式参考 / 更多）。
      var examCtx = examCtxNow;
      if (vis(examCtx)) return { node: examCtx, cls: 'ctx-settings', first: false };
      // 做题视图：侧栏被冻结规则整块 display:none，入口改挂顶部工具条右侧（Reference / 退出 那一排）。
      var ctx = document.querySelector('.drill-context-right');
      if (vis(ctx)) return { node: ctx, cls: 'ctx-settings', first: true };
      // 模考作答：题号条右侧那一排（Directions / Reference / Calculator / Review / Submit）。
      // 侧栏在 stage-answer 起就被 app.css 的 :has 规则藏掉，这里必须有自己的落点。
      var examTools = document.querySelector('.exam-toolbar-actions');
      if (vis(examTools)) return { node: examTools, cls: 'ctx-settings', first: true };
      // 题目结果页：底部的「返回板块列表 / 继续练习 / 查看错题」那一排。
      var resultActions = document.querySelector('.drill-result-actions');
      if (vis(resultActions)) return { node: resultActions, cls: 'ctx-settings', first: false };
      return null;
    }
    function placeIn(h) {
      if (btn.parentNode !== h.node) {
        if (h.node.firstChild) h.node.insertBefore(btn, h.node.firstChild);
        else h.node.appendChild(btn);
      }
    }
    function parkBottom() {
      try {
        var qv = document.querySelector('#questionView');
        if (qv && !qv.hidden && document.body && document.body.classList.contains('drill-page')) {
          return 'calc(78px + env(safe-area-inset-bottom,0px))';
        }
      } catch (e) {}
      return '14px';
    }
    function park() {
      // 最后一个兜底：既没有侧栏、也没有任何工具条时（如模考检查/交卷/成绩页），
      // 按钮不许「存在但宽 0」——挂回 body 并固定在右下角，切回有宿主的视图时 place() 会自动收回。
      // 浮动态只留 44×44 的齿轮：旧版 70×44 的「设置」文字块在 320 会压住题目卡片，
      // 而且 right:66px 正好落在答题底栏「下一题」上方。
      if (btn.classList.contains('floating-settings')) { btn.style.bottom = parkBottom(); return true; }
      btn.classList.remove('ctx-settings', 'mock-head-settings');
      btn.classList.add('floating-settings');
      btn.style.position = 'fixed'; btn.style.top = 'auto'; btn.style.right = '12px'; btn.style.bottom = parkBottom();
      btn.style.width = '44px'; btn.style.minWidth = '44px'; btn.style.height = '44px';
      btn.style.padding = '0'; btn.style.justifyContent = 'center';
      btn.style.zIndex = 'var(--z-sticky,45)'; btn.style.background = 'var(--paper,#fff)';
      btn.style.borderRadius = '50%';
      btn.style.boxShadow = 'var(--shadow-3,0 8px 24px rgba(18,35,63,.16))';
      if (btn.parentNode !== document.body) document.body.appendChild(btn);
      return true;
    }
    function place() {
      var h = host();
      if (!h) {
        /* 模考开考/成绩等没有工具条的屏：按 Bluebook 把入口固定右上角；
           不 park() 到右下角（会跟计时器/题号条打架）。 */
        if (document.body && document.body.classList.contains('is-mock')) {
          btn.classList.remove('ctx-settings', 'floating-settings', 'mock-head-settings');
          btn.classList.add('floating-settings', 'mock-corner');
          btn.setAttribute('style', 'position:fixed;top:10px;right:16px;z-index:var(--z-sticky,45);display:flex');
          if (btn.parentNode !== document.body) document.body.appendChild(btn);
          return true;
        }
        return park();
      }
      btn.style.display = '';
      if (btn.parentNode !== h.node || btn.classList.contains('floating-settings')) {
        btn.classList.remove('ctx-settings', 'floating-settings', 'mock-head-settings');
        btn.classList.add(h.cls);
        btn.removeAttribute('style');
      } else if (!btn.classList.contains(h.cls)) {
        btn.classList.add(h.cls);
      }
      placeIn(h);
      return true;
    }
    try {
      window.addEventListener('td:settings-host', function () { try { place(); } catch (e) {} });
    } catch (e) {}
    function attach() {
      // 顶部导航栏由 app-ui.js 渲染进 #appnav（内含 .appbar-inner）。
      // 注意：.drill-nav-header 是题号弹层的 header（默认 hidden），不能挂这里。
      var bar = document.querySelector('#appnav .rail-nav') ||
                document.querySelector('.rail-nav') ||
                document.querySelector('#appnav .appbar-inner') ||
                document.querySelector('.appbar-inner') ||
                document.querySelector('#appnav') ||
                document.querySelector('.appbar');
      if (bar && !btn.isConnected) { bar.appendChild(btn); return true; }
      return btn.isConnected;
    }
    if (!place()) {
      if (attach()) { /* 侧栏还没渲染出来时先挂后补 */ }
    }
    // 列表 ⇄ 做题 切换时侧栏会整块隐藏。视图切换已经由下面的 MutationObserver
    // 即时触发 place()，这里只留一个很慢的兜底：旧版每 400ms 强制查一次布局，
    // 在手机上会反复触发布局计算，页面越复杂越容易发涩。5000ms 足够兜住
    // 未覆盖的极端宿主变化，又把常驻开销再压到 1/2.5。
    setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      place();
    }, 5000);
    /* 视图切换是 hidden 属性变化，不是子节点变化；只靠定时器会晚一拍。
       监听视图自身，进入题目/交卷/成绩时立即把按钮收回可见工具条。 */
    var viewObs = new MutationObserver(function () { try { place(); } catch (e) {} });
    viewObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    ['#selectView', '#questionView', '#resultView', '#checkView',
      '#stage-intro', '#stage-answer', '#stage-review', '#stage-submit', '#stage-result'
    ].forEach(function (sel) {
      var v = document.querySelector(sel);
      if (v) viewObs.observe(v, { attributes: true, attributeFilter: ['hidden', 'class'] });
    });
    var obs = new MutationObserver(function () { if (attach()) obs.disconnect(); });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () {
      obs.disconnect();
      place();
    }, 6000);
  }

  /* 另一台设备刚做完题、这台一直开着没动：以前只有刷新/本机再动才会拉。
     页面重新获得焦点或空闲轮询时对一次云端，把别的设备的增量并进来。 */
  var lastPull = 0, pulling = false;
  async function pullCloudIfChanged(force) {
    var A = auth();
    if (!user || !A || saving || busy || pushTimer || pulling) return;
    if (!force && Date.now() - lastPull < 45000) return;
    /* 本机还有没推上去的改动时不拉：合并后立刻可能被本机推送盖掉，也容易打架。 */
    if (localHash() !== prof.lastSynced) return;
    /* 正在考试（本机有未结束的模考会话）时不拉：合并会把别台设备的会话并进
       localStorage，刷新后可能换成本机没做过的卷。 */
    try {
      var liveExam = JSON.parse(localStorage.getItem('tdsat_exam_suite_session_v1') || 'null');
      if (liveExam && liveExam.stage === 'answer' && (+liveExam.endsAt || 0) > Date.now()) return;
    } catch (eExam) {}
    lastPull = Date.now();
    pulling = true;
    try {
      var arch = await A.getArchive();
      var cloud = canon(arch && arch.payload);
      if (!cloud || !Object.keys(cloud).length) return;
      if (hashOf(cloud) === prof.lastSynced) return;
      var merged = mergeLocalWithCloud(cloud);
      if (hashOf(merged) === localHash()) { prof.lastSynced = hashOf(merged); saveProf(); return; }
      if (!applyArchive(merged)) return;
      /* 只在本机与云端完全一致时才记成已同步；否则留待下一次推送把本机独有的部分带上去。 */
      if (hashOf(merged) === hashOf(cloud)) { prof.lastSynced = hashOf(cloud); saveProf(); }
    } catch (ePull2) {
      /* 拉取失败不提示：下一次焦点/轮询会再试。 */
      /* 拉取失败不打扰用户：下一次焦点/轮询会再试。 */
    } finally {
      pulling = false;
    }
  }

  function startAutoSave() {
    setInterval(async function () {
      if (!user || !auth() || saving || busy) return;
      if (localHash() === prof.lastSynced) { pullCloudIfChanged(); return; }
      var ok = await silentPush();
      if (ok) setStatus('进度已自动保存', 'ok');
    }, 10000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { pullCloudIfChanged(true); return; }
      if (!user || !auth() || saving) return;
      if (localHash() === prof.lastSynced) return;
      silentPush();
    });
    window.addEventListener('focus', function () { pullCloudIfChanged(true); });
    window.addEventListener('pagehide', function () {
      if (!user || !auth() || saving) return;
      if (localHash() === prof.lastSynced) return;
      silentPush();
    });
  }

  /* 诊断钩子：合并逻辑（canon / deepMerge / mergeLocalWithCloud）对外只读暴露，
     便于 tools / 单测在无账号环境里验证「坏存档不覆盖好存档」这类不变量。 */
  try {
    window.TD_CLOUD_MERGE = { canon: canon, deepMerge: deepMerge, mergeLocalWithCloud: mergeLocalWithCloud,
      mergeArrays: mergeArrays, itemSig: itemSig, pickAtomic: pickAtomic, ATOMIC_KEYS: ATOMIC_KEYS,
      isPlainPayload: isPlainPayload, applyPayload: applyPayload, applyArchive: applyArchive, applyDraft: applyDraft,
      saveDraft: saveDraft, loadDraft: loadDraft, clearDraft: clearDraft, snapshot: snapshot, localHash: localHash,
      BASE_KEY: BASE_KEY, loadBase: loadBase, saveBase: saveBase, clearBase: clearBase,
      diffTree: diffTree, guestDelta: guestDelta, mergeIntoPayload: mergeIntoPayload,
      /* 账号失败成因判定暴露给测试：这句判断决定用户看到哪个码、有没有自救按钮，
         不能只靠字符串 grep 验证。 */
      acctFailure: acctFailure };
  } catch (e) { console.warn('合并诊断钩子注册失败', e); }

  /* 顶栏保存状态只能给一个入口；登录失效时直接开账户页，别让用户自己找齿轮。
     诊断函数也挂在这里：支持/控制台可以用 TD_ACCOUNT.diag(box) 跑一次网络探测，
     不再是一个只存在于源码里的死函数。 */
  window.TD_ACCOUNT = { open: function (tab) { openPanel(tab || 'account'); }, diag: runCloudDiag };

  function boot() {
    refreshSB();
    loadProf();
    /* 模考只让试题区走英文 Bluebook 口径；站点导航和设置面板继续跟用户界面语言，
       避免点一下「模考」就把整站语言改掉。 */
    exposeNotify();
    var btn = buildUI();
    mountButton(btn);
    renderBody();
    /* cloud 模块有可能在注册 onState 之前就把「已登录」抛过一次，
       这时 onState 收不到首次状态，重置链接回来的面板就没人开。 */
    openRecoveryOnce();
    bindState();
    startAutoSave();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* 会话掉了但本机还有钥匙时，自动静默登回来，不让用户重新找账号。
   原先这里还有一段「把 #tdCloudFail 红条藏掉」的 CSS 注入——红条本身已经删了，
   隐藏它的两层样式（这里 + polish.js）一并清掉，页面里只剩一层。 */
(function () {
  'use strict';
  function sessLive() {
    try {
      var a = JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null');
      if (!a || !a.access) return false;
      var exp = Number(a.expiresAt) || 0;
      return !exp || exp > Date.now() - 60000;
    } catch (e) { return false; }
  }
  function keyAcc() {
    try {
      var a = JSON.parse(localStorage.getItem('tdsat_anon_acct_v1') || 'null');
      return a && a.email && a.pass ? a : null;
    } catch (e) { return null; }
  }
  var tries = 0;
  var t = setInterval(function () {
    try {
      if (sessLive()) { clearInterval(t); return; }
      if (!keyAcc()) { clearInterval(t); return; }
      var A = window.TD_ANSWER_CLOUD;
      if (!A || !A.anonBoot) return;
      tries += 1;
      if (tries > 8) { clearInterval(t); return; }
      A.anonBoot();
    } catch (e) { }
  }, 2500);
})();
