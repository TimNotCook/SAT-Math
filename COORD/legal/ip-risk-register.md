# IP / 文案风险登记（2026-12-13）

只记真实存在的风险与已处置项，不写免责话术。

## 已处置

| 位置 | 原状态 | 现在 |
| --- | --- | --- |
| `app-ui.js` 的 `DIRECTIONS`（15 句） | 逐字抄 Bluebook 数学模块的屏幕文案 | 改写为自写英文句，规则内容不变（5/6 格、分数换小数、小数截断/舍入、混合数化假分数、禁 `%` `,` `$`） |
| `exam.html` 方向页首句 | 同上首句原文 | 「This module tests a range of math skills. You may use a calculator on every question.」 |
| `exam.js` 练习模式方向首句 | 同上原文变体 | 同上改写 |
| 守卫 | 无 | `test/directions-copy.test.js`：跑真源码断言无官方原句、且五条规则仍在 |

## 判为安全的用法

- **答题卡规则**（5 格/6 格、truncate or round、mixed number→improper fraction）属于考试格式的**事实性描述**，用自写句子陈述不构成复制。
- **指向官方 PDF 的超链接**（test directions、公式表）属正常引用，不搬运正文。
- **题型与知识点命名**（linear equations、quadratic 等）是通用术语。
- 题干来自用户提供的教材原题截图（`data/questions.js` 的 `source`/`paper` 字段留痕），属用户自备材料的数字化，仓库不对外分发原书扫描件。

## 仍存风险（未处置，需产品决定）

1. **考试界面的整体观感**（深色顶栏 + 右侧栏 + 题号盘的排布）与 Bluebook 接近。布局风格不受版权保护，但若同时使用其 logo、图标或品牌色板，会进入商标议题。当前未使用任何 College Board / Bluebook 标识。
2. **答案页原文**：`data/questions.js` 里 5 道题的答案串沿用答案页原样（`108/10`、`16.875`、`527.69`、`83.333`、`14.667`）。这是数值事实，不涉文案。
3. **第三方字体/图标许可**：见 `licenses.html`，字体 OFL、图标 MIT，已列。