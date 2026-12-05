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


def _load_js_object(path, marker):
    """读取 window.XXX = {...}; 形式的发布副本；只用于构建期校验/裁剪。"""
    with open(path, encoding='utf-8') as f:
        src = f.read()
    at = src.find(marker)
    if at < 0:
        raise RuntimeError('找不到 %s：%s' % (marker, path))
    start = src.find('{', at)
    end = src.rfind('}')
    if start < 0 or end < start:
        raise RuntimeError('对象不完整：%s' % path)
    return json.loads(src[start:end + 1])


def strip_duplicate_stems(out_root):
    """只在 TD_TEXT 确实存了同一题题干时，才从发布版 questions.js 删 q.stem。

    data/text.js 对「与题库逐字相同」的题干做了省略，渲染层靠 text.stem || q.stem。
    因此不能无条件删掉 questions.js 的所有 stem，否则题会被渲染成「题干文字暂缺」。
    源文件保持完整；发布副本只去真正重复的那一份。
    """
    text_path = os.path.join(out_root, 'data', 'text.js')
    q_path = os.path.join(out_root, 'data', 'questions.js')
    if not os.path.isfile(text_path) or not os.path.isfile(q_path):
        return 0
    text = _load_js_object(text_path, 'window.TD_TEXT')
    safe_ids = {qid for qid, v in text.items()
                if isinstance(v, dict) and str(v.get('stem') or '').strip()}
    bank = _load_js_object(q_path, 'window.TD_BANK')
    before = os.path.getsize(q_path)
    removed = 0
    for q in bank.get('questions', []):
        if q.get('id') in safe_ids and 'stem' in q:
            q.pop('stem', None)
            removed += 1
    out = 'window.TD_BANK=' + json.dumps(bank, ensure_ascii=False, separators=(',', ':')) + ';'
    with open(q_path, 'w', encoding='utf-8') as f:
        f.write(out)
    return max(0, before - len(out.encode('utf-8')))


def check_stem_coverage(out_root):
    """构建后硬校验：每道生效题必须有题干（q.stem 或 TD_TEXT[id].stem）。"""
    text = _load_js_object(os.path.join(out_root, 'data', 'text.js'), 'window.TD_TEXT')
    bank = _load_js_object(os.path.join(out_root, 'data', 'questions.js'), 'window.TD_BANK')
    missing = []
    for q in bank.get('questions', []):
        t = text.get(q.get('id')) or {}
        if not str(q.get('stem') or '').strip() and not str(t.get('stem') or '').strip():
            missing.append(str(q.get('id')))
    if missing:
        raise SystemExit('题干覆盖校验失败：%d 题没有题干（例如 %s）' % (len(missing), ', '.join(missing[:8])))
    return len(bank.get('questions', []))


def check_choice_coverage(out_root):
    """构建后硬校验：每道生效 MCQ 至少有两个可渲染选项。

    选项可能来自 TD_TEXT.choices，也可能来自 TD_CHOICE_GRAPHS 的矢量图。
    以前只校验题干，选项被清空时页面会只剩空壳按钮；这里把这一类静默
    内容损坏也挡在构建阶段。"""
    text = _load_js_object(os.path.join(out_root, 'data', 'text.js'), 'window.TD_TEXT')
    bank = _load_js_object(os.path.join(out_root, 'data', 'questions.js'), 'window.TD_BANK')
    fig_path = os.path.join(out_root, 'data', 'figures.js')
    graph_ids = set()
    if os.path.isfile(fig_path):
        with open(fig_path, encoding='utf-8') as f:
            fig_src = f.read()
        graph_ids = set(re.findall(r"TD_CHOICE_GRAPHS\[['\"]([^'\"]+)['\"]\]", fig_src))
    missing = []
    for q in bank.get('questions', []):
        if str(q.get('type') or '').lower() != 'mcq':
            continue
        qid = str(q.get('id') or '')
        t = text.get(qid) or {}
        choices = [v for v in (t.get('choices') or {}).values() if str(v).strip()]
        if len(choices) >= 2:
            continue
        if qid in graph_ids:
            continue
        # 旧裁图通路没有独立的数据文件；显式 figure 列表存在时留给运行时判定。
        if t.get('figure'):
            continue
        missing.append(qid)
    if missing:
        raise SystemExit('选项覆盖校验失败：%d 道 MCQ 没有可渲染选项（例如 %s）' % (len(missing), ', '.join(missing[:8])))
    return len(bank.get('questions', []))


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
    check_stem_coverage(OUT)
    check_choice_coverage(OUT)
    shipped = sum(os.path.getsize(os.path.join(dp, n))
                  for dp, _dn, names in os.walk(OUT) for n in names)
    print('已构建 _site/：%d 个文件，源 %.1f MB → 发布 %.1f MB（压缩+题库去重省 %.0f%%）'
          % (len(files), total / 1048576.0, shipped / 1048576.0,
             (1 - shipped / total) * 100 if total else 0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
