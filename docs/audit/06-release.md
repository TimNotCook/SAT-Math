# 发布与质量部 · 深度批斗审计（06-release）

> 审计对象：SAT Math 线上站点（`https://timnotcook.github.io/SAT-Math/`），仓库 `TimNotCook/SAT-Math` 的 `main` 分支。
> 本部门所有权范围：`test/`、`tools/preflight.mjs`、`bump_assets.py`、`build_offline_manifest.py`（该脚本实际位于仓库根目录而非 `tools/`，这一点本身列入问题）、`version.json`、`offline-manifest.json`、`package.json`、`AGENTS.md`、`safe_push.sh`、`.github/workflows/`。其余文件只读参考，发现的问题统一汇入文末「跨部门移交」，不在本部门展开。
> 审计方法：在仓库根目录实际执行全量测试并记录结果与耗时；逐文件统计测试所用浏览器/运行环境；列出 `package.json` 的 scripts 与依赖；核对 `version.json`、`sw.js` 的 `VERSION`、各 HTML 的 `?v=`、`offline-manifest.json` 四处版本表面值；逐个读 `.github/workflows/` 找出 `continue-on-error`、被注释或被 `|| true` 吞掉的步骤；通读 `safe_push.sh` 找出它绕过与未绕过的检查；用 `git log -S` / `git show` 追出历史上被自动提交覆盖的人工修复提交哈希与被覆盖的代码行。
> 边界说明：根域仓库 `TimNotCook/timnotcook.github.io` 不在本地，凡涉及该仓库的结论只能基于本仓库内的引用或 git 历史推断，相关条目均标注「未直接验证」，不编造其文件内容。

## 判词

这套站点的发布链条给人的第一印象是「闸门很多」：有 preflight、有金丝雀探针、有回滚工作流、有版本守卫测试、有十几条自动补丁工作流。但把闸门逐个拆开看，会发现大部分闸门要么没接上水管，要么接了也不拦人，要么拦下来的结果可以被流程自己绕过去。测试这边，139 个测试文件、1029 个用例在本地 Node 环境里 33 秒全绿，但这 139 个文件没有一个跑在真实浏览器里，没有 jsdom、没有 puppeteer/playwright、没有 WebKit/Safari 真机矩阵，离线兜底和视觉回归要么是对源码做正则匹配，要么是一把没接进 CI 的本地截图脚本；上线门禁在 `pages-deploy` 里只挑了 3 个测试文件加 2 条语法检查，全量回归既不参与部署判定，也不阻塞任何自动补丁工作流。门禁这边，`tools/preflight.mjs` 写得很清楚是「推送前最后一道闸」，但它既没装成 git hook，也没进任何工作流，连 `safe_push.sh` 自己都不调用它；三条补丁工作流把全量测试标成 `continue-on-error: true`，测试全红照样提交并推到 `main` 触发 Pages 发布；另有三条工作流连测试步骤都没有，跑完脚本直接推 `main`。版本这边，`version.json`、`sw.js` 缓存桶名、各 HTML 的 `?v=`、离线清单四处令牌靠一个 Python 脚本手工串联，守卫清单又少守了 `history.html`，离线清单本身根本不携带版本号。最能说明问题的是 git 历史：`sw.js` 的旧缓存继承逻辑被自动提交删过两次，账号面板矮屏高度的人工修复被自动提交从 `100dvh - 40px` 覆盖回 `100dvh - 4px`，两次都要靠后续提交再人工恢复——人工修复在当前的并行自动提交机制下是可以被无声抹掉的，而且流程里没有任何一道检查能发现「这次提交覆盖了别人上周刚修的东西」。发布方式上，push 到 `main` 就是全量直推 Pages，没有灰度、没有 canary 分流、没有访客比例切换；回滚要人工手抄 40 位 SHA，金丝雀每两分钟探一次活，失败只发飞书告警，既不阻断线上版本，也不联动回滚；回滚动作本身仍是向 `main` 直推一棵被整树覆盖的文件树，会把回滚点之后他人合入的修复一并抹掉。此外，`package.json` 零依赖、无 lockfile，`vendor/` 里的 OCR、PDF、云 SDK 没有版本台账与升级周期；站点同时挂着 netlify、vercel、Pages 三套发布配置；上线工件把 `docs/`、`test/`、`tools/`、截图和日志整目录上传到 CDN；`AGENTS.md` 登记了好几个磁盘上早已不存在的文件。以下 66 条问题按 P0/P1/P2 分级，每条给出症状、证据、根因、后果、修法与验收口径。

## 问题总表

| 编号 | 级别 | 一句话 |
|---|---|---|
| 001 | P0 | 上线门禁只跑 3 个测试文件加 2 条语法检查，全量 1029 用例不参与发布判定 |
| 002 | P0 | 三条补丁工作流全量测试标 `continue-on-error: true`，测试全红照样推 `main` 发布 |
| 003 | P0 | `preflight.mjs` 没装 hook、没进 CI、推送脚本也不调用，「最后一道闸」空转 |
| 004 | P0 | 自动 bot 工作流直推 `main`，无 PR、无人工审批，远端分支保护规则未直接验证 |
| 005 | P0 | `sw.js` 旧缓存继承逻辑被自动提交两次删除，靠后续提交两次人工恢复 |
| 006 | P0 | 账号面板矮屏高度人工修复被自动提交覆盖回 `-4px`，再次提交才恢复 `-40px` |
| 007 | P0 | 回滚依赖人工输入 40 位 SHA，金丝雀失败不阻断、不联动自动回滚 |
| 008 | P0 | 回滚用 `read-tree` 整树覆盖，会抹掉回滚点之后他人合入的修复，无合并预检 |
| 009 | P0 | 构建阶段不跑 `bump_assets.py`，源码与版本产物不一致也能整目录上线 |
| 010 | P0 | CI 从第三方短链拉补丁/脚本直接 apply 或执行，无哈希锁定、无内容评审 |
| 011 | P1 | 139 个测试文件无一真实浏览器环境，DOM 与页面交互零端到端覆盖 |
| 012 | P1 | 无 WebKit/Safari 真机或模拟器矩阵，主使用场景 iPad Safari 不在测试覆盖内 |
| 013 | P1 | 视觉回归基线入库但没接进 CI，截图器写死 macOS Chrome 路径，Linux runner 跑不起来 |
| 014 | P1 | 离线兜底测试是对 `sw.js` 源码做正则匹配，不是真断网缓存命中的端到端验证 |
| 015 | P1 | 本地 Node 22 全量绿，CI 锁 Node 20，无运行时矩阵双跑，版本差异无验证 |
| 016 | P1 | 部署门禁测试集与本地 `npm test` 不是同一套，「绿」的口径前后不一致 |
| 017 | P1 | `safe_push.sh` 推送前不跑测试、不跑 preflight、不跑 `bump --check`，坏代码能被脚本安全推上去 |
| 018 | P1 | `safe_push.sh` 用 `git add -A` 提交，未跟踪的临时文件会被一并卷进提交 |
| 019 | P1 | 四处版本令牌由脚本手工串联，离线清单自身不携版本号，漂移缺一处独立守卫 |
| 020 | P1 | `versions.mjs` 守卫只守 5 页，`history.html` 被排除在守卫之外，令牌漂移无人拦 |
| 021 | P1 | 哈希名单引用不存在的 `pdf-import.js`，缺失文件被静默跳过，覆盖名单失准 |
| 022 | P1 | `build_offline_manifest.py` 物理位置在仓库根目录，模块导入靠路径巧合，迁移即坏 |
| 023 | P1 | 无灰度/canary 发布机制，push `main` 全量直推 Pages，所有访客同时拿新版本 |
| 024 | P1 | 金丝雀探针失败只发告警，不阻断已发布版本，也不联动回滚 |
| 025 | P1 | 金丝雀安全检查 `SECURITY_STRICT=0`，配置漂移只记 warning 不判红 |
| 026 | P1 | 回滚后的线上版本不再跑金丝雀探针与视觉基线复核，回滚本身不验真 |
| 027 | P1 | 三条工作流零测试步骤，跑完脚本直接 commit 并推 `main` |
| 028 | P1 | 多数 apply 工作流只跑 3–7 个冒烟文件就推 `main`，全量回归不参与其上线判定 |
| 029 | P1 | apply 工作流由 push 事件触发形成嵌套自动提交链，并行触发无版本快照隔离 |
| 030 | P1 | 测试失败日志被强推到独立 `ci-log` 分支（`push -f`），主分支发布照常进行 |
| 031 | P1 | 无 lockfile、无依赖台账，`vendor/` 内 SDK/OCR/PDF 版本无人跟进升级 |
| 032 | P1 | vendor 本地副本与 CDN 兜底版本号无一致性校验，本地副本可能落后于兜底链 |
| 033 | P1 | 外部脚本/样式无 SRI `integrity` 属性，CDN 兜底链被篡改时浏览器不校验 |
| 034 | P1 | netlify、vercel、Pages 三套发布配置并存，实际托管平台与响应头归属不清 |
| 035 | P1 | 上线工件 `path: '.'` 整目录上传，`docs/`、`test/`、`tools/`、截图、日志一并对外暴露 |
| 036 | P1 | 临时产物（OCR 日志、线上截图、触达标记、部署触发串）被跟踪进仓库 |
| 037 | P1 | 两套推送入口并存，`sync-both.sh` 无 rebase、无测试、无 preflight、无 bump 直推 |
| 038 | P1 | `sync-both.sh` 凭据走 osxkeychain 并改写 origin URL，平台耦合、换机即失效 |
| 039 | P1 | 测试沙箱手工伪造 `document`/`window`/`localStorage`，假对象只配了被测路径 |
| 040 | P1 | vm 单文件加载源码，脚本间全局命名冲突与真实 `<script>` 加载顺序差异不暴露 |
| 041 | P2 | 无性能/体积门禁，约 15MB 静态资源无压缩与懒加载阈值检查 |
| 042 | P2 | 金丝雀只看 HTTP 状态、title、冲突标记，控制台 JS 报错与资源 404 不进判定 |
| 043 | P2 | 离线清单入库但 CI 不校验清单新鲜度，忘记重跑则清单与磁盘文件集漂移 |
| 044 | P2 | `release.json` 不入库，缺 git 环境时 SHA 退回事件 SHA，金丝雀比对口径可能错配 |
| 045 | P2 | 十余种 bot 提交身份并存，事故不可追溯到具体会话，缺少提交身份台账 |
| 046 | P2 | 32 个 `chore(version)` 自动提交淹没 `main` 历史，回溯上线内容困难 |
| 047 | P2 | 自删式工作流依赖脚本正确执行，删除失败则残留触发器被重复触发 |
| 048 | P2 | `AGENTS.md` 登记的五个文件磁盘上不存在，文档与代码脱节 |
| 049 | P2 | `AGENTS.md` 口径过期：「3 个 HTML」「无 npm 依赖」等描述与仓库现实不符 |
| 050 | P2 | `docs/e2e` 浏览器实测脚本自述已过期跑不通，仍留仓库易被误当成可用验收手段 |
| 051 | P2 | 测试无标签/分级机制，无法区分阻塞、冒烟、慢测试，CI 挑文件靠手工罗列 |
| 052 | P2 | 测试无统一超时与慢用例基线，单个用例挂住会拖垮整批 |
| 053 | P2 | require 与 import 两种模块风格在测试基建中混用，基建不统一 |
| 054 | P2 | 断言偏源码正则匹配，上游整体重写时正则可能漏判或误判，缺行为级断言 |
| 055 | P2 | 版本号是内容哈希前 12 位，无语义版本与 changelog，线上无法从版本号判断改动范围 |
| 056 | P2 | `version.json` 时间戳无单调递增校验，时钟异常或手工回写会让版本自检误判 |
| 057 | P2 | OCR 引擎缓存桶名固定为 `v1`，引擎文件更新后旧缓存不会被清 |
| 058 | P2 | 离线清单以缩进 JSON 入库，资源增删产生无意义 diff，评审看不到真实变化 |
| 059 | P2 | 无独立发布纪律文档，发布流程只散落在 `AGENTS.md` 的口头清单里 |
| 060 | P2 | 金丝雀基数写死生产域名，无预览分支或本地环境的探针配置 |
| 061 | P2 | 工作流多处 `|| true` 吞掉版本刷新与触发发布的失败，形成告警盲区 |
| 062 | P2 | 回滚工作流持 `contents:write` + `actions:write` 直推 `main` 并触发下游，权限未收敛 |
| 063 | P2 | 部分工作流默认浅克隆 depth 1，3way 补丁与历史查询在浅树下可能失败 |
| 064 | P2 | `.git` 约 133M、1250 个跟踪文件，历史二进制未清理，克隆与 CI 检出耗时无优化 |
| 065 | P2 | 无测试覆盖率统计与门槛，核心模块覆盖与零覆盖模块没有量化报告 |
| 066 | P2 | 审计分册结论与代码同步无校验，报告是否仍对应当前代码缺少回归核对机制 |

## P0

### [P0] 001 上线门禁只跑 3 个测试文件，全量 1029 用例不参与发布判定

**症状**
真正决定「能不能上线」的 `pages-deploy` 工作流，其 `test` 岗位只执行两条 `node --check` 和三个测试文件；本地全量跑通的 139 个测试文件、1029 个用例，绝大多数根本不在上线判定路径上。也就是说，一个能让判分、云同步、进度保存、草稿板、公式渲染在浏览器里炸掉的改动，只要不碰这三个被点名的文件，就能直接进 Pages 工件发布。

**证据**
`.github/workflows/pages-deploy.yml:23-25`：
```
node --check exam.js
node --check drill.js
node --test test/conflict-markers.test.js test/version-sync.test.js test/assets.test.js
```
`.github/workflows/pages-deploy.yml:27` 构建岗位 `needs: test`，但 test 岗位的覆盖面只有上述范围。对照本地全量实测：`node --test test/*.test.js`（`package.json:7`）共 139 个测试文件，运行结果 `# tests 1029 / # pass 1029 / # fail 0 / # duration_ms 33056.36`（Node v22.23.4），与 CI 门禁执行的测试集合完全不是同一套。被排除的包括 `grading.test.js`、`cloud-merge.test.js`、`scratch-pad-quality.test.js`、`jiangyi.test.js` 等大量核心路径用例。

**根因**
工作流是按「当初出过的事故」反推着补的检查：冲突标记、版本令牌、静态资产各配了一个测试文件，后续测试越攒越多，却没有人把上线门禁的测试集合切换回 `npm test` 全量；部署岗位默认沿用早期那条最小冒烟链。

**后果**
CI 上看到的绿是「三个文件绿」，不是「全量绿」。判分容差、错题归并、云端合并、草稿板质量这类回归一旦回潮，上线前不会被拦下；线上事故再靠金丝雀或人工巡检发现，等于把质量闸门放在了发布之后。

**修法**
把 `pages-deploy.yml` 的 test 岗位改为执行 `npm test`（即全量 `node --test test/*.test.js`），与本地口径一致；若全量耗时在 runner 上不可接受，先把测试按标签分成阻塞集与冒烟集，上线门禁至少跑阻塞集，而不是手工罗列三个历史补丁文件。保留现有三条专项测试作为全量之外的额外守卫。

**验收**
`pages-deploy` test 岗位执行的测试文件集合与 `package.json` 的 `test` 脚本一致；故意在本地让一个未被点名的核心用例变红，CI 部署岗位必须被拦下（`needs: test` 失败），不产生 Pages 工件。

### [P0] 002 三条补丁工作流全量测试标 `continue-on-error: true`，测试全红照样推 `main` 发布

**症状**
`apply-owner.yml`、`apply-patch.yml`、`apply-owner-patch.yml` 三条工作流虽然跑了全量 `node --test test/*.test.js`，但测试步骤被显式标记为「出错不中断」；测试全红时流程不停止，仍然提交、推 `main`、触发 Pages 发布。测试在这里只是留了一份日志，不是门禁。

**证据**
`.github/workflows/apply-owner.yml:40-42`：
```
id: test
continue-on-error: true
  node --test test/*.test.js > runner临时目录/t.log 2>&1
```
`.github/workflows/apply-patch.yml` 与 `.github/workflows/apply-owner-patch.yml` 同型：测试步骤同样 `continue-on-error: true`。失败分支只把日志写到 `ci-log` 分支（`apply-owner.yml:53` `git push -f origin ci-log`），而提交主线路径在 `apply-owner.yml:62` `git push origin HEAD:main` 照走；随后工作流再 `gh workflow run pages-deploy.yml --ref main` 触发发布。测试退出码被写进 runner 临时目录的 `rc` 文件仅用于留档，不参与是否推送的判断。

**根因**
补丁工作流的优先级被设定为「先把远端补丁落地」，测试被当成诊断信息而非拦截条件；`continue-on-error: true` 是为了避免补丁落地被测试红挡住，但代价是把「测试红」从硬故障降级成了日志条目。

**后果**
一批已经在本地全量跑红的改动，可以经由这三条通道直达线上；红测越多，日志分支越热闹，`main` 上的坏版本照发不误。这与「坏版本不能直接上线」的发布底线直接冲突。

**修法**
移除这三条工作流测试步骤的 `continue-on-error: true`；测试非零退出即终止岗位，不执行后续提交与推送。若补丁落地确实存在「测试基线本身不干净」的过渡状态，应先把基线修绿再放开通道，而不是在发布路径上永久关闭红灯。日志留档可以保留，但只能作为失败后的附加步骤，不能与放行并行。

**验收**
在这三条工作流里人为制造一个红测（或临时让一条用例失败），对应运行必须在测试岗位失败终止，`main` 不收到来自该工作流的提交，Pages 不被触发；`ci-log` 分支仅在测试失败且主线路径被阻断后作为存档。

### [P0] 003 `preflight.mjs` 没装 hook、没进 CI、推送脚本也不调用，「最后一道闸」空转

