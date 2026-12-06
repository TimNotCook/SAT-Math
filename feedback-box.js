/* TD SAT Math · 意见箱
 *
 * 右下角一颗盒子按钮，点开写两句，直接发走。
 * 文字走 ntfy.sh 的匿名 topic（不用登录、不用账号），站长定时去读。
 * 意见箱只收文字：截图请先打码，再发到 GitHub Issues（公开可见）。
 *
 * 为什么文字不走 Supabase：站点只有 anon publishable key，建表和建桶都要
 * service key；文字用匿名可写的公共 topic，不需要用户登录。
 *
 * 发不出去不丢：先进 localStorage 队列，下次打开任意页面自动重试。
 */
(function () {
  'use strict';

  var TOPIC = 'satmath-fb-9k4x7m2q';
  var ENDPOINT = 'https://ntfy.sh/';
  var QKEY = 'tdsat_fb_queue_v1';
  var QBUDGET = 256 * 1024; /* 文字队列上限，超了先丢最老的几条 */
  var QMAX = 20;

  function T(zh, en) {
    var lang = '';
    try { lang = localStorage.getItem('tdsat_lang') || ''; } catch (e) { }
    return /^en/.test((lang || document.documentElement.lang || '').toLowerCase()) ? en : zh;
  }

  /* 模考页是整屏考场，不挂浮动按钮；但开场页的法律入口需要一个能打开的面板，
     所以脚本仍然初始化，只是把按钮藏起来。 */
  var MOCK = /[?&]mode=mock(?:&|$)/.test(location.search) ||
    !!(document.body && document.body.classList.contains('is-mock'));
  if (document.getElementById('fbBox')) return;

  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>' +
    '<path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>' +
    '</svg>';

  /* ── 队列 ─────────────────────────────────────────── */
  function readQueue() {
    try {
      var raw = localStorage.getItem(QKEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      /* 旧版本可能留下带截图字段的条目：只保留还能发的文字，截图直接丢。 */
      return arr.filter(function (it) {
        return it && typeof it.text === 'string' && it.text.trim();
      });
    } catch (e) { return []; }
  }
  function writeQueue(arr) {
    try {
      arr = arr.slice(-QMAX);
      var s = JSON.stringify(arr);
      while (s.length > QBUDGET && arr.length > 1) {
        arr = arr.slice(1);
        s = JSON.stringify(arr);
      }
      localStorage.setItem(QKEY, s);
      return true;
    } catch (e) { return false; }
  }
  function enqueue(item) {
    var arr = readQueue();
    arr.push(item);
    return writeQueue(arr);
  }
  function dropItem(id) {
    writeQueue(readQueue().filter(function (x) { return x.id !== id; }));
  }

  /* ── 投递 ─────────────────────────────────────────── */
  function deliver(item) {
    var payload = JSON.stringify({
      kind: 'satmath-feedback',
      v: 2,
      at: item.at,
      page: item.page,
      text: item.text
    });
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 12000) : 0;
    var opt = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: TOPIC,
        message: payload,
        title: 'SAT Math 反馈',
        tags: ['inbox_tray'],
        priority: 3
      })
    };
    if (ctl) opt.signal = ctl.signal;
    return fetch(ENDPOINT, opt).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('post ' + r.status);
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function flush() {
    var arr = readQueue();
    if (!arr.length) return Promise.resolve();
    var p = Promise.resolve();
    arr.forEach(function (it) {
      p = p.then(function () {
        return deliver(it).then(function () { dropItem(it.id); }).catch(function () { });
      });
    });
    return p;
  }

  /* ── UI ───────────────────────────────────────────── */
  var busy = false;
  var btn, panel, textarea, statusEl, sendEl, lastFocus = null;

  function subHTML() {
    return T('匿名，不用登录。文字走公开频道，别人也能读到，别写个人信息；截图请先打码，发到 ', 'Anonymous. Text goes to a public channel others can read — no personal details. For screenshots, mask personal info and post at ') +
      '<a href="https://github.com/TimNotCook/SAT-Math/issues" target="_blank" rel="noopener noreferrer">GitHub Issues</a>' + T('（公开可见）。', ' (public). ') +
      '<a href="privacy.html" target="_blank" rel="noopener noreferrer">' + T('隐私说明', 'Privacy') + '</a>';
  }

  function applyCopy() {
    if (!panel) return;
    btn.title = T('意见箱', 'Feedback');
    btn.setAttribute('aria-label', T('意见箱：写下问题或建议', 'Feedback box'));
    var title = panel.querySelector('#fbTitle');
    if (title) title.textContent = T('意见箱', 'Feedback');
    var sub = panel.querySelector('.fb-sub');
    if (sub) sub.innerHTML = subHTML();
    var x = panel.querySelector('.fb-x');
    if (x) x.setAttribute('aria-label', T('关闭', 'Close'));
    if (textarea) {
      textarea.setAttribute('aria-label', T('意见内容', 'Feedback text'));
      textarea.setAttribute('placeholder', T('哪里别扭、哪里卡住、哪里丑，写在这儿。', 'Anything off — layout, wording, a bug.'));
    }
    if (sendEl) sendEl.textContent = T('发送', 'Send');
  }

  function build() {
    btn = document.createElement('button');
    btn.id = 'fbBox';
    btn.type = 'button';
    btn.title = T('意见箱', 'Feedback');
    btn.setAttribute('aria-label', T('意见箱：写下问题或建议', 'Feedback box'));
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'fbPanel');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ICON;
    /* 样式表是异步的。未样式化时按钮/面板会以普通流插入页面（面板整块可见），
       等 CSS 到位再变成 fixed，实测把正文推上推下（CLS 0.23）。
       先用内联 display:none 钉住，确认 CSS 的 fixed 生效后再放出来。 */
    btn.style.display = 'none';
    document.body.appendChild(btn);

    panel = document.createElement('div');
    panel.id = 'fbPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'fbTitle');
    panel.innerHTML =
      '<div class="fb-head">' +
        '<div><div class="fb-title" id="fbTitle">' + T('意见箱', 'Feedback') + '</div>' +
