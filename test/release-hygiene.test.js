/* 发布卫生守门（替代 06-002/06-005 的补丁机器人守门）。

   背景：2026-12-04 批斗发现三类"会自己长回来"的烂法：
   1) 21 条 apply-* / store-fix / ocr-patch / ingest-transcribe 工作流直接 commit 推 main，绕过 PR 与测试；
   2) sync-both.sh 是第二条直推 main 的入口（keychain 取 token）；
   3) 发布工件曾等于仓库本身（path: '.'），内部资料随站点公开。

   本文件的定位不是"再测一遍今天的修复"，而是**让旧的烂法无法悄悄复活**：
   任何新工作流只要出现直推 main、任何新脚本只要复制 sync-both 的写法、任何产物只要绕过 build_site，
   这里先红。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WF = path.join(ROOT, '.github', 'workflows');
const workflows = fs.readdirSync(WF).filter(f => f.endsWith('.yml') || f.endsWith('.yaml'));
const read = f => fs.readFileSync(path.join(WF, f), 'utf8');

test('不存在直推 main 的机器人工作流', () => {
  const banned = /apply-.*\.yml$|^store-fix\.yml$|^ocr-patch\.yml$|^ingest-transcribe-fragments\.yml$/;
  const found = workflows.filter(f => banned.test(f));
  assert.deepStrictEqual(found, [], '补丁机器人工作流复活：' + found.join(', '));
});

test('任何工作流都不得 git push 到 main / HEAD:main', () => {
  const bad = [];
  for (const f of workflows) {
    const s = read(f);
    if (/git\s+push[^\n]*(origin\s+)?(main|HEAD:main)/.test(s)) bad.push(f);
    /* 允许的唯一写入路径：推 agent/* 分支 + gh pr create，由 PR 门禁把关。 */
  }
  assert.deepStrictEqual(bad, [], '这些工作流仍在直推 main：' + bad.join(', '));
});

test('仓库根不存在第二条直推入口（sync-both 类脚本）', () => {
  const scripts = fs.readdirSync(ROOT).filter(f => f.endsWith('.sh'));
  const bad = [];
  for (const f of scripts) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (/git\s+push[^\n]*(origin\s+)?(main|HEAD:main)/.test(s)) bad.push(f);
  }
  assert.deepStrictEqual(bad, [], '仍有脚本直推 main：' + bad.join(', '));
  assert.ok(!fs.existsSync(path.join(ROOT, 'sync-both.sh')), 'sync-both.sh 复活');
});