**症状**
`tools/preflight.mjs` 的注释把自己定位成「推送前的最后一道闸：不通过就不许推」，检查冲突标记、空 JS 文件、`node --check` 语法。但实际链路里没有任何环节强制执行它：不是 git hook，不在任何工作流里，`safe_push.sh` 也不调用它。这道闸写好了，但门没接电。

**证据**
`tools/preflight.mjs:8` 注释：「npm test 能抓到，但没人跑；所以把它塞进 pre-push：不通过就不许推。」`tools/preflight.mjs:16-17` 用法注释给出两种挂载方式：直接跑，或 `git config core.hooksPath` 装成 `.git/hooks/pre-push`。实测：仓库未配置 `core.hooksPath`，`.git/hooks/` 下只有示例 hook；全仓库 grep 不到任何工作流调用 `node tools/preflight.mjs`；`safe_push.sh` 通读后只在第 123 行调用 `python3 bump_assets.py`，没有 preflight 步骤。`package.json:7` 的 `test` 脚本也不包含 preflight。也就是说 preflight 的三种挂载方式（hook、CI、推送脚本）一个都没落地。

**根因**
preflight 是在两次线上事故（冲突标记进 `exam.js`、`image-import.js` 写成 0 字节）之后补的脚本，脚本写完即视为整改完成；「装到所有推送入口」这一步没有验收，没有人复查它是否真的被每个入口调用。

**后果**
冲突标记残留、空文件、语法错误这三类曾经直接造成整页白屏的故障，在当前链路上只有本地自觉跑脚本这一道可能；两条自动补丁工作流、`sync-both.sh`、直推通道都绕开了它。历史上的事故类型没有被制度化拦截，同类事故可以原样复发。

**修法**
三选一且至少落地两种：在 `package.json` 增加 `pretest`/推送前置脚本调用 preflight；把 preflight 接进 `pages-deploy` test 岗位与所有 `apply-*` 工作流；在 `safe_push.sh` 提交前、bump 之前强制执行 `node tools/preflight.mjs`，非零退出即停止。脚本对 HEAD 快照检查的思路保留，不要改成扫工作树。

**验收**
从任意入口（本地脚本、工作流、自动补丁通道）推送时，preflight 都在提交/构建前执行；人为在 HEAD 里放一个空 JS 或冲突标记，所有推送与部署通道都被拦下，且能在日志里看到 preflight 的具体问题项。

### [P0] 004 自动 bot 工作流直推 `main`，无 PR、无人工审批，远端分支保护规则未直接验证

**症状**
二十余条 `apply-*` 与 `store-fix` 工作流都持 `contents: write` 权限，在 CI 里 `git commit` 后直接 `git push origin HEAD:main`，再手动触发 `pages-deploy`。这些提交不经过 PR、不经过人工评审、也不经过本地那条 `safe_push.sh` 的 rebase 与冲突检查。本仓库本地无法读到远端分支保护配置，以下关于「是否被保护规则拦截」的判断均标注为未直接验证。

**证据**
`.github/workflows/apply-owner.yml:62` `git push origin HEAD:main`；`.github/workflows/apply-patch.yml` 提交段同型；`.github/workflows/store-fix.yml` 末段 `git fetch origin main && git rebase origin/main && git push`；`.github/workflows/apply-design-tokens.yml` 提交段 `git commit ... && git pull --rebase origin main && git push origin HEAD:main`。各工作流权限段均为 `contents: write`、`actions: write`。提交身份为 `satmath-bot`、`sat-art-bot`、`ux-bot` 等机器人账号（git 历史统计：`satmath-bot` 167 条、`sat-art-bot` 85 条、`TimNotCook` 1006 条等十余种身份）。远端 `main` 是否开启 required reviews、required status checks、是否限制 bot 直推，属于根域/远端仓库设置，本地不可见，**未直接验证**；若远端未配置保护规则，则这些 bot 提交可直接进入发布链。

**根因**
多条并行 AI 会话与自动补丁通道为了「不卡在评审上」选择直推模式，仓库早期也没有建立 PR 门禁；工作流权限按「能自动落地」给到最宽，最小权限与保护规则没有配套落地。

**后果**
任何一条工作流里的脚本、补丁、生成结果都能绕过人工视线进入 `main`，并在一两分钟内上线；一旦某个 bot 身份或其拉取的远端内容被污染，污染会直达生产分支。事故发生后也很难从提交身份还原是哪条通道、哪次运行写进去的。

**修法**
远端 `main` 开启分支保护：要求至少一条通过的 status check（即全量测试 + preflight），限制直推、要求 PR 合并；bot 工作流改为向分支推提交再开 PR，由人或门禁合并。本仓库内可先落地的部分：统一工作流提交身份与来源记录，每条工作流在提交信息里带上 run URL；把 `contents: write` 收敛到确实需要写分支的工作流。

**验收**
远端保护规则在仓库设置截图或 API 返回中可见（此项需在远端仓库核对，**未直接验证**）；未通过全量测试与 preflight 的提交无法进入 `main`；机器人身份提交可追溯到具体工作流与运行记录。

### [P0] 005 `sw.js` 旧缓存继承逻辑被自动提交两次删除，靠后续提交两次人工恢复

**症状**
`sw.js` 里「新版本安装时先把上一版完整缓存继承过来」的 `inheritPrevious` 兜底，是为了解决 iPad 弱网下离线包缺页白屏而做的人工修复。git 历史显示这段逻辑被自动提交删掉过两次，又被后续提交两次补回来；也就是说，并行自动提交链可以无声抹掉一个已经上线验证过的弱网兜底，且流程里没有检查能发现「这次提交少了一段关键兜底」。

**证据**
用 `git log -S 'inheritPrevious' -- sw.js` 追到的提交链：
- `3e093ce6bd71147d7d827789e2a6288ce95b4e6b`「fix(offline): 新 SW 安装继承旧离线包，弱网更新不再缺页」：首次加入 `await inheritPrevious(c)` 调用与 `async function inheritPrevious(c)` 定义。
- `5a180e1a2af7a2706a770cf4f6664b6db43b5712`「fix(i18n): …」：diff 中 `-    await inheritPrevious(c);` 与 `-async function inheritPrevious(c) {` 整段被删。
- `24e66f65d3108ca58a6a89ef6bdfe7efc9091e0d`「fix(offline): 自动提交覆盖后恢复旧离线包继承」：重新加回调用与整段函数（`sw.js:99-120` 现状）。
- `4a6ef1cfe91ec50ef33778a41a53f4d1320bd2a8`「fix(exam): …」：再次删掉调用与函数定义。
- `52f0455fa1ebdc5d12d351d20f9959284949ec1d`：第三次加回，即当前树中的版本。
被删内容原文（恢复提交 `24e66f65` 的 diff）：`await inheritPrevious(c);` 以及遍历旧 `satmath-*` 缓存、逐项 `c.put(req, res.clone())` 的函数体。当前 `sw.js:33` 调用、`sw.js:99-120` 定义均在。

**根因**
补丁/页面类工作流在 `main` 上基于旧快照生成整份文件再覆盖提交，没有做三方合并保留他人新增的函数；`inheritPrevious` 这类与页面结构无关的 SW 兜底代码，不在补丁文件的上下文里，整文件覆盖时被当作不存在而抹掉。测试里对 SW 兜底的断言只是源码正则匹配（见 014），删干净也未必立刻报红。

**后果**
弱网更新时新缓存抓不全文件，旧缓存又在 activate 阶段被清，离线包缺页、白屏；而这个退化只在 iPad 弱网更新场景下才暴露，发布时不易察觉。同一个坑已经摔过两次，说明机制没有修，只是每次靠人再补一遍。

**修法**
停止整文件覆盖式提交，所有通道走三方合并；为 `inheritPrevious` 的存在性与调用顺序补一条行为级守卫（install 阶段必须先继承再抓网络），并把这条守卫接进上线门禁；SW 关键兜底列入不可由补丁工作流改写的文件清单，bot 提交触碰 `sw.js` 时需人工确认。

**验收**
在工作流模拟整文件覆盖场景下，`inheritPrevious` 定义与 install 调用不会被抹掉；守卫测试能在定义或调用缺失时判红并阻断发布；git 历史中不再出现「同一兜底功能反复删除—恢复」的提交对。

### [P0] 006 账号面板矮屏高度人工修复被自动提交覆盖回 `-4px`，再次提交才恢复 `-40px`

**症状**
账号设置面板在矮屏上的高度留白是一次明确的人工修复：`max-height` 从 `calc(100dvh - 4px)` 改成 `calc(100dvh - 40px)`，避免弹窗顶到屏幕边缘。这条修复随后被一条自动提交覆盖回 `-4px`，又要靠另一条提交恢复。与 005 同型：人工修好的矮屏适配，可以被后续自动提交无声回退。

**证据**
`git log -S 'calc(100dvh - 40px)' -- cloud-account.js` 与逐提交 diff：
- `b9e22102bb223a3b4079a931c4a21be889321e6d`「polish(dark/short-screen): 错题导入条暗色可读，矮屏设置弹窗不出界」：`-max-height:calc(100dvh - 4px)` → `+max-height:calc(100dvh - 40px)`。
- `0a99018fe6b036b2a12a3eea2da7d4cb677c16fb`「fix(ui): 模考开场…」：又把 `-40px` 改回 `-4px`。
- `52f0455fa1ebdc5d12d351d20f9959284949ec1d`：恢复为 `-40px`。
当前 `cloud-account.js:2123`：`.td-acct-panel{width:min(430px,100%);max-height:88vh;max-height:calc(100dvh - 40px);overflow:auto;…}`。另有 `ff82dc0e`「test: 矮屏账号面板断言对齐实际 100dvh - 40px 留白」，说明当时测试是跟着被覆盖后的实际值对齐，而不是守住修复值。

**根因**
UI 补丁基于旧快照重渲染面板样式块，整段 CSS 覆盖；矮屏留白这种只在窄视口显现的值，冒烟测试又写成读取当前源码再断言，等于把「被回退」当成新基线，守卫随之失效。

**后果**
矮屏设备（小尺寸 iPad、手机横屏）上面板贴边、关闭键可能出屏；修复回退发生在样式层，本地桌面宽屏看不出，回归期内用户在矮屏上踩坑。测试对齐实际值的做法让这种回退在 CI 里表现为绿。

**修法**
面板高度这类适配值由设计基线统一管理，补丁工作流不得整段覆盖面板样式；测试断言固定期望 `-40px` 基线，而不是读源码现状反推；矮屏视口纳入视觉回归矩阵（接 013 的基线脚本），覆盖面板打开态。

**验收**
断言在面板高度回到 `-4px` 时判红；任何通道提交不得在无人工确认下回退该值；矮屏截图基线中面板与屏幕边缘保留 40px 留白。

### [P0] 007 回滚依赖人工输入 40 位 SHA，金丝雀失败不阻断、不联动自动回滚

**症状**
线上出问题后的回滚动作是一条 `workflow_dispatch` 工作流，必须由人手工填入目标提交的完整 40 位 SHA，没有「回到上一个已知绿色版本」的一键路径；两分钟一次的金丝雀探针即使判红，也只发飞书告警，既不会把已发布版本撤下，也不会自动触发回滚。从「线上坏了」到「开始回滚」中间全靠人盯告警、查历史、手抄哈希。

**证据**
`.github/workflows/rollback.yml:5-9` 输入项 `target_sha`，描述「回到哪个提交（完整 40 位 SHA）」，`required: true`；`.github/workflows/rollback.yml:31` `echo "$TARGET" | grep -Eq '^[0-9a-fA-F]{40}$'` 强制 40 位格式。`.github/workflows/canary.yml:5` 定时 `*/2 * * * *`，探针结果通过 `FEISHU_WEBHOOK` 发告警（`canary.yml:33`）；工作流内没有任何调用 `rollback` 或回退 Pages 部署的步骤。`rollback.yml` 顶部 `on: workflow_dispatch:`，没有 `workflow_run`、没有定时、没有探针失败触发。

**根因**
回滚能力是后期补的一条手动工作流，设计假设是「有人看到告警后冷静地选版本」；发布链路没有预置「最近一个全绿提交」指针，也没有把探针失败与部署版本做联动。

**后果**
夜间或无人盯屏时段的坏版本，存活时间等于人工响应时间；手抄 40 位 SHA 本身也有选错提交的风险。考试季用户面对的是不可用版本，团队却没有自动化退路。

**修法**
维护一条「已知良好版本」指针（最近一次金丝雀通过且全量测试绿的提交），回滚工作流支持输入 `last-good` 而不必手抄 SHA；金丝雀连续 N 次判红且确认为新版本引入时，自动触发回滚到 `last-good`（先以工单/审批方式过渡，再放开全自动）；告警里直接附上候选回滚 SHA 与一键触发链接。

**验收**
线上探针判红后，回滚候选版本可在告警或工作流界面直接选取，无需手抄完整哈希；`last-good` 指针在每次绿色部署后更新；从探针失败到回滚预案生成有明确时限与记录。

### [P0] 008 回滚用 `read-tree` 整树覆盖，会抹掉回滚点之后他人合入的修复，无合并预检

**症状**
回滚工作流不是 `git revert` 一组提交，而是 `git read-tree -u --reset "$TARGET"` 把工作树整棵重置到目标提交，再提交成一个新提交。这意味着目标提交之后、当前 HEAD 之前合入的所有他人修复，都会被这棵旧树覆盖抹掉；回滚前没有做「目标树会丢哪些后续提交」的预检与提示。

**证据**
`.github/workflows/rollback.yml:45` `git read-tree -u --reset "$TARGET"`，随后 `python3 bump_assets.py`、`:48 npm test`，再 `git add -A && git commit && git push origin HEAD:main`。校验段（`rollback.yml:31-39`）只确认目标是合法提交、是 HEAD 的祖先、不等于当前 HEAD，没有列出目标与 HEAD 之间被丢弃的提交清单，也没有提示这些提交里可能含他人已合并的修复。整树重置与 revert 的区别：revert 只反向应用指定提交的 diff，后续提交保留；read-tree 把文件系统状态直接换回去。

**根因**
回滚脚本图快，选了「恢复到某个快照」而不是「撤销引入故障的那几个提交」；仓库历史里并行会话多，回滚点之后往往已经叠了别人的改动，整树覆盖的副作用没有被评估。

**后果**
一次回滚可能顺带丢掉几小时内合入的判分修复、离线补丁、账号修复；这些丢失在回滚提交里表现为一批文件旧化，事后需要人工逐个找回。回滚从「退路」变成「二次事故源」。

**修法**
回滚优先改用 `git revert` 故障提交序列；必须用快照恢复时，回滚前先 `git log TARGET..HEAD` 列出将被丢弃的提交并在工作流日志与审批单中展示，要求确认后再执行；回滚提交里单独标注被丢弃的提交清单，便于事后 cherry-pick 找回。

**验收**
回滚运行前输出 `TARGET..HEAD` 的提交列表；当列表中存在非故障相关提交时，工作流要求人工确认；回滚后的树不丢失清单中他人修复的内容，或丢失项被明确登记待补。

### [P0] 009 构建阶段不跑 `bump_assets.py`，源码与版本产物不一致也能整目录上线

**症状**
`pages-deploy` 的构建岗位只生成 `release.json`、配置 Pages、上传工件，不执行版本刷新。版本令牌（HTML 的 `?v=`、`sw.js` 桶名、`version.json`）全部依赖提交前有人在本地或 `safe_push.sh` 里跑过 `bump_assets.py`；CI 构建本身不校验「源码哈希」与「已写入的令牌」是否一致，也不重新生成离线清单。一旦某次提交跳过 bump，旧令牌配新源码就会被原样打包上线。

**证据**
`.github/workflows/pages-deploy.yml` 构建岗位步骤：`node tools/release-manifest.mjs`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`（`:37-39`），无 `bump_assets.py`、无 `build_offline_manifest.py`。版本刷新逻辑在 `bump_assets.py:152-186`：`digest()` 算内容哈希、写 HTML 令牌、`stamp_sw(v)` 改 `sw.js` VERSION、写 `version.json`；`build_offline_manifest.py:70-85` 生成清单。这些都只在本地、`safe_push.sh:123` 或 apply 工作流里跑。上线门禁里唯一的版本守卫是 `version-sync.test.js` 调 `bump_assets.py --check`，只比对「五页令牌同值且对齐当前哈希」，不阻止「源码变了但令牌是上一次的」这种提交直接进工件——`--check` 发现不一致会判红，但该测试只在 001 所述的三个门禁文件里，覆盖与执行口径见 001、020。

**根因**
发布被默认成「提交即产物」：假设每个提交在落地前已经人工跑过 bump；CI 构建没有承担「产物必须与源码哈希对齐」的责任，版本一致性靠人的肌肉记忆维持。

**后果**
浏览器与 SW 拿到旧令牌、旧缓存，新题库/新脚本被缓存挡住，出现「代码已经改了但用户看到旧版本」的经典缓存事故；离线清单与磁盘文件集不一致时，离线端缺文件。这类事故在发布期不可见，用户端表现为功能不生效。

**修法**
构建岗位在上传工件前强制执行 `python3 bump_assets.py`（非 `--check`）并重生成离线清单，把版本产物纳入 CI 构建产出；或在门禁中强制 `--check` 一致且该检查参与部署阻断。上线工件以构建时刷新的令牌为准，不依赖提交人本地是否跑过脚本。

**验收**
故意提交一份改了 JS 但令牌未刷新的代码，CI 必须在构建/门禁阶段判红或自动重算后再打包；上线工件中的 `?v=`、SW 桶名、`version.json` 与当前源码哈希一致；清单文件集与磁盘一致。

### [P0] 010 CI 从第三方短链拉补丁/脚本直接 apply 或执行，无哈希锁定、无内容评审

**症状**
多条 apply 工作流不从仓库内读补丁，而是 `curl` 一个 `aka.doubaocdn.com` 短链，把返回内容存成 patch 后 `git apply`，或存成 Python 脚本直接 `python3` 执行。远端短链内容没有哈希锁定、没有评审记录、没有入库留档；短链指向的内容一旦被替换，CI 就会把新内容写进 `main` 并发布。

**证据**
`.github/workflows/apply-patch.yml:19` `curl -fsSL --retry 3 "$PATCH_URL" -o 临时目录/owner.patch`，`PATCH_URL: https://aka.doubaocdn.com/s/ImEf6qP8sC`；同型短链见 `apply-allkeys.yml:19`（`/s/3xWTe1iLsA`）、`apply-bootgrace.yml:19`、`apply-chipmobile.yml:17`、`apply-cnmock.yml:19`、`apply-designfix.yml:17`、`apply-jycols.yml:17`、`apply-nav2rows.yml:17`、`apply-offchip.yml:17`、`apply-settingsfast.yml:19`、`apply-settingsfast2.yml:19`、`apply-uifast.yml:19`；`.github/workflows/store-fix.yml:15` `curl -fsSL 'https://aka.doubaocdn.com/s/cCn1Sdsw60' -o 临时目录/store_fix.py` 后 `python3 临时目录/store_fix.py`。工作流只 `wc -c` 与 `sha256sum | cut -c1-16` 打印前 16 位（`apply-patch.yml:21-22`），没有把期望值写进工作流做比对，哈希只用于日志展示。补丁应用后直接 `git add -A` 提交推 `main`。

