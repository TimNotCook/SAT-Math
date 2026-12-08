#!/usr/bin/env python3
"""给发布件补齐 SEO / 社交分享元数据。

源码页面只保留最基本的 title/description；canonical、Open Graph、Twitter
卡片和 JSON-LD 在构建期统一注入 _site。这样页面改版时不会漏掉某一页，
也不会让同一组标签在 14 个文件里各写一遍、慢慢漂移。

用法：
  python3 tools/seo_meta.py _site           # 注入并自检
  python3 tools/seo_meta.py _site --check   # 只自检
"""
import hashlib
import json
import os
import re
import sys

BASE = 'https://timnotcook.github.io/SAT-Math/'
OG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'og', 'og-cover.png')
try:
    with open(OG_PATH, 'rb') as _f:
        OG_VERSION = hashlib.sha256(_f.read()).hexdigest()[:8]
except OSError:
    # 测试临时目录可能没有图片；仍生成合法地址，避免 SEO 注入整体失败。
    OG_VERSION = '20261206'
IMAGE = BASE + 'og/og-cover.png?v=' + OG_VERSION
TOOL_PAGES = {'404.html', 'offline.html', 'recover.html', 'reset.html'}
# 私页/non-index 页面不对外分享：保留 canonical/title/description，省掉无用的社交卡片。
NO_SOCIAL = TOOL_PAGES | {'history.html', 'wrong.html'}
PAGE_TITLES = {'index.html': 'SAT Math · 练习入口'}
# 分享图是 1200×630 的「SAT Math / Digital SAT 数学 · 计时模考 · 错题复盘」封面，
# 不是某一页的界面截图；alt 描述图片本身。工具页/私页按 NO_SOCIAL 不注入分享卡，
# 所以不需要按页准备 alt 的映射表。
DEFAULT_ALT = 'SAT Math 站封面'
REQUIRED = [
    ('property', 'og:type'), ('property', 'og:site_name'),
    ('property', 'og:title'), ('property', 'og:description'), ('property', 'og:url'),
    ('property', 'og:image'), ('property', 'og:image:alt'),
    ('name', 'twitter:card'), ('name', 'twitter:title'),
    ('name', 'twitter:description'), ('name', 'twitter:image'),
    ('name', 'twitter:image:alt'),
]


def _head(html):
    i = html.lower().find('</head>')
    return (html[:i], html[i:]) if i >= 0 else (html, '')


def _title(head):
    m = re.search(r'<title[^>]*>([\s\S]*?)</title>', head, re.I)
    return re.sub(r'<[^>]+>', '', m.group(1)).strip() if m else ''


def _description(head):
    m = re.search(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)', head, re.I)
    return m.group(1).strip() if m else ''


def _has(head, key):
    return re.search(r'<meta[^>]+(?:property|name)=["\']' + re.escape(key) + r'["\']', head, re.I) is not None


def _canonical(head):
    m = re.search(r'<link[^>]+rel=["\']canonical["\'][^>]+href=["\']([^"\']*)', head, re.I)
    return m.group(1) if m else ''


