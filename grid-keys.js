/* grid-keys.js — 填空答案的「负号 / 分数线」补键
 *
 * 为什么必须单独做：iOS 和 Android 的 inputmode="decimal" 数字键盘只有
 * 0-9 和小数点，没有负号，也没有斜杠。SAT 数学的填空（student-produced
 * response）经常要填 -3/4、-0.5、3/4；手机上打不出这两个字符，学生只能
 * 放弃或写错格式，这不是“体验不好”，是直接做不了题。
 *
 * 做法：在输入框右侧补两个 44px 的按键（− 和 /），只在触屏设备显示
 * （桌面有实体键盘，不添乱）。点按只改输入框的值、把光标放回去，再派发
 * input 事件，让各页原有的清洗、校验、自动保存逻辑照常跑一遍，不另写一套。
 */
(function (global) {
  'use strict';
  var MAX_LEN = 6; /* 与各页 maxlength 一致：负号单独占一格 */

  /* 正负号：首位有 - 就去掉，没有就加在最前。纯文本函数，单测直接调。 */
  function signText(v) {
    v = String(v == null ? '' : v);
    if (v.charAt(0) === '-') return v.slice(1);
    /* 正值已经占满 6 格时再加负号会变成 7 格，超出输入框上限；
       这不是“多一个字符”的问题，值是非法答案。 */
    return v.length >= MAX_LEN ? v : '-' + v;
  }
  /* 分数线：在光标处插一个 /；已有斜杠或 5 个答题格已满就不动。
     SAT 答题卡只有 5 格，负号另占一格：-1234 是 4 格数字 + 负号，
     中间插 / 得到 -12/34（5 格数字符号 + 负号）仍是合法答案；
     而 12345 已经是 5 格数字，再插 / 会变成第 6 格，不能放行。
     不在开头插：SAT 填空先写分子，"/12" 这种顺序没有意义。 */
  function slashText(v, pos) {
    v = String(v == null ? '' : v);
    if (v.indexOf('/') >= 0) return v;
    var body = v.charAt(0) === '-' ? v.slice(1) : v;
    if (body.length >= MAX_LEN - 1) return v;
    if (pos == null || pos < 0 || pos > v.length) pos = v.length;
    if (pos === 0) return v;
    /* 在末尾补斜杠时，后面必须还有一格给分母；在中间插则结果自然 ≤ 5 格。 */
    if (body.length >= MAX_LEN - 2 && pos >= v.length) return v;
    return v.slice(0, pos) + '/' + v.slice(pos);
  }
  function onlySign(v) {
    return String(v == null ? '' : v).replace(/-/g, '').trim() === '';
  }
  function fire(input) {
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (e) {
      if (typeof input.oninput === 'function') input.oninput({ target: input });
    }
  }
  function caret(input, pos) {
    try {
      input.focus({ preventScroll: true });
      input.setSelectionRange(pos, pos);
    } catch (e) { /* 老浏览器没有 setSelectionRange 也不影响值 */ }
  }
  function isEn() {
    var w = typeof window !== 'undefined' ? window : globalThis;
    try {
      var i = w.TDI18n;
      if (i && typeof i.get === 'function') return i.get() === 'en';
    } catch (e) { }
    try {
      var ls = w.localStorage && w.localStorage.getItem('tdsat_lang');
      if (ls) return String(ls).toLowerCase().indexOf('en') === 0;
    } catch (e) { }
    try {
      return /^en/.test(String(w.document.documentElement.getAttribute('lang') || '').toLowerCase());
    } catch (e) { return false; }
  }
  function key(label, text, press) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'td-grid-sym-key';
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.title = label;
    /* 按下时不让按钮抢走焦点：iOS 一失焦就收键盘，
       每点一次负号都要重新弹键盘，输入节奏全断。
       动作直接放在 pointerdown（Safari 对触屏 click 的合成最不可靠），
       click 只服务键盘 Enter/Space。指针按出来的 click 的 detail 恒 > 0，
       键盘触发的是 0：用 detail 区分来源，不再用 800ms 时间窗——
       按住超过 800ms 松手不会再触发一次，手慢也不会吞掉正常的键盘点击。 */
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      press();
    });
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.detail > 0) return;
      press();
    });
    return b;
  }

  /* 把输入框包进一行，右侧挂两个键。已挂过、disabled、readOnly 的不动。 */
  function attach(input, opts) {
    if (!input || input.dataset.tdGridKeys === '1') return input;
    if (input.disabled || input.readOnly) return input;
    input.dataset.tdGridKeys = '1';
    opts = opts || {};
    var en = opts.lang ? String(opts.lang) === 'en' : isEn();
    /* 讲义页同一行还有「确定」按钮：横着再塞两个键，输入框会被挤到 38px。
       那里改成上下叠（stack），练习/模考没有提交按钮，仍用横排。 */
    var stacked = !!opts.stack;
    var wrap = document.createElement('span');
    wrap.className = stacked ? 'td-grid-input-col' : 'td-grid-input-row';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var keys = document.createElement('span');
    keys.className = 'td-grid-sym-keys';
    keys.appendChild(key(en ? 'Toggle sign' : '切换正负号', '−', function () {
      /* 空框先不写一个孤零零的 "-"：校验会立刻报格式错误，
         等学生写完数字再点，语义才清楚。 */
      if (onlySign(input.value)) return;
      var wasNeg = String(input.value).charAt(0) === '-';
      var pos = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
      input.value = signText(input.value);
      fire(input);
      caret(input, Math.max(0, pos + (wasNeg ? -1 : 1)));
    }));
    keys.appendChild(key(en ? 'Insert fraction bar' : '插入分数线', '/', function () {
      if (onlySign(input.value)) return;
      var focused = false;
      try { focused = document.activeElement === input; } catch (e) { }
      var pos = (focused && typeof input.selectionStart === 'number')
        ? input.selectionStart : input.value.length;
      var next = slashText(input.value, pos);
      if (next === input.value) return;
      input.value = next;
      fire(input);
      caret(input, Math.min(next.length, pos + 1));
    }));
    wrap.appendChild(keys);
    return input;
  }

  var api = { attach: attach, signText: signText, slashText: slashText };
  global.TDGridKeys = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