**根因**
早期为把本地生成的大块补丁搬进 CI 走了短链中转，图省事；短链内容可替换这一供应链风险没有被评估，补丁正文也没有入库作为评审与回溯依据。

**后果**
短链对应账号、域名或 CDN 一旦失控，任意内容都能通过这些工作流进入生产分支；工作流持 `contents: write`，写入即发布。审计时无法从仓库回溯某次补丁的确切内容，供应链不可追溯。

**修法**
所有补丁与脚本入库（`patches/` 或 `tools/`），工作流只从仓库读文件；确需远端拉取时，在工作流里锁定 sha256 期望值并比对，不匹配即失败终止；删除短链中转通道；历史短链引用在工作流清理时逐条下线。

**验收**
工作流中不再出现未锁定哈希的远端可执行内容；入库补丁可在评审中查看 diff；人为篡改远端返回内容时，哈希比对失败，工作流不提交、不推送。

## P1

### [P1] 011 139 个测试文件无一真实浏览器环境，DOM 与页面交互零端到端覆盖

**症状**
整套测试基建跑在 Node 进程里：没有 jsdom 提供 DOM 实现，没有 puppeteer/playwright 驱动真实浏览器，没有任何一条用例真正加载 HTML、执行页面脚本、点击按钮或读取渲染后的 DOM。判分、组卷、UI 状态这些逻辑大多是把源码读进 `node:vm` 或手工沙箱里断言，浏览器里才会出现的布局、事件冒泡、脚本加载顺序、全局冲突，测试一概接触不到。

**证据**
`test/` 目录共 139 个 `*.test.js`；grep `puppeteer|playwright|chromium|launch` 在测试源码中只命中 `test/tools-portability.test.js:7,62` 两处对「Linux chromium 候选」字符串的断言，不是真启动浏览器；grep `jsdom|JSDOM` 命中 0。运行环境统计：`require('node:test')` 124 文件、`from 'node:test'` 15 文件；`require('node:vm')` 22 文件；`require('node:fs')` 62 文件；55 个文件引用 `document`/`window`/`localStorage`，但都是手工伪造的沙箱对象（见 039）。本地全量 `node --test test/*.test.js`：1029 用例全过，耗时 33.06 秒，全程无浏览器进程。仓库里唯一的真实浏览器脚本在 `docs/e2e/`，且 README 自述已过期跑不通（见 050），未接 CI。

**根因**
项目长期走「零 npm 依赖」路线，浏览器自动化需要 Chrome 与驱动，基建上没有引入；早期回归以判分为先，用 vm 加载核心脚本即可覆盖，后续页面功能越堆越多，测试形态没有跟着升级到浏览器层。

**后果**
页面脚本报 `undefined is not a function`、某个 `<script>` 加载顺序错位、事件监听器挂错元素、CSS 选择器与实际 DOM 对不上这类问题，Node 测试全部测不出来；上线后只能靠线上金丝雀看 HTTP 状态，控制台报错进不了判定（见 042）。测试「全绿」给的是虚假的安全感。

**修法**
引入一条浏览器级冒烟链：哪怕只覆盖 drill 落地、出题、提交判分、错题本打开四步，用 headless Chrome 通过 CDP 或轻量自动化驱动，接进上线门禁；先不追求全交互覆盖，把「页面脚本能在真实浏览器里跑完首屏不炸」作为硬门槛。现有 Node 单测保留为逻辑层回归。

**验收**
CI 中存在一条真实浏览器执行的冒烟用例，能加载本地静态服务页面、读取真实 DOM 并断言关键元素；人为删掉某个 `<script>` 引用，浏览器用例报红而不仅是 Node 单测变化；冒烟失败阻断部署。

### [P1] 012 无 WebKit/Safari 真机或模拟器矩阵，主使用场景 iPad Safari 不在测试覆盖内

**症状**
站点主要使用场景是 iPad Safari 触屏（AGENTS.md 与界面审计均以此为前提），但测试矩阵里没有任何 WebKit/Safari 运行时：没有 WebKitGTK、没有 Safari 模拟器、没有真机设备农场。测试里出现的 Safari/WebKit 字样要么是事故背景注释，要么是 `-webkit-` CSS 前缀字符串，不是在 WebKit 引擎上执行断言。

**证据**
grep `-rilE 'webkit|safari' test/ .github/` 命中：`test/boot-shield.test.js:1-3,35,79`（事故背景注释与「老 Safari 语法」断言）、`test/scratch-mouse.test.js:3,24`（WebKit 手掌遮挡路径的源码分支断言）、`test/visual-mobile-polish.test.js:112` 与 `test/mobile-target.test.js:28`（`-webkit-line-clamp` 字符串匹配）、`apply-owner-patch.yml:18`（curl UA 字符串）。没有任何工作流或脚本启动 WebKit/Safari；CI 镜像为 `ubuntu-latest`，无设备矩阵。本地实测全量用例均在 Node v22 下执行。

**根因**
浏览器矩阵需要 macOS runner 或外部设备服务，成本高于 Node 单测；项目早期假设「语法与逻辑在各引擎一致」，把引擎差异留到人工巡检。

**后果**
WebKit 独有的 API 差异（`dvh` 支持、PointerEvent/TouchEvent 行为、Storage 配额、SW 安装行为、`Intl` 表现）在测试中不可见；Boot 兜底、草稿板手势、离线安装这几条恰恰是最吃引擎差异的路径，出事只能等 iPad 用户反馈。

**修法**
至少把「页面首屏在 WebKit 内核可跑」纳入浏览器冒烟链（可用 Linux WebKitGTK headless 或云设备服务跑基础路径）；对已知 WebKit 敏感路径（手势、离线、存储）补源码分支守卫，并在发布检查清单里增加一次 iPad Safari 人工核对。

**验收**
存在一条在非 Chromium 引擎执行的冒烟用例或明确的人工 Safari 核对记录；WebKit 专属 API 调用点有兼容性分支说明；新增手势/离线改动在发布前过 Safari 核对。

### [P1] 013 视觉回归基线入库但没接进 CI，截图器写死 macOS Chrome 路径，Linux runner 跑不起来

**症状**
`test/visual/` 下有一套逐像素视觉回归方案：10 张明暗双主题基线截图、CDP 截图器、PIL 比对脚本，README 写明这是 CSS 冻结红线要求的「尺子」。但这套尺子没有接进任何 CI 工作流，截图器又把 Chrome 路径写死成 macOS 应用路径，Linux runner 上直接启动失败；基线只能在开发者本机手动跑，等于一把锁在抽屉里的尺子。

**证据**
`test/visual/baseline/` 提交了 10 张 PNG（`light/drill-landing`、`dark/drill-landing`、`light/drill-question` 等）与 `manifest.json`。`test/visual/capture.mjs:39` `const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';`，`:51` `spawn(CHROME, ['--headless=new', …])`。grep `.github/workflows/` 无任何调用 `capture.mjs` 或 `compare.py` 的步骤；唯一提到 visual 的 `apply-visual-batch.yml` 是打补丁并自删工作流，不跑比对。`test/visual/compare.py` 逐像素比对阈值 `delta > 16`、显著变化 `> 0.1%`（README 口径），但该判定从未在发布链路上执行。

**根因**
视觉基线是在 CSS 冻结决策后补建的，建完基线截图就停了；CI 环境没有装 Chrome，截图器路径也没做多平台探测，接进 CI 这一步没有完成。

**后果**
样式改动是否破坏明暗主题、布局、截断，发布前没有机器比对；AGENTS.md 红线里「先建视觉回归基线」的前提条件在制度上存在，在执行上缺席。CSS 层叠债务（约千处 `!important`）因此继续只能靠人眼判断。

**修法**
让 `capture.mjs` 支持多平台 Chrome/Chromium 路径探测（环境变量优先，回退系统候选）；在 CI 里装 headless Chromium，把基线比对接成一条发布前可选、样式改动时必跑的岗位；基线更新流程文档化（谁批准换基线、怎么留 diff 记录）。

**验收**
Linux CI runner 能成功截图并跑出比对报告；样式相关 PR 触发视觉比对，超阈值即失败；基线变更有记录与审批，不被 bot 工作流静默刷新。

### [P1] 014 离线兜底测试是对 `sw.js` 源码做正则匹配，不是真断网缓存命中的端到端验证

**症状**
名义上的 SW/离线测试，实际做法是把 `sw.js` 源码读成字符串，用正则断言「函数还在」「回退分支字符串还在」。它验证的是源码文本里有没有那段代码，不是 Service Worker 真的安装、缓存、断网回退的行为；SW 注册失败、缓存键写错、清单 404、弱网抓取失败这些运行时问题，正则一行都测不到。

**证据**
`test/sw-offline-notice.test.js:8` `const SRC = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');`，断言形如 `assert.match(SRC, /function offlineNotice\(\)/)`、`assert.match(SRC, /page === 'index\.html' \? 'drill\.html' : page/)`。`test/sw-warm-guard.test.js` 同型源码匹配。没有用例启动本地静态服务、注册真实 SW、断网后发起导航请求并断言命中缓存；仓库内也没有 `msw`/缓存模拟器之类的运行时替身。对照 `sw.js` 实际行为面：install 继承缓存（`:33`）、清单逐项抓取（`:39-53`）、networkFirst 回退（`:335-359`）、版本自检（`:361-382`），这些路径在测试里都没有执行。

**根因**
SW 行为测试需要浏览器环境控制网络与缓存，基建不具备；早期用「源码守卫」防止上游重写把兜底删掉，属于退而求其次的写法，但它被当成了离线回归测试计入覆盖。

**后果**
SW 逻辑改坏（缓存键不一致、清单路径错、超时配置失效）时，源码正则仍然可能全绿；离线包缺页、断网白屏这类事故要到真实设备弱网下才暴露。离线是本项目核心价值之一，测试深度与风险不匹配。

**修法**
在浏览器冒烟链里加一条离线用例：联网首装 → 断言缓存条目数 → 切换离线 → 打开各核心页面断言回退正确；Node 侧保留源码守卫作为防删除补充，但不再冒充行为测试。清单与磁盘一致性用静态比对测试补齐（见 043）。

**验收**
存在一条真实注册 SW、可控断网的离线用例，覆盖导航回退与清单缺失两条分支；人为把 `cacheOne` 的缓存键改错，该用例报红；源码守卫与行为测试在报告中分别标注。

### [P1] 015 本地 Node 22 全量绿，CI 锁 Node 20，无运行时矩阵双跑，版本差异无验证

**症状**
本地实测全量测试跑在 Node v22.23.4 上全绿；CI 工作流统一 `node-version: '20'`。两条运行时之间没有矩阵双跑，Node 20 与 22 在 `node:vm`、`fetch`、`AbortController`、模块解析上的行为差异，没有在 CI 上被验证过；本地绿不代表 CI 绿，CI 绿也不代表更新版本 Node 仍绿。

**证据**
本地 `node --version` 输出 `v22.23.4`；全量结果 `duration_ms 33056.36`、`pass 1029`。`.github/workflows/pages-deploy.yml:19-21` `actions/setup-node@v4` `node-version: '20'`；`canary.yml`、`daily-health.yml`、各 apply 工作流同型 Node 20。`package.json:2` 未声明 `engines` 字段，无 Node 版本范围约定；工作流无 `matrix` 配置。测试中使用了 `fetch`（金丝雀/云端替身相关用例）与 `AbortController`，这些在不同 Node 版本上的兼容性没有双跑记录。

**根因**
CI 模板沿用 Node 20 长期支持版，本地环境随机器升级；没人把运行时版本纳入发布基线，也没做版本矩阵。

**后果**
某次改动在 Node 22 本地通过、在 Node 20 下语法或行为报错，要到 CI 才暴露；反过来，CI 绿但新版 Node 弃用了某 API，后续升级时集中爆雷。运行时口径不统一，排查问题时还要先对齐版本。

**修法**
在 `package.json` 声明 `engines.node` 范围；CI 关键岗位跑 Node 20 与当前 LTS 双版本矩阵，任一失败即不通过；本地与 CI 版本口径写入发布清单。

**验收**
CI 出现至少两个 Node 版本的测试结果；`engines` 字段与实际 CI 版本一致；版本差异导致的用例失败能在矩阵中分别定位。

### [P1] 016 部署门禁测试集与本地 `npm test` 不是同一套，「绿」的口径前后不一致

**症状**
开发者本地跑 `npm test` 是 139 文件全量；部署门禁跑的是另一个三文件子集；apply 工作流又各自挑几个冒烟文件。同一次提交在不同入口得到不同的「测试绿」，没有人定义哪套绿才算数，也没有脚本保证门禁集合是全量的子集且关键路径不缺席。

**证据**
`package.json:7` `"test": "node --test test/*.test.js"`。`.github/workflows/pages-deploy.yml:25` 只跑 `conflict-markers`、`version-sync`、`assets` 三个文件；`.github/workflows/apply-allkeys.yml` 跑 `big-store`、`storage-guard`、`exam-boot-guard`；`apply-designfix.yml` 跑 7 个文件；`apply-owner.yml:42` 跑全量但 `continue-on-error`。没有任何地方维护「门禁必须包含哪些核心用例」的清单，挑文件靠各工作流手抄。

**根因**
不同通道按当时遇到的事故补各自的冒烟用例，缺少统一的测试分层策略（阻塞集/冒烟集/全量集），门禁集合逐步分叉。

**后果**
本地全量绿、门禁子集绿、线上炸掉三者可以同时成立；事故复盘时说不清「发布前到底跑了哪些测试」。测试投入的覆盖面无法横向比较。

**修法**
定义测试分层：阻塞集（判分、组卷、进度、离线、版本守卫）接所有部署通道；冒烟集供 bot 工作流快速自检；全量集在合并前与夜间例行任务跑。分层清单入库，工作流引用同一清单而不是手抄文件名。

**验收**
所有推送/部署通道执行的测试集合都能追溯到同一份分层清单；阻塞集任一用例变红，通道即阻断；门禁集合与全量集的覆盖差异有报告可查。

### [P1] 017 `safe_push.sh` 推送前不跑测试、不跑 preflight、不跑 `bump --check`，坏代码能被脚本安全推上去

**症状**
`safe_push.sh` 被文档推荐为多助手协作的统一推送入口，流程是提交 → rebase → 重算版本号 → 推送。但整条链路里没有测试步骤、没有 preflight、没有版本一致性 `--check`；它只保证「不覆盖同事的代码」，不保证「代码本身是好的」。一个语法坏、测试红的提交，可以被这个脚本按安全流程原样推上去。

**证据**
通读 `safe_push.sh`：`safe_push.sh:79-81` 工作区有改动即 `git add -A && git commit`；`safe_push.sh:93-104` `pull --rebase` 与冲突自动处理；`safe_push.sh:123` `python3 bump_assets.py`（写版本号，不是 `--check`）；`safe_push.sh:126-129` `commit --amend`；`safe_push.sh:131-142` push 重试与 ls-remote 核对。全脚本无 `npm test`/`node --test`、无 `node tools/preflight.mjs`、无 `bump_assets.py --check`。脚本能自动解决的只有 HTML `?v=` 哈希冲突（`safe_push.sh:26-57`），代码/结构冲突才停下等人。

**根因**
脚本设计目标是「并行协作不互相覆盖」，质量闸门被默认为开发者本地已经跑过；两个目标混在同一个入口，质量侧没有补步骤。

**后果**
依赖脚本推送的会话跳过测试与语法检查，冲突标记、空文件、语法错误、测试红都能进入 `main`；脚本越「安全」，越容易让人误以为质量也被兜住了。

**修法**
在 `safe_push.sh` 提交前顺序执行：preflight → 全量（或阻塞集）测试 → `bump_assets.py --check`；任一步非零退出即停止，不进入 rebase 与推送。测试耗时可接受后再纳入；若担心慢，至少先接 preflight 与版本检查。

**验收**
脚本在测试红或 preflight 失败时停止并保留工作区状态；推送日志中可见测试与 preflight 执行结果；故意放入语法错误文件，脚本不产生推送。

### [P1] 018 `safe_push.sh` 用 `git add -A` 提交，未跟踪的临时文件会被一并卷进提交

**症状**
脚本两个提交节点都用 `git add -A`，把工作区所有改动与未跟踪文件一并纳入提交。`.gitignore` 虽然挡了一部分探针页与临时目录，但本地调试残留的截图、日志、缓存、临时 HTML 只要不在忽略名单里，就会被安全脚本卷进仓库并推到远端。

