"""米哈游官网工具 · 精简版后端（标准库 HTTP 服务，供系统 WebView2/Edge 加载）。"""
import argparse
import json
import mimetypes
import os
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from games import GAMES, BY_ID  # noqa: E402
import core  # noqa: E402

VERSION = "1.0.0-lite"
WEB_DIR = ""
STORE = None
EVENTS = []
EVENT_SEQ = 0
EVENT_LOCK = threading.Lock()
JOBS = {"sync": None, "download": None, "scan": None}
JOB_LOCK = threading.Lock()
LAST_ACTIVITY = time.time()
IDLE_SECONDS = 120


def emit(kind, payload):
    global EVENT_SEQ
    with EVENT_LOCK:
        EVENT_SEQ += 1
        EVENTS.append({"seq": EVENT_SEQ, "type": kind, "payload": payload})
        if len(EVENTS) > 2000:
            del EVENTS[:1000]


def theme_state():
    source = STORE.settings.get("theme", "system")
    if source == "dark":
        dark = True
    elif source == "light":
        dark = False
    else:
        dark = False
        try:
            import winreg

            key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
            val, _ = winreg.QueryValueEx(key, "AppsUseLightTheme")
            dark = int(val) == 0
        except Exception:
            dark = False
    return {"dark": dark, "source": source}


def public_games():
    return [
        {
            "id": g["id"],
            "name": g["name"],
            "short": g["name"],
            "en": g.get("en", ""),
            "tagline": g.get("tagline", ""),
            "site": g.get("site", ""),
            "newsPage": g.get("news", ""),
            "accent": g.get("accent", "#5b8def"),
            "accent2": g.get("accent2", "#c9a063"),
            "motif": g.get("motif", "starrail"),
            "support": g["kind"] != "none",
        }
        for g in GAMES
    ]


def bootstrap():
    return {
        "games": public_games(),
        "settings": STORE.settings,
        "stats": STORE.stats(),
        "theme": theme_state(),
        "history": STORE.history[:200],
        "dataDir": STORE.data,
        "version": VERSION,
        "platform": "win32",
    }


def detail_for(game, item):
    path = os.path.join(STORE.data, "detail", game["id"], "%s.json" % item["id"])
    if os.path.exists(path):
        try:
            return json.load(open(path, encoding="utf-8")), True
        except Exception:
            pass
    detail = core.fetch_detail(game, item)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(detail, fh, ensure_ascii=False)
    return detail, False


# ------------------------------- 后台任务 -------------------------------