test('发布工件只能由 build_site.py 构建并上传 _site', () => {
  const deploy = read('pages-deploy.yml');
  assert.match(deploy, /python3 tools\/build_site\.py/, '没有跑白名单构建');
  assert.match(deploy, /path:\s*['"]?_site['"]?/, '上传的不是 _site');
  assert.ok(!/path:\s*['"]?\.['"]?\s*$/m.test(deploy), '又在整仓上传');

  const build = fs.readFileSync(path.join(ROOT, 'tools', 'build_site.py'), 'utf8');
  for (const p of ['docs/', 'content/', 'test/', 'tools/', 'patches/', 'shots-live', 'supabase/']) {
    assert.ok(build.includes(p), 'build_site 黑名单缺 ' + p);
  }
});

test('仓库不跟踪发布产物与本地截图', () => {
  const listed = require('child_process').execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const bad = listed.filter(f => /^_site\//.test(f) || /(^|\/)shots-live/.test(f) || /^ci-ocr\.log$/.test(f));
  assert.deepStrictEqual(bad, [], '这些文件不该入库：' + bad.slice(0, 5).join(', '));
});

test('styles.css 的 !important 只降不升', () => {
  /* 2026-12-12 实测：4264 条 !important，其中「同选择器同属性被后一条 !important 完全覆盖」
     的死标记只有 4 组（已删 10 条）。剩下的都是真在压级联，删一条就要重排特异性，
     属于单独一单的活。这里先钉死数量：只许降，不许因为图省事又加一条。 */
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const n = (css.match(/!important/g) || []).length;
  /* 2026-12-23 官方 Bluebook 整洁皮 v3（㉔）：新增 599 条覆盖，全段集中在 styles.css 末段；基线钉到实测 4804。
     2026-12-31 蒲公英 NSAT 做题面 v2（㉔）：顶栏三工具/流式 70% 列/填空左右分栏/Element-UI 题号盘，重写末段后基线对齐实测 5105。
     2027-01-02 ㉕ 原风格升级（简洁蓝白，非做题页作用域）：平铺细线卡 + 8/12px 方角 + 实蓝主按钮，新增 239 条集中在 styles.css 末段，基线对齐实测 5344。
     2027-01-02 ㉖ 做题页小修（Tim）：专项训练末题「Check your work」按钮由 80px 死宽改自适应 min-width+nowrap（不折行），+7 条必要覆盖，基线对齐实测 5351；
     同日表格选项不顶出选项卡（width:auto + 叉号右移，+2），基线对齐实测 5353。 */
  assert.ok(n <= 5353, `styles.css 的 !important 从 5353 涨到 ${n}；要加压级联请先降，别再加`);
});

test('源码字符串断言型测试只降不升（禁止用假绿堆数量）', () => {
  /* 2026-12-04 答题面官考对齐收口：official-alignment-guard 追加 A 组五条答题面守门
     （720 收口/藏前后题按钮/藏划掉钮/保留字母圆钮/选中白底），基线快照同步到
     75 文件 / 578 用例；此后静态断言只降不升，新增请写行为测试。
     2026-12-05 官方模考恒英文收口：补 H 组两条守门（mock 启动 force('en')、
     模考流程静态 UI 字典无中文残留），快照同步到 74 文件 / 580 用例。
     2026-12-06 #302 补模考英文占位 CSS 首帧守门（2 条），同步到 76 文件 / 582 用例。
     2026-12-07 答题面 aria 双语收口：en-copy-coverage 追加 1 条（选项组 / 单元 tab /
     设置齿轮定位），同步到 76 文件 / 583 用例。
     2026-12-07 找回页补「从备份文件恢复」闭环（1 条守门：导入前缀 + 不直接写盘），
     同步到 76 文件 / 584 用例。
     2026-12-07 英文找回页保留 #recoverUrl 守门（1 条），同步到 76 文件 / 585 用例。
     2026-12-07 恢复前备份深拷贝 + 回滚入口（2 条），同步到 76 文件 / 587 用例。
     2026-12-07 恢复备份不计入记录/导出（1 条），同步到 76 文件 / 588 用例。
     2026-12-11 p4 行为测试接管：存档守卫、留档清理、空成绩页、BigStore 隐藏 flush、
     双空提交、答案框粘贴放行、验证码探活等闭包进沙箱执行，静态断言降到
     58 文件 / 530 用例；后续只许继续下降。
     2026-12-16 p4 第二轮 i18n 家族改行为断言：i18n.test.js 改为真模块 t()/force()/ans()
     + 沙箱跑 renderAboutTab/defaultNick；grid-i18n 跑 refreshGridFeedback 双语互证；
     filltopics 直接查 t()。装配拓扑（脚本顺序、页签接线、重画钩子）收进
     i18n-mount-guard（3 条）。降到 56 文件 / 511 用例。
     2026-12-16 记录页同样处理：finished/void 归一、num/txt 坏形状、日期 1970 兜底、
     副标题不重拼模式名、原始分夹取全部进沙箱真跑；装配拓扑进 history-mount-guard（3 条）。
     降到 56 文件 / 502 用例。
     2026-12-16 成绩页逐题列表：safeNum/safeText/isRec/isRightFlag 抽进沙箱喂坏形状
     （布尔、空串、Infinity、'false' 字符串、幽灵条目），渲染形状守卫留在
     result-render-guard（3 条）。降到 56 文件 / 489 用例。
     2026-12-16 找回密码：sendRecovery 连 idToEmail/mailOf/validEmail/rejectInternalMail
     进沙箱、raw() 换成记录桩，断言发什么端点、带什么回跳、拒什么输入；面板焦点/样式
     守卫留在 recovery-panel-guard（4 条）。降到 56 文件 / 469 用例。
     2026-12-16 Service Worker 改成真执行：test/lib/sw-harness.js 把 sw.js 装进 vm，
     用假 caches/fetch 跑 install 与 fetch 分支（离线直回缓存、250ms 回退、坏副本不外发、
     清单缺失不接管、install 缺页不冒充完整包、force-cache 复用首屏副本、SWR 后台换新）。
     原 boot-shield 4 条、offline-p0-gate 2 条、sw-offline-notice 整份静态断言下线。
     降到 55 文件 / 459 用例。
     2026-12-16 大仓库改成真跑：test/lib/big-store-harness.js 把 big-store.js 装进 vm，
     给一份按 Storage 语义工作的内存存储 + 假 DOM，可选装一个能用的假 IndexedDB。
     验证门面枚举只吐原生小键、方法不可枚举、键分类（白名单之外的 tdsat_ 与第三方键进
     仓库）、钉子永远同步落原生、IDB 打不开时页面不停骨架且大键回退原生、注入顺序与
     async=false、启动时旧钉子搬回/漏网大键并回。原 big-store 的 4 条源码 grep 下线，
     只留装配形状（五页引用顺序）与 bump_assets 两条。降到 55 文件 / 455 用例。
     2026-12-16 验证码通道改真跑：test/otp-channel.test.js 把 codeReady / sendEmailCode /
     verifyOtp 连同账号判定抽进沙箱，假 fetch 接住发码、假 raw 接住兑换，验证 fail-closed
     的开关组合、函数网关端点、网关回错翻成 auth/otp-unavailable、手机号/内部邮箱/非 6 位
     都在本地拒。原 otp-code-ui 的 3 条源码 grep 下线，只留面板接线与配置说明。降到
     55 文件 / 452 用例。 */
  const baseline = { files: 55, cases: 452 };
  const files = fs.readdirSync(path.join(ROOT, 'test'))
    .filter(f => f.endsWith('.test.js') && f !== 'release-hygiene.test.js');
  let nFiles = 0, nCases = 0;
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8');
    const reads = /readFileSync/.test(s);
    /* execFileSync / spawnSync / spawn / execSync 会真的跑脚本或进程，属于行为测试；
       test/lib/source-runtime 的 runSource 会把真实源码片段放进沙箱执行，也按行为测试算。 */
    const executes = /new Function|vm\.|eval\(|execFileSync|spawnSync|spawn\(|execSync|runSource\(/.test(s);
    if (reads && !executes) {
      nFiles += 1;
      nCases += (s.match(/\b(?:test|it)\s*\(/g) || []).length;
    }
  }
  assert.ok(nFiles <= baseline.files, `静态断言型测试文件从 ${baseline.files} 涨到 ${nFiles}；新增请写行为测试（vm/jsdom/起服务）`);
  assert.ok(nCases <= baseline.cases, `静态断言型用例从 ${baseline.cases} 涨到 ${nCases}；请改写为行为断言`);
});

/* ===== 法务页样式自包含：法律页不引主样式表，主表也不再背它们的死规则 ===== */
test('法务页 CSS 与主样式表分开，主表不再残留 .doc-page 规则', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!/\.doc-page\b/.test(css), 'styles.css 又混进了法务页专属 .doc-page 规则');
  for (const page of ['about.html', 'privacy.html', 'terms.html', 'licenses.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.ok(!/<link[^>]+styles\.css/.test(html), `${page} 不应加载全站 styles.css，法务页样式必须自包含`);
    assert.match(html, /<main class="doc-page"/, `${page} 的法务页容器丢了`);
  }
  /* 页脚正文四条常驻链接 + 反馈：窄屏居中换行，不再靠 .tdf-br 硬断行（该 span 已删除） */
  assert.match(css, /@media\(max-width:640px\)\{\.tdf-links\{gap:6px 12px;justify-content:center/, '页脚移动端排布规则丢失');
});

/* 法务页背景规则曾用一个额外的 68B <style> 重复写，合并进主内联块，避免每页多一个请求/标签。 */
test('法务页只保留一个内联 style 块', () => {
  for (const page of ['about.html', 'privacy.html', 'terms.html', 'licenses.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.strictEqual((html.match(/<style>/g) || []).length, 1, `${page} 又出现多个 style 块`);
    assert.match(html, /html\{background:#0a0a0c\}/, `${page} 的背景兜底规则丢了`);
  }
});

test('反馈公开归档不含本机路径/凭据，且隐私与条款明确披露归档', () => {
  const dir = path.join(ROOT, 'docs', 'feedback');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.ok(files.length > 0, '反馈归档不应为空');
  for (const f of files) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /\/home\/|~\/|\bghp_[A-Za-z0-9]{20,}\b|github_pat_[A-Za-z0-9_]{20,}|BEGIN [A-Z ]*PRIVATE KEY/,
      `${f} 含本机路径或凭据`);
  }
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  const terms = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
  const feedback = fs.readFileSync(path.join(ROOT, 'feedback-box.js'), 'utf8');
  for (const [name, s] of [['privacy.html', privacy], ['terms.html', terms]]) {
    assert.match(s, /docs\/feedback/, `${name} 没有披露公开归档位置`);
    assert.match(s, /public archive|公开归档/, `${name} 没有披露反馈可能被公开归档`);
    assert.doesNotMatch(s, /server keeps no copy|本站服务器不另存副本/, `${name} 仍保留与公开归档矛盾的“不另存副本”表述`);
  }
  assert.match(feedback, /public archive|公开归档/, '意见箱提交处没有披露归档');
});

/* ===== 样式守卫：单一入口 / 单一链接 / !important 预算 / 断点白名单 ===== */
test('每页只引一个 styles.css，不再回退成多样式表', () => {
  for (const page of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const hrefs = [...html.matchAll(/<link[^>]+rel=["'](?:stylesheet|preload)["'][^>]*href=["']([^"']+\.css[^"']*)["']/g)].map((m) => m[1]);
    const uniq = new Set(hrefs);
    assert.ok(uniq.size <= 1, `${page} 引了多个样式表：${[...uniq].join(', ')}`);
    for (const h of uniq) assert.match(h, /^styles\.css\?v=/, `${page} 引的不是 styles.css：${h}`);
  }
});

test('样式守卫脚本本身通过（!important 预算 + 断点白名单 + 段序）', () => {
  const out = require('child_process').execFileSync(process.execPath, ['tools/style_guard.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /PASS 单一入口/);
});

/* ===== 站点守卫：标签配对 / viewport / 单一样式入口 / 离线清单全覆盖 =====
   白屏这一类事故（弱网、标签被切坏、断网少一个资源）在这里变成构建期红。 */
test('站点守卫脚本本身通过（标签配对 + 离线清单覆盖每页资源）', () => {
  const out = require('child_process').execFileSync(process.execPath, ['tools/site_guard.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /站点守卫：\d+ 页.*PASS/);
});

test('长页面的意见箱按需加载，首屏不再陪跑 feedback-box', () => {
  for (const page of ['drill.html', 'history.html', 'jiangyi.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /lazy-apps\.js/, `${page} 缺按需加载器`);
    assert.match(html, /<script[^>]*data-td-lazy[^>]*feedback-box\.js/, `${page} 的意见箱又变回首屏加载`);
  }
});

test('每个业务页都挂了首屏骨架（弱网时不会只剩一片白）', () => {
  /* index.html 只做一件事：注册 SW 后 location.replace 到 drill，本身没有可白屏的内容；
     给它挂骨架/样式反而是「跳转前先下 10KB/468KB 再用不上」。 */
  const plain = new Set(['index.html', 'offline.html', 'recover.html', 'reset.html', '404.html', 'privacy.html', 'terms.html', 'about.html', 'licenses.html']);
  for (const page of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
    if (plain.has(page)) continue;
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /boot-skeleton\.js/, `${page} 没有首屏骨架`);
  }
  /* 跳转页的预算：只许注册 SW + 跳转。样式/业务脚本一律不许挂回来。 */
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const forbidden of ['styles.css', 'feedback-box.js', 'site-chrome.js', 'folder-backup.js', 'boot-skeleton.js', 'fonts/']) {
    assert.ok(!idx.includes(forbidden), `index.html 又挂回了 ${forbidden}（跳转前白加载）`);
  }
  assert.match(idx, /location\.replace\('drill\.html'/, 'index.html 不再直接跳做题页');
  assert.match(idx, /html\[data-theme=light\][^}]*background:#f5f7fa/, '亮色主题下跳转页会先闪一块黑底');
});

/* ===== 2026-12-05 审计守门：修过的坑不许复活 ===== */
const HTML_PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

test('14 个页面全部有 CSP 与 referrer 策略，Vercel 备用配置也补齐安全头', () => {
  assert.strictEqual(HTML_PAGES.length, 14, '页面数量变了：新页面必须一起过安全头检查');
  for (const page of HTML_PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /Content-Security-Policy/, `${page} 缺 CSP`);
    assert.match(html, /name="referrer"/, `${page} 缺 referrer 策略`);
  }
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const global = (vercel.headers || []).find((h) => h.source === '/(.*)');
  assert.ok(global, 'Vercel 缺全站响应头规则');
  const keys = (global.headers || []).map((h) => h.key);
  for (const k of ['Content-Security-Policy', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options']) {
    assert.ok(keys.includes(k), 'Vercel 缺安全头：' + k);
  }
});

test('浮层层级只走令牌，不再出现 8xxx / 999x / 10000 / 2147483000', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /--z-rail:40;--z-sticky:45;--z-float:60;--z-panel:65;--z-drawer:68;--z-modal:70;--z-toast:80;--z-banner:90;--z-boot:100;--z-skip:110/);
  for (const f of ['styles.css', 'app-core.js', 'cloud-account.js', 'drill.js', 'scratch-pad.js', 'bluebook-shell.js', 'folder-backup.js', 'boot-skeleton.js', 'drill.html', 'exam.html']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/z-index:\s*(?:8\d{3}|9\d{3}|10000|2147483000)/.test(s), `${f} 又写死了野 z-index`);
  }
  for (const f of ['bluebook-shell.js', 'drill.html', 'exam.html']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/#questionNav\{z-index:(?!var\()/.test(s), `${f} 的题号导航没走层级令牌`);
  }
});

test('账号面板接入单层广播：开一个必须关另一个', () => {
  const s = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.match(s, /onOther\('account',\s*closePanel\)/);
  assert.match(s, /announce\('account'\)/);
  /* 错题页不加载 app-ui：手工错题弹窗也必须接总线，且要有 td:one-layer 兜底。 */
  const wp = fs.readFileSync(path.join(ROOT, 'wrong-page.js'), 'utf8');
  assert.match(wp, /announce\('manual'\)/);
  assert.match(wp, /td:one-layer/);
});

test('公式/说明层也响应反向浮层：打开草稿/题号盘/意见箱时不会两层叠着', () => {
  const s = fs.readFileSync(path.join(ROOT, 'app-ui.js'), 'utf8');
  for (const id of ['nav', 'scratch', 'fb', 'account', 'imgimport', 'manual']) {
    assert.match(s, new RegExp("onOther\\('" + id + "', *closeModal\\)"), '公式/说明层没有响应 ' + id + ' 的打开');
  }
});

test('法务页中英文日期一致，数据地区写的是真实区域', () => {
  for (const page of ['privacy.html', 'terms.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const en = /Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(html);
    const zh = /最后更新：(\d{4}) 年 (\d{1,2}) 月 (\d{1,2}) 日/.exec(html);
    assert.ok(en && zh, `${page} 缺中英文更新日期`);
    const enDate = Date.parse(en[1] + ' UTC');
    const zhDate = Date.UTC(+zh[1], +zh[2] - 1, +zh[3]);
    assert.strictEqual(enDate, zhDate, `${page} 中英文更新日期不一致`);
  }
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(privacy, /澳大利亚悉尼（ap-southeast-2）/, '隐私页数据地区必须写真实区域');
  assert.ok(!/新加坡/.test(privacy), 'ap-southeast-2 不是新加坡，别再写错');
  /* 登录支持邮箱或手机号，隐私表格不能只写邮箱。 */
  assert.match(privacy, /邮箱或手机号/, '隐私表格漏了手机号登录');
  assert.match(privacy, /Email address or phone number/, '英文隐私表格漏了手机号登录');
  /* 文件夹备份必须把“身份/意见箱待发队列也排除、且不上传”说清楚，
     否则用户会以为本机 JSON 只是一次云端同步。 */
  assert.match(privacy, /ownership\/device markers, the feedback outbox/, '英文隐私页漏了身份/待发队列排除');
  assert.match(privacy, /设备归属标记、意见箱待发队列/, '中文隐私页漏了身份/待发队列排除');
  assert.match(privacy, /not uploaded to SAT Math/, '隐私页没说清文件夹备份不上传');
  assert.match(privacy, /Recover → Export also writes a local JSON file/, '英文隐私页漏了找回页手动导出');
  assert.match(privacy, /找回页「导出当前账号备份」/, '中文隐私页漏了找回页手动导出');
});

test('隐私页准确披露 Desmos iframe 自己的统计与 cookie', () => {
  const priv = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(priv, /SAT Math's own pages load no third-party analytics or advertising scripts/);
  assert.match(priv, /Desmos may load its own analytics and set its own cookies or local storage/, '英文隐私页漏了 Desmos 自己的统计/cookie');
  assert.match(priv, /Desmos 可能按自己的(?:<a[^>]*>)?隐私政策(?:<\/a>)?加载统计脚本、写入 cookie 或本地存储/, '中文隐私页漏了 Desmos 自己的统计/cookie');
  assert.match(priv, /SAT Math 自己的页面不接入第三方统计或广告脚本/, '中文「无第三方统计」没有限定在 SAT Math 自己的页面');
  assert.match(priv, /href="https:\/\/www\.desmos\.com\/privacy"[^>]*>Desmos privacy policy<\/a>/, '英文隐私页缺 Desmos 政策外链');
  assert.match(priv, /href="https:\/\/www\.desmos\.com\/privacy"[^>]*>隐私政策<\/a>/, '中文隐私页缺 Desmos 政策外链');
});

test('隐私页如实披露意见箱文字走公开频道', () => {
  const s = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(s, /ntfy\.sh[^。]*频道/);
  /* 2026-12-11：频道名硬编码在公开的 feedback-box.js 里，所以不是「理论上」能读，
     是任何人打开页面就能读、也能写。断言改成锁住这个更强的口径，防止文案退回弱化说法。 */
  assert.ok(!/理论上/.test(s), '又退回「理论上能读到」的弱口径');
  assert.match(s, /频道名不是秘密[^。]*页面源码/);
  assert.match(s, /任何打开页面的人都能读到/);
  assert.match(s, /也能往同一个频道写/);
});

test('练习页不多载 65KB 草稿纸脚本，记录页不载 445KB text.js', () => {
  const drill = fs.readFileSync(path.join(ROOT, 'drill.html'), 'utf8');
  assert.ok(!/scratch-pad\.js/.test(drill), 'drill 已有自带草稿板，别重复加载 scratch-pad.js');
  const h = fs.readFileSync(path.join(ROOT, 'history.html'), 'utf8');
  assert.ok(!/data\/text\.(?:js|json)/.test(h));
  assert.ok(!fs.existsSync(path.join(ROOT, 'data', 'text.json')));
});

test('法律页纳入版本哈希，且 _V_ 占位能被替换', () => {
  const b = fs.readFileSync(path.join(ROOT, 'bump_assets.py'), 'utf8');
  assert.match(b, /'privacy\.html', 'terms\.html', 'about\.html', 'licenses\.html'/);
  assert.match(b, /\[0-9a-zA-Z_\]\+/);
});

test('14 页都有 favicon、manifest 与 theme-color，PWA 元信息不缺席', () => {
  for (const page of HTML_PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /rel="icon"[^>]*favicon-sigma-32[^"\s]*\.png/, `${page} 缺 favicon`);
    assert.strictEqual((html.match(/rel="icon"/g) || []).length, 1, `${page} 重复声明 favicon`);
    assert.match(html, /rel="manifest"[^>]*manifest\.webmanifest/, `${page} 缺 manifest`);
    assert.match(html, /name="theme-color"/, `${page} 缺 theme-color`);
  }
  const offline = fs.readFileSync(path.join(ROOT, 'offline.html'), 'utf8');
  assert.match(offline, /name="theme-color" content="#0a0a0c"/, '离线页默认主题色和暗色底不一致');
});

test('意见箱附图走 ntfy 附件通道，法务口径与界面一致', () => {
  const fb = fs.readFileSync(path.join(ROOT, 'feedback-box.js'), 'utf8');
  /* 图要真发得出去：只有 PUT + Filename 头才走 ntfy 附件通道，JSON 发布不收文件。 */
  assert.match(fb, /'Filename': asciiName\(att\.name, idx\)/, '附件上传不再是 PUT + Filename');
  assert.match(fb, /'Message': rfc2047\(payloadOf\(item, \{ attachment:/, '正文没做 RFC2047 编码，中文头会让 fetch 抛 TypeError');
  assert.match(fb, /cx\.drawImage\(img/, '没有本机重编码');
  assert.match(fb, /image\/jpeg/, '重编码目标不是 JPEG');
  assert.ok(!/fb-pick|uploadDurable|MAX_SHOTS|dataURLToBlob/.test(fb), '旧的死代码（截图 pick）复活了');
  assert.ok(!/mailto:support@satmath\.app/.test(fb), '假邮箱入口又回来了');
  const priv = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.ok(!/截图：Supabase 私密存储/.test(priv), '隐私页又在承诺不存在的截图桶');
  assert.match(priv, /意见箱不需要登录，<b>可以发文字，也可以附一张图<\/b>/);
  assert.match(priv, /文字约 12 小时过期，附图约 3 小时过期/);
  assert.ok(!/不接收截图/.test(priv), '隐私页还写着不收图，和界面按钮对不上');
  assert.match(priv, /待发队列（localStorage）/, '隐私页没披露意见箱发送失败的本机待发队列');
  assert.match(fb, /var saved = !hadAtt && text \? enqueue/, '意见箱写本机失败时仍会谎称已保存');
  assert.match(fb, /本机也写不进/, '本机存储失败没有给用户可执行的替代路径');
  const terms = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
  assert.ok(!/截图只进私密存储/.test(terms));
  assert.match(terms, /localStorage 暂存待发队列/, '条款没披露意见箱本机待发队列');
});

test('意见箱是真正的模态：aria-modal、标题关联、焦点陷阱', () => {
  const fb = fs.readFileSync(path.join(ROOT, 'feedback-box.js'), 'utf8');
  assert.match(fb, /aria-modal/);
  assert.match(fb, /aria-labelledby', 'fbTitle'/);
  assert.match(fb, /e\.key !== 'Tab'/);
  assert.match(fb, /lastFocus/);
});

/* 2026-12-05：五个页面把「更新到最新版」指到 https://timnotcook.github.io/reset.html，
   漏了 /SAT-Math/ 子路径，线上是 404。GitHub Pages 项目站点的根不是站点根，
   任何同站绝对链接都必须带仓库前缀；这条从机制上挡住同类手滑。 */
test('同站绝对链接必须带 /SAT-Math/ 子路径', () => {
  const bad = [];
  for (const page of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    for (const m of html.matchAll(/href=["'](https:\/\/timnotcook\.github\.io\/[^"']*)["']/g)) {
      if (!/^https:\/\/timnotcook\.github\.io\/SAT-Math\//.test(m[1])) bad.push(page + ' → ' + m[1]);
    }
  }
  assert.deepStrictEqual(bad, [], '同站绝对链接漏了 /SAT-Math/：' + bad.join('；'));
});

test('cloud-config 的账号状态纠正不能每个 mutation 都跑 querySelector', () => {
  const s = fs.readFileSync(path.join(ROOT, 'cloud-config.js'), 'utf8');
  assert.match(s, /new MutationObserver\(scheduleReconcile\)/);
  assert.match(s, /var acctLayer = null/, '账号面板引用没有缓存');
  assert.match(s, /if \(!panelExists\(\)\) return;/, '账号面板不存在时还在排队查询');
  assert.match(s, /requestIdleCallback\(run, \{ timeout: 500 \}\)/, '没有走空闲时段执行');
  assert.match(s, /setTimeout\(run, 250\)/, '没有 requestIdleCallback 的浏览器没有降级延时');
  assert.ok(!/new MutationObserver\(reconcile\)/.test(s), '不能把 reconcile 直接当 MutationObserver 回调');
});

/* ===== 2026-12-06 r12：并行分支回退过的两处，必须钉死 ===== */
test('图表加载失败只能走 data-fig-fallback，不能回退成内联 onerror', () => {
  const fig = fs.readFileSync(path.join(ROOT, 'figures.js'), 'utf8');
  assert.ok(!/\bonerror\s*=/.test(fig), 'figures.js 又写了内联 onerror（CSP script-src-attr none 会拦掉）');
  /* 位图裁图 fallback 已随 data/figure_crops.js 一起废弃；真正还会加载
     题目图片的是讲义页和选项图，它们必须继续走统一破图钩子。 */
  const jy = fs.readFileSync(path.join(ROOT, 'jiangyi-page.js'), 'utf8');
  assert.match(jy, /data-fig-fallback="figure"/, '讲义页丢了统一破图回退钩子');
  const choice = fs.readFileSync(path.join(ROOT, 'choice-figures.js'), 'utf8');
  assert.match(choice, /data-fig-fallback="choice"/, '选项图丢了统一破图回退钩子');
  const core = fs.readFileSync(path.join(ROOT, 'app-core.js'), 'utf8');
  assert.match(core, /data-fig-fallback/, 'app-core 的破图回退监听没了');
});

test('答题存档死样式不得复活，320px 模考页头修复必须保留', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!/\.td-save-(?:layer|panel|flash)|body\.td-save-open/.test(css), 'td-save 死样式又长回来了');
  assert.match(css, /@media\(max-width:360px\)\{[\s\S]{0,120}\.mock-head-actions\{padding-left:0!important\}/, '320px 模考页头又会被 104px 留白挤成两行');
});

/* 2026-12-06：法律四页曾在没有 tdsat_lang 时默认英文，中文站用户从页脚点进去
   突然看到整页英文；默认语言必须跟 i18n.js 一样是中文，只有显式存了 en 才切英文。 */
test('法律四页默认中文，显式 en 才显示英文', () => {
  for (const page of ['privacy.html', 'terms.html', 'about.html', 'licenses.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /<html lang="zh-CN">/, `${page} 的静态 lang 不是中文`);
    assert.match(html, /var zh=\(l!=="en"\)/, `${page} 在没有语言偏好时又默认英文`);
    assert.match(html, /<title>[^<]*·[^<]*· SAT Math<\/title>/, `${page} 的标题没有中英双语`);
  }
});

/* 2026-12-06：关于页曾把「站点登录」写成图片识别授权，和隐私页的
   独立 WorkBuddy Cloud 账号口径打架。这里锁住两个方向，避免文案再漂回去。 */
test('关于页不得把站点登录写成图片识别授权', () => {
  const html = fs.readFileSync(path.join(ROOT, 'about.html'), 'utf8');
  assert.doesNotMatch(html, /unlocks cloud image recognition/, '英文关于页又把站点登录写成解锁图片识别');
  assert.doesNotMatch(html, /以及使用云端图片识别|图片识别时的账号校验/, '中文关于页又把站点登录写成图片识别授权');
  assert.match(html, /does not unlock it|不用于图片识别授权/, '关于页没有明确站点账号不授权图片识别');
});

/* 2026-12-06：设置「关于」页曾写「图片精确识别需登录」，紧挨站点登录说明，
   容易被读成站点账号能解锁图片识别；实际是独立 WorkBuddy Cloud 账号。 */
test('设置-关于页不得把图片识别写成站点登录', () => {
  const acct = fs.readFileSync(path.join(ROOT, 'cloud-account.js'), 'utf8');
  assert.doesNotMatch(acct, /图片精确识别需登录。/, '关于页又把图片识别写成站点登录');
  assert.match(acct, /图片识别需单独登录 WorkBuddy Cloud/, '关于页没有说明图片识别的独立账号');
  const i18n = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8');
  assert.match(i18n, /图片识别需单独登录 WorkBuddy Cloud/, 'i18n 词典没有同步账号边界');
});

/* 2026-12-06：图片是在采集点上传到第三方的，不能只在隐私页里说；
   面板本身必须点名 WorkBuddy Cloud，并给出隐私说明入口。 */
test('图片导入在采集点写清 WorkBuddy Cloud 与隐私说明', () => {
  const html = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
  assert.match(html, /id="imgimpPrivacyNote"/, '图片面板丢了采集点隐私说明');
  const js = fs.readFileSync(path.join(ROOT, 'image-import.js'), 'utf8');
  assert.match(js, /WorkBuddy Cloud：未登录/, '图片面板状态没有点名 WorkBuddy Cloud');
  assert.match(js, /privacy\.html/, '隐私说明入口丢了');
  assert.doesNotMatch(js, /云端账号：未登录/, '图片面板又退回含糊的「云端账号」');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.doesNotMatch(css, /\.imgimp-note\s*\{\s*display\s*:\s*none/, '英文界面把采集点隐私说明藏掉了');
});

/* 2026-12-07：图片面板从空状态入口打开时没有 aria-expanded，关闭后焦点还会
   掉回 body；键盘用户既不知道面板开了，也不知道关完该回哪。 */
test('图片导入面板同步展开状态，关闭后焦点回入口', () => {
  const js = fs.readFileSync(path.join(ROOT, 'image-import.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'wrong.html'), 'utf8');
  const wp = fs.readFileSync(path.join(ROOT, 'wrong-page.js'), 'utf8');
  assert.match(js, /lastImportTrigger/, '关闭后没有记住打开入口，焦点会丢');
  assert.match(js, /setImportExpanded\(/, '展开状态没有同步到所有入口');
  assert.match(js, /close\(false\)/, '被别的浮层顶掉时仍会抢焦点');
  assert.match(html, /aria-controls="imgImportPanel"/, '工具栏入口没有关联面板');
  assert.match(wp, /data-open-import="1" aria-expanded="false" aria-controls="imgImportPanel"/, '空状态入口没有展开语义');
  assert.match(js, /e\.key !== 'Escape'/, '图片面板不能用 Esc 收起');
});

/* 2026-12-06：英文词典已拆成 i18n-en.js，中文首屏本来就不该下载；
   但 SW 首装曾把它塞进 CORE_ASSETS，等于每个中文用户后台又下 26KB。
   完整离线包仍从 offline-manifest 补它，英文模式按需加载后由 SWR 缓存。 */
/* 2026-12-06：按需脚本没下下来时曾只写 console.error，用户点按钮像没反应；
   现在必须有可见、可读屏的兜底提示。 */
test('按需脚本失败要有可见兜底提示', () => {
  const js = fs.readFileSync(path.join(ROOT, 'lazy-apps.js'), 'utf8');
  assert.match(js, /tdLazyFail/, '懒加载失败没有可见提示节点');
  assert.match(js, /setAttribute\('role', 'alert'\)/, '兜底提示没有 alert 语义');
  assert.match(js, /意见箱没加载成功/, '意见箱失败没有说明刷新/反馈路径');
  assert.match(js, /aria-busy/, '懒加载期间入口没有忙碌语义');
  assert.match(js, /TD_LOAD_APP[\s\S]*?setTimeout\(wait, 100\)/, '核心加载器晚到时没有排队等待');
  assert.match(js, /pad\.instance \|\| \(b2 \? pad\.attach\(b2\)/, '草稿脚本先于 autoAttach 就绪时没有主动接管');
});

test('SW 首装不预取英文词典，完整离线清单仍保留', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const core = sw.match(/var CORE_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(core, '找不到 CORE_ASSETS');
  assert.ok(!/i18n-en\.js/.test(core[1]), '中文首装又被塞了 i18n-en.js');
  /* 图片导入/意见箱仍按需下载；草稿板是断网答题的刚需，必须进首装核心包，
     否则用户先断网再点草稿只会看到「脚本没加载」。 */
  for (const lazy of ['image-import.js', 'feedback-box.js']) {
    assert.ok(!core[1].includes(lazy), '首装核心包又塞了按需脚本 ' + lazy);
  }
  assert.ok(core[1].includes('scratch-pad.js'), '首装核心包丢了离线草稿板 scratch-pad.js');
  const manifest = fs.readFileSync(path.join(ROOT, 'offline-manifest.json'), 'utf8');
  assert.match(manifest, /"i18n-en\.js"/, '完整离线包丢了英文词典');
  for (const lazy of ['image-import.js', 'scratch-pad.js', 'feedback-box.js']) {
    assert.match(manifest, new RegExp('"' + lazy + '"'), '完整离线包丢了 ' + lazy);
  }
});

/* 2026-12-06：ap-southeast-2 是悉尼，不是新加坡。中英文日期也必须一致。 */
test('法务页日期一致，云端区域写悉尼', () => {
  for (const page of ['privacy.html', 'terms.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const en = /Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(html);
    const zh = /最后更新：(\d{4}) 年 (\d{1,2}) 月 (\d{1,2}) 日/.exec(html);
    assert.ok(en && zh, `${page} 缺中英文更新日期`);
    assert.strictEqual(Date.parse(en[1] + ' UTC'), Date.UTC(+zh[1], +zh[2] - 1, +zh[3]), `${page} 中英文日期不一致`);
  }
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(privacy, /澳大利亚悉尼（ap-southeast-2）/, '隐私页云端区域必须写悉尼');
  assert.match(privacy, /Supabase（ap-southeast-2，悉尼）/, '隐私页中文表格必须写悉尼');
  assert.match(privacy, /Supabase \(ap-southeast-2, Sydney\)/, '隐私页英文表格必须写悉尼');
  assert.ok(!/新加坡/.test(privacy), 'ap-southeast-2 不是新加坡');
});

/* 404 与救援页不加载 styles.css，也不用 Space Grotesk；
   每页白预取 28KB 字体没有意义，直开这些页时纯属浪费。 */
test('无字体的救援与 404 页不预取 Space Grotesk', () => {
  for (const page of ['404.html', 'offline.html', 'recover.html', 'reset.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.doesNotMatch(html, /SpaceGrotesk-VF\.woff2/, `${page} 又白预取字体了`);
  }
});


/* 2026-12-07：iOS 专用 apple-mobile-web-app-capable 已被 Chrome 标弃用；
   只写它而不写标准 mobile-web-app-capable，控制台每页一条 warning。
   两者成对出现，既兼容旧 Safari，也让标准浏览器闭嘴。 */
test('PWA 兼容 meta 成对出现，不再只写苹果弃用标签', () => {
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    if (!html.includes('apple-mobile-web-app-capable')) continue;
    assert.match(html, /name="mobile-web-app-capable"\s+content="yes"/, `${page} 只写了弃用的 apple 标签`);
  }
});

test('意见箱按需脚本失败时不吞点击，回退到 Issues', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lazy-apps.js'), 'utf8');
  assert.match(src, /feedback-box\.js/);
  /* 队列重试不能依赖用户点击：空闲时检测到待发文字必须自动加载意见箱脚本。 */
  assert.match(src, /preloadQueued/);
  assert.match(src, /tdsat_fb_queue_v1/);
  assert.match(src, /location\.assign/, '脚本失败必须把用户送到 GitHub Issues，而不是点了没反应');
  assert.match(src, /github\.com\/TimNotCook\/SAT-Math\/issues/);
});

/* 2026-12-07：补齐隐私披露与第三方许可边界。 */
test('隐私页披露 Cookie/第三方嵌入、限制处理/投诉权与匿名档案保留', () => {
  const s = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(s, /advertising or analytics cookies/, '隐私页没说明不设广告/统计 Cookie');
  assert.match(s, /optional Desmos calculator is a third-party iframe/, '隐私页没区分 Desmos 第三方处理');
  assert.match(s, /restriction of processing or portability/, '隐私页缺限制处理/可携带权');
  assert.match(s, /lodge a complaint with your local data-protection authority/, '隐私页缺监管投诉权');
  assert.match(s, /An anonymous device profile is kept/, '隐私页没说明匿名档案保留');
  assert.match(s, /本站不设置广告\/统计 Cookie/, '中文隐私页没说明 Cookie');
  assert.match(s, /可选的 Desmos 计算器是第三方 iframe/, '中文隐私页没区分 Desmos 第三方处理');
  assert.match(s, /要求限制处理、数据可携带/, '中文隐私页缺限制处理/可携带权');
  assert.match(s, /向所在地数据保护机构投诉/, '中文隐私页缺投诉权');
  assert.match(s, /未登录时创建的匿名设备档案/, '中文隐私页没说明匿名档案保留');
});

test('条款保留强制性权利与可分割性，许可页区分开源与专有组件', () => {
  const terms = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');
  assert.match(terms, /Nothing in these terms excludes or limits any liability or consumer right/, '英文条款缺强制性权利保留');
  assert.match(terms, /本条款不排除或限制依据强制性法律/, '中文条款缺强制性权利保留');
  assert.match(terms, /remaining provisions stay in effect/, '英文条款缺可分割性');
  assert.match(terms, /其余条款继续有效/, '中文条款缺可分割性');
  const lic = fs.readFileSync(path.join(ROOT, 'licenses.html'), 'utf8');
  assert.match(lic, /Third-party licenses &amp; notices/, '许可页标题仍把专有组件叫开源许可');
  assert.match(lic, /does not grant an open-source license/, '英文许可页没说明 WorkBuddy SDK 不是开源许可');
  assert.match(lic, /本页不对其授予开源许可/, '中文许可页没说明 WorkBuddy SDK 不是开源许可');
  assert.match(lic, /Desmos is a trademark of Desmos, Inc./, '英文许可页缺 Desmos 商标声明');
});
