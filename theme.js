/* theme.js — 淡奶白/暗黑主题
   默认 dark（暗黑，2026-12 需求），不跟随系统暗黑；用户在「设置 → 外观」
   选过浅色就尊重已存的选择。主题入口收进「设置 → 外观」面板，本文件只负责：
   1) 首屏尽早应用已保存主题（避免闪屏）
   2) 暴露 window.TDGetTheme / TDSetTheme 供设置面板读写 */
(function(){
  var root=document.documentElement,KEY='tdsat_theme';
  function stored(){try{return localStorage.getItem(KEY)}catch(e){return null}}
  function curTheme(){var s=stored();return (s==='dark'||s==='light')?s:'dark'}  // 默认 dark（2026-12 需求），不跟随系统
  function apply(t){
    root.setAttribute('data-theme',t);
    /* 手机状态栏/浏览器 UI 也跟着主题走，否则浅色页面顶一条深蓝边。 */
    var meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content', t==='dark' ? '#0a0a0c' : '#f5f7fa');
    /* 侧栏配色始终跟随主题，切换主题时同步刷新侧栏变量。 */
    if(typeof applyRail==='function')applyRail();
  }
  apply(curTheme());  // 首屏尽早设定，避免闪屏

  /* 字号五档（标准/大/特大/超大/巨大）：挂在根节点上，CSS 只放大答题页的题目内容（题干/选项文字/答案预览），
     其他界面元素保持原尺寸。
     只保存在这台设备（设置 → 外观 里切换），不进云端档案。 */
  var FS_KEY='tdsat_fontsize';
  var FS_LEVELS=['lg','xl','xxl','xxxl'];
  function isFS(t){return FS_LEVELS.indexOf(t)>=0}
  function curFS(){var s=null;try{s=localStorage.getItem(FS_KEY)}catch(e){}return isFS(s)?s:'std'}
  function applyFS(t){if(isFS(t))root.setAttribute('data-fontsize',t);else if(root.removeAttribute)root.removeAttribute('data-fontsize');else root.setAttribute('data-fontsize','')}
  applyFS(curFS());
  /* 旧版「紧凑模式 / 全站字号缩放」早已下线：cloud-account 现在延迟加载，
     不能等它来清属性；theme.js 首屏就把旧属性和旧偏好字段清掉，避免页面继续被放大/压窄。 */
  (function cleanupLegacyPrefs(){
    try{
      var raw=localStorage.getItem('tdsat_prefs_v1');
      if(raw){
        var p=JSON.parse(raw);
        if(p&&typeof p==='object'&&('fontScale' in p||'compact' in p)){
          var keep={};
          if(p.calcUnit!==undefined)keep.calcUnit=p.calcUnit;
          localStorage.setItem('tdsat_prefs_v1',JSON.stringify(keep));
        }
      }
    }catch(e){}
    try{
      if(root.removeAttribute){root.removeAttribute('data-compact');root.removeAttribute('data-font-scale');}
    }catch(e2){}
  })();
  window.TDGetFontSize=function(){return curFS()};
  window.TDSetFontSize=function(t){
    t=isFS(t)?t:'std';
    try{localStorage.setItem(FS_KEY,t)}catch(e){console.warn('保存字号失败',e)}
    if(window.TDSync)try{window.TDSync.notify(FS_KEY)}catch(e){console.warn('同步通知未生效',e)}
    applyFS(t);
    /* 字号档位带着 zoom 一起变，答题壳（TDAnsShell）缓存的 --ans-vh 是按旧 zoom 折算的，
       不重算的话底栏会停在放大后的旧位置、被顶出视口。它监听 window resize，这里补一次。 */
    try{window.dispatchEvent(new Event('resize'))}catch(eR){}
  };

  /* 法律/文档静态页不加载 i18n.js，只有页内中英双语和 html[lang]。
     英文模式下标签标题、搜索/分享描述如果仍是中文，页面信息和分享卡片
     就会和正文语言打架。静态页在 head 里声明 td-title-en / td-desc-en，
     这里在首屏统一替换；业务页没有这两个 meta，不会受影响。 */
  function applyDocMeta(){
    try{
      if(localStorage.getItem('tdsat_lang')!=='en')return;
      var d=document.querySelector('meta[name="td-desc-en"]');
      if(d&&d.content){
        var ds=document.querySelectorAll('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]');
        for(var i=0;i<ds.length;i++)ds[i].setAttribute('content',d.content);
      }
      var t=document.querySelector('meta[name="td-title-en"]');
      if(t&&t.content){
        document.title=t.content;
        var ts=document.querySelectorAll('meta[property="og:title"],meta[name="twitter:title"]');
        for(var j=0;j<ts.length;j++)ts[j].setAttribute('content',t.content);
      }
    }catch(e){}
  }
  applyDocMeta();

  /* PWA 清单也要跟界面语言走：静态 HTML 默认挂中文 manifest，英文用户在
     Safari/Chrome「添加到主屏幕」看到的应用名、描述和快捷方式仍会是中文。
     theme.js 在所有页面（含法务静态页）都加载；保留原 link 的 ?v=，只换文件名，
     这样构建版本号仍然有效。 */
  function applyManifestLanguage(){
    try{
      var link=document.querySelector('link[rel="manifest"]');
      if(!link)return;
      var href=link.getAttribute('href')||'';
      var zh=href.replace('manifest-en.webmanifest','manifest.webmanifest');
      if(!/manifest(-en)?\.webmanifest/.test(zh))return;
      var en=localStorage.getItem('tdsat_lang')==='en';
      try{if(!en && new URLSearchParams(location.search).get('mode')==='mock')en=true;}catch(e){}
      link.setAttribute('href',en?zh.replace('manifest.webmanifest','manifest-en.webmanifest'):zh);
    }catch(e){}
  }
  applyManifestLanguage();
  try{window.addEventListener('td-lang-change',applyManifestLanguage);}catch(e){}

  // 供「设置 → 外观」面板调用（单一数据源，避免 key 名散落多处）
  window.TDGetTheme=function(){return curTheme()};
  window.TDSetTheme=function(t){
    t=(t==='dark')?'dark':'light';
    try{localStorage.setItem(KEY,t)}catch(e){console.warn('保存主题失败',e)}
    if(window.TDSync)try{window.TDSync.notify(KEY)}catch(e){console.warn('同步通知未生效',e)}
    apply(t);
  };

  /* 侧栏与主题共用一套配色：不再支持单独换侧栏底色。旧版存过的自定义色在启动时清掉，
     避免换过色的设备在切回浅色/暗黑后仍顶着一条不搭的侧栏。 */
  var RAIL_KEY='tdsat_rail_tint';
  try{localStorage.removeItem(RAIL_KEY)}catch(e){}
  function applyRail(){
    var dark=curTheme()==='dark', t=dark?'#151619':'#ffffff', st=root.style;
    root.setAttribute('data-rail-custom','0');
    var p=dark?{
      ink:'#c3cee0',strong:'#ffffff',muted:'#b7c3d4',icon:'#93a4bd',
      line:'rgba(255,255,255,.10)',hover:'rgba(255,255,255,.07)',active:'rgba(255,255,255,.12)',accent:'#6ea8ff'
    }:{
      ink:'#475467',strong:'#0f172a',muted:'#667085',icon:'#7b8794',
      line:'rgba(16,24,40,.10)',hover:'rgba(15,23,42,.06)',active:'rgba(15,23,42,.08)',accent:'#2f6fed'
    };
    st.setProperty('--rail-bg',t);
    Object.keys(p).forEach(function(k){st.setProperty('--rail-'+k,p[k])});
  }
  applyRail();

  /* 版本自愈（2026-12-21）
     现象：线上早就换成新版，用户却连着几天看到同一套旧界面——旧版里那条
     「只读回顾 · 已锁定」横条明明已经删了，他屏幕上还在。
     原因不在代码，在缓存链：导航超过 SW 的超时窗口就直接读本机 HTML，
     那一屏里的 script 还带着旧的 ?v=，于是脚本也一路走旧缓存。
     对策：这一屏的 ?v= 和线上 release.json 对不上时，静默对齐一次。
     - 每个会话最多对齐一次（key 里存线上版本号，对齐后不再触发，不会循环刷新）
     - 断网、页面不可见、正在输入框里打字时都不动手，绝不打断作答
     - 答案本来就随写随存，刷新不会丢 */
  (function versionSelfHeal() {
    try {
      if (navigator.onLine === false) return;
      var tag = document.querySelector('script[src*="?v="]');
      var src = tag ? (tag.getAttribute('src') || '') : '';
      var m = /[?&]v=([a-z0-9]+)/i.exec(src);
      var mine = m ? m[1] : '';
      if (!mine) return;
      var KEY = 'tdsat_version_aligned';
      var ready = function () {
        fetch('release.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            var live = d && d.version;
            if (!live || live === mine) return;
            try { if (sessionStorage.getItem(KEY) === live) return; } catch (e) { return; }
            if (document.visibilityState === 'hidden') return;
            var a = document.activeElement;
            if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
            try { sessionStorage.setItem(KEY, live); } catch (e) { }
            /* 先告诉 SW 这一跳要拿新 HTML（fresh-nav 窗口内 SW 导航预算放宽到 6s），
               否则 SW 在慢网下又把 1s 前的旧缓存页塞回来，白白多刷一整轮。 */
            try {
              var ctl = navigator.serviceWorker && navigator.serviceWorker.controller;
              if (ctl && ctl.postMessage) {
                ctl.postMessage({ type: 'fresh-nav' });
                setTimeout(function () { location.reload(); }, 120);
                return;
              }
            } catch (eSw) { }
            location.reload();
          })
          .catch(function () { });
      };
      if (document.readyState === 'complete') setTimeout(ready, 1200);
      else window.addEventListener('load', function () { setTimeout(ready, 1200); });
    } catch (e) { }
  })();

  /* 离线/首屏优化：注册 Service Worker（sw.js）。仅在 https 或 localhost 下注册，
     避免 file:// 或非标准环境下报错；注册失败静默忽略，不影响正常浏览。
     updateViaCache:'none' 让浏览器每次导航都重新校验 sw.js，避免旧 SW 卡住离线更新。 */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    var bootSW = function () {
      try {
        navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).then(function () {
          /* 每次联网启动让 SW 静默核对一遍离线清单：只补缺，不重复下载。
             iPad Safari 可能在空间紧张时清掉部分 Cache，用户下次联网打开就自愈。 */
          navigator.serviceWorker.ready.then(function (reg) {
            if (!reg || !reg.active) return;
            if (/offline\.html$/.test(location.pathname)) return;
            /* 第一次打开时 SW 还来不及拦截首屏请求；把这一屏已经下过的
               脚本/CSS 交给 SW 补进缓存，立刻断网刷新也不会只剩骨架。 */
            var warmPage = function () {
              try {
                if (navigator.onLine === false) return;
                if (navigator.connection && navigator.connection.saveData) return;
                var prefix = new URL('./', location.href).pathname;
                var seen = {}, urls = [location.href.split('#')[0]];
                performance.getEntriesByType('resource').forEach(function (en) {
                  var u = en.name;
                  if (!/^https?:/.test(u)) return;
                  var x = new URL(u);
                  if (x.origin !== location.origin || x.pathname.indexOf(prefix) !== 0) return;
                  if (!/\.(?:js|mjs|css)(?:\?|$)/i.test(x.pathname)) return;
                  var k = x.origin + x.pathname;
                  if (seen[k]) return;
                  seen[k] = 1;
                  urls.push(u);
                });
                if (urls.length > 1) reg.active.postMessage({ type: 'cache-page', urls: urls });
              } catch (e) { }
            };
            setTimeout(warmPage, 600);
            var kick = function () {
              if (navigator.onLine === false) return;
              /* 只有用户主动进过「设置 → 离线」并点过补全，才允许后台下整包。
                 默认自动下 8MB 会把 iPad 的带宽占满，表现就是“点任何按钮都要等”。 */
              try { if (localStorage.getItem('tdsat_offline_interest') !== '1') return; } catch (e) {}
              try { if (sessionStorage.getItem('tdsat_offline_selfcheck') === '1') return; sessionStorage.setItem('tdsat_offline_selfcheck', '1'); } catch (e) {}
              try { if (navigator.connection && navigator.connection.saveData) return; } catch (e) {}
              try { reg.active.postMessage({ type: 'warm-offline' }); } catch (e) {}
            };
            /* 整包必须等首屏题库/脚本跑完再补，否则 42MB 会和 747KB 题库抢带宽。
               但 SW 注册本身要尽早：iPad 上题库慢到 20 秒时，晚注册等于离线没装上。 */
            var later = function () {
              if (window.requestIdleCallback) {
                try { requestIdleCallback(kick, { timeout: 15000 }); } catch (e) { setTimeout(kick, 12000); }
              } else {
                setTimeout(kick, 12000);
              }
            };
            if (document.readyState === 'complete') later();
            else window.addEventListener('load', later, { once: true });
          }).catch(function () {});
        }).catch(function () {});
      } catch (e) {}
    };
    /* 首屏优先：SW 安装会顺手缓存页面与脚本（弱网下能到几 MB），
       和题库抢带宽的结果就是“页面一直在转”。等 load 之后歇 5 秒再注册：
       首屏和题库先跑完；离线能力晚几秒装上不影响使用。
       模考页例外：开场页只带目录，点 Start 才拉 900KB 全册；SW 若在
       5 秒时插进来，正好和全册分片抢同一条弱网管道，Start 会被拖到
       20 秒以上。模考页把注册放到 15 秒后，先把整卷交给考生。 */
    var swDelay = /\/exam\.html$/.test(location.pathname) ? 15000 : 5000;
    var startSW = function () { setTimeout(bootSW, swDelay); };
    if (document.readyState === 'complete') startSW();
    else window.addEventListener('load', startSW, { once: true });
  }

  /* 断网提示：只在真断网时出现一条，联网时不占右下角。
     以前这里每次进页面都去 fetch 离线清单、枚举全部 CacheStorage 算进度，
     联网未下完时常驻一条「离线包 24/69」胶囊，压住右下角。
     缓存进度改由 offline.html 自己展示，本文件只负责「现在断网了」这一句。 */
  (function(){
    if(/offline\.html$/.test(location.pathname)) return;
    var el=null;
    function en(){
      try{
        return (window.TDI18n&&window.TDI18n.get&&window.TDI18n.get()==='en')||
          document.documentElement.getAttribute('data-lang')==='en';
      }catch(e){return false}
    }
    function chipText(){ return en()?'Offline mode · answers saved on this device':'离线模式 · 作答已存本机'; }
    function drop(){ if(el&&el.parentNode) el.parentNode.removeChild(el); el=null; }
    function paint(){
      if(el){ var tx=el.querySelector('.chip-text'); if(tx) tx.textContent=chipText(); return; }
      el=document.createElement('div');
      el.id='offlineChip';
      el.setAttribute('role','status');
      el.innerHTML='<span style="width:7px;height:7px;border-radius:50%;background:#34d399;display:inline-block;flex:0 0 auto"></span>'+
        '<span class="chip-text" style="display:inline-block">'+chipText()+'</span>';
      document.body.appendChild(el);
    }
    function check(){ if(navigator.onLine===false) paint(); else drop(); }
    window.addEventListener('offline',check);
    window.addEventListener('online',check);
    window.addEventListener('td-lang-change',function(){ if(el) paint(); });
    if(document.body) check(); else document.addEventListener('DOMContentLoaded',check);
  })();

})();
