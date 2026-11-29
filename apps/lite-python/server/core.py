"""精简版后端核心：HTTP、游戏内容适配、索引、下载归档。仅使用 Python 标准库。"""
import json
import os
import re
import time
import mimetypes
import urllib.request
import urllib.parse
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor

from games import GAMES, BY_ID

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

VIDEO_HINT = re.compile(
    r"(?:^|[^A-Za-z])(?:PV|EP|MV|CM)(?![A-Za-z])|短片|动画|视频|音乐|主题曲|印象曲|实录|演示|预告|宣传片|幕后|演唱会|录播|直播回放|角色展示|版本前瞻",
    re.I,
)


class HttpError(Exception):
    pass


def _request(url, data=None, headers=None, method=None, timeout=25, retries=3):
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data, method=method)
            req.add_header("User-Agent", UA)
            req.add_header("Accept", "application/json, text/plain, */*")
            req.add_header("Accept-Language", "zh-CN,zh;q=0.9")
            req.add_header("Accept-Encoding", "identity")
            for k, v in (headers or {}).items():
                req.add_header(k, v)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                return resp.status, resp.headers, raw
        except Exception as exc:  # noqa: BLE001
            last = exc
            if attempt < retries:
                time.sleep(0.4 * (2**attempt))
    raise HttpError(str(last))


def get_json(url, headers=None, data=None):
    status, _, raw = _request(url, data=data, headers=headers, method="POST" if data else None)
    try:
        return json.loads(raw.decode("utf-8", "replace"))
    except Exception as exc:  # noqa: BLE001
        raise HttpError("返回不是 JSON: %s" % str(exc))


def download_file(url, path, on_progress=None, timeout=90):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    req = urllib.request.Request(url)
    req.add_header("User-Agent", UA)
    req.add_header("Accept-Encoding", "identity")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        total = int(resp.headers.get("content-length") or 0)
        ctype = resp.headers.get("content-type") or ""
        got = 0
        last = 0.0
        with open(tmp, "wb") as fh:
            while True:
                chunk = resp.read(64 * 1024)
                if not chunk:
                    break
                fh.write(chunk)
                got += len(chunk)
                now = time.time()
                if on_progress and (now - last > 0.4 or (total and got >= total)):
                    last = now
                    try:
                        on_progress(got, total)
                    except Exception:
                        pass
    os.replace(tmp, path)
    return {"bytes": os.path.getsize(path), "contentType": ctype}


# ------------------------------- 文本/HTML -------------------------------


