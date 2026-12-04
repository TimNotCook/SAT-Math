/* 做题时收起左侧全站导航：入口页仍保留导航，进入答题视图后自动让出 216px，
   边缘留一枚低对比的小把手，随时可以展开。状态按浏览器记住，下次做题沿用。 */
(function () {
  'use strict';
  var KEY = 'tdsat_rail_collapsed_v1';
  var btn = null, rail = null, mo = null;

  function readCollapsed() {
    try { var v = localStorage.getItem(KEY); return v === null ? false : v === '1'; }
    catch (e) { return true; }
  }
  function writeCollapsed(v) {
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { }
  }
  function answering() {
    var q = document.getElementById('questionView');
    var a = document.getElementById('stage-answer');
    return !!((q && !q.hidden) || (a && !a.hidden));
  }
  function sync() {
    if (!btn) return;
    var on = answering();
    var wide = window.innerWidth >= 1000;
    var collapsed = on && wide && readCollapsed();
    document.body.classList.toggle('rail-collapsed', !!collapsed);
    /* 收起状态本来就是 display:none，不能把这种情况当成“侧栏坏了”把把手也藏掉；
       否则一收起就没有任何办法再展开。只有“没收起却被别的页面规则藏掉”才收把手。 */
    var railGone = !rail || (!collapsed && getComputedStyle(rail).display === 'none');
    /* 展开时导航就在脸上，边缘那块「无名白片」只会是噪音；只在收起后露出带「导航」标签的把手。 */
    var hide = !on || railGone || !collapsed;
    if (btn.hidden !== hide) btn.hidden = hide;
    btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    btn.setAttribute('aria-label', collapsed ? '展开导航' : '收起导航');
    btn.title = collapsed ? '展开侧栏' : '收起侧栏';
  }
  function toggle() {
    if (!answering()) return;
    writeCollapsed(!readCollapsed());
    sync();
  }
  /* 手机（<1000px）上侧栏会横过来、换行成三排，把首屏挤掉一大截。
     2026-12-04 反馈：旁边的东西能不能收回去。手机上默认收成「品牌 + 菜单」一行，
     点菜单再展开；展开状态按浏览器记住。桌面逻辑（答题时让出 216px）不变。 */
  var MKEY = 'tdsat_rail_mobile_open_v1';
  var menuBtn = null;
  function mobile() { return window.innerWidth < 1000; }
  function syncMobile() {
    if (!rail) return;
    var open = false;
    try { open = localStorage.getItem(MKEY) === '1'; } catch (e) { }
    var on = mobile() && open;
    document.body.classList.toggle('rail-open', !!on);
    if (menuBtn) menuBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  function mountMenu() {
    if (!rail || menuBtn) return;
    menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'rail-menu';
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.innerHTML = '<span>菜单</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M3 10h14M3 14h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    menuBtn.addEventListener('click', function () {
      var open = !document.body.classList.contains('rail-open');
      try { localStorage.setItem(MKEY, open ? '1' : '0'); } catch (e) { }
      document.body.classList.toggle('rail-open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    var brand = rail.querySelector('.rail-brand');
    if (brand && brand.parentNode) brand.parentNode.insertBefore(menuBtn, brand.nextSibling);
    else rail.insertBefore(menuBtn, rail.firstChild);
  }

  function mount() {
    rail = document.querySelector('.site-rail');
    if (!rail) return;
    mountMenu();
    syncMobile();
    window.addEventListener('resize', syncMobile);
    if (!document.getElementById('btnRailToggle')) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btnRailToggle';
      btn.className = 'rail-toggle';
      btn.innerHTML = '<span class="rail-toggle-label">导航</span><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3" width="15" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.5 3.2v13.6" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".55"/><path class="rail-chev" d="M12.3 7.2 9.9 10l2.4 2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
      btn.addEventListener('click', toggle);
      document.body.appendChild(btn);
    } else {
      btn = document.getElementById('btnRailToggle');
    }
    if (!mo) {
      mo = new MutationObserver(function () { sync(); mo.takeRecords(); });
      mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
      window.addEventListener('resize', sync);
    }
    sync();
  }

  var css = document.createElement('style');
  css.textContent = [
    '.rail-toggle{position:fixed;left:216px;top:50%;transform:translateY(-50%);z-index:46;width:34px;height:64px;padding:0;border:1px solid var(--line,#e6eaf0);border-left:0;border-radius:0 10px 10px 0;background:rgba(255,255,255,.94);color:#64748b;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;cursor:pointer;opacity:.6;box-shadow:2px 0 10px rgba(15,23,42,.06);transition:opacity .16s ease,left .2s ease,background .16s ease}',
    '.rail-toggle-label{font-size:11px;font-weight:650;line-height:1;letter-spacing:1px;writing-mode:vertical-rl}',
    '.rail-toggle:hover,.rail-toggle:focus-visible{opacity:1;background:#fff;color:#334155;outline:none}',
    '.rail-toggle svg{width:16px;height:16px;display:block;transition:transform .2s ease}',
    '.rail-toggle .rail-chev{transition:transform .2s ease}',
    '.rail-toggle[hidden]{display:none!important}',
    'body.rail-collapsed .rail-toggle{left:0;border-left:1px solid var(--line,#e6eaf0);opacity:.5}',
    'body.rail-collapsed .rail-toggle:hover{opacity:1}',
    'body.rail-collapsed .rail-toggle svg{transform:rotate(180deg)}',
    '@media(min-width:1000px){body.site-shell.rail-collapsed{padding-left:0!important}}',
    'body.site-shell.rail-collapsed .site-rail{display:none!important;width:0!important;padding:0!important;border:0!important}',
    '@media(max-width:999px){.rail-toggle{display:none!important}body.site-shell.rail-collapsed{padding-left:0!important}}',
    /* 手机导航折叠：默认只留品牌 + 菜单一行；点开才铺出链接 */
    '.site-rail .rail-menu{display:none;align-items:center;gap:6px;padding:8px 12px;border:1px solid var(--line,#e6eaf0);border-radius:999px;background:#fff;color:#334155;font:600 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;cursor:pointer;min-height:36px}',
    '.site-rail .rail-menu svg{width:16px;height:16px;display:block}',
    '@media(max-width:999px){',
    '.site-rail{position:relative}',
    '.site-rail .rail-brand{flex:1 0 100%;padding-right:96px}',
    '.site-rail .rail-menu{display:inline-flex!important;position:absolute;top:8px;right:12px;margin:0}',
    'body.site-shell:not(.rail-open) .site-rail>a:not(.rail-brand),',
    'body.site-shell:not(.rail-open) .site-rail .rail-break,',
    'body.site-shell:not(.rail-open) .site-rail .rail-sep,',
    'body.site-shell:not(.rail-open) .site-rail .td-acct-btn{display:none!important}',
    '}',
    '@media(min-width:1000px){.site-rail .rail-menu{display:none!important}}'
  ].join('');
  document.head.appendChild(css);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
