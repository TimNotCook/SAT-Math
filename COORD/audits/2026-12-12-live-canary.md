# 线上金丝雀 · 2026-12-12

对象：`https://timnotcook.github.io/SAT-Math/`，部署提交 `e9983ec7`，资源令牌 `7371eb05`。
CI 侧 `pages-deploy` 与 `canary` 均 success；以下是人工复验，不依赖 CI 自证。

## 站点可达

| 检查 | 结果 |
|---|---|
| 16 个 URL（14 页 + `release.json` + `version.json`） | 全部 200 |
| 不存在的路径 | 404（非 200 兜底） |
| `version.json` | `{"v":"7371eb05"}` |
| `release.json` | `commit=e9983ec7…` / `version=7371eb05` / `runId=48956562510` |
| `sw.js` | `VERSION="satmath-7371eb05"`，与 `version.json` 同源 |
| 页面资源令牌 | 页面统一 `?v=7371eb05`；`og-cover.png?v=031fe070` 是图片内容哈希，独立口径 |
| 响应头 | `strict-transport-security: max-age=31556952`；HTML `cache-control: max-age=600` |

## 判分事实（真浏览器驱动，不是单元测试）

抽查入口 `exam.html?mode=quiz`，20 题：

| 场景 | `#resScore` | `#resScoreLabel` | `#resPath` | 页面报错 |
|---|---|---|---|---|
| 19 对 1 错 | **95%** | 本次抽查正确率 | 共 20 题 | 无 |
| 20 题全错 | **0%** | 本次抽查正确率 | 共 20 题 | 无 |

`pageerror` 与 `console.error` 全程为空。

## 一个容易误判的点

「全错」驱动第一版对数值题输入「正确答案 + 7」，出现过 5% / 10% 的假阳性：当时 `grade-core.js` 用的是自造的 1% 相对容差，3500 输 3507、4998 输 5005 都落在容差内。该容差已于 2026-12 废止（改为 College Board 官方「填满格子 + 截断/舍入」判等），现在 3507 直接判错；驱动脚本仍用 99999 作错答。

容差口径保持不动：它是 College Board 学生自填答案的官方规则，也是此前 96.53 对 96.54 投诉的修复结论。

## 复现

```bash
node /tmp/live_quiz.mjs mixed   # → 95%
node /tmp/live_quiz.mjs wrong   # → 0%
```