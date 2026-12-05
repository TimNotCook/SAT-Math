/* TD SAT Math · 意见箱
 *
 * 右下角一颗盒子按钮，点开写两句、贴张图，直接发走。
 * 走 ntfy.sh 的匿名 topic（不用登录、不用账号），站长定时去 topic 里读，
 * 所以"反馈到某个地方"是能真的被看到，不是只存本地。
 *
 * 为什么不用 Supabase：站点只有 anon publishable key，建表 / 建桶都要
 * service key；而这个箱子只需要「匿名可写、站长可读」，公共 topic 正合适。
 *
 * 发不出去不丢：先进 localStorage 队列，下次打开任意页面自动重试。
 */
(function () {
  'use strict';

  var TOPIC = 'satmath-fb-9k4x7m2q';
  var ENDPOINT = 'https://ntfy.sh/';
  /* 图片的永久落点：Supabase Storage 私有桶 feedback（见 supabase/feedback-storage.sql）。
     ntfy 附件只活 3 小时、消息 12 小时；只靠"事后再抄"永远有丢的窗口，
     所以发送时先写这里，落住了才算收到。 */
  var SB = (window.TD_CLOUD_CONFIG && window.TD_CLOUD_CONFIG.supabase) || {};
  var SB_BUCKET = 'feedback';
  var MAX_SHOTS = 3;
  var MAX_EDGE = 1400;
  var QUALITY = 0.82;
  var QKEY = 'tdsat_fb_queue_v1';
  var QBUDGET = 3 * 1024 * 1024; /* localStorage 里图片队列的总预算 */

  function T(zh, en) {
    var lang = '';
    try { lang = localStorage.getItem('tdsat_lang') || ''; } catch (e) { }
    return /^en/.test((lang || document.documentElement.lang || '').toLowerCase()) ? en : zh;
  }

  /* 模考页是整屏考场，不挂这个按钮，和站点页脚同一套规矩 */
  if (document.body && document.body.classList.contains('is-mock')) return;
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
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function writeQueue(arr) {
    try {
      var s = JSON.stringify(arr);
      if (s.length > QBUDGET) { /* 超预算先丢最老的图，保住文字 */
        arr = arr.slice(-8);
        arr.forEach(function (it) { if (it.shots && it.shots.length > 1) it.shots = it.shots.slice(0, 1); });
        s = JSON.stringify(arr);
      }
      localStorage.setItem(QKEY, s);
    } catch (e) { }
  }
  function enqueue(item) {
    var arr = readQueue();
    arr.push(item);
    writeQueue(arr);
  }
  function dropItem(id) {
    writeQueue(readQueue().filter(function (x) { return x.id !== id; }));
  }

  /* ── 图片压缩 ─────────────────────────────────────── */
  function compress(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          var s = Math.min(1, MAX_EDGE / Math.max(w, h));
          var cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * s));
          cv.height = Math.max(1, Math.round(h * s));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(function (blob) { resolve(blob); }, 'image/webp', QUALITY);
        } catch (e) { resolve(null); }
        URL.revokeObjectURL(url);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function blobToDataURL(blob) {
    return new Promise(function (resolve) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { resolve(''); };
      fr.readAsDataURL(blob);
    });
  }
  function dataURLToBlob(dataUrl) {
    return fetch(dataUrl).then(function (r) { return r.blob(); });
  }

  /* ── 永久落点（Supabase Storage） ─────────────────── */
  function dayPath(d) {
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  /* 成功返回存储路径；任何失败都返回空串，由调用方回退 ntfy。 */
  function uploadDurable(blob, name) {
    if (!SB.url || !SB.anonKey) return Promise.resolve('');
    var path = 'fb/' + dayPath(new Date()) + '/' + name;
    var url = SB.url + '/storage/v1/object/' + SB_BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/');
    return timedFetch(url, {
      method: 'POST',
      headers: {
        apikey: SB.anonKey,
        Authorization: 'Bearer ' + SB.anonKey,
        'Content-Type': (blob && blob.type) || 'image/webp',
        'x-upsert': 'true'
      },
      body: blob
    }).then(function (r) {
      return r.ok ? path : '';
    }).catch(function () { return ''; });
  }

  /* ── 上传与投递 ───────────────────────────────────── */
  /* 反馈：点发送有时候就干等着，不知道是在传还是卡死了。
     每个上传给硬超时，界面才有机会说「没传上去」。 */
  function timedFetch(url, opt, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = 0;
    var o = {};
    for (var k in opt) if (Object.prototype.hasOwnProperty.call(opt, k)) o[k] = opt[k];
    if (ctl) { o.signal = ctl.signal; timer = setTimeout(function () { ctl.abort(); }, ms || 25000); }
    return fetch(url, o).then(function (r) { if (timer) clearTimeout(timer); return r; },
      function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  function uploadShot(blob, name) {
    /* ntfy 靠 Content-Type 判断能不能内联预览：不带就会存成 octet-stream，图打不开。
       扩展名也跟着真实类型走（Safari 的 canvas 给不出 webp 时会回退 png）。 */
    var type = (blob && blob.type) || 'image/png';
    var ext = type.indexOf('webp') >= 0 ? 'webp' : (type.indexOf('jpeg') >= 0 ? 'jpg' : 'png');
    var fname = String(name).replace(/\.[a-z0-9]+$/i, '') + '.' + ext;
    return timedFetch(ENDPOINT + TOPIC, {
      method: 'PUT',
      body: blob,
      /* 千万别带 Cache: no —— ntfy 会照做，附件不落盘，URL 立刻 404（本次截图全丢的元凶）。 */
      headers: { 'Filename': fname, 'Content-Type': type }
    }).then(function (r) {
      if (!r.ok) throw new Error('upload ' + r.status);
      return r.json();
    }).then(function (j) {
      var url = (j && j.attachment && j.attachment.url) || '';
      if (!url) return '';
      /* 传完立刻回读一次：ntfy 有时返回了 url 但文件没落盘，链接就是死的。
         与其把死链发给站长，不如当场算作失败让用户重发。 */
      return fetch(url, { method: 'HEAD', cache: 'no-store' }).then(function (h) {
        return h.ok ? url : '';
      }).catch(function () { return url; });
    });
  }

  function deliver(item, onStep) {
    var urls = [];
    var durable = [];
    var missed = 0;
    var total = (item.shots || []).length;
    var chain = Promise.resolve();
    (item.shots || []).forEach(function (dataUrl, i) {
      chain = chain.then(function () {
        if (onStep && total) { try { onStep(i + 1, total); } catch (e) { } }
        return dataURLToBlob(dataUrl).then(function (blob) {
          return uploadDurable(blob, 'fb-' + item.id + '-' + i + '.webp').then(function (path) {
            if (path) { durable.push(path); return; }   /* 永久桶成功 → ntfy 不再存一份公开图 */
            return uploadShot(blob, 'fb-' + item.id + '-' + i + '.webp').then(function (u) {
              if (u) urls.push(u); else missed++;
            });
          });
        }).catch(function () { missed++; });
      });
    });
    return chain.then(function () {
      var payload = JSON.stringify({
        kind: 'satmath-feedback',
        v: 1,
        at: item.at,
        page: item.page,
        text: item.text,
        shots: urls,
        durable: durable,
        ua: navigator.userAgent
      });
      return fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: TOPIC,
          message: payload,
          title: 'SAT Math 反馈',
          tags: ['inbox_tray'],
          priority: 3
        })
      });
    }).then(function (r) {
      if (!r.ok) throw new Error('post ' + r.status);
      return { durable: durable.length, temp: urls.length, missed: missed };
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
  var shots = [];
  var busy = false;
  var btn, panel, textarea, shotWrap, statusEl, sendEl, pickBtn, fileInput, picking = false, lastFocus = null;

  function build() {
    btn = document.createElement('button');
    btn.id = 'fbBox';
    btn.type = 'button';
    btn.title = T('意见箱', 'Feedback');
    btn.setAttribute('aria-label', T('意见箱：写下问题或贴张截图', 'Feedback box'));
    btn.innerHTML = ICON;
    document.body.appendChild(btn);

    panel = document.createElement('div');
    panel.id = 'fbPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'fbTitle');
    panel.innerHTML =
      '<div class="fb-head">' +
        '<div><div class="fb-title" id="fbTitle">' + T('意见箱', 'Feedback') + '</div>' +
        '<div class="fb-sub">' + T('不用登录。内容会进公开反馈频道，别写个人信息。', 'No sign-in. Submissions go to a public feedback channel — no personal info.') +
        ' <a href="privacy.html" target="_blank" rel="noopener">' + T('隐私说明', 'Privacy') + '</a></div></div>' +
        '<button class="fb-x" type="button" aria-label="' + T('关闭', 'Close') + '">✕</button>' +
      '</div>' +
      '<textarea class="fb-text" maxlength="1200" placeholder="' +
        T('哪里别扭、哪里卡住、哪里丑，写在这儿。截图请先打码。', 'Anything off — layout, wording, a bug. Mask personal info in screenshots.') +
      '"></textarea>' +
      '<div class="fb-shots"></div>' +
      '<div class="fb-foot">' +
        '<button class="fb-pick" type="button">' + T('＋ 贴图', '＋ Image') + '</button>' +
        '<button class="fb-send" type="button">' + T('发送', 'Send') + '</button></div>' +
      '<div class="fb-status" role="status" aria-live="polite"></div>';
    document.body.appendChild(panel);

    textarea = panel.querySelector('.fb-text');
    shotWrap = panel.querySelector('.fb-shots');
    statusEl = panel.querySelector('.fb-status');
    sendEl = panel.querySelector('.fb-send');
    pickBtn = panel.querySelector('.fb-pick');

    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);

    btn.addEventListener('click', open);
    panel.querySelector('.fb-x').addEventListener('click', close);
    sendEl.addEventListener('click', submit);
    /* 选图时别把面板关掉：Safari/Chrome 在选择框关闭后会把那次点击补发到 document 上，
       旧逻辑「点面板外就关」于是把整个面板收了（用户反馈：导入图片后面板消失）。 */
    pickBtn.addEventListener('click', function () {
      if (shots.length >= MAX_SHOTS) return;
      picking = true;
      fileInput.click();
    });
    window.addEventListener('focus', function () {
      setTimeout(function () { picking = false; }, 400);
    });
    fileInput.addEventListener('change', onFiles);
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('keydown', function (e) {
      if (panel.getAttribute('data-open') !== '1') return;
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(
        panel.querySelectorAll('button, textarea, input, a[href], [tabindex]:not([tabindex="-1"])'),
        function (n) { return !n.disabled && n.getClientRects().length > 0; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (picking) return;                       // 选图流程中不判「点外面」
      if (e.target === fileInput) return;
      if (panel.getAttribute('data-open') === '1' && !panel.contains(e.target) && !btn.contains(e.target)) close();
    });

    renderShots();
    flush();
  }

  function open() {
    try {
      if (window.TD_UI) {
        if (!open._bound) { TD_UI.onOther('fb', close); open._bound = true; }
        TD_UI.announce('fb');
      }
    } catch (e) { }
    try { lastFocus = document.activeElement; } catch (e) { lastFocus = null; }
    panel.setAttribute('data-open', '1');
    document.body.classList.add('fb-open');
    setTimeout(function () { textarea.focus(); }, 60);
  }
  function close() {
    if (panel.getAttribute('data-open') !== '1') return;
    panel.removeAttribute('data-open');
    document.body.classList.remove('fb-open');
    try { (lastFocus && lastFocus.focus) ? lastFocus.focus() : btn.focus(); } catch (e) { }
  }

  function renderShots() {
    shotWrap.innerHTML = '';
    shots.forEach(function (s, i) {
      var box = document.createElement('div');
      box.className = 'fb-shot';
      box.innerHTML = '<img alt="" src="' + s + '">';
      var del = document.createElement('button');
      del.type = 'button';
      del.textContent = '✕';
      del.setAttribute('aria-label', T('移除这张图', 'Remove image'));
      del.addEventListener('click', function () { shots.splice(i, 1); renderShots(); });
      box.appendChild(del);
      shotWrap.appendChild(box);
    });
    shotWrap.style.display = shots.length ? 'flex' : 'none';
    if (pickBtn) pickBtn.disabled = shots.length >= MAX_SHOTS;
    if (pickBtn) pickBtn.textContent = shots.length >= MAX_SHOTS
      ? T('图已满 3 张', 'Up to 3 images')
      : T('＋ 贴图', '＋ Image');
  }

  function onFiles() {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = '';
    var room = MAX_SHOTS - shots.length;
    files.slice(0, room).forEach(function (f) {
      if (!/^image\//.test(f.type)) return;
      compress(f).then(function (blob) {
        if (!blob) return;
        return blobToDataURL(blob).then(function (d) {
          if (d && shots.length < MAX_SHOTS) { shots.push(d); renderShots(); }
        });
      });
    });
  }

  function setStatus(kind, msg) {
    statusEl.setAttribute('data-kind', kind);
    statusEl.textContent = msg;
  }

  function submit() {
    if (busy) return;
    var text = (textarea.value || '').trim();
    if (!text && !shots.length) {
      setStatus('err', T('写点什么，或者贴张图。', 'Write something or add an image.'));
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
      text: text,
      shots: shots.slice()
    };

    deliver(item, function (i, n) {
      setStatus('busy', T('正在发送…（图片 ' + i + '/' + n + '）', 'Sending… (image ' + i + '/' + n + ')'));
    }).then(function (res) {
      busy = false;
      sendEl.disabled = false;
      var missed = (res && res.missed) || 0;
      setStatus(missed ? 'err' : 'ok',
        missed ? T('文字收到了，但有 ' + missed + ' 张图没传上去。', 'Text received — ' + missed + ' image(s) failed to upload.')
               : T('收到了，谢谢。', 'Got it — thank you.'));
      textarea.value = '';
      shots = [];
      renderShots();
      setTimeout(close, 1200);
    }).catch(function () {
      enqueue(item);
      busy = false;
      sendEl.disabled = false;
      setStatus('err', T('没发出去，已存在本机，下次打开会自动再试。', 'Could not send. Saved locally and will retry automatically.'));
      textarea.value = '';
      shots = [];
      renderShots();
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
})();
