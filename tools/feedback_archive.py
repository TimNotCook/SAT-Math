#!/usr/bin/env python3
"""意见箱归档：把 ntfy 上的反馈与附件副本归档到滚动分支，并把新反馈桥接回 ntfy.sh。

背景（实测确认）：
- ntfy.sh 官方负载均衡（ntlb）已对一切带浏览器 Origin 的请求返回 403 blocked，
  网页直连 ntfy.sh 必败。意见箱前端改为直投开放 CORS 的 ntfy.envs.net 同名 topic。
- ntfy 缓存窗口服务端固定：文字约 12 小时、附件约 3 小时。原来每 6 小时抓一次
  只存链接，附件在读取时早已 404（见 docs/feedback/2026-12-07.md）。

本脚本由 .github/workflows/feedback-archive.yml 每 20 分钟跑一次：
1. 同时拉取 ntfy.envs.net（主源）与 ntfy.sh（桥接回流与历史）两个源；至少一个源成功即可继续。
2. 按 id 与内容指纹去重合并：同一条反馈的文字消息与附件消息合并为一条，保留全部附件地址，
   不再因先收到文字消息而把后到的附件消息当重复丢弃。
3. 开启 --files-dir 时把附件中的光栅图片（JPEG/PNG/GIF/WebP，按魔数校验）下载存到该目录，
   内容 sha1 命名，30 天窗口外的图片同步清理，根治附件 3 小时过期。
4. 开启 --bridge 时把尚未桥接的新反馈 POST 回 https://ntfy.sh（服务端请求不带 Origin，
   200 必达），Tim 手机原有的 ntfy.sh topic 订阅照常收到通知；已桥接指纹写入归档记录，
   下轮不重复推送；桥接失败不标记，下轮自动重试。

用法：
    python3 tools/feedback_archive.py --merge prev.ndjson --out archive.ndjson
    python3 tools/feedback_archive.py --input fixture.ndjson --out out.ndjson   # 离线自测（不联网）

退出码：离线读文件失败或在线所有源均抓取失败返回 1（让 Action 变红），正常处理完返回 0。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

TOPIC = "satmath-fb-9k4x7m2q"
NTFY_SH_BASE = "https://ntfy.sh"
NTFY_ENVS_BASE = "https://ntfy.envs.net"
TOPIC_URL = f"{NTFY_SH_BASE}/{TOPIC}/json?poll=1&since=all"
DEFAULT_SOURCES = [
    f"{NTFY_ENVS_BASE}/{TOPIC}/json?poll=1&since=all",
    TOPIC_URL,
]
DEFAULT_BRIDGE_URL = f"{NTFY_SH_BASE}/"
ALLOWED_FILE_PREFIXES = (
    f"{NTFY_ENVS_BASE}/file/",
    f"{NTFY_SH_BASE}/file/",
)
KIND = "satmath-feedback"
DEFAULT_RETAIN_DAYS = 30
MAX_TEXT = 1200
MAX_RECORDS = 5000
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_BRIDGE_PER_RUN = 100


def known_pages(root: str | None = None):
    """站点真实页面白名单：仓库根下的 *.html。

    page 是浏览器上报的 location.pathname，只有本站真实页面才有意义。
    伪造/垃圾条目（例如探测脚本写的 page="probe.html"）不该进公开归档，
    否则会靠 merge(prev) 一路传承 30 天。白名单从仓库文件动态推导，
    新增页面自动生效，不需要改这里。
    """
    base = root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    try:
        return {name for name in os.listdir(base) if name.endswith(".html")}
    except OSError:
        return set()


def parse_line(line: str, pages=None):
    """一行 ntfy ndjson → 反馈记录；不是反馈就返回 None。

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
    # 端到端自测标记：验收脚本用真实 topic 实测投递后无需清理，自动跳过不入归档、不桥接
    if "[fb-selftest]" in text:
        return None
    page = payload.get("page")
    page = page if isinstance(page, str) and page else ""
    # 页面白名单：page 非空却不在本站页面里，说明不是本站页面上发出的反馈（伪造/探测），丢弃
    if page and pages:
        if os.path.basename(page) not in pages:
            return None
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
    """同一份内容重投时 ntfy 消息 id 会变（比如队列重试或桥接回流），用内容指纹去重。"""
    return "\u0001".join([rec.get("at") or "", rec.get("page") or "", rec.get("text") or ""])


def _rec_atts(rec: dict) -> list:
    atts = []
    raw = rec.get("attachments")
    if isinstance(raw, list):
        atts.extend(a for a in raw if isinstance(a, dict))
    if not atts and isinstance(rec.get("attachment"), dict):
        atts.append(rec["attachment"])
    return atts


