/* theme.js — 淡奶白/暗黑主题
   默认永远是 light（淡奶白），不跟随系统暗黑。
   主题入口收进「设置 → 外观」面板，本文件只负责：
   1) 首屏尽早应用已保存主题（避免闪屏）
   2) 暴露 window.TDGetTheme / TDSetTheme 供设置面板读写 */
(function(){
  var root=document.documentElement,KEY='tdsat_theme';
  function stored(){try{return localStorage.getItem(KEY)}catch(e){return null}}
  function curTheme(){var s=stored();return (s==='dark'||s==='light')?s:'light'}  // 默认 light，不跟随系统
  function apply(t){root.setAttribute('data-theme',t)}
  apply(curTheme());  // 首屏尽早设定，避免闪屏

  // 供「设置 → 外观」面板调用（单一数据源，避免 key 名散落多处）
  window.TDGetTheme=function(){return curTheme()};
  window.TDSetTheme=function(t){
    t=(t==='dark')?'dark':'light';
    try{localStorage.setItem(KEY,t)}catch(e){console.warn('保存主题失败',e)}
    if(window.TDSync)try{window.TDSync.notify(KEY)}catch(e){console.warn('同步通知未生效',e)}
    apply(t);
  };

  /* 离线/首屏优化：注册 Service Worker（sw.js）。仅在 https 或 localhost 下注册，
     避免 file:// 或非标准环境下报错；注册失败静默忽略，不影响正常浏览。
     updateViaCache:'none' 让浏览器每次导航都重新校验 sw.js，避免旧 SW 卡住离线更新。 */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      try { navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }); } catch (e) {}
    });
  }

  /* 离线提示：只在断网时出现，不挡操作。作答始终在本机，离线也能继续做题。 */
  (function(){
    var el=null;
    function paint(){
      var off=(navigator.onLine===false);
      if(!off){ if(el&&el.parentNode) el.parentNode.removeChild(el); el=null; return; }
      if(el) return;
      el=document.createElement('div');
      el.setAttribute('role','status');
      el.style.cssText='position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;'+
        'display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;'+
        'background:rgba(15,39,68,.88);color:#fff;font:600 12px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;'+
        'box-shadow:0 6px 18px rgba(15,39,68,.18);pointer-events:none;white-space:nowrap';
      el.innerHTML='<span style="width:7px;height:7px;border-radius:50%;background:#34d399;display:inline-block"></span>离线模式 · 作答已存本机';
      document.body.appendChild(el);
    }
    window.addEventListener('offline',paint);
    window.addEventListener('online',function(){ paint(); setTimeout(paint,1600); });
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',paint); else paint();
  })();

  /* 侧栏加一个不抢眼的「离线可用」入口：检查缓存 / 一键补全，不改变原有导航结构。 */
  (function(){
    function add(){
      try{
        var rail=document.querySelector('.site-rail');
        if(!rail || document.getElementById('railOffline')) return;
        var a=document.createElement('a');
        a.id='railOffline'; a.href='offline.html'; a.textContent='离线可用';
        a.setAttribute('title','检查或补全离线缓存');
        var back=rail.querySelector('.rail-back');
        rail.insertBefore(a, back || null);
      }catch(e){}
    }
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',add); else add();
  })();
})();