**证据**
`safe_push.sh:80` `git add -A`（首次提交）；`:127` `git add -A`（amend 前）。`.gitignore` 忽略 `_author_verify.html`、`.audit/`、`_probe*.html`、`_dark*.html`、`*.probe.html`、`*.shot.html`、`.verify-*`、`.verify-out/`、`release.json` 等，但仓库历史里仍有被跟踪的临时产物（见 036：`ci-ocr.log`、`shots-live/*.png`、`docs/ci-touch.txt`），说明忽略名单追不上实际残留类型。脚本没有「只列出将提交的文件请确认」的步骤，也没有按文件名白名单暂存。

**根因**
`add -A` 是为并行会话省事：不想让开发者逐个 `add`；代价是放弃了提交范围控制。忽略名单靠事后补，新的残留形态出现时先入库再清理。

**后果**
仓库体积被调试产物撑大，无关文件进历史；临时探针页可能把本地调试状态、截图路径甚至敏感信息带上线；提交 diff 噪声变大，评审与回溯困难。

**修法**
推送脚本改为 `git add -u` 配合明确的源码/数据/文档路径白名单，未跟踪文件先列清单提示确认；扩充 `.gitignore` 覆盖截图、日志、临时 profile；历史中已跟踪的临时产物清出索引（见 036、064）。

**验收**
工作区放置一个未忽略的临时文件，脚本提交时不会自动带入；`git status` 显示的待提交范围与白名单一致；新增残留类型有对应的忽略规则或拦截提示。

### [P1] 019 四处版本令牌由脚本手工串联，离线清单自身不携版本号，漂移缺一处独立守卫

**症状**
站点版本身份散在四个表面：`version.json` 的 `v`、`sw.js` 的 `VERSION` 缓存桶名、各 HTML 的 `?v=` 令牌、`offline-manifest.json` 清单。前三处由 `bump_assets.py` 一并重写，第四处只是文件路径列表，自身不含任何版本字段；清单变了但令牌没跟上，或令牌与清单不一致，没有独立守卫交叉核对四处是否同源。

**证据**
当前实测值：`version.json:1` `{"v":"2a39047f27a1","t":1796277809}`；`sw.js:10` `var VERSION = 'satmath-2a39047f27a1';`；六个 HTML 的 `?v=2a39047f27a1`（`index.html` 5 处、`drill.html` 36 处、`exam.html` 33 处、`wrong.html` 31 处、`jiangyi.html` 23 处、`history.html` 19 处）；`offline-manifest.json` 为 78 项路径数组，无 version 字段。串联逻辑在 `bump_assets.py:111-128`（digest 哈希）、`:131-141`（`stamp_sw`）、`:177-178`（写 `version.json`）。现有守卫 `version-sync.test.js` 只校验五页令牌同值且对齐哈希，`sw.js` 桶名校验在 `assets.test.js` 调用的 `verify_assets.mjs` 内；清单与令牌的绑定关系没有断言。

**根因**
版本体系是随缓存问题逐个补上的：先有 HTML 令牌，后有 SW 桶名，再有版本哨兵与离线清单；四个表面各自演化，没有一个「版本身份单一来源」把它们绑死。

**后果**
任一处被手工改坏或被整文件覆盖，其余三处仍可能显示绿；离线清单对应旧版本资源时，离线端出现「页面能开、资源是旧的」的错配。版本漂移的排查要人工对着四处值逐一比对。

**修法**
把离线清单也纳入哈希输入并在清单元信息里写入令牌（或在守卫中断言清单哈希与 `version.json` 一致）；增加一条交叉守卫：`version.json.v`、`sw.js` 桶名后缀、HTML 令牌、清单指纹四者必须同源，不一致即判红；守卫接上线门禁。

**验收**
人为修改四处中的任意一处而不动其余，交叉守卫判红；清单增删文件后令牌随之更新；发布产物中四处版本值可一一对应。

### [P1] 020 `versions.mjs` 守卫只守 5 页，`history.html` 被排除在守卫之外，令牌漂移无人拦

**症状**
版本守卫的页面清单是 5 页，而 `bump_assets.py` 实际刷新 6 个 HTML，`history.html` 不在守卫名单里。历史页的 `?v=` 令牌如果漂移、缺令牌或同页多值，守卫测试不会报红，版本漂移在这一页上处于无人看管状态。

**证据**
`tools/versions.mjs:9` `export const PAGES = ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html'];`；`test/version-sync.test.js` 第一条用例 `assert.deepStrictEqual(PAGES, ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html'])`，把 5 页写死成期望。对照 `bump_assets.py:53` `HTML = ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html', 'history.html']`；当前 `history.html` 有 19 处 `?v=2a39047f27a1`。守卫 `summarize()` 只遍历 `PAGES`（`versions.mjs` 后续逻辑），`history.html` 不进入错误收集。

**根因**
守卫先于历史页纳入版本刷新建成，页面清单扩展时没有同步更新守卫与那条写死 5 页的断言；断言还反过来把旧名单钉死。

**后果**
历史页令牌与其他页不一致时，浏览器可能缓存旧的历史页脚本/样式；守卫全绿给不出预警。新增页面时同样容易出现「刷新名单加了、守卫名单没加」的裂口。

**修法**
守卫页面清单与 `bump_assets.py` 的 `HTML` 清单同源生成（从一处读取），删除写死 5 页的断言；把 `history.html` 纳入同值/多值/缺令牌检查。

**验收**
守卫覆盖全部 6 个刷新页面；历史页令牌被改错时守卫判红；后续新增页面只需在一处登记，守卫自动跟随。

### [P1] 021 哈希名单引用不存在的 `pdf-import.js`，缺失文件被静默跳过，覆盖名单失准

**症状**
`bump_assets.py` 的哈希输入名单与刷新名单里列了 `pdf-import.js`，但仓库磁盘上不存在这个文件。脚本对缺失文件只是 `os.path.exists` 跳过，不报错；名单与实际参与哈希的文件集不一致，名义上覆盖了 PDF 导入脚本，实际没有。

**证据**
`bump_assets.py:23` HASH_FILES 含 `'pdf-import.js'`，`:47` BUMP 含 `'pdf-import.js'`；磁盘实测 `pdf-import.js` 不存在（`image-import.js` 承担 PDF 导入）。`bump_assets.py:117-121` digest 循环内 `if os.path.exists(p): h.update(...)`，缺失即跳过；BUMP 替换循环 `:166-170` 对不存在的 src 自然匹配不到。名单另列 `data/choice_crops.js`，该文件存在。缺失引用既不在测试中断言，也不产生警告。

**根因**
早期文件拆分/改名后名单没跟着清理；脚本对「名单项缺失」采取宽容策略，没有把名单与磁盘对账作为检查项。

**后果**
如果将来有人按名单以为 PDF 导入脚本已纳入哈希与版本刷新，改了它却不换令牌，缓存旧代码；名单失准也让哈希输入集不可枚举，审计与排查时无法确认「哪些文件改动会触发换版本」。

**修法**
脚本启动时对账名单：名单项在磁盘不存在即警告或失败；把实际文件集与名单的一致校验加进静态测试；确认 PDF 导入职责归属后，从名单移除或补回正确文件名。

**验收**
名单与磁盘文件集一致，多余项触发告警；缺失名单项不再被静默跳过；改 `image-import.js` 能正确触发令牌变化。

### [P1] 022 `build_offline_manifest.py` 物理位置在仓库根目录，模块导入靠路径巧合，迁移即坏

**症状**
生成离线清单的 `build_offline_manifest.py` 放在仓库根目录，而不是 `tools/`；`bump_assets.py` 用 `from build_offline_manifest import build` 直接按模块名导入。这能跑通依赖两个巧合：运行目录在仓库根、Python 把脚本所在目录加进 `sys.path`。把脚本挪进 `tools/`、或从别的目录调用，导入立刻失败。

**证据**
`build_offline_manifest.py:16` `ROOT = os.path.dirname(os.path.abspath(__file__))`；文件实测位于仓库根目录（`tools/` 下不存在同名文件）。`bump_assets.py:12` `from build_offline_manifest import build_offline_manifest`。`build_offline_manifest.py:88-90` 命令行入口用 `sys.argv[1]` 传 root。任务所有权清单本身也注明「此脚本实际位于仓库根目录，不在 tools/ 下，这一点本身也是一条问题」。

**根因**
脚本早期在根目录临时写的，后来工具脚本陆续归入 `tools/`，它没有跟着搬；导入方式选了最省事的同目录模块名，没有用包相对导入或路径注入。

**后果**
目录整理或跨目录调用时构建链断裂；新人按 `tools/` 找清单脚本找不到；根目录堆积构建脚本，与源码/数据文件混在一起。

**修法**
把脚本移入 `tools/`，`bump_assets.py` 改用显式路径加载（`importlib` 按文件路径）或建立 `tools` 包；`ROOT` 解析基于脚本位置而非 cwd；更新文档中的脚本位置说明。

**验收**
从任意工作目录调用 bump 都能正确生成清单；脚本位于 `tools/` 且导入不依赖 cwd；文档路径与实际位置一致。

### [P1] 023 无灰度/canary 发布机制，push `main` 全量直推 Pages，所有访客同时拿新版本

**症状**
发布模型是「推 `main` → Pages 构建 → 全站生效」：没有预览环境分流、没有按访客比例灰度、没有新旧版本并存期。一次提交的改动对所有访问者同时上线，坏版本没有缓冲带；所谓 `canary` 只是上线后的定时探针，不是发布阶段的灰度通道。

**证据**
`.github/workflows/pages-deploy.yml:2-6` 触发条件 `push: branches: [main]` 与手动 `workflow_dispatch`；`:37-39` 整目录上传 Pages 工件；无分支预览、无部署环境分层。`canary.yml` 在部署完成后每 2 分钟探活（`:5` cron），属于事后观测，不参与发布放量。仓库未见 staging/preview 站点配置，netlify/vercel 配置也未定义部署别名分支（见 034）。

**根因**
纯静态 Pages 站点早期按「单一生产环境」搭建，发布流程没有预留灰度概念；访客规模与考试季压力下，放量策略没有升级。

**后果**
坏提交直接面向全部用户，没有「先让 5% 访客走新版本」的退路；发现问题时只能靠回滚整站（见 007、008），回滚窗口期用户仍在踩坏版本。

**修法**
至少建立一条预览部署通道（分支/PR 构建独立 URL），重大改动先在预览环境走浏览器冒烟与人工核对；生产发布保留可快速撤回的指针版本；评估静态资源带令牌、HTML 兜底的双版本并存可行性。

**验收**
PR/分支能产出可访问的预览 URL；生产发布前有预览核对记录；重大改动不直接由 `main` 推全量。

### [P1] 024 金丝雀探针失败只发告警，不阻断已发布版本，也不联动回滚

**症状**
`canary.yml` 每 2 分钟对线上六页与发布清单做探活，失败结果走飞书 Webhook；但工作流本身不回退部署、不修改 Pages 版本、不调用回滚工作流。探针是「报警器」，不是「刹车」；线上版本在告警发出后继续服务，直到人工介入。

**证据**
`.github/workflows/canary.yml:33` `FEISHU_WEBHOOK: ${{ secrets.FEISHU_WEBHOOK }}`；`tools/canary.mjs` 失败退出码 1（注释「失败退出码 1，供 Actions / 外部探针直接判红」），但工作流内无后续处置步骤；`rollback.yml` 仅 `workflow_dispatch` 手动触发，canary 没有 `workflow_run`/事件联动。探针比对 `release.json` 与预期 SHA（`canary.mjs` `checkRelease`），不一致只记录在告警里。

**根因**
金丝雀先做了「知道线上是哪一版、页面是否可开」，处置动作（阻断/回滚）涉及权限与误报风险，没有继续建设；告警渠道先于自动化刹车落地。

**后果**
探针判红到人工响应之间存在空窗；夜间与考试时段坏版本持续暴露；退出码 1 在独立定时工作流里除了标记红运行，不产生任何生产侧动作。

**修法**
定义连续判红阈值（如连续 3 次探针失败）后自动触发回滚到 `last-good` 或通知值班；告警带出版本 SHA、失败项与候选回滚操作；探针运行状态与部署版本在面板上同屏可见。

**验收**
连续探针失败能自动拉起回滚流程或升级告警；告警内容包含版本与处置建议；canary 失败不再只停留在飞书消息。

### [P1] 025 金丝雀安全检查 `SECURITY_STRICT=0`，配置漂移只记 warning 不判红

**症状**
金丝雀里有一条 Supabase/安全配置检查，但严格开关被硬编码为 `'0'`：安全配置漂移只进 warnings，不影响探针退出码。也就是说，线上后端配置被改松、关键安全项漂移，探针整体仍然绿，告警里可能只是一条不显眼的提示。

**证据**
`.github/workflows/canary.yml:34` `SECURITY_STRICT: '0'`，注释「Supabase 控制台修好 mailer_autoconfirm / 手机号注册后改成 1，变成硬门禁」。`tools/canary.mjs:17` `STRICT_SECURITY = String(process.env.SECURITY_STRICT || '') === '1'`；`warn()` 收集的安全项不进 `checks` 的失败判定。注释说明这是临时放宽，但仓库内没有跟进把开关翻回 1 的任务记录或到期提醒。

**根因**
后端某项配置当时不满足严格口径，先放宽探针让链路跑通；临时开关留在默认值，后续后端修好后没有人回来翻开关。

**后果**
安全配置漂移长期不可见；探针「绿」不包含安全姿态检查；放宽条件何时解除没有制度跟踪，临时方案固化成常态。

**修法**
核对后端 mailer_autoconfirm 与注册配置现状，满足后把 `SECURITY_STRICT` 翻 1；不能翻的项在台账里写明原因与到期日；warning 级安全项在告警摘要里单独列出，不被其他绿项淹没。

**验收**
安全检查纳入探针失败判定；遗留放宽项有台账与复核日期；配置漂移时探针退出码非零。

### [P1] 026 回滚后的线上版本不再跑金丝雀探针与视觉基线复核，回滚本身不验真

**症状**
回滚工作流在本地树里跑一次 `npm test` 就提交推送、触发 Pages 发布；回滚上线之后，没有立刻跑一轮金丝雀探活确认回滚版本真的可用，也没有跑视觉基线比对。回滚动作结束即视为完成，回滚出来的版本是否健康靠后续 2 分钟周期探针自然发现。

**证据**
`.github/workflows/rollback.yml:48` `run: npm test`（回滚树测试）；随后提交推送并 `gh workflow run pages-deploy.yml --ref main`（回滚工作流末段）。工作流内无 `tools/canary.mjs` 调用，无 `test/visual/capture.mjs`/`compare.py` 比对；`canary.yml` 由定时与 `workflow_run` 触发，回滚推送触发的 pages-deploy 完成后会有一次 `workflow_run` 事件，但探针有传播窗口且不保证回滚后首轮即覆盖（`canary.mjs` `checkRelease` 有 8 次 5 秒等待）。回滚岗位权限 `contents: write`、`actions: write`。

**根因**
回滚流程假设「旧提交本来就是绿的，恢复即可用」，没有把「回滚产物在当前环境仍健康」当作回滚验收的一部分；回滚后复核被留给例行探针。

**后果**
回滚树在旧提交之上叠加了 bump 重算与新提交，可能引入新差异；若回滚版本本身在当前后端/缓存条件下不可用，问题要等下一轮探针才暴露，回滚操作者得不到即时反馈。

**修法**
回滚发布后强制跑一轮金丝雀（六页可开、release.json 一致、无冲突标记），通过才算回滚完成；必要时补一轮视觉基线比对；探针结果写进回滚运行记录，失败升级人工。

**验收**
回滚工作流包含部署后探针步骤；回滚版本探针不通过时工作流判红并告警；回滚记录附上线探活结果。

### [P1] 027 三条工作流零测试步骤，跑完脚本直接 commit 并推 `main`

**症状**
`apply-design-tokens.yml`、`apply-progress-rail.yml`、`apply-result-priority.yml` 三条工作流没有 `node --test` 测试步骤（后两条最多各一条 `node --check exam.js`）：脚本跑完、bump 版本号（部分还带 `|| true`）、直接提交推送 `main`。这三条通道上，代码质量基本没有 CI 侧把关。

**证据**
`.github/workflows/apply-design-tokens.yml:34` 跑 `apply_design_tokens.py`，`.github/workflows/apply-design-tokens.yml:37-39` 两次 `bump_assets.py || true`，`.github/workflows/apply-design-tokens.yml:42-52` 直接 `git commit` 并 `git push origin HEAD:main`，无测试步骤。`.github/workflows/apply-progress-rail.yml:46-48`、`.github/workflows/apply-result-priority.yml:38-40` 同型：bump 带 `|| true`；两条仅各有一条 `node --check exam.js`（`.github/workflows/apply-progress-rail.yml:43`、`.github/workflows/apply-result-priority.yml:35`），提交推送前无 `node --test`，分别在 `.github/workflows/apply-progress-rail.yml:51-61`、`.github/workflows/apply-result-priority.yml:43-53` 提交推送。grep 这三个文件无 `node --test`、`npm test`、`preflight`。

**根因**
这几条被归类为「样式/主题自动同步」，假设脚本生成的只是 CSS 变量，不会影响逻辑；测试意识在样式通道上被整体省略，bump 失败也被 `|| true` 吞掉。

**后果**
脚本生成错误的选择器、变量名或 CSS 语法，能直接进生产；bump 失败后旧令牌配新样式上线，缓存旧样式。样式事故同样会让页面不可读，不能因为「只是 CSS」就跳过检查。

**修法**
三条工作流至少接入 preflight（CSS 语法可另配检查）与阻塞集测试；去掉 bump 的 `|| true`，bump 失败即终止；脚本输出 diff 在提交前留档供回看。

**验收**
三条工作流推送前有测试/语法检查步骤；bump 失败阻断提交；样式生成异常能在 CI 判红。