def _inject_page(name, html):
    head, tail = _head(html)
    title = PAGE_TITLES.get(name) or _title(head)
    desc = _description(head)
    if not title or not desc:
        raise SystemExit('SEO 注入失败：%s 缺 title/description' % name)

    # index 与 drill 共用标题会让搜索结果出现两条同名结果；只改发布件。
    if name in PAGE_TITLES:
        head = re.sub(r'(<title[^>]*>)[\s\S]*?(</title>)', r'\1' + title + r'\2', head, count=1, flags=re.I)
        head = re.sub(r'(<meta[^>]+(?:property|name)=["\'](?:og:title|twitter:title)["\'][^>]+content=["\'])[^"\']*(["\'])',
                      r'\g<1>' + title + r'\2', head, flags=re.I)

    # og:url 必须跟着页面真实的 canonical 走。index 与 jiangyi 的 canonical 不是
    # 文件名本身（前者指向 drill，后者裸入口指向 drill?board=jiangyi）；只按文件名
    # 拼会把分享地址指到另一个页面。
    canonical = _canonical(head) or (BASE + ('drill.html' if name == 'index.html' else name))
    if name in NO_SOCIAL:
        head = re.sub(r'<meta[^>]+(?:property|name)=["\'](?:og|twitter):[^"\']+["\'][^>]*>', '', head, flags=re.I)
        # 错误页/找回页/离线页不是可安装应用，去掉苹果主屏图标引用，少一次无意义请求。
        # history/wrong 虽然不参与索引，但仍是正常练习流程页，保留主屏图标。
        if name in TOOL_PAGES:
            head = re.sub(r'<link[^>]+rel=["\']apple-touch-icon["\'][^>]*>', '', head, flags=re.I)
    else:
        # og:locale 与 og:image:type 不是社交卡片必填项；浏览器/平台会按 URL 与
        # 响应类型推断。删掉这两组重复元信息，保持卡片能力不变并减少发布字节。
        for key in ('og:locale', 'og:image:type'):
            head = re.sub(r'<meta[^>]+(?:property|name)=["\']' + key + r'["\'][^>]*>', '', head, flags=re.I)
    if not _canonical(head):
        tag = '<link rel="canonical" href="%s">' % canonical
        head = head.replace('</title>', '</title>' + tag, 1) if '</title>' in head else head + tag

    # 分享图按内容哈希换 URL：图片更新后社交平台不会继续拿旧卡片。
    head = re.sub(r'https://[^"\']*/og/og-cover\.png\?v=[^"\']+', IMAGE, head)

    alt = DEFAULT_ALT
    missing = []
    def add(key, value, attr='property'):
        if not _has(head, key):
            missing.append('<meta %s="%s" content="%s">' % (attr, key, value))

    if name not in NO_SOCIAL:
        add('og:type', 'website')
        add('og:site_name', 'SAT Math')
        add('og:title', title)
        add('og:description', desc)
        add('og:url', canonical)
        add('og:image', IMAGE)
        add('og:image:alt', alt)
        add('twitter:card', 'summary_large_image', 'name')
        add('twitter:title', title, 'name')
        add('twitter:description', desc, 'name')
        add('twitter:image', IMAGE, 'name')
        add('twitter:image:alt', alt, 'name')
    if missing:
        head = head.rstrip() + ''.join(missing)

    if name == 'drill.html' and 'application/ld+json' not in head:
        data = {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'WebSite', '@id': BASE + '#website', 'url': BASE + 'drill.html',
                    'name': 'SAT Math', 'alternateName': 'SAT Math 题目练习',
                    'description': 'Digital SAT 数学练习、计时模考、错题追踪与讲义复习。',
                    'inLanguage': ['zh-CN', 'en'],
                    'publisher': {'@id': BASE + '#organization'},
                },
                {
                    '@type': 'EducationalOrganization', '@id': BASE + '#organization',
                    'name': 'SAT Math', 'url': BASE + 'about.html',
                    'description': '独立维护的 SAT 数学练习工具，与 College Board 无隶属关系。',
                    'sameAs': ['https://github.com/TimNotCook/SAT-Math'],
                },
            ],
        }
        head += '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '</script>'
    return head + tail


def inject(root):
    changed = 0
    for name in sorted(os.listdir(root)):
        if not name.endswith('.html'):
            continue
        path = os.path.join(root, name)
        html = open(path, encoding='utf-8').read()
        out = _inject_page(name, html)
        if out != html:
            open(path, 'w', encoding='utf-8').write(out)
            changed += 1
    print('SEO 注入：%d 个页面' % changed)
    return changed


def check(root):
    problems = []
    pages = 0
    for name in sorted(os.listdir(root)):
        if not name.endswith('.html'):
            continue
        pages += 1
        html = open(os.path.join(root, name), encoding='utf-8').read()
        head = _head(html)[0]
        if not _title(head):
            problems.append(name + ' 缺 title')
        if not _description(head):
            problems.append(name + ' 缺 description')
        if not _canonical(head):
            problems.append(name + ' 缺 canonical')
        if name not in NO_SOCIAL:
            for attr, key in REQUIRED:
                if not _has(head, key):
                    problems.append('%s 缺 %s' % (name, key))
        elif _has(head, 'og:image') or _has(head, 'twitter:card'):
            problems.append('%s 私页不应带社交卡片' % name)
        # history/wrong 是可安装的练习流程页，发布件必须保留 apple-touch-icon；
        # 只有 404/recover/offline/reset 这类非应用页才允许没有。
        if name not in TOOL_PAGES and not re.search(r'<link[^>]+rel=["\']apple-touch-icon["\']', head, re.I):
            problems.append(name + ' 缺 apple-touch-icon')
        if name == 'drill.html':
            m = re.search(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>', html, re.I)
            if not m:
                problems.append('drill.html 缺 JSON-LD')
            else:
                try:
                    data = json.loads(m.group(1))
                    types = [x.get('@type') for x in data.get('@graph', [])]
                    if 'WebSite' not in types or 'EducationalOrganization' not in types:
                        problems.append('drill.html JSON-LD 类型不全')
                except Exception as exc:
                    problems.append('drill.html JSON-LD 无法解析：%s' % exc)
    if problems:
        for p in problems:
            print('FAIL ' + p)
        return 1
    print('SEO 自检：%d 个页面 PASS' % pages)
    return 0


def main():
    root = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else '_site'
    if '--check' not in sys.argv:
        inject(root)
    return check(root)


if __name__ == '__main__':
    sys.exit(main())
