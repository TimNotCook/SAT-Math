# !important 治理第二轮：把「不能删」变成可复现的证明 · 2026-12-21

## 为什么再做一次

`COORD/audits/2026-12-12-css-debt.md` 的结论是「批量删不可行，只有 `@layer` 一条路」。但那份结论有两个缺口：

1. 没有可复现的验收手段 —— 当时靠人眼看「导航底线还在吗」，看过就忘；
2. `@layer` 怎么起手没验证过，只说「这是独立一单的工程量」。

这一轮补的是这两件事：先造一把尺子，再用尺子把三条路（批量删、按属性删、逐条筛）**逐条量一遍**，最后试出 `@layer` 真正的起手条件。

## 一、先造尺子：`tools/css_shots.mjs`

6 个页面 × 4 个视口 = 24 张全页截图，逐字节比对。字节全等 = 计算样式与布局完全一致。

为了让「两次拍摄本身可比」，所有非确定性来源都钉死。**这部分花的时间比写删代码多得多**，每条都是实测踩出来的：

| 现象 | 原因 | 处理 |
|---|---|---|
| 同一构建拍两次，一张有卡片一张是全黑 | `index.html` 是 30ms 后 `location.replace` 到 drill 的跳转页 | 不拍 index，拍 drill |
| 同上，而且这张图顶着另一张的文件名 | 上一页已经 `complete`，「等 readyState」立刻返回，截到上一页 | URL 上加唯一 `_shot=N`，等到 href 匹配 |
| 整块卡片 / 一整块空白，两种都"稳定" | `content-visibility:auto`（`styles.css:660` 的 `.tile-group`）把屏外分组交给滚动时再排 | 注入 `content-visibility:visible`，且**必须后置 + 特异性够高**（`*` 的 !important 输给 `.tile-group + .tile-group`） |
| 拍到半透明中间帧 | `styles.css` 里有 `animation ... !important`，注入的 `animation:none` 压不住 | `document.getAnimations().forEach(a => a.finish())` |
| 偶发一张和别的都不一样 | 单帧抖动 | 多数票：同一位置最多拍 5 次，2 票定稿 |

自证（缺一不可）：

- **稳定性**：同一构建连拍 3 轮，24/24 逐字节一致；
- **灵敏度**：`--probe` 给全站刷 `html{filter:invert(1)}` → 24/24 全部被检出。
  （期间踩过一个坑：先试的是给 `body` 刷红底，结果「全等」——因为 `body` 背景被 `body.exam-page:has(...){background:var(--ex-tint)!important}` 这类规则压住了。这恰好说明这 4000 条 !important 是真的在打架。）

## 二、三条删法，全部否决（有数据）

| 实验 | 删除量 | 结果 |
|---|---|---|
| 全表去掉 `!important` | 4124 | 24/24 张全变 |
| 第一批 | 1031 | 24/24 张全变 |
| 该批细分 | 257 | 8 张变 |
| 再细分 | 62 | 4 张变 |
| 单一属性组（`box-shadow`） | 135 | 24/24 张全变 |
| 逐条 ddmin | 11 轮筛出 **32** 条 | 每轮约 2 分钟 → 全量约 40 小时，不划算 |

按属性分布（4099 条）：`color` 464、`background` 429、`display` 223、`padding` 222、`font-size` 206、`border-color` 170。

结论与 12-12 一致、这次是用像素证明的：**~99% 的 `!important` 是真在压级联，不是冗余标记。**

## 三、整表包 `@layer` 也不行（新发现，也是这轮最有用的一条）

把整份 `styles.css` 包进 `@layer legacy { ... }`（单层，理论上单层内部级联顺序不变）→ **14/24 张变化**。

原因：14 个页面里还有 **34 块内联 `<style>`**。未分层的样式优先级高于任何层，包进 layer 之后，内联样式集体反超。

**所以 `@layer` 迁移的前置条件是：先把 34 块内联样式收口进 `styles.css` 的对应层。** 这一步没做，任何分层都会把线上一半页面的层级关系颠倒。

## 四、结论与路线

现状 4099 条 `!important` 短期不会消失，但可以按这个顺序推进，每一小步都能自证：

1. **收口内联样式**：34 块 `<style>` 搬进 `styles.css` 对应段落，`css_shots` 必须 24/24 全等；
2. **建层骨架**：`@layer reset, tokens, base, layout, components, page, utility;`，把现有规则全部落进 `legacy`；
3. **一个模块一个模块搬**：模块规则从 `legacy` 移到 `components`，同时摘掉该模块的 `!important`；每搬一个跑一次 `css_shots`；
4. **棘轮跟着降**：`test/release-hygiene.test.js` 的 `n <= 4254` 每降 500 条同步下调，不许回升。

期间任何 CSS 改动都应当过 `css_shots` —— 这是目前唯一能证明「渲染没变」的手段。

## 五、用法

```bash
node tools/css_shots.mjs shoot /tmp/css-base            # 改之前
# …改 styles.css…
python3 tools/build_site.py && python3 tools/preload_site_nav.py _site
node tools/css_shots.mjs shoot /tmp/css-after           # 改之后
node tools/css_shots.mjs diff /tmp/css-base /tmp/css-after   # 全等才退出 0
node tools/css_shots.mjs shoot /tmp/css-probe --probe   # 自检：这组图确实能看出样式变化
```

约 3 分钟一套（24 张，含重拍）。不进 CI：基线图不入库，且真机截图在 runner 上不比本地稳。

## 六、产出

- `tools/css_shots.mjs` 新增（视觉回归闸门 + `--probe` 自检）
- 本轮没有删任何 `!important`：三条删法都被实测否决，硬删就是拿线上赌
