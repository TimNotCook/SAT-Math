/* 打字草稿：草稿只收键盘输入的解题步骤，不再靠手写笔迹让模型猜。
   仍然存云端（draft-cloud.js 的 .json 对象），错题页读回原文，AI 直接按行验算。
   手写画布保留代码但不再接管按钮——校园里的真实痛点不是笔迹好不好看，而是
   指数、负号、分数线被 OCR 读错后，整套诊断跟着错。 */
(function () {
  'use strict';

  var KEY = function (qid) { return 'tdsat_typed_v1_' + qid; };
  var TSKEY = function (qid) { return 'tdsat_typed_ts_v1_' + qid; };
  var instance = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qidNow() { return String(window.TD_CURRENT_QID || ''); }
  function textOf(el) { return String(el && el.value || '').replace(/\r\n?/g, '\n'); }
  function linesOf(t) { return String(t || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }

  function create() {
    var layer, panel, input, status, clearBtn, doneBtn, closeBtn;
    var open = false, qid = '', saveTimer = null, loadSeq = 0, dirty = false;

    var style = document.createElement('style');
    style.textContent = [
      '.ts-layer{position:fixed;inset:0;z-index:80;display:none;align-items:center;justify-content:center;background:rgba(15,23,42,.28);padding:16px}',
      '.ts-layer.show{display:flex}',
      '.ts-panel{width:min(680px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:#fff;border:1px solid #dbe2ee;border-radius:18px;box-shadow:0 24px 70px rgba(15,23,42,.28);overflow:hidden}',
      '.ts-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid #edf0f5;background:#f8fafc}',
      '.ts-head b{font:700 16px/1.2 -apple-system,system-ui,"PingFang SC",sans-serif;color:#10213b}',
      '.ts-head span{font:12px/1.4 -apple-system,system-ui,"PingFang SC",sans-serif;color:#64748b}',
      '.ts-x{margin-left:auto;border:0;background:transparent;font-size:22px;line-height:1;color:#64748b;cursor:pointer;padding:2px 6px}',
      '.ts-guide{padding:10px 16px;font:13px/1.6 -apple-system,system-ui,"PingFang SC",sans-serif;color:#475569;background:#fffbeb;border-bottom:1px solid #fde68a}',
      '.ts-guide b{color:#92400e}',
      '.ts-input{flex:1;min-height:210px;resize:none;border:0;outline:0;padding:16px 18px;font:16px/1.75 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#111827;background:#fff}',
      '.ts-input::placeholder{color:#94a3b8}',
      '.ts-palette{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;border-top:1px solid #edf0f5;background:#f8fafc}',
      '.ts-palette button{border:1px solid #dbe2ee;background:#fff;border-radius:8px;min-width:34px;height:32px;font:15px/1 ui-monospace,Menlo,monospace;color:#1e293b;cursor:pointer}',
      '.ts-palette button:hover{background:#eff6ff;border-color:#bfdbfe}',
      '.ts-foot{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid #edf0f5;background:#f8fafc}',
      '.ts-status{margin-right:auto;font:12px/1.4 -apple-system,system-ui,"PingFang SC",sans-serif;color:#64748b}',
      '.ts-foot button{border:1px solid #dbe2ee;background:#fff;border-radius:9px;padding:8px 12px;font:600 13px/1 -apple-system,system-ui,"PingFang SC",sans-serif;color:#334155;cursor:pointer}',
      '.ts-foot .ts-done{background:#2563eb;border-color:#2563eb;color:#fff}',
      '.ts-foot .ts-done:hover{background:#1d4ed8}',
      '@media (max-width:520px){.ts-panel{max-height:calc(100vh - 16px);border-radius:14px}.ts-input{min-height:180px;font-size:15px}}'
    ].join('');
    document.head.appendChild(style);

    layer = document.createElement('div');
    layer.className = 'ts-layer';
    layer.innerHTML =
      '<div class="ts-panel" role="dialog" aria-modal="true" aria-label="打字草稿">' +
        '<div class="ts-head"><b>草稿 · 打字模式</b><span>只打步骤，不走手写识别</span><button class="ts-x" type="button" title="关闭">×</button></div>' +
        '<div class="ts-guide"><b>一行一步。</b>像写给老师看：原式、变形、代入、结论。不会打的符号点下面的按钮。</div>' +
        '<textarea class="ts-input" spellcheck="false" placeholder="例：\nx² = 16\nx = ±√16\nx = ±4\n检验：4² = 16 ✓"></textarea>' +
        '<div class="ts-palette">' +
          ['√','^','±','×','÷','/','π','≤','≥','≠','∞','²','³','(',')'].map(function (s) { return '<button type="button" data-ins="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') +
        '</div>' +
        '<div class="ts-foot"><span class="ts-status">草稿会自动保存到云端</span><button class="ts-clear" type="button">清空</button><button class="ts-done" type="button">完成</button></div>' +
      '</div>';
    document.body.appendChild(layer);
    panel = layer.querySelector('.ts-panel');
    input = layer.querySelector('.ts-input');
    status = layer.querySelector('.ts-status');
    clearBtn = layer.querySelector('.ts-clear'); doneBtn = layer.querySelector('.ts-done'); closeBtn = layer.querySelector('.ts-x');

    function setStatus(t, tone) {
      status.textContent = t;
      status.style.color = tone === 'warn' ? '#b45309' : (tone === 'ok' ? '#047857' : '#64748b');
    }
    function localSave() {
      if (!qid) return;
      try { localStorage.setItem(KEY(qid), textOf(input)); localStorage.setItem(TSKEY(qid), String(Date.now())); } catch (e) { }
    }
    function cloudSave(force) {
      var t = textOf(input);
      if (!qid || !window.TD_DRAFT_CLOUD || !TD_DRAFT_CLOUD.putText) {
        setStatus('本地已保存；云端模块未加载', 'warn');
        return Promise.resolve(null);
      }
      if (!t.trim()) {
        try { localStorage.removeItem(KEY(qid)); } catch (e) { }
        if (window.TD_DRAFT_CLOUD.remove) TD_DRAFT_CLOUD.remove(qid);
        setStatus('本题草稿已清空');
        return Promise.resolve(null);
      }
      return Promise.resolve(TD_DRAFT_CLOUD.putText(qid, t, { ts: Date.now(), n: linesOf(t).length }, { force: !!force })).then(function (r) {
        if (r && r.path) setStatus('云端已保存 · ' + linesOf(t).length + ' 行', 'ok');
        else if (r && r.error) setStatus('待上传云端：登录后会自动同步', 'warn');
        else setStatus('本地已保存，正在同步云端…');
        return r;
      }, function () { setStatus('本地已保存；云端暂时没连上，稍后自动重试', 'warn'); return null; });
    }
    function scheduleSave() {
      dirty = true;
      setStatus('编辑中…');
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveTimer = null; localSave(); cloudSave(false); }, 900);
    }
    function flush(force) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      localSave();
      return cloudSave(force !== false);
    }

    function load() {
      var seq = ++loadSeq;
      qid = qidNow();
      var local = '', localTs = 0;
      try { local = qid ? localStorage.getItem(KEY(qid)) || '' : ''; localTs = qid ? Number(localStorage.getItem(TSKEY(qid)) || 0) : 0; } catch (e) { }
      input.value = local;
      dirty = false;
      if (!qid) { setStatus('没有识别到当前题目，先关掉重开一次', 'warn'); return; }
      if (!window.TD_DRAFT_CLOUD || !TD_DRAFT_CLOUD.get) return;
      setStatus(local ? '本地草稿已载入，正在核对云端…' : '正在从云端读取草稿…');
      Promise.resolve(TD_DRAFT_CLOUD.get(qid)).then(function (r) {
        if (seq !== loadSeq || !open) return;
        if (r && r.login && !r.data) { if (!local) setStatus('还没登录云端；先打字，登录后自动同步', 'warn'); return; }
        if (!r || r.kind !== 'text' || !r.data) {
          if (!local) setStatus('还没有草稿；打字后自动存云端');
          return;
        }
        if (dirty) return;              // 用户已经在打字，别用云端旧稿覆盖
        var cloudTs = Number((r.meta && r.meta.ts) || 0);
        if (local && cloudTs <= localTs) {
          /* 本机这份更新：保留本机，再补传云端，别让旧云稿把刚打的字吞掉 */
          setStatus('本地草稿较新，正在同步云端…');
          cloudSave(false);
          return;
        }
        input.value = String(r.data || '');
        try { localStorage.setItem(KEY(qid), input.value); localStorage.setItem(TSKEY(qid), String(cloudTs || Date.now())); } catch (e) { }
        setStatus('云端草稿已载入 · ' + linesOf(input.value).length + ' 行', 'ok');
      }).catch(function () { if (seq === loadSeq && open && !local) setStatus('云端草稿读取失败，可以先打字，稍后自动上传', 'warn'); });
    }

    function openPad() {
      if (!layer.parentNode) document.body.appendChild(layer);
      load();
      layer.classList.add('show');
      document.body.classList.add('scratch-on');
      open = true;
      setTimeout(function () { try { input.focus(); } catch (e) { } }, 30);
      if (self.onChange) self.onChange(true);
    }
    function close() {
      flush(true);
      layer.classList.remove('show');
      document.body.classList.remove('scratch-on');
      open = false;
      if (self.onChange) self.onChange(false);
    }

    input.addEventListener('input', scheduleSave);
    layer.addEventListener('pointerdown', function (e) {
      if (e.target === layer) { e.preventDefault(); close(); }
    });
    closeBtn.addEventListener('click', close);
    doneBtn.addEventListener('click', close);
    clearBtn.addEventListener('click', function () {
      input.value = '';
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      try { if (qid) { localStorage.removeItem(KEY(qid)); localStorage.removeItem(TSKEY(qid)); } } catch (e) { }
      if (qid && window.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD.remove) TD_DRAFT_CLOUD.remove(qid);
      setStatus('本题草稿已清空');
      try { input.focus(); } catch (e) { }
    });
    layer.querySelector('.ts-palette').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ins]'); if (!b) return;
      var s = b.getAttribute('data-ins'), a = input.selectionStart, z = input.selectionEnd, v = input.value;
      input.value = v.slice(0, a) + s + v.slice(z);
      input.selectionStart = input.selectionEnd = a + s.length;
      input.focus();
      scheduleSave();
    });

    var self = {
      toggle: function () { open ? close() : openPad(); },
      open: openPad,
      close: close,
      clear: function () { input.value = ''; try { if (qid) localStorage.removeItem(KEY(qid)); } catch (e) { } if (qid && window.TD_DRAFT_CLOUD && TD_DRAFT_CLOUD.remove) TD_DRAFT_CLOUD.remove(qid); },
      isOpen: function () { return open; },
      capture: function () { flush(true); },
      debug: function () { return { open: open, qid: qid, lines: linesOf(input.value).length }; },
      onChange: null
    };
    return self;
  }

  var TypedScratch = {
    attach: function (button) {
      if (!button) return null;
      if (!instance) instance = create();
      if (button.dataset.typedScratch === '1') return instance;
      /* 页面旧草稿板也会给同一颗按钮绑点击：克隆一份，只留本模块的监听 */
      if (button.parentNode) {
        var fresh = button.cloneNode(true);
        fresh.dataset.typedScratch = '1';
        fresh.dataset.scratchLegacy = 'off';
        button.parentNode.replaceChild(fresh, button);
        button = fresh;
      }
      button.dataset.typedScratch = '1';
      button.addEventListener('click', function () { instance.toggle(); });
      button.setAttribute('aria-pressed', 'false');
      instance.onChange = function (v) { button.setAttribute('aria-pressed', v ? 'true' : 'false'); };
      return instance;
    },
    get instance() { return instance; },
    close: function () { if (instance) instance.close(); },
    isOpen: function () { return !!(instance && instance.isOpen()); },
    capture: function () { if (instance) instance.capture(); }
  };
  window.TypedScratch = TypedScratch;

})(window);