### [P1] 028 多数 apply 工作流只跑 3–7 个冒烟文件就推 `main`，全量回归不参与其上线判定

**症状**
除三条全量但 `continue-on-error` 的通道外，其余 apply 工作流各自挑选 3 到 7 个测试文件作为冒烟：`big-store`、`storage-guard`、`exam-boot-guard`、`visual-mobile-polish`、`exam-intro` 等反复出现，判分、云端合并、错题归并、草稿板、讲义、离线等大量核心用例不在其中。冒烟集被当成了上线门禁。

**证据**
`.github/workflows/apply-allkeys.yml:25`：`big-store`、`storage-guard`、`exam-boot-guard`；`.github/workflows/apply-bootgrace.yml:25` 同三文件；`.github/workflows/apply-chipmobile.yml:22`、`.github/workflows/apply-jycols.yml:22`、`.github/workflows/apply-nav2rows.yml:22`、`.github/workflows/apply-offchip.yml:22`：`visual-mobile-polish`、`exam-intro`、`big-store`；`.github/workflows/apply-cnmock.yml:25`：`exam-intro`、`exam-boot-guard`、`big-store`；`.github/workflows/apply-settingsfast.yml:25`、`.github/workflows/apply-settingsfast2.yml:38`、`.github/workflows/apply-uifast.yml:25`：`big-store`、`exam-boot-guard`、`storage-guard`；`.github/workflows/apply-designfix.yml:22` 最多 7 个文件。对照全量 139 文件，这些冒烟集合覆盖比例极低，且与 016 的分层缺失互为因果。

**根因**
每条补丁工作流按自己改动的模块挑相关用例，挑的是「证明这块没坏」，不是「证明全站没坏」；工作流并行跑得快优先于回归完整度。

**后果**
补丁改到共享脚本（`app-core`、`grade-core`、`progress-save`、`cloud-account`）时，其他模块的回归不在冒烟范围内；跨模块副作用直达线上。冒烟通过被误读为全量通过。

**修法**
bot 通道至少跑阻塞集（见 016），全量回归合并前统一执行；冒烟文件清单从统一分层引用，不在各工作流手抄；共享脚本改动强制触发全量。

**验收**
apply 工作流执行的测试集合不小于阻塞集；跨模块共享文件改动时全量回归在合并前跑过；冒烟与全量的定位在文档中明确区分。

### [P1] 029 apply 工作流由 push 事件触发形成嵌套自动提交链，并行触发无版本快照隔离

**症状**
多条 apply 工作流监听 `push: branches: [main]`，在 main 上应用补丁、bump、提交、再 `gh workflow run pages-deploy.yml`；A 工作流刚推完，其 push 事件又触发 B 工作流，B 基于可能已变化的 main 继续改。多条链并行时，各自拉取的快照时点不同，bump 基于旧代码重算，提交互相 rebase，形成嵌套自动提交环。

**证据**
`.github/workflows/apply-patch.yml` 触发 `on: push: paths: ['patches/apply.patch']`，末段 `git push origin HEAD:main` 与 `gh workflow run pages-deploy.yml --ref main`；`apply-owner.yml`、`apply-allkeys.yml` 等监听 `push: branches: [main]`。多数工作流 `concurrency` 未设分组（对照 `canary.yml` 有 `group: canary`、`apply-design-tokens.yml` 有 `group: design-tokens`），并行运行互不排队。`safe_push.sh` 文档段也记录了「两人各自跑 bump 都会重写 HTML 哈希行 → push 冲突，或后推的人版本号基于旧快照」的同类风险（`AGENTS.md:24-27`）。

**根因**
自动化通道按单条补丁设计，没有考虑多条工作流相互触发、并行改写同一分支；缺少统一的发布锁与快照时点约定。

**后果**
版本哈希可能基于过期代码计算，先推的改动被缓存挡住；并行提交冲突概率升高，冲突又触发自动解决逻辑；线上出现「补丁 A 的改动被补丁 B 的旧快照覆盖」的回退（与 005、006 同型机制）。

**修法**
给写 `main` 的工作流设统一 `concurrency` 组串行排队；工作流开始时重新 fetch 最新 main 再生成补丁，提交前 rebase 到最新；嵌套触发改为单一发布入口，避免 bot 互相拉起；长期收敛自动补丁通道数量。

**验收**
同时触发多条写分支工作流时串行执行，无并行快照；每次提交基于最新 main；版本哈希对应合并后的最终代码。

### [P1] 030 测试失败日志被强推到独立 `ci-log` 分支（`push -f`），主分支发布照常进行

**症状**
三条 `continue-on-error` 工作流测试失败时，把日志写到独立 `ci-log` 分支并 `git push -f` 强推；主线路径随后照常提交推 `main` 触发发布。失败信息被分流到一条专门分支，既不阻断主发布，强推分支本身也绕过了正常协作规则。

**证据**
`.github/workflows/apply-owner.yml:53` `git push -f origin ci-log`；`.github/workflows/apply-patch.yml:53` 同；`.github/workflows/apply-owner-patch.yml:41` 与 `:79` 两处 `git push -f origin ci-log`（后者带 `|| true`）。失败分支步骤 `if: steps.test.outcome == 'failure'`，但主提交步骤不依赖该步骤结果（测试 `continue-on-error`）。强推用于覆盖 `ci-log` 分支历史，该分支上的日志提交不经过 rebase/评审。

**根因**
失败日志需要留档查看，选了独立分支承载；但日志通道与发布通道没有解耦清楚，失败没有反过来阻断发布；强推被当作更新日志分支的快捷方式。

**后果**
测试红的证据被藏到副分支，主分支历史看起来干净；强推分支可能覆盖他人推送的日志；事故调查时要去副分支翻 CI 状态，主提交记录里看不出测试曾红过。

**修法**
失败日志作为工件上传（Actions artifact）或写进发布备注，不用专门分支强推；测试失败阻断主发布（见 002）；保留 `ci-log` 分支前先确认无他人提交，禁止对其 force push。

**验收**
主分支提交记录可追溯该次运行测试是否通过；失败日志以工件形式留存；不存在对长期分支的 force push。

### [P1] 031 无 lockfile、无依赖台账，`vendor/` 内 SDK/OCR/PDF 版本无人跟进升级

**症状**
`package.json` 零运行时依赖、无 `devDependencies`、无 lockfile；第三方能力靠 `vendor/` 本地副本（云 SDK、tesseract、pdf.js）。这些副本是什么版本、何时拉取、对应上游哪个发布、有没有已知漏洞，仓库里没有台账；没有定期依赖审查，升级靠偶然想起。

**证据**
`package.json:1-8` 仅 `name/version/private/description/scripts`，无 `dependencies`、`devDependencies`；实测无 `package-lock.json`。`vendor/` 目录含 `cloud/workbuddy-cloud-sdk.js`、`pdf.min.js`、`pdf.worker.min.js`、`tesseract/` 一组文件；未见版本清单、`NOTICE` 或 SBOM。CDN 兜底链版本写在源码：`image-import.js:309` SDK `@0.1.4`、`image-import.js:830` `tesseract.js@5.1.1`、`tesseract.js-core@5.1.1`、`eng@1.0.0`。本地副本与这些兜底版本是否一致，无校验记录。

**根因**
「零 npm 依赖」路线把依赖本地化以避开构建工具链，但本地化后没有补上依赖版本管理；供应链安全跟进不在早期项目目标内。

**后果**
vendor 副本可能落后上游，携带已知漏洞或兼容问题；升级时不知道该对照哪个版本；出问题无法判断是本地副本损坏还是上游变更。OCR/PDF 引擎体积与能力也无法评估更新收益。

**修法**
建一份 `vendor/` 依赖台账：名称、上游版本、拉取日期、来源 URL、校验和、许可证；定期对照上游发布审查升级；能走 package 管理的核心依赖补 lockfile；台账纳入 CI 校验副本与声明一致。

**验收**
每个 vendor 文件在台账中有版本与校验记录；台账与实际副本一致；存在依赖更新审查周期与负责人。

### [P1] 032 vendor 本地副本与 CDN 兜底版本号无一致性校验，本地副本可能落后于兜底链

**症状**
运行时优先用 `vendor/` 本地副本，本地失败才走 jsDelivr/unpkg 兜底；但本地副本没有记录对应版本，兜底 URL 钉了 `@0.1.4`、`5.1.1` 等版本号。两条链版本可能不一致：本地是旧副本，兜底是新版本，行为差异在不同网络条件下表现不同，且无人校验。

**证据**
`image-import.js:308-309` 注释「本地失败才尝 CDN，且 CDN 兜底钉死版本 @0.1.4 + SRI 校验」，`SDK_CDN` 指向 `@0.1.4`；`image-import.js:825-831` 镜像链列出 tesseract 5.1.1 与 core 5.1.1、数据 1.0.0。`vendor/cloud/workbuddy-cloud-sdk.js` 文件内未提取到与 0.1.4 对应的版本标记核对；`vendor/tesseract/` 副本版本无台账（见 031）。代码注释声称「SRI 校验」，但 HTML/脚本引用处未见 `integrity` 属性（见 033）。

**根因**
兜底版本号是后来钉死的，本地副本在更早时候拉取；两条链分头维护，没有「本地副本版本 ≤ 兜底版本」的对账步骤。

**后果**
弱网回退到 CDN 时拿到的 SDK 行为与本地路径不同，问题只在特定网络下复现；本地副本若含修复前缺陷，优先路径反而更差；版本差异让 bug 定位混乱。

**修法**
在台账中记录本地副本版本并与兜底 URL 版本对齐；启动时可比对版本标记（若 SDK 暴露版本号）；副本更新流程与兜底版本号同步改动。

**验收**
本地副本与兜底链版本一致或有明确兼容说明；版本标记可被读取核对；不一致时静态检查告警。

### [P1] 033 外部脚本/样式无 SRI `integrity` 属性，CDN 兜底链被篡改时浏览器不校验

**症状**
页面引用本地脚本与 CDN 兜底脚本，但所有 HTML 都没有 Subresource Integrity 的 `integrity` 属性。兜底链（jsDelivr、unpkg）一旦被投毒或 DNS/CDN 环节被替换，浏览器会照常执行返回内容，没有哈希比对这道防线。代码注释里提到 SRI，实际 HTML 引用并未落地。

**证据**
对全部 12 个 HTML grep `integrity=`，命中数为 0。CSP 元标签放行 `https://cdn.jsdelivr.net https://unpkg.com`（`drill.html:11`），`worker-src` 同样放行两域。`image-import.js:308` 注释写「CDN 兜底钉死版本 @0.1.4 + SRI 校验」，但脚本动态插入的 worker/script 也未见运行时计算哈希校验的代码。本地 `vendor/` 副本与外部兜底之间无 integrity 对账。

**根因**
SRI 需要为每个 CDN 文件生成哈希并随版本更新维护，早期只钉了版本号没补哈希；动态加载的脚本 SRI 配置更复杂，搁置至今。

**后果**
第三方 CDN 供应链攻击可向页面注入任意脚本，绕过同源策略假设；CSP 放行外部域名扩大了攻击面，SRI 本可兜底但缺席。

**修法**
对 CDN 兜底脚本补 `integrity` 哈希（动态加载路径在创建标签时设置 `integrity` 与 `crossorigin`）；哈希随版本升级更新；能本地化的依赖优先本地化，减少运行时外部脚本。

**验收**
所有外部脚本/样式引用带有效 `integrity`；哈希与文件内容匹配；被篡改的 CDN 响应被浏览器拦截并在控制台报错。

### [P1] 034 netlify、vercel、Pages 三套发布配置并存，实际托管平台与响应头归属不清

**症状**
仓库里同时存在 `netlify.toml`、`vercel.json` 和 GitHub Pages 工作流三套发布配置：netlify 定义了重定向与 sw.js/version.json 缓存头，vercel 定义了安全头与 cleanUrls，Pages 工作流走 Actions 部署。三套配置的重定向规则、安全头、缓存策略互不一致，文档说托管在 Pages，但另外两套平台是否仍在服务、哪些头部真正生效，从本仓库无法确认。

**证据**
`netlify.toml`：`publish = "."`、`/ → /drill.html` 200、sw.js 与 version.json `Cache-Control: no-cache`。`vercel.json`：`cleanUrls: true`、`trailingSlash: false`，全站 `X-Content-Type-Options`、`Referrer-Policy`，`/ → /drill` 重定向。`.github/workflows/pages-deploy.yml` 走 `actions/configure-pages@v5` + `deploy-pages@v4`。`AGENTS.md:4` 写明「托管在 GitHub Pages（classic 构建）」。Pages 侧实际响应头配置在根域/仓库设置中，**未直接验证**；netlify/vercel 项目是否仍在线上服务，本仓库内无部署记录可证。

**根因**
托管平台在项目历史中切换过，旧平台配置文件没有随迁移清理；配置各自补过一轮头部与重定向，没有统一到当前平台。

**后果**
改头部/缓存规则时不知道该改哪份配置；不同平台访问到的安全头、URL 规范不一致；废弃配置误导接手者，以为 netlify/vercel 仍在发布。

**修法**
确认当前唯一托管平台，删除其余两套配置；把安全头与缓存策略集中到当前平台可表达的配置中；Pages 头部若需在仓库声明，补充对应说明（根域配置未直接验证部分另行核对）。

**验收**
仓库仅保留当前平台配置；文档与实际平台一致；各环境响应头由唯一配置来源定义；废弃配置删除前确认对应平台已下线。

### [P1] 035 上线工件 `path: '.'` 整目录上传，`docs/`、`test/`、`tools/`、截图、日志一并对外暴露

**症状**
Pages 构建岗位把仓库根目录整个作为工件上传：`docs/` 审计与设计文档、`test/` 全部测试与视觉基线、`tools/` 脚本、`shots-live/` 截图、`ci-ocr.log` 开发日志都会进入 Pages 站点可下载路径。静态站点不隔离目录，这些开发侧文件随生产站点一起对外暴露。

**证据**
`.github/workflows/pages-deploy.yml:37-39` `actions/upload-pages-artifact@v3` `path: '.'`。仓库跟踪 1250 个文件，含 `docs/` 大量 markdown 与脚本、`test/` 139 个测试文件与 `test/visual/baseline/` 截图、`tools/` 百余个脚本、`shots-live/` 线上截图、`ci-ocr.log`。工件清单未见排除规则；Pages 服务静态目录时，未被 HTML 引用的文件仍可通过直接 URL 访问。

**根因**
整目录上传最简单，没有维护「生产运行时文件清单」；离线清单脚本 `build_offline_manifest.py` 只区分 SW 缓存范围，不区分上线工件范围。

**后果**
源码结构、测试断言、内部工具脚本、审计结论对访客可读，增加信息暴露面；工件体积被开发文件撑大，部署与首屏传输变慢；文档中的内部讨论与限制也随之公开。

**修法**
工件上传改为显式运行时目录/文件清单（HTML、`data/`、`fonts/`、`vendor/`、`icons/`、运行时 JS/CSS），排除 `docs/`、`test/`、`tools/`、日志与截图目录；在 Pages 配置或目录结构上保证开发目录不进工件。

**验收**
上线工件中不含 `docs/`、`test/`、`tools/` 与开发日志；直接访问这些路径返回 404；工件体积有基线对比记录。

### [P1] 036 临时产物（OCR 日志、线上截图、触达标记、部署触发串）被跟踪进仓库

**症状**
一批开发期临时文件被 git 跟踪：`ci-ocr.log`、`shots-live/` 多张线上截图、`docs/ci-touch.txt`、`.github/deploy-trigger.txt`。这些内容每次调试都可能变动，进入仓库后产生无意义 diff，增大历史体积，也把本地调试痕迹带到生产分支。

**证据**
`git ls-files` 命中：`ci-ocr.log`；`shots-live/label-1280.png`、`shots-live/label-655.png`、`shots-live/mock-1280-01-intro.png` 等多张；`docs/ci-touch.txt`；`.github/deploy-trigger.txt:1`（内容为一行触发串 `deploy trigger 2026-11-29T02:46Z auth-session-fixes`）。`.gitignore:21` 忽略了 `.verify-out/`、探针页等，但未覆盖日志与截图目录；`shots-live2/` 同目录同名残留并存于磁盘。

**根因**
临时产物最初为留档方便入库，后续没有清理出口；忽略名单按已知残留补，新产物类型继续漏网。

**后果**
仓库历史膨胀（`.git` 约 133M，见 064）；截图与日志在评审中干扰真实改动；触发串类文件暴露内部部署动作；重复目录 `shots-live`/`shots-live2` 说明状态管理混乱。

**修法**
把日志、截图、触达标记移出索引并加入 `.gitignore`；需要留档的截图归入 `docs/ui-shots/` 之类明确目录并说明用途；清理重复残留目录；历史大文件按 064 评估清理。

**验收**
跟踪文件清单中无日志/临时截图/触达标记；同类新产物被忽略规则拦截；重复目录合并或删除。

### [P1] 037 两套推送入口并存，`sync-both.sh` 无 rebase、无测试、无 preflight、无 bump 直推

**症状**
除了 `safe_push.sh`，根目录还留着 `sync-both.sh` 作为另一套推送入口：取令牌、`git add -A`、commit、循环 push，没有 pull rebase、没有测试、没有 preflight、没有版本刷新。两套入口规则不一致，走哪套全凭记忆，弱规则入口可以绕过强规则入口的全部保护。

**证据**
`sync-both.sh:7` `set -euo pipefail`；`:8` 从 osxkeychain 取令牌；`:10` `git remote set-url origin ...`；`:13` `git add -A`；`:14` `git commit -m "$MSG" 2>/dev/null`；`:15-17` `for try in 1 2 3; do git push origin main && break || sleep 3; done`。脚本无 `pull --rebase`、无 `node --test`/`npm test`、无 `preflight`、无 `bump_assets.py`。对照 `safe_push.sh` 至少有 rebase 与 bump（仍缺测试，见 017）。`AGENTS.md:31-46` 只推荐 `safe_push.sh` 与手动流程，未提及 `sync-both.sh`。

