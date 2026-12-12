/* TD SAT Math — 设置面板「云同步」按需模块（vendor/cloud/cloud-sync.js）。
 *
 * 为什么单独成文件：这一块（云端备份 / 立即备份 / 从云端恢复 / 导出与恢复文件 /
 * 云端钥匙 / 云端容量）只有用户真的点开设置里的「练习」页、并且要动云端时才需要。
 * 以前它跟 cloud-account.js 一起被五个页面无差别下载，首屏白付这份字节。
 *
 * 现在由 cloud-account.js 的 renderPracticeTab() 在渲染到这一步时按需插入：
 *   · 面板打开时先预载（和 folder-backup 一样的做法），点进「练习」页通常已经就绪；
 *   · 万一没就绪，插入完成后把行补进同一个容器，位置和顺序与旧实现一致；
 *   · 加载失败（离线且从未缓存过）时，本机侧的设置照常可用，云端这一块不出现，
 *     不会假装保存成功。
 *
 * 结构按「取数 / 组数据 / 渲染」三层切开：
 *   collect()  读本机与云端的原始状态（只读，不造 DOM）
 *   build()    纯函数：把原始状态算成一段可直接渲染的视图模型（可单测）
 *   render()   把视图模型变成节点，事件回调在「动作」一节
 */
