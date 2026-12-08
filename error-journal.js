/* error-journal.js — 本机错误日志（只留在这台设备，不外传）
 *
 * 为什么需要它：用户说「白屏了 / 点了没反应」时，线上没有上报通道，
 * 维护者拿不到任何现场。这里把最近 12 条错误留在 sessionStorage（关标签即清），
 * 「设置 → 关于 → 复制诊断」可一键导出：构建号、浏览器、语言、主题、错误列表。
 *
 * 边界（隐私 + 稳定）：
 *   - 不联网、不上报、不写 IndexedDB；关掉标签页就没了。
 *   - 只记脚本错误与未处理 Promise，不碰作答内容。
 *   - 同一处 4 秒内重复报错只记一条；ResizeObserver 这类平台噪声直接丢。
 *   - 任何一步失败都必须静默——日志本身绝不能把页面弄崩。 */
(function () {
  var KEY = 'tdsat_errlog_v1', MAX = 12;
  var mem = [];

  /* 构建号从本文件自己的 ?v= 读：每页都会 bump_assets 重写，跟着发布走，
     用户报「看到的是旧版」时可以一眼核对。 */
  var build = 'unknown';
  try {
    var cs = document.currentScript;
    var m = cs && /[?&]v=([0-9a-f]{6,})/i.exec(cs.src || '');
    if (m) build = m[1];
  } catch (e) { }

  function read() {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (!raw) return;
      var arr = JSON.parse(raw);
      if (Object.prototype.toString.call(arr) === '[object Array]') mem = arr.slice(-MAX);
    } catch (e) { }
  }
  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(mem.slice(-MAX))); } catch (e) { }
  }
  function noise(msg) {
    return /^Script error\.?$/i.test(msg) ||
      /ResizeObserver loop/i.test(msg) ||
      /^The operation was aborted/i.test(msg);
  }
  function push(kind, msg, src, line) {
    try {
      msg = String(msg == null ? '' : msg).replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!msg || noise(msg)) return;
      var last = mem[mem.length - 1];
      if (last && last.k === kind && last.m === msg && (Date.now() - (last.t || 0)) < 4000) return;
      mem.push({
        t: Date.now(), k: kind, m: msg,
        s: String(src || '').split(/[?#]/)[0].split('/').pop().slice(0, 60),
        l: Number(line) || 0
      });
      if (mem.length > MAX) mem = mem.slice(-MAX);
      save();
    } catch (e) { }
  }

  read();

  /* 捕获阶段能收到 <script>/<link> 的加载失败（target 是元素而不是 window）。 */
  window.addEventListener('error', function (e) {
    try {
      var t = e && e.target;
      if (t && t !== window && t.tagName) {
        var ref = t.src || t.href;
        if (ref) push('res', (t.tagName.toLowerCase()) + ' failed', ref, 0);
        return;
      }
      push('err', (e && e.message) || 'unknown error', e && e.filename, e && e.lineno);
    } catch (err) { }
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    try {
      var r = e && e.reason;
      /* 只取 message；不要把整个 reason 序列化——可能很大，也可能带用户输入。 */
      push('prom', (r && (r.message || r)) || 'unhandled rejection', '', 0);
    } catch (err) { }
  });

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function stamp(t) {
    var d = new Date(t || Date.now());
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  window.TD_ERRLOG = {
    build: build,
    count: function () { return mem.length; },
    list: function () { return mem.slice(); },
    clear: function () { mem = []; save(); },
    /* 纯文本：方便直接粘进聊天窗口，也避免把日志当 HTML 渲染。 */
    dump: function () {
      var lang = 'zh';
      try {
        lang = (window.TDI18n && window.TDI18n.get && window.TDI18n.get()) || localStorage.getItem('tdsat_lang') || 'zh';
      } catch (e) { }
      var out = [
        'SAT Math diagnostics',
        'build: ' + build,
        'when: ' + stamp(),
        'lang: ' + lang,
        'theme: ' + (document.documentElement.getAttribute('data-theme') || '?'),
        'ua: ' + navigator.userAgent,
        'errors: ' + mem.length
      ];
      for (var i = 0; i < mem.length; i++) {
        var x = mem[i];
        out.push('- [' + stamp(x.t) + '] ' + x.k + ' ' + x.m + (x.s ? ' @' + x.s + (x.l ? ':' + x.l : '') : ''));
      }
      return out.join('\n');
    }
  };
})();
