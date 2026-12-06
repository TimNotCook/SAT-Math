"""把发布版 i18n.js 里的英文词典拆成 i18n-en.js（按语言按需加载）。

中文是默认语言，页面里写的就是中文原文；英文是靠 DOM 层替换实现的。
所以词典只有英文一份，775 条整句 + 正则，gzip 约 26KB —— 对中文用户是纯负担。
拆完之后：
  - 中文用户：首屏不下载 i18n-en.js；
  - 英文用户：HTML 里 i18n.js 之前有一段内联判断，lang=en 时 document.write 词典；
  - 运行中切到英文：i18n.js 的 ensureDict() 动态补一次。
"""
import os
import re


def _balanced(src, i):
    """从 src[i]（{ 或 [）配平到收尾，跳过字符串/注释/正则字面量/模板串。"""
    open_c = src[i]
    close_c = '}' if open_c == '{' else ']'
    depth, n, prev = 0, len(src), ''
    while i < n:
        c = src[i]
        if c in '"\'':
            q = c
            i += 1
            while i < n:
                if src[i] == '\\':
                    i += 2
                    continue
                if src[i] == q:
                    break
                i += 1
            i += 1
            prev = q
            continue
        if c == '`':
            i += 1
            while i < n:
                if src[i] == '\\':
                    i += 2
                    continue
                if src[i] == '`':
                    break
                i += 1
            i += 1
            prev = '`'
            continue
        if src[i:i + 2] == '//':
            j = src.find('\n', i)
            i = n if j < 0 else j
            continue
        if src[i:i + 2] == '/*':
            j = src.find('*/', i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == '/' and prev in '[,(:=':
            i += 1
            incls = False
            while i < n:
                ch = src[i]
                if ch == '\\':
                    i += 2
                    continue
                if ch == '[':
                    incls = True
                elif ch == ']':
                    incls = False
                elif ch == '/' and not incls:
                    break
                elif ch == '\n':
                    break
                i += 1
            i += 1
            prev = '/'
            continue
        if c == open_c:
            depth += 1
        elif c == close_c:
            depth -= 1
            if depth == 0:
                return i
        if not c.isspace():
            prev = c
        i += 1
    raise SystemExit('split_i18n: 字面量括号不平衡')


BOOT = (
    '<script>(function(){try{if(localStorage.getItem("tdsat_lang")==="en")'
    'document.write(\'<scr\'+\'ipt defer src="i18n-en.js?v={v}"><\\/scr\'+\'ipt>\');}'
    'catch(e){}})();</script>\n  '
)
BOOT_EXAM = (
    '<script>(function(){try{if(localStorage.getItem("tdsat_lang")==="en"'
    '||/mode=mock/.test(location.search))'
    'document.write(\'<scr\'+\'ipt defer src="i18n-en.js?v={v}"><\\/scr\'+\'ipt>\');}'
    'catch(e){}})();</script>\n  '
)
# 上面 BOOT 里 <\/scr 需要是字面量反斜杠 + 斜杠，写回 HTML 时才是合法关闭标签
BOOT = BOOT.replace('<\\\\/scr', '<\\/scr')

TAG = re.compile(r'<script(?=[^>]*\bsrc="i18n\.js\?v=([0-9a-zA-Z_]+)")[^>]*></script>')


def split(out_root):
    core_path = os.path.join(out_root, 'i18n.js')
    if not os.path.isfile(core_path):
        return 0
    src = open(core_path, encoding='utf-8').read()
    m1 = re.search(r'var EN\s*=\s*(\{)', src)
    m2 = re.search(r'var PATS\s*=\s*(\[)', src)
    if not (m1 and m2):
        return 0
    e1 = _balanced(src, m1.start(1))
    lit1 = src[m1.start(1):e1 + 1]
    e2 = _balanced(src, m2.start(1))
    lit2 = src[m2.start(1):e2 + 1]
    core = (src[:m1.start(1)] + 'global.__TD_I18N_EN || {};' +
            src[e1 + 1:m2.start(1)] + 'global.__TD_I18N_PATS || [];' + src[e2 + 1:])
    en = ('(function(g){g.__TD_I18N_EN=' + lit1 + ';\n'
          'g.__TD_I18N_PATS=' + lit2 + ';})(window);\n')
    en_path = os.path.join(out_root, 'i18n-en.js')
    open(en_path, 'w', encoding='utf-8').write(en)
    open(core_path, 'w', encoding='utf-8').write(core)
    for name in sorted(os.listdir(out_root)):
        if not name.endswith('.html'):
            continue
        fp = os.path.join(out_root, name)
        h = open(fp, encoding='utf-8').read()
        boot = BOOT_EXAM if name == 'exam.html' else BOOT
        h2 = TAG.sub(lambda m: boot.replace('{v}', m.group(1)).replace('{v}', m.group(1)) + m.group(0), h)
        if h2 != h:
            open(fp, 'w', encoding='utf-8').write(h2)
    return len(en)