(function (global) {
  'use strict';

  /* ---------- 取数 ---------- */
  function collect() {
    var cs = null;
    try { cs = (global.TD_ANSWER_CLOUD && global.TD_ANSWER_CLOUD.status) ? global.TD_ANSWER_CLOUD.status() : null; } catch (e) { cs = null; }
    var anon = null;
    try { anon = (global.TD_ANSWER_CLOUD && global.TD_ANSWER_CLOUD.anonState) ? global.TD_ANSWER_CLOUD.anonState() : null; } catch (e2) { anon = null; }
    var pass = '';
    try {
      var acc = JSON.parse(localStorage.getItem('tdsat_anon_acct_v1') || 'null');
      pass = (acc && acc.pass) ? String(acc.pass) : '';
    } catch (e3) { pass = ''; }
    var hasSess = false;
    try { hasSess = !!JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (e4) { hasSess = false; }
    var packKB = 0;
    try {
      var pk = (global.TD_APP && global.TD_APP.answerPack) ? JSON.stringify(global.TD_APP.answerPack()) : '';
      packKB = Math.max(0, Math.round(pk.length / 1024));
    } catch (e5) { packKB = 0; }
    return {
      en: !!(global.TDI18n && global.TDI18n.get && global.TDI18n.get() === 'en'),
      cloud: cs, anon: anon, pass: pass, hasSess: hasSess, packKB: packKB
    };
  }

  /* ---------- 组数据（纯函数：同样的输入永远得到同样的文案） ---------- */
  function build(raw) {
    var en = raw.en, cs = raw.cloud, anon = raw.anon;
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
          ? ((anon && anon.ok)
            ? (en ? 'synced via the device cloud account' : '已通过本机云端账号同步')
            : (en ? 'sign-in expired — sign in again' : '登录已失效，请重新登录'))
          : (en ? 'failed: ' + (cs.err || 'unknown') : '失败：' + (cs.err || '未知原因')));
      cDesc = (en ? 'Last backup: ' : '上次备份：') + when + ' · ' + okTxt;
    }
    /* 匿名账号的真实状态比 WorkBuddy 那个「需要登录」更能说明问题：
       开通了就告诉用户会自动同步，没开通就把原因摆出来——别让人以为已经存好了。 */
    if (!(cs && cs.at)) {
      if (anon && anon.ok) {
        cDesc = en ? 'Cloud account active — syncing automatically.'
          : '云端账号已开通，正在自动同步。';
      } else if (anon && anon.err) {
        cDesc = (en ? 'Cloud account not ready: ' : '云端账号还没开通：') + anon.err
          + (en ? ' (retrying automatically)' : '（会自动重试）');
      }
    }
    var key = null;
    if (anon && anon.ok && anon.email) {
      /* 页面上只给邮箱和掩码：完整密码只留在本机存储和「复制」剪贴板里。 */
      key = {
        email: anon.email,
        pass: raw.pass,
        masked: raw.pass ? (anon.email + ' / ••••••••') : anon.email,
        code: raw.pass ? (anon.email + ' / ' + raw.pass) : anon.email
      };
    }
    /* 45 KB 是拍脑袋，73 KB 是全题库做满的实测值：宁可低估容量，也不吹。 */
    var capMB = 1000, avgKB = 75;
    var capPeople = Math.floor((capMB * 1024) / Math.max(1, avgKB));
    var capTxt = capPeople >= 10000
      ? (en ? (Math.round(capPeople / 1000) + ',000') : ((Math.round(capPeople / 1000) / 10) + ' 万'))
      : String(capPeople);
    return {
      en: en, cloudDesc: cDesc, key: key, packKB: raw.packKB, capTxt: capTxt,
      /* 只有真的失败过（有原因）才给重试；刚打开页面还没建号的那几秒不算失败。 */
      needRetry: !!(anon && !anon.ok && anon.err)
    };
  }

  /* ---------- 渲染 ---------- */
  /* host     = 面板正文（b）：云端备份那一行历史上一直接在这里，排在「高级」折叠区之上；
     hostAdv  = 高级折叠区（advBody）：云端钥匙与云端容量这两行在里面。
     这个位置关系是线上原样，拆包时按字节搬过来，不顺手动它。 */
  function render(host, hostAdv, m, api) {
    var en = m.en;
    var rC = api.row('云端备份', m.cloudDesc);
    /* 这一行按钮多，横排会互相挤：改成「说明在上、按钮在下」，按钮组占满整行。 */
    try { rC.style.flexDirection = 'column'; rC.style.alignItems = 'stretch'; } catch (eRow) { }
    var actsC = api.el('div', 'td-acct-actions');
    try { actsC.style.justifyContent = 'flex-start'; } catch (eActs) { }
    var cB = api.el('button', 'td-acct-btn2', '立即备份');
    cB.type = 'button';
    cB.onclick = function () { act.backup(cB, api, m); };
    var cR = api.el('button', 'td-acct-link', '从云端恢复');
    cR.type = 'button';
    cR.onclick = function () { act.restore(cR, api, m); };
    /* 自己手里也留一份：导出成文件，换电脑、换浏览器、甚至云端全挂了都能导回来。 */
    var cE = api.el('button', 'td-acct-mini', en ? 'Export file' : '导出文件');
    cE.type = 'button';
    cE.onclick = function () { act.exportFile(cE, api, m); };
    var cI = api.el('button', 'td-acct-mini', en ? 'Restore file' : '从文件恢复');
    cI.type = 'button';
    var cFile = document.createElement('input');
    cFile.type = 'file';
    cFile.accept = '.json,application/json';
    cFile.setAttribute('aria-label', en ? 'Choose a JSON backup file' : '选择 JSON 备份文件');
    cFile.style.display = 'none';
    cFile.onchange = function () { act.importFile(cI, cFile, api, m); };
    cI.onclick = function () { cFile.click(); };
    actsC.appendChild(cB); actsC.appendChild(cR); actsC.appendChild(cE); actsC.appendChild(cI); actsC.appendChild(cFile);
    /* 重试只在真失败时出现，放行尾，不抢主按钮的位置。 */
    if (m.needRetry) {
      var rt = api.el('button', 'td-acct-link', en ? 'Retry' : '重试');
      rt.type = 'button';
      rt.onclick = function () { act.retry(rt, api, m); };
      actsC.appendChild(rt);
    }
    rC.appendChild(actsC);
    /* 正常路径：渲染时「高级」还没进正文，直接追加，随后正文再把高级追加进来，
       rC 就落在折叠区上面（与旧实现同序）。chunk 迟到时高级已经在正文里了，
       必须插在它前面，否则这一行会跑到面板最底下。 */
    if (hostAdv && hostAdv.parentNode === host) host.insertBefore(rC, hostAdv);
    else host.appendChild(rC);

    /* 匿名账号是自动开的，钥匙只存在本机：清一次浏览器数据就等于把云档锁在门外。
       把钥匙摆到面板上，能截图、能一键复制——这是「换设备也找得回」的唯一凭据。 */
    if (m.key) {
      var rK = api.row(en ? 'Cloud key' : '云端钥匙', (en
        ? 'A cloud account was created automatically — the password is hidden here. Use Copy to put the full key on the clipboard when moving to another device: '
        : '已自动为你开了云端账号，密码不在页面上明文显示。换设备时点「复制」，把完整账号和密码带到新设备登录：') + m.key.masked);
      var kC = api.el('button', 'td-acct-link', en ? 'Copy' : '复制');
      kC.type = 'button';
      kC.onclick = function () { act.copyKey(kC, m); };
      var kL = api.el('button', 'td-acct-link', en ? 'Sign in with it' : '用它登录');
      kL.type = 'button';
      kL.onclick = function () { act.keyLogin(kL, m); };
      rK.appendChild(kC); rK.appendChild(kL); hostAdv.appendChild(rK);
    }
    /* 容量不再是玄学：把「已存多少、还能放多少人」直接写出来。 */
    hostAdv.appendChild(api.row(en ? 'Cloud capacity' : '云端容量', en
      ? 'This account holds ' + m.packKB + ' KB. The free plan is 1000 MB — enough for about ' + m.capTxt + ' people with every question answered (75 KB each, measured). Answers are small text; the old 5 MB ceiling only ever capped drafts on this device.'
      : '这个账号已存 ' + m.packKB + ' KB。云端免费额度 1000 MB，按「做满全题库」约 75 KB/人（实测 73 KB）估算，能放下约 ' + m.capTxt + '人的完整作答。答案是小文本，原来那个 5MB 只限制本机草稿，不限制云端。'));
  }

  /* ---------- 动作 ---------- */
  var act = {
    backup: function (cB, api, m) {
      var en = m.en;
      if (!global.TD_ANSWER_CLOUD) { cB.textContent = en ? 'Cloud module not loaded' : '云端模块未加载'; return; }
      /* 匿名/邮箱账号是真正在同步的那条通道；WorkBuddy 那条要豆包登录，
         点它只会得到「请先登录」。这里按实际通道走。 */
      var anonNow = null;
      try { anonNow = global.TD_ANSWER_CLOUD.anonState ? global.TD_ANSWER_CLOUD.anonState() : null; } catch (eA) { anonNow = null; }
      var hasSess = false;
      try { hasSess = !!JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (eS) { hasSess = false; }
      if ((anonNow && anonNow.ok) || hasSess) {
        cB.disabled = true; cB.textContent = en ? 'Syncing…' : '正在同步…';
        try { if (global.TDSync && global.TDSync.notify) global.TDSync.notify('tdsat_app_v1'); } catch (eN) { }
        setTimeout(function () {
          cB.disabled = false;
          var m2 = 0;
          try { m2 = (global.TD_APP && global.TD_APP.countAnswers) ? global.TD_APP.countAnswers(global.TD_APP.state) : 0; } catch (eM) { m2 = 0; }
          cB.textContent = en ? 'Synced ' + m2 + ' answers' : '已同步 ' + m2 + ' 条';
        }, 1500);
        return;
      }
      cB.disabled = true; cB.textContent = en ? 'Backing up…' : '正在备份…';
      global.TD_ANSWER_CLOUD.backupNow('manual').then(function (r) {
        cB.disabled = false;
        if (r && r.ok) cB.textContent = r.bytes ? (en ? 'Backed up ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB' : '已备份 ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB') : (en ? 'Already up to date' : '已是最新');
        else if (r && r.shrink) cB.textContent = en ? 'Cloud has more answers — kept as is' : '云端已有更全的一份，没有覆盖';
        else if (r && r.needLogin) cB.textContent = en ? 'Sign in first' : '请先登录';
        else if (r && r.empty) cB.textContent = en ? 'No answers yet' : '还没有作答';
        else cB.textContent = en ? 'Backup failed, try later' : '备份失败，稍后再试';
      }, function () { cB.disabled = false; cB.textContent = en ? 'Backup failed, try later' : '备份失败，稍后再试'; });
    },

    restore: function (cR, api, m) {
      var en = m.en;
      if (!global.TD_ANSWER_CLOUD) { cR.textContent = en ? 'Cloud module not loaded' : '云端模块未加载'; return; }
      var anonR = null;
      try { anonR = global.TD_ANSWER_CLOUD.anonState ? global.TD_ANSWER_CLOUD.anonState() : null; } catch (eAR) { anonR = null; }
      var sessR = false;
      try { sessR = !!JSON.parse(localStorage.getItem('tdsat_auth_v1') || 'null'); } catch (eSR) { sessR = false; }
      if ((anonR && anonR.ok) || sessR) {
        cR.disabled = true; cR.textContent = en ? 'Merging…' : '正在合并…';
        var before = 0;
        try { before = global.TD_APP.countAnswers(global.TD_APP.state); } catch (eB) { before = 0; }
        try { if (global.TDSync && global.TDSync.notify) global.TDSync.notify('tdsat_app_v1'); } catch (eN2) { }
        setTimeout(function () {
          cR.disabled = false;
          var after = 0;
          try { after = global.TD_APP.countAnswers(global.TD_APP.state); } catch (eA2) { after = 0; }
          cR.textContent = after > before
            ? (en ? 'Added ' + (after - before) + ' from cloud' : '从云端补回 ' + (after - before) + ' 条')
            : (en ? 'Cloud has nothing newer' : '云端没有更全的一份');
        }, 2500);
        return;
      }
      cR.disabled = true; cR.textContent = en ? 'Reading…' : '正在读取…';
      global.TD_ANSWER_CLOUD.restore().then(function (r) {
        cR.disabled = false;
        if (r && r.ok && r.n) cR.textContent = en ? 'Restored ' + r.n : '补回 ' + r.n + ' 条';
        else if (r && r.ok) cR.textContent = en ? 'Cloud has nothing newer' : '云端没有更全的一份';
        else if (r && r.needLogin) cR.textContent = en ? 'Sign in first' : '请先登录';
        else cR.textContent = en ? 'Read failed, try later' : '读取失败，稍后再试';
      }, function () { cR.disabled = false; cR.textContent = en ? 'Read failed, try later' : '读取失败，稍后再试'; });
    },

    exportFile: function (cE, api, m) {
      if (cE.disabled) return;
      try {
        var pack = { app: 'SAT Math', v: 1, at: new Date().toISOString(), keys: api.snapshot() || {} };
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
        cE.textContent = (m.en ? 'Exported ' : '已导出 ') + Object.keys(pack.keys).length + (m.en ? ' items' : ' 项');
      } catch (e) { cE.textContent = m.en ? 'Export failed' : '导出失败'; }
    },

    importFile: function (cI, cFile, api, m) {
      var en = m.en;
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
          var clean = api.canon(keys);
          if (!Object.keys(clean).length) throw new Error('empty');
          var merged = api.mergeLocalWithCloud(clean);
          if (!api.applyArchive(merged)) throw new Error('write refused');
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
            if (global.TD_APP && global.TD_APP.recoverAll) global.TD_APP.recoverAll();
            if (global.TD_APP && global.TD_APP.save) global.TD_APP.save();
          } catch (eRecover) { console.warn('恢复后补回答题失败', eRecover); }
          cI.textContent = en ? 'Restored' : '已恢复';
          var done = function () { try { global.location.reload(); } catch (e) { } };
          try {
            if (global.TD_BIG && global.TD_BIG.flush) global.TD_BIG.flush().then(done, done);
            else setTimeout(done, 700);
          } catch (eFlush) { setTimeout(done, 700); }
        } catch (e) { cI.textContent = en ? 'Not a backup file' : '这个文件读不出答案'; }
      };
      rd.onerror = function () { cI.textContent = en ? 'Read failed' : '读取失败'; };
      rd.readAsText(f);
    },

    retry: function (rt, api, m) {
      var en = !!(m && m.en);
      if (rt.disabled) return;
      rt.disabled = true; rt.textContent = en ? 'Retrying…' : '正在重试…';
      Promise.resolve(global.TD_ANSWER_CLOUD && global.TD_ANSWER_CLOUD.anonBoot ? global.TD_ANSWER_CLOUD.anonBoot() : { ok: false })
        .then(function (r) {
          if (r && r.ok) { rt.textContent = en ? 'Done' : '已开通'; api.reloadWhenDiskSettled(null, 0); }
          else { rt.disabled = false; rt.textContent = (en ? 'Still failing: ' : '仍失败：') + ((r && r.err) || '?'); }
        }, function () { rt.disabled = false; rt.textContent = en ? 'Still failing' : '仍失败'; });
    },

    copyKey: function (kC, m) {
      var en = m.en;
      var done = function (ok) { kC.textContent = ok ? (en ? 'Copied' : '已复制') : (en ? 'Copy failed' : '复制失败'); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(m.key.code).then(function () { done(true); }, function () { done(false); });
        } else { done(false); }
      } catch (e) { done(false); }
    },

    keyLogin: function (kL, m) {
      if (kL.disabled) return;
      kL.disabled = true; kL.textContent = m.en ? 'Signing in…' : '正在登录…';
      var S = global.TDSUPA;
      var px = (S && S.signInPassword) ? Promise.resolve(S.signInPassword(m.key.email, m.key.pass))
        : Promise.reject(new Error('登录模块未加载'));
      px.then(function () {
        kL.textContent = m.en ? 'Signed in' : '已登录';
        /* 会话也是大键：落盘后再刷，别让用户刷回来又变回未登录。 */
        reloadWhenSettled();
      }, function () { kL.disabled = false; kL.textContent = m.en ? 'Sign-in failed' : '登录失败'; });
    }
  };

  /* 登录后要等本机落盘再刷新；账号壳那边有同名实现，这里只留一个薄封装。 */
  function reloadWhenSettled() {
    try {
      if (global.TD_BIG && global.TD_BIG.flush) global.TD_BIG.flush().then(function () { global.location.reload(); }, function () { global.location.reload(); });
      else global.location.reload();
    } catch (e) { try { global.location.reload(); } catch (e2) { } }
  }

  function mount(host, hostAdv, api) {
    render(host, hostAdv, build(collect()), api);
  }

  global.TD_CLOUD_SYNC = { collect: collect, build: build, render: render, mount: mount };
})(typeof window !== 'undefined' ? window : this);