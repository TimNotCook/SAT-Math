/* 首次上云后的「钥匙提示」：告诉用户答案已经在云端、换设备用什么找回。
   独立成文件，由 sw.js 注入页面——不改六个 HTML，也不碰 167KB 的主模块。
   顺带清掉旧版那条「还没有云端账号」的假提示：账号正在建的那几秒它会误报。 */
(function () {
  'use strict';
  if (window.__tdKeyCard) return;
  window.__tdKeyCard = 1;

  var HINT_KEY = 'tdsat_key_hint_v1';
  var ANON_KEY = 'tdsat_anon_acct_v1';
  var ANON_STATE = 'tdsat_anon_state_v1';
  var SESSION_KEY = 'tdsat_auth_v1';
  var APP_KEY = 'tdsat_app_v1';
  var CARD_ID = 'tdKeyCard';

  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function has(k) { try { return !!localStorage.getItem(k); } catch (e) { return false; } }
  function mark(k) { try { localStorage.setItem(k, String(Date.now())); } catch (e) { } }
  function en() { try { return !!(window.TDI18n && TDI18n.get && TDI18n.get() === 'en'); } catch (e) { return false; } }

  function countAnswers() {
    var d = read(APP_KEY);
    if (!d) return 0;
    var n = 0;
    Object.keys(d.sections || {}).forEach(function (s) {
      var sec = d.sections[s] || {};
      Object.keys(sec.answers || {}).forEach(function (q) {
        var a = sec.answers[q];
        var v = a && typeof a === 'object' ? a.v : a;
        if (v != null && String(v).trim()) n += 1;
      });
    });
    return n;
  }

  /* 旧版提示条会说「当前还没有云端账号」，但匿名账号可能已经建好了。
     这里只做一件事：确认已开通就把它撤掉，别让用户以为没备份。 */
  function clearFakeHint() {
    var n = document.getElementById('tdCloudHint');
    if (!n) return;
    var st = read(ANON_STATE), ac = read(ANON_KEY);
    if ((st && st.ok) || (ac && ac.email)) {
      try { n.parentNode.removeChild(n); } catch (e) { }
    }
  }

  function cardText(n, who) {
    var E = en();
    return {
      title: E ? 'Backed up: ' + n + ' answers' : '已自动备份 ' + n + ' 条作答',
      body: E
        ? 'On another device or after clearing browser data, sign in with ' + who + ' to get them back (Settings → Practice).'
        : '换设备或清掉浏览器数据后，用 ' + who + ' 登录就能全找回（设置 → 练习）。',
      copy: E ? 'Copy key' : '复制钥匙',
      file: E ? 'Save a file' : '存成文件',
      copied: E ? 'Copied' : '已复制'
    };
  }

  function showCard(n, acct, mine) {
    if (document.getElementById(CARD_ID)) return;
    var t = cardText(n, (mine && mine.email) || acct.email);
    var d = document.createElement('div');
    d.id = CARD_ID;
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;right:12px;bottom:16px;z-index:9999;background:#fff;color:#0f2744;' +
      'border:1px solid #dbe6f3;max-width:min(360px,calc(100vw - 24px));box-sizing:border-box;padding:12px 14px;border-radius:12px;' +
      'font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;box-shadow:0 10px 28px rgba(15,39,68,.16)';
    d.innerHTML = '<div style="display:flex;gap:8px;align-items:flex-start">' +
      '<div style="flex:1 1 auto">' +
      '<b style="display:block;margin-bottom:2px">' + t.title + '</b>' +
      '<span style="color:#51648a">' + t.body + '</span>' +
      '</div>' +
      '<button type="button" class="td-key-x" aria-label="close" style="background:none;border:0;color:#5b7396;font:inherit;cursor:pointer;padding:0 2px">×</button>' +
      '</div>' +
      '<div style="display:flex;gap:10px;align-items:center;margin-top:9px">' +
      '<button type="button" class="td-key-copy" style="background:#2563eb;color:#fff;border:0;border-radius:999px;padding:6px 14px;font:inherit;cursor:pointer">' + t.copy + '</button>' +
      '<button type="button" class="td-key-go" style="background:none;border:0;color:#2563eb;font:inherit;cursor:pointer">' + t.file + '</button>' +
      '</div>';
    d.querySelector('.td-key-x').addEventListener('click', function () { try { d.parentNode.removeChild(d); } catch (e) { } });
    d.querySelector('.td-key-copy').addEventListener('click', function () {
      var self = this;
      var txt = ((mine && mine.email) || acct.email) + ' / ' + ((acct && acct.pass) || '');
      self.textContent = t.copied;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
      } catch (e) { }
    });
    d.querySelector('.td-key-go').addEventListener('click', function () {
      try { d.parentNode.removeChild(d); } catch (e) { }
      try { location.href = 'drill.html?panel=practice'; } catch (e) { }
    });
    document.body.appendChild(d);
    setTimeout(function () { try { if (d.parentNode) d.parentNode.removeChild(d); } catch (e) { } }, 30000);
  }

  function maybe() {
    clearFakeHint();
    if (has(HINT_KEY)) return;
    if (document.getElementById(CARD_ID)) return;
    var n = countAnswers();
    if (!n || n < 3) return;
    var acct = read(ANON_KEY), mine = read(SESSION_KEY), st = read(ANON_STATE);
    if (!(acct && acct.email) && !(mine && mine.email)) return;
    if (!(st && st.ok) && !(mine && mine.email)) return;
    mark(HINT_KEY);
    showCard(n, acct, mine);
  }

  /* ?panel=practice：点开设置、再切到「练习」，不用用户自己找。 */
  function deepLink() {
    try {
      if (!/[?&]panel=practice/.test(location.search || '')) return;
      setTimeout(function () {
        var i;
        var btns = document.querySelectorAll('button');
        for (i = 0; i < btns.length; i++) {
          if ((btns[i].innerText || '').trim() === '设置') { btns[i].click(); break; }
        }
        setTimeout(function () {
          var tabs = document.querySelectorAll('button, [role="tab"], [data-tab]');
          for (i = 0; i < tabs.length; i++) {
            if ((tabs[i].innerText || '').trim() === '练习') { tabs[i].click(); break; }
          }
        }, 700);
      }, 600);
    } catch (e) { }
  }

  var tick = 0;
  var timer = setInterval(function () {
    tick += 1;
    try { maybe(); } catch (e) { }
    if (tick > 120 || document.getElementById(CARD_ID)) { clearInterval(timer); }
  }, 5000);
  try { setTimeout(function () { try { maybe(); } catch (e) { } }, 2500); } catch (e) { }
  deepLink();
})();
