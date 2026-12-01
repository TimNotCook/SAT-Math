#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成离线预缓存清单 offline-manifest.json。

清单只收运行时会用到的本地静态文件（HTML、根目录 JS/CSS、题库、字体、vendor、图片、
PWA manifest 与图标），不把 docs / test / shots / tools 这些开发目录塞进手机缓存。

用法：python3 build_offline_manifest.py [项目根]
      python3 bump_assets.py 会在打包时自动调用。
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))

ROOT_GLOBS = ('.html', '.css', '.js', '.json')
RUNTIME_DIRS = ('data', 'fonts', 'vendor', 'images', 'icons')
EXTRA = ('manifest.webmanifest', 'version.json')
# 根目录里明显不属于运行时的东西；题库 JSON 是给工具/导入用的，页面实际读 data/*.js，
# 但一起缓存也不大，且离线导入功能可能用到，保留。
ROOT_SKIP = {
    'package.json', 'package-lock.json', 'sw.js', 'offline-manifest.json',
    'match_eval.mjs', 'verify_site.mjs',
}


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
                rel = os.path.relpath(os.path.join(dirpath, fn), root).replace(os.sep, '/')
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