**根因**
早期单会话时代写的同步脚本，并行协作改造后没有下线；两套脚本并存，文档只更新了新入口，旧入口留在根目录可被直接调用。

**后果**
误用旧脚本时：本地落后于远端会被拒或覆盖风险；未跑测试的改动直推；版本令牌不刷新导致缓存旧代码；与 `safe_push.sh` 的冲突处理逻辑分叉，事故排查时要先确认走的是哪套。

**修法**
下线 `sync-both.sh`（删除或改为调用 `safe_push.sh` 的薄封装）；根目录只保留唯一推送入口；文档登记唯一入口及其前置检查；历史脚本若有保留价值移入 `tools/` 并标注废弃。

**验收**
仓库只有一个活跃推送入口；旧脚本不再可直接执行推送；新入口包含 rebase、测试、preflight、bump 前置步骤。

### [P1] 038 `sync-both.sh` 凭据走 osxkeychain 并改写 origin URL，平台耦合、换机即失效

**症状**
旧推送脚本从 macOS 钥匙串取 GitHub 令牌，并用 `git remote set-url` 改写 origin 地址；这与 Linux 云主机、CI 环境的凭据方式完全不兼容，脚本换平台即失效，还会把本地 remote 配置改成脚本内写死的地址，覆盖既有 remote 设置。

**证据**
`sync-both.sh:8` `TOKEN=$(printf 'protocol=https\nhost=github.com\n\n' | git credential-osxkeychain get 2>/dev/null ...)`；`:10` `git remote set-url origin "https://github.com/TimNotCook/SAT-Math.git"`；取不到令牌即 `exit 1`。脚本注释「站点同步：单一真源=本地目录」，面向单机 macOS 场景。当前执行环境为 Linux，keychain 通道不存在；remote URL 被脚本改写后，原有其他 remote 配置丢失。

**根因**
脚本在单台 Mac 上按当时凭据方案写死，没有抽象凭据提供层；remote 管理被脚本副作用接管。

**后果**
换机器或换系统脚本直接不可用；remote 配置被意外改写后推拉指向变化；凭据处理方式与 CI bot 身份、`safe_push.sh` 的 git 凭据 helper 不一致，排查认证问题时多一套逻辑。

**修法**
随 037 一并下线该脚本；凭据统一走 git credential helper 或环境变量，脚本不改写 remote；文档说明各环境（本地、云主机、CI）的认证方式。

**验收**
推送脚本不依赖平台特定钥匙串；不修改 remote URL；认证方式在本地与 CI 一致可查。

### [P1] 039 测试沙箱手工伪造 `document`/`window`/`localStorage`，假对象只配了被测路径

**症状**
55 个测试文件引用 `document`、`window`、`localStorage`，但浏览器全局不存在，测试用手工写的沙箱对象顶替：只挂被测路径用到的属性与方法，缺桩的 API 一旦被源码调用就是 `undefined`。假对象模拟不出真实 DOM 的事件模型、节点生命周期、存储配额与异常行为。

**证据**
`test/state-shape.test.js:15-27` 沙箱构造：`localStorage: {…}`、`document: {…}`、`window: {}`、`navigator: { language: 'zh' }`、`addEventListener() {}`，再 `sandbox.window = sandbox`。grep 命中 55 个文件引用这些全局。沙箱里没有真实事件派发、节点查找、样式计算；`localStorage` 多为内存对象，测不到配额满、隐私模式抛异常、序列化损坏等真实分支（这些分支在源码里有处理，测试未覆盖）。

**根因**
不引 jsdom 的前提下，只能按需写桩；桩随用例补，源码新增 DOM 调用时旧桩不会自动报错。

**后果**
源码在真实浏览器里碰到桩上没有的 API 会崩，Node 测试仍然绿；存储失败、事件未绑定这类问题在测试环境隐形；桩与真实浏览器行为的差异成为盲区。

**修法**
浏览器冒烟链承担真实 DOM 路径（见 011）；Node 侧桩统一收敛到一个测试辅助模块，声明已模拟的 API 清单；对存储失败、隐私模式等分支补桩触发的异常路径断言。

**验收**
核心页面路径在真实浏览器用例中验证；桩模块有 API 清单与未模拟项说明；存储异常分支有对应断言。

### [P1] 040 vm 单文件加载源码，脚本间全局命名冲突与真实 `<script>` 加载顺序差异不暴露

**症状**
22 个测试用 `node:vm` 把单个源码文件加载进沙箱执行，模拟浏览器全局。但真实页面是多个 `<script>` 按 HTML 顺序串行加载、共享 `window` 全局；vm 单文件场景下，脚本之间的全局对象覆盖、加载顺序依赖、重复声明冲突都不会出现。测试验证的是「单文件在隔离沙箱里跑」，不是「脚本群在页面里一起跑」。

**证据**
`require('node:vm')` 命中 22 个测试文件；加载方式为读文件文本后 `vm.runInContext`。`AGENTS.md:185` 技术债台账记录「24 个全局对象挂 `window`，JS 无 IIFE / 无 `use strict`」。HTML 中脚本加载顺序由各页面 `<script src>` 排列决定，测试不还原该顺序；全局名冲突（两个脚本挂同名 `window.*`）只有在同页加载时才暴露。

**根因**
vm 方案便于直接断言模块导出与函数行为，成本低于起页面；脚本群集成层面的问题没有对应测试层。

**后果**
重命名/拆分脚本后全局挂载互相覆盖、新脚本顺序写错导致依赖未定义，这类集成问题 Node 单测发现不了；全局命名空间债务在测试中被隔离沙箱掩盖。

**修法**
浏览器冒烟链按真实页面加载全部脚本并断言关键全局存在；Node 侧对核心全局注册表做一致性检查（同名挂载、依赖顺序）；逐步把核心脚本向模块化收口。

**验收**
真实页面加载后关键全局对象可用；存在脚本清单与挂载名的冲突检查；顺序依赖改动在集成用例中可被发现。

## P2

### [P2] 041 无性能/体积门禁，约 15MB 静态资源无压缩与懒加载阈值检查

**症状**
仓库对首屏体积、资源数量、压缩比例没有任何 CI 阈值：脚本不压缩、图片不校验尺寸、OCR/PDF 大件是否进首装只靠脚本里的跳过清单。资源膨胀到什么程度算超标、首屏要多久，发布链路上没有机器卡口。

**证据**
`AGENTS.md:183` 技术债记录「约 15MB 无构建压缩、无懒加载」；`.github/workflows/pages-deploy.yml` 构建岗位只跑 `release-manifest.mjs` 与上传工件，无体积统计、无 gzip/brotli 产物校验、无图片尺寸或数量检查。`build_offline_manifest.py:27` 用 `DIR_SKIP` 跳过 tesseract 与 pdf 大件，属于运行时缓存策略，不是发布体积门禁。`vendor/`、`images/` 体积变化在 CI 中不产生告警。

**根因**
项目无构建步骤，性能优化长期靠手工判断；发布门禁聚焦在「能不能打开」，没有把「多重、多慢」纳入发布标准。

**后果**
资源持续堆积后首屏与离线安装变慢，弱网 iPad 体验恶化；体积回潮没有预警，只能等到用户反馈卡顿再回头瘦身。

**修法**
在 CI 加一道体积报告：统计 HTML/JS/CSS/字体/图片总体积与大件清单，设阈值告警；首装离线包大小单列；图片与 vendor 大件纳入定期瘦身清单。

**验收**
每次构建输出体积报告；超过阈值在工作流中标黄或标红；首装包大小有基线记录并可对比趋势。

### [P2] 042 金丝雀只看 HTTP 状态、title、冲突标记，控制台 JS 报错与资源 404 不进判定

**症状**
线上探针判定页面健康的依据是：HTTP 200、有非空 title、HTML 完整、无冲突标记。页面脚本报 `TypeError`、某个 JS/CSS/图片 404、SW 注册失败这些运行时故障，探针读不到——它只抓 HTML 文本，不执行脚本、不收集控制台错误、不检查子资源加载状态。

**证据**
`tools/canary.mjs:50` `checkPage()`：`r.status !== 200`、`/<title[^>]*>[^<]+<\/title>/`、`/<\/html>/i`、`/^<{7}|^>{7}/m` 四项检查后即 `tools/canary.mjs:60` `record(file, true, 'HTTP 200')`；`tools/canary.mjs:34` `get()` 只 `r.text()`，无浏览器执行、无控制台监听、无子资源状态汇总。`tools/canary.mjs:68` `checkRelease()` 比对 `release.json` 提交，`checkAuth` 一类检查面向后端接口，页面 JS 异常不在覆盖内。

**根因**
探针用轻量 HTTP 请求实现，成本低、跑得快，但能力边界停在「HTML 可达」；浏览器级错误采集需要自动化环境，未纳入探针。

**后果**
页面白屏但 HTML 200、脚本报错把交互打瘫，金丝雀仍然绿；线上事故要靠用户截图或人工开 DevTools 才发现，探针给出的健康结论偏乐观。

**修法**
探针增加子资源检查：解析 HTML 引用的 JS/CSS/字体逐一请求状态；浏览器冒烟链采集控制台错误与页面关键元素；HTTP 探针保留为快速基线，浏览器探针覆盖运行时故障。

**验收**
子资源 404 能被探针判红；页面 JS 异常在浏览器用例中可发现；探针报告区分「HTML 可达」与「页面可交互」两级健康度。

### [P2] 043 离线清单入库但 CI 不校验清单新鲜度，忘记重跑则清单与磁盘文件集漂移

**症状**
`offline-manifest.json` 是脚本生成的产物，但作为 JSON 提交进仓库；CI 构建时不重新生成清单，也不比对「清单列出的文件」与「磁盘实际运行时文件」是否一致。某次新增/删除运行时文件后忘记重跑脚本，上线清单就与实际文件集漂移：离线端按清单抓不到新文件，或清单里留着已删除的死路径。

**证据**
`build_offline_manifest.py:70-85` `build()` 收集磁盘文件并覆写清单；`bump_assets.py:113-114` 在非 `--check` 模式下先调 `build_offline_manifest(ROOT, quiet=True)`。`.github/workflows/pages-deploy.yml` 构建岗位不调用该脚本；`assets.test.js` 经 `verify_assets.mjs` 检查资源引用存在性，但未见「清单与磁盘文件集一致」的断言。本地核对：清单 78 项，磁盘运行时 JS/CSS/HTML 与清单基本对齐（JSON 被 `SKIP_JSON` 跳过），但一致性依赖本地跑过脚本这一前提。

**根因**
生成产物入库是零构建流程的惯例，缺少「产物必须由 CI 从源码重新生成并对账」的步骤；清单新鲜度没有独立守卫。

**后果**
离线包文件集与线上页面引用脱节：新增脚本不进清单则首次离线缺脚本，删除文件留在清单则补全时报 404；漂移在联网浏览时不可见，只在断网场景暴露。

**修法**
CI 构建阶段重新生成清单并与入库版本比对，不一致即失败或自动重生成；增加守卫测试断言清单文件集等于磁盘运行时文件集；清单是否入库本身可改为构建产物，由工件生成。

**验收**
新增/删除运行时文件但清单未更新时 CI 判红；上线清单与磁盘一致；离线补全过程不出现清单死路径。

### [P2] 044 `release.json` 不入库，缺 git 环境时 SHA 退回事件 SHA，金丝雀比对口径可能错配

**症状**
发布清单 `release.json` 在 CI 构建时生成、不提交仓库；生成脚本优先取 `git rev-parse HEAD`，拿不到 git 环境时退回 `GITHUB_SHA`。两种来源的口径差异（构建树 HEAD 与触发事件 SHA）在分支前进、workflow_run 触发等场景下可能不一致，金丝雀按错配的 SHA 比对线上版本时会误判。

**证据**
`tools/release-manifest.mjs`：先 `git rev-parse HEAD`，catch 后 `sha = String(process.env.GITHUB_SHA || '').trim()`；输出 `commit/short/version/builtAt/runId/runAttempt`。`.gitignore:18` `/release.json` 不入库。`canary.mjs` `checkRelease()` 读线上 `release.json` 与 `EXPECTED_SHA` 比对；`canary.yml:31` 期望 SHA 取 `workflow_run.head_sha` 或手动输入。脚本注释也承认「分支如果在这之后又前进，构建树已经是新提交、清单却还写旧 SHA」的风险。

**根因**
清单设计为构建期产物，git 环境在不同 runner/复用工作流下不一定完整；退回事件 SHA 是兜底，但两种 SHA 语义不同，未在比对口径上区分。

**后果**
部署刚结束、分支又前进时，金丝雀可能把「内容已更新」误判成「部署没跟上」，或反过来把旧版本当成当前版本；版本追踪结论不可靠。

**修法**
清单只保留一种 SHA 口径（构建树 HEAD），无 git 环境时构建步骤先确保 checkout 完整；金丝雀比对同时校验 `version` 令牌与 SHA，双口径不一致时告警而非直接判失败；记录构建树与事件 SHA 的差异。

**验收**
`release.json` 的 SHA 与部署工件提交一致；事件 SHA 与 HEAD 差异场景下比对不误判；清单字段口径在文档中写明。

### [P2] 045 十余种 bot 提交身份并存，事故不可追溯到具体会话，缺少提交身份台账

**症状**
git 历史里并存十余种提交作者：`satmath-bot`、`sat-art-bot`、`ux-bot`、`chip-bot`、`cloud-guard-bot`、`cloudsync-bot`、`folder-backup-bot`、`guard3-bot`、`mirror-bot`、`sw-refresh-bot`、`wording-bot`、`Doubao Agent`、`TimBot` 等。每种身份对应哪条工作流、哪个并行会话，仓库内没有台账；事故定责时只能从提交信息反推。

**证据**
`git log --format='%an'` 统计：`TimNotCook` 1006、`Tim.Huang` 607、`satmath-bot` 167、`Doubao Agent` 127、`sat-art-bot` 85、`TimHuang` 30、`TimBot` 15、`github-actions[bot]` 15、`agent` 18 等，作者名合计二十余种。各工作流 `git config user.name` 分别写死不同 bot 名：`.github/workflows/apply-design-tokens.yml:47` 用 `sat-art-bot`、`.github/workflows/store-fix.yml:23` 用 `ux-bot`、`.github/workflows/apply-owner.yml:47` 用 `satmath-bot`，但文档未登记身份与工作流映射。

**根因**
每个自动化通道起一个 bot 名以示区分，身份注册随通道新增散落配置；没有统一的「机器人身份台账」。

**后果**
线上问题追溯提交时，要先猜这个 bot 是哪条链；同名 bot 跨工作流复用时更难定位；提交作者不能回答「谁在什么时候改了什么」。

**修法**
建身份台账：bot 名 → 工作流/脚本 → 用途 → 权限；统一 bot 身份命名，能合并的合并；提交信息强制带 run URL 或工作流名；人类提交与 bot 提交在历史中可区分。

**验收**
每个 bot 身份在台账中有映射；事故提交可追溯到工作流与运行记录；新增 bot 身份必须先登记。

### [P2] 046 32 个 `chore(version)` 自动提交淹没 `main` 历史，回溯上线内容困难

**症状**
版本号刷新产生大量独立的 `chore(version): 重刷资源版本` 提交，与功能/修复提交混在同一条 `main` 历史里。这些提交只改令牌与清单，不承载业务信息，但数量达到 32 个，翻历史找「哪个提交改了判分」时被版本噪声反复打断。

**证据**
`git log --oneline --grep='chore(version)'` 命中 32 条；同类还有各 apply 工作流的 `chore(apply-*): 应用补丁并重刷资源版本`。版本刷新本可并入功能提交（`safe_push.sh:126-129` 用 amend 并入，但独立通道仍单独提交）。历史中功能提交与版本提交交替出现，`bump_assets.py` 重写六个 HTML 的令牌行，diff 机械重复。

**根因**
不同推送通道对「版本号是否独立提交」处理不一致：本地 amend 并入，CI 通道单独 commit；没有规定版本刷新必须附着在业务提交上。

**后果**
提交历史不能直接反映业务变更；回溯某版本对应的功能改动要跳过大量版本提交；评审与 revert 时容易把版本提交和功能提交搞混。

**修法**
统一规则：版本刷新并入产生源码改动的提交，不单独开 `chore(version)`；CI 通道在同一提交里完成 bump 与业务改动；历史中版本提交只作为例外可追溯。

**验收**
新提交中不再出现独立的版本刷新提交；`main` 历史逐条对应业务变更；回滚/revert 不被版本提交干扰。

### [P2] 047 自删式工作流依赖脚本正确执行，删除失败则残留触发器被重复触发

**症状**
`apply-visual-batch.yml` 设计为一次性：应用视觉补丁后，在步骤里删掉自身工作流文件与补丁基64文件，让触发器不再运行。但删除步骤依赖脚本执行成功；如果补丁应用、提交或删除任一步中断，工作流文件残留在仓库里，后续 push 还会反复触发这条过期通道。

**证据**
`.github/workflows/apply-visual-batch.yml:6` 触发条件包含自身路径；`:29` `rm .github/workflows/apply-visual-batch.yml tools/visual-batch.patch.gz.b64`。仓库当前该工作流与 `tools/visual-batch.patch.gz.b64` 仍然存在（grep 可见），说明自删并未在历史中完成，或该文件被重新带回；一次性工作流长期残留在 `.github/workflows/` 目录。

**根因**
一次性自动化用「运行中删自己」实现退役，缺少「删除失败要告警」「残留一次性工作流定期清理」的机制；补丁包与工作流入库后，生命周期没有收口。

**后果**
过期补丁通道可能被 push 事件反复拉起，重复应用旧补丁；残留工作流占权限与运行额度；一次性通道与长期通道混在同一目录，难以分辨哪些还该跑。

