/* 05-001/002/004/006/007/008：模态焦点闭环、弹窗 dvh、暗色正确色、导航可发现性、公告持久化。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
  .replace(/var\(--ex-[a-z0-9]+,([^()]*)\)/g, '$1');

test('05-001 弹窗保存焦点并做 Tab 首尾回绕，关闭后归还', () => {
  const s = root('app-ui.js');
  assert.match(s, /modalAnchor = document\.activeElement/, '没有保存打开前的焦点');
  const tab = s.slice(s.indexOf("if (e.key !== 'Tab')"), s.indexOf("if (e.key !== 'Tab')") + 500);
  assert.ok(tab.includes('first.focus()') && tab.includes('last.focus()'), '没有 Tab 首尾回绕');
  assert.match(s, /function closeModal\(\)[\s\S]{0,220}?modalAnchor\.focus\(\)/, '关闭后没有归还焦点');
});

test('05-002 计算器支持 Esc、焦点归还，窄屏改底部抽屉', () => {
  const js = root('app-ui.js');
  const css = root('styles.css');
  assert.match(js, /if \(e\.key === 'Escape'\) \{ closeCalculator\(\); return; \}/, '计算器没有 Esc 关闭');
  assert.match(js, /calcAnchor = document\.activeElement/, '计算器没有记录打开前焦点');
  assert.match(js, /calcAnchor\.focus\(\)/, '计算器关闭后没有归还焦点');
  assert.match(css, /@media \(max-width:980px\)[\s\S]{0,300}?\.bb-calc-panel\{left:8px!important;right:8px!important;top:auto!important/, '窄屏没有把计算器改成底部抽屉');
  assert.match(css, /body\.bb-calc-open \.exam-main\{padding-bottom:calc\(42dvh/, '正文没有为底部抽屉留出空间');
  /* dvh 在 iOS 15.3 及更早直接整条作废：满高与计算器高度都会掉回内容高度。 */
  assert.match(css, /@supports not \(height:100dvh\)[\s\S]{0,900}?body\.drill-page:has\(#questionView:not\(\[hidden\]\)\)\{min-height:calc\(100vh - 1px\)/, '缺 dvh 时答题页没有 vh 兜底');
});

test('05-010 计算器键盘不被遮罩截断、窗口不与题干重叠', () => {
  const css = root('styles.css');
  const glass = root('styles.css');
  const js = root('app-ui.js');
  assert.ok(!/\.bb-calc-body::after\{[^}]*height:\s*44px/.test(css), '44px 不透明遮罩又盖住键盘最后一行');
  assert.ok(!css.includes('.bb-calc-body::after'), '计算器底部不该再用不透明遮罩；Desmos 署名应保留');
  assert.match(glass, /\.bb-calc-panel\[data-mode="scientific"\]\{[\s\S]{0,180}?min-height:min\(620px/, '科学模式没有给足 620px 高度');
  assert.match(js, /p\.dataset\.mode = b\.dataset\.calc/, '切换科学/绘图时没有更新面板模式');
  assert.match(js, /p\.dataset\.mode = active/, '打开计算器时没有同步面板模式');
  assert.ok(glass.includes('margin-right:calc(var(--bb-calc-width,430px) + 40px)!important'), '桌面端打开计算器后题干没有按实际面板宽度避让');
  assert.match(js, /--bb-calc-width/, '计算器没有同步实际面板宽度');
});

test('05-004 主弹窗有 dvh 兜底', () => {
  assert.match(root('styles.css'), /\.bb-modal\{[^}]*max-height:86vh;max-height:86dvh/, 'bb-modal 仍只写 vh');
});

test('05-006 暗色 --ok 不再与 --ink-2 同值', () => {
  const s = root('styles.css');
  assert.match(s, /--ink-2:#c8c8cc;/, '测试前提变了：--ink-2 不再是 #c8c8cc');
  assert.ok(!/--ok:#c8c8cc/.test(s), '暗色 --ok 仍是主文字灰');
  assert.match(s, /--ok:#7ee2a8/, '暗色正确色不是可辨的浅绿');
});

test('05-007 侧栏导航保留可见滚动提示', () => {
  const s = root('styles.css');
  assert.match(s, /\.side-rail \.rail-nav\{[^}]*scrollbar-width:thin/, '侧栏导航没有细滚动条');
});

test('05-008 公告关闭状态持久化且热区 ≥40px；跳过链接首帧不横在导航上', () => {
  const css = root('styles.css');
  const js = root('site-chrome.js');
  assert.match(css, /\.td-notice-x \{[\s\S]{0,80}?width:\s*44px;\s*height:\s*44px;/, '公告关闭热区仍小于 40px');
  assert.match(js, /td:notice-dismissed:v1/, '没有持久化已关闭公告');
  assert.match(js, /localStorage\.getItem\(dismissKey\) === fingerprint/, '重进页面没有跳过同一条公告');
  /* 样式是异步的：注入的跳过链接必须自带屏幕外兜底，focus 才滑进来。
     否则弱网首帧它会以白药丸横在导航前三项上，抢走那几项的手指点击。 */
  assert.match(js, /a\.style\.cssText = 'position:fixed;left:12px;top:12px;transform:translateY\(-180%\)'/, '跳过链接没有首帧屏幕外兜底');
  assert.match(js, /addEventListener\('focus', function \(\) \{ a\.style\.transform = 'none'; \}\)/, '跳过链接 focus 时没有取消兜底（会一直看不见）');
  assert.match(js, /addEventListener\('blur', function \(\) \{ a\.style\.transform = 'translateY\(-180%\)'; \}\)/, '跳过链接失焦后没有回到屏幕外');
});
