import re, subprocess, sys

P = 'styles.css'

# 1) 删左栏族规则（注释/字符串感知、保留 @media 结构）
subprocess.run([sys.executable, '/tmp/tools/cssdel2.py', P, 'site-rail'], check=True)

s = open(P, encoding='utf-8').read()

# 2) 解除 #appnav 的隐藏（旧设计靠左栏导航）
s = s.replace("""/* 侧栏接管站点导航后，隐藏旧的顶部 appbar（链接不再重复两遍）。 */
body.site-shell #appnav,
body.site-shell > .appbar{display:none!important}
""", "")
s = s.replace("""/* 成绩页不需要再拉一遍顶部导航：侧栏已经在，再叠一条就是同一批链接出现两次。 */
body.site-shell #appnav{display:none!important}
""", "")
s = s.replace("@media(min-width:1000px){body.site-shell{padding-left:216px}}\n", "")

# 3) 重复 id / 重复类提权（特规则作弊）
s = re.sub(r'(#[\w-]+)(?:\1)+', r'\1', s)
s = re.sub(r'(?<![\w-])([.#][\w-]+)(?:\1)+', r'\1', s)

# 4) 删掉给左栏让位/特规则撑宽的两处
s = re.sub(r'/\* ---- 全站栅格收口[^\n]*\*/\n@media \(min-width:1000px\)\{\n\s*html body\.exam-page #stage-intro \.mock-entry\{[^}]*\}\n\s*html body\.exam-page #stage-intro \.mock-entry \.page-head\{[^}]*\}\n\}\n', '', s)
s = s.replace("body.exam-page:has(#stage-intro.active) .mock-entry{max-width:1040px!important;",
              "body.exam-page:has(#stage-intro.active) .mock-entry{")
s = s.replace(".wrong-page{max-width:1040px;padding-top:32px}", ".wrong-page{padding-top:32px}")

# 5) 追加新规则块（顶部栏 + 版心 + 考试态隐藏导航）
s += """
/* ===== 2026-12-04：站点导航收敛为一条顶部栏（左 rail 已删除）=====
   旧设计里同一批链接出现两遍：桌面左 216px 的固定侧栏，加上各页自己写的 appbar
   （exam 还在 HTML 里手写一条），app-core 的 nav() 又拼了第三份五项版。三份实现
   抢同一个 #appnav，讲义页因此会少一项。现在只有 site-nav.js 一份。 */
.appbar .appbar-actions{display:flex;align-items:center;gap:8px;margin-left:8px;flex:0 0 auto}
/* 品牌左、导航靠右贴着操作区：六项挤在品牌旁边会在宽屏留一大段空白 */
.appbar .mainnav{flex:0 0 auto;margin-left:auto}
.appbar .mainnav a .nav-short{display:none}
.appbar .brand b{font-weight:800;letter-spacing:-.01em}
/* 练习落地页本身就是导航第一项，不挂「退出」 */
body.shell-drill #btnAppExit{display:none!important}
@media(max-width:520px){
  /* 390 宽放不下「品牌 + 六项 + 设置」，硬塞就是切半个词：品牌让位给导航，
     站点名仍在标题与页脚；六项用两字短标签，和设置一起压进一行。 */
  .appbar .appbar-inner{flex-wrap:nowrap;min-height:52px;padding-left:12px;padding-right:12px;gap:6px}
  .appbar .brand{display:none}
  .appbar .mainnav{flex:1 1 auto;min-width:0;gap:0;justify-content:space-between}
  .appbar .mainnav a{padding:7px 5px;font-size:12px;min-width:0;flex:0 0 auto}
  .appbar .mainnav a .nav-full{display:none}
  .appbar .mainnav a .nav-short{display:inline}
  .appbar .appbar-actions .td-acct-btn{flex:0 0 30px;width:30px;min-width:30px;padding:0;min-height:32px}
  #btnAppExit{display:none!important}
}
/* 答题/复查/交卷/开场说明这些「考试态」页面不挂站点导航：
   考试界面里唯一该出现的是本次考试的上下文条，多一条就是两条顶栏。 */
body.exam-page:has(#stage-answer:not([hidden])) #appnav,
body.exam-page:has(#stage-review:not([hidden])) #appnav,
body.exam-page:has(#stage-submit:not([hidden])) #appnav,
body.exam-page.is-directions #appnav,
body:has(#questionView:not([hidden])) #appnav,
body:has(#resultView:not([hidden])) #appnav{display:none!important}

/* ===== 2026-12-04：五页同一套版心 =====
   删左栏后各页仍是三套宽度：真题 1120、讲义/记录 976、错题/模考满宽 1440，
   左边界 160 / 232 / 44，换页时标题横向跳 100px+。版心收成一个 token。 */
:root{--page-max:1160px}
html body main:not([hidden]){max-width:var(--page-max);margin-left:auto;margin-right:auto;box-sizing:border-box}
html body main:not([hidden]){padding-left:24px;padding-right:24px}
@media(max-width:720px){
  html body main:not([hidden]){padding-left:16px;padding-right:16px}
}
/* 各页把宽度写死在自己的容器上（976 / 1120 / wrap 满宽），光给 main 加 max-width
   仍会被这些 width/margin 挡住；统一改成「容器撑满 main」。 */
html body main.drill-select:not([hidden]),
html body main.wrap:not([hidden]){
  max-width:var(--page-max)!important;width:100%;margin-left:auto;margin-right:auto;
  padding-left:24px;padding-right:24px;box-sizing:border-box;
}
html body main:not([hidden])>.drill-select,
html body main:not([hidden])>.wrap{
  max-width:var(--page-max)!important;margin-left:auto;margin-right:auto;
  padding-left:0;padding-right:0;box-sizing:border-box;
}
@media(max-width:720px){
  html body main.drill-select:not([hidden]),
  html body main.wrap:not([hidden]){padding-left:16px;padding-right:16px}
}
/* 顶栏与正文同一条左边线：品牌字与页面 h1 对齐 */
.appbar .appbar-inner{max-width:var(--page-max);padding-left:24px;padding-right:24px;box-sizing:border-box}
@media(max-width:720px){.appbar .appbar-inner{padding-left:16px;padding-right:16px}}
/* 模考开场页归到同一版心：原来 max-width:none 让它铺满 1440 */
html body.exam-page .exam-start-main{max-width:var(--page-max)!important;width:100%;margin-left:auto;margin-right:auto;box-sizing:border-box}
/* 「← 返回真题练习」与顶栏退出是同一件事，只留一处 */
#backPractice{display:none!important}
"""
open(P, 'w', encoding='utf-8').write(s)
print('site-rail left', s.count('site-rail'))