**修法**
退役工作流改为显式下线（合并到长期流程后从仓库移除），不靠自删；盘点现存一次性工作流，确认补丁已落地后删除；工作流目录按「长期/一次性」分组标注。

**验收**
不存在残留的一次性自删工作流；每个现存工作流的触发条件与长期用途有记录；退役通道删除前其补丁内容已合入主线。

### [P2] 048 `AGENTS.md` 登记的五个文件磁盘上不存在，文档与代码脱节

**症状**
接手文档 `AGENTS.md` 的项目结构表与说明段，登记了 `auth-relay.html`、`github-auth.js`、`firebase-cloud.js`、`stem-patch.js`、`grid-fix.js` 等文件，但这些路径在仓库磁盘上都不存在。按文档去找文件的人会扑空，文档描述的架构与现状脱节。

**证据**
逐一核对磁盘：`auth-relay.html`、`github-auth.js`、`firebase-cloud.js`、`stem-patch.js`、`grid-fix.js` 均 MISSING。对应文档位置：`AGENTS.md:86`「`auth-relay.html` OAuth 鉴权回调中转页」；`:98`「`github-auth.js` GitHub 令牌登录」；`:99`「`firebase-cloud.js` Firebase 同步」；`:171`「`stem-patch.js` / `grid-fix.js` 已删」；`:205-206`、`:218` 多处仍以 `auth-relay.html` 描述沙箱 iframe 机制；`:226` 仍提 `firebase-cloud.js` 历史通道。实际账号相关文件为 `cloud-account.js`、`supa-cloud.js`、`answer-cloud.js`、`draft-cloud.js` 等。

**根因**
文件在渠道重构中改名/删除/合并，文档结构表没有跟着更新；历史通道说明段落保留旧文件名作为背景，未标注文件已不存在。

**后果**
新会话按文档读旧文件路径，浪费时间排查「文件去哪了」；旧架构描述误导账号通道判断；文档可信度下降，关键约定（如 verification_id 规则）可能被连带怀疑。

**修法**
逐项核对文档引用的文件名与磁盘现状，删除或改名旧条目；历史通道说明标注「旧文件已删除，现走 xx」；文档结构表与 `ls` 实际文件对齐一次。

**验收**
`AGENTS.md` 引用的每个源码/页面路径在磁盘存在或明确标注退役；文档描述的通道与实际文件一一对应；新增/改名文件时同步更新文档。

### [P2] 049 `AGENTS.md` 口径过期：「3 个 HTML」「无 npm 依赖」等描述与仓库现实不符

**症状**
文档里的数量与形态描述停留在早期状态：说「3 个 HTML 加版本号」，实际 `bump_assets.py` 刷新 6 个页面；说「无 npm 依赖」，实际存在 `package.json` 与测试脚本；项目结构表里的页面清单也少于磁盘实际 HTML 数量。口径过期让接手者误判改动范围。

**证据**
`AGENTS.md:3`「无构建步骤、无 npm 依赖」；`AGENTS.md:25`「都会重写 3 个 HTML 的 `?v=` 哈希行」；`AGENTS.md:68`「给 3 个 HTML 里的 `<script src>` / `<link href>` 加上内容哈希」。对照实际：`bump_assets.py:53` `HTML` 含 6 页（index/exam/drill/wrong/jiangyi/history）；`package.json:7` 有 `test` 脚本，139 个测试文件依赖 node:test 运行；磁盘 12 个 HTML（含 about/privacy/terms/offline/recover/reset）。

**根因**
文档随代码迭代补了新约定，但早期数量描述没有回改；页面从 3 页扩到 6 页、测试体系从无到有，结构说明停在旧快照。

**后果**
改版本刷新时漏看 history 等页面；以为没有任何 npm 脚本可跑，错过用 `npm test` 全量回归；页面清单判断范围偏小。

**修法**
更新文档中的数量与清单：刷新页面数、HTML 总数、测试运行方式；把「无 npm 依赖」改写为「无运行时第三方依赖，测试用 Node 内置 runner」；文档关键数字与脚本常量同源引用。

**验收**
文档中的页面数、脚本数、依赖口径与仓库实测一致；数量描述引用脚本清单而非手写数字；过期表述清除。

### [P2] 050 `docs/e2e` 浏览器实测脚本自述已过期跑不通，仍留仓库易被误当成可用验收手段

**症状**
`docs/e2e/` 下两个真实浏览器脚本（`account-one-browser.mjs`、`account-two-browser.mjs`）的 README 明确写明「状态：已过期，当前跑不出通过结果」，登录流程已从用户名收敛为邮箱通道，脚本第一步注册就停住。但它们仍留在仓库 docs 目录，文件名与目录名容易被当成现成 E2E 验收脚本调用。

**证据**
`docs/e2e/README.md:3`「状态：已过期，当前跑不出通过结果（2026-11-26 核对）」；说明旧面板已不存在、模块引用曾 `ERR_MODULE_NOT_FOUND`；当前登录链路自动验收应走 `tools/verify_cloud_branches.mjs`。脚本依赖 macOS + 本地 Chrome 路径（README 依赖段），Linux 环境不可直接跑；未接任何 CI 工作流（grep `e2e` 在 `.github/workflows/` 无命中）。

**根因**
脚本作为后端验收序列留档保留，但没有在目录名或文件头打上退役标记；留档与可用工具混放，接手者需读 README 才能分辨。

**后果**
有人按 README 之外的文件名尝试跑 E2E，浪费时间排障；过期脚本对旧接口的断言可能被误引用为现行验收标准；真实 E2E 缺口被「仓库里有 e2e 目录」的表象掩盖。

**修法**
把过期脚本移入 `docs/e2e/archived/` 或在文件头显著标注 DEPRECATED，指向现行替身脚本；目录 README 顶部写明可用验收入口；补齐现行链路的浏览器 E2E（见 011）后再决定旧脚本去留。

**验收**
过期脚本不会被误当可用工具调用；现行验收入口在文档中唯一明确；归档脚本与活跃工具分目录存放。

### [P2] 051 测试无标签/分级机制，无法区分阻塞、冒烟、慢测试，CI 挑文件靠手工罗列

**症状**
139 个测试文件没有任何分组标签或清单：哪些是发布阻塞集、哪些是模块冒烟、哪些跑得慢适合夜间跑，全靠各工作流手抄文件名。新增用例该进哪条门禁没有规则，集合之间的包含关系靠人记。

**证据**
`package.json:7` 单一 `test` 脚本跑全部 `test/*.test.js`；测试文件内未见 `describe.skip`/标签元数据约定（grep `.skip(`/`.todo(` 命中 0）。各工作流测试文件清单硬编码在 YAML：`pages-deploy.yml:25` 三文件、`apply-allkeys.yml` 三文件、`apply-designfix.yml` 七文件；无共享清单文件被工作流引用。`node:test` 原生支持按名称过滤，但项目未利用。

**根因**
测试随事故逐个补充，先有文件后有分层；缺少一份「测试地图」把用例按风险级别归类。

**后果**
门禁集合扩列靠人工记忆，容易漏掉核心模块；慢用例与快用例混跑，CI 耗时不可优化；新用例不知道该挂哪条通道。

**修法**
建测试清单文件（按阻塞/冒烟/夜间分级），工作流引用清单；用 `node:test` 过滤或目录划分落地分级；核心路径用例强制进入阻塞集。

**验收**
每条 CI 通道执行的测试来自分级清单；新用例归类规则明确；分级清单与工作流配置一致可查。

### [P2] 052 测试无统一超时与慢用例基线，单个用例挂住会拖垮整批

**症状**
全量测试一把跑 33 秒，但没有给单个用例设超时，也没有慢用例基线。某个用例等待未被 mock 的定时器、网络或子进程时会一直挂住，整批测试跟着卡死；CI 上只能靠 runner 全局超时兜底，定位到具体挂死用例要逐个人肉拆跑。

**证据**
grep 工作流与测试文件：无 `timeout` 配置、无 `{ timeout: … }` 用例选项；`package.json:7` 的 `test` 脚本无测试超时参数。全量实测 `duration_ms 33056.36`，但没有各用例耗时记录留存；测试中存在 `setTimeout`、`AbortController`、子进程 `spawnSync`（`test/assets.test.js:15`）等可能挂住的依赖。

**根因**
测试基建轻量起步，超时与性能基线未纳入；内置 runner 的超时能力没有被项目规则使用。

**后果**
弱机或 CI 上单个挂死用例让整批不明不白超时；慢用例积累后全量耗时持续上涨无人察觉；挂死与报错无法区分。

**修法**
为关键用例设超时，全量测试保留各用例耗时输出；建立慢用例基线（如超过 X 毫秒列入观察）；CI 失败日志能定位挂死用例。

**验收**
单个用例超时即被判失败并报告名称；慢用例有基线清单；全量耗时变化在 CI 报告中可见。

### [P2] 053 require 与 import 两种模块风格在测试基建中混用，基建不统一

**症状**
测试文件里 CommonJS `require` 与 ESM `import` 两种写法并存：124 个文件 `require('node:test')`，15 个文件 `from 'node:test'`；断言、fs、path 的引入方式也跟着分叉。同一套测试基建两种模块风格，语法细节与互操作限制容易踩坑。

**证据**
统计：`require('node:test')` 124 文件、`from 'node:test'` 15 文件；`require('node:assert')` 94 文件；`require('node:fs')` 62 文件、`from 'node:fs'` 14 文件；`require('node:path')` 65 文件、`from 'node:path'` 15 文件。两种风格相邻实例：`test/version-sync.test.js:2` `const test = require('node:test')`，`test/assets.test.js:6` `import { test } from 'node:test'`。`.mjs` 工具脚本（`tools/*.mjs`）走 ESM，`.test.js` 主体走 CJS，两套边界在同一目录相邻。

**根因**
早期测试用 CJS 写，后期新增测试直接用 ESM 语法；没有约定统一模块格式，新旧文件各自跟随当时习惯。

**后果**
共享测试辅助模块时要同时兼容两种格式；跨文件复用 helper 容易出模块导出/导入错误；新人不确定该用哪种写法，风格评审无依据。

**修法**
定一种目标格式（建议随源码脚本现状统一，或逐步 ESM）；抽出共享辅助模块按目标格式写；存量文件随改动逐步迁移，不强制一次全改。

**验收**
新增测试遵循统一格式；共享 helper 单一格式；两种混用文件清单记录在案并随迁移减少。

### [P2] 054 断言偏源码正则匹配，上游整体重写时正则可能漏判或误判，缺行为级断言

**症状**
一批守卫测试的断言方式是「读源码字符串、正则匹配某个函数名/片段/注释措辞」，而不是执行函数验证行为。源码整体重写、变量改名、文案调整后，正则可能匹配不到而误报，或片段还在但行为已坏而漏报；守住的是文本形状，不是功能正确性。

**证据**
`test/sw-offline-notice.test.js` 对 `offlineNotice()`、回退三元表达式做 `assert.match(SRC, …)`；`test/boot-shield.test.js` 断言 ES5 语法特征；界面与文案类测试大量匹配 CSS 选择器串与文案片段（如 `test/mobile-target.test.js:28` 匹配整条 CSS 规则文本）。对照行为测试应直接调用函数、构造输入断言输出；源码正则用例在统计中占比不低，尤其在 SW、样式、i18n 守卫里。

**根因**
不启动浏览器/页面的前提下，源码匹配是最轻量的防删除手段；早期用来防止兜底被整段抹掉，但后续被当作功能回归使用。

**后果**
重命名或重构后测试无理由变红；行为悄悄改变但文本片段还在时测试照常绿；断言维护成本随源码措辞上涨，正则越写越脆。

**修法**
区分两类测试：防删除守卫（源码存在性）与行为回归（执行断言），分别标注；核心路径（判分、回退、合并、存储）补行为级用例；正则断言只守不可删的契约点，不承担正确性验证。

**验收**
测试报告区分守卫类与行为类；核心模块有执行式断言；源码重构不触发无意义红测，行为变化能被行为用例抓住。

### [P2] 055 版本号是内容哈希前 12 位，无语义版本与 changelog，线上无法从版本号判断改动范围

**症状**
站点版本身份是 SHA256 前 12 位（如 `2a39047f27a1`），没有语义化版本号（主/次/补丁），也没有 CHANGELOG。线上用户或支持人员报「我这是什么版本」时，只能拿哈希去对提交历史；从版本号本身看不出这是题库更新、样式修复还是离线补丁，也不知道两个版本之间该不该升级。

**证据**
`bump_assets.py:128` `h.hexdigest()[:12]`；`version.json:1` 存该哈希与时间戳；`sw.js:10` 桶名 `satmath-<hash>`；仓库根目录无 `CHANGELOG*` 文件。提交信息有 `fix(offline)` 等 conventional 前缀，但未聚合到版本发布说明；`release.json` 只记 commit/version/builtAt（`tools/release-manifest.mjs`），不含变更摘要。

**根因**
静态站点无发布包概念，版本号最初只为缓存刷新服务，没承担「表达变更内容」的职责；发布说明没有从提交历史聚合的流程。

**后果**
线上排障时版本可比性差；题库内容更新与紧急修复无法在版本号上区分；回访用户对照旧版本问题时缺少变更清单依据。

**修法**
在哈希之外保留一个递增发布号或语义标签；每次发布从提交历史聚合变更摘要写入发布说明；版本哨兵页面可展示发布号与近期变更。

**验收**
每个上线版本有可读的发布标识与变更摘要；两个版本之间的改动可从发布说明追溯；哈希仍保留用于缓存对账。

### [P2] 056 `version.json` 时间戳无单调递增校验，时钟异常或手工回写会让版本自检误判

**症状**
`version.json` 的 `t` 字段写入生成时刻的 Unix 时间戳，前端版本自检可能据此判断新旧；但没有任何校验保证时间戳单调递增，也没有对时钟回拨、手工编辑、旧版本重新部署做保护。时间戳变小或被回写时，前端可能误判「已是最新」或反复 reload。

**证据**
`version.json:1` `{"v":"2a39047f27a1","t":1796277809}`；`bump_assets.py:177-178` `'{"v":"%s","t":%d}\n' % (v, int(time.time()))`。守卫测试 `version-sync.test.js` 只校验令牌同值与哈希对齐，未断言 `t` 单调；`sw.js:361-382` `versionFetch` 离线回空版本，在线取网络版本，但时间戳比较逻辑在页面脚本侧，本部门未见单调校验。

**根因**
时间戳只被当作「生成时刻」留档，没承担版本先后判断的契约；时钟可靠性假设在静态站点环境下未被讨论。

**后果**
旧包重新部署、并行会话生成顺序颠倒时，时间戳口径混乱；版本自检行为不确定，可能出现该刷新不刷新或多余 reload。

**修法**
明确 `t` 的用途：只留档不参与新旧判断，先后判断以提交/发布号为准；若保留时间戳比较，增加非单调告警；禁止手工回写 `version.json`，由脚本统一生成。

**验收**
时间戳不参与版本新旧判定；守卫覆盖时间戳异常场景；版本更新判断有明确、可测试的口径。

### [P2] 057 OCR 引擎缓存桶名固定为 `v1`，引擎文件更新后旧缓存不会被清

**症状**
SW 的离线清单缓存桶随内容令牌换名，但 OCR/Tesseract 引擎单独放在固定桶 `satmath-engine-v1` 里；引擎文件（wasm、worker、traineddata）更新后，旧版本仍留在这个固定桶中，activate 阶段清理的是 `satmath-*` 运行时桶，引擎桶不在清理范围。用户可能长期拿到旧引擎缓存。

**证据**
`sw.js:9` `var ENGINE_CACHE = 'satmath-engine-v1';`；`:63-65` activate 清理规则排除 `ENGINE_CACHE`，只删其他 `satmath-` 桶；`:219-240` `warmOcr()` 向 `ENGINE_CACHE` 写四个引擎文件；`:269-271` tesseract 路径走 `cacheFirstIn(ENGINE_CACHE, req)`，`ignoreSearch: true`。引擎文件升级时，桶名不变，旧条目不被淘汰。

**根因**
引擎体积大、希望跨版本复用缓存，于是固定桶名复用；但「复用」与「更新后失效」之间没有版本化键或条目的机制。

**后果**
tesseract/语言包更新修复的问题在老用户缓存里不生效；引擎文件损坏或旧版残留时，离线 OCR 行为与新代码不一致，且难排查。

**修法**
引擎桶名跟随引擎版本（或条目 key 带文件哈希）；更新引擎时淘汰旧条目；在 warm 流程校验引擎文件版本，不一致则重抓。

**验收**
引擎文件版本变化后旧缓存被清；固定桶不复用过期条目；OCR 离线使用的是当前版本引擎。

### [P2] 058 离线清单以缩进 JSON 入库，资源增删产生无意义 diff，评审看不到真实变化

**症状**
`offline-manifest.json` 以 `indent=1` 的 pretty JSON 提交，数组排序后逐项一行。资源增删时 diff 是若干行文件名增删，本身可读；但清单由脚本覆写，格式、排序、换行任何细微变化都会产生全文件或大段 diff，评审时难以一眼分辨「真的加了资源」还是「脚本重排了格式」。

**证据**
`build_offline_manifest.py:73` `json.dumps(files, ensure_ascii=False, indent=1) + '\n'`；`:67` `sorted(out)`。当前清单 78 项每项一行。脚本覆写时若排序或编码规则变化，整文件重写；入库 diff 与运行时缓存范围变化混在一起。

**根因**
清单选了人类可读格式入库，没有兼顾评审信噪比；也未把它当作纯构建产物在 CI 重新生成（见 043）。

**后果**
评审被格式 diff 干扰；清单变更与资源变更对应关系不直观；历史中纯格式化提交难以区分。

