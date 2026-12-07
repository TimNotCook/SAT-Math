/* 2026-12-07 反馈：断网时计算器只剩「需要联网」提示，练习/抽查无法算。
   现在只在练习与抽查给本地四则运算兜底，模考保持官方 Desmos 语义。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('离线备用计算器只在非模考出现，且不引入 eval', () => {
  const ui = read('app-ui.js');
  assert.match(ui, /function localPadHTML\(en\)/, '没有离线计算器键盘');
  assert.match(ui, /id="bbCalcLocal"/, '没有离线计算器容器');
  assert.match(ui, /aria-live="polite"/, '结果区没有实时朗读');
  assert.match(ui, /data-ck/, '键盘没有按键标识');
  assert.match(ui, /function localAllowed\(\) \{ return !\(document\.body && document\.body\.classList\.contains\('is-mock'\)\); \}/,
    '模考也走了离线备用计算器，破坏官方模考语义');
  assert.match(ui, /function showLocalCalc\(\)/, '离线时没有显示备用计算器');
  assert.match(ui, /function hideLocalCalc\(\)/, '回到在线后没有藏起备用计算器');
  assert.match(ui, /p\._hideLocalCalc = hideLocalCalc;/, '没有把隐藏方法交给打开计算器的外层作用域');
  assert.match(ui, /if \(p\._loadDesmos\) p\._loadDesmos\(active, false\);/, '联网重开时外层作用域调不到新的加载入口（隐藏方法已并入 loadDesmos）');
  assert.match(ui, /function lcPress\(k\)/, '没有本地按键处理');
  assert.doesNotMatch(ui, /\beval\s*\(/, '备用计算器引入 eval，CSP 不安全');
  assert.doesNotMatch(ui, /new Function\s*\(/, '备用计算器引入 new Function，CSP 不安全');
  /* 2026-12-08 真事：Wi-Fi 连着但没外网时 navigator.onLine 仍是 true，#731 的兜底
     因此永远不出；iframe 的错误页还会触发 load，把空白面板标成 ready 并藏掉提示。 */
  assert.match(ui, /function probeOnline\(timeoutMs, cb\)/, '离线判定又只信 navigator.onLine');
  assert.match(ui, /method: 'HEAD'/, 'probe 没用 HEAD 绕过 SW，离线会读到缓存的 version.json 假 200');
  assert.match(ui, /if \(frame\.dataset\.pending !== '1'\) return;/, 'iframe 错误页的 load 又被当成加载成功');
  assert.match(ui, /function loadDesmos\(active, force, manualRetry\)/, '打开/切换/重试没有统一的加载入口');
  /* 2026-12-09 补：Desmos 域名被墙/代理拦掉时探活（同源 HEAD）照样通过，
     iframe 里仍是浏览器错误页 —— 以前是一块永远空白的面板。 */
  assert.match(ui, /var FAST_LOAD_MS = 400;/, '没有「load 来得太快=错误页」的判据');
  assert.match(ui, /function showCalcFailed\(\)/, 'Desmos 加载失败没有明确失败态');
  assert.match(ui, /id="bbCalcFallback"/, '失败态没有「用备用计算器」入口');
  assert.match(ui, /if \(fallbackBtn\) fallbackBtn\.addEventListener\('click', function \(\) \{/, '备用计算器按钮没接上');
  assert.match(ui, /if \(navStartAt && now - navStartAt < FAST_LOAD_MS\) \{ showCalcFailed\(\); return; \}/,
    '快返回的 load 又被标成 ready');
  assert.match(ui, /showCalcFailed\(\);\n      \}, 12000\);/, '12 秒超时没有收敛到同一个失败态');
  /* 2026-12-09 补：确认加载不了之后，关掉再开又重来一遍失败、还得再点一次备用算。 */
  assert.match(ui, /var desmosDown = false;/, '没有记住「这个网络加载不了 Desmos」');
  assert.match(ui, /if \(desmosDown && localAllowed\(\)\) \{ showLocalCalc\(\); return; \}/,
    '重开计算器又回到失败态，没直接进备用算');
  assert.equal((ui.match(/loadDesmos\(active, true, true\);/g) || []).length, 2,
    '重试入口没有标记成「用户主动重试」，粘性失败会被顶死');
  assert.match(ui, /<strong>' \+ \(en \? 'Backup calculator' : '备用计算器'\)/, '备用算标题仍写死「离线」，在线被拦时会说错话');
  /* 2026-12-09 补：备用算只有 19 个按钮，桌面用户想算 123×4 只能一路点；且开面板时
     焦点在「关闭」上，敲完算式按回车会把计算器关掉。 */
  assert.match(ui, /p\.addEventListener\('keydown', function \(e\) \{/, '面板没有接键盘输入');
  assert.match(ui, /else if \(e\.key === 'Backspace'\) k = 'back';/, '退格键没映射到 ⌫');
  assert.match(ui, /if \(onButton && \(e\.key === 'Enter' \|\| e\.key === ' ' \|\| e\.key === 'Spacebar'\)\) return;/,
    '焦点在按键上时回车会算两遍');
  assert.match(ui, /id="bbCalcLocal" tabindex="-1"/, '备用算容器不能接收焦点');
  assert.match(ui, /try \{ local\.focus\(\); \} catch \(e\) \{ \}/, '开面板时焦点仍停在「关闭」上，回车会关掉计算器');
  assert.match(ui, /if \(e\.detail > 0\) \{ try \{ local\.focus\(\); \} catch \(err\) \{ \} \}/,
    '鼠标点完按键焦点留在键上，下一次回车又按一次它');
});

test('离线备用计算器样式、触控尺寸与暗色变量齐全', () => {
  const css = read('styles.css');
  assert.match(css, /\.bb-calc-local\{position:absolute;inset:0/, '离线计算器没有覆盖计算器内容区');
  assert.match(css, /\.bb-calc-local\[hidden\]\{display:none\}/, 'hidden 状态会被 flex 覆盖');
  assert.match(css, /\.bb-calc-local-pad\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/, '键盘不是四列网格');
  assert.match(css, /\.bb-calc-local-pad button\{[^}]*min-height:32px/, '按键触控高度不足');
  assert.match(css, /var\(--paper\)/, '离线计算器没有跟随主题纸色');
  assert.match(css, /var\(--blue-soft\)/, '离线计算器操作键没有跟随主题蓝色');
});
