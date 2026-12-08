#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把「站点运行时」拷进 _site/，作为 GitHub Pages 的发布工件。

以前 pages-deploy 直接 upload `.`，结果是整个仓库都上了 CDN：
`docs/`（122MB 历史文档与截图）、`test/`、`tools/`、`patches/`、`shots-live*/`、
`ci-ocr.log`、`AGENTS.md`、`package.json` 全部可以匿名下载。既慢又泄内部资料。

这里只发布浏览器真正会读的文件：
  1. offline-manifest.json 里列的 80 个运行时文件（页面/脚本/题库/字体/图标）；
  2. sw.js、offline-manifest.json、version.json、manifest.webmanifest、.nojekyll；
  3. vendor/（WorkBuddy Cloud SDK）、og/（分享封面）。

用法：
  python3 tools/build_site.py            # 输出到 _site/
  python3 tools/build_site.py --check    # 只校验清单完整、不写文件
"""
from split_i18n import split as split_i18n
from seo_meta import inject as inject_seo, check as check_seo
import base64
import hashlib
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

BUILD_INPUTS = ('data/questions.js', 'data/text.js', 'data/figures.js')

EXTRA_FILES = ('sw.js', 'offline-manifest.json', 'version.json', 'robots.txt', 'sitemap.xml',
               'manifest.webmanifest', 'manifest-en.webmanifest', '.nojekyll', 'favicon.ico',
               # 标准安全披露入口：不依赖页面 JS，安全研究者可直接读。
               '.well-known/security.txt',
               # GitHub Pages 的发布工件不对外提供点目录，/…/.well-known/security.txt 实测 404；
               # 根目录再放一份，GitHub Pages 上 /security.txt 可读，Firebase 两处都在。
               'security.txt',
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
    # 整册题库不进离线清单（发布版被拆成分片），但构建期必须拷进来喂 split_bank()。
    for need in BUILD_INPUTS:
        if need not in files and os.path.isfile(os.path.join(ROOT, need)):
            files.append(need)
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
        # data/bank/* 与 i18n-en.js 都是构建期产物，源目录本来就没有。
        if p.startswith('data/bank/') or p == 'i18n-en.js':
            continue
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

# 练习目录首屏只需要能建 CATALOG/算总数的最小字段；题干、答案都不在这里。
# 目录首屏也必须看见 retired / mergedInto / origin，否则 retired 题会被当成活题，
# 在单元目录里多出 2.6 / 2.7 这类空壳板块（2.6 甚至标题只剩编号）。
CATALOG_KEYS = ('id', 'unit', 'no', 'section', 'retired', 'mergedInto', 'origin')
# 退役/归并题不需要整道题进抽题池，但历史成绩单还要显示当时选了什么、
# 正确答案和知识点；只保留 id/节/别名/答案/类型/topic，不保留题干和选项。
# 这样旧记录不会变成「题目暂缺 / 正确 —」，发布件也只多几 KB。
RETIRED_KEYS = CATALOG_KEYS + ('alias', 'answer', 'value', 'type', 'topic')


def split_bank(out_root):
    """把发布版题库按单元拆成分片，供 bank-loader.js 按需加载。

    源仓库的 data/questions.js 保持完整单文件（唯一答案源、测试与 review 都读它）；
    这里只改 _site 里的发布副本，拆完把整册删掉，避免同一份数据发两遍。

    sN.js 是"统计壳"：去掉题干/提示/来源，只留判分与组卷需要的字段。
    开场页要显示每个单元的专项练习数量、结果页要按 id 回查答案，都用得到，
    但题干不在里面 —— 因为 TD_TEXT 只给 196 道题存了题干副本，跨单元渲染
    题干会变成"题干文字暂缺"，所以非当前单元一律不承诺可渲染。
    """
    q_path = os.path.join(out_root, 'data', 'questions.js')
    if not os.path.isfile(q_path):
        return 0
    bank = _load_js_object(q_path, 'window.TD_BANK')
    units = bank.get('units') or []
    questions = bank.get('questions') or []

    def dump(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))

    def dedupe_rows(rows):
        """同一单元内完全相同的翻译/图形只序列化一次，其余键在运行时指向同一个只读对象。"""
        unique, aliases, seen = {}, {}, {}
        for key, value in rows.items():
            sig = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
            if sig in seen:
                aliases[key] = seen[sig]
            else:
                seen[sig] = key
                unique[key] = value
        return unique, aliases

    def alias_js(expr, aliases):
        if not aliases:
            return ''
        pairs = ''.join(
            '%s[%s]=%s[%s];' % (expr, dump(key), expr, dump(canon))
            for key, canon in aliases.items()
        )
        return '(function(o){' + pairs + '})(' + expr + ');'

    def assign_compact(expr, rows):
        """别名本身也有字节成本；只有确实变小才折叠，避免某个分片反而变大。"""
        unique, aliases = dedupe_rows(rows)
        plain = 'Object.assign(%s,%s);' % (expr, dump(rows))
        packed = 'Object.assign(%s,%s);' % (expr, dump(unique)) + alias_js(expr, aliases)
        # 别名语句会被压缩器展开；原始收益太小（如 t4 的 496 B）时，压缩后反而更大。
        if len(plain) - len(packed) < 700:
            return plain
        return packed if len(packed) < len(plain) else plain

    def columnar_push(rows):
        """把一批题目行按「列」发布：键名只在分片头部出现一次，行内只留值。

        分片原本是 JSON 对象数组，每行都重复 12–17 个键名（id/unit/no/source/
        topic/section/answer/type/hint/level/paper/origin/stem…），键名约占这些
        分片体积的 1/6。这里在分片内联一个小解码器，脚本一执行就把列还原成对象
        压进 window.TD_BANK.questions，所以加载器、判分、错题、导出拿到的仍是
        原样的对象，发布件只少了重复的键名。缺失字段用 null 占位、还原时丢弃；
        源数据里一旦真出现 null 值就退回朴素写法，绝不改变数据形状。
        """
        if any(v is None for row in rows for v in row.values()):
            return ('(window.TD_BANK=window.TD_BANK||{"units":[],"questions":[]})'
                    '.questions.push.apply(window.TD_BANK.questions,' + dump(rows) + ');')
        keys = []
        for row in rows:
            for k in row:
                if k not in keys:
                    keys.append(k)
        body = [[row[k] if k in row else None for k in keys] for row in rows]
        return ('(window.TD_BANK=window.TD_BANK||{"units":[],"questions":[]});'
                '(function(K,R){var q=window.TD_BANK.questions,i,j,n,o,r;'
                'for(i=0;i<R.length;i++){r=R[i];o={};'
                'for(j=0;j<K.length;j++){n=r[j];if(n!=null)o[K[j]]=n}q.push(o)}})('
                + dump(keys) + ',' + dump(body) + ');')

    bdir = os.path.join(out_root, 'data', 'bank')
    os.makedirs(bdir, exist_ok=True)
    with open(os.path.join(bdir, 'meta.js'), 'w', encoding='utf-8') as f:
        f.write('window.TD_BANK={"units":' + dump(units) + ',"questions":[]};')

    total = 0
    def release_row(q):
        if q.get('retired') or q.get('mergedInto'):
            return {k: q[k] for k in RETIRED_KEYS if k in q}
        return q

    for u in sorted({int(q.get('unit') or 0) for q in questions}):
        full = [release_row(q) for q in questions if int(q.get('unit') or 0) == u]
        catalog = [{k: q[k] for k in CATALOG_KEYS if k in q} for q in full]
        # 只发完整题 u 与目录壳 c；旧的 s 统计壳没有任何页面再读，发了也是 404 风险。
        for prefix, rows in (('u', full), ('c', catalog)):
            out = columnar_push(rows)
            if prefix == 'u':
                # 记一笔"这个单元的完整题已经到货"，bank-loader.js 靠它决定要不要退回整册。
                out += ('(window.__TD_BANK_FULL=window.__TD_BANK_FULL||[]).push(%d);' % u)
            path = os.path.join(bdir, '%s%d.js' % (prefix, u))
            with open(path, 'w', encoding='utf-8') as f:
                f.write(out)
            total += os.path.getsize(path)
    os.remove(q_path)

    # 题干/选项同样只发需要的单元：exam?unit=3 用不到另外三个单元的选项文本。
    # TD_TEXT 的键就是题 id，按题库里的 unit 归属分组，和 uN/sN 一一对应。
    t_path = os.path.join(out_root, 'data', 'text.js')
    if os.path.isfile(t_path):
        texts = _load_js_object(t_path, 'window.TD_TEXT')
        unit_of = {str(q.get('id')): int(q.get('unit') or 0) for q in questions}
        groups = {}
        for qid, row in texts.items():
            groups.setdefault(unit_of.get(qid, 0), {})[qid] = row
        for u, rows in sorted(groups.items()):
            out = ('(window.TD_TEXT=window.TD_TEXT||{});' + assign_compact('window.TD_TEXT', rows) +
                   '(window.__TD_TEXT_UNITS=window.__TD_TEXT_UNITS||[]).push(%d);' % u)
            path = os.path.join(bdir, 't%d.js' % u)
            with open(path, 'w', encoding='utf-8') as f:
                f.write(out)
            total += os.path.getsize(path)
        os.remove(t_path)

    # 题图规格（data/figures.js，133KB 源 / 28KB gzip）也按单元：exam?unit=N 一页只画一个单元的图。
    fig_path = os.path.join(out_root, 'data', 'figures.js')
    if os.path.isfile(fig_path):
        specs = _load_js_via_node(fig_path, 'TD_FIG_SPECS')
        choice = _load_js_via_node(fig_path, 'TD_CHOICE_GRAPHS')
        fgroups = {}
        cgroups = {}
        for qid, spec in specs.items():
            u = unit_of.get(str(qid))
            if u is None:
                continue
            fgroups.setdefault(u, {})[qid] = spec
        # 选项图以前只留在 data/figures.js，而整册会被分片替换并删除；
        # 发布版里 U1-01 等 5 道题的选项图因此整块消失，按钮只剩 A/B/C/D。
        # 和题图一起按单元发到 fN，既完整又不增加额外请求。
        for qid, spec in choice.items():
            u = unit_of.get(str(qid))
            if u is None:
                continue
            cgroups.setdefault(u, {})[qid] = spec
        for u in sorted(set(fgroups) | set(cgroups)):
            rows = fgroups.get(u, {})
            crows = cgroups.get(u, {})
            out = ('(window.TD_FIG_SPECS=window.TD_FIG_SPECS||{});' + assign_compact('window.TD_FIG_SPECS', rows) +
                   '(window.__TD_FIG_UNITS=window.__TD_FIG_UNITS||[]).push(%d);' % u)
            if crows:
                out += ('(window.TD_CHOICE_GRAPHS=window.TD_CHOICE_GRAPHS||{});' +
                        assign_compact('window.TD_CHOICE_GRAPHS', crows))
            fp = os.path.join(bdir, 'f%d.js' % u)
            open(fp, 'w', encoding='utf-8').write(out)
            total += os.path.getsize(fp)
        os.remove(fig_path)

    return total


def write_optimized(src, dst, rel):
    """CSS/JS 构建期压缩；源文件保持可读，发布件变小。"""
    raw = os.path.getsize(src)
    if rel == 'styles.css' and rcssmin:
        open(dst, 'w', encoding='utf-8').write(rcssmin.cssmin(open(src, encoding='utf-8').read()))
    elif rel.endswith('.html') and rcssmin:
        # 页面里的 <style> 是首屏兜底，量不大但每页都有一块；构建时顺手压掉
        # 空白和注释，不改源文件可读性。只动 style，不碰内联 script。
        html = open(src, encoding='utf-8').read()
        html = re.sub(
            r'(<style\b[^>]*>)([\s\S]*?)(</style>)',
            lambda m: m.group(1) + rcssmin.cssmin(m.group(2)) + m.group(3),
            html,
        )
        open(dst, 'w', encoding='utf-8').write(html)
    elif rel.endswith('.js') and rjsmin and not rel.startswith('vendor/'):
        open(dst, 'w', encoding='utf-8').write(rjsmin.jsmin(open(src, encoding='utf-8').read()))
    else:
        shutil.copy2(src, dst)
    return raw, os.path.getsize(dst)


def _load_js_via_node(path, name):
    """data/figures.js 是带注释和单引号的 JS 字面量，JSON 解不了；交给 node 求值。"""
    import json as _json
    import subprocess
    code = ("const vm=require('vm'),fs=require('fs');"
            "const sb={window:{},document:{documentElement:{setAttribute(){}}}};vm.createContext(sb);"
            "vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sb);"
            "process.stdout.write(JSON.stringify(sb.window.%s||{}));" % name)
    r = subprocess.run(['node', '-e', code, path], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit('node 解析失败：%s' % r.stderr[-300:])
    return _json.loads(r.stdout or '{}')


def harden_csp(out_root):
    """发布件去掉 script-src 的 unsafe-inline，改为逐页 sha256 哈希。

    页面里的内联 script 都是构建期固定的启动/兜底代码，没有动态拼字符串；
    给每页实际的内联脚本算 sha256，浏览器只执行哈希匹配的那几段。源文件保留
    unsafe-inline（本地 file:// 直接打开仍可用），只收紧线上发布件。
    """
    changed = 0
    for dp, _dn, names in os.walk(out_root):
        for name in names:
            if not name.endswith('.html'):
                continue
            path = os.path.join(dp, name)
            html = open(path, encoding='utf-8').read()
            scripts = re.findall(r'<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>', html, flags=re.I)
            hashes = []
            for body in scripts:
                if not body.strip():
                    continue
                digest = hashlib.sha256(body.encode('utf-8')).digest()
                h = base64.b64encode(digest).decode('ascii')
                if h not in hashes:
                    hashes.append(h)
            expr = "script-src 'self'" + (''.join(" 'sha256-%s'" % h for h in hashes) if hashes else '')
            new, n = re.subn(r"script-src 'self' 'unsafe-inline'", expr, html, count=1)
            if n:
                open(path, 'w', encoding='utf-8').write(new)
                changed += 1
            if re.search(r"script-src[^;]*'unsafe-inline'", new):
                raise SystemExit('CSP 收紧失败：%s 的 script-src 仍允许 unsafe-inline' % path)
    print('CSP 收紧：%d 个页面的内联脚本改为 sha256 白名单' % changed)
    return changed


CSS_VAR_GLUE = re.compile(r'var\(--[^()]*\)([^ \t\n\r\f,;)}!])')


def check_css_var_glue(out_root):
    """发布件里不允许出现 `var(--x)0` / `var(--x)*-1` 这种压缩产出的粘连同值。

    2026-12-08 实测：csso 的 restructure 会把 `margin:var(--sp2) 0 var(--sp1)`
    压成 `var(--sp2)0`，Chrome 恰好能吃，Safari 与严格解析器不保证——一旦整条
    声明被丢，间距/内距就静默消失（wrong.html 的图片导入面板丢了 4 条）。
    advanced_minify.mjs 会用 tools/lib/css_fix.mjs 修回来；这里是发布前的最后一道闸：
    修不好就让构建失败，绝不把坏 CSS 推上线。
    """
    bad = []
    targets = []
    for dp, _dn, names in os.walk(out_root):
        for name in names:
            if name.endswith('.html') or name == 'styles.css':
                targets.append(os.path.join(dp, name))
    for path in targets:
        text = open(path, encoding='utf-8', errors='ignore').read()
        for m in CSS_VAR_GLUE.finditer(text):
            line = text.count('\n', 0, m.start()) + 1
            bad.append('%s:%d → var(...)%s' % (os.path.relpath(path, out_root), line, m.group(1)))
    if bad:
        for b in bad[:10]:
            print('FAIL CSS var() 粘连：' + b)
        print('FAIL 共 %d 处 var() 被压缩粘住，拒绝发布（看 tools/lib/css_fix.mjs）' % len(bad))
        return 1
    print('CSS var() 粘连检查：%d 个文件 PASS' % len(targets))
    return 0


def advanced_minify(out_root):
    """发布件再做一遍语义级压缩（terser/csso）。

    处理根目录运行时 JS、data 下的题库/讲义分片与 styles.css；
    依赖缺失时安静跳过，基础压缩版本仍然可用。"""
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'advanced_minify.mjs')
    if not os.path.isfile(script):
        return
    import subprocess
    r = subprocess.run(['node', script, out_root], capture_output=True, text=True)
    if r.returncode != 0:
        print('WARN 进阶压缩跳过：%s' % (r.stderr.strip()[-300:] or r.stdout.strip()[-300:]))
        return
    if r.stdout.strip():
        print(r.stdout.strip())


def minify_html_whitespace(out_root):
    """发布页去缩进/注释：只压缩标签外的空白，保留 script/style/pre/textarea 原文。

    浏览器本就把连续空白折叠成一个空格，这里只是把源码里的换行与缩进提前折掉；
    不改任何标签、属性、文本顺序，也不动内联脚本，避免影响 CSP 哈希与题库模板。
    """
    protected = re.compile(r'(<(script|style|pre|textarea)\b[^>]*>)([\s\S]*?)(</\2\s*>)', re.I)
    saved = 0
    for name in sorted(os.listdir(out_root)):
        if not name.endswith('.html'):
            continue
        path = os.path.join(out_root, name)
        if not os.path.isfile(path):
            continue
        src = open(path, encoding='utf-8').read()
        parts = []
        pos = 0
        for m in protected.finditer(src):
            outside = src[pos:m.start()]
            outside = re.sub(r'<!--[\s\S]*?-->', '', outside)
            outside = re.sub(r'[ \t\r\n]+', ' ', outside)
            parts.append(outside)
            parts.append(m.group(0))
            pos = m.end()
        outside = src[pos:]
        outside = re.sub(r'<!--[\s\S]*?-->', '', outside)
        outside = re.sub(r'[ \t\r\n]+', ' ', outside)
        parts.append(outside)
        out = ''.join(parts).strip()
        # 块级标签之间的空白不会形成可见内容，折成单空格后再去掉，省字节且不改布局。
        block = (r'div|section|main|header|footer|nav|ul|ol|li|p|h[1-6]|table|thead|tbody|'
                 r'tr|td|th|form|figure|figcaption|article|aside|details|summary|dialog|head|body|html')
        out = re.sub(r'(</(?:' + block + r')>) (<(?:' + block + r')(?:\s|>))', r'\1\2', out, flags=re.I)
        if len(out.encode('utf-8')) < len(src.encode('utf-8')):
            old = len(src.encode('utf-8'))
            open(path, 'w', encoding='utf-8').write(out)
            saved += old - len(out.encode('utf-8'))
    if saved:
        print('HTML 空白压缩：省 %d 字节' % saved)
    return saved


def minify_json_assets(out_root):
    """清单/Manifest 只给程序读，发布件去掉缩进；源文件保持可读。"""
    saved = 0
    for name in ('manifest.webmanifest', 'offline-manifest.json', 'notice.json'):
        path = os.path.join(out_root, name)
        if not os.path.isfile(path):
            continue
        old = os.path.getsize(path)
        try:
            data = json.load(open(path, encoding='utf-8'))
            out = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
        except Exception as exc:
            print('WARN 跳过 JSON 压缩 %s：%s' % (name, exc))
            continue
        if len(out.encode('utf-8')) < old:
            open(path, 'w', encoding='utf-8').write(out)
            saved += old - os.path.getsize(path)
    if saved:
        print('JSON 清单压缩：省 %d 字节' % saved)
    return saved


def minify_crawler_files(out_root):
    """robots/sitemap 只给爬虫读：去掉注释与缩进空白，规则/URL 一条不少。"""
    saved = 0
    robots = os.path.join(out_root, 'robots.txt')
    if os.path.isfile(robots):
        old = os.path.getsize(robots)
        lines = [ln.rstrip() for ln in open(robots, encoding='utf-8').read().splitlines()]
        out = '\n'.join(ln for ln in lines if ln and not ln.lstrip().startswith('#')) + '\n'
        if len(out.encode('utf-8')) < old:
            open(robots, 'w', encoding='utf-8').write(out)
            saved += old - os.path.getsize(robots)
    sitemap = os.path.join(out_root, 'sitemap.xml')
    if os.path.isfile(sitemap):
        old = os.path.getsize(sitemap)
        text = open(sitemap, encoding='utf-8').read()
        # Google/Bing 均忽略 changefreq/priority；URL 不变，去掉这两类冗余节点。
        text = re.sub(r'<(?:changefreq|priority)>[^<]*</(?:changefreq|priority)>', '', text)
        out = re.sub(r'>\s+<', '><', text).strip()
        if len(out.encode('utf-8')) < old:
            open(sitemap, 'w', encoding='utf-8').write(out)
            saved += old - os.path.getsize(sitemap)
    if saved:
        print('爬虫文件压缩：省 %d 字节' % saved)
    return saved


def check_css_comments():
    """发布前拦一道：注释里出现游离的 */ 或嵌套 /* 会让整段规则被浏览器丢弃。

    真实事故：styles.css 一句注释把 `--ex-*` 与 `--paper` 之间误写成斜杠星号，
    注释提前结束，后面暗色「液态玻璃」规则整段判非法、线上从未生效。
    构建期拦截比事后找像素差异便宜得多。
    """
    import re
    bad = []

    def scan(label, css):
        inside = False
        line = 1
        i = 0
        while i < len(css) - 1:
            two = css[i:i + 2]
            if not inside and two == '/*':
                inside = True
                i += 2
                continue
            if inside and two == '*/':
                inside = False
                i += 2
                continue
            if not inside and two == '*/':
                bad.append('%s:%d 注释外出现 */（前面注释被提前截断）' % (label, line))
                i += 2
                continue
            if inside and two == '/*':
                bad.append('%s:%d 注释内又开 /*（CSS 注释不能嵌套）' % (label, line))
                i += 2
                continue
            if css[i] == '\n':
                line += 1
            i += 1
        if inside:
            bad.append('%s:%d 注释没有闭合' % (label, line))

    with open(os.path.join(ROOT, 'styles.css'), encoding='utf-8') as fh:
        scan('styles.css', fh.read())
    for name in sorted(os.listdir(ROOT)):
        if not name.endswith('.html'):
            continue
        with open(os.path.join(ROOT, name), encoding='utf-8') as fh:
            html = fh.read()
        for m in re.finditer(r'<style[^>]*>([\s\S]*?)</style>', html):
            scan(name, m.group(1))
    for issue in bad:
        print('FAIL ' + issue)
    print('CSS 注释闸门：%s' % ('%d 处问题' % len(bad) if bad else '样式表与全部页面内联样式结构完整 PASS'))
    return 1 if bad else 0


