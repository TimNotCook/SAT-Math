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
  }
  apply(curTheme());  // 首屏尽早设定，避免闪屏

  // 供「设置 → 外观」面板调用（单一数据源，避免 key 名散落多处）
  window.TDGetTheme=function(){return curTheme()};
  window.TDSetTheme=function(t){
    t=(t==='dark')?'dark':'light';
    try{localStorage.setItem(KEY,t)}catch(e){console.warn('保存主题失败',e)}
    if(window.TDSync)try{window.TDSync.notify(KEY)}catch(e){console.warn('同步通知未生效',e)}
    apply(t);
  };

  /* 侧栏底色：只作用于左侧导航，用户从「设置 → 外观」选预设或原生取色器。
     一个底色够用，字色/分隔线/选中态按亮度自动配深浅，避免自定义色把字洗没。 */
  var RAIL_KEY='tdsat_rail_tint';
  function railStored(){try{return localStorage.getItem(RAIL_KEY)}catch(e){return null}}
  function normHex(v){
    v=String(v||'').trim();
    if(/^#[0-9a-f]{6}$/i.test(v))return v.toLowerCase();
    if(/^#[0-9a-f]{3}$/i.test(v))return ('#'+v[1]+v[1]+v[2]+v[2]+v[3]+v[3]).toLowerCase();
    return '';
  }
  function lum(hex){
    var c=[1,3,5].map(function(i){var x=parseInt(hex.substr(i,2),16)/255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)});
    return .2126*c[0]+.7152*c[1]+.0722*c[2];
  }
  var RAIL_VARS=['--rail-bg','--rail-ink','--rail-strong','--rail-muted','--rail-icon','--rail-line','--rail-hover','--rail-active','--rail-accent'];
  var RAIL_DEFAULT='#ffffff';
  function applyRail(tint){
    var raw=normHex(tint), t=raw||RAIL_DEFAULT, st=root.style;
    /* 默认白底：不再跟随暗黑主题把侧栏刷成黑条；用户选过色才覆盖。
       data-rail-custom 给窄屏 CSS 用：默认白底时顶部导航仍走暗色，避免暗黑页顶一条白杠。 */
    root.setAttribute('data-rail-custom',raw?'1':'0');
    var dark=lum(t)<.46;
    var p=dark?{
      ink:'#c3cee0',strong:'#ffffff',muted:'rgba(255,255,255,.62)',icon:'#93a4bd',
      line:'rgba(255,255,255,.10)',hover:'rgba(255,255,255,.07)',active:'rgba(255,255,255,.12)',accent:'#6ea8ff'
    }:{
      ink:'#475467',strong:'#0f172a',muted:'#667085',icon:'#7b8794',
      line:'rgba(16,24,40,.10)',hover:'rgba(15,23,42,.06)',active:'rgba(15,23,42,.08)',accent:'#2f6fed'
    };
    st.setProperty('--rail-bg',t);
    Object.keys(p).forEach(function(k){st.setProperty('--rail-'+k,p[k])});
  }
  window.TDGetRailTint=function(){return normHex(railStored())};
  window.TDSetRailTint=function(t){
    t=normHex(t);
    /* 显式选白也要记住：桌面默认就是白底，但暗色窄屏默认走深色顶栏，
       只有用户主动选过色（含白色）才让所选颜色贯穿手机。 */
    try{ t?localStorage.setItem(RAIL_KEY,t):localStorage.removeItem(RAIL_KEY) }catch(e){console.warn('保存侧栏颜色失败',e)}
    applyRail(t);
  };
  applyRail(railStored());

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
       和题库抢带宽的结果就是“页面一直在转”。等 load 之后再歇 1.2 秒注册，
       首屏先跑完；离线能力晚一两秒装上不影响使用。 */
    var startSW = function () { setTimeout(bootSW, 1200); };
    if (document.readyState === 'complete') startSW();
    else window.addEventListener('load', startSW, { once: true });
  }

  /* 离线状态：断网时显示「离线模式」；联网但缓存没下完时显示进度并链接到离线页。
     有了这个提示，用户不会在 4MB 还没缓存完时就断网，避免“离线打不开”。 */
  (function(){
    if(/offline\.html$/.test(location.pathname)) return;
    var el=null, timer=null, total=0, stopped=false, collapseTimer=null, lastText='', lastTone='', swReady=false;
    function drop(){ if(el&&el.parentNode) el.parentNode.removeChild(el); el=null; clearTimeout(collapseTimer); }
    function scheduleCollapse(ms){
      clearTimeout(collapseTimer);
      if(!el) return;
      collapseTimer=setTimeout(function(){ if(el) el.classList.add('chip-collapsed'); }, ms||9000);
    }
    function build(){
      el=document.createElement('div');
      el.id='offlineChip';
      el.setAttribute('role','status');
      /* 位置交给 app.css 的 #offlineChip（右下角、避让底部分页器），这里只管外观。 */
      el.style.cssText='display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;'+
        'background:rgba(15,39,68,.88);color:#fff;text-decoration:none;font:600 12px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;'+
        'box-shadow:0 6px 18px rgba(15,39,68,.18);white-space:nowrap;max-width:calc(100vw - 20px);'+
        'cursor:pointer;user-select:none;-webkit-user-select:none';
      /* 展开 9 秒后缩成一个小圆点：常驻的长条会一直盖住右下角（成绩表数字、分页器都在那儿）。
         点圆点先展开完整提示，展开状态下再点才跳去离线页。 */
      el.addEventListener('click',function(){
        if(el.classList.contains('chip-collapsed')){
          el.classList.remove('chip-collapsed');
          scheduleCollapse();
          return;
        }
        var href=el.getAttribute('data-href');
        if(href) location.href=href;
      });
      document.body.appendChild(el);
    }
    function paint(text,tone,href){
      if(!el) build();
      el.setAttribute('data-href', href||'');
      el.title=text;
      var changed=(text!==lastText || tone!==lastTone);
      lastText=text; lastTone=tone;
      el.innerHTML='<span style="width:7px;height:7px;border-radius:50%;background:'+tone+';display:inline-block;flex:0 0 auto"></span>'+
        '<span class="chip-text" style="display:inline-block">'+text+'</span>';
      if(changed) { el.classList.remove('chip-collapsed'); scheduleCollapse(); }
      /* 断网时这条提示是唯一的状态反馈，别缩：一直展开。 */
      if(navigator.onLine===false){ el.classList.remove('chip-collapsed'); clearTimeout(collapseTimer); }
    }
    function pickCurrentCache(names){
      if(!names.length) return Promise.resolve(null);
      var url=new URL('__offline-version__',location.href).href;
      return Promise.all(names.map(function(k){
        return caches.open(k).then(function(c){return c.match(url);}).then(function(r){return r?r.text():'';})
          .then(function(t){
            var parts=String(t).split('|');
            return {k:k, ts:Number(parts[1])||0};
          }).catch(function(){return {k:k,ts:0};});
      })).then(function(rows){
        rows.sort(function(a,b){return b.ts-a.ts;});
        return (rows[0] && rows[0].ts) ? rows[0].k : null;
      });
    }
    function coverage(list){
      var expected={};
      /* 清单里是相对文件，站点根路径 '/'（/SAT-Math/）单独算一项。 */
      try{ expected[new URL('./',location.href).pathname]=1; }catch(e){}
      (list||[]).forEach(function(p){
        try{ expected[p ? new URL(p,location.href).pathname : new URL('./',location.href).pathname]=1; }catch(e){}
      });
      var keys=Object.keys(expected);
      return caches.keys().then(function(cs){
        var mine=cs.filter(function(k){return /^satmath-/.test(k)&&!/engine/.test(k);});
        return pickCurrentCache(mine).then(function(pick){
          var use=pick?[pick]:mine;
          return Promise.all(use.map(function(k){
            return caches.open(k).then(function(c){return c.keys();}).then(function(rs){
              var out={};
              rs.forEach(function(r){ try{ out[new URL(r.url).pathname]=1; }catch(e){} });
              return out;
            });
          })).then(function(sets){
            var have={}; sets.forEach(function(set){ Object.keys(set).forEach(function(k){ have[k]=1; }); });
            var missing=keys.filter(function(k){ return !have[k]; });
            return {n:keys.length-missing.length,total:keys.length};
          });
        });
      });
    }
    function check(){
      if(stopped) return;
      if(navigator.onLine===false){ paint('离线模式 · 作答已存本机','#34d399',null); return; }
      if(!window.caches || !navigator.serviceWorker) return;
      navigator.serviceWorker.getRegistration().then(function(reg){
        if(!reg || (!reg.active && !swReady)){ paint('离线包准备中…','#fbbf24','offline.html'); clearTimeout(timer); timer=setTimeout(check,2000); return; }
        return fetch('offline-manifest.json',{cache:'no-cache'}).then(function(r){return r.ok?r.json():[];})
          .then(function(list){return coverage(Array.isArray(list)?list:[]);})
          .catch(function(){return {n:0,total:0};});
      }).then(function(cov){
        if(!cov) return;
        var n=cov.n, total=cov.total;
        if(!total){ paint('离线包清单读取失败，点此检查','#fbbf24','offline.html'); clearTimeout(timer); timer=setTimeout(check,2500); return; }
        if(n>=total){
          paint('离线包已就绪','#34d399',null); stopped=true;
          setTimeout(drop,2600); return;
        }
        paint('离线包 '+n+'/'+total+'，点此补全','#fbbf24','offline.html');
        clearTimeout(timer); timer=setTimeout(check,2500);
      }).catch(function(){});
    }
    /* Safari 的 getRegistration().active 可能晚一拍；ready resolve 后就算已激活。 */
    if(navigator.serviceWorker && navigator.serviceWorker.ready){
      navigator.serviceWorker.ready.then(function(){ swReady=true; stopped=false; check(); }).catch(function(){});
    }
    window.addEventListener('offline',function(){ stopped=false; check(); });
    window.addEventListener('online',function(){ stopped=false; check(); });
    function start(){ if(document.body) check(); else document.addEventListener('DOMContentLoaded',check); }
    start();
  })();

})();
