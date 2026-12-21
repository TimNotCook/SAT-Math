# tools —— 一次性脚本不许再堆进来

这个目录一度有 103 个脚本，其中 43 个是「写完跑一次就再没人碰」的真机探针：
每个都自带 server、各认各的参数，谁要全量跑一遍得翻文档逐个拼命令行。
2026-12-21 清掉 6298 行，剩下的每一条都必须有入口。

## 三层门禁

| 层 | 在哪跑 | 成员 |
|---|---|---|
| 静态闸门（秒级，无浏览器） | CI 每次 push / PR | `preflight.mjs`、`verify_webkit.mjs`、`style_guard.mjs`、`site_guard.mjs`、`verify_css_comments.mjs`、`dead_code_guard.mjs`、`ui_invariants.py` |
| 构建与预算 | CI，出 `_site` 之后 | `build_site.py`、`preload_site_nav.py`、`release-manifest.mjs`、`size_budget.mjs`、`budget/measure.mjs`、`budget/check.mjs` |
| 真浏览器门禁 | CI 仅 PR | `ux_smoke.mjs --quick`、`verify_a11y.mjs`、`verify_calc_small.mjs`、`verify_font_scale.mjs`、`verify_exam_resume.mjs`、`verify_exam_storage.mjs`、`verify_offline_fast.mjs`、`verify_duration_nan.mjs`、`verify_dark_contrast.mjs`、`verify_history_summary.mjs`、`layout_gate.mjs`、`verify_one_layer.mjs`、`verify_drill_clock.mjs` |
| 跨引擎 | CI / 手动 | `verify_webkit.mjs`（静态基线）、`verify_webkit_live.mjs`、`verify_smoke_browsers.mjs` |
| 线上巡检 | 定时 / 手动 | `canary.mjs`、`health.mjs` |

## 手动验收线（有入口，不进 CI）

真机里量版面，跑一次几十秒，进 CI 会把流水线拖到十分钟以上，所以留在本地按需跑：

```bash
npm run verify:answer-face     # 模考答题态：灰带与正文同宽、选项字母、圆角
npm run verify:css-comments    # CSS 注释完整性（同时已在 CI 静态层跑）
npm run guard:dead-code        # 死物体检：孤立脚本 / 未用 CSS 变量 / 产物孤儿
npm run smoke                  # 全站六页 × 两档
npm run verify:webkit          # Safari 兼容基线
npm run budget                 # 每页字节预算
```

改 CSS 前后证明「渲染没变」（24 张全页截图逐字节比对，约 3 分钟）：

```bash
node tools/css_shots.mjs shoot /tmp/css-base      # 改之前
# …改 styles.css，重跑 build_site.py + preload_site_nav.py…
node tools/css_shots.mjs shoot /tmp/css-after
node tools/css_shots.mjs diff /tmp/css-base /tmp/css-after   # 全等才退出 0
node tools/css_shots.mjs shoot /tmp/css-probe --probe   # 自检：这组图确实能看出样式变化
```

`!important` 为什么不能批量删、`@layer` 起手要先做什么，见
`COORD/audits/2026-12-21-important-audit.md`（三条删法都被这套截图否决过）。

**别在构建进行中同时跑真机验收**：`_site` 是可变的共享产物，`build_site.py` 会先整个删掉再重建。
并行跑过一次，删到一半、脚本读到残缺的 `_site`，`verify_drill_clock` 连红 5 项 —— 看起来像产品坏了，
其实是脚手架自己打架。现在 `tools/lib/serve.mjs` 会先检查产物完整性，缺文件直接报「先构建」。

一条命令串跑所有真机验收（自动起服务、逐个冷却、汇总谁红在哪一行）：

```bash
node tools/verify_all.mjs                       # 全部
node tools/verify_all.mjs --skip verify_a11y    # 跳过某条
```

## 运维脚本

`enable-otp.mjs`：改 Supabase 远端配置把邮箱验证码通道打开（要 service_role key，
不要把密钥写进仓库）。用法见文件头注释。

## 新增脚本的规矩

1. **必须有入口**：要么进 CI workflow，要么进 `package.json` 的 scripts，要么在本文件写上用途和跑法。`test/tools-hygiene.test.js` 会扫全仓，找不到入口的脚本直接让测试红。
2. **数量只降不升**：`test/tools-hygiene.test.js` 里钉着脚本总数棘轮。要加新脚本，先删一个等量的旧脚本，或者把新脚本并进已有脚本。
3. **不许写死本机路径**：Chrome 一律走 `tools/lib/chrome.mjs`（`test/tools-portability.test.js` 守着）。
4. **一次性验证不要提交**：验完把结论写进 `COORD/audits/` 或对应测试，脚本本身别留。
