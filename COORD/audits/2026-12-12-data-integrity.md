# 数据完整性审计 · 2026-12-12

对象：`data/questions.js`（唯一答案源，1307 题）与 `grade-core.js`（判分唯一出口）。
方法：把题库和判分器装进同一个沙箱，逐题**用判分器自己**验答案，不靠正则猜格式。

## 题库体检

| 指标 | 结果 |
|---|---|
| 题量 | 1307 |
| 唯一 `id` | 1307（无重复） |
| 单元分布 | 代数 268 / 问题解决 333 / 高等数学 453 / 几何 253 |
| 题型 | 选择题 780 / 填空 527 |
| 难度 | easy 362 / medium 740 / hard 205 |
| 元数据（section/topic/source）缺失 | 0 |
| 图片引用缺失 | 0（全部命中 `figures/` 或站内路径） |

## 判分口径自测（1307 题全过）

逐题三件事：

1. 答案串里**每个备选**都能被判对（`2 or 6 or 9`、`29/3, 9.666, 9.667` 这类多写法全拆开验）；
2. 明显错答必须判错（选项题输 `Z`、填空输 `999999`）；
3. 选择题选项数够放答案字母。

结果：**0 条不通过**。

新增守卫 `test/bank-alternatives-gradable.test.js`（2 条断言）把第 1、2 条钉进 `npm test`，以后改答案串忘了同步备选会直接红。

## 记录项（不是缺陷，但值得知道）

**5 道题的答案串里挂着「超过答题卡 5 格」的备选**：

| 题 | 答案串 | 写不进去的形式 |
|---|---|---|
| TD-21-33 | `108/10` | 108/10（6 格） |
| R04-021 | `16.875` | 16.875（6 格） |
| R04-038 | `527.69` | 527.69（6 格） |
| R04-132 | `250/3, 83.333, 83.33` | 83.333 |
| R04-085 | `44/3, 14.67, 14.667` | 14.667 |

不影响判分：这几题都有 ≤5 格且判对的写法（`10.8`、`135/8`、`527.7`、`83.33`、`14.67`），1% 容差保证学生实际能输入的近似值都算对，`all-grid-answerable` 也能过。`108/10` 还是答案页原文（19008 ÷ 1760），被 `answer-key-fixes.test.js` 钉住，**不动**。

结论：数据可交付，不改题库；只加守卫防回归。

## 存储键

- 成绩：`tdsat_exam_suite_results_v1`
- 进行中：`tdsat_exam_suite_live_v1` / `tdsat_exam_suite_session_v1` / `tdsat_exam_suite_abandoned_v1`
- 偏好与主题：`tdsat_prefs_v1` / `tdsat_theme` / `tdsat_rail_collapsed`
- 兼容旧版本遗留：`tdsat_exam_suite_session`（无 `_v1`）、`tdsat_rail_collapsed_v1`、`tdsat_progress_save_v1_bad_*` 备份键——都在读路径上做了兜底，无写入冲突。

## 复现

```bash
node --test test/bank-alternatives-gradable.test.js
node -e "…"   # 见 PR 描述里的逐题自测片段（沙箱加载 grade-core.js + data/questions.js）
```