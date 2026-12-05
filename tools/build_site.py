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

MINIFY_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools', '_minify')
sys.path.insert(0, MINIFY_DIR)
try:
    import rcssmin
    import rjsmin
except Exception:  # 压缩器缺失时退回原样发布
    rcssmin = rjsmin = None


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '_site')

EXTRA_FILES = ('sw.js', 'offline-manifest.json', 'version.json', 'robots.txt', 'sitemap.xml',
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



def compact_data_js(out_root):
    """发布副本里的题库/题干把 \\uXXXX 换成 UTF-8 原文。

    rjsmin 只去空白，不动转义；中文被写成 6 字节的 \\uXXXX，整站多背近百 KB。
    只在 _site 里转换，源文件仍保持 ASCII 可 review；解析失败就原样保留，
    绝不让构建把题库写坏。"""
    saved = 0
    for rel, prefix in (('data/questions.js', 'window.TD_BANK='),
                        ('data/text.js', 'window.TD_TEXT=')):
        path = os.path.join(out_root, rel)
        if not os.path.isfile(path):
            continue
        with open(path, encoding='utf-8') as f:
            src = f.read()
        payload = src[len(prefix):].strip() if src.startswith(prefix) else ''
        if payload.endswith(';'):
            payload = payload[:-1]
        try:
            data = json.loads(payload)
        except Exception as e:
            print('WARN 跳过 UTF-8 压缩 %s: %s' % (rel, e))
            continue
        out = prefix + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';'
        out = out.replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
        with open(path, 'w', encoding='utf-8') as f:
            f.write(out)
        saved += len(src.encode('utf-8')) - len(out.encode('utf-8'))
    return saved

def write_optimized(src, dst, rel):
    """CSS/JS 构建期压缩；源文件保持可读，发布件变小。"""
    raw = os.path.getsize(src)
    if rel == 'styles.css' and rcssmin:
        open(dst, 'w', encoding='utf-8').write(rcssmin.cssmin(open(src, encoding='utf-8').read()))
    elif rel.endswith('.js') and rjsmin and not rel.startswith('vendor/'):
        open(dst, 'w', encoding='utf-8').write(rjsmin.jsmin(open(src, encoding='utf-8').read()))
    else:
        shutil.copy2(src, dst)
    return raw, os.path.getsize(dst)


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
    total = shipped = 0
    for p in files:
        src = os.path.join(ROOT, p)
        dst = os.path.join(OUT, p)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        raw, out = write_optimized(src, dst, p)
        total += raw
        shipped += out
    saved = strip_duplicate_stems(OUT)
    saved += compact_data_js(OUT)
    shipped = sum(os.path.getsize(os.path.join(dp, n))
                  for dp, _dn, names in os.walk(OUT) for n in names)
    print('已构建 _site/：%d 个文件，源 %.1f MB → 发布 %.1f MB（压缩+题库去重省 %.0f%%）'
          % (len(files), total / 1048576.0, shipped / 1048576.0,
             (1 - shipped / total) * 100 if total else 0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
