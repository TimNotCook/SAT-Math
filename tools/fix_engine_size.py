#!/usr/bin/env python3
"""把识别语言包的实际字节数写回前端预取清单（ENGINE_FILES / ENGINE_TOTAL）。"""
import re
import sys
from pathlib import Path

size = int(sys.argv[1])
path = Path(__file__).resolve().parent.parent / 'image-import.js'
text = path.read_text(encoding='utf-8')

text, n1 = re.subn(r"(\['vendor/tesseract/eng\.traineddata\.gz',\s*)\d+(\])",
                   lambda m: m.group(1) + str(size) + m.group(2), text)
text, n2 = re.subn(r"(var ENGINE_TOTAL = 3938657 \+ )\d+( \+ 123724 \+ 66995)",
                   lambda m: m.group(1) + str(size) + m.group(2), text)
if not (n1 and n2):
    raise SystemExit('未找到语言包登记位置 n1=%d n2=%d' % (n1, n2))

path.write_text(text, encoding='utf-8')
print('语言包登记字节数：%d' % size)
