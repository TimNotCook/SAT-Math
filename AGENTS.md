# SAT Math 维护速览

## 站点

- 纯静态站点，发布在 GitHub Pages：<https://timnotcook.github.io/SAT-Math/>
- 入口：`drill.html`（题目练习）、`exam.html`（单元抽查 / 模考）、`wrong.html`（错题）、`history.html`（记录）、`jiangyi.html`（讲义）。
- 辅助页：`recover.html`、`offline.html`、`reset.html`、`404.html`，法务页为 `about/privacy/terms/licenses`。
- 题库按单元分片在 `data/bank/`；`bank-loader.js` 决定首屏只拉需要的分片。

## 不可破坏

- 判分唯一实现是 `grade-core.js`，选择题与 grid-in 的规则不要分叉。
- 作答/进度 key 前缀为 `tdsat`；不要随意改 key，否则用户进度会丢。
- 所有弹层通过 `window` 上的 `td:one-layer` 事件互斥；新增浮层必须调用 `TD_UI.announce(id)` 并监听 `onOther`，任何时刻只留一层。
- 启动兜底在 `drill.html` 的 bootShield 和 `history.html` 的 12 秒守卫；改加载文案时要保留中英双语和骨架/错误层的替代关系。

## 构建与验收

```bash
python3 tools/build_site.py     # 构建 _site/
npm test                        # 全量测试
node tools/verify_a11y.mjs      # 无障碍 / 窄屏
npm run smoke:quick             # 体验冒烟
python3 bump_assets.py          # 改过静态资源后刷新 ?v= 与 SW 版本
```

发布前至少跑 `npm test`、`verify_a11y.mjs`、`smoke:quick`；构建产物只用于发布，不把 `_site/` 提交回仓库。

## 文案与兼容

- 对外称「题目练习 / 练习」，不称「真题」或「官方」，避免暗示 College Board 授权；英文统一用 Practice。
- 历史记录里可能仍有旧的「真题练习」标签，读取时要兼容（`history-page.js`、`wrong-page.js`、`i18n.js` 已保留别名）。
- 法务页必须保留 College Board 免责声明、联系方式、数据删除入口；改隐私相关功能时同步更新隐私说明的日期和内容。

## 样式

- 唯一入口 `styles.css`；不要再拆回多个互相压制的 CSS 文件。
- 浮层层级只用 `--z-*` 变量，不再新增裸 `9999`。
