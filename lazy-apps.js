/* lazy-apps.js — 「点了才用」的业务脚本，别在首屏陪着题库一起下。
 *
 * 目前两块：
 *   · scratch-pad.js（65KB）——草稿板，点「草稿板」按钮才需要
 *   · image-import.js（138KB）——图片识别导入，点「图片识别导入」才需要
 *
 * 它们在页面里写成 <script type="text/plain" data-td-app data-td-lazy src="...">，
 * big-store 的首波注入会跳过，由这里的捕获监听在第一次点击时调 TD_LOAD_APP 拉下来。
 * 加载完成后把这一下点击「补」回去，用户不需要点第二次。
 */
(function (global) {
  var doc = document;

  function load(name) {
    if (global.TD_LOAD_APP) return global.TD_LOAD_APP(name);
    /* 慢网下用户可能在 app-core/TD_LOAD_APP 就绪前就点到按钮；
       旧实现立刻返回 false，用户看到“有按钮但点不开”。等核心加载器最多 5s，
       真没起来再走 fail() 的可见兜底。 */
    return new Promise(function (resolve) {
      var tries = 0;
      (function wait() {
        if (global.TD_LOAD_APP) { resolve(global.TD_LOAD_APP(name)); return; }
        if (++tries >= 50) { resolve(false); return; }
        setTimeout(wait, 100);
      })();
    });
  }

  var failTimer = null;
  function fail(where, name) {
    try {
      console.error('按需脚本没下下来：' + name);
      global.dispatchEvent(new CustomEvent('td:lazy-failed', { detail: { name: name, where: where } }));
    } catch (e) { }
    /* 离线/弱网下脚本没下来时，按钮看起来像“点了没反应”。
       给一个可见、可被读屏读到的兜底提示；只提示，不假装功能可用。 */
    try {
      var en = document.documentElement.lang === 'en' ||
        !!document.querySelector('[data-i18n-en="1"]');
      var msg = where === 'import'
        ? (en ? 'The image-import script did not load. Refresh and try again.'
              : '图片识别脚本没加载成功（网络原因）。刷新一次再试。')
        : where === 'scratch'
          ? (en ? 'The scratch pad did not load. Refresh and try again.'
                : '草稿板没加载成功（网络原因）。刷新一次再试。')
          : (en ? 'The feedback box did not load. Refresh and try again, or use GitHub Issues.'
                : '意见箱没加载成功（网络原因）。刷新一次再试，或到 GitHub Issues 反馈。');
      var d = document.getElementById('tdLazyFail');
      if (!d) {
        d = document.createElement('div');
        d.id = 'tdLazyFail';
        d.setAttribute('role', 'alert');
        d.style.cssText = 'position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));' +
          'transform:translateX(-50%);max-width:min(92vw,520px);padding:10px 14px;border-radius:10px;' +
          'background:rgba(15,35,63,.94);color:#fff;font-size:13px;line-height:1.5;' +
          'z-index:var(--z-toast,80);text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.25);';
        document.body.appendChild(d);
      }
      d.textContent = msg;
      d.hidden = false;
      clearTimeout(failTimer);
      failTimer = setTimeout(function () { d.hidden = true; }, 8000);
    } catch (e) { }
  }

  function hasLazy(name) {
    var all = doc.querySelectorAll('script[data-td-app][data-td-lazy]');
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].getAttribute('src') || '').indexOf(name) >= 0) return true;
    }
    return false;
  }

  /* 慢网下 100KB+ 的脚本要下几秒；只写 dataset 用户看不见，
     按钮看起来还是“点了没反应”。给入口一个 aria-busy + 变淡的按下态。 */
  function busy(el, on) {
    if (!el || !el.style) return;
    try {
      el.style.opacity = on ? '0.55' : '';
      el.style.cursor = on ? 'progress' : '';
      el.setAttribute('aria-busy', on ? 'true' : 'false');
    } catch (e) { }
  }

  /* 草稿板：加载完直接打开，省得用户再点一次。
     只有页面真的挂了 data-td-lazy 的 scratch-pad 才接管——练习页 (drill.html)
     有自己内联的草稿板，这里不能抢它的按钮。 */
  if (hasLazy('scratch-pad.js')) doc.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('#btnScratch') : null;
    if (!btn) return;
    if (global.ScratchPad) return;                 /* 已就绪，交给它自己的监听 */
    e.preventDefault();
    e.stopPropagation();
    if (btn.dataset.tdLoading === '1') return;
    btn.dataset.tdLoading = '1';
    busy(btn, true);
    load('scratch-pad.js').then(function (ok) {
      var b = doc.getElementById('btnScratch');     /* attach 时会克隆按钮，得重新取 */
      if (b) { busy(b, false); delete b.dataset.tdLoading; }
      delete btn.dataset.tdLoading;
      if (!ok) { fail('scratch', 'scratch-pad.js'); return; }
      /* scratch-pad.js 的 autoAttach 也是 setTimeout(0)；慢网/忙主线程时
         脚本 onload 可能先于 autoAttach 完成。这里主动 attach，再最多等 5s，
         避免「脚本下完了但按钮还是点不开」。 */
      var tries = 0;
      function startOpen() {
        (function openScratch() {
          var pad = global.ScratchPad;
          var b2 = doc.getElementById('btnScratch');
          try {
            var inst = pad && (pad.instance || (b2 ? pad.attach(b2) : null));
            if (inst && inst.toggle) { inst.toggle(); return; }
          } catch (err) { }
          if (++tries < 50) setTimeout(openScratch, 100);
        })();
      }
      /* 草稿图片/笔迹启动时不再全罐进内存（big-store 2026-12-23）：点开草稿板前把
         本机草稿按需读回来，读完再挂载打开，草稿还是原来那张。 */
      var hp = (global.TD_BIG && typeof global.TD_BIG.hydrateRegen === 'function') ? global.TD_BIG.hydrateRegen() : null;
      if (hp && typeof hp.then === 'function') hp.then(startOpen, startOpen); else startOpen();
    });
  }, true);

  /* 图片识别导入：加载完把点击补到按钮上，image-import 自己的监听会展开面板 */
  if (hasLazy('image-import.js')) doc.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var entry = t.closest('#btnImgImport, [data-open-import]');
    if (!entry) return;
    if (global.TD_IMG_IMPORT) return;              /* 已就绪，走原逻辑 */
    e.preventDefault();
    e.stopPropagation();
    if (entry.dataset.tdLoading === '1') return;
    entry.dataset.tdLoading = '1';
    busy(entry, true);
    load('image-import.js').then(function (ok) {
      busy(entry, false);
      delete entry.dataset.tdLoading;
      if (!ok) { fail('import', 'image-import.js'); return; }
      var btn = doc.getElementById('btnImgImport');
      if (btn) { try { btn.click(); } catch (err) { } }
    });
  }, true);

  /* 文件夹备份：只在设置里点开时才需要，但老用户可能已经选过目录、
     页面打开后会自动备份。先不占首屏，空闲 8 秒后再补载；设置一打开
     会提前触发，不会等到用户点按钮才下载（目录选择必须保留点击手势）。 */
  if (hasLazy('folder-backup.js')) {
    setTimeout(function () {
      if (!global.tdsatFolderBackup) load('folder-backup.js');
    }, 8000);
  }

  /* 意见箱：入口在页脚和设置面板（site-chrome 注入的 data-td-feedback-open），
     脚本 8KB(gzip) 只在真点开时才下。加载完把这一下点击补回去。 */
  if (hasLazy('feedback-box.js')) {
    var fbReady = false, fbPending = null, fbWantOpen = false;
    /* 待发队列需要“下次打开自动重试”，但意见箱脚本本身是懒加载的：
       只靠点击会永远不重试。空闲时先看本机队列，只有真有没发出去的文字
       才加载 8KB 脚本；没有队列的页面仍然一个字节都不多下。 */
    function flushFbWantOpen() {
      if (!fbWantOpen) return;
      if (!fbReady || !global.TDFeedback || !global.TDFeedback.open) { fbWantOpen = false; return; }
      fbWantOpen = false;
      try { global.TDFeedback.open(); } catch (e) { }
    }
    function preloadQueued() {
      var hasQueued = false;
      try {
        var raw = localStorage.getItem('tdsat_fb_queue_v1');
        var arr = raw ? JSON.parse(raw) : [];
        hasQueued = Array.isArray(arr) && arr.length > 0;
      } catch (e) { hasQueued = false; }
      if (!hasQueued || fbReady || fbPending) return;
      fbPending = load('feedback-box.js').then(function (ok) {
        fbPending = null;
        if (ok) { fbReady = true; flushFbWantOpen(); }
        else fbWantOpen = false;
        return ok;
      }, function () { fbPending = null; fbWantOpen = false; return false; });
    }
    /* 用户反馈「意见箱很卡+反应很慢」：本机首开实测 50ms，慢在弱网首点才去下
       10KB(gzip) 脚本，点完要等下载。页面 load 后空闲时预取，首点不再等网络；
       没有意见箱脚本的静态页不会多下一个字节。 */
    function preloadIdle() {
      if (fbReady || fbPending) return;
      fbPending = load('feedback-box.js').then(function (ok) {
        fbPending = null;
        if (ok) { fbReady = true; flushFbWantOpen(); }
        else fbWantOpen = false;
        return ok;
      }, function () { fbPending = null; fbWantOpen = false; return false; });
    }
    /* 2026-12-23：首题后 1.5 秒就预取意见箱会跟答题抢 CPU（实测 6x 降速下 46ms
       主线程 + 样式重算）。改为鼠标/手指靠近或按下入口时才预取，再留一个 12 秒
       兜底；用户真点开时仍会立刻下载并自动补开面板。 */
    var fbIntentBound = false;
    function fbIntent() {
      if (fbIntentBound) return;
      fbIntentBound = true;
      function hit(e) {
        var t = e && e.target;
        if (t && t.closest && t.closest('[data-td-feedback-open]')) preloadIdle();
      }
      ['mouseover', 'mousedown', 'touchstart', 'keydown'].forEach(function (ev) {
        try { window.addEventListener(ev, hit, { passive: true, capture: true }); } catch (eEv) { }
      });
    }
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('[data-td-feedback-open]')) fbIntent();
    }, true);
    fbIntent();
    setTimeout(function () {
      if (global.requestIdleCallback) global.requestIdleCallback(preloadIdle, { timeout: 4000 });
      else preloadIdle();
    }, 12000);
    setTimeout(preloadQueued, 8000);
    doc.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var entry = t.closest('[data-td-feedback-open]');
      if (!entry) return;
      if (fbReady) return;                     /* 已就绪，交给它自己的 document 监听 */
      e.preventDefault();
      e.stopPropagation();
      if (fbPending) {
        /* 预取/队列加载正在下载脚本：记下这次点击，下载完成后补开面板，
           不再把「正在下载期间的第一下点击」吞掉。 */
        fbWantOpen = true;
        return;
      }
      busy(entry, true);
      fbWantOpen = true;
      fbPending = load('feedback-box.js').then(function (ok) {
        fbPending = null;
        busy(entry, false);
        if (!ok) {
          fbWantOpen = false;
          fail('feedback', 'feedback-box.js');
          /* 脚本没下来时不能把点击吞掉：页脚入口本来就是 GitHub Issues 的
             真链接，直接按原链接跳过去，至少让用户还能反馈。 */
          var href = entry.getAttribute('href') ||
            (entry.closest && entry.closest('a') && entry.closest('a').getAttribute('href')) ||
            'https://github.com/TimNotCook/SAT-Math/issues';
          try { global.location.assign(href); } catch (err) { }
          return;
        }
        fbReady = true;
        /* 直接调 TDFeedback.open()，不重新模拟点击：既避免页脚重绘找不到旧节点，
           也避免模拟 click 再触发顶栏链接新标签页跳转。 */
        flushFbWantOpen();
      });
    }, true);
  }
})(window);