'<div class="fb-sub">' + subHTML() + '</div></div>' +
        '<button class="fb-x" type="button" aria-label="' + T('关闭', 'Close') + '">✕</button>' +
      '</div>' +
      '<textarea class="fb-text" maxlength="1200" aria-label="' + T('意见内容', 'Feedback text') + '" placeholder="' +
        T('哪里别扭、哪里卡住、哪里丑，写在这儿。', 'Anything off — layout, wording, a bug.') +
      '"></textarea>' +
      '<div class="fb-foot">' +
        '<button class="fb-send" type="button">' + T('发送', 'Send') + '</button></div>' +
      '<div class="fb-status" role="status" aria-live="polite"></div>';
    panel.style.display = 'none';
    document.body.appendChild(panel);

    var revealed = false, revealTries = 0;
    function reveal(force) {
      if (revealed) return;
      if (!force) {
        var bp = '', pp = '';
        try { bp = getComputedStyle(btn).position; pp = getComputedStyle(panel).position; } catch (e) { }
        /* 样式慢到 6 秒以上时不能永久消失：宽限到 30 秒，并订阅样式就绪事件。
           CSS 彻底没来时宁可不显示，也不把未样式化面板塞进正文。 */
        if ((bp !== 'fixed' || pp !== 'fixed') && ++revealTries <= 375) { setTimeout(reveal, 80); return; }
        if (bp !== 'fixed' || pp !== 'fixed') return;
      }
      revealed = true;
      btn.style.display = MOCK ? 'none' : '';
      panel.style.display = '';
    }
    reveal();
    /* 样式在 30 秒宽限之后才到（弱网/CDN 抖动）时，靠这个事件补一次显示；
       否则按钮会一直停在 display:none。 */
    window.addEventListener('td:styles-ready', function () {
      if (revealed) return;
      revealTries = 0;
      reveal();
    });

    textarea = panel.querySelector('.fb-text');
    statusEl = panel.querySelector('.fb-status');
    sendEl = panel.querySelector('.fb-send');

    btn.addEventListener('click', open);
    panel.querySelector('.fb-x').addEventListener('click', close);
    sendEl.addEventListener('click', submit);
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('keydown', function (e) {
      if (panel.getAttribute('data-open') !== '1') return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(
        panel.querySelectorAll('button, textarea, input, a[href], [tabindex]:not([tabindex="-1"])'),
        function (n) { return !n.disabled && n.getClientRects().length > 0; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      var inside = !!(a && panel.contains(a));
      if (e.shiftKey && (!inside || a === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || a === last)) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (panel.getAttribute('data-open') === '1' && !panel.contains(e.target) && !btn.contains(e.target) &&
          !(e.target.closest && e.target.closest('[data-td-feedback-open]'))) close();
    });

    applyCopy();
    flush();
  }

  function open() {
    if (!panel) ready();
    /* 面板可能还在等样式放行；从设置/模考法务入口直接点开时不能是 display:none。 */
    try { if (panel && getComputedStyle(panel).position === 'fixed') { panel.style.display = ''; btn.style.display = MOCK ? 'none' : ''; } } catch (e) { }
    try {
      if (window.TD_UI) {
        if (!open._bound) { TD_UI.onOther('fb', close); open._bound = true; }
        TD_UI.announce('fb');
      } else {
        window.dispatchEvent(new CustomEvent('td:one-layer', { detail: { id: 'fb' } }));
      }
    } catch (e) { }
    try { lastFocus = document.activeElement; } catch (e) { lastFocus = null; }
    panel.setAttribute('data-open', '1');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    document.body.classList.add('fb-open');
    setTimeout(function () { textarea.focus(); }, 60);
  }
  function close() {
    if (!panel || panel.getAttribute('data-open') !== '1') return;
    panel.removeAttribute('data-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('fb-open');
    try { (lastFocus && lastFocus.focus) ? lastFocus.focus() : btn.focus(); } catch (e) { }
  }
  window.addEventListener('td:one-layer', function (e) {
    var id = e.detail && typeof e.detail === 'object' ? e.detail.id : e.detail;
    if (id !== 'fb' && panel && panel.getAttribute('data-open') === '1') close();
  });

  function setStatus(kind, msg) {
    statusEl.setAttribute('data-kind', kind);
    statusEl.textContent = msg;
  }

  function submit() {
    if (busy) return;
    var text = (textarea.value || '').trim();
    if (!text) {
      setStatus('err', T('写点什么再发。', 'Write something first.'));
      textarea.focus();
      return;
    }
    busy = true;
    sendEl.disabled = true;
    setStatus('busy', T('正在发送…', 'Sending…'));

    var item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
      page: location.pathname.split('/').pop() || 'index.html',
      text: text
    };

    deliver(item).then(function () {
      busy = false;
      sendEl.disabled = false;
      setStatus('ok', T('收到了，谢谢。', 'Got it — thank you.'));
      textarea.value = '';
      setTimeout(close, 1200);
    }).catch(function () {
      var saved = enqueue(item);
      busy = false;
      sendEl.disabled = false;
      /* 本机存储也可能满/被禁；写不进去时绝不能还说“已存在本机”。 */
      setStatus('err', saved
        ? T('没发出去，已存在本机，下次打开会自动再试。', 'Could not send. Saved locally and will retry automatically.')
        : T('没发出去，本机存储也写不进；请复制这段文字发到 GitHub Issues。', 'Could not send, and local storage is unavailable. Copy the text to GitHub Issues instead.'));
      if (saved) textarea.value = '';
    });
  }

  function ready() {
    build();
    if (document.querySelector('.drill-footer')) document.body.classList.add('has-drill-foot');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }

  window.addEventListener('td-lang-change', applyCopy);

  /* 设置 → 关于 里的「意见反馈」用它开面板；答题页隐藏浮动按钮后仍有入口。 */
  window.TDFeedback = { open: open, close: close };
})();
