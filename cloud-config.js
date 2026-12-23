/* 站点云端配置：
   1) 账号登录 / 进度同步：Supabase（window.TD_CLOUD_CONFIG.supabase），
      现役登录通道：① 邮箱 + 密码；② 手机号 + 密码（内部邮箱形如 p<国家码+号码>@p.satmath.app（例 p8619931920276@p.satmath.app），
      走同一套 Supabase 邮箱后端，不需要 Phone provider / 短信凭据）；③ 邮件登录链接；
      ④ 忘记密码的邮件重置链接；⑤ 邮箱 6 位验证码（码由站长发信中继投递，
      见 supa-cloud.js 的 relayBase / sendEmailCode，不依赖 Supabase 邮件模板）。
      填了 Project URL 与 anon public key 即启用。
   2) 图片识别导入（image-import.js）走应用已开通的云端视觉模型（WorkBuddy Cloud SDK，
      publishableKey 无权限，服务端按 Origin 授权，仅 timnotcook.github.io 可用）。
      图片识别需要用户单独完成 WorkBuddy Cloud 登录；这与本站 Supabase 账号是两套体系。
      endpoint / oauthRelayBaseUrl / publishableKey 三个字段只服务图片识别，不落地密钥。 */
(function () {
  /* 当前脚本的 ?v= 就是全站内容哈希；懒加载的云 SDK 也要跟着换缓存。 */
  try {
    window.TD_ASSET_VERSION = /v=(\w+)/.exec(document.currentScript.src)[1];
  } catch (e) { }
})();
window.TD_SDK_LOCAL = 'vendor/cloud/workbuddy-cloud-sdk.js' +
  (window.TD_ASSET_VERSION ? '?v=' + window.TD_ASSET_VERSION : '');
window.TD_CLOUD_CONFIG = {
  supabase: {
    url: 'https://ofsnrzfmjqyrmkvdwnbo.supabase.co',
    anonKey: 'sb_publishable_lUmLQYeK0WBOh3BfTb9OXA_pxX_wjbp',
    /* magic link 回跳地址：/otp 请求显式带上 redirect_to，避免后端回退到后台
       Site URL（站点根 timnotcook.github.io）把 /SAT-Math/ 路径段丢掉。 */
    siteUrl: 'https://timnotcook.github.io/SAT-Math/',
    /* 邮箱验证码开关：暂时关闭。Supabase 免费版禁止改默认邮件模板，正文里取不到
       {{ .Token }}，所以 6 位码要由站长发信中继生成并投递。当前中继/ SMTP 未接，
       /functions/v1/otp 的 POST 稳定回 503，入口露出来就是“点了收不到”的假按钮。
       等中继恢复后把这里改回 true 即可，不用改 UI 和单测逻辑。 */
    otpCode: false
  },
  /* 以下三项仅用于图片识别 VLM（image-import.js），不是登录通道。 */
  endpoint: 'https://wbapp-ppcowwierzgpcol1drmipc.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_pPcOWwIERzGpCOL1DrMIpc_LE340Pmct6RC6isIn87fzbeYBy6JP1XJ'
};

/* 登录态面板兜底：会话从本地恢复、云端档案尚未读完期间，启动时的「未登录」旧提示
   可能残留在已经渲染的档案块上方，造成「未登录 + 档案块/退出登录」同屏矛盾。
   按面板实际渲染内容校正状态文案（档案块存在时不再显示未登录）。 */
(function () {
  function reconcile() {
    var status = document.querySelector('.td-acct-panel .td-acct-status');
    if (!status) return;
    var prof = document.querySelector('.td-acct-panel .td-prof');
    if (prof && status.textContent.indexOf('未登录') === 0) {
      status.textContent = '已登录 · 进度自动保存';
      status.setAttribute('data-kind', 'ok');
    }
  }
  /* 答题页每秒都有 DOM/文本变化；直接拿 reconcile 当回调会在打字、草稿、
     公式重绘时反复跑 querySelector。这里做两层降载：面板找到后缓存引用，
     不再每次变化都全页查询；合并到空闲时段执行，最多 250ms 一次。 */
  var acctLayer = null;
  function panelExists() {
    if (acctLayer && document.documentElement.contains(acctLayer)) return true;
    acctLayer = document.querySelector('.td-acct-layer');
    return !!acctLayer;
  }
  var scheduled = false;
  function touchesAccount(muts) {
    if (!muts || !muts.length) return true;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i], t = m.target;
      if (t && t.closest && t.closest('.td-acct-layer, .td-acct-panel')) return true;
      var add = m.addedNodes || [];
      for (var j = 0; j < add.length; j++) {
        var n = add[j];
        if (!n || n.nodeType !== 1) continue;
        if ((n.classList && (n.classList.contains('td-acct-layer') || n.classList.contains('td-acct-panel'))) ||
            (n.querySelector && n.querySelector('.td-acct-layer, .td-acct-panel'))) return true;
      }
    }
    return false;
  }
  function scheduleReconcile(muts) {
    /* 账号面板还没创建、且这批新增节点里也没有账号面板时直接跳过：
       不扫全页、不查 DOM（秒表每秒跳、打字、公式重绘都不再触发全页 querySelector）。 */
    if (!touchesAccount(muts)) return;
    if (!panelExists()) return;
    if (scheduled) return;
    scheduled = true;
    var run = function () { scheduled = false; reconcile(); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 500 });
    else setTimeout(run, 250);
  }
  new MutationObserver(scheduleReconcile).observe(document.documentElement, {
    childList: true, subtree: true, characterData: true
  });
})();
