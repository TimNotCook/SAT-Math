/* TD SAT Math · 意见箱
 *
 * 右下角一颗盒子按钮，点开写两句、贴张图，直接发走。
 * 走 ntfy.sh 的匿名 topic（不用登录、不用账号），站长定时去 topic 里读，
 * 所以"反馈到某个地方"是能真的被看到，不是只存本地。
 *
 * 为什么不用 Supabase：站点只有 anon publishable key，建表 / 建桶都要
 * service key；而这个箱子只需要「匿名可写、站长可读」，公共 topic 正合适。
 *
 * 图片一律先压到 1280px / webp，内存里只留 Blob + objectURL，
 * 不再来回转 base64 —— 那是之前「点开箱子发卡」的主因。
 * 发不出去不丢：文字与图片一起进 localStorage 队列，下次打开任意页面自动重试。
 */
(function () {
  'use strict';

  var TOPIC = 'satmath-fb-9k4x7m2q';
  var ENDPOINT = 'https://ntfy.sh/';
  var MAX_SHOTS = 3;
  var MAX_EDGE = 1280;
  var QUALITY = 0.8;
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

  /* ── 图片 ─────────────────────────────────────────── */
  function compress(file) {
    return new Promise(function (resolve) {
      var src = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          var s = Math.min(1, MAX_EDGE / Math.max(w, h));
          var cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * s));
          cv.height = Math.max(1, Math.round(h * s));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(function (blob) {
            URL.revokeObjectURL(src);
            resolve(blob);
          }, 'image/webp', QUALITY);
        } catch (e) {
          URL.revokeObjectURL(src);
          resolve(null);
        }
      };
      img.onerror = function () { URL.revokeObjectURL(src); resolve(null); };
      img.src = src;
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
    try {
      var cut = String(dataUrl).indexOf(',');
      var head = String(dataUrl).slice(0, cut);
      var bin = atob(String(dataUrl).slice(cut + 1));
      var n = bin.length, buf = new Uint8Array(n);
      for (var i = 0; i < n; i++) buf[i] = bin.charCodeAt(i);
      var mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/webp';
      return Promise.resolve(new Blob([buf], { type: mime }));
    } catch (e) { return Promise.resolve(null); }
  }

  /* ── 投递 ─────────────────────────────────────────── */
  function payloadOf(item, urls) {
    return JSON.stringify({
      kind: 'satmath-feedback',
      v: 1,
      at: item.at,
      page: item.page,
      text: item.text,
      shots: urls || [],
      ua: navigator.userAgent
    });
  }

  /* 纯文字：一条 POST */
  function postText(payload) {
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
    }).then(function (r) {
      if (!r.ok) throw new Error('post ' + r.status);
      return true;
    });
  }

  /* 图片单独 PUT 到同一 topic 拿 url，正文再 POST 一条消息带上。
     不把中文正文塞进 Message 头：fetch 的 header 只收 ASCII，
     塞进去浏览器直接抛 TypeError，整条反馈会一起发不出去。 */
  function putImage(blob, name) {
    return fetch(ENDPOINT + TOPIC, {
      method: 'PUT',
      body: blob,
      headers: { 'Filename': name }
    }).then(function (r) {
      if (!r.ok) throw new Error('upload ' + r.status);
      return r.json();
    }).then(function (j) {
      var url = (j && j.attachment && j.attachment.url) || '';
      if (!url) throw new Error('no attachment');
      return url;
    });
  }

  /* 图片传失败不连坐文字：图丢掉、字照发，回来告诉用户哪几张没上去。 */
  function deliver(item) {
    var blobs = item.blobs || [];
    var urls = [];
    var chain = Promise.resolve();
    blobs.forEach(function (blob, i) {
      chain = chain.then(function () {
        return putImage(blob, 'fb-' + item.id + '-' + i + '.webp')
          .then(function (u) { urls.push(u); })
          .catch(function () { });
      });
    });
    return chain.then(function () {
      return postText(payloadOf(item, urls)).then(function () {
        return { sent: urls.length, total: blobs.length };
      });
    });
  }

  /* 队列里的旧条目只存了 base64（localStorage 不能放 Blob），补转一下 */
  function hydrate(it) {
    if (it.blobs && it.blobs.length) return Promise.resolve(it);
    var shots = it.shots || [];
    return Promise.all(shots.map(function (d) {
      return dataURLToBlob(d).then(function (b) { return b || null; });
    })).then(function (list) {
      it.blobs = list.filter(Boolean);
      return it;
    });
  }

  function flush() {
    var arr = readQueue();
    if (!arr.length) return Promise.resolve();
    var p = Promise.resolve();
    arr.forEach(function (it) {
      p = p.then(function () {
        return hydrate(it)
          .then(function (full) { return deliver(full); })
          .then(function () { dropItem(it.id); })
          .catch(function () { });
      });
    });
    return p;
  }

  /* ── UI ───────────────────────────────────────────── */
  var shots = [];   /* [{blob, url}] */
  var busy = false;
  var btn, panel, textarea, shotWrap, statusEl, sendEl, pickBtn, fileInput;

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
    panel.setAttribute('aria-label', T('意见箱', 'Feedback box'));
    panel.innerHTML =
      '<div class="fb-head">' +
        '<div><div class="fb-title">' + T('意见箱', 'Feedback') + '</div>' +
        '<div class="fb-sub">' + T('匿名，不用登录。', 'Anonymous. No sign-in.') + '</div></div>' +
        '<button class="fb-x" type="button" aria-label="' + T('关闭', 'Close') + '">✕</button>' +
      '</div>' +
      '<textarea class="fb-text" maxlength="1200" placeholder="' +
        T('哪里别扭、哪里卡住、哪里丑，写在这儿。', 'Anything off — layout, wording, a bug.') +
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
    pickBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (shots.length < MAX_SHOTS) fileInput.click();
    });
    /* 选完图，input 的 click 会冒到 document，被「点外面就关箱子」接住。
       之前就是这个把面板连同刚贴的图一起收走了。 */
    fileInput.addEventListener('click', function (e) { e.stopPropagation(); });
    fileInput.addEventListener('change', onFiles);
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel.getAttribute('data-open') === '1') close();
    });
    document.addEventListener('click', function (e) {
      if (panel.getAttribute('data-open') === '1' && !panel.contains(e.target) && !btn.contains(e.target)) close();
    });

    renderShots();
    flush();
  }

  function open() {
    panel.setAttribute('data-open', '1');
    document.body.classList.add('fb-open');
    setTimeout(function () { if (textarea) textarea.focus(); }, 60);
  }
  function close() {
    panel.removeAttribute('data-open');
    document.body.classList.remove('fb-open');
  }

  function renderShots() {
    shotWrap.innerHTML = '';
    shots.forEach(function (s, i) {
      var box = document.createElement('div');
      box.className = 'fb-shot';
      var img = document.createElement('img');
      img.alt = '';
      img.src = s.url;
      box.appendChild(img);
      var del = document.createElement('button');
      del.type = 'button';
      del.textContent = '✕';
      del.setAttribute('aria-label', T('移除这张图', 'Remove image'));
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        URL.revokeObjectURL(s.url);
        shots.splice(i, 1);
        renderShots();
      });
      box.appendChild(del);
      shotWrap.appendChild(box);
    });
    shotWrap.style.display = shots.length ? 'flex' : 'none';
    if (pickBtn) {
      pickBtn.disabled = shots.length >= MAX_SHOTS;
      pickBtn.textContent = shots.length >= MAX_SHOTS
        ? T('图已满 3 张', 'Up to 3 images')
        : T('＋ 贴图', '＋ Image');
    }
  }

  function onFiles() {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = '';
    var room = MAX_SHOTS - shots.length;
    files.slice(0, room).forEach(function (f) {
      if (!/^image\//.test(f.type)) return;
      compress(f).then(function (blob) {
        if (!blob || shots.length >= MAX_SHOTS) return;
        shots.push({ blob: blob, url: URL.createObjectURL(blob) });
        renderShots();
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
      blobs: shots.map(function (s) { return s.blob; })
    };

    deliver(item).then(function (res) {
      busy = false;
      sendEl.disabled = false;
      var lost = res && res.total > res.sent;
      setStatus('ok', lost
        ? T('收到了。图片没传上去，文字已到。', 'Got it. The image did not upload; your text arrived.')
        : T('收到了，谢谢。', 'Got it — thank you.'));
      textarea.value = '';
      shots.forEach(function (s) { URL.revokeObjectURL(s.url); });
      shots = [];
      renderShots();
      setTimeout(close, 1200);
    }).catch(function () {
      /* 发不出去才转 base64 存队列，正常路径不碰 base64 */
      Promise.all(item.blobs.map(blobToDataURL)).then(function (list) {
        enqueue({
          id: item.id, at: item.at, page: item.page,
          text: item.text, shots: list.filter(Boolean)
        });
      });
      busy = false;
      sendEl.disabled = false;
      setStatus('err', T('没发出去，已存在本机，下次打开会自动再试。', 'Could not send. Saved locally and will retry automatically.'));
      textarea.value = '';
      shots.forEach(function (s) { URL.revokeObjectURL(s.url); });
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