def main():
    files = collect()
    problems = check(files)
    if problems:
        for p in problems:
            print('FAIL ' + p)
        return 1
    if check_css_comments():
        return 1
    if '--check' in sys.argv:
        # collect() 含 3 个构建期整册题库输入；发布时它们被拆成 data/bank/*.js，
        # _site 里不存在整册文件。--check 报发布件数量，避免“94 个文件”与
        # 实际 91 个输出对不上。
        published = [p for p in files if p not in BUILD_INPUTS]
        print('发布清单 OK：%d 个文件' % len(published))
        return 0
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    total = shipped = 0
    for p in files:
        if p.startswith('data/bank/') or p == 'i18n-en.js':
            continue  # 构建期由 split_bank() / split_i18n() 生成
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
    split_bank(OUT)
    print("i18n 词典拆分：%d 字节" % split_i18n(OUT))
    inject_seo(OUT)
    advanced_minify(OUT)
    minify_html_whitespace(OUT)
    minify_json_assets(OUT)
    minify_crawler_files(OUT)
    harden_csp(OUT)
    if check_css_var_glue(OUT):
        return 1
    if check_seo(OUT):
        return 1
    actual_files = sum(1 for dp, _dn, names in os.walk(OUT) for n in names)
    shipped = sum(os.path.getsize(os.path.join(dp, n))
                  for dp, _dn, names in os.walk(OUT) for n in names)
    print('已构建 _site/：%d 个文件，源 %.1f MB → 发布 %.1f MB（压缩+题库去重省 %.0f%%）'
          % (actual_files, total / 1048576.0, shipped / 1048576.0,
             (1 - shipped / total) * 100 if total else 0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
