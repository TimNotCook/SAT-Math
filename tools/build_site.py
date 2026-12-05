#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把「站点运行时」拷进 _site/，作为 GitHub Pages 的发布工件。

以前 pages-deploy 直接 upload `.`，结果是整个仓库都上了 CDN：
`docs/`（122MB 历史文档与截图）、`test/`、`tools/`、`patches/`、`shots-live*/`、
`ci-ocr.log`、`AGENTS.md`、`package.json` 全部可以匿名下载。既慢又泄内部资料。

这里只发布浏览器真正会读的文件：
  1. offline-manifest.json 里列的 80 个运行时文件（页面/脚本/题库/字体/图标）；
  2. sw.js、offline-manifest.json、version.json、manifest.webmanifest、.nojekyll；
  3. vendor/（OCR、PDF 按需加载）、og/（分享封面）。

用法：
  python3 tools/build_site.py            # 输出到 _site/
  python3 tools/build_site.py --check    # 只校验清单完整、不写文件
"""
import json
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '_site')

EXTRA_FILES = ('sw.js', 'offline-manifest.json', 'version.json',
               'manifest.webmanifest', '.nojekyll',
               # 公告：site-chrome.js 每次启动都 fetch('notice.json?cb=…')，
               # 不在离线清单里，发布时漏掉就是每页一个 404、公告永远不显示。
               'notice.json',
               # canary 用它核对线上到底是哪一版；构建时生成，不入库。
               'release.json')
EXTRA_DIRS = ('vendor', 'og')

# 这些目录/文件绝不允许出现在发布工件里（防止有人把清单改宽了）。
FORBIDDEN_PREFIX = ('docs/', 'content/', 'test/', 'tools/', 'patches/', 'shots-live', 'supabase/',
                    '.github/', '.git/')


def load_manifest():
    with open(os.path.join(ROOT, 'offline-manifest.json'), encoding='utf-8') as f:
        return json.load(f)


def collect():
    files = list(load_manifest())
    files += [p for p in EXTRA_FILES if os.path.exists(os.path.join(ROOT, p))]
    for d in EXTRA_DIRS:
        base = os.path.join(ROOT, d)
        if not os.path.isdir(base):
            continue
        for dirpath, _dirnames, names in os.walk(base):
            for n in names:
                full = os.path.join(dirpath, n)
                files.append(os.path.relpath(full, ROOT).replace(os.sep, '/'))
    seen, out = set(), []
    for p in files:
        p = p.replace(os.sep, '/')
        while p.startswith('./'):
            p = p[2:]
        if p and p not in seen:
            seen.add(p)
            out.append(p)
    return out


def check(files):
    problems = []
    for p in files:
        if p.startswith(FORBIDDEN_PREFIX):
            problems.append('清单里混进了不该发布的路径: ' + p)
        if not os.path.isfile(os.path.join(ROOT, p)):
            problems.append('清单里的文件不存在: ' + p)
    for need in ('index.html', 'drill.html', 'sw.js', 'version.json'):
        if need not in files:
            problems.append('缺少必需文件: ' + need)
    return problems


def strip_duplicate_stems(out_root):
    """题干在 data/text.js 里已经有一份（1307/1307 全覆盖），
    data/questions.js 里再存一遍纯属双倍下载。构建时只删发布副本，
    源文件保持可读、可 review。运行时所有渲染都优先读 TD_TEXT，q.stem 只是历史兜底。"""
    path = os.path.join(out_root, 'data', 'questions.js')
    if not os.path.isfile(path):
        return 0
    with open(path, encoding='utf-8') as f:
        src = f.read()
    before = len(src)
    # 匹配 ,"stem":"..."  或  "stem":"...",  （字符串内的 \" 不截断）
    src = re.sub(r',"stem":"(?:\\.|[^"\\])*"', '', src)
    src = re.sub(r'"stem":"(?:\\.|[^"\\])*",', '', src)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(src)
    return before - len(src)

def minify_css(text):
    """发布用的保守压缩：只删注释、折叠空白。

    源文件保持可读（注释解释了每条补丁为什么存在），发布工件不需要这些。
    不做改值级别的压缩（比如合并简写、删 0 单位）——那类优化会改变层叠行为，
    这里的目标是「同样的 CSS，少传 100KB」。
    """
    out = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c == '/' and text.startswith('/*', i):
            j = text.find('*/', i + 2)
            i = n if j < 0 else j + 2
            out.append(' ')
            continue
        if c in '\'"':
            q = c
            out.append(c)
            i += 1
            while i < n:
                ch = text[i]
                out.append(ch)
                if ch == '\\':
                    if i + 1 < n:
                        out.append(text[i + 1])
                        i += 2
                        continue
                elif ch == q:
                    i += 1
                    break
                i += 1
            continue
        if c in ' \t\r\n\f':
            while i < n and text[i] in ' \t\r\n\f':
                i += 1
            out.append(' ')
            continue
        out.append(c)
        i += 1
    css = ''.join(out)
    # 结构符两侧的空格没有意义，去掉能再省一截
    import re
    css = re.sub(r'\s*([{};,])\s*', r'\1', css)
    css = css.replace(';}', '}')
    return css.strip()


def main():
    files = collect()
    problems = check(files)
    if problems:
        for p in problems:
            print('FAIL ' + p)
        return 1
    if '--check' in sys.argv:
        print('发布清单 OK：%d 个文件' % len(files))
        return 0
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    total = 0
    for p in files:
        src = os.path.join(ROOT, p)
        dst = os.path.join(OUT, p)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        shutil.copy2(src, dst)
        if p.endswith('.css'):
            raw = open(src, encoding='utf-8').read()
            mini = minify_css(raw)
            if len(mini.encode()) < len(raw.encode()):
                open(dst, 'w', encoding='utf-8').write(mini)
        total += os.path.getsize(dst)
    saved = strip_duplicate_stems(OUT)
    print('已构建 _site/：%d 个文件，%.1f MB（题库去重省 %.0f KB）'
          % (len(files), total / 1048576.0, saved / 1024.0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
