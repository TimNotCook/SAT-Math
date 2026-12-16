#!/usr/bin/env python3
"""意见箱归档：把 ntfy 上的反馈抄进一条滚动分支，巡检不再靠 12 小时缓存。

ntfy.sh 的 cache-duration 是服务端配置（ntfy.sh 固定 12h），客户端只有一个
`Cache: no` 开关，改不小也改不大。所以「多久读一次」决定漏不漏：读得比 12 小时
稀，中间那段就永久丢了。

这个脚本由 .github/workflows/feedback-archive.yml 每 6 小时跑一次：抓一次
意见箱、跟上一版归档合并、按天数裁掉老条目，再把结果推到 feedback-archive
分支（orphan + force push，只有一份文件、没有历史堆积）。周更的巡检直接读
这个分支的 archive.ndjson，跟 ntfy 缓存窗口无关。

用法：
    python3 tools/feedback_archive.py --merge prev.ndjson --out archive.ndjson
    python3 tools/feedback_archive.py --input fixture.ndjson --out out.ndjson   # 离线自测

退出码：抓取失败返回 1（让 Action 变红），没有新条目返回 0。
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request

TOPIC_URL = "https://ntfy.sh/satmath-fb-9k4x7m2q/json?poll=1&since=all"
KIND = "satmath-feedback"
DEFAULT_RETAIN_DAYS = 30
MAX_TEXT = 1200
MAX_RECORDS = 5000


def parse_line(line: str):
    """一行 ndjson → 反馈记录；不是反馈就返回 None。

    payload 藏在 message 里，而且是被转义过一次的 JSON 字符串，必须二次解析；
    解析不出来的一律当测试消息丢掉，不许把异常当成「有反馈」。
    """
    line = line.strip()
    if not line:
        return None
    try:
        msg = json.loads(line)
    except ValueError:
        return None
    if not isinstance(msg, dict):
        return None
    payload = msg.get("message")
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except ValueError:
            return None
    if not isinstance(payload, dict) or payload.get("kind") != KIND:
        return None

    text = payload.get("text")
    if not isinstance(text, str):
        text = ""
    text = text.strip()[:MAX_TEXT]
    page = payload.get("page")
    page = page if isinstance(page, str) and page else ""
    at = payload.get("at")
    at = at if isinstance(at, str) and at else ""

    att = msg.get("attachment")
    attach = None
    if isinstance(att, dict) and isinstance(att.get("url"), str):
        attach = {
            "url": att.get("url"),
            "name": att.get("name") or "",
            "expires": att.get("expires"),
        }

    mid = msg.get("id")
    when = msg.get("time")
    if not isinstance(when, (int, float)):
        when = 0
    if not mid and not (at or text):
        return None
    if not text and not attach:
        return None
    return {
        "id": mid or "",
        "time": int(when),
        "at": at,
        "page": page,
        "text": text,
        "image": bool(attach or payload.get("image")),
        "attachment": attach,
    }


def fingerprint(rec: dict) -> str:
    """同一份内容重投时 id 会变（比如队列重试），用内容指纹去重。"""
    return "\u0001".join([rec.get("at") or "", rec.get("page") or "", rec.get("text") or ""])


def load_ndjson(path: str):
    out = []
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                if isinstance(rec, dict):
                    out.append(rec)
    except FileNotFoundError:
        return []
    return out


def merge(old, new, retain_days: int, now: int | None = None):
    """按 id/内容指纹去重，再按保留天数裁剪。返回 (合并结果, 新增条数)。"""
    now = int(time.time()) if now is None else now
    cutoff = now - retain_days * 86400
    seen_ids, seen_fp, kept = set(), set(), []
    added = 0
    for rec in list(old) + list(new):
        if not isinstance(rec, dict):
            continue
        rid = rec.get("id") or ""
        fp = fingerprint(rec)
        if (rid and rid in seen_ids) or (fp and fp in seen_fp):
            continue
        if rid:
            seen_ids.add(rid)
        if fp:
            seen_fp.add(fp)
        when = rec.get("time")
        when = when if isinstance(when, (int, float)) else 0
        # time 缺失（旧版记录）时保留，宁可多看一条也不丢
        if when and when < cutoff:
            continue
        kept.append(rec)
    kept.sort(key=lambda r: (r.get("time") or 0, r.get("id") or ""))
    if len(kept) > MAX_RECORDS:
        kept = kept[-MAX_RECORDS:]
    old_ids = {(r.get("id") or "") for r in old if r.get("id")}
    old_fp = {fingerprint(r) for r in old if fingerprint(r)}
    added = sum(1 for r in kept
                if (r.get("id") or "") not in old_ids and fingerprint(r) not in old_fp)
    return kept, added


def fetch(url: str = TOPIC_URL) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "satmath-feedback-archive"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="归档 SAT Math 意见箱")
    ap.add_argument("--input", help="离线：读本地 ntfy ndjson，不联网")
    ap.add_argument("--merge", help="上一版归档，先读进来一起合并")
    ap.add_argument("--out", default="archive.ndjson", help="输出路径")
    ap.add_argument("--retain-days", type=int, default=DEFAULT_RETAIN_DAYS)
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    try:
        raw = open(args.input, encoding="utf-8").read() if args.input else fetch()
    except (urllib.error.URLError, OSError, TimeoutError) as exc:
        print(f"抓取意见箱失败：{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    fresh = [r for r in (parse_line(l) for l in raw.splitlines()) if r]
    old = load_ndjson(args.merge) if args.merge else []
    kept, added = merge(old, fresh, args.retain_days)
    with open(args.out, "w", encoding="utf-8") as fh:
        for rec in kept:
            fh.write(json.dumps(rec, ensure_ascii=False, sort_keys=True) + "\n")
    if not args.quiet:
        print(f"本次抓到 {len(fresh)} 条，新增 {added} 条，归档共 {len(kept)} 条（保留 {args.retain_days} 天）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
