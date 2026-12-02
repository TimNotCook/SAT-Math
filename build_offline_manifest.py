#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成离线预缓存清单 offline-manifest.json。

清单只收运行时会用到的本地静态文件（HTML、根目录 JS/CSS、题库、字体、vendor、图片、
PWA manifest 与图标），不把 docs / test / shots / tools 这些开发目录塞进手机缓存。

初始清单故意保持轻量（约 4MB）：题库 JSON、旧 questions.js、Tesseract OCR 与 PDF 引擎
不进首装。它们只在用户真正打开图片/PDF 导入时按需缓存，避免 iPad 上 13MB 预缓存
拖到 Service Worker 安装超时，结果一个页面都没缓存下来。
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))

ROOT_GLOBS = ('.html', '.css', '.js')
RUNTIME_DIRS = ('data', 'fonts', 'vendor', 'images', 'icons')
EXTRA = ('manifest.webmanifest', 'version.json')
# 根目录里明显不属于运行时的东西；题库 JSON 是给工具/导入用的，页面实际读 data/*.js。
ROOT_SKIP = {
    'package.json', 'package-lock.json', 'sw.js', 'offline-manifest.json',
    'match_eval.mjs', 'verify_site.mjs', 'questions.js',
}
# 首装不带的大件：OCR 与 PDF 引擎在对应功能真正打开时再按需缓存。
DIR_SKIP = ('vendor/tesseract/', 'vendor/pdf')
# 页面不 fetch JSON（题库以 data/*.js 全局脚本加载）；JSON 只给工具/导入脚本用。
SKIP_JSON = True


def wanted(path):
    name = os.path.basename(path)
    if path in ROOT_SKIP:
        return False
    if name.startswith('.') or name.endswith('.map'):
        return False
    return True


def collect(root=ROOT):
    out = set()
    for name in os.listdir(root):
        full = os.path.join(root, name)
        if not os.path.isfile(full):
            continue
        if name.endswith(ROOT_GLOBS) and wanted(name):
            out.add(name)
    for d in RUNTIME_DIRS:
        base = os.path.join(root, d)
        if not os.path.isdir(base):
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [x for x in dirnames if not x.startswith('.')]
            for fn in filenames:
                if fn.startswith('.') or fn.endswith('.map'):
                    continue
                if SKIP_JSON and fn.endswith('.json'):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, fn), root).replace(os.sep, '/')
                if rel.startswith(DIR_SKIP):
                    continue
                out.add(rel)
    for name in EXTRA:
        if os.path.isfile(os.path.join(root, name)):
            out.add(name)
    return sorted(out)


def build(root=ROOT, quiet=False):
    files = collect(root)
    path = os.path.join(root, 'offline-manifest.json')
    text = json.dumps(files, ensure_ascii=False, indent=1) + '\n'
    old = None
    if os.path.exists(path):
        try:
            old = open(path, encoding='utf-8').read()
        except Exception:
            old = None
    if old != text:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
    if not quiet:
        print('offline manifest: %d files, %.1f KB' % (len(files), len(text.encode('utf-8')) / 1024.0))
    return files


if __name__ == '__main__':
    root = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else ROOT
    build(root)