def clean_text(value):
    s = re.sub(r"<[^>]+>", "", str(value or ""))
    for a, b in (("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"')):
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip()


def to_ts(value):
    if not value:
        return 0
    try:
        return int(datetime.strptime(str(value)[:19], "%Y-%m-%d %H:%M:%S").timestamp() * 1000)
    except Exception:
        try:
            return int(datetime.fromisoformat(str(value).replace(" ", "T")).timestamp() * 1000)
        except Exception:
            return 0


def sanitize_html(html, base):
    s = str(html or "")
    s = re.sub(r"<script[\s\S]*?</script>", "", s, flags=re.I)
    s = re.sub(r"<style[\s\S]*?</style>", "", s, flags=re.I)
    s = re.sub(r"<(iframe|object|embed|form|input|button|meta|link)[\s\S]*?>", "", s, flags=re.I)
    s = re.sub(r"</?(iframe|object|embed|form|input|button|meta|link)[^>]*>", "", s, flags=re.I)
    s = re.sub(r"\son[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", s, flags=re.I)
    s = s.replace("javascript:", "")
    s = re.sub(r"<video\b(?![^>]*\bcontrols\b)", "<video controls", s, flags=re.I)
    s = re.sub(r"(src|href)\s*=\s*([\"'])\/\/", r"\1=\2https://", s, flags=re.I)
    s = re.sub(r"(src|href)\s*=\s*([\"'])(/(?!/)[^\"']*)", lambda m: '%s=%s%s' % (m.group(1), m.group(2), urllib.parse.urljoin(base, m.group(3))), s, flags=re.I)
    return s


def parse_ext(raw):
    if isinstance(raw, dict):
        return raw
    try:
        v = json.loads(raw or "{}")
        return v if isinstance(v, dict) else {}
    except Exception:
        return {}


def collect_urls(value, out, depth=0):
    if depth > 4 or value is None:
        return
    if isinstance(value, str):
        if re.match(r"^https?://.+\.(png|jpe?g|webp|gif)(\?.*)?$", value, re.I):
            out.append(value)
        return
    if isinstance(value, list):
        for item in value:
            collect_urls(item, out, depth + 1)
        return
    if isinstance(value, dict):
        if isinstance(value.get("url"), str):
            collect_urls(value["url"], out, depth + 1)
        for k, v in value.items():
            if k in ("name", "url", "status", "uid"):
                continue
            collect_urls(v, out, depth + 1)


def pick_cover(item, ext):
    for key in ("news-poster", "news-banner", "news_cover", "cover", "banner"):
        got = []
        collect_urls(ext.get(key), got)
        if got:
            return got[0]
    got = []
    collect_urls(ext, got)
    if got:
        return got[0]
    m = re.search(r"<img[^>]+src=[\"']([^\"']+)[\"']", str(item.get("sContent") or ""), re.I)
    return m.group(1) if m else None


def category_of(game_id, raw):
    ch = [str(x) for x in (raw.get("sChanId") or [])]
    if game_id == "ys":
        if "725" in ch:
            return "漫画"
        if "721" in ch:
            return "公告"
        return "资讯"
    if game_id == "bh3":
        if "695" in ch:
            return "公告"
        if "696" in ch:
            return "活动"
        if "697" in ch:
            return "补给"
        return "资讯"
    if game_id == "sr":
        return clean_text(raw.get("sCategoryName")) or "资讯"
    if game_id == "zzz":
        return "公告" if "279" in ch else "资讯"
    if game_id == "wd":
        if "51" in ch:
            return "公告"
        if "52" in ch:
            return "活动"
        if "50" in ch:
            return "新闻"
        return "资讯"
    if game_id == "planet":
        if "1264" in ch:
            return "公告"
        if "1263" in ch:
            return "活动"
        if "1265" in ch:
            return "新闻"
        return "资讯"
    if game_id == "nodusfall":
        return "新闻"
    return "资讯"


def normalize_item(game, raw, hint=None):
    ext = parse_ext(raw.get("sExt"))
    cats = []
    if hint:
        cats.append(hint)
    derived = category_of(game["id"], raw)
    if derived and derived not in cats:
        cats.append(derived)
    kind = "manga" if "漫画" in cats else "article"
    return {
        "id": str(raw.get("iInfoId")),
        "title": clean_text(raw.get("sTitle")),
        "intro": clean_text(raw.get("sIntro"))[:240],
        "date": raw.get("dtStartTime") or raw.get("dtCreateTime") or "",
        "ts": to_ts(raw.get("dtCreateTime")) or to_ts(raw.get("dtStartTime")),
        "cats": cats or ["资讯"],
        "cover": pick_cover(raw, ext),
        "kind": kind,
        "channels": [str(x) for x in (raw.get("sChanId") or [])],
    }


# ------------------------------- 内容接口 -------------------------------


def content_url(game, path):
    return "%s/app/%s/%s" % (game["base"], game["app"], path)


def content_page(game, channel, page, size):
    url = content_url(game, "getContentList?iPage=%d&iPageSize=%d&sLangKey=zh-cn&iChanId=%d&iOrder=0" % (page, size, channel))
    data = get_json(url)
    if data.get("retcode") != 0:
        raise HttpError(data.get("message") or "接口错误")
    payload = data.get("data") or {}
    return int(payload.get("iTotal") or 0), payload.get("list") or []


def content_detail(game, item):
    channel = (item.get("channels") or [game["main"]])[0]
    url = content_url(game, "getContent?iInfoId=%s&iChanId=%s&sLangKey=zh-cn&iAround=0" % (urllib.parse.quote(str(item["id"])), channel))
    data = get_json(url)
    if data.get("retcode") != 0:
        raise HttpError(data.get("message") or "详情接口错误")
    d = data.get("data") or {}
    ext = parse_ext(d.get("sExt"))
    images = []
    if item.get("kind") == "manga":
        urls = []
        collect_urls(ext, urls)
        images = list(dict.fromkeys(urls))
    return {
        "id": str(item["id"]),
        "title": clean_text(d.get("sTitle")) or item.get("title", ""),
        "intro": clean_text(d.get("sIntro")),
        "date": d.get("dtStartTime") or item.get("date", ""),
        "ts": to_ts(d.get("dtCreateTime")) or item.get("ts", 0),
        "html": sanitize_html(d.get("sContent") or "", game.get("site") or ""),
        "images": images,
        "cover": pick_cover(d, ext) or item.get("cover"),
        "url": (game.get("detail") or "").format(id=item["id"]) if game.get("detail") else game.get("site", ""),
        "fetchedAt": int(time.time() * 1000),
    }


BH2_CATS = [("new", "最新公告"), ("version", "版本信息"), ("gach", "祈愿信息"), ("event", "活动介绍")]


def bh2_list():
    status, _, raw = _request("https://www.benghuai.com/news/getNotice", data=b"", headers={"Referer": "https://www.benghuai.com/news/"}, method="POST")
    data = json.loads(raw.decode("utf-8", "replace")).get("data") or {}
    items = []
    for key, cat in BH2_CATS:
        for raw_item in data.get(key) or []:
            items.append(
                {
                    "id": str(raw_item.get("id")),
                    "title": clean_text(raw_item.get("title")),
                    "intro": "",
                    "date": raw_item.get("time") or "",
                    "ts": to_ts(raw_item.get("time")),
                    "cats": [cat],
                    "cover": None,
                    "kind": "article",
                    "channels": [key],
                }
            )
    return items


def bh2_detail(item):
    status, _, raw = _request("https://www.benghuai.com/news/getNoticeByID?id=%s" % urllib.parse.quote(str(item["id"])), data=b"", headers={"Referer": "https://www.benghuai.com/news/"}, method="POST")
    data = json.loads(raw.decode("utf-8", "replace")).get("data") or {}
    return {
        "id": str(item["id"]),
        "title": clean_text(data.get("title")) or item.get("title", ""),
        "intro": item.get("intro", ""),
        "date": data.get("time") or item.get("date", ""),
        "ts": to_ts(data.get("time")) or item.get("ts", 0),
        "html": sanitize_html(data.get("text") or "", "https://www.benghuai.com/"),
        "images": [],
        "cover": data.get("banner_src_url") or item.get("cover"),
        "url": "https://www.benghuai.com/news/?para=1_%s" % item["id"],
        "fetchedAt": int(time.time() * 1000),
    }


def sync_game(game, page_size=100, concurrency=4, on_progress=None):
    merged = {}

    def absorb(items, hint=None):
        for raw in items:
            item = normalize_item(game, raw, hint)
            old = merged.get(item["id"])
            if old:
                old["cats"] = list(dict.fromkeys(old["cats"] + item["cats"]))
                old["kind"] = "manga" if "漫画" in old["cats"] else old["kind"]
                if not old.get("cover") and item.get("cover"):
                    old["cover"] = item["cover"]
            else:
                merged[item["id"]] = item

    if game["kind"] == "bh2":
        if on_progress:
            on_progress({"phase": "拉取公告列表", "done": 0, "total": 1})
        # 崩坏学园2 的接口已经是目标字段，不需要再按 content_v2 正规化
        for it in bh2_list():
            merged[it["id"]] = it
        if on_progress:
            on_progress({"phase": "完成", "done": 1, "total": 1})
    elif game["kind"] == "content-v2":
        total, first = content_page(game, game["main"], 1, page_size)
        absorb(first)
        pages = max(1, (total + page_size - 1) // page_size)
        done = 1
        if on_progress:
            on_progress({"phase": "同步列表 1/%d" % pages, "done": done, "total": pages + len(game.get("extra") or [])})

        def worker(pages_slice):
            for p in pages_slice:
                _, items = content_page(game, game["main"], p, page_size)
                absorb(items)
            return len(pages_slice)

        rest = list(range(2, pages + 1))
        if rest:
            chunk = max(1, (len(rest) + concurrency - 1) // concurrency)
            groups = [rest[i : i + chunk] for i in range(0, len(rest), chunk)]
            with ThreadPoolExecutor(max_workers=concurrency) as pool:
                futures = [pool.submit(worker, g) for g in groups]
                for fut in futures:
                    fut.result()
                    done += 1
                    if on_progress:
                        on_progress({"phase": "同步列表", "done": min(done, pages), "total": pages + len(game.get("extra") or [])})
        for channel, category in game.get("extra") or []:
            _, items = content_page(game, channel, 1, 200)
            absorb(items, category)
            if on_progress:
                on_progress({"phase": "同步「%s」" % category, "done": pages, "total": pages + len(game.get("extra") or [])})
    items = sorted(merged.values(), key=lambda x: (-x["ts"], x["id"]))
    return items


def fetch_detail(game, item, detail_cache=None):
    if game["kind"] == "bh2":
        return bh2_detail(item)
    if game["kind"] == "content-v2":
        return content_detail(game, item)
    raise HttpError("该游戏暂不支持")


# ------------------------------- HTML -> Markdown -------------------------------


def html_to_md(html, resolve_image=None):
    s = str(html or "")
    s = re.sub(r"<(script|style)[\s\S]*?</\1>", "", s, flags=re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p>", "\n\n", s, flags=re.I)
    s = re.sub(r"<p[^>]*>", "", s, flags=re.I)
    s = re.sub(r"<h([1-6])[^>]*>", lambda m: "\n" + "#" * int(m.group(1)) + " ", s, flags=re.I)
    s = re.sub(r"</h[1-6]>", "\n\n", s, flags=re.I)
    s = re.sub(r"<(strong|b)[^>]*>", "**", s, flags=re.I)
    s = re.sub(r"</(strong|b)>", "**", s, flags=re.I)
    s = re.sub(r"<(em|i)[^>]*>", "*", s, flags=re.I)
    s = re.sub(r"</(em|i)>", "*", s, flags=re.I)
    s = re.sub(r"<li[^>]*>", "\n- ", s, flags=re.I)
    s = re.sub(r"<img[^>]+src=[\"']([^\"']+)[\"'][^>]*>", lambda m: "\n\n![图片](%s)\n\n" % (resolve_image(m.group(1)) if resolve_image else m.group(1)), s, flags=re.I)
    s = re.sub(r"<a[^>]+href=[\"']([^\"']+)[\"'][^>]*>([\s\S]*?)</a>", lambda m: "[%s](%s)" % (re.sub(r"<[^>]+>", "", m.group(2)).strip(), m.group(1)), s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    for a, b in (("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"')):
        s = s.replace(a, b)
    s = re.sub(r"[ \t]+\n", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


# ------------------------------- 索引 / 设置 / 记录 -------------------------------

DEFAULTS = {"theme": "system", "downloadDir": "", "lastGame": "all"}


class Store:
    def __init__(self, base_dir, data_dir):
        self.base = base_dir
        self.data = data_dir
        self.settings_path = os.path.join(data_dir, "settings.json")
        self.history_path = os.path.join(data_dir, "downloads.json")
        os.makedirs(os.path.join(data_dir, "cache"), exist_ok=True)
        os.makedirs(os.path.join(data_dir, "detail"), exist_ok=True)
        os.makedirs(os.path.join(data_dir, "downloads"), exist_ok=True)
        self.settings = dict(DEFAULTS)
        if os.path.exists(self.settings_path):
            try:
                self.settings.update(json.load(open(self.settings_path, encoding="utf-8")))
            except Exception:
                pass
        if not self.settings.get("downloadDir"):
            self.settings["downloadDir"] = os.path.join(data_dir, "downloads")
        os.makedirs(self.settings["downloadDir"], exist_ok=True)
        self.caches = {}
        self.history = []
        if os.path.exists(self.history_path):
            try:
                self.history = json.load(open(self.history_path, encoding="utf-8")) or []
            except Exception:
                self.history = []
        changed = False
        for h in self.history:
            if h.get("status") == "downloading":
                h["status"] = "failed"
                h["failed"] = True
                h["error"] = "上次下载中断"
                changed = True
        if changed:
            self._save_history()

    def _save_settings(self):
        with open(self.settings_path, "w", encoding="utf-8") as fh:
            json.dump(self.settings, fh, ensure_ascii=False, indent=2)

    def _save_history(self):
        with open(self.history_path, "w", encoding="utf-8") as fh:
            json.dump(self.history, fh, ensure_ascii=False, indent=2)

    def cache_path(self, gid):
        return os.path.join(self.data, "cache", gid + ".json")

    def load_cache(self, gid):
        if gid in self.caches:
            return self.caches[gid]
        data = {"syncedAt": 0, "items": []}
        if os.path.exists(self.cache_path(gid)):
            try:
                data = json.load(open(self.cache_path(gid), encoding="utf-8"))
            except Exception:
                pass
        self.caches[gid] = data
        return data

    def save_cache(self, gid, payload):
        self.caches[gid] = payload
        with open(self.cache_path(gid), "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False)

    def clear_cache(self, gid):
        self.caches.pop(gid, None)
        try:
            os.remove(self.cache_path(gid))
        except OSError:
            pass

    def stats(self):
        out = []
        for g in GAMES:
            c = self.load_cache(g["id"])
            out.append({"gameId": g["id"], "count": len(c.get("items") or []), "syncedAt": c.get("syncedAt") or 0, "mediaScannedAt": c.get("mediaScannedAt") or 0})
        return out

    def all_items(self, gid):
        if gid and gid != "all":
            g = BY_ID.get(gid)
            if not g or g["kind"] == "none":
                return []
            return self.load_cache(gid).get("items") or []
        out = []
        for g in GAMES:
            if g["kind"] == "none":
                continue
            for it in self.load_cache(g["id"]).get("items") or []:
                it = dict(it)
                it["gameId"] = g["id"]
                out.append(it)
        return out

    def query(self, game_id="all", keyword="", cats=None, date_from="", date_to="", sort="new", offset=0, limit=60, video_only=False):
        cats = cats or []
        terms = [t for t in str(keyword or "").lower().split() if t]
        try:
            from_ts = int(datetime.fromisoformat(date_from).timestamp() * 1000) if date_from else 0
        except Exception:
            from_ts = 0
        try:
            to_ts = int(datetime.fromisoformat(date_to).timestamp() * 1000 + 86399000) if date_to else 0
        except Exception:
            to_ts = 0

        def match_text(it):
            if not terms:
                return True
            hay = (it.get("title", "") + " " + it.get("intro", "")).lower()
            return all(t in hay for t in terms)

        items = self.all_items(game_id)
        base = []
        for it in items:
            if from_ts and it.get("ts", 0) < from_ts:
                continue
            if to_ts and it.get("ts", 0) > to_ts:
                continue
            if video_only and it.get("hasVideo") is not True:
                continue
            if not match_text(it):
                continue
            base.append(it)
        facets = {}
        for it in base:
            for c in it.get("cats") or []:
                facets[c] = facets.get(c, 0) + 1
        if cats:
            base = [it for it in base if set(it.get("cats") or []) & set(cats)]
        if sort == "old":
            base.sort(key=lambda x: x.get("ts", 0))
        elif sort == "title":
            base.sort(key=lambda x: x.get("title", ""))
        else:
            base.sort(key=lambda x: -x.get("ts", 0))
        total = len(base)
        page = []
        for it in base[offset : offset + limit]:
            it = dict(it)
            it.setdefault("gameId", game_id)
            page.append(it)
        return {"total": total, "items": page, "facets": facets}

    def add_history(self, entry):
        self.history = [entry] + [h for h in self.history if not (h.get("gameId") == entry.get("gameId") and h.get("id") == entry.get("id"))]
        self.history = self.history[:500]
        self._save_history()
        return entry

    def update_history(self, game_id, item_id, at, patch, persist=False):
        for i, h in enumerate(self.history):
            if h.get("gameId") == game_id and h.get("id") == item_id and h.get("at") == at:
                nxt = dict(h)
                nxt.update(patch)
                self.history[i] = nxt
                if persist:
                    self._save_history()
                return nxt
        return None

    def remove_history(self, keys):
        keyset = set(keys or [])
        removed = [h for h in self.history if "%s:%s:%s" % (h.get("gameId"), h.get("id"), h.get("at")) in keyset]
        self.history = [h for h in self.history if "%s:%s:%s" % (h.get("gameId"), h.get("id"), h.get("at")) not in keyset]
        self._save_history()
        return removed

    def clear_history(self):
        removed = self.history
        self.history = []
        self._save_history()
        return removed


# ------------------------------- 媒体收集 / 下载 -------------------------------


def collect_media(detail):
    html = str(detail.get("html") or "")
    images, videos = [], []
    for m in re.finditer(r"<img[^>]+src=[\"']([^\"']+)[\"']", html, re.I):
        u = m.group(1)
        if "video/snapshot" not in u and u not in images:
            images.append(u)
    for m in re.finditer(r"<(?:video|source)[^>]+src=[\"']([^\"']+)[\"']", html, re.I):
        u = m.group(1)
        if "video/snapshot" not in u and u not in videos:
            videos.append(u)
    for m in re.finditer(r"https?://[^\s\"'<>]+?\.(?:mp4|webm|mov|m4v)(?=[\"'\s<>]|$)", html, re.I):
        u = m.group(0)
        if "video/snapshot" not in u and u not in videos:
            videos.append(u)
    for u in detail.get("images") or []:
        if u.startswith("http") and u not in images:
            images.append(u)
    cover = detail.get("cover")
    if cover and cover.startswith("http") and cover not in images:
        images.append(cover)
    return [u for u in images if u.startswith("http")], [u for u in videos if u.startswith("http")]


def safe_name(name, limit=60):
    s = re.sub(r"[\\/:*?\"<>|\r\n\t]", "_", str(name or ""))
    s = re.sub(r"\s+", " ", s).strip().strip(".").strip()
    return (s[:limit].strip() or "未命名")


def date_prefix(value):
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", str(value or ""))
    return "%s-%s-%s" % (m.group(1), m.group(2), m.group(3)) if m else "0000-00-00"


EXT_BY_TYPE = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov"}


def unique_path(directory, base, ext):
    path = os.path.join(directory, base + ext)
    i = 2
    while os.path.exists(path):
        path = os.path.join(directory, "%s-%d%s" % (base, i, ext))
        i += 1
    return path


def save_article(game, item, detail, settings, on_progress=None, progress_cb=None):
    root = os.path.join(settings["downloadDir"], safe_name(game["name"], 30))
    folder = "%s_%s" % (date_prefix(item.get("date")), safe_name(item.get("title")))
    directory = os.path.join(root, folder)
    os.makedirs(directory, exist_ok=True)

    html = detail.get("html") or ""
    urls = []
    for m in re.finditer(r"<img[^>]+src=[\"']([^\"']+)[\"']", html, re.I):
        if m.group(1).startswith("http") and m.group(1) not in urls:
            urls.append(m.group(1))
    for u in detail.get("images") or []:
        if u.startswith("http") and u not in urls:
            urls.append(u)
    if detail.get("cover") and detail["cover"].startswith("http") and detail["cover"] not in urls:
        urls.append(detail["cover"])

    image_dir = os.path.join(directory, "images")
    os.makedirs(image_dir, exist_ok=True)
    mapping = {}
    total = len(urls)
    done = 0
    got_bytes = 0
    for idx, url in enumerate(urls, 1):
        try:
            ext = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
            if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
                ext = ".jpg"
            target = os.path.join(image_dir, "img_%03d%s" % (idx, ext))
            res = download_file(url, target)
            got_bytes += res["bytes"]
            mapping[url] = "images/img_%03d%s" % (idx, ext)
        except Exception:
            pass
        done += 1
        if on_progress:
            on_progress({"stage": "images", "done": done, "total": total, "bytes": got_bytes})
    for url, local in mapping.items():
        html = html.replace(url, local)
    md = html_to_md(html, lambda u: mapping.get(u, u)) or ("\n\n".join("![图片](%s)" % v for v in mapping.values()))
    meta_line = " · ".join([x for x in [game["name"], item.get("date"), " / ".join(item.get("cats") or [])] if x])
    title = item.get("title", "")
    source = detail.get("url") or ""
    doc = (
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>%s</title>"
        "<style>body{font-family:'Segoe UI','Microsoft YaHei UI',sans-serif;background:#f6f6f8;color:#1b1b1f;margin:0;padding:32px}"
        "article{max-width:820px;margin:0 auto;background:#fff;border-radius:14px;padding:40px;box-shadow:0 2px 18px rgba(0,0,0,.06)}"
        "img,video{max-width:100%%;height:auto;border-radius:8px;display:block;margin:14px auto}"
        "p{white-space:pre-wrap;line-height:1.75}.meta{color:#6b6b73;font-size:13px;margin-bottom:24px}"
        "@media(prefers-color-scheme:dark){body{background:#1a1a1e;color:#e8e8ee}article{background:#242429}.meta{color:#a0a0ab}}</style></head>"
        "<body><article><h1>%s</h1><div class=\"meta\">%s%s</div>%s</article></body></html>"
    ) % (
        title,
        title,
        meta_line,
        (" · <a href=\"%s\">官网原文</a>" % source) if source else "",
        html,
    )
    with open(os.path.join(directory, "content.html"), "w", encoding="utf-8") as fh:
        fh.write(doc)
    with open(os.path.join(directory, "content.md"), "w", encoding="utf-8") as fh:
        fh.write("# %s\n\n> %s%s\n\n%s\n" % (title, meta_line, ("\n> 原文：" + source) if source else "", md))
    meta = {"id": item["id"], "gameId": game["id"], "game": game["name"], "title": title, "date": item.get("date"), "cats": item.get("cats"), "url": source, "downloadedAt": time.strftime("%Y-%m-%dT%H:%M:%S")}
    with open(os.path.join(directory, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    return {"dir": directory, "images": len(mapping), "bytes": got_bytes}


def save_media(game, item, detail, settings, types, on_progress=None):
    images, videos = collect_media(detail)
    if "image" not in types:
        images = []
    if "video" not in types:
        videos = []
    if not images and not videos:
        return {"skipped": True, "reason": "这篇内容里没有对应的媒体"}
    media_root = os.path.join(settings["downloadDir"], safe_name(game["name"], 30), "媒体")
    image_dir = os.path.join(media_root, "images")
    video_dir = os.path.join(media_root, "videos")
    log_dir = os.path.join(media_root, "logs")
    for d in (image_dir, video_dir, log_dir):
        os.makedirs(d, exist_ok=True)
    base = "%s_%s" % (date_prefix(item.get("date")), safe_name(item.get("title"), 40))
    total = len(images) + len(videos)
    done = 0
    records = {"images": [], "videos": []}

    def one(url, kind, seq):
        nonlocal done
        bucket = "images" if kind == "image" else "videos"
        directory = image_dir if kind == "image" else video_dir
        prefix = "img_" if kind == "image" else "video_"
        try:
            ext = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
            if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm", ".mov"):
                ext = ".jpg" if kind == "image" else ".mp4"
            suffix = ("_%02d" % seq) if total > 1 else ""
            target = unique_path(directory, base + suffix, ext)
            res = download_file(url, target, on_progress=lambda got, tot: on_progress and on_progress({"stage": "图片" if kind == "image" else "视频", "done": done, "total": total, "bytes": got, "bytesTotal": tot, "kind": kind}))
            records[bucket].append({"url": url, "file": os.path.relpath(target, media_root).replace("\\", "/"), "bytes": res["bytes"]})
        except Exception as exc:  # noqa: BLE001
            records[bucket].append({"url": url, "file": None, "error": str(exc)})
        done += 1
        if on_progress:
            on_progress({"stage": "图片" if kind == "image" else "视频", "done": done, "total": total, "bytes": 0, "bytesTotal": 0, "kind": kind})

    for idx, url in enumerate(images, 1):
        one(url, "image", idx)
    for idx, url in enumerate(videos, 1):
        one(url, "video", idx)

    meta = {"id": item["id"], "gameId": game["id"], "game": game["name"], "title": item.get("title"), "date": item.get("date"), "url": detail.get("url"), "savedAt": time.strftime("%Y-%m-%dT%H:%M:%S"), "images": records["images"], "videos": records["videos"]}
    with open(os.path.join(log_dir, base + ".json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    ok_images = len([r for r in records["images"] if r.get("file")])
    ok_videos = len([r for r in records["videos"] if r.get("file")])
    if not ok_images and not ok_videos:
        raise HttpError("媒体下载全部失败")
    return {"dir": media_root, "images": ok_images, "videos": ok_videos, "skipped": False}
