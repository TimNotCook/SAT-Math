# 并行改造 · 文件所有权登记表

一个分支一个 worktree；开工先提交自己的 `.lock`，写明**独占文件**，别人就不碰。
`main` 已对齐 `origin/main`（2026-12-12），任何新分支都从 `origin/main` 切，别用本地旧 `main`。

| # | 分支 | 范围 | 锁文件 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | `p1/style-tokens` | `styles.css` 令牌与 `!important` 瘦身 | `style.lock` | 已对齐主线，未合并 |
| 2 | `p2/account-split` | `cloud-account.js` 拆分包 + 首装清单 | `account.lock` | 已对齐主线，未合并 |
| 3 | `p3/grade-explain` | 判分事实单一出口 | `grade.lock` | **已合并** #905 / #906 |
| 4 | `p4/behavior-tests` | `test/**` 静态断言改行为断言 | `test.lock` | 已对齐主线，未合并 |
| 5 | `p5/budget` | `tools/budget/**`、`size-baseline.json` | `budget.lock` | **已合并** #899 |
| 7 | `p7/a11y-audit` | 只读审计，产出报告 | `a11y.lock` | 未开工 |
| 8 | `p8/legal-seo-audit` | 法务四页文案、`seo_meta.py`、i18n 术语 | `legal.lock` | **越界待收敛**，见下 |
| 9 | `p9/live-canary` | 只读：线上金丝雀 | `canary.lock` | 未开工 |
| 10 | `p10/data-integrity` | 只读：成绩/题库完整性扫描 | `data.lock` | 未开工 |

## 五条硬规矩

1. 一分支一 worktree，锁文件先提交再动代码。
2. 只写自己锁里列出的文件；要越界，先改锁并在这里登记。
3. 全局数字（`version.json`、各页 `?v=`、`sw.js` 缓存桶）只由 `bump_assets.py` 生成，不许手改。
4. 合并串行；rebase 后必跑 `npm test` + `python3 tools/build_site.py`。
5. 冲突超过 3 个 hunk 就停下改设计，别硬解。

## 撞版本令牌怎么办

任何一单跑了 `bump_assets.py`，全站 `?v=` 都会变。rebase 撞 `version.json` / `sw.js` / 14 个 html 的令牌行时：

```bash
git checkout --theirs version.json sw.js *.html   # 先要对方那版内容
python3 bump_assets.py                            # 再让脚本统一重算
```

手改必错：令牌是按 `HASH_FILES` 内容算出来的，改一个字符就对不上 `--check`。

## 为什么这张表要走 PR

仓库规矩 06-004：`main` 上的发布提交必须来自已合并 PR，直推会被拒绝发布（2026-12-12 我直推过一次，部署流水线当场红了）。所以登记表本身也走 PR 进来。