def _merge_one(target: dict, extra: dict) -> None:
    """把同指纹的后续消息（例如附件消息）合并进已保留记录，补齐附件与图片标记。"""
    merged_atts = []
    seen_urls = set()
    for a in _rec_atts(target) + _rec_atts(extra):
        u = a.get("url")
        key = u or json.dumps(a, sort_keys=True)
        if key in seen_urls:
            continue
        seen_urls.add(key)
        merged_atts.append(dict(a))
    if merged_atts:
        target["attachment"] = merged_atts[0]
        if len(merged_atts) > 1:
            target["attachments"] = merged_atts
        elif "attachments" in target:
            del target["attachments"]
    target["image"] = bool(target.get("image") or extra.get("image") or merged_atts)
    if extra.get("bridged"):
        target["bridged"] = True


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
    """按 id/内容指纹去重并合并附件，再按保留天数裁剪。返回 (合并结果, 新增条数)。"""
    now = int(time.time()) if now is None else now
    cutoff = now - retain_days * 86400
    seen_ids, by_fp, kept = set(), {}, []
    for rec in list(old) + list(new):
        if not isinstance(rec, dict):
            continue
        rid = rec.get("id") or ""
        fp = fingerprint(rec)
        target = None
        if rid and rid in seen_ids:
            target = by_fp.get(("id", rid))
        if target is None and fp and fp in by_fp:
            target = by_fp[fp]
        if target is not None:
            _merge_one(target, rec)
            continue
        when = rec.get("time")
        when = when if isinstance(when, (int, float)) else 0
        # time 缺失（旧版记录）时保留，宁可多看一条也不丢
        if when and when < cutoff:
            continue
        if rid:
            seen_ids.add(rid)
            by_fp[("id", rid)] = rec
        if fp:
            by_fp[fp] = rec
        kept.append(rec)
    kept.sort(key=lambda r: (r.get("time") or 0, r.get("id") or ""))
    if len(kept) > MAX_RECORDS:
        kept = kept[-MAX_RECORDS:]
    old_ids = {(r.get("id") or "") for r in old if r.get("id")}
    old_fp = {fingerprint(r) for r in old if fingerprint(r)}
    added = sum(1 for r in kept
                if (r.get("id") or "") not in old_ids and fingerprint(r) not in old_fp)
    return kept, added


def fetch(url: str = TOPIC_URL, timeout: int = 30) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "satmath-feedback-archive"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _image_ext(data: bytes) -> str | None:
    """只认光栅图片魔数；绝不把 HTML/SVG/脚本写进公开归档分支。"""
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return ".gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


def save_attachments(kept, files_dir: str, allowed_prefixes=None) -> int:
    """下载未过期的图片附件到 files_dir（内容寻址），并清理不再被引用的旧文件。

    默认只允许 ntfy 官方两个附件域名（防 SSRF）。已落盘且仍在保留窗口内的文件保留不动。
    返回本次保存的图片引用数。
    """
    prefixes = tuple(allowed_prefixes) if allowed_prefixes else ALLOWED_FILE_PREFIXES
    os.makedirs(files_dir, exist_ok=True)
    referenced = set()
    saved = 0
    for rec in kept:
        atts = rec.get("attachments") if isinstance(rec.get("attachments"), list) else (
            [rec.get("attachment")] if isinstance(rec.get("attachment"), dict) else []
        )
        for att in atts:
            if not isinstance(att, dict):
                continue
            url = att.get("url") or ""
            prev_rel = att.get("file") if isinstance(att.get("file"), str) else ""
            ok_local = False
            if url.startswith(prefixes):
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "satmath-feedback-archive"})
                    with urllib.request.urlopen(req, timeout=20) as resp:
                        data = resp.read(MAX_FILE_BYTES + 1)
                    if len(data) <= MAX_FILE_BYTES:
                        ext = _image_ext(data)
                        if ext:
                            fname = hashlib.sha1(data).hexdigest()[:20] + ext
                            fpath = os.path.join(files_dir, fname)
                            if not os.path.exists(fpath):
                                with open(fpath, "wb") as fh:
                                    fh.write(data)
                            att["file"] = "files/" + fname
                            ok_local = True
                except (urllib.error.URLError, OSError, TimeoutError, ValueError) as exc:
                    print(f"附件下载跳过（{type(exc).__name__}）：{url[:80]}", file=sys.stderr)
            if not ok_local and prev_rel:
                # 远程附件已过期，但上一轮已保存的图片还在本地：继续保留引用，不误删
                base = os.path.basename(prev_rel)
                if prev_rel == "files/" + base and os.path.isfile(os.path.join(files_dir, base)):
                    att["file"] = prev_rel
                    ok_local = True
            if ok_local:
                referenced.add(os.path.basename(att["file"]))
                saved += 1
            elif "file" in att:
                del att["file"]

    for name in os.listdir(files_dir):
        if name not in referenced:
            fpath = os.path.join(files_dir, name)
            if os.path.isfile(fpath):
                try:
                    os.remove(fpath)
                except OSError:
                    pass
    return saved


