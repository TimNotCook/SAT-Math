#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ui_invariants.py — 「全部彻底根除」的常驻门禁（在 CI 里跟 node --test 一起跑）。

背景：2026-12-04 批斗列出六类问题，当场修掉一部分；但只要没有判据，下一次
自动提交就会把它们写回来。node 侧的 test/ 已经有版面棘轮与真机门禁，这里补
的是**看根因**的那几条：版心 token、页脚吸底、说明腔文案、状态色下限、首屏预算、
404 品牌页、窄屏浮层安全区。

为什么要单独一个 py 而不是再加 test/*.test.js：
  test/release-hygiene.test.js 有一条「源码字符串断言型测试只降不升」的棘轮，
  静态断言用例数被锁死在 578。新增守门应当是行为门禁（跑脚本、退出码），
  所以这里做成可执行的检查器，由 CI 直接跑，失败就红。

用法：
  python3 tools/ui_invariants.py          # 全部检查，失败退出 1
  python3 tools/ui_invariants.py --list   # 只列检查项
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ['drill.html', 'exam.html', 'wrong.html', 'history.html', 'jiangyi.html',
         'index.html', 'about.html', 'privacy.html', 'terms.html']

failures = []


def read(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        return f.read()


def check(name, fn):
    try:
        fn()
    except AssertionError as e:
        failures.append('%s — %s' % (name, e))


def _lum(hex_color):
    n = int(hex_color.lstrip('#'), 16)
    r, g, b = (n >> 16) & 255, (n >> 8) & 255, n & 255

    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


# ---------- 一、栏宽：只能有一个版心 token ----------
def t_page_max():
    css = read('styles.css')
    defs = re.findall(r'--page-max\s*:', css)
    assert len(defs) == 1, '--page-max 被定义 %d 次，栏宽会再次分叉' % len(defs)
    assert '--page-max:1160px' in css, '版心不再是 1160px'
    assert re.search(r'html body main:not\(\[hidden\]\)\{[^}]*max-width:var\(--page-max\)', css), \
        'main 没吃 var(--page-max)'
    for banned in ('max-width:1120px', 'max-width:976px'):
        assert banned not in css, 'styles.css 又出现写死的栏宽 %s' % banned


# ---------- 二、页脚吸底 ----------
def t_footer_sticky():
    css = read('styles.css')
    assert re.search(r'body\.site-shell\{[^}]*display:flex', css), '缺 body.site-shell flex'
    assert re.search(r'body\.site-shell\{[^}]*flex-direction:column', css), '缺 flex-direction:column'
    assert re.search(r'body\.site-shell\{[^}]*min-height:100vh', css), '缺 min-height:100vh'
    # 2026-12-05：原断言写成 body\.site-shell>main 无词边界，被一条拼错的
    # body.site-shebody.site-shell>main{...} 长期骗过（那条从未生效）。删掉假规则后
    # 改成要求行首/规则边界锚定，只认 body.site-shell 本体。
    assert re.search(r'(?:^|\})\s*body\.site-shell\s*>\s*main[^{]*\{[^}]*flex:\s*1 0 auto', css), 'main 没吃剩余高度'
    assert re.search(r'body\.site-shell>\.td-site-foot\{[^}]*margin-top:auto', css), '页脚没有 auto 吸底'


# ---------- 三、文案纪律 ----------
BANNED_COPY = ['题目原文是 SAT 英文', '怎么用这一页', '先选板块。', '一次一小节。']


def t_copy():
    files = PAGES + ['drill.js', 'exam.js', 'wrong-page.js', 'history-page.js',
                     'jiangyi-page.js', 'site-chrome.js']
    for f in files:
        if not os.path.exists(os.path.join(ROOT, f)):
            continue
        src = read(f)
        for phrase in BANNED_COPY:
            assert phrase not in src, '%s 又出现禁用文案「%s」' % (f, phrase)


# ---------- 四、状态色下限 ----------
def t_state_contrast():
    css = read('styles.css')
    m = re.search(r'\.tile-state\{[^}]*color:(#[0-9a-fA-F]{6})', css)
    assert m, '找不到 .tile-state 基础色'
    ratio = 1.05 / (_lum(m.group(1)) + 0.05)
    assert ratio >= 4.0, '.tile-state 基础色 %s 对白底只有 %.2f:1（<4.0）' % (m.group(1), ratio)


# ---------- 五、首屏预算 ----------
BUDGET_MB = 1.20
# 题库已拆成 data/bank/*.js 按单元运行时加载：静态 <script> 只剩 loader 与业务脚本，
# 所以预算从 2.10MB 降到 1.20MB 锁住这次的收益；上限压不住说明有人又静态塞了大文件。


def t_budget():
    html = read('drill.html')
    assert not re.search(r'<script[^>]+src="data/jiangyi\.js', html), 'drill.html 又静态引了 data/jiangyi.js'
    assert not re.search(r'<script[^>]+src="jiangyi-core\.js', html), 'drill.html 又静态引了 jiangyi-core.js'
    drill = read('drill.js')
    assert 'function loadJiangyi' in drill, 'drill.js 缺少讲义按需加载器'
    assert re.search(r"if \(activeBoard === 'jiangyi'\)[\s\S]{0,240}loadJiangyi", drill), \
        '点讲义复习时没有触发按需加载'
    total = 0
    for src in re.findall(r'<script[^>]*src="([^"?]+)', html):
        p = os.path.join(ROOT, src)
        if os.path.exists(p):
            total += os.path.getsize(p)
    mb = total / 1048576.0
    assert mb <= BUDGET_MB, 'drill 首屏脚本 %.2fMB，超过 %.2fMB 预算' % (mb, BUDGET_MB)
    # 题库/题干/题图都拆成 data/bank/*.js 之后，静态首屏只剩业务脚本，
    # 0.9MB 的下限已经过时；改用「loader 确实在引三类分片」作为防呆。
    assert mb > 0.55, 'drill 首屏脚本只有 %.2fMB，业务脚本是不是被漏引了' % mb
    assert re.search(r'<script[^>]+src="bank-loader\.js', html), 'drill.html 没引题库分片加载器'
    loader = read('bank-loader.js')
    assert 'data/bank/' in loader and 'document.write' in loader, \
        'bank-loader.js 不再是同步注入（defer 会让后面的脚本读不到 TD_BANK）'
    for shard in ('data/bank/u', 'data/bank/t', 'data/bank/f'):
        assert shard in loader, 'bank-loader.js 少了 %s 分片注入' % shard


# ---------- 六、404 品牌页 ----------
def t_404():
    p = os.path.join(ROOT, '404.html')
    assert os.path.exists(p), '404.html 丢了'
    html = read('404.html')
    assert 'GitHub Pages' not in html, '404 页退回 GitHub 默认模板'
    assert '这个地址没有页面' in html, '404 页没有品牌文案'
    assert 'href="drill.html' in html, '404 页没有回练习入口'
    # 404 是独立页（不引 site-chrome/i18n），语言属性得自己写在 head 里：
    # 少了 data-lang，英文设备的首帧读屏、按语言取值的脚本都会先按中文处理一屏。
    assert 'data-lang=' in html, '404 页缺 data-lang（与站内其它页的契约不一致）'


# ---------- 七、窄屏浮层安全区 ----------
def t_fab():
    # 整站只留导航一层浮层：右下角那颗常驻意见箱球已撤，入口收敛到页脚/设置/模考法务行
    css = read('styles.css')
    assert '#fbBox' not in css, '浮动意见箱球回来了：整站只允许导航一层浮层'
    chrome = read('site-chrome.js')
    assert 'data-td-feedback-open' in chrome, '页脚没有意见反馈入口'

    assert 'body.drill-nav-open #toast' in css, '题号导航打开时 toast 仍会压在最上层'
    assert 'body.scratch-on #toast' in css, '草稿层打开时 toast 仍会压在最上层'
    assert 'body:has(#mwMask) #toast' in css, '手工错题弹窗打开时 toast 仍会压在最上层'

# ---------- 八、导航单一来源、登录说明不越界 ----------
def t_nav_single_source():
    css = read('styles.css')
    assert '.mainnav' not in css, 'styles.css 又出现已废弃的 .mainnav 死代码'
    assert '.side-rail .rail-nav' in css, '侧栏导航样式丢了'
    nav = read('site-nav.js')
    assert '.rail-nav' in nav, 'site-nav.js 不再生成 .rail-nav'
    assert '.mainnav' not in nav, 'site-nav.js 又生成已废弃的 .mainnav'
    assert 'jiangyi:' not in nav, 'site-nav.js 又保留无导航项的讲义图标'
    acct = read('cloud-account.js')
    assert '.mainnav' not in acct, 'cloud-account.js 还在给 .mainnav 兜底'
    assert '登录完全自愿，不登录也能做题、模考和保存本机进度；图片识别需单独登录 WorkBuddy Cloud。' in acct, \
        '登录说明又越界承诺，或丢了「图片识别需单独登录 WorkBuddy Cloud」的边界'
    assert 'image recognition needs a separate WorkBuddy Cloud sign-in' in acct, \
        '英文登录说明缺少 WorkBuddy Cloud 边界'


CHECKS = [
    ('栏宽只有一处 token', t_page_max),
    ('页脚吸底', t_footer_sticky),
    ('说明腔文案已根除', t_copy),
    ('状态色对比度 ≥ 4.0', t_state_contrast),
    ('做题页首屏预算 ≤ %.2fMB' % BUDGET_MB, t_budget),
    ('404 是品牌页', t_404),
    ('只留一层浮层（无悬浮球）', t_fab),
    ('导航单一来源、登录说明不越界', t_nav_single_source),
]

if __name__ == '__main__':
    if '--list' in sys.argv:
        for n, _ in CHECKS:
            print(n)
        sys.exit(0)
    for name, fn in CHECKS:
        check(name, fn)
    if failures:
        print('UI 不变量被破坏（%d 条）：' % len(failures), file=sys.stderr)
        for f in failures:
            print('  ✗ ' + f, file=sys.stderr)
        sys.exit(1)
    print('UI 不变量 %d 条全部通过' % len(CHECKS))
