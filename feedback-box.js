/* TD SAT Math · 意见箱
 *
 * 页脚/设置/模考法务行点开，写两句、能附一张图，直接发走。
 * 文字走 ntfy.sh 的匿名 topic（不用登录、不用账号），站长定时去读。
 * 附图走同一条消息的附件通道：正文在 Message 头，图是 body。
 * ntfy 的消息只留 12 小时，所以同一份内容还会写一行进本站 Supabase 的
 * feedback 表（anon 只写，最近 30 天可读），巡检不再受缓存窗口限制。
 *
 * 为什么不上 Supabase Storage：站点只有 anon publishable key，建桶要 service key。
 * 图在本地 canvas 重画一遍再发：顺便削掉 EXIF（含拍摄地点），也压到 2.6MB 以内。
 * 附件在公共频道上，谁都能取，服务端约 3 小时自动删；界面里如实写出来了。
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
  var MAX_EDGE = 1600;      /* 长边像素：够看清界面问题，又不至于把流量吃光 */
  var MAX_BYTES = 2600 * 1024;

  function T(zh, en) {
    var lang = '';
    try { lang = localStorage.getItem('tdsat_lang') || ''; } catch (e) { }
    return /^en/.test((lang || document.documentElement.lang || '').toLowerCase()) ? en : zh;
  }

  /* 整站只留导航一层浮层：没有常驻浮动按钮，面板由页脚 / 设置 / 模考法务行的
     [data-td-feedback-open] 触发。 */
  if (document.getElementById('fbPanel')) return;

  var CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>' +
    '</svg>';

  /* ── 队列 ─────────────────────────────────────────── */
  /* 队列是旧版本留下的本机数据：字段可能带 image/base64、文本可能超长。
     投递前一律重新归一，绝不让历史字段决定走文字还是附件通道。 */
  var MAX_TEXT = 1200;
  function legacyId(text, at, page) {
    var s = String(at || '') + '|' + String(page || '') + '|' + String(text || '');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'legacy-' + (h >>> 0).toString(36);
  }
  function cleanItem(it) {
    if (!it || typeof it !== 'object' || Array.isArray(it) || typeof it.text !== 'string') return null;
    var text = it.text.trim().slice(0, MAX_TEXT);
    if (!text) return null;
    var at = (typeof it.at === 'string' && /^[0-9T:+.\-Z]{10,40}$/.test(it.at)) ? it.at : new Date().toISOString();
    var page = typeof it.page === 'string' ? it.page.split(/[?#]/)[0].split('/').pop() : '';
    if (page.length > 64 || !/^[a-z0-9._-]+\.html$/i.test(page)) page = 'index.html';
    var id = typeof it.id === 'string' && it.id ? it.id.slice(0, 80) : legacyId(text, at, page);
    /* 只返回可投递的四个字段：image / imageName / 任何外部塞进来的字段都不留。 */
    return { id: id, at: at, page: page, text: text };
  }
  function readQueue() {
    try {
      var raw = localStorage.getItem(QKEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      var out = [], seen = {}, changed = false;
      for (var i = 0; i < arr.length; i++) {
        var it = cleanItem(arr[i]);
        if (!it || seen[it.id]) { changed = true; continue; }
        seen[it.id] = 1;
        var old = arr[i];
        /* 旧条目带 image/imageName/超长文本时，归一结果必须写回本机；
           只在内存里剥掉字段，base64 仍会永久占着 localStorage，隐私说明也不成立。 */
        if (old.id !== it.id || old.at !== it.at || old.page !== it.page ||
            old.text !== it.text || Object.keys(old).length !== 4) changed = true;
        out.push(it);
      }
      if (changed) {
        try { writeQueue(out); } catch (e) { }
      }
      return out;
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
  function payloadOf(item) {
    return JSON.stringify({
      kind: 'satmath-feedback',
      v: 3,
      at: item.at,
      page: item.page,
      text: item.text,
      image: !!item.image
    });
  }
  function control() {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    return { ctl: ctl, timer: ctl ? setTimeout(function () { ctl.abort(); }, 10000) : 0 };
  }
  function guard(promise, ctl, timer) {
    return promise.then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('post ' + r.status);
      return r;
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  /* 头只能是 ASCII：中文直接塞进去，fetch 会当场抛 TypeError，表现就是「发不出去」。
     ntfy 认 RFC 2047，服务端替我们解回 UTF-8。 */
  function rfc2047(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return '=?UTF-8?B?' + btoa(bin) + '?=';
  }

  /* 文字：一条 JSON 消息 */
  function deliverText(item) {
    var g = control();
    var opt = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: TOPIC,
        message: payloadOf(item),
        title: 'SAT Math 反馈',
        tags: ['inbox_tray'],
        priority: 3
      })
    };
    if (g.ctl) opt.signal = g.ctl.signal;
    return guard(fetch(ENDPOINT, opt), g.ctl, g.timer);
  }

  /* 图文：一条 PUT，图当 body、正文进 Message 头。
     ntfy 的 JSON 发布不收文件，只有带 Filename 头的 PUT 才走附件通道；
     附件约 3 小时过期；消息文本按 ntfy 缓存约 12 小时。 */
  function deliverShot(item) {
    var g = control();
    var opt = {
      method: 'PUT',
      headers: {
        'Filename': item.imageName || 'shot.jpg',
        'Title': rfc2047('SAT Math 反馈'),
        'Message': rfc2047(payloadOf(item)),
        'Tags': 'inbox_tray',
        'Priority': '3'
      },
      body: item.image
    };
    if (g.ctl) opt.signal = g.ctl.signal;
    return guard(fetch(ENDPOINT + TOPIC, opt), g.ctl, g.timer).then(function (r) {
      /* 附件地址只在响应里出现一次；归档要记住它，图过期后还能回看当时说的是哪张。 */
      return r && typeof r.json === 'function'
        ? r.json().then(function (j) { return j || {}; }, function () { return {}; })
        : {};
    }).then(function (j) {
      var a = j.attachment;
      return { attachmentUrl: a && typeof a.url === 'string' ? a.url : '' };
    });
  }

  /* ── 持久层：Supabase ─────────────────────────────── */
  /* ntfy 只留 12 小时，巡检晚一天就整段读不到。同一份内容再往 Supabase 写一行：
     表只给 anon insert，最近 30 天可读；这样巡检跟缓存窗口彻底脱钩。
     库写失败不影响投递——ntfy 成功即算送达，反向也一样，两边都通了才算失败。 */
  function supaCfg() {
    try {
      var c = window.TD_CLOUD_CONFIG && window.TD_CLOUD_CONFIG.supabase;
      if (c && typeof c.url === 'string' && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(c.url) &&
          typeof c.anonKey === 'string' && c.anonKey.length >= 20) {
        return { url: c.url, key: c.anonKey };
      }
    } catch (e) { }
    return null;
  }
  function archive(item, attachUrl) {
    var cfg = supaCfg();
    if (!cfg) return Promise.resolve(false);
    var g = control();
    var opt = {
      method: 'POST',
      keepalive: true,   /* 发送成功后马上就关面板，别让请求被页面收尾掐掉 */
      headers: {
        'Content-Type': 'application/json',
        'apikey': cfg.key,
        'Authorization': 'Bearer ' + cfg.key,
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({
        sent_at: item.at,
        page: item.page,
        body: String(item.text || ''),
        image: !!(item.image || attachUrl),
        attachment: attachUrl || null
      })
    };
    if (g.ctl) opt.signal = g.ctl.signal;
    return guard(fetch(cfg.url + '/rest/v1/feedback', opt), g.ctl, g.timer)
      .then(function () { return true; });
  }

  function deliver(item) {
    var send = item.image ? deliverShot(item) : deliverText(item);
    return send.then(function (res) {
      /* ntfy 已成功：落库只是备份，失败不回头改判为“没发出去”。 */
      return archive(item, res && res.attachmentUrl).then(function () { }, function () { });
    }, function (err) {
      /* ntfy 被拦/限流/弱网时，只要库写进去了就算送达。 */
      return archive(item, null).then(function (ok) {
        if (!ok) throw err;
      });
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

  /* ── 图片：本地重编码再走 ─────────────────────────── */
  /* 原图两个坑：手机截图动辄 3–6MB，附件额度和流量都吃不消；原图还带 EXIF
     （拍摄地点、设备）。canvas 重画一遍同时解决这两件事。 */
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type || '')) { reject(new Error('type')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || 0, h = img.naturalHeight || 0;
        if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('decode')); return; }
        var scale = Math.min(1, MAX_EDGE / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        var cx = cv.getContext('2d');
        /* PNG 的透明区转 JPEG 会变黑块，先铺白底。 */
        cx.fillStyle = '#fff';
        cx.fillRect(0, 0, cw, ch);
        cx.drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(url);
        var tries = [0.82, 0.68, 0.55];
        (function step(i) {
          if (i >= tries.length) { reject(new Error('too-big')); return; }
          cv.toBlob(function (b) {
            if (!b) { reject(new Error('encode')); return; }
            if (b.size > MAX_BYTES && i < tries.length - 1) { step(i + 1); return; }
            if (b.size > MAX_BYTES) { reject(new Error('too-big')); return; }
            resolve(b);
          }, 'image/jpeg', tries[i]);
        })(0);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function clearShot() {
    if (shot && shot.url) { try { URL.revokeObjectURL(shot.url); } catch (e) { } }
    shot = null;
  }
  function resetBox() {
    if (textarea) textarea.value = '';
    piiWarned = false;
    clearShot();
    var wrap = panel && panel.querySelector('.fb-shot-wrap');
    var attachEl = panel && panel.querySelector('.fb-attach');
    if (wrap) wrap.hidden = true;
    if (attachEl) attachEl.hidden = false;
    setStatus('', '');
  }

  /* ── UI ───────────────────────────────────────────── */
  var busy = false;
  var panel, backdrop, textarea, statusEl, sendEl, lastFocus = null;
  var shot = null;   /* { blob, url, name } */
  var piiWarned = false;

  /* 只做提示，不做拦截：第一次点发送先提醒内容会公开，第二次才真正发出。
     复姓、数学数字都不判，只认邮箱和手机号这类最容易被贴进来的联系方式。 */
  function looksPrivate(text) {
    /* 全角邮箱/电话也是用户真会贴进来的形式：先把全角 ASCII 折回半角，
       再做识别；否则「ｔｅｓｔ＠ｅｘａｍｐｌｅ．ｃｏｍ」会漏过去。 */
    var s = String(text || '').replace(/[\uFF01-\uFF5E]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    }).replace(/\u3000/g, ' ');
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(s)) return true;
    var compact = s.replace(/[\s().-]/g, '');
    return /(?:\+?86)?1[3-9]\d{9}/.test(compact) || /\+\d{7,15}/.test(compact);
  }

  /* 副标题只留必要信息：匿名、会公开、多久删、可能归档；再点一句不要写个人信息。
     细则全在隐私页，不在这儿铺。 */
  function subHTML() {
    return T('匿名免登录；图文公开，文字约 30 天后清、附图约 3 小时失效；反馈可能整理进公开归档。请勿写个人信息。',
      'Anonymous; public. Text clears in ~30 days, image link in ~3h; feedback may be published in a public archive. No personal info. ') +
      '<a href="privacy.html" target="_blank" rel="noopener noreferrer">' + T('隐私说明', 'Privacy') + '</a>';
  }

  function applyCopy() {
    if (!panel) return;
    var title = panel.querySelector('#fbTitle');
    if (title) title.textContent = T('意见箱', 'Feedback');
    var sub = panel.querySelector('.fb-sub');
    if (sub) sub.innerHTML = subHTML();
    var x = panel.querySelector('.fb-x');
    if (x) x.setAttribute('aria-label', T('关闭', 'Close'));
    if (textarea) {
      textarea.setAttribute('aria-label', T('意见内容', 'Feedback text'));
      textarea.setAttribute('placeholder', T('哪里别扭、卡住、丑，写这儿；可直接粘贴截图。', 'Anything off? Paste a screenshot here.'));
    }
    if (sendEl) sendEl.textContent = T('发送', 'Send');
    var attachBtn = panel.querySelector('.fb-attach');
    if (attachBtn) attachBtn.setAttribute('aria-label', T('附图', 'Image'));
    var attachTxt = panel.querySelector('.fb-attach span');
    if (attachTxt) attachTxt.textContent = T('附图', 'Image');
    var shotImg = panel.querySelector('.fb-shot');
    if (shotImg) shotImg.alt = T('待发送的附图', 'Attached image');
    var shotX = panel.querySelector('.fb-shot-x');
    if (shotX) shotX.setAttribute('aria-label', T('去掉这张图', 'Remove image'));
  }

  function build() {
    panel = document.createElement('div');
    panel.id = 'fbPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'fbTitle');
    panel.innerHTML =
      '<div class="fb-head">' +
        '<div><div class="fb-title" id="fbTitle">' + T('意见箱', 'Feedback') + '</div>' +
'<div class="fb-sub" id="fbSub">' + subHTML() + '</div></div>' +
        '<button class="fb-x" type="button" aria-label="' + T('关闭', 'Close') + '">✕</button>' +
      '</div>' +
      '<textarea class="fb-text" maxlength="1200" aria-describedby="fbSub" aria-label="' + T('意见内容', 'Feedback text') + '" placeholder="' +
        T('哪里别扭、卡住、丑，写这儿；可直接粘贴截图。', 'Anything off? Paste a screenshot here.') +
      '"></textarea>' +
      '<div class="fb-shot-wrap" hidden>' +
        '<img class="fb-shot" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="' + T('待发送的附图', 'Attached image') + '">' +
        '<button class="fb-shot-x" type="button" aria-label="' + T('去掉这张图', 'Remove image') + '">✕</button>' +
      '</div>' +
      '<input class="fb-file" type="file" accept="image/*" hidden>' +
      '<div class="fb-foot">' +
        '<button class="fb-attach" type="button" aria-label="' + T('附图', 'Image') + '">' +
          CLIP + '<span>' + T('附图', 'Image') + '</span></button>' +
        '<button class="fb-send" type="button">' + T('发送', 'Send') + '</button></div>' +
      '<div class="fb-status" role="status" aria-live="polite"></div>';
    panel.style.display = 'none';
    document.body.appendChild(panel);

    /* 意见箱声明自己是 aria-modal 对话框并锁背景滚动，却没有遮罩：
       浮板外的页面链接仍可点，点一下还会顺带跳走。补一层只负责挡点击的
       遮罩（不是第二个面板），点遮罩关闭；视觉上仍只有意见箱这一层内容。 */
    backdrop = document.createElement('div');
    backdrop.className = 'fb-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(backdrop, panel);
    backdrop.addEventListener('click', close);

    var revealed = false, revealTries = 0;
    function reveal(force) {
      if (revealed) return;
      if (!force) {
        var pp = '';
        try { pp = getComputedStyle(panel).position; } catch (e) { }
        /* 样式慢到 6 秒以上时不能永久消失：宽限到 30 秒，并订阅样式就绪事件。
           CSS 彻底没来时宁可不显示，也不把未样式化面板塞进正文。 */
        if (pp !== 'fixed' && ++revealTries <= 375) { setTimeout(reveal, 80); return; }
        if (pp !== 'fixed') return;
      }
      revealed = true;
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

    /* 反馈入口全部走 data-td-feedback-open：页脚、设置面板、模考页法务行各一枚，
       页面主体不再常驻一颗浮动球（用户要求整站只留一层浮层）。 */
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('[data-td-feedback-open]')) { e.preventDefault(); open(); }
    });
    panel.querySelector('.fb-x').addEventListener('click', close);
    /* 用户改了字，之前那次“确认公开”的判断就失效，重新提醒一遍。 */
    textarea.addEventListener('input', function () {
      piiWarned = false;
      if (statusEl && statusEl.getAttribute('data-kind') === 'warn') setStatus('', '');
    });
    sendEl.addEventListener('click', submit);
    var fileEl = panel.querySelector('.fb-file');
    var attachEl = panel.querySelector('.fb-attach');
    var wrap = panel.querySelector('.fb-shot-wrap');
    var shotEl = panel.querySelector('.fb-shot');
    attachEl.addEventListener('click', function () { fileEl.click(); });
    function useFile(f) {
      if (!f) return;
      setStatus('busy', T('正在压图…', 'Compressing…'));
      shrink(f).then(function (blob) {
        piiWarned = false;
        clearShot();
        shot = { blob: blob, url: URL.createObjectURL(blob), name: 'shot-' + Date.now() + '.jpg' };
        shotEl.src = shot.url;
        wrap.hidden = false;
        attachEl.hidden = true;
        setStatus('', '');
      }).catch(function (err) {
        setStatus('err', (err && err.message === 'too-big')
          ? T('压完还超 2.6MB，换张图或先裁一下。', 'Still over 2.6MB after compression — try another.')
          : T('这张图读不出来，换一张。', 'Image could not be read — try another.'));
      });
    }
    fileEl.addEventListener('change', function () {
      var f = fileEl.files && fileEl.files[0];
      fileEl.value = '';   /* 允许再选同一张 */
      useFile(f);
    });
    /* 手机/桌面截图最顺手的是 Ctrl/⌘+V。剪贴板里的图片是 File，和文件选择
       走同一条压图/发送通道；纯文字粘贴不拦，用户仍可正常编辑。 */
    panel.addEventListener('paste', function (e) {
      var dt = e.clipboardData;
      if (!dt) return;
      var f = null;
      if (dt.items) {
        for (var i = 0; i < dt.items.length; i++) {
          if (dt.items[i].kind === 'file' && /^image\//.test(dt.items[i].type || '')) {
            f = dt.items[i].getAsFile();
            break;
          }
        }
      }
      if (!f && dt.files && dt.files.length) {
        for (var j = 0; j < dt.files.length; j++) {
          if (/^image\//.test(dt.files[j].type || '')) { f = dt.files[j]; break; }
        }
      }
      if (!f) return;
      e.preventDefault();
      useFile(f);
    });
    panel.querySelector('.fb-shot-x').addEventListener('click', function () {
      piiWarned = false;
      clearShot();
      wrap.hidden = true;
      attachEl.hidden = false;
      setStatus('', '');
    });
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
      if (panel.getAttribute('data-open') === '1' && !panel.contains(e.target) &&
          !(e.target.closest && e.target.closest('[data-td-feedback-open]'))) close();
    });

    applyCopy();
    flush();
  }

  function syncTriggers(v) {
    try {
      var ns = document.querySelectorAll('[data-td-feedback-open]');
      for (var i = 0; i < ns.length; i++) {
        /* 面板确实存在时才声明 dialog 语义：法务/静态页不加载本脚本，
           入口是普通 GitHub 链接，不能挂一个永不出现的 aria-controls。 */
        ns[i].setAttribute('aria-haspopup', 'dialog');
        ns[i].setAttribute('aria-controls', 'fbPanel');
        ns[i].setAttribute('aria-expanded', v);
      }
    } catch (e) { }
  }
  function open() {
    if (!panel) ready();
    piiWarned = false;
    /* 面板可能还在等样式放行；从设置/模考法务入口直接点开时不能是 display:none。 */
    try { if (panel && getComputedStyle(panel).position === 'fixed') { panel.style.display = ''; } } catch (e) { }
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
    if (backdrop) backdrop.hidden = false;
    syncTriggers('true');
    if (!busy) setStatus('', '');
    document.body.classList.add('fb-open');
    setTimeout(function () { textarea.focus(); }, 60);
  }
  function close() {
    if (!panel || panel.getAttribute('data-open') !== '1') return;
    panel.removeAttribute('data-open');
    if (backdrop) backdrop.hidden = true;
    syncTriggers('false');
    document.body.classList.remove('fb-open');
    try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (e) { }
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
    if (!text && !shot) {
      setStatus('err', T('写点什么，或者附一张图。', 'Write something, or attach an image.'));
      textarea.focus();
      return;
    }
    if (text && !piiWarned && looksPrivate(text)) {
      piiWarned = true;
      setStatus('warn', T('内容里可能有邮箱或手机号，发出去会公开显示；确认要发，再点一次发送。',
        'This may contain an email or phone number and will be public. Click Send again to confirm.'));
      return;
    }
    busy = true;
    sendEl.disabled = true;
    setStatus('busy', T('正在发送…', 'Sending…'));

    var item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
      page: location.pathname.split('/').pop() || 'index.html',
      text: text,
      image: shot ? shot.blob : null,
      imageName: shot ? shot.name : ''
    };
    var hadShot = !!shot;

    deliver(item).then(function () {
      busy = false;
      sendEl.disabled = false;
      resetBox();
      /* resetBox 会顺手清状态，成功提示必须写在它后面，否则 1.2 秒里是一片空白。 */
      setStatus('ok', T('收到了，谢谢。', 'Got it — thank you.'));
      setTimeout(close, 1400);
    }).catch(function () {
      /* 带图的条目进不了队列（Blob 存不下）：只留文字下次重投，并说清图不会跟着走。 */
      var saved = text ? enqueue({
        id: item.id, at: item.at, page: item.page, text: item.text
      }) : false;
      busy = false;
      sendEl.disabled = false;
      /* 本机存储也可能满/被禁；写不进去时绝不能还说“已存在本机”。 */
      if (saved) {
        resetBox();
        setStatus('err', hadShot
          ? T('没发出去：文字已存本机等重试，图不重发。', 'Failed. Text saved for retry; image not resent.')
          : T('没发出去，已存本机，下次自动重试。', 'Failed. Saved locally; will retry.'));
      } else {
        setStatus('err', hadShot && !text
          ? T('没发出去；图存不进本机，重选一张或补两句文字。', 'Failed. Image cannot be queued — retry or add text.')
          : T('没发出去，本机也写不进；请复制文字发到 GitHub Issues。', 'Failed, and local storage is unavailable. Copy the text to GitHub Issues.'));
      }
    });
  }

  function ready() {
    /* DOMContentLoaded 与入口点击可能抢跑；重复 build 会多出一个面板/遮罩，
       正好违反整站单层约定。 */
    if (panel) return;
    build();
    /* 入口在首屏就是“点开一个对话框”，但语义只在 open/close 里补，
       读到页脚时读屏只听到一个普通 GitHub 链接，不知道会弹面板。初始化即声明；
       页脚由 site-chrome 稍后注入，所以新增节点里出现入口时再补一次。 */
    syncTriggers('false');
    try {
      if (typeof MutationObserver === 'function' && document.body) {
        new MutationObserver(function (muts) {
          for (var i = 0; i < muts.length; i++) {
            var add = muts[i].addedNodes || [];
            for (var j = 0; j < add.length; j++) {
              var n = add[j];
              if (n.nodeType !== 1) continue;
              if ((n.matches && n.matches('[data-td-feedback-open]')) ||
                  (n.querySelector && n.querySelector('[data-td-feedback-open]'))) {
                var p = document.getElementById('fbPanel');
                syncTriggers(p && p.getAttribute('data-open') === '1' ? 'true' : 'false');
                i = muts.length; break;
              }
            }
          }
        }).observe(document.body, { childList: true, subtree: true });
      }
    } catch (e) { }
    if (document.querySelector('.drill-footer')) document.body.classList.add('has-drill-foot');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }

  window.addEventListener('td-lang-change', applyCopy);

  /* 设置 → 关于、页脚、模考法务行都用它开面板；整站没有常驻浮动按钮。 */
  /* _cleanItem 是队列归一的纯函数，留给行为测试核对旧字段剥离；它不读 DOM。 */
  window.TDFeedback = { open: open, close: close, _cleanItem: cleanItem, _readQueue: readQueue, _looksPrivate: looksPrivate, _deliver: deliver };
})();
