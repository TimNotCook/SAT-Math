#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给 HTML 里的数据/逻辑脚本加内容哈希版本号，防止浏览器缓存旧题干。

每次题库或代码变化后运行：计算所列 JS 文件内容的短哈希，重写各 HTML 的
<script src="...?v=HASH">。幂等——哈希不变时文件不改动。

用法：python3 bump_assets.py [项目根]
      python3 bump_assets.py --check [项目根]   # 只校验各页版本，不写文件
"""
import os, re, io, sys, hashlib, json
from build_offline_manifest import build as build_offline_manifest

CHECK = '--check' in sys.argv[1:]
_ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
ROOT = os.path.dirname(os.path.abspath(__file__)) if not _ARGS else os.path.abspath(_ARGS[0])

# 参与哈希的文件（顺序固定）
HASH_FILES = [
    'data/questions.js', 'data/text.js', 'data/figures.js',
    'grade-core.js', 'grid-keys.js', 'app-core.js', 'app-ui.js', 'figures.js', 'exam-core.js', 'analysis.js',
    'grade-explain.js', 'exam.js', 'drill.js', 'history-page.js', 'choice-figures.js', 'crossout.js', 'progress-save.js', 'image-import.js', 'bank-loader.js', 'bank-fallback.js',
    'bluebook-shell.js', 'cloud-config.js', 'cloud-account.js', 'folder-backup.js', 'lazy-apps.js',
    'supa-cloud.js', 'draft-cloud.js', 'answer-cloud.js',
    'big-store.js',
    'site-nav.js', 'storage-guard.js', 'scratch-pad.js', 'site-chrome.js', 'dash.js', 'feedback-box.js', 'boot-skeleton.js', 'recover-boot.js', 'wrong-page.js', 'error-journal.js', 'theme.js', 'i18n.js', 'styles-loader.js',
    'styles.css',
    # 讲义复习（jiangyi）：图与数据改动必须能换版本，否则改了也到不了浏览器
    # （本项目已经吃过两次「文件建了但页面拿的是旧缓存」的亏：supa-cloud.js）
    'data/jiangyi.js', 'data/jiangyi_figures.js', 'jiangyi-core.js', 'jiangyi-page.js',
    # 重复题干 alias 映射（改动即换版本，否则错题本归并到不了浏览器）
    'data/aliases.js',
    # 云端 SDK 由脚本在运行时按同一个 ?v= 加载；它自己变了也必须换令牌，
    # 否则浏览器/Service Worker 会继续拿旧 SDK。
    'vendor/cloud/workbuddy-cloud-sdk.js',
    # 账户壳按需插入的云同步 chunk：它随壳的 ?v= 一起加载，内容变了必须换同一个令牌。
    'vendor/cloud/cloud-sync.js',
    # HTML 原始内容参与摘要：文案改动也能刷新缓存（先读原文再替换，幂等不破坏自引用）
    'index.html', '404.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html', 'history.html',
    'recover.html', 'offline.html', 'reset.html',
    # 法律页也换版本：文案改了不能还吃旧缓存
    'privacy.html', 'terms.html', 'about.html', 'licenses.html',
    # Service Worker 自身：逻辑改动也要换版本号（VERSION 行在摘要里被抹掉，避免自指）
    'sw.js',
    # 离线预缓存清单：运行时文件增删会改变它，从而换缓存桶与版本令牌
    'offline-manifest.json', 'manifest.webmanifest', 'manifest-en.webmanifest', 'build_offline_manifest.py',
    # 构建器/压缩器版本也会改变发布字节；锁定文件变了，资产令牌必须跟着变，
    # 否则 Service Worker 会继续拿旧压缩结果。
    'package-lock.json',
    'tools/build_site.py', 'tools/seo_meta.py', 'tools/advanced_minify.mjs', 'tools/css_dead_decl.mjs',
    # 分享图本身变了，页面里的 og:image 版本和发布令牌都必须跟着变，
    # 否则社交平台会继续拿旧卡片。
    'og/og-cover.png',
]
# 需要加版本号的脚本（CSS 也一起，避免样式缓存）
BUMP = [
    'data/questions.js', 'data/text.js', 'data/figures.js',
    'grade-core.js', 'grid-keys.js', 'app-core.js', 'app-ui.js', 'figures.js', 'exam-core.js', 'analysis.js',
    'grade-explain.js', 'exam.js', 'drill.js', 'history-page.js', 'choice-figures.js', 'crossout.js', 'progress-save.js', 'image-import.js', 'bank-loader.js', 'bank-fallback.js',
    'bluebook-shell.js', 'cloud-config.js', 'cloud-account.js', 'folder-backup.js', 'lazy-apps.js',
    'supa-cloud.js', 'draft-cloud.js', 'answer-cloud.js', 'site-nav.js', 'storage-guard.js', 'big-store.js', 'scratch-pad.js', 'recover-boot.js', 'wrong-page.js', 'site-chrome.js', 'dash.js', 'boot-skeleton.js', 'error-journal.js', 'theme.js', 'i18n.js', 'styles.css', 'styles-loader.js', 'feedback-box.js',
    'data/jiangyi.js', 'data/jiangyi_figures.js', 'jiangyi-core.js', 'jiangyi-page.js',
    'data/aliases.js',
    # 首页是纯跳转页、不引任何业务脚本；它唯一的静态引用是 PWA 清单，
    # 让它也带统一令牌，多页版本一致性校验才不会把首页判成 MISSING。
    'manifest.webmanifest',
]
# index.html 是纯跳转壳，不引业务脚本，但它引 manifest.webmanifest；清单也必须跟
# 全站令牌走，否则浏览器会继续拿旧 PWA 清单。它仍不加载 styles.css 或业务脚本。
HTML = ['index.html', 'exam.html', 'drill.html', 'wrong.html', 'jiangyi.html', 'history.html',
        'privacy.html', 'terms.html', 'about.html', 'licenses.html',
        # 恢复页/离线页也加载 theme.js / big-store.js，不纳入就会长期吃旧缓存
        'recover.html', 'offline.html']
# 错误页/重置页只引 PWA 清单，也必须有版本号；但它们不进 page_versions 的
# 强制清单，避免干净检出时（生成行尚未由 CI 写入）--check 误报。
TOOL_HTML = ['404.html', 'reset.html']
VERSIONED_PAGES = HTML + TOOL_HTML
# 字体（fonts/*.woff2?v=f5）的版本号属于字体本身，与站点资产令牌无关：
# 它必须与 styles.css 的 @font-face 一致（tools/site_guard.mjs 校验），但不参与全站 ?v= 同步。
TOKEN = re.compile(r'(?:src|href)="(?!fonts/)[^"]*?\?v=([^"]+)"')


def page_versions(pages=None):
    """按 HTML 读取每页所有 ?v= 值；任何一页缺 token 或一页多值都算不合法。"""
    out = {}
    for name in pages or HTML:
        p = os.path.join(ROOT, name)
        if not os.path.exists(p):
            out[name] = []
            continue
        html = io.open(p, encoding='utf-8').read()
        out[name] = TOKEN.findall(html)
    return out


def assert_versions_synced(expected=None):
    """各页必须都至少带一个 ?v=，每页内部唯一，跨页也唯一。"""
    per = page_versions()
    shown = ' | '.join('%s=%s' % (n, ','.join(sorted(set(v))) if v else 'MISSING') for n, v in per.items())
    bad = []
    for n, vals in per.items():
        if not vals:
            bad.append('%s 没有 ?v=' % n)
        elif len(set(vals)) != 1:
            bad.append('%s 同页多值 %s' % (n, ','.join(sorted(set(vals)))))
    allv = set(v for vals in per.values() for v in vals)
    if len(allv) != 1:
        bad.append('各页版本不同 %s' % ','.join(sorted(allv)))
    if expected is not None and allv != {expected}:
        bad.append('版本未对齐内容哈希 %s ≠ %s' % (','.join(sorted(allv)), expected))
    # 错误页/重置页允许在干净检出时暂时没有 ?v=；一旦写入，就必须与其他页一致。
    for n, vals in page_versions(TOOL_HTML).items():
        if vals and (len(set(vals)) != 1 or (expected is not None and vals[0] != expected)):
            bad.append('%s 版本不一致 %s' % (n, ','.join(sorted(set(vals)))))
    print('page versions :', shown)
    if bad:
        print('FAIL 各页资源版本不一致：' + '；'.join(bad))
        raise SystemExit(1)
    print('PASS 各页资源版本一致：' + sorted(allv)[0])


CONFLICT = re.compile(r'^(?:<<<<<<<|=======|>>>>>>>)', re.M)


def assert_no_conflict_markers():
    """带冲突标记的文件绝不能进哈希/提交：曾有一次 bump 在未解决的
    wrong.html 上运行，把 <<<<<<< HEAD 连同两份重复脚本一起带上线。"""
    bad = []
    for f in HASH_FILES + BUMP:
        p = os.path.join(ROOT, f)
        if not os.path.exists(p):
            continue
        txt = io.open(p, encoding='utf-8', errors='replace').read()
        if CONFLICT.search(txt):
            bad.append(f)
    if bad:
        print('FAIL 这些文件还带 Git 冲突标记：' + '、'.join(bad))
        raise SystemExit(2)


def digest():
    # 离线清单必须先于哈希生成：文件增删会改变清单，从而换缓存桶。
    if not CHECK:
        build_offline_manifest(ROOT, quiet=True)
    h = hashlib.sha256()
    html_names = set(VERSIONED_PAGES)
    for f in HASH_FILES:
        p = os.path.join(ROOT, f)
        if os.path.exists(p):
            h.update(f.encode('utf-8'))
            data = open(p, 'rb').read()
            # HTML 参与摘要时先去掉已写入的 ?v= 令牌，否则每次重跑哈希都会变（非幂等）
            if f in html_names:
                data = re.sub(rb'(\?v=)[0-9a-zA-Z_]+', b'', data)
            if f == 'sw.js':
                data = re.sub(rb"(var VERSION = ')[^']*(';)", rb'\1\2', data)
            h.update(data)
    return h.hexdigest()[:8]


def stamp_sw(v):
    """把 sw.js 的缓存桶名跟构建令牌绑死：每次部署换桶，旧缓存自愈。"""
    p = os.path.join(ROOT, 'sw.js')
    if not os.path.exists(p):
        return False
    s = io.open(p, encoding='utf-8').read()
    new = re.sub(r"(var VERSION = ')[^']*(';)", lambda m: m.group(1) + 'satmath-' + v + m.group(2), s, count=1)
    if new != s:
        io.open(p, 'w', encoding='utf-8').write(new)
        return True
    return False


def sw_version():
    p = os.path.join(ROOT, 'sw.js')
    if not os.path.exists(p):
        return None
    m = re.search(r"var VERSION = '([^']*)';", io.open(p, encoding='utf-8').read())
    return m.group(1) if m else None


def main():
    assert_no_conflict_markers()
    v = digest()
    if CHECK:
        print('asset version:', v)
        assert_versions_synced(v)
        return v
    changed = []
    for name in VERSIONED_PAGES:
        p = os.path.join(ROOT, name)
        if not os.path.exists(p):
            continue
        s = io.open(p, encoding='utf-8').read()
        orig = s
        for src in BUMP:
            # src="path" / src="path?v=old"  (and CSS link href="...")
            for attr in ('src', 'href'):
                pat = re.compile(r'(' + attr + r'=(["\']))' + re.escape(src) + r'(\?v=[^"\']*)?\2')
                s = pat.sub(lambda m: m.group(1) + src + '?v=' + v + m.group(2), s)
        # 内联按需加载不是 src=/href= 属性，单独同步，避免 split 字符串漏版本。
        s = re.sub(r'(data/text\.js\?v=)[0-9a-zA-Z_]+', lambda m: m.group(1) + v, s)
        s = re.sub(r'(i18n-en\.js\?v=)[0-9a-zA-Z_]+', lambda m: m.group(1) + v, s)
        if s != orig:
            io.open(p, 'w', encoding='utf-8').write(s)
            changed.append(name)
    if stamp_sw(v):
        changed.append('sw.js')
    # 版本哨兵：任何页面都能拿它检查自己是不是旧版（含已开了很久、不会自己刷新的标签页）
    # 内容哈希没变时保留原时间戳，否则每次 CI 跑 bump 都会重写 version.json，
    # 06-009 的 `git diff --quiet` 永远失败（Pages 发布门禁自己被自己挡住）。
    version_path = os.path.join(ROOT, 'version.json')
    old_v, old_t = None, 0
    try:
        old = json.loads(io.open(version_path, encoding='utf-8').read())
        old_v, old_t = old.get('v'), int(old.get('t') or 0)
    except Exception:
        pass
    if old_v != v or not old_t:
        io.open(version_path, 'w', encoding='utf-8').write(
            '{"v":"%s","t":%d}\n' % (v, int(__import__('time').time())))
    print('asset version:', v)
    print('updated files :', changed if changed else 'none (already current)')
    print('sw cache       :', sw_version())
    assert_versions_synced(v)
    if sw_version() != 'satmath-' + v:
        print('FAIL sw.js VERSION 未跟随构建令牌：%s ≠ satmath-%s' % (sw_version(), v))
        raise SystemExit(1)
    return v


if __name__ == '__main__':
    main()
