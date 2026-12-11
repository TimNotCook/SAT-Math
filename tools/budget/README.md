# tools/budget —— 每页字节预算

两个脚本，管一件事：**每个页面首屏要下多少字节，只能降不能涨。**

| 文件 | 作用 |
|---|---|
| `measure.mjs` | 对 `_site` 实测，输出每页引用数 / 未压缩字节 / gzip 字节 / 最重 5 个文件 / 首屏与可延后拆分 |
| `check.mjs` | 棘轮闸门：任一页或合计超过基线即退出码 1 |

## 跑法

```bash
python3 tools/build_site.py     # 先出 _site
node tools/budget/measure.mjs    # 人读表格
node tools/budget/check.mjs      # 棘轮，CI 用
node tools/budget/measure.mjs --json   # 机器读
node tools/budget/check.mjs --update   # 只打印新基线块，不自动写
```

`measure.mjs` 全程离线、无第三方依赖、不启浏览器。`check.mjs` 通过 `execFileSync`
调 `measure.mjs --json`，两者的数字不可能不一致。

## 口径（改之前先读这里）

1. **页面预算 = 页面 HTML 本体 + 该页直接静态引用的文件（去重）。**
2. 只算文档里写死的引用：`<script src>`、`<link rel=stylesheet>`、`<img src>`。
   同一个文件被 preload + 正式引用两次，只算一次。
3. 分级按站点自己的加载器语义，不是猜的：
   - `critical`：普通 `<script>`（含 defer）、样式表——解析期就下载
   - `first-wave`：`<script type="text/plain" data-td-app>` 且无 `data-td-after`/`data-td-lazy`，
     `big-store.js` 在 DOM 后立刻注入
   - `idle`：`data-td-after`，`requestIdleCallback`（2.5s 兜底）才注入
   - `lazy-click`：`data-td-lazy`，用户点了才下载
   - `lazy-img`：`<img loading="lazy">`
   - 首屏必需 = `critical` + `first-wave`；可延后 = 其余
4. **不进场页面预算的东西**（单列在输出末尾，避免把两件事混成一个数）：
   - 运行时按需加载的 `data/bank/*` 题库切片
   - `i18n-en.js`（英文界面才拉）
   - CSS 里 `url()` 引到的字体
5. 未压缩 = 磁盘字节；gzip = Node `zlib.gzipSync(level: 9)`。
6. **LCP / INP / CLS = N/A。** 本工具只量传输字节，不做浏览器 lab 测量，
   也不拿任何外部平台的分数冒充本地数据。

## 棘轮怎么算

- 逐页：`当前 raw > 基线 raw` → FAIL
- 合计：`Σ当前 raw > Σ基线 raw` → FAIL
- 页面消失：不失败（预算变小），提示
- 新增页面：不单独失败，但字节进合计——想加页就得从别处省出来
- gzip 只展示不设闸：它跟着原文走，单独卡阈值只会制造无意义的红

要抬预算，改 `check.mjs` 里的 `BASELINE`，并在 PR 说明为什么。`--update` 只打印
可粘贴的块，不会自己写文件——防止「顺手」把闸抬掉。

## 基线

`origin/main @ 5a84dda1`，2026-12-11 本机真实构建（`python3 tools/build_site.py`
→ `_site` 96 个文件），`measure.mjs --json` 实测。本分支没有改任何站点代码
（`tools/budget/` 被 `build_site.py` 黑名单排除，不进产物），所以基线就是 main
的构建结果，不是「改完之后又拿改后的数字当基线」。

| 页面 | 引用 | 未压缩 KB | gzip KB | 首屏 KB | 可延后 KB |
|---|---:|---:|---:|---:|---:|
| 404.html | 0 | 8.5 | 3.9 | 0.0 | 0.0 |
| about.html | 2 | 30.6 | 12.2 | 16.4 | 0.0 |
| drill.html | 30 | 974.5 | 257.3 | 756.6 | 192.0 |
| exam.html | 31 | 1021.5 | 274.4 | 754.7 | 231.4 |
| history.html | 20 | 731.6 | 178.9 | 530.7 | 192.0 |
| index.html | 0 | 5.7 | 2.8 | 0.0 | 0.0 |
| jiangyi.html | 25 | 946.9 | 236.4 | 741.6 | 192.0 |
| licenses.html | 2 | 30.9 | 11.9 | 16.4 | 0.0 |
| offline.html | 1 | 26.5 | 10.7 | 7.2 | 0.0 |
| privacy.html | 2 | 49.6 | 18.6 | 16.4 | 0.0 |
| recover.html | 2 | 74.8 | 26.6 | 27.3 | 0.0 |
| reset.html | 0 | 7.0 | 3.4 | 0.0 | 0.0 |
| terms.html | 2 | 36.5 | 14.8 | 16.4 | 0.0 |
| wrong.html | 27 | 971.0 | 259.0 | 705.7 | 247.0 |
| **合计（逐页相加）** | | **4915.7** | **1310.7** | | |
| **全站去重** | 56 | 1713.2 | 504.9 | | |

运行时按需：题库切片 17 个文件 799.2 KB（gzip 161.0 KB）、`i18n-en.js` 58.9 KB
（gzip 21.9 KB）、字体 `SpaceGrotesk-VF.woff2` 5.2 KB。

## 复核方式

换一套独立实现算同一页，数字必须一模一样。例如：

```bash
cd _site && python3 - <<'PY'
import re, os
h = open('drill.html', encoding='utf-8').read()
paths = set()
for m in re.finditer(r'<(script|link|img)\b([^>]*)>', h, re.I):
    tag, attrs = m.group(1).lower(), m.group(2)
    for k in ('src', 'href'):
        mm = re.search(k + r'\s*=\s*"([^"]+)"', attrs, re.I)
        if not mm: continue
        u = mm.group(1).split('?')[0].split('#')[0]
        if re.match(r'^(https?:|//|data:|blob:)', u) or not u: continue
        if tag == 'link' and 'stylesheet' not in attrs.lower(): continue
        paths.add(u)
print(len(paths), sum(os.path.getsize(p) for p in paths) + os.path.getsize('drill.html'))
PY
# → 30 997842
```