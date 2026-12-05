/* TD SAT Math · 浮层独占（单层规范）
 *
 * 站点所有盖在页面上的层（设置/账号、意见箱、题号导航、Directions/公式、
 * 答题存档）共用这份登记表：任何一层打开前先关掉其它层，同一时刻只允许
 * 一层出现在页面上。只做调度，不碰各层内部逻辑——每层自己提供 isOpen/close。
 */
(function () {
  'use strict';
  var layers = Object.create(null);

  function register(id, api) {
    if (!id || !api) return;
    layers[id] = api;
  }

  function closeAll(except) {
    Object.keys(layers).forEach(function (id) {
      if (id === except) return;
      var api = layers[id];
      try {
        if (api && typeof api.isOpen === 'function' && api.isOpen() && typeof api.close === 'function') {
          api.close();
        }
      } catch (e) { /* 某一层关不掉不能拖垮别的层 */ }
    });
  }

  function open(id) { closeAll(id); }

  function active() {
    return Object.keys(layers).filter(function (id) {
      try { return layers[id] && layers[id].isOpen && layers[id].isOpen(); } catch (e) { return false; }
    });
  }

  window.TDLayers = { register: register, open: open, closeAll: closeAll, active: active };
})();