def start_sync(gid):
    with JOB_LOCK:
        if JOBS["sync"]:
            return {"ok": False, "error": "已有同步任务正在进行"}
        flag = {"cancel": False}
        JOBS["sync"] = flag

    def run():
        try:
            game = BY_ID.get(gid)
            if not game or game["kind"] == "none":
                raise core.HttpError("该游戏暂不支持")
            emit("sync", {"gameId": gid, "done": 0, "total": 1, "phase": "准备中", "finished": False})
            items = core.sync_game(game, page_size=100, concurrency=4, on_progress=lambda p: emit("sync", dict(p, gameId=gid, finished=False)))
            old = STORE.load_cache(gid)
            flags = {i["id"]: i.get("hasVideo") for i in old.get("items") or [] if "hasVideo" in i}
            for it in items:
                if it["id"] in flags:
                    it["hasVideo"] = flags[it["id"]]
            STORE.save_cache(gid, {"syncedAt": int(time.time() * 1000), "items": items, "mediaScannedAt": old.get("mediaScannedAt") or 0})
            emit("sync", {"gameId": gid, "done": 1, "total": 1, "phase": "完成", "finished": True, "error": None})
            emit("stats", {"stats": STORE.stats()})
        except Exception as exc:  # noqa: BLE001
            emit("sync", {"gameId": gid, "done": 0, "total": 1, "phase": "失败", "finished": True, "error": str(exc)})
        finally:
            with JOB_LOCK:
                JOBS["sync"] = None

    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def start_download(items):
    with JOB_LOCK:
        if JOBS["download"]:
            return {"ok": False, "error": "已有下载任务正在进行"}
        flag = {"cancel": False}
        JOBS["download"] = flag

    def run():
        ok = fail = image_count = 0
        queue = list(items)
        lock = threading.Lock()
        position = 0

        def worker():
            nonlocal ok, fail, image_count, position
            while True:
                with lock:
                    if not queue or flag["cancel"]:
                        return
                    item = queue.pop(0)
                    position += 1
                    my = position
                game = BY_ID.get(item["gameId"])
                at = int(time.time() * 1000)
                entry = {"id": item["id"], "gameId": item["gameId"], "title": item.get("title"), "date": item.get("date"), "dir": "", "kind": "archive", "at": at, "status": "downloading", "failed": False, "progress": {"done": 0, "total": 0, "bytes": 0, "bytesTotal": 0}}
                STORE.add_history(entry)
                emit("history", entry)
                emit("download", {"index": my, "total": len(items), "title": item.get("title"), "status": "start", "kind": "archive", "at": at, "gameId": item["gameId"]})
                try:
                    detail, _ = detail_for(game, item)
                    saved = core.save_article(
                        game,
                        item,
                        detail,
                        STORE.settings,
                        on_progress=lambda p: (
                            STORE.update_history(item["gameId"], item["id"], at, {"status": "downloading", "progress": {"done": p.get("done", 0), "total": p.get("total", 0), "bytes": p.get("bytes", 0), "bytesTotal": 0}}),
                            emit("history", STORE.update_history(item["gameId"], item["id"], at, {})),
                            emit("download", {"index": my, "total": len(items), "title": item.get("title"), "status": "images", "stage": p.get("stage"), "done": p.get("done"), "stageTotal": p.get("total"), "bytes": p.get("bytes", 0), "kind": "archive", "at": at, "gameId": item["gameId"]}),
                        ),
                    )
                    done_entry = STORE.update_history(item["gameId"], item["id"], at, {"status": "done", "dir": saved["dir"], "images": saved["images"], "videos": 0, "failed": False, "progress": {"done": 1, "total": 1, "bytes": saved["bytes"], "bytesTotal": 0}}, persist=True)
                    emit("history", done_entry)
                    with lock:
                        ok += 1
                        image_count += saved["images"]
                    emit("download", {"index": my, "total": len(items), "title": item.get("title"), "status": "done", "dir": saved["dir"], "kind": "archive", "at": at, "gameId": item["gameId"]})
                except Exception as exc:  # noqa: BLE001
                    cancelled = flag["cancel"] or "已取消" in str(exc)
                    fail_entry = STORE.update_history(item["gameId"], item["id"], at, {"status": "cancelled" if cancelled else "failed", "failed": not cancelled, "error": "已取消" if cancelled else str(exc)}, persist=True)
                    emit("history", fail_entry)
                    with lock:
                        fail += 1
                    emit("download", {"index": my, "total": len(items), "title": item.get("title"), "status": "failed", "error": str(exc), "kind": "archive", "at": at, "gameId": item["gameId"]})

        threads = [threading.Thread(target=worker, daemon=True) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        emit("download:done", {"total": len(items), "succeeded": ok, "failed": fail, "images": image_count, "cancelled": flag["cancel"]})
        with JOB_LOCK:
            JOBS["download"] = None

    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def start_media(items, types):
    with JOB_LOCK:
        if JOBS["download"]:
            return {"ok": False, "error": "已有下载任务正在进行"}
        flag = {"cancel": False}
        JOBS["download"] = flag

    def run():
        ok = fail = skipped = images = videos = 0
        queue = list(items)
        lock = threading.Lock()
        position = 0

        def worker():
            nonlocal ok, fail, skipped, images, videos, position
            while True:
                with lock:
                    if not queue or flag["cancel"]:
                        return
                    item = queue.pop(0)
                    position += 1
                    my = position
                game = BY_ID.get(item["gameId"])
                at = int(time.time() * 1000)
                entry = {"id": item["id"], "gameId": item["gameId"], "title": item.get("title"), "date": item.get("date"), "dir": "", "kind": "media", "at": at, "status": "downloading", "failed": False, "progress": {"done": 0, "total": 0, "bytes": 0, "bytesTotal": 0}}
                STORE.add_history(entry)
                emit("history", entry)
                emit("download", {"mode": "media", "index": my, "total": len(items), "title": item.get("title"), "status": "start", "kind": "media", "at": at, "gameId": item["gameId"]})
                try:
                    detail, _ = detail_for(game, item)
                    saved = core.save_media(
                        game,
                        item,
                        detail,
                        STORE.settings,
                        types,
                        on_progress=lambda p: (
                            STORE.update_history(item["gameId"], item["id"], at, {"status": "downloading", "progress": {"done": p.get("done", 0), "total": p.get("total", 0), "bytes": p.get("bytes", 0), "bytesTotal": p.get("bytesTotal", 0)}}),
                            emit("history", STORE.update_history(item["gameId"], item["id"], at, {})),
                            emit("download", {"mode": "media", "index": my, "total": len(items), "title": item.get("title"), "status": "stage", "stage": p.get("stage"), "done": p.get("done"), "stageTotal": p.get("total"), "bytes": p.get("bytes", 0), "bytesTotal": p.get("bytesTotal", 0), "kind": p.get("kind"), "at": at, "gameId": item["gameId"]}),
                        ),
                    )
                    if saved.get("skipped"):
                        skipped += 1
                        skip_entry = STORE.update_history(item["gameId"], item["id"], at, {"status": "skipped", "failed": False, "error": saved.get("reason")}, persist=True)
                        emit("history", skip_entry)
                        emit("download", {"mode": "media", "index": my, "total": len(items), "title": item.get("title"), "status": "skipped", "at": at, "error": saved.get("reason"), "gameId": item["gameId"]})
                        continue
                    done_entry = STORE.update_history(item["gameId"], item["id"], at, {"status": "done", "dir": saved["dir"], "images": saved["images"], "videos": saved["videos"], "failed": False, "progress": {"done": 1, "total": 1, "bytes": 0, "bytesTotal": 0}}, persist=True)
                    emit("history", done_entry)
                    with lock:
                        ok += 1
                        images += saved["images"]
                        videos += saved["videos"]
                    emit("download", {"mode": "media", "index": my, "total": len(items), "title": item.get("title"), "status": "done", "dir": saved["dir"], "images": saved["images"], "videos": saved["videos"], "at": at, "gameId": item["gameId"]})
                except Exception as exc:  # noqa: BLE001
                    cancelled = flag["cancel"] or "已取消" in str(exc)
                    fail_entry = STORE.update_history(item["gameId"], item["id"], at, {"status": "cancelled" if cancelled else "failed", "failed": not cancelled, "error": "已取消" if cancelled else str(exc)}, persist=True)
                    emit("history", fail_entry)
                    with lock:
                        fail += 1
                    emit("download", {"mode": "media", "index": my, "total": len(items), "title": item.get("title"), "status": "failed", "error": str(exc), "at": at, "gameId": item["gameId"]})

        threads = [threading.Thread(target=worker, daemon=True) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        emit("download:done", {"total": len(items), "succeeded": ok, "failed": fail, "skipped": skipped, "images": images, "videos": videos, "cancelled": flag["cancel"], "mode": "media"})
        with JOB_LOCK:
            JOBS["download"] = None

    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def start_scan(gid, force=False):
    with JOB_LOCK:
        if JOBS["scan"]:
            return {"ok": False, "error": "已有扫描任务正在进行"}
        flag = {"cancel": False}
        JOBS["scan"] = flag

    def run():
        try:
            targets = [g["id"] for g in GAMES if g["kind"] == "content-v2"] if gid == "all" else [gid]
            for target in targets:
                if flag["cancel"]:
                    raise core.HttpError("已取消")
                game = BY_ID.get(target)
                if not game or game["kind"] != "content-v2":
                    continue
                cache = STORE.load_cache(target)
                if force:
                    for it in cache.get("items") or []:
                        it.pop("hasVideo", None)
                pending = [it for it in cache.get("items") or [] if "hasVideo" not in it]
                emit("scan", {"gameId": target, "done": 0, "total": len(pending), "phase": "扫描 " + game["name"], "videos": len([i for i in cache.get("items") or [] if i.get("hasVideo")]), "finished": False})
                done = 0
                lock = threading.Lock()
                queue = list(pending)

                def worker():
                    nonlocal done
                    while True:
                        with lock:
                            if not queue or flag["cancel"]:
                                return
                            item = queue.pop(0)
                        try:
                            detail, _ = detail_for(game, item)
                            item["hasVideo"] = len(core.collect_media(detail)[1]) > 0
                        except Exception:
                            pass
                        with lock:
                            done += 1
                            if done % 5 == 0 or done == len(pending):
                                emit("scan", {"gameId": target, "done": done, "total": len(pending), "phase": "扫描 " + game["name"], "videos": len([i for i in cache.get("items") or [] if i.get("hasVideo")]), "finished": False})

                threads = [threading.Thread(target=worker, daemon=True) for _ in range(6)]
                for t in threads:
                    t.start()
                for t in threads:
                    t.join()
                cache["mediaScannedAt"] = int(time.time() * 1000)
                STORE.save_cache(target, cache)
                emit("scan", {"gameId": target, "done": len(pending), "total": len(pending), "phase": game["name"] + " 完成", "videos": len([i for i in cache.get("items") or [] if i.get("hasVideo")]), "finished": True})
        except Exception as exc:  # noqa: BLE001
            emit("scan", {"gameId": gid, "done": 0, "total": 0, "phase": "已取消" if flag["cancel"] else "失败", "finished": True, "error": None if flag["cancel"] else str(exc)})
        finally:
            with JOB_LOCK:
                JOBS["scan"] = None

    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def remove_dirs(entries):
    root = os.path.abspath(STORE.settings["downloadDir"])
    count = 0
    for h in entries:
        d = h.get("dir")
        if not d:
            continue
        p = os.path.abspath(d)
        if not p.startswith(root + os.sep):
            continue
        try:
            import shutil

            shutil.rmtree(p)
            count += 1
        except Exception:
            pass
    return count


# ------------------------------- HTTP -------------------------------


class Handler(BaseHTTPRequestHandler):
    server_version = "MihoyoLite/1.0"

    def log_message(self, fmt, *args):
        pass

    def _json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        global LAST_ACTIVITY
        LAST_ACTIVITY = time.time()
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        q = urllib.parse.parse_qs(parsed.query)

        if path == "/api/ping":
            return self._json(200, {"ok": True})
        if path == "/api/bootstrap":
            return self._json(200, bootstrap())
        if path == "/api/query":
            cats = [c for c in (q.get("cats", [""])[0] or "").split(",") if c]
            return self._json(
                200,
                STORE.query(
                    game_id=q.get("gameId", ["all"])[0],
                    keyword=q.get("keyword", [""])[0],
                    cats=cats,
                    date_from=q.get("from", [""])[0],
                    date_to=q.get("to", [""])[0],
                    sort=q.get("sort", ["new"])[0],
                    offset=int(q.get("offset", ["0"])[0] or 0),
                    limit=int(q.get("limit", ["60"])[0] or 60),
                    video_only=q.get("videoOnly", ["0"])[0] == "1",
                ),
            )
        if path == "/api/detail":
            gid = q.get("gameId", [""])[0]
            item_id = q.get("id", [""])[0]
            game = BY_ID.get(gid)
            if not game:
                return self._json(400, {"error": "未知的游戏"})
            item = {"id": item_id, "kind": "article", "channels": [], "title": "", "date": "", "ts": 0, "cats": []}
            for it in STORE.load_cache(gid).get("items") or []:
                if it["id"] == item_id:
                    item = it
                    break
            try:
                detail, cached = detail_for(game, item)
                media = core.collect_media(detail)
                detail["cached"] = cached
                detail["downloaded"] = any(h.get("gameId") == gid and h.get("id") == item_id and h.get("status") == "done" for h in STORE.history)
                detail["media"] = {"images": len(media[0]), "videos": len(media[1]), "videoBytes": 0}
                return self._json(200, detail)
            except Exception as exc:  # noqa: BLE001
                return self._json(500, {"error": str(exc)})
        if path == "/api/history":
            return self._json(200, STORE.history)
        if path == "/api/state":
            since = int(q.get("since", ["0"])[0] or 0)
            with EVENT_LOCK:
                events = [e for e in EVENTS if e["seq"] > since]
            return self._json(200, {"events": events, "seq": EVENT_SEQ, "theme": theme_state()})
        return self._static(path)

    def do_POST(self):
        global LAST_ACTIVITY
        LAST_ACTIVITY = time.time()
        path = urllib.parse.urlparse(self.path).path
        body = self._body()

        if path == "/api/settings":
            patch = body or {}
            STORE.settings.update({k: v for k, v in patch.items() if k in ("theme", "downloadDir", "lastGame")})
            if STORE.settings.get("downloadDir"):
                os.makedirs(STORE.settings["downloadDir"], exist_ok=True)
            STORE._save_settings()
            emit("theme", theme_state())
            return self._json(200, STORE.settings)
        if path == "/api/sync":
            return self._json(200, start_sync(body.get("gameId")))
        if path == "/api/sync/cancel":
            with JOB_LOCK:
                job = JOBS["sync"]
            if job:
                job["cancel"] = True
            return self._json(200, {"ok": bool(job)})
        if path == "/api/download":
            return self._json(200, start_download(body.get("items") or []))
        if path == "/api/media":
            return self._json(200, start_media(body.get("items") or [], body.get("types") or ["image", "video"]))
        if path == "/api/download/cancel":
            with JOB_LOCK:
                job = JOBS["download"]
            if job:
                job["cancel"] = True
            return self._json(200, {"ok": bool(job)})
        if path == "/api/media/scan":
            return self._json(200, start_scan(body.get("gameId", "all"), bool(body.get("force"))))
        if path == "/api/media/scan/cancel":
            with JOB_LOCK:
                job = JOBS["scan"]
            if job:
                job["cancel"] = True
            return self._json(200, {"ok": bool(job)})
        if path == "/api/history/remove":
            removed = STORE.remove_history(body.get("keys") or [])
            files = remove_dirs(removed) if body.get("deleteFiles") else 0
            return self._json(200, {"ok": True, "removed": len(removed), "files": files, "history": STORE.history})
        if path == "/api/history/clear":
            removed = STORE.clear_history()
            files = remove_dirs(removed) if body.get("deleteFiles") else 0
            return self._json(200, {"ok": True, "removed": len(removed), "files": files, "history": STORE.history})
        if path == "/api/open":
            target = body.get("path")
            url = body.get("url")
            try:
                if url:
                    webbrowser.open(url)
                    return self._json(200, {"ok": True})
                if target and os.path.exists(target):
                    os.startfile(target)  # noqa: S606
                    return self._json(200, {"ok": True})
                return self._json(200, {"ok": False, "error": "路径不存在"})
            except Exception as exc:  # noqa: BLE001
                return self._json(200, {"ok": False, "error": str(exc)})
        if path == "/api/show":
            target = body.get("path")
            try:
                subprocess.Popen(["explorer.exe", "/select,", target])
                return self._json(200, {"ok": True})
            except Exception as exc:  # noqa: BLE001
                return self._json(200, {"ok": False, "error": str(exc)})
        if path == "/api/choose-dir":
            try:
                ps = (
                    "Add-Type -AssemblyName System.Windows.Forms;"
                    "$d=New-Object System.Windows.Forms.FolderBrowserDialog;"
                    "if($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){$d.SelectedPath}"
                )
                out = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", ps], capture_output=True, text=True, timeout=300)
                return self._json(200, {"path": (out.stdout or "").strip() or None})
            except Exception:
                return self._json(200, {"path": None})
        if path == "/api/clear-cache":
            STORE.clear_cache(body.get("gameId"))
            return self._json(200, {"ok": True, "stats": STORE.stats()})
        return self._json(404, {"error": "not found"})

    def _static(self, path):
        if path == "/":
            path = "/index.html"
        rel = urllib.parse.unquote(path.lstrip("/"))
        target = os.path.abspath(os.path.join(WEB_DIR, rel))
        if not target.startswith(os.path.abspath(WEB_DIR)):
            return self._json(403, {"error": "forbidden"})
        if not os.path.isfile(target):
            return self._json(404, {"error": "not found"})
        ctype = mimetypes.guess_type(target)[0] or "application/octet-stream"
        with open(target, "rb") as fh:
            raw = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store" if target.endswith((".html", ".js", ".css")) else "max-age=3600")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def idle_watchdog():
    while True:
        time.sleep(10)
        if time.time() - LAST_ACTIVITY > IDLE_SECONDS:
            os._exit(0)


def main():
    global STORE, WEB_DIR
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--base", required=True)
    parser.add_argument("--web", default="")
    args = parser.parse_args()
    base = os.path.abspath(args.base)
    WEB_DIR = args.web or os.path.join(base, "web")
    data = os.path.join(base, "data")
    os.makedirs(data, exist_ok=True)
    STORE = core.Store(base, data)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(server.server_address[1], flush=True)
    threading.Thread(target=idle_watchdog, daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
