#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给发布副本里有 site-nav.js 的页面在 head 加 preload。

导航脚本在 body 末尾才出现，慢网下浏览器要等 HTML 解析到 #appnav 才发现它，
首屏会晚几百毫秒才画出导航。这里只改发布副本，不碰源 HTML，也不改资源版本：
预取地址复用 version.json 的版本号，脚本本身仍是 defer，执行顺序不变。

用法：python3 tools/preload_site_nav.py _site
"""
import json
import os
import sys


def main(root):
    version_path = os.path.join(root, 'version.json')
    with open(version_path, encoding='utf-8') as f:
        version = json.load(f).get('v')
    if not version:
        raise SystemExit('version.json 缺少 v，无法预取导航脚本')

    changed = 0
    for name in os.listdir(root):
        if not name.endswith('.html'):
            continue
        path = os.path.join(root, name)
        with open(path, encoding='utf-8') as f:
            html = f.read()
        if 'site-nav.js' not in html:
            continue
        if 'rel="preload" as="script" href="site-nav.js' in html:
            continue
        tag = '<link rel="preload" as="script" href="site-nav.js?v=%s">' % version
        if '</head>' not in html:
            raise SystemExit('%s 没有 </head>，拒绝盲插预取' % name)
        html = html.replace('</head>', tag + '</head>', 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(html)
        changed += 1
    print('导航预取：%d 个页面' % changed)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '_site')