**修法**
清单改紧凑格式或保留排序但在评审约定中只看文件名增删；更彻底的做法是清单作为构建产物不入库，由 CI 生成；脚本输出稳定格式，杜绝重排噪声。

**验收**
清单 diff 只包含真实资源增删；格式化不产生无意义变更；评审可直接从 diff 读出离线包范围变化。

### [P2] 059 无独立发布纪律文档，发布流程只散落在 `AGENTS.md` 的口头清单里

**症状**
「发布前要做什么」没有一份独立、可执行的检查单：测试跑哪些、门禁在哪、版本怎么刷、出问题怎么回滚、谁看线上结果，这些规则分散在 `AGENTS.md` 的协作段、部署清单段和各工作流注释里。新接手者要通读多处文档才能拼出完整发布流程，流程变更也没有统一落点。

**证据**
`AGENTS.md:238-243`「部署检查清单」四条（跑 bump、四页能开、控制台无报错、push 后线上验证）；协作规则在 `AGENTS.md:19-46`；回滚、金丝雀、补丁通道只存在于工作流与脚本注释；仓库内无 `docs/release-process.md` 或同类发布规程文档。`docs/audit/` 分册是审计结论，不是操作流程。

**根因**
发布流程随事故逐条补丁式建立，每补一处就在对应文档写一段；没有汇总成一份从改动到上线的完整规程。

**后果**
发布动作依赖个人记忆，漏跑步骤无人复核；流程改进散落在各处，难以整体审视；人员或会话更替后规程流失。

**修法**
写一份独立发布规程：改动 → 测试分层 → 版本刷新 → 推送入口 → 门禁 → 线上探针 → 回滚预案，每步指明脚本/工作流与负责人；`AGENTS.md` 只保留摘要并链接规程。

**验收**
存在一份覆盖完整发布链路的规程文档；每个发布动作在规程中有对应检查项；规程与实际工作流配置一致并定期复核。

### [P2] 060 金丝雀基数写死生产域名，无预览分支或本地环境的探针配置

**症状**
探针默认基数硬编码为生产站点 URL，环境变量虽可覆盖，但工作流与脚本没有为预览部署、本地起服务准备固定探针配置；预览分支上线后想用同一套探针核对，要手工传 `CANARY_BASE`，没有成体系的多环境探针。

**证据**
`tools/canary.mjs:16` `const BASE = String(process.env.CANARY_BASE || 'https://timnotcook.github.io/SAT-Math/')…`；`.github/workflows/canary.yml` `CANARY_BASE` 固定指向生产域名；无预览站点工作流、无环境矩阵；`EXPECTED_SHA` 支持手动输入，但基数没有对应预览环境的配套输入。

**根因**
探针先服务生产巡检，预览通道（见 023）尚未建立，多环境探针需求随之搁置。

**后果**
预览环境只能靠人工开页面核对；探针脚本的环境适配能力没有被工作流利用；将来上灰度时探针要临时改造。

**修法**
预览部署产出独立 URL 后，探针支持按环境传入基数与期望 SHA；探针检查项按环境区分（预览不做安全严格判定）；本地调试探针的命令入文档。

**验收**
同一套探针可对生产、预览、本地三种基数运行；预览环境有自动探活；环境差异在配置中明确。

### [P2] 061 工作流多处 `|| true` 吞掉版本刷新与触发发布的失败，形成告警盲区

**症状**
一批工作流在 `bump_assets.py`、触发下游工作流等步骤后挂 `|| true`，命令失败被当成成功继续往下走。版本刷新失败、下游触发失败不产生非零退出，岗位显示通过，实际该做的事没做成，失败被静默吞掉。

**证据**
`|| true` 计数：`apply-design-tokens.yml` 3 处、`apply-progress-rail.yml` 3 处、`apply-result-priority.yml` 3 处、`ocr-patch.yml` 5 处、`apply-owner-patch.yml` 10 处，其余 apply 工作流各 1 处。典型：`apply-design-tokens.yml` `python3 bump_assets.py || true` 连续两次；触发发布步骤 `gh workflow run pages-deploy.yml … || true`。对照 `safe_push.sh:123` bump 失败是 `exit 1` 阻断的，CI 通道口径更松。

**根因**
为避免次要步骤抖动阻断主流程，给命令加了兜底；但兜底范围扩大到版本刷新与发布触发这些关键步骤，失败不再可见。

**后果**
版本没刷成仍提交，旧缓存挡新代码；下游 Pages 没被触发，工作流以为已发布；失败原因只在日志里翻得到，岗位状态仍是绿。

**修法**
关键步骤（bump、提交、触发部署）去掉 `|| true`，失败即非零；非关键的通知类步骤才允许兜底；被吞的失败在日志中显式标记并计入告警。

**验收**
bump 或触发发布失败时工作流判红；不存在对关键步骤的静默兜底；日志能区分可容忍与不可容忍失败。

### [P2] 062 回滚工作流持 `contents:write` + `actions:write` 直推 `main` 并触发下游，权限未收敛

**症状**
回滚工作流同时持有写仓库与写 Actions 的权限，直接向 `main` 提交回滚树、推送，再手动触发 Pages 工作流。按最小权限原则，回滚这种高风险操作的权限范围没有收敛；一旦工作流被错误触发或输入被操纵，影响面覆盖主分支与全部下游流水线。

**证据**
`.github/workflows/rollback.yml` 权限段 `contents: write`、`actions: write`；步骤含 `git push origin HEAD:main` 与 `gh workflow run pages-deploy.yml --ref main`。对比 `canary.yml` 仅 `contents: read`。工作流触发方式为手动 `workflow_dispatch`，但权限本身没有按「只读核对 + 受限回滚」拆分；目标提交校验只检查 SHA 格式与祖先关系（`rollback.yml:31-39`）。

**根因**
回滚需要写分支与触发部署，早期一次性给足权限；最小权限与审批条件没有作为回滚流程的一部分设计。

**后果**
回滚通道权限过大，误触发或输入问题直接改动生产分支；Actions 写权限可拉起其他工作流；权限审查时无法区分回滚必需项与多余项。

**修法**
拆分权限：核对步骤只读，回滚写操作单独岗位并加审批环境；限制可回滚的提交范围（必须在已知良好列表内）；审计工作流 token 权限与可用 secret。

**验收**
回滚写操作受审批或环境保护；权限清单逐项对应必需动作；不存在超范围的 actions/contents 写权限。

### [P2] 063 部分工作流默认浅克隆 depth 1，3way 补丁与历史查询在浅树下可能失败

**症状**
多数 apply 工作流显式 `fetch-depth: 0`，但 `pages-deploy`、`canary`、`daily-health`、`apply-owner`、`apply-owner-patch`、`apply-patch`、`store-fix` 使用默认浅克隆（depth 1）。补丁 `--3way` 需要合并祖先，历史查询需要父提交；浅树下祖先缺失，3way 回退、 diff 分析、祖先校验可能失败或结果不完整。

**证据**
grep `fetch-depth`：显式 `0` 的有 apply-allkeys/bigstore/bootgrace/chipmobile/cnmock/designfix/design-tokens/jycols/nav2rows/offchip/progress-rail/result-priority/settingsfast/settingsfast2/uifast/visual-batch/ingest/ocr-patch/rollback；未设置的：`.github/workflows/pages-deploy.yml:17`、`.github/workflows/canary.yml`、`.github/workflows/daily-health.yml`、`.github/workflows/apply-owner.yml:13`、`.github/workflows/apply-owner-patch.yml`、`.github/workflows/apply-patch.yml`、`.github/workflows/store-fix.yml`。`.github/workflows/apply-owner.yml:26` 补丁步骤 `git apply --index --3way`，3way 依赖 blob 祖先；浅克隆下祖先不可用。

**根因**
模板化工作流各自设置 checkout 深度，没有统一基线；需要历史的工作流与只取当前树的工作流混用默认值。

**后果**
3way 补丁在浅树下回退 recount 甚至失败；回滚/比对类步骤拿不到父提交；同样脚本在不同工作流里行为不一致，问题难复现。

**修法**
按岗位需求统一深度：需要 3way 或历史查询的工作流显式 `fetch-depth: 0`，纯静态构建可保持浅克隆；在工作流模板里固化深度约定。

**验收**
3way 补丁工作流均为完整克隆；浅克隆岗位不依赖历史祖先；深度配置与岗位需求在文档中登记。

### [P2] 064 `.git` 约 133M、1250 个跟踪文件，历史二进制未清理，克隆与 CI 检出耗时无优化

**症状**
仓库体积偏大：`.git` 约 133M，跟踪 1250 个文件，历史里堆积过截图、日志、补丁包等二进制；每次克隆与 CI checkout 都要拉取完整历史。静态站点源码本应轻量，体积债务拖慢协作与流水线启动。

**证据**
实测 `du -sh .git` 约 133M；`git ls-files | wc -l` 1250；跟踪文件含 `shots-live/label-1280.png` 等截图、`tools/visual-batch.patch.gz.b64` 压缩包、`figure_crops.json` 与 `data/figure_crops.json` 等数据文件；`.github/workflows/apply-visual-batch.yml:29` 引用该 b64 补丁包。历史中 bot 提交频繁（见 045、046），二进制反复变更会在历史中留多份副本。未使用 Git LFS，未见历史清理记录。

**根因**
产物与源码同仓管理，截图/补丁/日志直接提交进历史；没有定期评估仓库体积与大文件历史清理。

**后果**
克隆、CI 检出、冷启动变慢；仓库备份与传输成本高；大文件历史即使从当前索引删除，仍占据 `.git` 空间。

**修法**
统计历史最大文件，评估用 filter-repo 清理过期二进制；截图与补丁包移到仓库外存储或 release artifact；后续大文件强制走 LFS 或外部引用；定期报告仓库体积趋势。

**验收**
仓库体积有基线与下降趋势；新增大文件不进 git 历史；CI 检出耗时可对比；历史大文件清单有处置记录。

### [P2] 065 无测试覆盖率统计与门槛，核心模块覆盖与零覆盖模块没有量化报告

**症状**
项目跑全量测试但没有覆盖率工具与报告：哪些核心模块（判分、组卷、云合并、进度保存、草稿板、公式渲染）被多少用例覆盖，哪些行/分支零覆盖，没有量化数字。「测试很多」与「关键路径被测到」是两件事，当前只能靠主观判断。

**证据**
`package.json` 无 `c8`/`nyc`/`coverage` 相关脚本或依赖；`.github/workflows/` grep 不到覆盖率采集；`AGENTS.md:184` 技术债自述「组卷/云同步/进度保存/草稿板/公式渲染零测试」为早期口径，当前覆盖变化无报告对照。22 个 vm 加载文件、55 个 DOM 桩文件之外，其余模块的执行覆盖无统计。

**根因**
零依赖路线下没有引入覆盖率工具；测试投入以事故修复为驱动，未建立覆盖度量基线。

**后果**
回归盲区无法排序优先级；声称「守住不回潮」的模块没有覆盖数据支撑；新改动不知道补在哪块测试最划算。

**修法**
引入轻量覆盖率采集（Node 内置或零依赖工具），对核心源码目录出行/分支覆盖报告；设关键模块最低覆盖门槛；零覆盖清单随版本更新。

**验收**
每次全量测试产出覆盖率报告；核心模块覆盖数字可查；零覆盖清单有优先级与补测计划；覆盖率门槛纳入门禁讨论。

### [P2] 066 审计分册结论与代码同步无校验，报告是否仍对应当前代码缺少回归核对机制

**症状**
`docs/audit/` 下六部门分册（02-engine、03-offline、04-account、05-ui、06-release 等）记录了大量问题条目与文件路径、行号、断言口径，但没有机制保证后续代码改动后这些结论仍然成立：哪些条目已根修、哪些仍开放、行号是否漂移，没有台账与复核流程。

**证据**
`docs/audit/` 目录现存 `02-engine.md`、`03-offline.md`、`04-account.md`、`05-ui.md` 与本分册；条目证据格式为「文件:行号/提交哈希」，代码改动后行号会漂移；`AGENTS.md:166-188` 技术债台账人工区分「已根修/遗留」，但与审计分册没有自动对账。本分册引用的证据均基于当前 HEAD 快照，后续提交是否改变结论未跟踪。

**根因**
审计作为一次性批斗产出，结论沉淀在 markdown；缺少「条目状态随代码更新」的闭环工具或定期复核安排。

**后果**
开放问题被误当成已修复，或已修复问题反复被翻出来；行号失效后证据不可核对；审计投入不转化为持续的质量台账。

**修法**
审计条目结构化（编号、状态、证据路径、复核日期），代码改动时同步状态；定期复核开放条目；已根修条目标注对应提交；行号引用尽量稳定到函数/契约点。

**验收**
每条审计问题有状态（开放/已修/放弃）与复核记录；代码关键改动后相关条目被复核；报告证据可按状态检索，不再依赖手工翻 markdown。

## 修复优先级

**第一梯队（先堵住「坏版本能直接上线、人工修复会被覆盖、出了事退不回去」的口子）**：001 上线门禁切换全量/阻塞集、002 取消补丁工作流的 `continue-on-error`、003 把 preflight 接到所有推送入口、004 收敛 bot 直推并补分支保护、005/006 杜绝整文件覆盖导致人工修复回退、007 回滚一键化与探针联动、008 回滚改 revert 或加丢弃提交预检、009 构建阶段强制版本对齐、010 远端补丁入库并锁哈希。这一批直接对应 P0：发布前必须有真门禁，修复必须留得住，线上坏了必须能退。

**第二梯队（把测试与发布链路从「Node 自嗨」补成「真实环境可验」）**：011 浏览器冒烟链、012 WebKit 兼容核对、013 视觉回归接 CI、014 离线行为级测试、015 运行时矩阵、016 测试分层统一、017/018 补强 `safe_push.sh` 并收紧暂存范围、019/020/021 版本守卫收口、022 清单脚本归位、023 预览灰度通道、024/025 探针处置与安全严格判定、026 回滚后复核、027/028 补齐 bot 通道测试、029 串行发布锁、030 失败日志不再强推副分支、031/032/033 依赖台账与 SRI、034 清掉多余平台配置、035/036 上线工件瘦身与临时产物出库、037/038 下线旧推送脚本、039/040 桩与 vm 测试补真实验证。这批解决「测试绿得不够真、发布放得太宽、供应链看不清」的显性风险。

**第三梯队（补规范、度量与长期债务）**：041 体积门禁、042 探针运行时故障覆盖、043 清单新鲜度守卫、044 发布清单口径、045 身份台账、046 版本提交并入业务提交、047 退役一次性工作流、048/049 文档对齐代码、050 归档过期 E2E、051–054 测试基建分层与断言质量、055–066 版本语义、缓存淘汰、发布规程、权限收敛、仓库体积、覆盖率与审计台账。这批是防止问题再次累积的地基，可随版本逐步偿还，但每一项都应有明确负责人与复核时间。

## 跨部门移交

以下问题不在本部门文件所有权内，发布与质量部记录现象与影响，交由对应模块复核处理：

- **题库与判分核心（`grade-core.js`、`app-core.js`、`exam-core.js`、`questions.js`、`data/text.js`）**：本部门测试覆盖统计显示判分/组卷相关用例虽有 Node 层回归，但缺真实浏览器执行验证（见 011、040）；核心模块覆盖率无量化报告（见 065）。判分容差、组卷去重等已根修逻辑是否被自动补丁整文件覆盖，需要核心模块负责人配合把不可回退契约纳入 bot 通道保护清单。
- **离线与缓存（`sw.js`、`offline.html`、`recover.html`、`build_offline_manifest.py`）**：`inheritPrevious` 被两次覆盖的历史（见 005）说明 SW 兜底代码在整文件提交链下脆弱；OCR 固定缓存桶不淘汰旧引擎（见 057）；离线清单新鲜度与磁盘一致性需要离线模块补行为级测试（见 014、043）。SW 版本令牌与清单的绑定守卫由本部门提出，缓存策略细节归离线部门复核。
- **账号与云同步（`cloud-account.js`、`supa-cloud.js`、`answer-cloud.js`、`draft-cloud.js`）**：面板高度修复被覆盖事件（见 006）涉及样式块整段覆盖；云合并、换号不串档等路径在浏览器冒烟链落地时需要账号模块提供可替身的后端接口；`docs/e2e` 过期脚本的现行替代 `tools/verify_cloud_branches.mjs` 覆盖范围需账号部门确认。
- **界面与样式（`app.css`、`bluebook.css`、`glass.css`、`site-chrome.css`、`theme.js`）**：视觉回归基线已入库但未接 CI（见 013），截图器平台路径需要界面部门配合多平台探测；CSS 冻结红线要求的尺子在发布链路上缺席，样式改动是否超阈值应由视觉基线比对兜底；三套平台配置中的头部与重定向归属（见 034）需要界面/部署共同确认。
- **图片识别与导入（`image-import.js`、`choice-figures.js`、`vendor/tesseract/`、`vendor/pdf.min.js`）**：vendor 本地副本与 CDN 兜底版本一致性（见 032）、SRI 缺失（见 033）、引擎缓存淘汰（见 057）需要导入模块核对；`pdf-import.js` 在版本哈希名单中但磁盘不存在（见 021），职责归属需导入模块确认是改名还是漏删名单。
- **文档与知识库（`docs/`、`AGENTS.md`、`README.md`）**：文档引用缺失文件、数量口径过期（见 048、049）由各模块负责人核对自己章节；审计分册条目状态台账化（见 066）需要文档维护流程配合；发布规程（见 059）落地时需产品/负责人确认审批与值守安排。
- **后端与认证配置（`cloud-config.js`、`supabase/`、WorkBuddy 通道）**：金丝雀安全严格开关 `SECURITY_STRICT=0`（见 025）对应的后端配置现状（mailer_autoconfirm、手机号注册）需要后端侧核对；安全响应头在 Pages 平台的实际生效情况属于根域/远端仓库设置，本地未直接验证，需在远端仓库核对。
