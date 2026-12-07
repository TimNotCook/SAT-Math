/* test/mobile-target.test.js — 窄屏点击热区的守门断言
 *
 * 背景：Bluebook 桌面版按钮 36px 高，在 375 宽下 Next 只有 36px、Start 41px，
 * 手指点偏一点就落空（低于 iOS HIG 44pt）。styles.css 末尾有窄屏/触屏媒体查询把它抬到 44px；
 * 这个测试防止以后有人「为了还原截图」把这段删掉。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

test('窄屏/触屏媒体查询把做题页按钮抬到 44px', () => {
  assert.match(css, /@media\s*\(max-width:820px\)\s*,\s*\(pointer:coarse\)/, '缺窄屏/触屏媒体查询');
  const block = css.slice(css.search(/@media\s*\(max-width:820px\)\s*,\s*\(pointer:coarse\)/));
  assert.match(block, /\.drill-page-button\{height:44px!important\}/, '上一题/下一题高度没抬到 44px');
  assert.match(block, /\.btn\.primary\{min-height:44px!important\}/, '讲义页主按钮（下一题）没抬到 44px');
  assert.match(css, /\.mock-legal a\{[^}]*min-height:44px/, '模考法务链接在窄屏又缩回低于 44px');
  assert.match(css, /\.drill-context-link::before\{[^}]*inset:-11px -8px/, '讲义「选择小节」的触屏命中区又缩回 21px 高');
  const recoverHtml = fs.readFileSync(path.join(ROOT, 'recover.html'), 'utf8');
  assert.match(recoverHtml, /#recoverUrl\{word-break:break-all;overflow-wrap:anywhere\}/,
    '找回页的长 URL 在 280 宽又会探出正文列');
  assert.match(css, /\.appbar \.td-acct-btn\.ctx-settings\{[^}]*height:44px!important/, '侧栏底部设置键又缩回 39px');
  assert.match(css, /\.drill-context-right \.td-acct-btn\.ctx-settings\{height:44px!important/, '平板做题顶栏设置键又缩回 35px');
  assert.match(css, /\.side-rail-toggle\{[^}]*width:44px;height:44px/, '侧栏收起键命中区又缩回 28px');
  assert.match(css, /html body\.exam-page\.is-directions \.exam-mobile-exit\{[^}]*display:inline-flex!important/s,
    '模考 Directions 的退出入口又被藏回窄屏规则里');
  assert.match(css, /html body\.exam-page\.is-directions \.floating-settings\{display:none!important\}/,
    '模考 Directions 的浮动设置齿轮会压住顶栏标题');

  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.drill-question-tools \.drill-fb-btn\{height:44px;min-height:44px\}/, '触屏平板意见箱入口又低于 44px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?#saveStatus\{min-height:44px\}/, '触屏平板保存状态又低于 44px');
  assert.match(css, /body\.drill-page:has\(#questionView:not\(\[hidden\]\)\):has\(#saveStatus\[data-cloud="ok"\]\) \.drill-context-right \.ctx-settings::after\{background:#16a34a\}/, '手机隐藏保存状态后，设置键上的已上云绿点丢了');
  assert.match(css, /@media \(min-width:641px\) and \(hover:none\), \(min-width:641px\) and \(pointer:coarse\)\{[\s\S]*?\.appbar-inner \.brand\{min-height:44px/, '768/1024 触屏品牌链接又缩回 26px 高');
  assert.match(css, /@media \(min-width:641px\) and \(hover:none\), \(min-width:641px\) and \(pointer:coarse\)\{[\s\S]*?\.side-rail \.rail-nav a\{min-height:44px\}/, '触屏平板侧栏导航又缩回 36px 高');
  assert.match(css, /@media \(min-width:641px\) and \(hover:none\), \(min-width:641px\) and \(pointer:coarse\)\{[\s\S]*?\.appbar-fb\{width:44px;height:44px/, '触屏平板侧栏意见箱又缩回 32px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.fb-attach\{height:44px/, '触屏意见箱附图按钮又缩回 40px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.td-acct-input\{min-height:44px/, '触屏账号输入框又缩回 43px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.fb-text,html body \.td-acct-input\{font-size:16px\}/, '触屏输入框 14px 会让 iOS Safari 聚焦时缩放');
  assert.match(css, /#mwSec,#mwQ,#mwVal\{min-height:44px/, '手工错题的下拉/答案框又缩回 35px');
  assert.match(css, /#mwAns label\{min-height:44px/, '手工错题的选项标签又缩回 20px');
  assert.match(css, /body\.shell-wrong \.link-btn\{min-width:44px/, '手工错题取消键又缩回 30px 宽');
  assert.match(css, /#mwMask \[role="dialog"\]\{max-height:calc\(100vh - 28px\);overflow-y:auto\}/, '手工错题弹窗在矮屏没有滚动兜底');
  assert.match(css, /@media \(max-width:300px\)\{[\s\S]*?#stage-directions \.exam-directions-bar \.btn\{[^}]*flex:1 1 auto[^}]*height:44px/, '280 宽 Directions 底栏主按钮又被固定 148px 宽挤到换行');
  assert.match(css, /html\[data-theme="dark"\] #stage-directions \.exam-directions-bar\{[^}]*background:rgba\(12,12,14,\.97\)/, '深色 Directions 底栏又变回半透明，正文会透出来');
  assert.match(css, /@media \(max-width:300px\)\{\.drill-questionbar-left\{gap:6px\}/, '280 宽题号栏又被标记按钮撑出 6px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.exam-page \.exam-special-chip\{min-height:44px\}/, '平板抽查专项开关又缩回 34px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{\s*html body \.btn:not\(\.sm\)\{line-height:26px\}/, '触屏常规按钮又缩回 40px（讲义返回键）');
  assert.match(css, /\.fb-sub a::before\{content:"";position:absolute;inset:-15px -8px\}/, '意见箱「隐私说明」命中区又缩回 14px');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.mock-directions \.btn\.sm\{min-height:44px\}/, '平板考试说明按钮又缩回 39px');
  assert.match(css, /\.hist-more\{[^}]*min-height:44px/, '记录页的「更多错题」链接又缩回 21px 高');
  assert.match(css, /#imgimpText \{[\s\S]*?font:16px/, '图片导入文本框又回到 14px，iOS 聚焦会缩放');
  assert.match(css, /:has\(#saveStatus\.is-error\) \.drill-context-right \.ctx-settings::after\{background:#dc2626\}/, '手机设置键上的写入异常红点丢了');
  const drill = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  assert.match(drill, /answers backed up to cloud[\s\S]*?答案已上云/, '设置键可访问名没有把云端保存状态带给读屏用户');
  const acct = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.match(acct, /\.td-set-switch\{position:relative;width:44px;height:44px;/, '设置开关又缩回 22px 高');
  assert.match(acct, /@media \(hover:none\),\(pointer:coarse\)\{\.td-set-seg button\{min-height:44px;min-width:44px/, '设置页分段键又缩回 32px');
  assert.match(acct, /\.td-acct-mini\{min-height:44px\}/, '设置页次要按钮又缩回 32px');
  assert.match(acct, /\.td-acct-legallinks a\{min-height:44px;min-width:44px\}/, '设置页关于链接又缩回 32px');
  assert.match(css, /\.td-tint-pick\{width:44px;height:44px\}/, '自定义取色器又缩回 26px');
  assert.match(css, /html body \.tile-grid \.tile-section \.tile-state,[\s\S]*?color:transparent!important/, '窄卡状态圆点又用灰字压灰底，暗色 axe 会报对比度失败');
  assert.match(css, /\.tile-state\.is-active\{border-radius:2px!important\}/, '进行中状态又只剩颜色，色盲用户分不出');
  assert.match(css, /\.tile-state\.is-done\{box-shadow:inset 0 0 0 2px var\(--ex-card,#fff\)!important\}/, '已完成状态又只剩颜色，色盲用户分不出');
  assert.match(acct, /\.td-set-switch::before\{content:"";position:absolute;left:2px;top:11px;width:40px;height:22px;/, '设置开关视觉轨道尺寸漂移');
  assert.match(acct, /\.td-set-seg button\{font:inherit;font-size:12px;font-weight:600;padding:6px 11px;min-height:44px;min-width:44px/, '主题/字号分段按钮又低于 44px');
  assert.match(css, /\.td-tint-dot\{width:44px;height:44px;/, '侧栏色块命中区又缩回 24px');
  assert.match(css, /\.td-tint-dot::before\{[^}]*inset:10px/, '侧栏色块视觉尺寸漂移（应保持 24px 色块 + 44px 命中区）');
  assert.match(css, /@media \(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.td-tint-pick\{width:44px;height:44px\}/, '触屏自定义取色器又缩回 26px');
  assert.match(acct, /dot\.style\.setProperty\('--tint', '#ffffff'\)/, '默认色块没有通过 --tint 交给视觉层渲染');
  /* 大字号用 body zoom 1.12；44px 导航项物理宽 49px，390 五项会压到齿轮。
     39 CSS px ≈ 43.7 物理 px，仍满足触控，同时让第三项到第五项全部露出。 */
  assert.match(css, /html\[data-font-scale="large"\] body \.appbar\.side-rail \.rail-nav a\{min-width:39px\}/,
    '大字号顶栏又把五项挤到齿轮下面');
  assert.match(css, /@media \(max-width:520px\)\{\s*html\[data-font-scale="large"\] \.side-rail \.side-rail-head\{display:none!important\}/,
    '大字号 320–520 又让品牌位占掉「记录」的空间');
  assert.match(acct, /html\[data-font-scale="large"\] \.td-acct-panel\{max-height:calc\(100dvh - 120px\)\}/,
    '大字号设置面板又高过视口，标题/底部被裁');
  assert.match(acct, /html\[data-font-scale="large"\] \.td-set-tabs\{flex-wrap:wrap;overflow:visible\}/,
    '320 大字号六个设置页签又只能横向滚动，「关于」被藏');
  assert.match(acct, /html\[data-font-scale="large"\] \.td-set-tab\{flex:0 0 calc\(33\.333% - 2px\);padding:7px 2px\}/,
    '大字号设置页签没有改成三列两行');
  assert.match(css, /html\[data-font-scale="large"\] body\.shell-drill \.entry-tile-grid \.entry-tile\{padding:0 6px!important\}/,
    '280 大字号三张模式卡又换行');
  assert.match(css, /html\[data-font-scale="large"\] body\.exam-page \.quiz-card-facts\{grid-template-columns:minmax\(0,1fr\)!important\}/,
    '280 大字号模考数字块又挤成重叠两列');
  assert.match(css, /html\[data-font-scale="large"\]\[lang="en"\] body \.appbar\.side-rail \.appbar-inner\{[\s\S]*?--td-mobile-appbar-pad:2px/,
    '280 英文大字号顶栏没有把实际内边距变量收到 2px');
  assert.match(css, /html\[data-font-scale="large"\]\[lang="en"\] body \.appbar\.side-rail \.rail-nav a\{[\s\S]*?padding-left:0;padding-right:0/,
    '280 英文大字号下 History 又被右侧齿轮压住');
  assert.match(css, /html\[data-font-scale="large"\]\[lang="en"\] body\.shell-drill \.entry-tile-grid \.entry-tile b\{[\s\S]*?white-space:normal/,
    '280 英文大字号下「Lecture Review」又被入口卡裁掉');
  assert.match(css, /html\[lang="en"\] body\.exam-page \.quiz-tab \.qt-name\{-webkit-line-clamp:4\}/,
    '280 英文分类卡又把「Problem Solving & Data Analysis」截成 Data…');
  /* 法务页/关于页的内联 CSS 曾把共享的 44px 页脚链接压回 36×40，手机点不中。 */
  for (const f of ['about.html', 'privacy.html', 'terms.html', 'licenses.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(html, /\.tdf-links a\{[^}]*min-width:36px;min-height:40px/,
      f + ' 又把页脚链接压回 36×40');
  }
  const wrong = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
  const wrongJs = fs.readFileSync(path.join(ROOT, 'wrong-page.js'), 'utf8');
  assert.doesNotMatch(wrong, /\.imgimp-(?:finder-bar|actions|grid|check)[^}]*min-height:3[68]px/,
    '图片导入面板的输入/选择/复选命中区又缩回 36/38px');
  assert.match(wrong, /\.imgimp-note a::before\{content:"";position:absolute;inset:-15px -8px\}/,
    '图片导入面板「隐私说明」命中区又缩回 14px');

  const drillHtml = fs.readFileSync(path.join(ROOT, 'drill.html'), 'utf8');
  const drillJs = fs.readFileSync(path.join(ROOT, 'drill.js'), 'utf8');
  assert.match(drillHtml, /data-dtab="all"/, '缺全部题目筛选');
  assert.match(drillHtml, /data-dtab="wrong"/, '缺只看错题筛选');
  assert.match(drillJs, /setAttribute\('aria-pressed', x === t\)/, '筛选按钮没有同步 aria-pressed');
  assert.match(drillJs, /function renderResultNoRecord\(sec, en\)\s*\{\s*setResultTab\(\)/, '无记录结果页没有重置筛选');
  assert.match(drillJs, /function renderResult\(sec\)\s*\{\s*setResultTab\(\)/, '新成绩页没有重置只看错题状态');
  assert.match(css, /@media \(max-width:820px\),\(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.exam-tabs \.tab\{min-height:44px\}/,
    '结果页筛选 tab 又缩回 40px');
  assert.match(css, /@media \(max-width:820px\),\(hover:none\),\(pointer:coarse\)\{[\s\S]*?\.drill-result-jump,\.drill-result-notice-link\{[^}]*min-height:44px/,
    '结果页「查看本题 / 查看错题回顾」又缩回 14/21px');
  assert.doesNotMatch(css, /var\(--drill-(?:border|panel)\)/,
    '又引用未定义的 --drill-border / --drill-panel');
  assert.match(css, /\.drill-result-jump\{[^}]*min-height:32px/, '桌面结果页「查看本题」又缩回 14px');
  assert.match(css, /\.drill-result-notice-link\{[^}]*min-height:32px/, '桌面结果页「查看错题回顾」又缩回 21px');
  assert.match(drillJs, /第 ' \+ r\.n \+ ' 题 · 查看本题/, '结果页每题「查看本题」又变成同名链接，读屏分不清题号');
  assert.match(drillJs, /drill-result-stem"'\s*\+\s*stemLang\s*\+\s*' title=/, '结果页英文题干又丢了 lang=en，读屏会用中文音读题');
  assert.match(wrongJs, /aria-label="'\+esc\(viewAria\)/, '错题页每题「查看本题」又变成同名链接，读屏分不清题号');
  assert.match(wrong, /\.imgimp-x\{[^}]*min-width:44px/, '图片导入关闭按钮又缩成 36px 宽');
  assert.match(wrong, /\.imgimp-finder-bar input\{[^}]*font:16px/, '图片导入搜索框又回到 13.5px');
  assert.match(css, /@media \(any-pointer:coarse\),\(max-width:520px\)\{[\s\S]*?\.bb-calc-tabs button\{[^}]*min-height:44px/, '计算器绘图/科学切换又缩回 30px');
  assert.match(css, /@media \(any-pointer:coarse\),\(max-width:520px\)\{[\s\S]*?\.bb-calc-close\{[^}]*min-height:44px/, '计算器关闭键又缩回 30px');
  assert.match(css, /@media \(any-pointer:coarse\),\(max-width:520px\)\{[\s\S]*?\.bb-calc-retry\{[^}]*min-height:44px/, '计算器重试键又缩回 30px');
  const calcUi = fs.readFileSync(path.join(ROOT, 'app-ui.js'), 'utf8');
  assert.match(calcUi, /data-calc="graphing" class="on" aria-pressed="true"/, '计算器默认模式没有 aria-pressed=true');
  assert.match(calcUi, /x\.setAttribute\('aria-pressed', on \? 'true' : 'false'\)/, '计算器切换模式没有同步 aria-pressed');
  assert.match(css, /html\[data-theme="dark"\] \.bb-calc-panel\{[\s\S]*?--ex-card:rgba\(28,28,30,\.96\)/, '暗色计算器又回退成白底标题栏');
  assert.match(css, /html\[data-theme="dark"\] \.bb-calc-panel\{[\s\S]*?--glass-bg:rgba\(20,20,24,\.96\)/, '暗色计算器面板又变成半透明玻璃底');
  /* 2026-12-07 r16：styles.css 合并时漏掉 --sp1/--sp2，图片导入面板的
     gap/margin/padding 全部静默变成 0；方程组带分式的相邻行也贴在一起。 */
  const rootVars = css.match(/:root\{([\s\S]*?)\}/);
  assert.ok(rootVars, 'styles.css 缺 :root 变量块');
  const tokens = new Set([...rootVars[1].matchAll(/(--[\w-]+)\s*:/g)].map(x => x[1]));
  for (const [name, value] of [['--sp1', '8px'], ['--sp2', '12px']]) {
    assert.ok(tokens.has(name), `根变量缺 ${name}`);
    assert.match(css, new RegExp(name.replace('-', '\\-') + ':\\s*' + value), `${name} 不是原来的 ${value}`);
  }
  const spRefs = [...wrong.matchAll(/var\((--sp\d+)\)/g)].map(x => x[1]);
  assert.ok(spRefs.length > 0, 'wrong.html 里应仍有图片导入面板的间距引用');
  for (const ref of new Set(spRefs)) {
    assert.ok(tokens.has(ref), `图片导入面板引用了未定义的 ${ref}，间距会静默变成 0`);
  }
  const eqGroup = css.match(/\.drill-stem \.stem-eq-group\{([^}]*)\}/);
  assert.ok(eqGroup, '缺 .drill-stem .stem-eq-group 规则');
  assert.match(eqGroup[1], /display:flex/, '方程组块没有改成 flex 纵向排布');
  assert.match(eqGroup[1], /flex-direction:column/, '方程组块没有纵向排布');
  assert.match(eqGroup[1], /gap:\.18em/, '方程组块相邻行又贴在一起');
});

test('触屏把答题页工具/空态按钮抬到 44px 并让翻页键容下中文', () => {
  const block = css.slice(css.indexOf('2026-12-05 触屏实测（390/320'));
  assert.ok(block.length > 0, '缺触屏命中区规则');
  assert.match(block, /html body\.drill-page \.bb-tool[\s\S]*?min-height:44px!important/, '顶栏工具仍低于 44px');
  assert.match(block, /html body \.empty-actions \.btn[\s\S]*?min-height:44px!important/, '空态按钮仍低于 44px');
  assert.match(css, /@media \(max-width:640px\)\{\s*html body \.drill-page-button\{width:auto!important;min-width:64px!important/, '翻页键仍被 46px 宽压住');
});
test('英文 ≤430px 导航保留短标签并维持 44px 命中区', () => {
  const block = css.slice(css.indexOf('2026-12-05 英文窄屏导航可读性'));
  assert.ok(block.length > 0, '缺英文窄屏导航规则');
  assert.match(block, /html\[lang="en"\] \.side-rail \.rail-nav a \.nav-short\{display:inline/, '短标签仍被隐藏');
  assert.match(block, /html\[lang="en"\] \.side-rail \.rail-nav a \.nav-ico\{display:none\}/, '图标仍占位');
  assert.match(block, /min-width:44px/, '导航命中区低于 44px');
});
test('窄屏记录页错题题干允许两行（不再单行截成半句）', () => {
  const appCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const block = appCss.slice(appCss.search(/@media\(max-width:640px\)\{\s*\n\s*\.hist-wrong-row/));
  assert.ok(block && block.length > 0, '缺窄屏 hist-wrong-row 媒体查询（注意要放在 .hist-wrong-stem 原定义之后）');
  assert.match(block, /\.hist-wrong-stem\{white-space:normal;display:-webkit-box;-webkit-line-clamp:2/, '题干没有改成两行截断');
});

test('verify_mobile 验收器存在且用统一 Chrome/profile/静态服务', () => {
  const p = path.join(ROOT, 'tools', 'verify_mobile.mjs');
  assert.ok(fs.existsSync(p), '缺 tools/verify_mobile.mjs');
  const s = fs.readFileSync(p, 'utf8');
  assert.match(s, /from '\.\/lib\/chrome\.mjs'/, '必须复用 lib/chrome.mjs');
  assert.match(s, /from '\.\/lib\/serve\.mjs'/, '必须复用 lib/serve.mjs');
  assert.match(s, /tempProfile\('vm-'\)/, 'profile 必须走 tempProfile 自清理');
  assert.ok(!/python3[^\n]*http\.server/.test(s), '禁止用 python3 -m http.server');
  /* 覆盖范围别被悄悄缩水：键盘可达 + 答案对比两栏 + 成绩指标区 */
  assert.match(s, /Input\.dispatchKeyEvent/, '缺 Tab 键键盘可达检查');
  assert.match(s, /answer-compare/, '缺「你的答案/正确答案」两栏检查');
  assert.match(s, /#resKV|resKV/, '缺成绩指标区检查');
});
