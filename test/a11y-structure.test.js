'use strict';
/* 无障碍回归：导航地标、纯静态页 main、暗色警告对比度。
   这些是 axe 在 2026-12-05 全站审计里报过的真实问题，锁住不再回退。
   本文件含 vm 行为测试，因此不计入「静态字符串断言」预算。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('theme.js 实际写入可读的侧栏分组色', () => {
  const props = {};
  const document = {
    documentElement: {
      setAttribute() {},
      style: { setProperty: (k, v) => { props[k] = v; } }
    },
    body: null,
    querySelector: () => null,
    addEventListener() {}
  };
  const sandbox = {
    document,
    window: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { onLine: true },
    location: { protocol: 'http:', hostname: 'localhost', pathname: '/' },
    setTimeout() {},
    console
  };
  vm.runInNewContext(read('theme.js'), sandbox);
  assert.strictEqual(props['--rail-bg'], '#151619', '默认暗黑主题下侧栏应跟随主题走深色');
  assert.strictEqual(props['--rail-muted'], '#b7c3d4', '深色侧栏上的 11px 分组字必须过 4.5:1');
});

test('侧栏品牌与导航被 banner 地标包住', () => {
  assert.match(read('site-nav.js'), /setAttribute\('role',\s*'banner'\)/);
});

test('离线/找回页有 main 地标', () => {
  assert.match(read('offline.html'), /<main class="wrap">/);
  assert.match(read('recover.html'), /<main class="wrap">/);
  assert.doesNotMatch(read('offline.html'), /<div class="wrap" role="main">/);
  assert.doesNotMatch(read('recover.html'), /<div class="wrap" role="main">/);
});

test('设置项重绘后键盘焦点回到原控件', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /function renderBodyKeepFocus\(\)\s*\{/, '缺少重绘保焦点的辅助函数');
  assert.match(acct, /function captureBodyFocus\(\)/, '没有记录当前焦点路径');
  assert.match(acct, /function restoreBodyFocus\(path\)/, '没有按路径还原焦点');
  assert.match(acct, /if \(window\.TDSetFontSize\) window\.TDSetFontSize\(pair\[0\]\);[\s\S]{0,420}renderBodyKeepFocus\(\);/, '改字号后焦点会掉回页面开头');
  assert.doesNotMatch(acct, /prefs\.compact|prefs\.fontScale/, '紧凑模式/旧全站字号偏好仍在代码里');
  assert.match(acct, /window\.TDI18n\.set\(pair\[0\]\);/, '语言切换调用被改坏');
  assert.doesNotMatch(acct, /window\.TDI18n\.set\(pair\[0\]\);[\s\S]{0,80}renderBody\(\);/, '切语言后仍走无焦点保护的 renderBody');
});

test('设置里的主题/字号/语言三组选择器暴露选中态与分组名', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /seg0\.setAttribute\('role', 'group'\)/, '主题选择器没有分组语义');
  assert.match(acct, /seg0\.setAttribute\('aria-label', trText\('主题'\)\)/, '主题分组没有可读名称');
  assert.match(acct, /btn\.setAttribute\('aria-pressed', curT===pair\[0\]/, '主题按钮的选中态只靠底色，读屏读不出');
  assert.match(acct, /segF\.setAttribute\('role', 'group'\)/, '字号选择器没有分组语义');
  assert.match(acct, /segF\.setAttribute\('aria-label', trText\('字号'\)\)/, '字号分组没有可读名称');
  assert.match(acct, /btn\.setAttribute\('aria-pressed', curF===pair\[0\]/, '字号按钮没有暴露 aria-pressed');
  assert.match(acct, /seg\.setAttribute\('aria-label', trText\('语言'\)\)/, '语言分组没有可读名称');
  assert.match(acct, /btn\.setAttribute\('aria-pressed', cur === pair\[0\]/, '语言按钮没有暴露 aria-pressed');
  const tab = acct.slice(acct.indexOf('function renderAppearanceTab()'), acct.indexOf('function renderLanguageTab()'));
  assert.equal((tab.match(/row\('字号'/g) || []).length, 1, '外观页只能保留一个字号设置');
  assert.doesNotMatch(tab, /row\('侧栏颜色'|row\('紧凑模式'|td-tint/, '外观页仍残留侧栏颜色/紧凑模式/取色器');
});

test('404 顶栏是 banner 地标', () => {
  assert.match(read('404.html'), /<div class="nf-bar" role="banner">/);
});

test('找回页暗色状态文字有独立高对比色', () => {
  const s = read('recover.html');
  assert.doesNotMatch(s, /alert\(/, '找回页又用原生 alert 打断用户');
  assert.match(s, /id="status"[^>]*role="status"[^>]*aria-live="polite"/, '找回状态没有读屏播报');
  assert.match(s, /html\[data-theme="dark"\] \.warn\{color:#f5c06a\}/);
  assert.match(s, /html\[data-theme="dark"\] \.ok\{color:#6ee7b7\}/);
  assert.match(s, /html\[data-theme="dark"\] \.err\{color:#fca5a5\}/);
});

test('隐私页保留云端识图与年龄口径', () => {
  const s = read('privacy.html');
  assert.match(s, /WorkBuddy Cloud/);
  assert.match(s, /图片识别需要单独登录 WorkBuddy Cloud 并保持联网，不登录或离线时仍可用文字导入/);
  assert.doesNotMatch(s, /Tesseract|离线识别/, '已移除本地 OCR，隐私页不能再承诺本机识别');
  assert.match(s, /COPPA/);
  assert.match(s, /GDPR/);
  /* 2026-12-06：意见箱恢复附图；文字缓存约 12 小时，附件约 3 小时，文案必须分开写。 */
  assert.match(s, /文字约 12 小时过期，附图约 3 小时过期/);
  /* 两张语言表都靠 4 个表头说明列义；移动端把首行隐藏后，读屏仍要靠
     scope=col + caption 认出每格属于哪一列，不能只剩一串 td。 */
  const caps = s.match(/<caption class="td-sr-only">[^<]+<\/caption>/g) || [];
  assert.equal(caps.length, 2, '隐私数据表缺少中英文 caption');
  assert.match(s, /\.td-sr-only\{position:absolute;width:1px;height:1px/,
    '法务页不加载主样式表，caption 的隐藏规则必须内联');
  const headers = s.match(/<th scope="col">/g) || [];
  assert.equal(headers.length, 8, '隐私数据表的 8 个表头没有 scope=col');
});