def bridge_pending(kept, old, bridge_url: str) -> set:
    """把未桥接过的反馈指纹 POST 回 ntfy.sh，返回已桥接成功的指纹集合（幂等）。"""
    done_fp = {fingerprint(r) for r in (old or []) if isinstance(r, dict) and r.get("bridged")}
    count = 0
    for rec in kept:
        fp = fingerprint(rec)
        if fp in done_fp:
            continue
        if count >= MAX_BRIDGE_PER_RUN:
            print(f"本轮桥接已达 {MAX_BRIDGE_PER_RUN} 条上限，剩余下轮继续", file=sys.stderr)
            break
        atts = _rec_atts(rec)
        links = []
        for a in atts:
            u = a.get("url")
            if isinstance(u, str) and u and u not in links:
                links.append(u)
        payload = {
            "kind": KIND,
            "v": 4,
            "at": rec.get("at") or "",
            "page": rec.get("page") or "",
            "text": rec.get("text") or "",
            "image": bool(links or rec.get("image")),
        }
        if links:
            payload["links"] = links
        body = json.dumps({
            "topic": TOPIC,
            "title": "SAT Math 反馈",
            "message": json.dumps(payload, ensure_ascii=False),
            "tags": ["inbox_tray"],
            "priority": 3,
        }, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            bridge_url, data=body, method="POST",
            headers={"Content-Type": "application/json", "User-Agent": "satmath-feedback-bridge"},
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8", "replace")
                status = resp.status
            data = json.loads(raw)
            if not (200 <= status < 300 and isinstance(data, dict) and data.get("id")):
                raise ValueError(f"unexpected bridge response (status={status})")
            done_fp.add(fp)
            count += 1
        except (urllib.error.URLError, OSError, TimeoutError, ValueError) as exc:
            # 不标 done_fp，下一轮自动重试，绝不丢通知
            print(f"桥接到 ntfy.sh 失败（下轮重试）：{type(exc).__name__}: {exc}", file=sys.stderr)
    return done_fp


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="归档 SAT Math 意见箱")
    ap.add_argument("--input", help="离线：读本地 ntfy ndjson，不联网")
    ap.add_argument("--source", action="append", default=[], help="在线源 URL（可多次传，覆盖默认双源）")
    ap.add_argument("--merge", help="上一版归档，先读进来一起合并")
    ap.add_argument("--out", default="archive.ndjson", help="输出路径")
    ap.add_argument("--retain-days", type=int, default=DEFAULT_RETAIN_DAYS)
    ap.add_argument("--files-dir", default="", help="可选：把图片附件下载保存到该目录并清理 30 天外旧文件")
    ap.add_argument("--file-prefix", action="append", default=[], help="允许的附件 URL 前缀（默认 ntfy 两个官方域）")
    ap.add_argument("--bridge", action="store_true", help="可选：把新反馈桥接回 ntfy.sh 同名频道")
    ap.add_argument("--bridge-url", default=DEFAULT_BRIDGE_URL, help="桥接目标 URL（默认 https://ntfy.sh/）")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)
    pages = known_pages()

    fresh = []
    if args.input:
        try:
            raw = open(args.input, encoding="utf-8").read()
        except (OSError, UnicodeError) as exc:
            print(f"读取离线输入失败：{type(exc).__name__}: {exc}", file=sys.stderr)
            return 1
        fresh = [r for r in (parse_line(l, pages) for l in raw.splitlines()) if r]
    else:
        urls = args.source or DEFAULT_SOURCES
        ok_sources = 0
        for url in urls:
            try:
                raw = fetch(url)
                ok_sources += 1
            except (urllib.error.URLError, OSError, TimeoutError, ValueError) as exc:
                print(f"抓取源失败（{url}）：{type(exc).__name__}: {exc}", file=sys.stderr)
                continue
            fresh.extend(r for r in (parse_line(l, pages) for l in raw.splitlines()) if r)
        if ok_sources == 0:
            print("抓取意见箱失败：所有 ntfy 源均不可达", file=sys.stderr)
            return 1

    old = load_ndjson(args.merge) if args.merge else []
    kept, added = merge(old, fresh, args.retain_days)

    if args.bridge:
        done_fp = bridge_pending(kept, old, args.bridge_url)
        for rec in kept:
            rec["bridged"] = fingerprint(rec) in done_fp

    if args.files_dir:
        save_attachments(kept, args.files_dir, args.file_prefix or None)

    with open(args.out, "w", encoding="utf-8") as fh:
        for rec in kept:
            fh.write(json.dumps(rec, ensure_ascii=False, sort_keys=True) + "\n")
    if not args.quiet:
        print(f"本次抓到 {len(fresh)} 条，新增 {added} 条，归档共 {len(kept)} 条（保留 {args.retain_days} 天）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
