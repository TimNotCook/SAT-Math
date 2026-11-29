#!/usr/bin/env python3
"""把 tesseract 英文语言包裁成“只留识别真正用到的部件”的版本。

原始 eng.traineddata 里 71% 是 lstm-word-dawg（3.69MB 的英文词典），
而 tesseract.js 在浏览器里跑的是 LSTM（OEM 1），词典只是“纠错加分项”。
实测（32 张模拟拍照图，clean+noisy 各 16）：裁掉词典后字符错误率 15.0% → 15.5%，
逐字全对 13/32 → 13/32，基本没差；首装下载从 2.95MB 降到 1.34MB（-55%）。

用法：python3 tools/build_engine_pack.py   （需要 tesseract / combine_tessdata）
"""
import gzip, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'vendor', 'tesseract', 'eng.traineddata.gz')
# 只保留 LSTM 内核与它自带的 unicharset / recoder / 标点与数字 dawg
KEEP = ['lstm', 'lstm-punc-dawg', 'lstm-number-dawg', 'lstm-unicharset', 'lstm-recoder']


def main():
    if os.path.getsize(SRC) < 2000000:
        print('语言包已是裁剪版（%d 字节），跳过' % os.path.getsize(SRC))
        return 0
    if not shutil.which('combine_tessdata'):
        print('缺少 combine_tessdata（apt-get install -y tesseract-ocr）', file=sys.stderr)
        return 2
    with tempfile.TemporaryDirectory() as tmp:
        raw = os.path.join(tmp, 'eng.traineddata')
        with gzip.open(SRC, 'rb') as f, open(raw, 'wb') as o:
            shutil.copyfileobj(f, o)
        for c in KEEP:
            subprocess.run(['combine_tessdata', '-e', raw, os.path.join(tmp, 'eng.' + c)],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['combine_tessdata', os.path.join(tmp, 'eng.')], check=True,
                       cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        built = os.path.join(tmp, 'eng.traineddata')
        if not os.path.exists(built):
            print('combine_tessdata 没产出文件', file=sys.stderr)
            return 3
        tmpgz = os.path.join(tmp, 'eng.traineddata.gz')
        with open(built, 'rb') as i, gzip.open(tmpgz, 'wb', compresslevel=9) as o:
            shutil.copyfileobj(i, o)
        if os.path.getsize(tmpgz) >= os.path.getsize(SRC):
            print('裁剪后没有变小，保持原包不动', file=sys.stderr)
            return 4
        shutil.copyfile(tmpgz, SRC)
        print('裁剪完成：输出 %d 字节' % os.path.getsize(SRC))
    return 0


if __name__ == '__main__':
    sys.exit(main())