test('裸链模考默认 is-mock，主按钮不再压描述', () => {
  assert.match(read('exam.html'), /var mock=!\/\[\?&\]mode=quiz\//);
  assert.match(read('exam.js'), /document\.body\.classList\.add\('is-mock'\)/);
  assert.match(read('styles.css'), /body\.exam-page\.is-mock #introStartCard\{[^}]*grid-template-areas:"copy cta"/);
});

test('浅色辅助文字达到 4.5:1', () => {
  assert.match(read('404.html'), /\.nf-code \{[^}]*color: #667085/);
  assert.match(read('offline.html'), /\.muted\{[^}]*color:#667085/);
  assert.match(read('recover.html'), /\.muted\{[^}]*color:#667085/);
  /* 焦点框也是「非文字对比度」：写死 #7fa8ff 在白卡上只有 2.35:1，浅色主题
     下 Tab 到选项/翻页键等于看不见。浅色用 #1d4ed8（6.7:1），深色才用浅蓝。 */
  const css = read('styles.css');
  assert.match(css, /:root\{--focus-ring:#1d4ed8\}/, '全局焦点框没有浅色高对比色');
  assert.match(css, /html\[data-theme="dark"\]\{--focus-ring:#7fa8ff\}/, '深色主题没有换回浅蓝焦点框');
  assert.match(css, /\*:focus-visible\{outline:2px solid var\(--focus-ring,#1d4ed8\)!important/, '全局焦点框没走 --focus-ring 变量');
  assert.ok(!/\*:focus-visible\{outline:2px solid #7fa8ff/.test(css), '#7fa8ff 仍是所有主题的焦点框色（浅色下 2.35:1）');
});


test('设置面板与意见箱的移动端触控目标不小于 44px', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /\.td-acct-x\{[^}]*width:44px[^}]*height:44px/);
  assert.match(acct, /\.td-set-tab\{[^}]*min-height:44px/);
  assert.match(acct, /\.td-acct-btn2\{[^}]*min-height:44px/);
  assert.match(read('styles.css'), /\.fb-x \{[^}]*width:44px[^}]*height:44px/);
});

test('注册图形验证码输入框有可访问名、说明与必填语义', () => {
  const acct = read('cloud-account.js');
  assert.match(acct, /vInput\.setAttribute\('aria-label', trText\('人机验证码'\)\)/,
    '图形码输入框又只剩 placeholder，读屏读不到字段用途');
  assert.match(acct, /vInput\.setAttribute\('aria-describedby', 'td-acct-verify-hint'\)/,
    '图形码输入框没有关联防刷说明');
  assert.match(acct, /vInput\.setAttribute\('aria-required', 'true'\)/,
    '注册必填的图形码没有暴露 aria-required');
  assert.match(acct, /vHint\.id = 'td-acct-verify-hint'/,
    'aria-describedby 指向的说明节点没有 id');
  assert.match(read('i18n.js'), /'人机验证码': 'Human verification code'/,
    '英文模式下图形码输入框会退回中文可访问名');
});

test('tdCloudFail 红条死脚本与死样式已清干净', () => {
  for (const f of ['index.html', 'drill.html', 'exam.html', 'history.html', 'jiangyi.html', 'wrong.html']) {
    assert.doesNotMatch(read(f), /tdCloudFail/, `${f} 还在轮询已删除的红条`);
  }
  assert.doesNotMatch(read('styles.css'), /#tdCloudFail/);
  assert.doesNotMatch(read('cloud-account.js'), /getElementById\('tdCloudFail'\)/);
});

test('不再保留重复的版本自刷新与隐藏诊断轮询', () => {
  const wrong = read('wrong.html');
  assert.doesNotMatch(wrong, /satmath-rel-/, 'wrong 页又出现第二套版本自刷新');
  assert.doesNotMatch(wrong, /自动换新/, 'wrong 页又出现旧的自动换新注释');
  assert.match(wrong, /<script>\s*\/\* 网络抽风时/, 'wrong 页导入降级提示缺 script 包裹');
  assert.doesNotMatch(read('image-import.js'), /__imgimpDiagTimer/, '隐藏诊断行又每 2 秒空转');
});

test('已删除的死 CSS ID 不再回流', () => {
  const css = read('styles.css');
  for (const id of ['desmosFrame', 'calcDisp', 'introDesc', 'theme-toggle']) {
    assert.doesNotMatch(css, new RegExp('#' + id + '\\b'), `styles.css 又出现死 ID #${id}`);
  }
});

test('设置页签是标准 ARIA tabs：角色、选中态、roving tabindex 与左右键', () => {
  const s = read('cloud-account.js');
  assert.match(s, /tabs\.setAttribute\('role', 'tablist'\)/, '页签组没有 tablist 角色');
  assert.match(s, /setAttribute\('role', 'tab'\)/, '页签按钮没有 tab 角色');
  assert.match(s, /aria-controls', 'tdSetPanel'/, '页签没指向对应面板');
  assert.match(s, /aria-selected', on \? 'true' : 'false'\)/, '选中态没同步给读屏');
  assert.match(s, /tabIndex = on \? 0 : -1/, '全部页签都进 Tab 序列（应为 roving tabindex）');
  assert.match(s, /'ArrowRight'/, '左右键切换缺失');
  assert.match(s, /setAttribute\('role', 'tabpanel'\)/, '面板没有 tabpanel 角色');
  assert.match(s, /aria-labelledby', 'tdSetTab-' \+ activeTab/, '面板没和当前页签关联');
});

test('意见箱入口在首屏就声明 dialog 语义，不等第一次打开', () => {
  const s = read('feedback-box.js');
  assert.match(s, /syncTriggers\('false'\)/, '初始状态没声明 aria-haspopup/aria-controls/aria-expanded');
  assert.match(s, /MutationObserver/, '页脚入口稍后注入时没有补语义');
  assert.match(s, /childList: true/, '没有监听后续注入的入口节点');
});

test('附图、拖拽区与隐私链接的可访问名/样式通过 axe label-content 检查', () => {
  const fb = read('feedback-box.js');
  assert.match(fb, /aria-label="' \+ T\('添加附件', 'Add attachments'\)/, '附件按钮可访问名又没包含可见文案「附件」');
  assert.match(read('wrong.html'), /id="imgDropZone"[^>]*aria-label="点击选择截图，或拖入 \/ 粘贴"/, '拖拽区可访问名又和可见文案不一致');
  assert.match(read('styles.css'), /#imgimpPrivacyNote a\{[^}]*text-decoration:underline/, '图片导入隐私链接只靠颜色区分，正文中不可辨');
});

test('保存状态的可访问名以可见文案开头（WCAG 2.5.3 label-in-name）', () => {
  const drill = read('drill.js');
  assert.match(drill, /shown \+ suffix \+ \(EN_LANG\(\) \? '\. ' : '。'\)/, '保存状态又把详细说明放在可见文案前面，axe 会报 label-content-name-mismatch');
});

test('设置页签组的可访问名在英文模式有翻译', () => {
  assert.match(read('i18n.js'), /'设置分类': 'Settings sections'/, '英文模式下 aria-label 仍会读成中文');
});

test('浮层触发器声明并同步 aria-expanded（Directions/Reference/计算器/题号盘/草稿板）', () => {
  const ui = read('app-ui.js');
  assert.match(ui, /function syncExpanded\(panelId, open\)/, '缺统一的展开态同步函数');
  assert.match(ui, /syncExpanded\('bbModalLayer', true\)/, '公式/说明弹层打开时没同步');
  assert.match(ui, /syncExpanded\('bbModalLayer', false\)/, '公式/说明弹层关闭时没同步');
  assert.match(ui, /syncExpanded\('bbCalcPanel', true\)/, '计算器打开时没同步');
  assert.match(ui, /syncExpanded\('bbCalcPanel', false\)/, '计算器关闭时没同步');
  assert.match(read('exam.js'), /TD_UI\.syncExpanded\('questionNav', true\)/, '题号盘打开时没同步');
  assert.match(read('exam.js'), /TD_UI\.syncExpanded\('questionNav', false\)/, '题号盘关闭时没同步');
  assert.match(read('drill.js'), /TD_UI\.syncExpanded\('questionNav', true\)/, '练习页题号盘打开时没同步');
  assert.match(read('drill.js'), /TD_UI\.syncExpanded\('questionNav', false\)/, '练习页题号盘关闭时没同步');
  const exam = read('exam.html');
  for (const id of ['btnDirections', 'btnReference', 'btnCalculator', 'btnMore', 'btnQuestionNav', 'btnScratch']) {
    const tag = exam.match(new RegExp('<button[^>]*id="' + id + '"[^>]*>'));
    assert.ok(tag, `找不到 ${id}`);
    assert.match(tag[0], /aria-expanded="false"/, `${id} 首屏缺 aria-expanded=false`);
  }
  const drill = read('drill.html');
  for (const id of ['btnReference', 'btnCalculator', 'btnQuestionNav', 'btnScratch']) {
    const tag = drill.match(new RegExp('<button[^>]*id="' + id + '"[^>]*>'));
    assert.ok(tag, `找不到 ${id}`);
    assert.match(tag[0], /aria-haspopup="dialog"/, `${id} 没声明弹层`);
    assert.match(tag[0], /aria-expanded="false"/, `${id} 首屏缺 aria-expanded=false`);
  }
  const pad = read('scratch-pad.js');
  assert.match(pad, /layer\.id = 'tdScratchLayer'/, '草稿层缺少可被 aria-controls 指向的 id');
  assert.match(pad, /syncPadExpanded\(true\)/, '草稿打开时没同步展开态');
  assert.match(pad, /syncPadExpanded\(false\)/, '草稿关闭时没同步展开态');
  assert.doesNotMatch(pad, /button\.setAttribute\('aria-pressed'/, '草稿入口是弹层触发器，不能再叠 toggle 按钮语义');
});

test('草稿工具栏按钮声明并同步 aria-pressed，英文模式有可访问名', () => {
  const pad = read('scratch-pad.js');
  for (const key of ['data-tool="pen"', 'data-tool="marker"', 'data-tool="eraser"', 'data-color="0"', 'data-size="0"', 'data-hand="1"']) {
    const tag = pad.match(new RegExp('<button[^>]*' + key + '[^>]*>'));
    assert.ok(tag, `找不到草稿工具按钮 ${key}`);
    assert.match(tag[0], /aria-pressed=/, `${key} 的选中态只靠颜色，读屏读不出`);
    assert.match(tag[0], /aria-label=/, `${key} 缺少可访问名`);
  }
  assert.match(pad, /x\.setAttribute\('aria-pressed', on \? 'true' : 'false'\)/, '画笔/颜色/粗细切换时没同步 aria-pressed');
  assert.match(pad, /x\.setAttribute\('aria-pressed', hand \? 'true' : 'false'\)/, '手型模式切换时没同步 aria-pressed');
  assert.doesNotMatch(pad, /title="颜色 1"/, '英文模式会把颜色读成中文');
  assert.doesNotMatch(pad, /title="细"/, '英文模式会把粗细读成中文');
  assert.match(pad, /T\('颜色 1', 'Color 1'\)/, '颜色 1 没有英文可访问名');
  assert.match(pad, /T\('细', 'Thin'\)/, '细没有英文可访问名');
});

test('草稿层展示后焦点真的进层，不被 visibility 过渡吞掉', () => {
  const pad = read('scratch-pad.js');
  const css = read('styles.css');
  assert.match(pad, /function focusFirstTool\(\)/, '草稿层缺少统一的首次焦点函数');
  assert.match(pad, /requestAnimationFrame\(retryFocus\)/, 'visibility 还没生效时焦点失败，没有等可见后重试');
  assert.match(pad, /layer\.contains\(document\.activeElement\)/, '重试时没检查焦点是否已经在层内');
  assert.match(css, /\.mist-layer\{[^}]*transition:opacity \.14s ease,visibility 0s \.14s/,
    '隐藏态把 visibility 延迟了，打开时 focus() 会落在隐藏按钮上');
  assert.match(css, /\.mist-layer\.show\{[^}]*visibility:visible;transition:opacity \.14s ease/,
    '.show 没把 visibility 立即置为可见');
});

test('设置面板：tabpanel 不能挂在 form 上（aria-allowed-role）', () => {
  const s = read('cloud-account.js');
  assert.doesNotMatch(s, /var body = el\('form'\)[\s\S]{0,140}?setAttribute\('role', 'tabpanel'\)/,
    'form 不能直接挂 tabpanel 角色，读屏的页签关系会失效');
  assert.match(s, /var tabPanel = el\('div'\)[\s\S]{0,140}?tabPanel\.setAttribute\('role', 'tabpanel'\)/,
    'tabpanel 角色必须放在独立的 div 包装层');
  assert.match(s, /tabPanel\.appendChild\(body\)/, 'form 必须在 tabpanel 包装层里面');
});
test('意见箱状态文字在深色主题改用对比度足够的前景色', () => {
  const css = read('styles.css');
  assert.ok(css.includes('html[data-theme="dark"] .fb-status[data-kind="ok"] { color:#7ee2a8}'), 'ok 深色状态色未覆盖');
  assert.ok(css.includes('html[data-theme="dark"] .fb-status[data-kind="err"] { color:#ff8a80}'), 'err 深色状态色未覆盖');
  assert.ok(css.includes('html[data-theme="dark"] .fb-status[data-kind="warn"] { color:#f0b35b}'), 'warn 深色状态色未覆盖');
  assert.ok(css.includes('html[data-theme="dark"] .fb-status[data-kind="busy"] { color:#aab6c6}'), 'busy 深色状态色未覆盖');
  assert.ok(css.includes('.fb-status[data-kind="busy"] { color:#55657a}'), 'busy 浅色状态色仍不够 4.5:1');
});
test('练习页深色保存失败态不会再被普通暗色规则压成灰字', () => {
  const css = read('styles.css');
  assert.ok(css.includes('html[data-theme="dark"] .drill-save-status.is-error{color:#ff8a80!important}'), '暗色错误态文字色缺失');
  assert.ok(css.includes('html[data-theme="dark"] body:has(#questionView:not([hidden])) .drill-save-status.is-error'), '答题态暗色错误态背景/边框缺失');
});
test('懒加载浮层不再留下指向不存在目标的 aria-controls', () => {
  const drill = read('drill.html');
  const exam = read('exam.html');
  for (const id of ['bbModalLayer', 'bbCalcPanel', 'tdScratchLayer']) {
    assert.doesNotMatch(drill, new RegExp(`aria-controls="${id}"`), `drill.html 静态引用了尚未创建的 ${id}`);
    assert.doesNotMatch(exam, new RegExp(`aria-controls="${id}"`), `exam.html 静态引用了尚未创建的 ${id}`);
  }
  assert.doesNotMatch(exam, /aria-controls="fbPanel"/, '模考页静态引用了尚未加载的 fbPanel');
  assert.doesNotMatch(exam, /data-td-feedback-open="1" aria-haspopup/, '反馈脚本未加载前不该先宣称弹窗');
  assert.match(read('app-ui.js'), /bbModalLayer: \['btnReference', 'btnDirections', 'btnIntroDirections'\]/, '浮层创建后没有补回 aria-controls');
});

test('错题页单元卡与筛选 chip 向读屏暴露选中状态', () => {
  const s = read('wrong-page.js');
  assert.match(s, /class="unit-stat'\+\(on\?' on':''\)\+'" data-unit="'\+u\.id\+'" aria-pressed="/,
    '单元统计卡是切换按钮，必须同步 aria-pressed');
  assert.match(s, /class="filter-btn'\+\(!activeUnit\?' on':''\)\+'" data-unit="0" aria-pressed="/,
    '“全部错题”筛选必须暴露 aria-pressed');
  assert.match(s, /class="filter-btn'\+\(on\?' on':''\)\+'" data-unit="'\+u\.id\+'" aria-pressed="/,
    '单元筛选 chip 必须暴露 aria-pressed');
});

test('找回页暗色表头与分隔线对比度足够', () => {
  const h = read('recover.html');
  assert.ok(h.includes('html[data-theme="dark"] th{color:#aab6c6}'), '暗色表头仍是浅色主题的 #667085');
  assert.ok(h.includes('html[data-theme="dark"] td,html[data-theme="dark"] th{border-bottom-color:#2a3445}'), '暗色表格分隔线会刺眼');
});

test('模考页有常驻 h1，英文读屏标题不夹中文', () => {
  const h = read('exam.html');
  assert.match(h, /<h1 class="td-sr-only" id="srModeTitle">SAT Math · 模考<\/h1>/, '答题态隐藏了首屏 h1 后整页没有一级标题');
  assert.match(read('i18n.js'), /'SAT Math · 模考': 'SAT Math · Practice Test'/, '英文模式读屏标题仍是中文');
});

test('错题筛选结果数会向读屏播报', () => {
  const h = read('wrong.html');
  assert.match(h, /id="resultCount"[^>]*role="status"[^>]*aria-live="polite"/, '筛选后结果数变化没有 live region');
});

test('中文界面的英文题干与文字选项标了 lang=en', () => {
  const drill = read('drill.html');
  assert.match(drill, /<div class="drill-stem" id="qStem" lang="en"><\/div>/,
    '练习题干是英文，但整页 lang=zh-CN，读屏会按中文发音');
  assert.match(read('drill.js'), /it\.txt && !it\.visual \? ' lang="en"' : ''/,
    '文字选项没有标英文；图片选项的 aria-label 是中文，不能整组标 en');
  assert.match(read('exam.html'), /<div class="drill-stem" id="qStem" lang="en"><\/div>/,
    '单元抽查页 lang=zh-CN，题干仍是英文');
  assert.match(read('exam.js'), /it\.raw && !it\.visual \? ' lang="en"' : ''/,
    '单元抽查页的文字选项没标英文');
});

test('错题本只给英文题干标 lang=en', () => {
  const js = read('wrong-page.js');
  assert.match(js, /function stemLangAttr\(s\)\{[\s\S]*?\/\[A-Za-z\]\/\.test\(t\)&&!\/\[\\u3400-\\u9fff\]\/\.test\(t\)/, '英文题干没有语言判定');
  assert.match(js, /class="wrong-stem"'\+stemLangAttr\(plainText\(q\.stem\)\)/, '导入错题题干没有按语言标记');
  assert.match(js, /class="wrong-stem"'\+stemLangAttr\(plainText\(\(T\[q\.id\]\|\|\{\}\)\.stem\|\|q\.stem\)\)/, '题库错题题干没有按语言标记');
});

test('法务页提供键盘跳转主内容链接，且目标真的存在', () => {
  for (const page of ['privacy.html', 'terms.html', 'about.html', 'licenses.html']) {
    const html = read(page);
    assert.match(html, /<a class="td-skip" id="tdSkip" href="#docMain">/, `${page} 缺少跳到主内容链接`);
    assert.match(html, /<main[^>]*\bid="docMain"/, `${page} 的跳过链接没有落点`);
    /* 这四页只带内联关键 CSS，不加载 styles.css：深色底上浏览器默认 focus ring
       是 #101010（对比 1.04:1），等于看不见；减少动态效果也要在这里自己尊重。 */
    assert.match(html, /a:focus-visible\{outline:2px solid #1d4ed8;outline-offset:2px\}/,
      `${page} 没有键盘焦点环，深色底上看不出焦点在哪`);
    assert.match(html, /html\[data-theme="dark"\] a:focus-visible\{outline-color:#7fa8ff\}/,
      `${page} 深色主题没把焦点环换成浅蓝，#1d4ed8 在 #0a0a0c 上只有 2.95:1`);
    assert.match(html, /@media \(prefers-reduced-motion:reduce\)\{\.td-skip\{transition:none\}\}/,
      `${page} 跳过链接在「减少动态效果」下仍在滑动`);
  }
});

test('手机隐藏保存文字后，读屏仍能听到保存/云端状态', () => {
  const html = read('drill.html');
  const js = read('drill.js');
  assert.ok(html.includes('id="saveStatusA11y" role="status" aria-live="polite"'), '缺手机保存状态的视觉隐藏 live region');
  assert.match(js, /saveA11y:\s*\$\('saveStatusA11y'\)/, 'drill.js 没接 saveStatusA11y');
  assert.ok(js.includes('els.saveA11y.textContent = narrow'), '窄屏没有写入保存状态，读屏仍听不到');
  assert.ok(js.includes("els.saveA11y.textContent = narrow ? (els.save.getAttribute('aria-label') || (shown + suffix)) : '';"), '桌面/窄屏写入逻辑不对，可能重复播报');
  const shell = read('bluebook-shell.js');
  assert.match(shell, /var saveA11yNode = \$\('saveStatusA11y'\)/, 'bluebook 顶栏重建没摘读屏状态节点');
  assert.match(shell, /right\.appendChild\(saveA11yNode\)/, 'bluebook 顶栏重建后没挂回读屏状态节点');
});

test('模考切阶段与题号盘跳题后焦点有落点', () => {
  const exam = read('exam.js');
  assert.match(exam, /function focusAnswer\(\)/, '缺少答题态焦点落点函数');
  assert.match(exam, /fromStage = !!\(active && active\.closest && active\.closest\('\.stage'\)\)/,
    '没区分用户触发的阶段切换与首屏恢复，可能抢焦点');
  assert.match(exam, /if \(fromStage && name === 'answer'\) setTimeout\(focusAnswer, 0\)/,
    '点「继续」后焦点仍在已隐藏的按钮里');
  assert.match(exam, /setTimeout\(focusAnswer, 0\)/,
    '从题号盘选题后焦点仍在已隐藏的格子里');
  assert.match(read('exam.html'), /<h1 id="dirTitle" tabindex="-1">Directions<\/h1>/,
    '点 Start 后 Directions 标题没接住焦点');
  const css = read('styles.css');
  const ruleAt = css.indexOf('html body h1[tabindex="-1"]:focus,');
  const rule = ruleAt >= 0 ? css.slice(ruleAt, ruleAt + 700) : '';
  assert.ok(ruleAt >= 0, '标题/正文容器这类焦点承接点没有统一的去焦点环规则');
  ['h1', 'main', 'article', 'section'].forEach((tag) => {
    assert.match(rule, new RegExp('html body ' + tag + '\\[tabindex="-1"\\]:focus'),
      tag + '[tabindex="-1"] 仍在被全局焦点环描边');
  });
  assert.match(rule, /outline:none!important/, '去焦点环规则没有 !important，压不住全局 *:focus-visible 的蓝框');
  assert.match(rule, /html body h1\[tabindex="-1"\]:focus-visible,/,
    '只写了 :focus，程序化聚焦走了 :focus-visible 时仍会被描蓝边');
  assert.doesNotMatch(css, /\.exam-page \.stage h1\[tabindex="-1"\]:focus\{outline:none\}/,
    '旧的单页规则没有 !important，压不住全局蓝框（已用通用规则替代，别回流）');
});
/* axe 2026-12-07：深色结果页「正确答案」标签叠在绿色答案框上，
   --sub #8e8e93 实测 4.39:1。这里按 axe 量到的合成底色 #1c2e24 复核，
   防止以后又把标签改回全局次级灰。 */
test('dark 结果页答案字段标签在绿色框上达到 WCAG AA 4.5:1', () => {
  const css = read('styles.css');
  const m = css.match(/html\[data-theme="dark"\] \.drill-result-row \.drill-result-answers>div>span\{[^}]*color:(#[0-9a-fA-F]{6})!important/);
  assert.ok(m, '结果答案字段标签没有单独的深色高对比颜色');
  const rgb = [1, 3, 5].map(i => parseInt(m[1].slice(i, i + 2), 16));
  const lum = c => {
    const v = c.map(x => x / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const [a, b] = [lum(rgb), lum([0x1c, 0x2e, 0x24])].sort((x, y) => y - x);
  const ratio = (a + 0.05) / (b + 0.05);
  assert.ok(ratio >= 4.5, `答案字段标签对比度 ${ratio.toFixed(2)}:1，低于 4.5:1`);
  assert.match(css, /html\[data-theme="dark"\] \.drill-result-row \.drill-result-answers \.td-num\{[^}]*color:#a1a1a6!important/,
    '分数答案的分子/分母还有一层 .td-num，漏掉仍会低于 4.5:1');
});

/* 2026-12-07 实测：系统深色 + 站点浅色时，styles.css 的
   @media (prefers-color-scheme: dark) 把 .td-site-foot 涂成 #0e1626，
   整页浅色只剩一块黑页脚。站内主题始终由 theme.js 写 data-theme，
   页脚深色只能跟 data-theme，不能跟系统偏好。 */
test('页脚深色只跟 data-theme，不被系统深色单独覆盖', () => {
  const css = read('styles.css');
  assert.doesNotMatch(css, /@media[^{]*prefers-color-scheme[^{]*\{[^}]*\.td-site-foot/,
    '页脚仍被 prefers-color-scheme 覆盖，浅色主题下会出现黑页脚');
});

test('源页面的中文可访问名在英文下不再念中文', () => {
  /* 屏幕阅读器只认最终 aria-label/title/placeholder/alt。静态文案既不在 EN
     词典、又没有同标签 data-en-* 兜底时，英文模式会把中文念给用户。
     用真实 t() 逐条跑，而不是再数一遍源码字符串。 */
  const i18n = require(path.join(root, 'i18n.js'));
  const pairs = [['aria-label', 'data-en-aria'], ['placeholder', 'data-en-placeholder'],
    ['title', 'data-en-title'], ['alt', 'data-en-alt']];
  const missing = [];
  for (const page of fs.readdirSync(root).filter((f) => f.endsWith('.html'))) {
    const html = read(page);
    for (const tag of html.match(/<[^>]+>/g) || []) {
      for (const [attr, fallback] of pairs) {
        const m = tag.match(new RegExp(`${attr}="([^"]*)"`));
        if (!m || !/[\u4e00-\u9fff]/.test(m[1])) continue;
        if (new RegExp(`${fallback}=`).test(tag)) continue;
        if (/[\u4e00-\u9fff]/.test(i18n.t(m[1]))) missing.push(`${page} ${attr}="${m[1]}"`);
      }
    }
  }
  assert.deepEqual(missing, [], `英文模式会念中文：\n${missing.join('\n')}`);

  /* data-en-* 是最后一道兜底：它自己不能是空串或中文，否则等于没兜。 */
  const badFallback = [];
  for (const page of fs.readdirSync(root).filter((f) => f.endsWith('.html'))) {
    for (const m of read(page).matchAll(/data-en-(?:aria|placeholder|title|alt)="([^"]*)"/g)) {
      if (!m[1].trim() || /[\u4e00-\u9fff]/.test(m[1])) badFallback.push(`${page}: ${m[0]}`);
    }
  }
  assert.deepEqual(badFallback, [], `data-en-* 兜底值无效：\n${badFallback.join('\n')}`);
});

test('PWA 清单跟随界面语言：英文用英文 manifest，切回中文恢复原链接', () => {
  let lang = 'en';
  const attrs = { href: 'manifest.webmanifest?v=abc123' };
  const link = {
    getAttribute: (k) => attrs[k],
    setAttribute: (k, v) => { attrs[k] = v; }
  };
  const listeners = {};
  const document = {
    documentElement: {
      setAttribute() {},
      style: { setProperty() {} }
    },
    body: null,
    querySelector: (sel) => sel === 'link[rel="manifest"]' ? link : null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const sandbox = {
    document,
    window: { addEventListener: (name, fn) => { (listeners[name] || (listeners[name] = [])).push(fn); } },
    localStorage: {
      getItem: (k) => k === 'tdsat_lang' ? lang : null,
      setItem() {}, removeItem() {}
    },
    navigator: { onLine: true },
    location: { protocol: 'http:', hostname: 'localhost', pathname: '/' },
    setTimeout() {},
    console
  };
  vm.runInNewContext(read('theme.js'), sandbox);
  assert.strictEqual(attrs.href, 'manifest-en.webmanifest?v=abc123', '英文界面仍挂中文 PWA 清单');
  lang = 'zh-CN';
  (listeners['td-lang-change'] || []).forEach((fn) => fn());
  assert.strictEqual(attrs.href, 'manifest.webmanifest?v=abc123', '切回中文后 PWA 清单没有恢复');
});

test('模考 ?mode=mock 即使本机存的是中文，也用英文 PWA 清单', () => {
  let lang = 'zh';
  const attrs = { href: 'manifest.webmanifest?v=abc123' };
  const link = { getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; } };
  const document = {
    documentElement: { setAttribute() {}, style: { setProperty() {} } },
    body: null,
    querySelector: (sel) => sel === 'link[rel="manifest"]' ? link : null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const sandbox = {
    document,
    window: { addEventListener() {} },
    localStorage: { getItem: (k) => k === 'tdsat_lang' ? lang : null, setItem() {}, removeItem() {} },
    navigator: { onLine: true },
    location: { protocol: 'http:', hostname: 'localhost', pathname: '/exam.html', search: '?mode=mock' },
    URLSearchParams,
    setTimeout() {}, console
  };
  vm.runInNewContext(read('theme.js'), sandbox);
  assert.strictEqual(attrs.href, 'manifest-en.webmanifest?v=abc123', '模考英文页仍挂中文 PWA 清单');
});
