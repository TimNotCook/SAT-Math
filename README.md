# SAT Math

Digital SAT Math 练习站点：单元练习、专项训练、单元抽查、模考、错题回顾、成绩记录与讲义复习。

- 线上：<https://timnotcook.github.io/SAT-Math/>
- 构建：`python3 tools/build_site.py`
- 测试：`npm test`
- 无障碍：`node tools/verify_a11y.mjs`
- 冒烟：`npm run smoke:quick`
- 换引擎冒烟（Chromium / Firefox / WebKit）：`npm run smoke:browsers`（需先 `npm i -D playwright && npx playwright install firefox webkit`；缺引擎会记 SKIP，不会伪装成通过）

站点是纯静态页面；作答和草稿优先保存在本机，云端账号只负责跨设备备份与找回。与 College Board 无隶属或授权关系。
