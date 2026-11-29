using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace MihoyoLite
{
    internal static class Program
    {
        const string Version = "1.0.0-cs";
        static Store store;
        static string webDir;
        static string baseDir;
        static readonly object eventLock = new object();
        static readonly List<Dictionary<string, object>> events = new List<Dictionary<string, object>>();
        static int eventSeq;
        static long lastActivity = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        static readonly Dictionary<string, Dictionary<string, object>> jobs = new Dictionary<string, Dictionary<string, object>>();
        static readonly object jobLock = new object();

        static void Main(string[] args)
        {
            try
            {
                baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
                webDir = Path.Combine(baseDir, "web");
                string dataDir = Path.Combine(baseDir, "data");
                Directory.CreateDirectory(dataDir);
                store = new Store(dataDir);

                bool serveOnly = args.Contains("--serve");
                int port = 0;
                for (int i = 0; i < args.Length - 1; i++) if (args[i] == "--port") int.TryParse(args[i + 1], out port);
                if (port == 0) port = FreePort();

                var listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start();
                var acceptThread = new Thread(() =>
                {
                    while (true)
                    {
                        try
                        {
                            var client = listener.AcceptTcpClient();
                            ThreadPool.QueueUserWorkItem(_ => HandleClient(client, serveOnly));
                        }
                        catch { }
                    }
                }) { IsBackground = true };
                acceptThread.Start();

                if (serveOnly)
                {
                    Console.WriteLine(port);
                    Thread.Sleep(Timeout.Infinite);
                    return;
                }

                string url = "http://127.0.0.1:" + port + "/";
                string edge = FindEdge();
                if (edge != null)
                {
                    string profile = Path.Combine(dataDir, "edge-profile");
                    Directory.CreateDirectory(profile);
                    string arguments = "--app=" + url + " --window-size=1400,900 --user-data-dir=\"" + profile + "\" --no-first-run --no-default-browser-check --disable-features=msEdgeSidebarV2";
                    try { Process.Start(edge, arguments); }
                    catch { try { Process.Start(url); } catch { } }
                }
                else
                {
                    try { Process.Start(url); } catch { }
                }

                // 窗口关闭后页面不再 ping，2 分钟无访问就退出
                while (true)
                {
                    Thread.Sleep(5000);
                    if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - lastActivity > 120000) break;
                }
                Environment.Exit(0);
            }
            catch (Exception ex)
            {
                MessageBox.Show("启动失败：" + ex.Message, "米哈游官网工具 · C# 版", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        static int FreePort()
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        static string FindEdge()
        {
            foreach (string key in new[] { @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" })
            {
                try
                {
                    using (var rk = Registry.LocalMachine.OpenSubKey(key))
                    {
                        if (rk != null)
                        {
                            var v = rk.GetValue(null);
                            if (v != null && File.Exists(v.ToString())) return v.ToString();
                        }
                    }
                }
                catch { }
            }
            foreach (string p in new[] { @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", @"C:\Program Files\Microsoft\Edge\Application\msedge.exe" })
                if (File.Exists(p)) return p;
            return null;
        }

        static Dictionary<string, object> ThemeState()
        {
            string source = J.S(store.Settings["theme"]);
            bool dark;
            if (source == "dark") dark = true;
            else if (source == "light") dark = false;
            else
            {
                dark = false;
                try
                {
                    using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                    {
                        if (key != null)
                        {
                            var v = key.GetValue("AppsUseLightTheme");
                            if (v != null) dark = Convert.ToInt32(v) == 0;
                        }
                    }
                }
                catch { }
            }
            return new Dictionary<string, object> { ["dark"] = dark, ["source"] = source };
        }

        static void Emit(string type, Dictionary<string, object> payload)
        {
            lock (eventLock)
            {
                eventSeq++;
                events.Add(new Dictionary<string, object> { ["seq"] = eventSeq, ["type"] = type, ["payload"] = payload });
                if (events.Count > 2000) events.RemoveRange(0, 1000);
            }
        }

        static List<Dictionary<string, object>> PublicGames()
        {
            return Games.All.Select(g => new Dictionary<string, object>
            {
                ["id"] = g.Id,
                ["name"] = g.Name,
                ["short"] = g.Name,
                ["en"] = g.En,
                ["tagline"] = g.Tagline,
                ["site"] = g.Site,
                ["newsPage"] = g.News,
                ["accent"] = g.Accent,
                ["accent2"] = g.Accent2,
                ["motif"] = g.Motif,
                ["support"] = g.Kind != "none",
            }).ToList();
        }

        static Dictionary<string, object> Bootstrap()
        {
            return new Dictionary<string, object>
            {
                ["games"] = PublicGames(),
                ["settings"] = store.Settings,
                ["stats"] = store.Stats(),
                ["theme"] = ThemeState(),
                ["history"] = store.History.Take(200).ToList(),
                ["dataDir"] = store.DataDir,
                ["version"] = Version,
                ["platform"] = "win32",
            };
        }

        static Dictionary<string, object> DetailFor(Game game, Dictionary<string, object> item)
        {
            string path = Path.Combine(store.DataDir, "detail", game.Id, J.S(item["id"]) + ".json");
            try
            {
                if (File.Exists(path)) return J.D(J.FromJson(File.ReadAllText(path, Encoding.UTF8)));
            }
            catch { }
            var detail = Content.FetchDetail(game, item);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, J.ToJson(detail), new UTF8Encoding(false));
            return detail;
        }

        // ------------------------------ 后台任务 ------------------------------

        static Dictionary<string, object> Fail(string message)
        {
            return new Dictionary<string, object> { ["ok"] = false, ["error"] = message };
        }

        static bool Busy(string kind)
        {
            lock (jobLock) return jobs.ContainsKey(kind);
        }

        static Dictionary<string, object> StartSync(string gid)
        {
            lock (jobLock)
            {
                if (jobs.ContainsKey("sync")) return Fail("已有同步任务正在进行");
                var flag = new Dictionary<string, object> { ["cancel"] = false };
                jobs["sync"] = flag;
            }
            var game = Games.Get(gid);
            if (game == null || game.Kind == "none")
            {
                lock (jobLock) jobs.Remove("sync");
                return Fail("该游戏暂不支持");
            }
            var thread = new Thread(() =>
            {
                try
                {
                    Emit("sync", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = 0, ["total"] = 1, ["phase"] = "准备中", ["finished"] = false });
                    var items = Content.SyncGame(game, p =>
                    {
                        var payload = new Dictionary<string, object>(p);
                        payload["gameId"] = gid;
                        payload["finished"] = false;
                        Emit("sync", payload);
                    });
                    var old = store.LoadCache(gid);
                    var flags = new Dictionary<string, object>();
                    foreach (var it in store.Items(gid)) if (it.ContainsKey("hasVideo")) flags[J.S(it["id"])] = it["hasVideo"];
                    foreach (var it in items) if (flags.ContainsKey(J.S(it["id"]))) it["hasVideo"] = flags[J.S(it["id"])];
                    store.SaveCache(gid, new Dictionary<string, object>
                    {
                        ["syncedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                        ["items"] = items,
                        ["mediaScannedAt"] = old.ContainsKey("mediaScannedAt") ? old["mediaScannedAt"] : 0,
                    });
                    Emit("sync", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = 1, ["total"] = 1, ["phase"] = "完成", ["finished"] = true, ["error"] = null });
                    Emit("stats", new Dictionary<string, object> { ["stats"] = store.Stats() });
                }
                catch (Exception ex)
                {
                    Emit("sync", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = 0, ["total"] = 1, ["phase"] = "失败", ["finished"] = true, ["error"] = ex.Message });
                }
                finally { lock (jobLock) jobs.Remove("sync"); }
            }) { IsBackground = true };
            thread.Start();
            return new Dictionary<string, object> { ["ok"] = true };
        }

        static Dictionary<string, object> StartDownload(List<Dictionary<string, object>> items, List<string> types, bool mediaMode)
        {
            lock (jobLock)
            {
                if (jobs.ContainsKey("download")) return Fail("已有下载任务正在进行");
                jobs["download"] = new Dictionary<string, object> { ["cancel"] = false };
            }
            var cancelFlag = (Dictionary<string, object>)jobs["download"];
            var thread = new Thread(() =>
            {
                int ok = 0, fail = 0, skipped = 0, images = 0, videos = 0;
                int position = 0;
                var queue = new Queue<Dictionary<string, object>>(items);
                var lockObj = new object();

                Action worker = () =>
                {
                    while (true)
                    {
                        Dictionary<string, object> item;
                        int my;
                        lock (lockObj)
                        {
                            if (queue.Count == 0 || J.B(cancelFlag["cancel"])) return;
                            item = queue.Dequeue();
                            my = ++position;
                        }
                        var game = Games.Get(J.S(item["gameId"]));
                        long at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        var entry = new Dictionary<string, object>
                        {
                            ["id"] = J.S(item["id"]),
                            ["gameId"] = J.S(item["gameId"]),
                            ["title"] = item.ContainsKey("title") ? item["title"] : "",
                            ["date"] = item.ContainsKey("date") ? item["date"] : "",
                            ["dir"] = "",
                            ["kind"] = mediaMode ? "media" : "archive",
                            ["at"] = at,
                            ["status"] = "downloading",
                            ["failed"] = false,
                            ["progress"] = new Dictionary<string, object> { ["done"] = 0, ["total"] = 0, ["bytes"] = 0, ["bytesTotal"] = 0 },
                        };
                        store.AddHistory(entry);
                        Emit("history", entry);
                        Emit("download", new Dictionary<string, object> { ["mode"] = mediaMode ? "media" : "archive", ["index"] = my, ["total"] = items.Count, ["title"] = J.S(item["title"]), ["status"] = "start", ["kind"] = mediaMode ? "media" : "archive", ["at"] = at, ["gameId"] = item["gameId"] });
                        try
                        {
                            if (game == null) throw new HttpException("未知的游戏");
                            var detail = DetailFor(game, item);
                            Action<Dictionary<string, object>> progress = p =>
                            {
                                var patch = new Dictionary<string, object>
                                {
                                    ["status"] = "downloading",
                                    ["progress"] = new Dictionary<string, object> { ["done"] = p.ContainsKey("done") ? p["done"] : 0, ["total"] = p.ContainsKey("total") ? p["total"] : 0, ["bytes"] = p.ContainsKey("bytes") ? p["bytes"] : 0, ["bytesTotal"] = p.ContainsKey("bytesTotal") ? p["bytesTotal"] : 0 },
                                };
                                var updated = store.UpdateHistory(J.S(item["gameId"]), J.S(item["id"]), at, patch, false);
                                if (updated != null) Emit("history", updated);
                                var payload = new Dictionary<string, object>(p);
                                payload["mode"] = mediaMode ? "media" : "archive";
                                payload["index"] = my;
                                payload["total"] = items.Count;
                                payload["title"] = J.S(item["title"]);
                                payload["status"] = mediaMode ? "stage" : "images";
                                payload["at"] = at;
                                payload["gameId"] = item["gameId"];
                                Emit("download", payload);
                            };

                            if (!mediaMode)
                            {
                                var saved = MediaFiles.SaveArticle(game, item, detail, store, progress);
                                var doneEntry = store.UpdateHistory(J.S(item["gameId"]), J.S(item["id"]), at, new Dictionary<string, object>
                                {
                                    ["status"] = "done",
                                    ["dir"] = saved["dir"],
                                    ["images"] = saved["images"],
                                    ["videos"] = 0,
                                    ["failed"] = false,
                                    ["progress"] = new Dictionary<string, object> { ["done"] = 1, ["total"] = 1, ["bytes"] = saved["bytes"], ["bytesTotal"] = 0 },
                                }, true);
                                Emit("history", doneEntry);
                                lock (lockObj) { ok++; images += J.I(saved["images"]); }
                                Emit("download", new Dictionary<string, object> { ["mode"] = "archive", ["index"] = my, ["total"] = items.Count, ["title"] = J.S(item["title"]), ["status"] = "done", ["dir"] = saved["dir"], ["at"] = at, ["gameId"] = item["gameId"] });
                            }
                            else
                            {
                                var saved = MediaFiles.SaveMedia(game, item, detail, store, types, progress);
                                if (J.B(saved.ContainsKey("skipped") ? saved["skipped"] : false))
                                {
                                    skipped++;
                                    var skipEntry = store.UpdateHistory(J.S(item["gameId"]), J.S(item["id"]), at, new Dictionary<string, object> { ["status"] = "skipped", ["failed"] = false, ["error"] = saved.ContainsKey("reason") ? saved["reason"] : "" }, true);
                                    Emit("history", skipEntry);
                                    Emit("download", new Dictionary<string, object> { ["mode"] = "media", ["index"] = my, ["total"] = items.Count, ["title"] = J.S(item["title"]), ["status"] = "skipped", ["at"] = at, ["error"] = saved.ContainsKey("reason") ? saved["reason"] : "", ["gameId"] = item["gameId"] });
                                    continue;
                                }
                                var doneEntry = store.UpdateHistory(J.S(item["gameId"]), J.S(item["id"]), at, new Dictionary<string, object>
                                {
                                    ["status"] = "done",
                                    ["dir"] = saved["dir"],
                                    ["images"] = saved["images"],
                                    ["videos"] = saved["videos"],
                                    ["failed"] = false,
                                    ["progress"] = new Dictionary<string, object> { ["done"] = 1, ["total"] = 1, ["bytes"] = 0, ["bytesTotal"] = 0 },
                                }, true);
                                Emit("history", doneEntry);
                                lock (lockObj) { ok++; images += J.I(saved["images"]); videos += J.I(saved["videos"]); }
                                Emit("download", new Dictionary<string, object> { ["mode"] = "media", ["index"] = my, ["total"] = items.Count, ["title"] = J.S(item["title"]), ["status"] = "done", ["dir"] = saved["dir"], ["images"] = saved["images"], ["videos"] = saved["videos"], ["at"] = at, ["gameId"] = item["gameId"] });
                            }
                        }
                        catch (Exception ex)
                        {
                            bool cancelled = J.B(cancelFlag["cancel"]) || ex.Message.Contains("已取消");
                            var failEntry = store.UpdateHistory(J.S(item["gameId"]), J.S(item["id"]), at, new Dictionary<string, object>
                            {
                                ["status"] = cancelled ? "cancelled" : "failed",
                                ["failed"] = !cancelled,
                                ["error"] = cancelled ? "已取消" : ex.Message,
                            }, true);
                            Emit("history", failEntry);
                            lock (lockObj) fail++;
                            Emit("download", new Dictionary<string, object> { ["mode"] = mediaMode ? "media" : "archive", ["index"] = my, ["total"] = items.Count, ["title"] = J.S(item["title"]), ["status"] = "failed", ["at"] = at, ["error"] = ex.Message, ["gameId"] = item["gameId"] });
                        }
                    }
                };

                var t1 = new Thread(() => worker()) { IsBackground = true };
                var t2 = new Thread(() => worker()) { IsBackground = true };
                t1.Start(); t2.Start(); t1.Join(); t2.Join();
                Emit("download:done", new Dictionary<string, object>
                {
                    ["total"] = items.Count,
                    ["succeeded"] = ok,
                    ["failed"] = fail,
                    ["skipped"] = skipped,
                    ["images"] = images,
                    ["videos"] = videos,
                    ["cancelled"] = J.B(cancelFlag["cancel"]),
                    ["mode"] = mediaMode ? "media" : "archive",
                });
                lock (jobLock) jobs.Remove("download");
            }) { IsBackground = true };
            thread.Start();
            return new Dictionary<string, object> { ["ok"] = true };
        }

        static Dictionary<string, object> StartScan(string gameId, bool force)
        {
            lock (jobLock)
            {
                if (jobs.ContainsKey("scan")) return Fail("已有扫描任务正在进行");
                jobs["scan"] = new Dictionary<string, object> { ["cancel"] = false };
            }
            var flag = (Dictionary<string, object>)jobs["scan"];
            var thread = new Thread(() =>
            {
                try
                {
                    var targets = gameId == "all" ? Games.All.Where(g => g.Kind == "content").Select(g => g.Id).ToList() : new List<string> { gameId };
                    foreach (var gid in targets)
                    {
                        if (J.B(flag["cancel"])) throw new HttpException("已取消");
                        var game = Games.Get(gid);
                        if (game == null || game.Kind != "content") continue;
                        var cache = store.LoadCache(gid);
                        var items = store.Items(gid);
                        if (force) foreach (var it in items) it.Remove("hasVideo");
                        var pending = items.Where(it => !it.ContainsKey("hasVideo")).ToList();
                        Emit("scan", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = 0, ["total"] = pending.Count, ["phase"] = "扫描 " + game.Name, ["videos"] = items.Count(i => i.ContainsKey("hasVideo") && J.B(i["hasVideo"])), ["finished"] = false });
                        int done = 0;
                        var lockObj = new object();
                        var queue = new Queue<Dictionary<string, object>>(pending);
                        Action worker = () =>
                        {
                            while (true)
                            {
                                Dictionary<string, object> item;
                                lock (lockObj)
                                {
                                    if (queue.Count == 0 || J.B(flag["cancel"])) return;
                                    item = queue.Dequeue();
                                }
                                try
                                {
                                    var detail = DetailFor(game, item);
                                    item["hasVideo"] = Content.CollectMedia(detail).Item2.Count > 0;
                                }
                                catch { }
                                lock (lockObj)
                                {
                                    done++;
                                    if (done % 5 == 0 || done == pending.Count)
                                        Emit("scan", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = done, ["total"] = pending.Count, ["phase"] = "扫描 " + game.Name, ["videos"] = items.Count(i => i.ContainsKey("hasVideo") && J.B(i["hasVideo"])), ["finished"] = false });
                                }
                            }
                        };
                        var threads = Enumerable.Range(0, 6).Select(_ => new Thread(() => worker()) { IsBackground = true }).ToList();
                        threads.ForEach(t => t.Start());
                        threads.ForEach(t => t.Join());
                        cache["mediaScannedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        cache["items"] = items;
                        store.SaveCache(gid, cache);
                        Emit("scan", new Dictionary<string, object> { ["gameId"] = gid, ["done"] = pending.Count, ["total"] = pending.Count, ["phase"] = game.Name + " 完成", ["videos"] = items.Count(i => i.ContainsKey("hasVideo") && J.B(i["hasVideo"])), ["finished"] = true });
                    }
                }
                catch (Exception ex)
                {
                    Emit("scan", new Dictionary<string, object> { ["gameId"] = gameId, ["done"] = 0, ["total"] = 0, ["phase"] = J.B(flag["cancel"]) ? "已取消" : "失败", ["finished"] = true, ["error"] = J.B(flag["cancel"]) ? null : ex.Message });
                }
                finally { lock (jobLock) jobs.Remove("scan"); }
            }) { IsBackground = true };
            thread.Start();
            return new Dictionary<string, object> { ["ok"] = true };
        }

        static int RemoveDirs(List<Dictionary<string, object>> entries)
        {
            string root = Path.GetFullPath(J.S(store.Settings["downloadDir"]));
            int count = 0;
            foreach (var h in entries)
            {
                string dir = J.S(h.ContainsKey("dir") ? h["dir"] : "");
                if (string.IsNullOrEmpty(dir)) continue;
                string full = Path.GetFullPath(dir);
                if (!full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
                try { Directory.Delete(full, true); count++; } catch { }
            }
            return count;
        }

        // ------------------------------ HTTP ------------------------------

        static void HandleClient(TcpClient client, bool serveMode)
        {
            try
            {
                lastActivity = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                using (client)
                using (var stream = client.GetStream())
                {
                    var buffer = new MemoryStream();
                    var chunk = new byte[8192];
                    int headerEnd = -1;
                    while (headerEnd < 0)
                    {
                        int read = stream.Read(chunk, 0, chunk.Length);
                        if (read <= 0) return;
                        buffer.Write(chunk, 0, read);
                        var arr = buffer.ToArray();
                        for (int i = 0; i < arr.Length - 3; i++)
                            if (arr[i] == 13 && arr[i + 1] == 10 && arr[i + 2] == 13 && arr[i + 3] == 10) { headerEnd = i + 4; break; }
                        if (buffer.Length > 65536) return;
                    }
                    var all = buffer.ToArray();
                    string headerText = Encoding.ASCII.GetString(all, 0, headerEnd);
                    var lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.None);
                    var requestLine = lines[0].Split(' ');
                    if (requestLine.Length < 2) return;
                    string method = requestLine[0];
                    string path = requestLine[1];
                    int contentLength = 0;
                    foreach (var line in lines.Skip(1))
                    {
                        int idx = line.IndexOf(':');
                        if (idx > 0 && line.Substring(0, idx).Trim().Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                            int.TryParse(line.Substring(idx + 1).Trim(), out contentLength);
                    }
                    byte[] body = new byte[0];
                    if (contentLength > 0)
                    {
                        var bodyBytes = new List<byte>();
                        int already = all.Length - headerEnd;
                        if (already > 0) bodyBytes.AddRange(all.Skip(headerEnd).Take(Math.Min(already, contentLength)));
                        while (bodyBytes.Count < contentLength)
                        {
                            int read = stream.Read(chunk, 0, Math.Min(chunk.Length, contentLength - bodyBytes.Count));
                            if (read <= 0) break;
                            bodyBytes.AddRange(chunk.Take(read));
                        }
                        body = bodyBytes.ToArray();
                    }

                    string query = "";
                    int qIdx = path.IndexOf('?');
                    if (qIdx >= 0) { query = path.Substring(qIdx + 1); path = path.Substring(0, qIdx); }

                    int status = 200;
                    string contentType = "application/json; charset=utf-8";
                    byte[] response;
                    if (path.StartsWith("/api/"))
                        response = HandleApi(method, path, query, body, out status, out contentType);
                    else
                        response = ServeStatic(path, out status, out contentType);

                    string reason = status == 200 ? "OK" : status == 404 ? "Not Found" : status == 403 ? "Forbidden" : "Error";
                    string head = "HTTP/1.1 " + status + " " + reason + "\r\nContent-Type: " + contentType + "\r\nContent-Length: " + response.Length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
                    var headBytes = Encoding.ASCII.GetBytes(head);
                    stream.Write(headBytes, 0, headBytes.Length);
                    stream.Write(response, 0, response.Length);
                }
            }
            catch { }
        }

        static byte[] JsonResponse(object obj)
        {
            return Encoding.UTF8.GetBytes(J.ToJson(obj));
        }

        static Dictionary<string, string> ParseQuery(string query)
        {
            var dict = new Dictionary<string, string>();
            foreach (var pair in (query ?? "").Split('&'))
            {
                if (string.IsNullOrEmpty(pair)) continue;
                int idx = pair.IndexOf('=');
                string k = idx >= 0 ? pair.Substring(0, idx) : pair;
                string v = idx >= 0 ? pair.Substring(idx + 1) : "";
                dict[Uri.UnescapeDataString(k)] = Uri.UnescapeDataString(v.Replace("+", " "));
            }
            return dict;
        }

        static byte[] HandleApi(string method, string path, string query, byte[] body, out int status, out string contentType)
        {
            status = 200;
            contentType = "application/json; charset=utf-8";
            var q = ParseQuery(query);
            Dictionary<string, object> payload = new Dictionary<string, object>();
            try
            {
                if (method == "POST" && body.Length > 0)
                    payload = J.D(J.FromJson(Encoding.UTF8.GetString(body)));
            }
            catch { }

            switch (path)
            {
                case "/api/ping":
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = true });
                case "/api/bootstrap":
                    return JsonResponse(Bootstrap());
                case "/api/query":
                {
                    var cats = (q.ContainsKey("cats") ? q["cats"] : "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries).ToList();
                    return JsonResponse(store.Query(
                        q.ContainsKey("gameId") ? q["gameId"] : "all",
                        q.ContainsKey("keyword") ? q["keyword"] : "",
                        cats,
                        q.ContainsKey("from") ? q["from"] : "",
                        q.ContainsKey("to") ? q["to"] : "",
                        q.ContainsKey("sort") ? q["sort"] : "new",
                        q.ContainsKey("offset") ? J.I(q["offset"]) : 0,
                        q.ContainsKey("limit") ? J.I(q["limit"]) : 60,
                        q.ContainsKey("videoOnly") && q["videoOnly"] == "1"));
                }
                case "/api/detail":
                {
                    string gid = q.ContainsKey("gameId") ? q["gameId"] : "";
                    string id = q.ContainsKey("id") ? q["id"] : "";
                    var game = Games.Get(gid);
                    if (game == null) { status = 400; return JsonResponse(new Dictionary<string, object> { ["error"] = "未知的游戏" }); }
                    var item = store.Items(gid).FirstOrDefault(i => J.S(i["id"]) == id) ?? new Dictionary<string, object> { ["id"] = id, ["kind"] = "article", ["channels"] = new List<string>(), ["title"] = "", ["date"] = "", ["ts"] = 0, ["cats"] = new List<string>() };
                    var detail = DetailFor(game, item);
                    var media = Content.CollectMedia(detail);
                    detail["cached"] = File.Exists(Path.Combine(store.DataDir, "detail", gid, id + ".json"));
                    detail["downloaded"] = store.History.Any(h => J.S(h["gameId"]) == gid && J.S(h["id"]) == id && J.S(h.ContainsKey("status") ? h["status"] : "") == "done");
                    detail["media"] = new Dictionary<string, object> { ["images"] = media.Item1.Count, ["videos"] = media.Item2.Count, ["videoBytes"] = 0 };
                    return JsonResponse(detail);
                }
                case "/api/history":
                    return JsonResponse(store.History);
                case "/api/state":
                {
                    int since = q.ContainsKey("since") ? J.I(q["since"]) : 0;
                    List<Dictionary<string, object>> slice;
                    int seq;
                    lock (eventLock)
                    {
                        slice = events.Where(e => J.I(e["seq"]) > since).ToList();
                        seq = eventSeq;
                    }
                    return JsonResponse(new Dictionary<string, object> { ["events"] = slice, ["seq"] = seq, ["theme"] = ThemeState() });
                }
                case "/api/settings":
                {
                    if (payload.ContainsKey("theme")) store.Settings["theme"] = J.S(payload["theme"]);
                    if (payload.ContainsKey("downloadDir"))
                    {
                        store.Settings["downloadDir"] = J.S(payload["downloadDir"]);
                        Directory.CreateDirectory(J.S(store.Settings["downloadDir"]));
                    }
                    if (payload.ContainsKey("lastGame")) store.Settings["lastGame"] = J.S(payload["lastGame"]);
                    store.SaveSettings();
                    Emit("theme", ThemeState());
                    return JsonResponse(store.Settings);
                }
                case "/api/sync":
                    return JsonResponse(StartSync(J.S(payload.ContainsKey("gameId") ? payload["gameId"] : "")));
                case "/api/sync/cancel":
                {
                    bool ok = false;
                    lock (jobLock) if (jobs.ContainsKey("sync")) { jobs["sync"]["cancel"] = true; ok = true; }
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = ok });
                }
                case "/api/download":
                    return JsonResponse(StartDownload(J.Arr(payload.ContainsKey("items") ? payload["items"] : null).Select(J.D).ToList(), new List<string>(), false));
                case "/api/media":
                    return JsonResponse(StartDownload(J.Arr(payload.ContainsKey("items") ? payload["items"] : null).Select(J.D).ToList(), J.Arr(payload.ContainsKey("types") ? payload["types"] : null).Select(J.S).ToList(), true));
                case "/api/download/cancel":
                {
                    bool ok = false;
                    lock (jobLock) if (jobs.ContainsKey("download")) { jobs["download"]["cancel"] = true; ok = true; }
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = ok });
                }
                case "/api/media/scan":
                    return JsonResponse(StartScan(J.S(payload.ContainsKey("gameId") ? payload["gameId"] : "all"), J.B(payload.ContainsKey("force") ? payload["force"] : false)));
                case "/api/media/scan/cancel":
                {
                    bool ok = false;
                    lock (jobLock) if (jobs.ContainsKey("scan")) { jobs["scan"]["cancel"] = true; ok = true; }
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = ok });
                }
                case "/api/history/remove":
                {
                    var keys = J.Arr(payload.ContainsKey("keys") ? payload["keys"] : null).Select(J.S).ToList();
                    var removed = store.RemoveHistory(keys);
                    int files = J.B(payload.ContainsKey("deleteFiles") ? payload["deleteFiles"] : false) ? RemoveDirs(removed) : 0;
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = true, ["removed"] = removed.Count, ["files"] = files, ["history"] = store.History });
                }
                case "/api/history/clear":
                {
                    var removed = store.ClearHistory();
                    int files = J.B(payload.ContainsKey("deleteFiles") ? payload["deleteFiles"] : false) ? RemoveDirs(removed) : 0;
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = true, ["removed"] = removed.Count, ["files"] = files, ["history"] = store.History });
                }
                case "/api/open":
                {
                    try
                    {
                        string url = J.S(payload.ContainsKey("url") ? payload["url"] : "");
                        string target = J.S(payload.ContainsKey("path") ? payload["path"] : "");
                        if (!string.IsNullOrEmpty(url)) { Process.Start(url); return JsonResponse(new Dictionary<string, object> { ["ok"] = true }); }
                        if (!string.IsNullOrEmpty(target) && (File.Exists(target) || Directory.Exists(target))) { Process.Start(target); return JsonResponse(new Dictionary<string, object> { ["ok"] = true }); }
                        return JsonResponse(new Dictionary<string, object> { ["ok"] = false, ["error"] = "路径不存在" });
                    }
                    catch (Exception ex) { return JsonResponse(new Dictionary<string, object> { ["ok"] = false, ["error"] = ex.Message }); }
                }
                case "/api/show":
                {
                    try
                    {
                        Process.Start("explorer.exe", "/select," + J.S(payload.ContainsKey("path") ? payload["path"] : ""));
                        return JsonResponse(new Dictionary<string, object> { ["ok"] = true });
                    }
                    catch (Exception ex) { return JsonResponse(new Dictionary<string, object> { ["ok"] = false, ["error"] = ex.Message }); }
                }
                case "/api/choose-dir":
                {
                    string chosen = null;
                    var thread = new Thread(() =>
                    {
                        using (var dialog = new FolderBrowserDialog())
                        {
                            if (dialog.ShowDialog() == DialogResult.OK) chosen = dialog.SelectedPath;
                        }
                    });
                    thread.SetApartmentState(ApartmentState.STA);
                    thread.Start();
                    thread.Join();
                    return JsonResponse(new Dictionary<string, object> { ["path"] = chosen });
                }
                case "/api/clear-cache":
                {
                    store.ClearCache(J.S(payload.ContainsKey("gameId") ? payload["gameId"] : ""));
                    return JsonResponse(new Dictionary<string, object> { ["ok"] = true, ["stats"] = store.Stats() });
                }
                default:
                    status = 404;
                    return JsonResponse(new Dictionary<string, object> { ["error"] = "not found" });
            }
        }

        static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            [".html"] = "text/html; charset=utf-8",
            [".js"] = "application/javascript; charset=utf-8",
            [".css"] = "text/css; charset=utf-8",
            [".png"] = "image/png",
            [".ico"] = "image/x-icon",
            [".json"] = "application/json; charset=utf-8",
            [".woff2"] = "font/woff2",
            [".svg"] = "image/svg+xml",
        };

        static byte[] ServeStatic(string path, out int status, out string contentType)
        {
            status = 200;
            contentType = "application/octet-stream";
            if (path == "/") path = "/index.html";
            string rel = Uri.UnescapeDataString(path.TrimStart('/')).Replace('/', Path.DirectorySeparatorChar);
            string full = Path.GetFullPath(Path.Combine(webDir, rel));
            string root = Path.GetFullPath(webDir);
            if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) { status = 403; return Encoding.UTF8.GetBytes("forbidden"); }
            if (!File.Exists(full)) { status = 404; return Encoding.UTF8.GetBytes("not found"); }
            Mime.TryGetValue(Path.GetExtension(full), out contentType);
            if (contentType == null) contentType = "application/octet-stream";
            return File.ReadAllBytes(full);
        }
    }
}
